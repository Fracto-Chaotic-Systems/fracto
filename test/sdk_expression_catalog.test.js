import test from "node:test";
import assert from "node:assert/strict";
import {
  ARKIT_BLENDSHAPES,
  EXPRESSION_FAMILIES,
  canonical_expression,
  expression_influences,
  expression_or_null,
  expression_signature,
  validate_expression,
} from "@fracto/sdk/FractoExpressionCatalog.js";
import {
  MODEL_CATEGORY_DIRECTORIES,
  catalog_category_kind,
  model_category_from_path,
  validate_model_category,
} from "@fracto/sdk/FractoEnvironmentCatalog.js";

const smile = {
  schema_version: 1,
  rig: "arkit52",
  family: "smile",
  weights: { mouthSmileRight: 0.585, mouthSmileLeft: 0.585, cheekSquintLeft: 0.7 },
};

test("expression is its own catalog kind stored under models/expressions", () => {
  assert.equal(validate_model_category("expression"), "expression");
  assert.equal(catalog_category_kind("expression"), "expression");
  assert.equal(MODEL_CATEGORY_DIRECTORIES.expression, "expressions");
  assert.equal(
    model_category_from_path("expressions/smile-soft/asset.json"),
    "expression",
  );
});

test("the ARKit list has the 52 unique blendshape names", () => {
  assert.equal(ARKIT_BLENDSHAPES.length, 52);
  assert.equal(new Set(ARKIT_BLENDSHAPES).size, 52);
  assert.ok(EXPRESSION_FAMILIES.includes("viseme"));
});

test("valid expressions pass and canonical form orders weights", () => {
  assert.equal(validate_expression(smile), smile);
  assert.deepEqual(Object.keys(canonical_expression(smile).weights), [
    "cheekSquintLeft",
    "mouthSmileLeft",
    "mouthSmileRight",
  ]);
  const neutral = { schema_version: 1, rig: "arkit52", family: "neutral", weights: {} };
  assert.equal(validate_expression(neutral), neutral);
  assert.equal(
    expression_signature(smile),
    expression_signature({ ...smile, family: "emotion" }),
  );
});

test("invalid expressions are refused", () => {
  for (const bad of [
    null,
    [],
    { ...smile, schema_version: 2 },
    { ...smile, rig: "mpfb" },
    { ...smile, family: "happy" },
    { ...smile, extra: true },
    { ...smile, weights: { mouthSmile: 0.5 } },
    { ...smile, weights: { jawOpen: 0 } },
    { ...smile, weights: { jawOpen: 1.2 } },
    { ...smile, weights: { jawOpen: -0.1 } },
    { ...smile, weights: { jawOpen: "0.5" } },
    { ...smile, weights: { jawOpen: 0.123456 } },
    { ...smile, weights: { jawOpen: Number.NaN } },
    { ...smile, weights: [] },
    { ...smile, weights: {} },
    { ...smile, family: "neutral" },
  ])
    assert.throws(() => validate_expression(bad), /invalid_expression/);
});

test("influences cover all 52 names, scaled by intensity", () => {
  const influences = expression_influences(smile, 0.5);
  assert.equal(Object.keys(influences).length, 52);
  assert.equal(influences.mouthSmileLeft, 0.2925);
  assert.equal(influences.jawOpen, 0);
  assert.throws(() => expression_influences(smile, 2), /invalid_expression/);
});

test("only expression records have an expression section", () => {
  assert.equal(expression_or_null({ model_category: "material" }), null);
  assert.deepEqual(
    expression_or_null({ model_category: "expression", expression: smile }).weights
      .mouthSmileRight,
    0.585,
  );
  assert.throws(
    () => expression_or_null({ model_category: "expression", expression: null }),
    /invalid_expression/,
  );
});
