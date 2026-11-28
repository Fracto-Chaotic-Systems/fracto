import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { create_component_document } from "@fracto/sdk/FractoComponentDocument.js";
import {
  current_publication,
  publication_key_from_name,
  publication_log_json,
  published_variant_document,
  rebase_component_variant,
  validate_publication_log,
  validate_publication_message,
} from "@fracto/sdk/FractoComponentPublication.js";

function fixture() {
  const document = create_component_document(randomUUID(), "Grass strip");
  const group = randomUUID();
  document.groups = [{ id: group, name: "Insects" }];
  document.objects = [
    {
      id: randomUUID(),
      asset: { id: "ladybug", revision: "a".repeat(64) },
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      group_id: group,
      motion: {
        algorithm: "facing-patrol-v1",
        distance_m: 0.04,
        speed_mps: 0.006,
      },
    },
  ];
  const variant = {
    key: "zoomies",
    name: "Zoomies",
    revision: 3,
    base: { component_id: document.id, scene_revision: 12 },
    role_groups: { walking_insects: group },
    overrides: [
      {
        target: { role: "walking_insects", property: "motion.speed_mps" },
        operation: "multiply",
        value: 8,
      },
    ],
  };
  const entry = (release, source_revision, previous_release, message) => ({
    release,
    source_revision,
    source_document_sha256: "c".repeat(64),
    previous_release,
    published_at: "2026-11-28T17:00:00.000Z",
    message,
    variants: [rebase_component_variant(variant, source_revision)],
  });
  const log = {
    schema_version: 1,
    key: "grass-strip",
    component_id: document.id,
    entries: [
      entry("b".repeat(64), 20, "a".repeat(64), "Darker shadows"),
      entry("a".repeat(64), 17, null, "First release"),
    ],
  };
  return { document, variant, log };
}

test("publication log is newest first, chained and carries variants forward", () => {
  const { log, document } = fixture();
  assert.equal(validate_publication_log(log), log);
  assert.equal(current_publication(log).release, "b".repeat(64));
  assert.equal(current_publication(null), null);
  const { document: played } = published_variant_document(
    document,
    log.entries[0],
    "zoomies",
  );
  assert.equal(played.objects[0].motion.speed_mps, 0.048);
  assert.throws(
    () => published_variant_document(document, log.entries[0], "other"),
    /unknown_published_variant/,
  );
  assert.match(publication_log_json(log), /"message": "Darker shadows"/);
});

test("publication log rejects broken chains, regressions, stale variant bases and bad fields", () => {
  for (const mutate of [
    (log) => (log.entries[0].previous_release = null),
    (log) => (log.entries[0].source_revision = 10),
    (log) => (log.entries[0].variants[0].base.scene_revision = 17),
    (log) => (log.entries[0].message = "  padded  "),
    (log) => (log.entries[0].extra = true),
    (log) => (log.entries[0].published_at = "yesterday"),
    (log) => (log.entries = []),
    (log) => (log.key = "Grass Strip"),
    (log) => log.entries[0].variants.push(log.entries[0].variants[0]),
  ]) {
    const { log } = fixture();
    mutate(log);
    assert.throws(() => validate_publication_log(log), /invalid_/);
  }
});

test("publish messages are trimmed single lines of at most 200 characters", () => {
  assert.equal(validate_publication_message("  New   ground\n "), "New ground");
  for (const bad of ["", "   ", "x".repeat(201), 3, null])
    assert.throws(
      () => validate_publication_message(bad),
      /invalid_publication_message/,
    );
});

test("publication keys come from component names", () => {
  assert.equal(publication_key_from_name("grass strip"), "grass-strip");
  assert.equal(publication_key_from_name("torch_wall"), "torch-wall");
  assert.throws(
    () => publication_key_from_name("!!!"),
    /invalid_publication_key/,
  );
});
