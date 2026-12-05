// The rule for the flagged spans, applied to the weekly fits of lags.mjs: a week counts where every reference
// with a vote puts IGN at least 8 minutes off in one direction; counting weeks at most 1 week apart form a
// run; a run needs 4 of them. A span is a run widened through the weeks beside it, at most 1 week apart,
// where every reference with a vote puts IGN at least 5 minutes off in the run's direction.
const REFERENCES = ["ign~ieo", "ign~redmar"];
const WEEK = 7 * 24 * 3_600_000;
const OFF = 8;
const EDGE = 5;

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
  /** The lags of the references with a vote in week `i`. */
  const offsets = (i) => {
    const present = REFERENCES.filter((p) => weeks[i][p]);
    // A week with one reference's fit alone keeps its vote.
    const voting = present.length === 2 ? present.filter((p) => !unsteady(i, p)) : present;
    return voting.map((p) => weeks[i][p].lag);
  };
  /** Whether every vote in week `i` puts IGN at least `minutes` off in `direction` (1 late, -1 early). */
  const off = (i, direction, minutes) => {
    const lags = offsets(i);
    return lags.length > 0 && lags.every((x) => x * direction >= minutes);
  };
  const runs = [];
  weeks.forEach((_, i) => {
    const direction = off(i, 1, OFF) ? 1 : off(i, -1, OFF) ? -1 : 0;
    if (!direction) return;
    const run = runs.at(-1);
    if (run && run.direction === direction && i - run.last <= 2) run.last = i, run.count++;
    else runs.push({ first: i, last: i, count: 1, direction });
  });
  /** The nearest week beside `i`, at most 1 week apart, in which IGN is still off in the run's direction. */
  const beside = (i, step, direction) =>
    [i + step, i + 2 * step].find((j) => j >= 0 && j < weeks.length && off(j, direction, EDGE));
  const spans = [];
  for (const run of runs.filter((r) => r.count >= 4)) {
    let { first, last } = run;
    for (let j; (j = beside(first, -1, run.direction)) !== undefined; ) first = j;
    for (let j; (j = beside(last, 1, run.direction)) !== undefined; ) last = j;
    const previous = spans.at(-1);
    // Widened runs that meet, or come within a week of each other, are one span.
    if (previous && first - previous.last <= 2) previous.last = Math.max(previous.last, last);
    else spans.push({ first, last });
  }
  return spans.map(({ first, last }) => [
    weeks[first].from,
    new Date(Date.parse(weeks[last].from) + WEEK).toISOString().slice(0, 10),
  ]);
}
