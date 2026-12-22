import assert from "node:assert/strict";
import test from "node:test";
import {
  BLACK,
  BOXING_DAY_PASS,
  BOXING_DAY_RULES,
  WHITE,
  apply_boxing_day_move,
  boxing_day_move_text,
  boxing_day_moves,
  boxing_day_position_from_rows,
  boxing_day_result,
  boxing_day_rows,
  create_boxing_day_game,
  is_pawn,
  square_from_name,
} from "@fracto/sdk/game/BoxingDayRules.js";

const position = (rows, options) =>
  boxing_day_position_from_rows(rows, options);
const EMPTY = "........";
const texts = (state) => boxing_day_moves(state).map(boxing_day_move_text);
const play = (state, from, to) =>
  apply_boxing_day_move(state, {
    from: square_from_name(from),
    to: square_from_name(to),
  });

test("pawns start behind the governors and either side may move first", () => {
  const game = create_boxing_day_game();
  assert.deepEqual(boxing_day_rows(game), [
    "pppppppp",
    "rnbqkbnr",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "RNBQKBNR",
    "PPPPPPPP",
  ]);
  assert.equal(game.turn, WHITE);
  assert.equal(create_boxing_day_game({ first: BLACK }).turn, BLACK);
  assert.throws(
    () => create_boxing_day_game({ first: "red" }),
    /invalid_first/,
  );
  assert.equal(boxing_day_result(game), null);
});

test("opening: no pawn can move and five governor captures are available", () => {
  const moves = boxing_day_moves(create_boxing_day_game());
  assert.equal(moves.filter((move) => is_pawn(move.piece)).length, 0);
  assert.deepEqual(
    moves
      .filter((move) => move.captured)
      .map(boxing_day_move_text)
      .sort(),
    ["a2xa7", "c2xh7", "d2xd7", "f2xa7", "h2xh7"],
  );
  const black = boxing_day_moves(create_boxing_day_game({ first: BLACK }));
  assert.equal(black.filter((move) => move.captured).length, 5);
});

test("a governor cannot capture a pawn, and pawns block its path", () => {
  const state = position([
    EMPTY,
    EMPTY,
    EMPTY,
    "...p....",
    EMPTY,
    "...R...p",
    EMPTY,
    EMPTY,
  ]);
  const moves = texts(state);
  assert.ok(moves.includes("d3-d4"));
  assert.ok(
    !moves.some((text) => text.includes("d5")),
    "pawn is not capturable",
  );
  assert.ok(!moves.includes("d3-d6"), "cannot pass through the pawn");
  assert.ok(moves.includes("d3-g3"));
  assert.ok(!moves.some((text) => text.endsWith("h3")), "nor the pawn on h3");
  assert.throws(() => play(state, "d3", "d5"), /illegal_move/);
});

test("a governor captures governors, the king included, and play continues", () => {
  const state = position([
    EMPTY,
    "....k...",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "....R...",
    "P......p",
  ]);
  assert.ok(texts(state).includes("e2xe7"));
  const next = play(state, "e2", "e7");
  assert.equal(
    boxing_day_result(next),
    null,
    "no checkmate: the king is ordinary",
  );
  assert.equal(next.turn, BLACK);
});

test("a pawn captures pawns and governors diagonally, never straight ahead", () => {
  const state = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "..prq...",
    "...P....",
    EMPTY,
    EMPTY,
  ]);
  assert.deepEqual(texts(state).sort(), ["d3xc4", "d3xe4"]);
});

test("a pawn may move two squares only on its first move and only through empty squares", () => {
  const start = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "P.P.....",
  ]);
  assert.ok(texts(start).includes("a1-a3"));
  const moved = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "P.......",
    EMPTY,
    EMPTY,
  ]);
  assert.deepEqual(texts(moved), ["a3-a4"]);
  const blocked = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "N.......",
    EMPTY,
    "P.......",
  ]);
  assert.ok(texts(blocked).includes("a1-a2"));
  assert.ok(!texts(blocked).includes("a1-a3"));
  const black = position(
    [".......p", EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY],
    {
      turn: BLACK,
    },
  );
  assert.ok(texts(black).includes("h8-h6"));
});

test("there is no en passant", () => {
  const state = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    ".p......",
    EMPTY,
    "P.......",
  ]);
  const after = play(state, "a1", "a3");
  assert.deepEqual(texts(after), ["b3-b2"]);
});

test("a pawn reaching the far row steps off the board and is counted; no promotion", () => {
  const state = position([
    EMPTY,
    "P.......",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "p.......",
    EMPTY,
  ]);
  const after = play(state, "a7", "a8");
  assert.equal(after.arrived.white, 1);
  assert.ok(!boxing_day_rows(after).join("").includes("P"));
  assert.ok(!boxing_day_rows(after).join("").includes("Q"));
  const done = play(after, "a2", "a1");
  assert.deepEqual(boxing_day_result(done), {
    reason: "no_pawns",
    winner: null,
    arrived: { white: 1, black: 1 },
  });
});

