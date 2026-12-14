import test from "node:test";
import assert from "node:assert/strict";
import {
  mesh_address,
  mesh_endpoint,
  member_descriptor,
  membership_proposal,
} from "@fracto/sdk/terrain/Membership.js";

const proposal = () => ({
  id: "join",
  coordinator: "A",
  candidate: "C",
  group_id: "lab",
  old_revision: "old",
  old_members: ["A", "B"],
  revision: "next",
  members: [
    { id: "A", url: "http://a.lab:3000" },
    { id: "B", url: "http://b.lab:3000" },
    { id: "C", url: "http://c.lab:3000" },
  ],
  snapshots: [
    { id: "A", revision: "a", membership_revision: "old", levels: [11] },
    { id: "B", revision: "b", membership_revision: "old", levels: [12] },
    { id: "C", revision: "c", membership_revision: null, levels: [] },
  ],
});

test("membership contracts canonicalize reachable origins and fixed admin routes", () => {
  assert.equal(mesh_address("http://A.lab:3000/"), "http://a.lab:3000");
  assert.equal(mesh_endpoint("http://a.lab:3101"), "http://a.lab:3105");
  assert.equal(mesh_endpoint("http://a.lab:3106"), "http://a.lab:3105");
  assert.equal(mesh_endpoint("https://a.lab"), "https://a.lab/api/admin");
  for (const bad of [
    "file:///etc/passwd",
    "ftp://a.lab",
    "https://user:password@a.lab",
    "https://a.lab/path",
    "https://a.lab/?x=1",
  ])
    assert.throws(() => mesh_address(bad), { code: "invalid_mesh_request" });
  assert.throws(
    () =>
      member_descriptor({
        id: "A",
        url: "http://a.lab:3000",
        endpoint: "http://elsewhere.lab",
      }),
    { code: "invalid_mesh_request" },
  );
});

test("membership extends the entire old group by one unassigned candidate", () => {
  const result = membership_proposal(proposal());
  assert.deepEqual(
    result.members.map((member) => member.id),
    ["A", "B", "C"],
  );
  assert.equal(result.members[0].endpoint, "http://a.lab:3000/api/admin");
  const missing = proposal();
  missing.old_members = ["A"];
  assert.throws(() => membership_proposal(missing), {
    code: "mesh_membership_changed",
  });
  const assigned = proposal();
  assigned.snapshots[2].levels = [13];
  assert.throws(() => membership_proposal(assigned), {
    code: "mesh_join_requires_pause",
  });
  const overlap = proposal();
  overlap.snapshots[1].levels = [11];
  assert.throws(() => membership_proposal(overlap), {
    code: "overlapping_mesh_levels",
  });
  const stale = proposal();
  stale.snapshots[1].membership_revision = "different";
  assert.throws(() => membership_proposal(stale), {
    code: "mesh_membership_changed",
  });
});

test("duplicate identity, address and snapshot rows are rejected", () => {
  const duplicate = proposal();
  duplicate.members[2].id = "A";
  assert.throws(() => membership_proposal(duplicate));
  const alias = proposal();
  alias.members[2].url = alias.members[1].url;
  assert.throws(() => membership_proposal(alias), {
    code: "mesh_duplicate_server_id",
  });
  const rows = proposal();
  rows.snapshots[2].id = "B";
  assert.throws(() => membership_proposal(rows), {
    code: "invalid_mesh_request",
  });
});
