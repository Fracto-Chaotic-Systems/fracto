import { AsyncLocalStorage } from "node:async_hooks";
import {
  trace_id,
  span_id,
  uuid,
  safe_fields,
  safe_error,
} from "./TelemetryContract.js";
const key = Symbol.for("fracto.telemetry.context.v1");
const state = (globalThis[key] ??= {
  storage: new AsyncLocalStorage(),
  runtime: null,
});
export const telemetry_runtime = () => state.runtime;
export const set_telemetry_runtime = (runtime) => {
  state.runtime = runtime;
};
export const telemetry_context = () => state.storage.getStore();
const noop = {
  event() {},
  error() {},
  end() {},
  link() {},
  run: (fn) => fn(),
  context: null,
};
export function begin_activity(
  stageId,
  fields = {},
  parent = telemetry_context(),
) {
  const runtime = telemetry_runtime();
  if (!runtime?.enabled) return noop;
  const discontinuity =
    parent?.observationId &&
    runtime.observationId &&
    parent.observationId !== runtime.observationId;
  if (discontinuity) parent = null;
  const context = {
    ...(runtime.observationId ? { observationId: runtime.observationId } : {}),
    traceId: parent?.traceId || trace_id(),
    actionId: parent?.actionId || uuid(),
    spanId: span_id(),
    parentSpanId: parent?.spanId || null,
  };
  const observing = () =>
    runtime.enabled &&
    (!runtime.observationId || runtime.observationId === context.observationId);
  const started = performance.now();
  let sequence = 0,
    ended = false;
  const base = safe_fields({
    stageId,
    operation: stageId,
    action: parent?.action || fields.action || stageId,
    ...fields,
    ...(discontinuity ? { contextDiscontinuity: true } : {}),
  });
  context.action = base.action;
  const emit = runtime.activity_emitter?.(context, base);
  const event = (phase, extra = {}, type = fields.type || "activity") => {
    if (ended || !observing()) return;
    if (emit) {
      emit(phase, extra, type, ++sequence, performance.now() - started);
      return;
    }
    runtime.emit({
      ...context,
      timestamp: Date.now(),
      type,
      ...base,
      ...safe_fields(extra),
      phase,
      root: !context.parentSpanId,
      spanSequence: ++sequence,
      elapsedMs: performance.now() - started,
    });
  };
  const span = {
    context,
    event,
    run: (fn) => (observing() ? state.storage.run(context, fn) : fn()),
    error(error, extra = {}) {
      if (!observing()) return;
      const errorId = uuid();
      const causeErrorId =
        runtime.errors.get(error?.cause) || runtime.errors.get(error);
      if (error && typeof error === "object")
        runtime.errors.set(error, errorId);
      event(
        "failed",
        { ...safe_error(error), errorId, causeErrorId, ...extra },
        "error",
      );
      return errorId;
    },
    link(other) {
      if (other)
        event(
          "linked",
          { linkedTraceId: other.traceId, linkedSpanId: other.spanId },
          "span_link",
        );
    },
    end(phase = "completed", extra = {}) {
      if (!observing()) {
        ended = true;
        return;
      }
      if (!ended) {
        event(phase, {
          ...extra,
          terminal: true,
          durationMs: performance.now() - started,
        });
        ended = true;
        runtime.finish(
          stageId,
          phase,
          performance.now() - started,
          { ...base, ...safe_fields(extra) },
          context.spanId,
        );
      }
    },
  };
  runtime.open(stageId, base, context.spanId);
  event(fields.phase || "started");
  // The first child record already registers its parent and action. Explicit
  // span_link records are reserved for shared work with additional parents.
  return span;
}
export function trace_activity(stageId, fn, fields = {}, parent) {
  if (!telemetry_runtime()?.enabled) return fn(noop);
  const span = begin_activity(stageId, fields, parent);
  return span.run(() => {
    try {
      const value = fn(span);
      if (value?.then)
        return value.then(
          (result) => {
            span.end();
            return result;
          },
          (error) => {
            span.error(error);
            span.end("failed");
            throw error;
          },
        );
      span.end();
      return value;
    } catch (error) {
      span.error(error);
      span.end("failed");
      throw error;
    }
  });
}
export function bind_telemetry(fn) {
  if (!telemetry_runtime()?.enabled) return fn;
  const context = telemetry_context();
  return (...args) => {
    const runtime = telemetry_runtime();
    return runtime?.enabled &&
      (!context?.observationId ||
        runtime.observationId === context.observationId)
      ? state.storage.run(context, () => fn(...args))
      : fn(...args);
  };
}
export function trace_methods(target, methods) {
  for (const [name, stage] of Object.entries(methods)) {
    const original = target[name];
    if (typeof original !== "function") continue;
    target[name] = function (...args) {
      return trace_activity(stage, () => original.apply(this, args));
    };
  }
}
