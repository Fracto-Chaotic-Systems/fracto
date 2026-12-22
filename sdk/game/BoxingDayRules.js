// Boxing Day chess: rules only. Specification: game/specs/S-0001-boxing-day-chess.md.
// Pure and deterministic: no rendering, storage, network or randomness.

// Default guardrails on governors. Each can be changed per game, and the last two per
// side, so that a player's skills can tighten them for the opponent's governors.
export const BOXING_DAY_RULES = Object.freeze({
  version: 3,
  // Plies (single moves) allowed with no pawn move, capture or recall before play ends.
  quiet_ply_limit: 40,
  // Non-capturing governor moves a side may make in the whole game; null = no limit.
  governor_move_budget: null,
  // Consecutive own turns a governor may end directly in front of the same enemy pawn;
  // ending one more recalls it from the board. null = no limit.
  blocker_turn_limit: null,
});

export const WHITE = "white";
export const BLACK = "black";

const FILES = "abcdefgh";
const HOME_ROW = "RNBQKBNR";
const KNIGHT_STEPS = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const DIAGONALS = [
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
];
const STRAIGHTS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const ALL_DIRECTIONS = [...DIAGONALS, ...STRAIGHTS];

const fail = (code) => {
  throw new Error(code);
};

export const other_side = (side) => (side === WHITE ? BLACK : WHITE);
export const piece_side = (piece) =>
  piece === piece.toUpperCase() ? WHITE : BLACK;
export const is_pawn = (piece) => piece === "P" || piece === "p";
// Every piece that is not a pawn is a governor, the king included.
export const is_governor = (piece) => !is_pawn(piece);

export const square_index = (file, rank) => rank * 8 + file;
export const square_name = (index) =>
  `${FILES[index % 8]}${Math.floor(index / 8) + 1}`;
export function square_from_name(name) {
  const file = FILES.indexOf(String(name)[0]);
  const rank = Number(String(name)[1]) - 1;
  if (String(name).length !== 2 || file < 0 || !(rank >= 0 && rank <= 7))
    fail("invalid_square");
  return square_index(file, rank);
}

const whole_or_null = (value, minimum) => {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < minimum) fail("invalid_limits");
  return value;
};

const per_side = (value, minimum) => {
  const split =
    value !== null && typeof value === "object"
      ? value
      : { white: value, black: value };
  return Object.freeze({
    white: whole_or_null(split.white, minimum),
    black: whole_or_null(split.black, minimum),
  });
};

// Accepts {quiet_ply_limit, governor_move_budget, blocker_turn_limit}. The last two take
// one number for both sides or {white, black}; a side's value governs its own governors.
export function boxing_day_limits(limits = {}) {
  const quiet = limits.quiet_ply_limit ?? BOXING_DAY_RULES.quiet_ply_limit;
  if (!Number.isInteger(quiet) || quiet < 1) fail("invalid_limits");
  return Object.freeze({
    quiet_ply_limit: quiet,
    governor_move_budget: per_side(
      limits.governor_move_budget ?? BOXING_DAY_RULES.governor_move_budget,
      0,
    ),
    blocker_turn_limit: per_side(
      limits.blocker_turn_limit ?? BOXING_DAY_RULES.blocker_turn_limit,
      1,
    ),
  });
}

function finish_state(board, turn, arrived, quiet_plies, history, extra) {
  return Object.freeze({
    board,
    turn,
    arrived,
    quiet_plies,
    history,
    ...extra,
  });
}

// White's pawns start on rank 1 behind its governors on rank 2; black mirrors this
// on ranks 8 and 7. Who moves first is decided outside the game.
export function create_boxing_day_game({ first = WHITE, limits } = {}) {
  if (first !== WHITE && first !== BLACK) fail("invalid_first_player");
  const board = new Array(64).fill(null);
  for (let file = 0; file < 8; file++) {
    board[square_index(file, 0)] = "P";
    board[square_index(file, 1)] = HOME_ROW[file];
    board[square_index(file, 6)] = HOME_ROW[file].toLowerCase();
    board[square_index(file, 7)] = "p";
  }
  return boxing_day_position(board, { turn: first, limits });
}

// Build a state from a 64-entry board (index 0 = a1, 63 = h8), for tests and puzzles.
export function boxing_day_position(
  board,
  {
    turn = WHITE,
    arrived = { white: 0, black: 0 },
    quiet_plies = 0,
    limits,
    governor_moves_used = { white: 0, black: 0 },
  } = {},
) {
  if (!Array.isArray(board) || board.length !== 64) fail("invalid_board");
  for (const piece of board)
    if (piece !== null && !"PRNBQKprnbqk".includes(piece))
      fail("invalid_piece");
  if (turn !== WHITE && turn !== BLACK) fail("invalid_turn");
  const copy = board.slice();
  const tally = Object.freeze({
    white: Number(arrived.white) || 0,
    black: Number(arrived.black) || 0,
  });
  const key = board_key(copy);
  return finish_state(copy, turn, tally, quiet_plies, Object.freeze([key]), {
    limits: boxing_day_limits(limits),
    governor_moves_used: Object.freeze({
      white: Number(governor_moves_used.white) || 0,
      black: Number(governor_moves_used.black) || 0,
    }),
    // Governor square -> own turns it has ended in front of the same enemy pawn.
    blocking: Object.freeze(
      count_blockers(copy, WHITE, count_blockers(copy, BLACK, {}, {}), {}),
    ),
  });
}

