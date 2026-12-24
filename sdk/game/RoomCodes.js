// The one name of a torch room and of everything that belongs to it: its emblem, its docent,
// its destination for the transport craft and the files made for it (ADR-0030).
//
//   W5-N2b   World 5, second node, below the axis
//
//   W<number>  the world: the ring's own number, octaves included (W10 is in the room of torch 5)
//   N node, F freeform, I inline, D derived inline node, each counted from 1 within its world
//   a above, b below the real axis (positive and negative i); nothing for what stands on it
//
// Pure: no rendering, storage or network.

export const ROOM_KINDS = Object.freeze({
  N: "node",
  F: "freeform",
  I: "inline",
  D: "inline node",
});
const CODE = /^W([1-9]\d{0,3})-([NFID])([1-9]\d{0,2})([ab]?)$/;
const ON_AXIS = ["I", "D"];

/** The torch whose room a world is in: factors of two removed (10 -> 5). */
export function torch_of(world) {
  let torch = world;
  while (torch > 0 && torch % 2 === 0) torch /= 2;
  return torch;
}

/** What a code says, or null if it is not one. Case matters: "W5-N2b". */
export function parse_room_code(code) {
  const match = CODE.exec(String(code));
  if (!match) return null;
  const [, number, letter, index, side] = match;
  if (ON_AXIS.includes(letter) !== (side === "")) return null;
  const world = Number(number);
  return {
    code: match[0],
    world,
    torch: torch_of(world),
    letter,
    kind: ROOM_KINDS[letter],
    index: Number(index),
    side: side === "a" ? "above" : side === "b" ? "below" : "axis",
  };
}

/** The code for a world and a label within it: (5, "N2b") -> "W5-N2b". */
export function room_code(world, label) {
  const code = `W${world}-${label}`;
  if (!parse_room_code(code)) throw new Error(`Not a room: ${code}`);
  return code;
}

/** Labels before 2026-12-24 marked what is below with a prime: N2 and N2' are N2a and N2b. */
export function label_of_old(label) {
  const match = /^([NF]\d+)(['′]?)$/.exec(String(label));
  return match ? match[1] + (match[2] ? "b" : "a") : String(label);
}

/** The same room on the other side of the axis, or null on the axis. */
export function mirror_code(code) {
  const room = parse_room_code(code);
  if (!room || room.side === "axis") return null;
  return room.code.slice(0, -1) + (room.side === "above" ? "b" : "a");
}

/** The start of a file or folder name for something of this room: "w5-n2b". */
export const room_slug = (code) => {
  if (!parse_room_code(code)) throw new Error(`Not a room: ${code}`);
  return code.toLowerCase();
};
