/**
 * The hour that repeats when UK clocks go back, which CCO's raw readings can
 * put on one UTC hour (erratum `cco-repeated-hour`). On the last Sunday of
 * October, 00:00 to 02:00 UTC is sound where each of its two hours holds
 * readings of its own. Where only one hour does, or two readings fall less
 * than a minute apart, which hour a reading was taken in can't be told.
 */
const HOUR_MS = 3_600_000;
/** Closer than any CCO gauge reads: they read every 10 minutes, and some once a minute or every 5. */
const DOUBLED_MS = 60_000;

/** Midnight UTC at the start of the last Sunday of October, when UK clocks go back at 01:00 UTC. */
export function clocksGoBack(year: number): number {
  const last = Date.UTC(year, 9, 31);
  return last - new Date(last).getUTCDay() * 24 * HOUR_MS;
}

/** The two hours from 00:00 UTC on each autumn clock change whose readings, among `rows`, can't be placed. */
export function repeatedHours(rows: { time: number }[]): [number, number][] {
  const changes = new Map<number, number[]>();
  for (const { time } of rows) {
    const from = clocksGoBack(new Date(time).getUTCFullYear());
    if (time < from || time >= from + 2 * HOUR_MS) continue;
    let times = changes.get(from);
    if (!times) changes.set(from, (times = []));
    times.push(time);
  }
  const spans: [number, number][] = [];
  for (const [from, times] of [...changes].sort(([a], [b]) => a - b)) {
    times.sort((a, b) => a - b);
    const first = times.some((t) => t < from + HOUR_MS);
    const second = times.some((t) => t >= from + HOUR_MS);
    const doubled = times.some((t, i) => i > 0 && t - times[i - 1]! < DOUBLED_MS);
    if (!first || !second || doubled) spans.push([from, from + 2 * HOUR_MS]);
  }
  return spans;
}