// Rows of text, rank 8 first, "." for empty: a readable way to write positions.
export function boxing_day_position_from_rows(rows, options) {
  if (!Array.isArray(rows) || rows.length !== 8) fail("invalid_rows");
  const board = new Array(64).fill(null);
  rows.forEach((row, row_index) => {
    if (typeof row !== "string" || row.length !== 8) fail("invalid_rows");
    for (let file = 0; file < 8; file++)
      if (row[file] !== ".")
        board[square_index(file, 7 - row_index)] = row[file];
  });
  return boxing_day_position(board, options);
}

export function boxing_day_rows(state) {
  const rows = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = "";
    for (let file = 0; file < 8; file++)
      row += state.board[square_index(file, rank)] ?? ".";
    rows.push(row);
  }
  return rows;
}

// A board configuration, without regard to whose turn it is.
function board_key(board) {
  let key = "";
  for (let index = 0; index < 64; index++) key += board[index] ?? ".";
  return key;
}

export const boxing_day_position_key = (state) => board_key(state.board);

function pawn_moves(board, from, side, moves) {
  const file = from % 8;
  const rank = Math.floor(from / 8);
  const step = side === WHITE ? 1 : -1;
  const home_rank = side === WHITE ? 0 : 7;
  const goal_rank = side === WHITE ? 7 : 0;
  const piece = board[from];
  const push = (to, captured, double) =>
    moves.push({
      from,
      to,
      piece,
      captured,
      arrives: Math.floor(to / 8) === goal_rank,
      double,
    });
  const ahead = rank + step;
  if (ahead < 0 || ahead > 7) return;
  if (board[square_index(file, ahead)] === null) {
    push(square_index(file, ahead), null, false);
    // Two squares on the pawn's very first move, both squares empty.
    const two = rank + 2 * step;
    if (rank === home_rank && board[square_index(file, two)] === null)
      push(square_index(file, two), null, true);
  }
  // A pawn captures diagonally forward: pawns and governors alike.
  for (const side_step of [-1, 1]) {
    const target_file = file + side_step;
    if (target_file < 0 || target_file > 7) continue;
    const to = square_index(target_file, ahead);
    const target = board[to];
    if (target !== null && piece_side(target) !== side) push(to, target, false);
  }
}

function governor_moves(board, from, side, moves) {
  const piece = board[from];
  const kind = piece.toUpperCase();
  const file = from % 8;
  const rank = Math.floor(from / 8);
  const try_square = (target_file, target_rank) => {
    if (
      target_file < 0 ||
      target_file > 7 ||
      target_rank < 0 ||
      target_rank > 7
    )
      return false;
    const to = square_index(target_file, target_rank);
    const target = board[to];
    if (target === null) {
      moves.push({
        from,
        to,
        piece,
        captured: null,
        arrives: false,
        double: false,
      });
      return true;
    }
    // A governor captures only governors. Pawns of either side simply block it.
    if (piece_side(target) !== side && is_governor(target))
      moves.push({
        from,
        to,
        piece,
        captured: target,
        arrives: false,
        double: false,
      });
    return false;
  };
  if (kind === "N") {
    for (const [df, dr] of KNIGHT_STEPS) try_square(file + df, rank + dr);
    return;
  }
  if (kind === "K") {
    for (const [df, dr] of ALL_DIRECTIONS) try_square(file + df, rank + dr);
    return;
  }
  const directions =
    kind === "B" ? DIAGONALS : kind === "R" ? STRAIGHTS : ALL_DIRECTIONS;
  for (const [df, dr] of directions)
    for (let distance = 1; distance < 8; distance++)
      if (!try_square(file + df * distance, rank + dr * distance)) break;
}

function side_moves(board, side) {
  const moves = [];
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (piece === null || piece_side(piece) !== side) continue;
    if (is_pawn(piece)) pawn_moves(board, from, side, moves);
    else governor_moves(board, from, side, moves);
  }
  return moves;
}

// The board key after a quiet move, made from the current key without rebuilding it.
function key_after(current, move) {
  const low = Math.min(move.from, move.to);
  const high = Math.max(move.from, move.to);
  const at = (index) => (index === move.from ? "." : move.piece);
  return (
    current.slice(0, low) +
    at(low) +
    current.slice(low + 1, high) +
    at(high) +
    current.slice(high + 1)
  );
}

// A quiet (non-capturing) governor move is barred when it would return the board to a
// configuration already seen, or when its side has used up its governor move budget.
// Pawn moves and captures are never barred.
function barred(state, move, side) {
  if (move.captured !== null || is_pawn(move.piece)) return false;
  const budget = state.limits.governor_move_budget[side];
  if (budget !== null && state.governor_moves_used[side] >= budget) return true;
  const seen = state.history;
  return (
    seen.length > 1 && seen.includes(key_after(seen[seen.length - 1], move))
  );
}