test("a pawn can arrive by capturing, and a second pawn can land on the same square", () => {
  const state = position([
    ".r......",
    "P.......",
    "P.......",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    ".......k",
  ]);
  const first = play(state, "a7", "b8");
  assert.equal(first.arrived.white, 1);
  assert.equal(first.board[square_from_name("b8")], null);
  const second = play(play(play(first, "h1", "h2"), "a6", "a7"), "h2", "h1");
  const third = play(second, "a7", "a8");
  assert.equal(third.arrived.white, 2);
});

test("the player with more pawns across wins once no pawns remain", () => {
  const state = position([
    EMPTY,
    "P.......",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "....k...",
  ]);
  const result = boxing_day_result(play(state, "a7", "a8"));
  assert.equal(result.reason, "no_pawns");
  assert.equal(result.winner, WHITE);
});

test("a player with no legal move passes; passing is refused otherwise", () => {
  const state = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "p.......",
    "P.......",
    EMPTY,
    ".......R",
  ]);
  assert.throws(
    () => apply_boxing_day_move(state, BOXING_DAY_PASS),
    /pass_not_allowed/,
  );
  const black_stuck = play(state, "h1", "h2");
  assert.deepEqual(boxing_day_moves(black_stuck), []);
  const passed = apply_boxing_day_move(black_stuck, BOXING_DAY_PASS);
  assert.equal(passed.turn, WHITE);
});

test("a board where neither side can move ends at once, decided by pawns across", () => {
  const locked = position(
    [EMPTY, EMPTY, EMPTY, EMPTY, "p.......", "P.......", EMPTY, EMPTY],
    {
      arrived: { white: 2, black: 1 },
    },
  );
  assert.deepEqual(boxing_day_result(locked), {
    reason: "no_moves",
    winner: WHITE,
    arrived: { white: 2, black: 1 },
  });
  assert.throws(
    () => apply_boxing_day_move(locked, BOXING_DAY_PASS),
    /game_over/,
  );
});

test("a move may not return the board to a configuration already seen", () => {
  const start = position([
    ".......r",
    EMPTY,
    EMPTY,
    EMPTY,
    "p.......",
    "P.......",
    EMPTY,
    "R.......",
  ]);
  const out = play(start, "a1", "b1");
  assert.ok(!texts(out).includes("b1-a1"));
  const reply = play(out, "h8", "g8");
  // The white rook may go home: with the black rook on g8 the board is a new one.
  const home = play(reply, "b1", "a1");
  assert.ok(
    !texts(home).includes("g8-h8"),
    "black may not restore the starting board",
  );
  assert.throws(() => play(home, "g8", "h8"), /illegal_move/);
  assert.ok(texts(home).includes("g8-f8"));
});

test("a pawn move or capture starts a fresh record of configurations", () => {
  const start = position(
    [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "......p.", "RP......"],
    {
      turn: BLACK,
    },
  );
  assert.equal(start.history.length, 1);
  const after_pawn = play(start, "g2", "g1");
  assert.equal(after_pawn.history.length, 1);
  assert.equal(after_pawn.arrived.black, 1);
  const quiet = play(after_pawn, "a1", "a5");
  assert.equal(quiet.history.length, 2);
});

test("a player whose only moves would repeat the board must pass", () => {
  // The knight in the corner has two squares; once both have been used it cannot return.
  let state = position(
    [EMPTY, EMPTY, EMPTY, EMPTY, "p.......", "P.......", EMPTY, ".......N"],
    {
      turn: WHITE,
      arrived: { white: 0, black: 1 },
    },
  );
  let passes = 0;
  let result = boxing_day_result(state);
  for (let ply = 0; ply < 200 && !result; ply++) {
    const moves = boxing_day_moves(state);
    if (moves.length) state = apply_boxing_day_move(state, moves[0]);
    else {
      state = apply_boxing_day_move(state, BOXING_DAY_PASS);
      passes++;
    }
    result = boxing_day_result(state);
  }
  assert.ok(passes > 0, "black, with only a locked pawn, passes");
  assert.ok(result, "the game ends although governors remain");
  assert.ok(["no_moves", "no_progress"].includes(result.reason));
  assert.equal(result.winner, BLACK);
});

test("the quiet limit ends play when nothing progresses", () => {
  const quiet = position(
    [
      ".......r",
      EMPTY,
      EMPTY,
      EMPTY,
      "p.......",
      "P.......",
      EMPTY,
      "R.......",
    ],
    {
      quiet_plies: BOXING_DAY_RULES.quiet_ply_limit,
    },
  );
  assert.equal(boxing_day_result(quiet).reason, "no_progress");
});

test("a move is compulsory, so a lone blocker cannot hold its post", () => {
  const state = position([
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    "....p...",
    "....R...",
  ]);
  const replies = boxing_day_moves(state).map((move) =>
    texts(apply_boxing_day_move(state, move)),
  );
  assert.ok(replies.length > 0);
  for (const reply of replies)
    assert.ok(
      reply.some((text) => text.endsWith("arrives")),
      reply.join(", "),
    );
});

