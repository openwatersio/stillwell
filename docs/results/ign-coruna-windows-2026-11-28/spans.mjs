// The rule for the flagged spans, applied to the weekly fits of lags.mjs: a week counts where every reference
// with a vote puts IGN at least 8 minutes off in one direction; counting weeks at most 1 week apart form a
// span; a span needs 4 of them.
const REFERENCES = ["ign~ieo", "ign~redmar"];
const WEEK = 7 * 24 * 3_600_000;

export function spansFrom(weeks) {
  /** How far a reference's lag against IGN ranges over the 13 weeks around week `i`, where 4 have it. */
  const range = (i, pair) => {
    const lags = weeks.slice(Math.max(0, i - 6), i + 7).flatMap((w) => (w[pair] ? [w[pair].lag] : []));
    return lags.length < 4 ? null : Math.max(...lags) - Math.min(...lags);
  };
  /** A reference has no vote while its lag ranges 20 minutes or more and the other's stays under 10. */
  const unsteady = (i, pair) => {
    const own = range(i, pair);
    const other = range(i, REFERENCES.find((p) => p !== pair));
    return own !== null && other !== null && own >= 20 && other < 10;
  };
  const counts = (week, i) => {
    const present = REFERENCES.filter((p) => week[p]);
    // A week with one reference's fit alone keeps its vote.
    const voting = present.length === 2 ? present.filter((p) => !unsteady(i, p)) : present;
    const offsets = voting.map((p) => week[p].lag);
    return offsets.length > 0 && (offsets.every((x) => x >= 8) || offsets.every((x) => x <= -8));
  };
  const runs = [];
  weeks.forEach((week, i) => {
    if (!counts(week, i)) return;
    const run = runs.at(-1);
    if (run && i - run.at(-1) <= 2) run.push(i);
    else runs.push([i]);
  });
  return runs
    .filter((run) => run.length >= 4)
    .map((run) => [
      weeks[run[0]].from,
      new Date(Date.parse(weeks[run.at(-1)].from) + WEEK).toISOString().slice(0, 10),
    ]);
}
