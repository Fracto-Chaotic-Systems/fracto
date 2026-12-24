import assert from "node:assert/strict";
import test from "node:test";
import {
  label_of_old,
  mirror_code,
  parse_room_code,
  room_code,
  room_slug,
} from "@fracto/sdk/game/RoomCodes.js";
import { WORLD_LAYOUTS } from "@fracto/sdk/game/WorldLayouts.js";

test("a code says which world, kind, index and side", () => {
  assert.deepEqual(parse_room_code("W5-N2b"), {
    code: "W5-N2b",
    world: 5,
    torch: 5,
    letter: "N",
    kind: "node",
    index: 2,
    side: "below",
  });
  assert.equal(parse_room_code("W10-F3a").torch, 5);
  assert.equal(parse_room_code("W4-I1").side, "axis");
  for (const wrong of ["W5-N2", "W5-I1a", "w5-n2b", "W0-N1a", "W5-N0a", "W5-X1", "N2b", ""])
    assert.equal(parse_room_code(wrong), null, wrong);
});

test("codes are made, mirrored and turned into file names", () => {
  assert.equal(room_code(5, "N2b"), "W5-N2b");
  assert.throws(() => room_code(5, "N2'"));
  assert.equal(mirror_code("W5-N2b"), "W5-N2a");
  assert.equal(mirror_code("W5-I1"), null);
  assert.equal(room_slug("W5-N2b"), "w5-n2b");
  assert.deepEqual(["N2", "N2'", "I1", "N2b"].map(label_of_old), ["N2a", "N2b", "I1", "N2b"]);
});

test("every emblem of the layouts has its own code, right in every part", () => {
  const seen = new Set();
  for (const layout of WORLD_LAYOUTS)
    for (const ring of layout.rings)
      for (const emblem of ring.emblems) {
        const room = parse_room_code(emblem.code);
        assert.ok(room, emblem.code);
        assert.ok(!seen.has(emblem.code), emblem.code);
        seen.add(emblem.code);
        assert.equal(emblem.code, room_code(ring.number, emblem.label));
        assert.equal(room.torch, layout.world);
        assert.equal(room.kind, emblem.kind);
        const above = emblem.core.y > 0;
        if (room.side === "axis") assert.equal(emblem.side, "axis");
        else assert.equal(room.side, above ? "above" : "below", emblem.code);
        assert.equal(
          emblem.mirror && room_code(ring.number, emblem.mirror),
          mirror_code(emblem.code),
        );
      }
  assert.equal(seen.size, 158);
});
