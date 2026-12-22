// Self-play for the ally in Boxing Day chess: a weak player, advised by an ally, against
// a stronger opponent. Prints how often the player wins and how much the ally spoke.
// Usage: node test/game/simulate_boxing_day_ally.js [games] [player-level] [master-level] [flags]
// Flags: --guard (budget 12 and blocker limit 2 on the master's governors)
//        --no-dire (warnings only; the ally never names a move)
//        --heed=0.5 (chance the player reconsiders after a mild strategy warning)
//        --threat=N --strategy=N --dire=N (override BOXING_DAY_ADVICE thresholds)
// Not a test; run by hand (see game/ideas/I-0018-the-ally.md).
import {
  BOXING_DAY_ADVICE,
  advise_boxing_day_move,
  choose_boxing_day_move,
  seeded_random,
} from "@fracto/sdk/game/BoxingDayEngine.js";
import {
  BLACK,
  WHITE,
  apply_boxing_day_move,
  boxing_day_result,
  create_boxing_day_game,
} from "@fracto/sdk/game/BoxingDayRules.js";

const plain = process.argv.slice(2).filter((item) => !item.startsWith("--"));
const flags = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((item) => item.startsWith("--"))
    .map((item) => {
      const [name, value] = item.slice(2).split("=");
      return [name, value === undefined ? true : Number(value)];
    }),
);
const games = Number(plain[0] ?? 20);
const player_level = Number(plain[1] ?? 1);
const master_level = Number(plain[2] ?? 4);
const heed = flags.heed ?? 0.5;
const settings = {
  ...BOXING_DAY_ADVICE,
  ...(flags.threat !== undefined ? { threat_loss: flags.threat } : {}),
  ...(flags.strategy !== undefined ? { strategy_loss: flags.strategy } : {}),
  dire_value: flags["no-dire"]
    ? -Infinity
    : (flags.dire ?? BOXING_DAY_ADVICE.dire_value),
};
const limits = flags.guard
  ? {
      governor_move_budget: { white: null, black: 12 },
      blocker_turn_limit: { white: null, black: 2 },
    }
  : {};
const count = {
  win: 0,
  loss: 0,
  tie: 0,
  threat: 0,
  strategy: 0,
  suggestion: 0,
  moves: 0,
};
let across_player = 0;
let across_master = 0;
for (let game = 0; game < games; game++) {
  const random = seeded_random(7000 + game);
  let state = create_boxing_day_game({
    first: game % 2 ? BLACK : WHITE,
    limits,
  });
  let result = boxing_day_result(state);
  while (!result) {
    let move;
    if (state.turn === BLACK)
      move = choose_boxing_day_move(state, { level: master_level, random });
    else {
      count.moves++;
      move = choose_boxing_day_move(state, { level: player_level, random });
      // The player may think again up to three times after a warning.
      for (let attempt = 0; attempt < 3 && !move.pass; attempt++) {
        const advice = advise_boxing_day_move(state, move, settings);
        if (!advice.kind) break;
        count[advice.kind]++;
        if (advice.kind === "suggestion") {
          move = advice.move;
          break;
        }
        if (advice.kind === "strategy" && random() >= heed) break;
        move = choose_boxing_day_move(state, { level: player_level, random });
      }
    }
    state = apply_boxing_day_move(state, move);
    result = boxing_day_result(state);
  }
  across_player += result.arrived.white;
  across_master += result.arrived.black;
  count[!result.winner ? "tie" : result.winner === WHITE ? "win" : "loss"]++;
}
const per_game = (value) => (value / games).toFixed(1);
console.log(
  JSON.stringify({
    games,
    player_level,
    master_level,
    guard: Boolean(flags.guard),
    settings,
    heed,
    player_wins: count.win,
    master_wins: count.loss,
    ties: count.tie,
    across: {
      player: per_game(across_player),
      master: per_game(across_master),
    },
    per_game: {
      player_moves: per_game(count.moves),
      threat_warnings: per_game(count.threat),
      strategy_warnings: per_game(count.strategy),
      suggestions: per_game(count.suggestion),
    },
  }),
);