// Governors of `side` standing directly in front of an enemy pawn, with the number of
// own turns each has ended there. `advance` adds this turn for the side that just moved.
function count_blockers(board, side, into, previous, advance = false) {
  const pawn = side === WHITE ? "p" : "P";
  // A black pawn moves down the board, so its blocker stands one rank below it.
  const toward_pawn = side === WHITE ? 8 : -8;
  for (let index = 0; index < 64; index++) {
    const piece = board[index];
    if (piece === null || is_pawn(piece) || piece_side(piece) !== side)
      continue;
    if (board[index + toward_pawn] !== pawn) continue;
    into[index] = (previous[index] ?? 0) + (advance ? 1 : 0);
  }
  return into;
}

// Every legal move for the side to move. There is no check, so a move is legal if the
// piece can make it and no guardrail bars it. An empty list means the player must pass.
export const boxing_day_moves = (state) =>
  side_moves(state.board, state.turn).filter(
    (move) => !barred(state, move, state.turn),
  );

// True when the given side would have a legal move if it were its turn.
const side_can_move = (state, side) =>
  side_moves(state.board, side).some((move) => !barred(state, move, side));

export const BOXING_DAY_PASS = Object.freeze({ pass: true });

function count_pawns(board) {
  let count = 0;
  for (const piece of board) if (piece !== null && is_pawn(piece)) count++;
  return count;
}

// After `mover` has finished its turn: count its blockers, recall any that have
// overstayed, and keep the other side's counts for blockers that still stand.
function settle_blockers(board, mover, previous, limits) {
  const next = {};
  count_blockers(board, mover, next, previous, true);
  const limit = limits.blocker_turn_limit[mover];
  let recalled = 0;
  if (limit !== null)
    for (const key of Object.keys(next))
      if (next[key] > limit) {
        board[Number(key)] = null;
        delete next[key];
        recalled++;
      }
  const still = {};
  count_blockers(board, other_side(mover), still, previous);
  return { blocking: Object.freeze({ ...next, ...still }), recalled };
}

// Play a move and return the next state. `move` is one of boxing_day_moves(state),
// or {from, to} naming one, or BOXING_DAY_PASS when the player has no legal move.
export function apply_boxing_day_move(state, move) {
  if (boxing_day_result(state)) fail("game_over");
  const legal = boxing_day_moves(state);
  const mover = state.turn;
  const turn = other_side(mover);
  const board = state.board.slice();
  let arrived = state.arrived;
  let used = state.governor_moves_used;
  let progress = false;
  if (move && move.pass) {
    if (legal.length) fail("pass_not_allowed");
  } else {
    const chosen = legal.find(
      (candidate) => candidate.from === move?.from && candidate.to === move?.to,
    );
    if (!chosen) fail("illegal_move");
    board[chosen.from] = null;
    if (chosen.arrives) {
      // The pawn steps off the board and is counted; the square stays free.
      board[chosen.to] = null;
      arrived = Object.freeze({ ...arrived, [mover]: arrived[mover] + 1 });
    } else board[chosen.to] = chosen.piece;
    progress = is_pawn(chosen.piece) || chosen.captured !== null;
    if (!progress) used = Object.freeze({ ...used, [mover]: used[mover] + 1 });
  }
  const { blocking, recalled } = settle_blockers(
    board,
    mover,
    state.blocking,
    state.limits,
  );
  // Pawn moves, captures and recalls cannot be undone, so earlier configurations cannot
  // recur. A pass leaves the board as it is and is not a return.
  const changed = !(move && move.pass) || recalled > 0;
  const fresh = progress || recalled > 0;
  const history = fresh
    ? Object.freeze([board_key(board)])
    : changed
      ? Object.freeze([...state.history, board_key(board)])
      : state.history;
  return finish_state(
    changed ? board : state.board,
    turn,
    arrived,
    fresh ? 0 : state.quiet_plies + 1,
    history,
    { limits: state.limits, governor_moves_used: used, blocking },
  );
}

// null while play continues; otherwise why it ended and who won (null = tie).
export function boxing_day_result(state) {
  let reason = null;
  if (count_pawns(state.board) === 0) reason = "no_pawns";
  else if (state.quiet_plies >= state.limits.quiet_ply_limit)
    reason = "no_progress";
  else if (!side_can_move(state, WHITE) && !side_can_move(state, BLACK))
    reason = "no_moves";
  if (!reason) return null;
  const { white, black } = state.arrived;
  return {
    reason,
    winner: white === black ? null : white > black ? WHITE : BLACK,
    arrived: { white, black },
  };
}

// "a2-a7", "b1xa2", "c7-c8 arrives": a plain record of a move for logs and tests.
export function boxing_day_move_text(move) {
  if (move.pass) return "pass";
  const link = move.captured ? "x" : "-";
  return `${square_name(move.from)}${link}${square_name(move.to)}${move.arrives ? " arrives" : ""}`;
}
