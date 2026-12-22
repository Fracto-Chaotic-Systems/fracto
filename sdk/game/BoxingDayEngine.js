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
// Level 0 is the opponent of last resort, who does not seem to know what the game is
// for: it gives the game away, never sending a pawn across while it has another move.
export const BOXING_DAY_LEVELS = Object.freeze({
  0: Object.freeze({ depth: 1, slip: 0, yields: true }),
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
  if (settings.yields) {
    // Keep pawns at home if possible, then play the move that is worst for itself.
    const staying = moves.filter((move) => !move.arrives);
    const pool = staying.length ? staying : moves;
    const values = move_values(state, pool, 1);
    const worst = Math.min(...values);
    const worst_moves = pool.filter((_, index) => values[index] === worst);
    return worst_moves[Math.floor(random() * worst_moves.length)];
  }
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

// How an ally judges a move the player is about to make. Losses are in the units of
// evaluate_boxing_day (an arrival is 1000; a pawn is worth roughly 60 to 250).
export const BOXING_DAY_ADVICE = Object.freeze({
  // Plies the ally looks ahead when judging strategy.
  depth: 3,
  // A move that loses at least this much to the opponent's very next reply is an
  // imminent threat: the ally warns forcefully.
  threat_loss: 150,
  // A move that looks at least this much worse than the best, over the ally's full
  // look-ahead, draws a milder warning about strategy.
  strategy_loss: 250,
  // When even the best move leaves the player at least this far behind, things are dire
  // and the ally names the move it would play.
  dire_value: -800,
});

const move_values = (state, moves, depth) =>
  moves.map(
    (move) =>
      -search(
        apply_boxing_day_move(state, move),
        depth - 1,
        -Infinity,
        Infinity,
      ),
  );

// The ally's view of `move` for the side to move. Returns
//   kind: null (no comment) | "strategy" (mild warning) | "threat" (forceful warning)
//         | "suggestion" (dire: the ally names its move),
//   loss: how much worse the move is than the best, in evaluation units,
//   reply: for a threat, the opponent's reply the player has overlooked,
//   move: for a suggestion, the move the ally would play.
// A warning never names a better move; the player keeps the decision.
export function advise_boxing_day_move(
  state,
  move,
  settings = BOXING_DAY_ADVICE,
) {
  const moves = boxing_day_moves(state);
  const index = moves.findIndex(
    (item) => item.from === move.from && item.to === move.to,
  );
  if (index < 0) throw new Error("illegal_move");
  const quiet = { kind: null, loss: 0 };
  if (moves.length < 2) return quiet;
  const deep = move_values(state, moves, settings.depth);
  const best_deep = Math.max(...deep);
  const best_index = deep.indexOf(best_deep);
  if (best_deep <= settings.dire_value && index !== best_index)
    return {
      kind: "suggestion",
      loss: best_deep - deep[index],
      move: moves[best_index],
    };
  // Two plies: this move and the opponent's immediate answer.
  const near = move_values(state, moves, 2);
  const near_loss = Math.max(...near) - near[index];
  if (near_loss >= settings.threat_loss) {
    const after = apply_boxing_day_move(state, moves[index]);
    const replies = boxing_day_moves(after);
    const reply_values = move_values(after, replies, 1);
    const reply = replies[reply_values.indexOf(Math.max(...reply_values))];
    return { kind: "threat", loss: near_loss, reply };
  }
  const loss = best_deep - deep[index];
  if (loss >= settings.strategy_loss) return { kind: "strategy", loss };
  return quiet;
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
