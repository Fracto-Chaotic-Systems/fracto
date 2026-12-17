import { outbound_span, context_headers } from "./TelemetryHttp.js";
const nativeFetch = globalThis.fetch;
/** Explicit call-site wrapper. Never drain/clone a body to observe completion. */
export function create_telemetry_fetch(implementation) {
  return async function fetch(input, options = {}) {
    const { telemetry, ...requestOptions } = options;
    const span = outbound_span(input, options.method || input?.method || "GET");
    if (telemetry?.operationId)
      span?.event("attempt_context", {
        operationId: telemetry.operationId,
        attempt: telemetry.attempt,
      });
    if (!span) return implementation(input, requestOptions);
    let response;
    try {
      const headers = new Headers(options.headers || input?.headers);
      for (const [key, value] of Object.entries(context_headers(span, input)))
        headers.set(key, value);
      response = await span.run(() =>
        implementation(input, { ...requestOptions, headers }),
      );
    } catch (error) {
      span.error(error);
      span.end("failed");
      throw error;
    }
    const declared = response.headers.get("content-length");
    const meta = {
      status: response.status,
      responseBytes:
        declared !== null && /^\d+$/.test(declared) ? Number(declared) : null,
      byteMeasurement: declared === null ? "unknown" : "declared",
    };
    span.event("response_headers_received", meta);
    const finish = () => {
      if (!response.ok)
        span.error(Error(), { status: response.status, code: "http_error" });
      span.end("response_completed", {
        ...meta,
        outcome: response.ok ? "success" : "http_error",
      });
    };
    const fail = (error) => {
      span.error(error);
      span.end("failed", meta);
    };
    if (!response.body) {
      finish();
      return response;
    }
    // Node Readable observation doesn't add data listeners or change flowing mode.
    if (response.body.once) {
      response.body.once("end", finish);
      response.body.once("error", fail);
      response.body.once("close", () => {
        if (!response.body.readableEnded) {
          span.end("canceled", meta);
        }
      });
      return response;
    }
    let observed,
      observedBytes = 0;
    const monitored = () => {
      if (observed) return observed;
      let reader;
      const body = new ReadableStream(
        {
          async pull(controller) {
            try {
              reader ??= response.body.getReader();
              const value = await reader.read();
              if (value.done) {
                meta.responseBytes = observedBytes;
                meta.byteMeasurement = "observed";
                finish();
                controller.close();
              } else {
                observedBytes += value.value.byteLength;
                meta.responseBytes = observedBytes;
                meta.byteMeasurement = "observed";
                controller.enqueue(value.value);
              }
            } catch (error) {
              fail(error);
              controller.error(error);
            }
          },
          async cancel(reason) {
            span.end("canceled", meta);
            if (reader) await reader.cancel(reason);
            else await response.body.cancel(reason);
          },
        },
        { highWaterMark: 0 },
      );
      observed = new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
      return observed;
    };
    let exposedBody;
    const body = () =>
      (exposedBody ||= new Proxy(response.body, {
        get(target, property) {
          // Keep normal async iteration on the native stream. An extra stream /
          // Response pump adds queues and promises for every payload chunk even
          // though telemetry needs only its byte count and completion boundary.
          if (
            !observed &&
            (property === Symbol.asyncIterator || property === "values")
          )
            return (options) => {
              const iterator = target.values(options);
              return {
                async next(...args) {
                  try {
                    const value = await iterator.next(...args);
                    if (value.done) {
                      meta.responseBytes = observedBytes;
                      meta.byteMeasurement = "observed";
                      finish();
                    } else {
                      observedBytes += value.value.byteLength;
                      meta.responseBytes = observedBytes;
                      meta.byteMeasurement = "observed";
                    }
                    return value;
                  } catch (error) {
                    fail(error);
                    throw error;
                  }
                },
                async return(...args) {
                  try {
                    const value = await iterator.return(...args);
                    if (!options?.preventCancel) span.end("canceled", meta);
                    return value;
                  } catch (error) {
                    fail(error);
                    throw error;
                  }
                },
                [Symbol.asyncIterator]() {
                  return this;
                },
              };
            };
          if (property === "locked")
            return target.locked || !!observed?.body.locked;
          if (!observed && target.locked) {
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          }
          const stream = monitored().body;
          const value = Reflect.get(stream, property, stream);
          return typeof value === "function" ? value.bind(stream) : value;
        },
      }));
    return new Proxy(response, {
      get(target, property) {
        if (property === "body") return body();
        if (property === "bodyUsed")
          return target.bodyUsed || !!observed?.bodyUsed;
        if (
          ["text", "json", "arrayBuffer", "blob", "formData", "bytes"].includes(
            property,
          ) &&
          typeof target[property] === "function"
        )
          return (...args) =>
            monitored()
              [property](...args)
              .catch((error) => {
                fail(error);
                throw error;
              });
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
}
export const telemetry_fetch = create_telemetry_fetch((...args) =>
  globalThis.fetch(...args),
);
