// Boxing Day chess: a computer opponent. Specification: game/specs/S-0001-boxing-day-chess.md.
// It plays through the same rules module as the player and sees nothing the player cannot.

import {
  BLACK,
  BOXING_DAY_PASS,
  WHITE,
  apply_boxing_day_move,
  boxing_day_moves,
  boxing_day_result,
  is_pawn,
  other_side,
  piece_side,
} from "./BoxingDayRules.js";

// Sliding difficulty. `depth` is how many plies the engine looks ahead; `slip` is the
// chance that it plays a random legal move instead of its best one.
export const BOXING_DAY_LEVELS = Object.freeze({
  1: Object.freeze({ depth: 1, slip: 0.5 }),
  2: Object.freeze({ depth: 1, slip: 0.15 }),
  3: Object.freeze({ depth: 2, slip: 0.05 }),
  4: Object.freeze({ depth: 3, slip: 0 }),
  5: Object.freeze({ depth: 4, slip: 0 }),
});

const ARRIVAL = 1000;
const GOVERNOR_VALUE = { Q: 14, R: 10, B: 7, N: 7, K: 6 };

function side_score(board, side) {
  let score = 0;
  const forward = side === WHITE ? 1 : -1;
  for (let index = 0; index < 64; index++) {
    const piece = board[index];
    if (piece === null || piece_side(piece) !== side) continue;
    if (!is_pawn(piece)) {
      score += GOVERNOR_VALUE[piece.toUpperCase()];
      continue;
    }
    const file = index % 8;
    const rank = Math.floor(index / 8);
    const advanced = side === WHITE ? rank : 7 - rank;
    score += 60 + 12 * advanced;
    // A pawn is worth more with a clear run and less while something stands on its path.
    let clear = true;
    for (let r = rank + forward; r >= 0 && r <= 7; r += forward)
      if (board[r * 8 + file] !== null) {
        clear = false;
        break;
      }
    if (clear) score += 40 + 10 * advanced;
    else if (board[(rank + forward) * 8 + file] !== null) score -= 10;
  }
  return score;
}

// Value of a position for the side to move: arrivals first, then pawns and governors.
export function evaluate_boxing_day(state) {
  const me = state.turn;
  const them = other_side(me);
  return (
    ARRIVAL * (state.arrived[me] - state.arrived[them]) +
    side_score(state.board, me) -
    side_score(state.board, them)
  );
}

function final_value(state, result) {
  const me = state.turn;
  const margin = result.arrived[me] - result.arrived[other_side(me)];
  return ARRIVAL * 10 * margin;
}

const order_moves = (moves) =>
  moves
    .slice()
    .sort(
      (a, b) =>
        (b.arrives ? 4 : 0) +
        (b.captured ? 2 : 0) +
        (is_pawn(b.piece) ? 1 : 0) -
        ((a.arrives ? 4 : 0) +
          (a.captured ? 2 : 0) +
          (is_pawn(a.piece) ? 1 : 0)),
    );

function search(state, depth, alpha, beta) {
  const result = boxing_day_result(state);
  if (result) return final_value(state, result);
  if (depth === 0) return evaluate_boxing_day(state);
  const moves = boxing_day_moves(state);
  if (!moves.length)
    return -search(
      apply_boxing_day_move(state, BOXING_DAY_PASS),
      depth - 1,
      -beta,
      -alpha,
    );
  let best = -Infinity;
  for (const move of order_moves(moves)) {
    const value = -search(
      apply_boxing_day_move(state, move),
      depth - 1,
      -beta,
      -alpha,
    );
    if (value > best) best = value;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Choose a move for the side to move. Returns BOXING_DAY_PASS when there is none.
// `random` is injectable so that play can be reproduced in tests and simulations.
export function choose_boxing_day_move(
  state,
  { level = 3, random = Math.random } = {},
) {
  const settings = BOXING_DAY_LEVELS[level];
  if (!settings) throw new Error("invalid_level");
  if (boxing_day_result(state)) throw new Error("game_over");
  const moves = boxing_day_moves(state);
  if (!moves.length) return BOXING_DAY_PASS;
  if (settings.slip > 0 && random() < settings.slip)
    return moves[Math.floor(random() * moves.length)];
  let best_value = -Infinity;
  let best_moves = [];
  for (const move of order_moves(moves)) {
    const value = -search(
      apply_boxing_day_move(state, move),
      settings.depth - 1,
      -Infinity,
      Infinity,
    );
    if (value > best_value) {
      best_value = value;
      best_moves = [move];
    } else if (value === best_value) best_moves.push(move);
  }
  // Equal moves are chosen between at random so that games differ.
  return best_moves[Math.floor(random() * best_moves.length)];
}

// Small seedable generator for reproducible games (mulberry32).
export function seeded_random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Play a whole game between two levels; used by tests and by the simulation script.
export function play_boxing_day_game({
  first = WHITE,
  levels = { [WHITE]: 3, [BLACK]: 3 },
  random = Math.random,
  start,
  max_plies = 2000,
} = {}) {
  let state = start;
  if (!state) throw new Error("start_required");
  let plies = 0;
  let result = boxing_day_result(state);
  while (!result && plies < max_plies) {
    const move = choose_boxing_day_move(state, {
      level: levels[state.turn],
      random,
    });
    state = apply_boxing_day_move(state, move);
    plies++;
    result = boxing_day_result(state);
  }
  return { result, plies, state, first };
}
