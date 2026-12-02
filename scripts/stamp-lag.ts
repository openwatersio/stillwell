/**
 * How far one record's stamps run from another's of the same water, to the
 * minute: where a source's values are means, or its stamps sit off the hour,
 * this says whether the stamp is the time the level was at. `pair-check`
 * tests lags of 10 minutes and up, for a clock that is wrong; this one reads
 * lags of up to 30 minutes in steps of one.
 *
 * Each month of the year is measured on its own: the second record is read
 * along a line between its values at each of the first's times moved by a
 * lag, and the lag with the least RMS difference, its mean removed, is refined
 * with a parabola through its neighbors. The script prints the median of the
 * months' lags and their spread. A positive lag means the first record's
 * stamps run late against the second's. Two gauges a distance apart differ by
 * the tide's travel time between them as well.
 *
 *   node scripts/stamp-lag.ts <year> <source/id>=<source/id>...
 */
import { Flag } from "../src/schema.ts";
import { readObservationsBetween, readStationList } from "../src/store/parquet.ts";
import { seriesPath, stationListPath } from "../src/store/paths.ts";
import type { Sample } from "../src/types.ts";

const STORE = (process.env.STILLWELL_STORE ?? "https://stillwell.openwaters.io").replace(/\/$/, "");
const MINUTE = 60_000;
const LAGS = 30;
/** The furthest apart two values of the second record may be for a line between them. */
const BRIDGE = 20 * MINUTE;
/** The fewest values a month is measured on. */
const MIN_SHARED = 1000;

const [period, ...pairs] = process.argv.slice(2);
if (!period || !/^\d{4}$/.test(period) || !pairs.length)
  throw new Error("Usage: node scripts/stamp-lag.ts <year> <source/id>=<source/id>...");
const year = Number(period);

/** A station's good and preliminary values of the year, from every datum epoch's file, each less its own mean. */
async function load(id: string): Promise<Sample[]> {
  const [source, station] = id.split(/\/(.*)/s) as [string, string];
  const list = (await readStationList(stationListPath(STORE, source))) ?? [];
  const found = list.find((s) => s.id === id);
  if (!found) throw new Error(`${source} lists no ${id}`);
  const out: Sample[] = [];
  for (const epoch of found.epochs) {
    const rows = await readObservationsBetween(
      seriesPath(STORE, "levels", source, station, year, epoch.id),
      Date.UTC(year, 0, 1),
      Date.UTC(year + 1, 0, 1),
    );
    const kept = rows.filter(
      (o) => (o.flag === Flag.good || o.flag === Flag.preliminary) && Number.isFinite(o.level),
    );
    // Epochs differ by a datum, which a lag doesn't depend on.
    const mean = kept.reduce((sum, o) => sum + o.level, 0) / Math.max(kept.length, 1);
    out.push(...kept.map((o) => ({ time: o.time, level: o.level - mean })));
  }
  return out.sort((a, b) => a.time - b.time);
}

/** The RMS of `a` less `b` read at `a`'s times less `lag`, mean removed; null where too few times are shared. */
function rmsAt(a: readonly Sample[], b: readonly Sample[], lag: number): number | null {
  const d: number[] = [];
  let j = 0;
  for (const s of a) {
    const t = s.time - lag;
    while (j + 1 < b.length && b[j + 1]!.time <= t) j++;
    const [p, q] = [b[j], b[j + 1]];
    if (!p || !q || p.time > t || q.time < t || q.time - p.time > BRIDGE) continue;
    d.push(s.level - (p.level + ((q.level - p.level) * (t - p.time)) / (q.time - p.time)));
  }
  if (d.length < MIN_SHARED) return null;
  const mean = d.reduce((x, y) => x + y, 0) / d.length;
  return Math.sqrt(d.reduce((x, y) => x + (y - mean) ** 2, 0) / d.length);
}

/** The lag of least RMS, in minutes, refined between whole minutes; null at an end of the search. */
function lagOf(a: readonly Sample[], b: readonly Sample[]): { lag: number; rms: number } | null {
  const rms = new Map<number, number>();
  for (let m = -LAGS; m <= LAGS; m++) {
    const r = rmsAt(a, b, m * MINUTE);
    if (r === null) return null;
    rms.set(m, r);
  }
  const best = [...rms].sort((x, y) => x[1] - y[1])[0]!;
  const [lo, hi] = [rms.get(best[0] - 1), rms.get(best[0] + 1)];
  if (lo === undefined || hi === undefined) return null;
  const [y0, y1, y2] = [lo ** 2, best[1] ** 2, hi ** 2];
  const curve = y0 - 2 * y1 + y2;
  return { lag: best[0] + (curve > 0 ? (y0 - y2) / (2 * curve) : 0), rms: best[1] };
}

console.log(
  "| Year | First | Second | Months | Lag, min | Least and most | RMS at the lag, mm | Each month's lag, min |",
);
console.log("|---|---|---|---|---|---|---|---|");
for (const pair of pairs) {
  const [first, second] = pair.split("=") as [string, string];
  const [a, b] = [await load(first), await load(second)];
  const months: { month: number; lag: number; rms: number }[] = [];
  for (let m = 0; m < 12; m++) {
    const [from, to] = [Date.UTC(year, m, 1), Date.UTC(year, m + 1, 1)];
    const within = (s: Sample) => s.time >= from && s.time < to;
    const found = lagOf(
      a.filter(within),
      b.filter((s) => s.time >= from - 3_600_000 && s.time < to + 3_600_000),
    );
    if (found) months.push({ month: m + 1, ...found });
  }
  if (!months.length) {
    console.log(`| ${year} | \`${first}\` | \`${second}\` | 0 | | | | |`);
    continue;
  }
  const lags = months.map((x) => x.lag).sort((x, y) => x - y);
  const median = lags[lags.length >> 1]!;
  const rms = months.map((x) => x.rms).sort((x, y) => x - y)[months.length >> 1]!;
  console.log(
    `| ${year} | \`${first}\` | \`${second}\` | ${months.length} | ${median.toFixed(1)} | ${lags[0]!.toFixed(1)} to ${lags.at(-1)!.toFixed(1)} | ${(rms * 1000).toFixed(1)} | ${months.map((x) => `${x.month}: ${x.lag.toFixed(1)}`).join(", ")} |`,
  );
}
