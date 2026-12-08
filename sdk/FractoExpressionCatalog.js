// Facial expressions in the shared catalog (category `expression`, kind
// "expression"). An expression is a recipe, not a model: weights for the 52
// ARKit face blendshapes, applied by name to any character whose meshes carry
// those morph targets. Shared by the asset service and the UI. No I/O.

/** The ARKit face blendshape names, in Apple's order. */
export const ARKIT_BLENDSHAPES = Object.freeze([
  "browDownLeft",
  "browDownRight",
  "browInnerUp",
  "browOuterUpLeft",
  "browOuterUpRight",
  "cheekPuff",
  "cheekSquintLeft",
  "cheekSquintRight",
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "eyeLookDownLeft",
  "eyeLookDownRight",
  "eyeLookInLeft",
  "eyeLookInRight",
  "eyeLookOutLeft",
  "eyeLookOutRight",
  "eyeLookUpLeft",
  "eyeLookUpRight",
  "eyeSquintLeft",
  "eyeSquintRight",
  "eyeWideLeft",
  "eyeWideRight",
  "jawForward",
  "jawLeft",
  "jawOpen",
  "jawRight",
  "mouthClose",
  "mouthDimpleLeft",
  "mouthDimpleRight",
  "mouthFrownLeft",
  "mouthFrownRight",
  "mouthFunnel",
  "mouthLeft",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthPressLeft",
  "mouthPressRight",
  "mouthPucker",
  "mouthRight",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthShrugLower",
  "mouthShrugUpper",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "noseSneerLeft",
  "noseSneerRight",
  "tongueOut",
]);
const BLENDSHAPES = new Set(ARKIT_BLENDSHAPES);

/** The only rig convention so far; a record names it so others can follow. */
export const EXPRESSION_RIGS = Object.freeze(["arkit52"]);

/**
 * Families group expressions for browsing and for runtime selection (a talking
 * character draws visemes, an idle one blinks, a reply picks an emotion).
 */
export const EXPRESSION_FAMILIES = Object.freeze([
  "neutral",
  "smile",
  "emotion",
  "viseme",
  "blink",
  "eyes",
  "brows",
  "mouth",
  "other",
]);

const KEYS = ["schema_version", "rig", "family", "weights"];
const fail = () => {
  throw Object.assign(new Error("invalid_expression"), { status: 400 });
};

/**
 * Checks an expression section. Weights list only the blendshapes the
 * expression moves (0 < weight <= 1, at most 4 decimals); a neutral expression
 * has no weights. Unknown names, extra keys or other values are refused.
 */
export function validate_expression(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== KEYS.length ||
    KEYS.some((key) => !Object.hasOwn(value, key)) ||
    value.schema_version !== 1 ||
    !EXPRESSION_RIGS.includes(value.rig) ||
    !EXPRESSION_FAMILIES.includes(value.family) ||
    !value.weights ||
    typeof value.weights !== "object" ||
    Array.isArray(value.weights)
  )
    fail();
  const names = Object.keys(value.weights);
  if (names.length > ARKIT_BLENDSHAPES.length) fail();
  for (const name of names) {
    const weight = value.weights[name];
    if (
      !BLENDSHAPES.has(name) ||
      typeof weight !== "number" ||
      !Number.isFinite(weight) ||
      weight <= 0 ||
      weight > 1 ||
      Math.round(weight * 10000) / 10000 !== weight
    )
      fail();
  }
  if ((value.family === "neutral") !== (names.length === 0)) fail();
  return value;
}

/** The same expression with its weights in ARKit order (stable JSON). */
export function canonical_expression(value) {
  const { schema_version, rig, family, weights } = validate_expression(value);
  return {
    schema_version,
    rig,
    family,
    weights: Object.fromEntries(
      ARKIT_BLENDSHAPES.filter((name) => Object.hasOwn(weights, name)).map(
        (name) => [name, weights[name]],
      ),
    ),
  };
}

/** A string that is equal for expressions with the same rig and weights. */
export const expression_signature = (value) => {
  const { rig, weights } = canonical_expression(value);
  return JSON.stringify({ rig, weights });
};

/**
 * Weights for all 52 blendshapes at `intensity` (0..1), unused ones at 0, for
 * applying to a character (morph target influences are absolute).
 */
export function expression_influences(value, intensity = 1) {
  const { weights } = validate_expression(value);
  if (
    typeof intensity !== "number" ||
    !Number.isFinite(intensity) ||
    intensity < 0 ||
    intensity > 1
  )
    fail();
  return Object.fromEntries(
    ARKIT_BLENDSHAPES.map((name) => [name, (weights[name] ?? 0) * intensity]),
  );
}

// The expression section of a record, or null for other categories.
export const expression_or_null = (record) =>
  record?.model_category === "expression"
    ? canonical_expression(record.expression)
    : null;
