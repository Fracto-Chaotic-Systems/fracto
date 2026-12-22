import assert from "node:assert/strict";
import test from "node:test";
import {
  BOXING_DAY_LEVELS,
  choose_boxing_day_move,
  evaluate_boxing_day,
  play_boxing_day_game,
  seeded_random,
} from "@fracto/sdk/game/BoxingDayEngine.js";
import {
  BLACK,
  BOXING_DAY_PASS,
  WHITE,
  boxing_day_moves,
  boxing_day_position_from_rows,
  boxing_day_result,
  create_boxing_day_game,
  square_from_name,
} from "@fracto/sdk/game/BoxingDayRules.js";

const EMPTY = "........";

test("every level returns a legal move for either first player", () => {
  for (const first of [WHITE, BLACK]) {
    const game = create_boxing_day_game({ first });
    const legal = boxing_day_moves(game);
    for (const level of Object.keys(BOXING_DAY_LEVELS)
      .map(Number)
      .filter((n) => n < 5)) {
      const move = choose_boxing_day_move(game, {
        level,
        random: seeded_random(level),
      });
      assert.ok(
        legal.some((item) => item.from === move.from && item.to === move.to),
      );
    }
  }
  assert.throws(
    () => choose_boxing_day_move(create_boxing_day_game(), { level: 9 }),
    /invalid_level/,
  );
});

test("the engine is reproducible with a seeded generator", () => {
  const run = () =>
    play_boxing_day_game({
      start: create_boxing_day_game(),
      levels: { white: 2, black: 2 },
      random: seeded_random(42),
    });
  const a = run();
  const b = run();
  assert.deepEqual(a.result, b.result);
  assert.equal(a.plies, b.plies);
  assert.ok(a.result, "the game reaches a result");
});

test("the engine takes an arrival when one is available", () => {
  const state = boxing_day_position_from_rows([
    EMPTY,
    "P.......",
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    EMPTY,
    ".......k",
  ]);
  const move = choose_boxing_day_move(state, {
    level: 4,
    random: seeded_random(1),
  });
  assert.equal(move.to, square_from_name("a8"));
  assert.ok(move.arrives);
});

test("the engine blocks a rival pawn before taking its own arrival, and wins", () => {
  // Arriving at once lets black arrive too (a tie). Blocking e1 first wins 1-0; the
  // knight supplies spare moves so the rook never has to leave its post.
  const start = boxing_day_position_from_rows([
    EMPTY,
    "P.......",
    EMPTY,
    ".......N",
    EMPTY,
    EMPTY,
    "....p...",
    "R.......",
  ]);
  const first = choose_boxing_day_move(start, {
    level: 4,
    random: seeded_random(1),
  });
  assert.equal(first.to, square_from_name("e1"));
  const game = play_boxing_day_game({
    start,
    levels: { white: 4, black: 4 },
    random: seeded_random(3),
  });
  assert.equal(game.result.winner, WHITE);
});

test("the engine passes when it has no move, and values arrivals above material", () => {
  const stuck = boxing_day_position_from_rows(
    [EMPTY, EMPTY, EMPTY, EMPTY, "p.......", "P.......", "R.......", EMPTY],
    { turn: BLACK },
  );
  assert.equal(choose_boxing_day_move(stuck, { level: 3 }), BOXING_DAY_PASS);
  const ahead = boxing_day_position_from_rows(
    [EMPTY, EMPTY, EMPTY, EMPTY, "p.......", "P.......", EMPTY, ".......q"],
    { arrived: { white: 1, black: 0 } },
  );
  assert.ok(evaluate_boxing_day(ahead) > 0);
});

test("a deeper level scores at least as well as a shallow one over paired games", () => {
  let strong = 0;
  let weak = 0;
  for (let seed = 1; seed <= 6; seed++) {
    for (const strong_side of [WHITE, BLACK]) {
      const weak_side = strong_side === WHITE ? BLACK : WHITE;
      const game = play_boxing_day_game({
        start: create_boxing_day_game({ first: seed % 2 ? WHITE : BLACK }),
        levels: { [strong_side]: 3, [weak_side]: 1 },
        random: seeded_random(seed * 7919),
      });
      assert.ok(boxing_day_result(game.state));
      strong += game.result.arrived[strong_side];
      weak += game.result.arrived[weak_side];
    }
  }
  assert.ok(
    strong > weak,
    `level 3 got ${strong} pawns across, level 1 got ${weak}`,
  );
});