test("guardrails default to off, and bad settings are refused", () => {
  const game = create_boxing_day_game();
  assert.deepEqual(game.limits, {
    quiet_ply_limit: 40,
    governor_move_budget: { white: null, black: null },
    blocker_turn_limit: { white: null, black: null },
  });
  const tight = create_boxing_day_game({
    limits: {
      quiet_ply_limit: 12,
      governor_move_budget: { white: 30, black: 5 },
      blocker_turn_limit: 3,
    },
  });
  assert.equal(tight.limits.quiet_ply_limit, 12);
  assert.deepEqual(tight.limits.governor_move_budget, { white: 30, black: 5 });
  assert.deepEqual(tight.limits.blocker_turn_limit, { white: 3, black: 3 });
  assert.throws(
    () => create_boxing_day_game({ limits: { quiet_ply_limit: 0 } }),
    /invalid_limits/,
  );
  assert.throws(
    () => create_boxing_day_game({ limits: { governor_move_budget: -1 } }),
    /invalid_limits/,
  );
  assert.throws(
    () => create_boxing_day_game({ limits: { blocker_turn_limit: 1.5 } }),
    /invalid_limits/,
  );
});

test("the quiet limit is adjustable per game", () => {
  const rows = [
    ".......r",
    EMPTY,
    EMPTY,
    EMPTY,
    "p.......",
    "P.......",
    EMPTY,
    "R.......",
  ];
  const short = position(rows, {
    quiet_plies: 6,
    limits: { quiet_ply_limit: 6 },
  });
  assert.equal(boxing_day_result(short).reason, "no_progress");
  assert.equal(boxing_day_result(position(rows, { quiet_plies: 6 })), null);
});

test("a governor move budget stops quiet governor moves for that side only", () => {
  const rows = [
    "....r...",
    EMPTY,
    EMPTY,
    EMPTY,
    "p.......",
    "P.......",
    EMPTY,
    "R...R...",
  ];
  let state = position(rows, {
    limits: { governor_move_budget: { white: 2, black: null } },
  });
  state = play(state, "a1", "b1");
  state = play(state, "e8", "f8");
  state = play(state, "b1", "c1");
  assert.equal(state.governor_moves_used.white, 2);
  state = play(state, "f8", "e8");
  // White's budget is spent: no quiet governor move remains, but a capture is still allowed.
  assert.deepEqual(texts(state), ["e1xe8"]);
  const after = play(state, "e1", "e8");
  assert.equal(after.governor_moves_used.white, 2, "a capture costs nothing");
  // Black was never limited.
  assert.ok(
    boxing_day_moves(play(position(rows, { turn: BLACK }), "e8", "d8")).length >
      0,
  );
});

test("a governor that overstays in front of a pawn is recalled from the board", () => {
  // White rook e1 blocks the black pawn e2; the knight supplies white's spare moves.
  const rows = [
    EMPTY,
    EMPTY,
    EMPTY,
    "k......N",
    EMPTY,
    EMPTY,
    "....p...",
    "....R...",
  ];
  let state = position(rows, {
    limits: { blocker_turn_limit: { white: 2, black: null } },
  });
  const white = [
    ["h5", "g7"],
    ["g7", "e8"],
    ["e8", "c7"],
  ];
  const black = [
    ["a5", "a6"],
    ["a6", "b6"],
  ];
  state = play(state, ...white[0]);
  assert.equal(state.blocking[square_from_name("e1")], 1);
  state = play(state, ...black[0]);
  state = play(state, ...white[1]);
  assert.equal(state.blocking[square_from_name("e1")], 2);
  assert.equal(
    state.board[square_from_name("e1")],
    "R",
    "two turns are allowed",
  );
  state = play(state, ...black[1]);
  state = play(state, ...white[2]);
  assert.equal(
    state.board[square_from_name("e1")],
    null,
    "the third turn recalls it",
  );
  assert.equal(state.quiet_plies, 0, "a recall counts as progress");
  assert.ok(texts(state).includes("e2-e1 arrives"));
});

test("leaving the pawn's path resets the blocker's count", () => {
  const rows = [
    EMPTY,
    EMPTY,
    EMPTY,
    "k.......",
    EMPTY,
    EMPTY,
    "....p...",
    "....R...",
  ];
  let state = position(rows, { limits: { blocker_turn_limit: 2 } });
  state = play(state, "e1", "d1");
  assert.equal(state.blocking[square_from_name("e1")], undefined);
});

test("pawn moves and captures reset the quiet count", () => {
  const state = position(
    [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, "P......R"],
    {
      quiet_plies: 12,
    },
  );
  assert.equal(play(state, "h1", "h2").quiet_plies, 13);
  assert.equal(play(state, "a1", "a2").quiet_plies, 0);
});
