// Self-play for Boxing Day chess: prints how the game behaves at each level.
// Usage: node test/game/simulate_boxing_day.js [games] [white-level] [black-level] [guardrails]
// Guardrails (all optional): --quiet=N  --budget=N  --block=N for both sides, or
// --budget-white=N --budget-black=N --block-white=N --block-black=N for one side's governors.
// Not a test; run by hand when rules or the engine change (see game/specs/S-0001).
import {
  play_boxing_day_game,
  seeded_random,
} from "@fracto/sdk/game/BoxingDayEngine.js";
import {
  BLACK,
  WHITE,
  create_boxing_day_game,
} from "@fracto/sdk/game/BoxingDayRules.js";

const plain = process.argv.slice(2).filter((item) => !item.startsWith("--"));
const flags = Object.fromEntries(
  process.argv
    .slice(2)
    .filter((item) => item.startsWith("--"))
    .map((item) => {
      const [name, value] = item.slice(2).split("=");
      return [name, Number(value)];
    }),
);
const games = Number(plain[0] ?? 100);
const white_level = Number(plain[1] ?? 3);
const black_level = Number(plain[2] ?? white_level);
const side_limit = (name) => ({
  white: flags[`${name}-white`] ?? flags[name] ?? null,
  black: flags[`${name}-black`] ?? flags[name] ?? null,
});
const limits = {
  ...(flags.quiet ? { quiet_ply_limit: flags.quiet } : {}),
  governor_move_budget: side_limit("budget"),
  blocker_turn_limit: side_limit("block"),
};
const tally = { first: 0, second: 0, tie: 0, white: 0, black: 0 };
const reasons = {};
let plies = 0;
let across_first = 0;
let across_second = 0;
let across_white = 0;
let across_black = 0;
const histogram = {};
for (let game = 0; game < games; game++) {
  const first = game % 2 ? BLACK : WHITE;
  const second = first === WHITE ? BLACK : WHITE;
  const { result, plies: length } = play_boxing_day_game({
    start: create_boxing_day_game({ first, limits }),
    levels: { white: white_level, black: black_level },
    random: seeded_random(1000 + game),
  });
  plies += length;
  reasons[result.reason] = (reasons[result.reason] ?? 0) + 1;
  across_first += result.arrived[first];
  across_second += result.arrived[second];
  across_white += result.arrived.white;
  across_black += result.arrived.black;
  const total = result.arrived.white + result.arrived.black;
  histogram[total] = (histogram[total] ?? 0) + 1;
  if (!result.winner) tally.tie++;
  else {
    tally[result.winner === first ? "first" : "second"]++;
    tally[result.winner]++;
  }
}
const average = (value) => (value / games).toFixed(2);
console.log(
  JSON.stringify(
    {
      games,
      levels: { white: white_level, black: black_level },
      limits,
      wins: tally,
      average_plies: average(plies),
      pawns_across: {
        first_mover: average(across_first),
        second_mover: average(across_second),
        white: average(across_white),
        black: average(across_black),
      },
      total_across_histogram: histogram,
      endings: reasons,
    },
    null,
    1,
  ),
);
