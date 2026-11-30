/**
 * Measures what the Godin filter's reading across short gaps (`MAX_GAP_HOURS`
 * in src/fit/scores.ts) does to the tidal-band score, into
 * docs/results/gap-bridging.md.
 *
 * Two measurements, each on a station's good values on the hour over one year,
 * against the constants the store publishes for it:
 *   - hours removed from a record at regular intervals, scored on the hours
 *     left, against the same hours of the whole record;
 *   - a record's own gaps, scored with and without the reading across.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io node scripts/gap-check.ts
 */
import { writeFileSync } from "node:fs";
import { GAP_SPAN_HOURS, MAX_GAP_HOURS, rmsOf, tidalResiduals } from "../src/fit/scores.ts";
import { engineVersion } from "../src/fit/fit.ts";
import { readConstituents } from "../src/fit/store.ts";
import { Flag } from "../src/schema.ts";
import { readObservationsBetween } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";
import type { Sample } from "../src/types.ts";

const HOUR = 3_600_000;
/** Records to remove hours from. */
const REMOVED = [
  { id: "rws/hoekvanholland", name: "Hoek van Holland", year: 2024 },
  { id: "coops/9455920", name: "Anchorage", year: 2015 },
  { id: "coops/8410140", name: "Eastport", year: 2015 },
  { id: "coops/1612340", name: "Honolulu", year: 2015 },
  { id: "coops/8724580", name: "Key West", year: 2005 },
  { id: "coops/8761724", name: "Grand Isle", year: 2005 },
];
/** Records with many short gaps of their own, in a year with a hurricane at the gauge. */
const OWN = [
  { id: "coops/8724580", name: "Key West", year: 2005 },
  { id: "coops/8761724", name: "Grand Isle", year: 2005 },
];
const LENGTHS = [1, 2, 3, 6, 12];
/** Hours kept between removed runs: BODC's records lack an hour in every 31. */
const KEPT = GAP_SPAN_HOURS - MAX_GAP_HOURS;

const mm = (m: number) => (m * 1000).toFixed(2);
const rms = (values: number[]) => Math.sqrt(values.reduce((a, v) => a + v * v, 0) / values.length);

async function load(id: string, year: number) {
  const [source, station] = id.split(/\/(.*)/s) as [string, string];
  const rows = await readObservationsBetween(
    seriesPath(STORE, "levels", source, station, year),
    Date.UTC(year, 0, 1),
    Date.UTC(year + 1, 0, 1),
    true,
  );
  const samples: Sample[] = rows
    .filter((o) => o.flag === Flag.good && Number.isFinite(o.level))
    .map((o) => ({ time: o.time, level: o.level }));
  const candidates = await readConstituents(STORE, source);
  const constants = candidates
    .filter((c) => c.id === id && c.kept && c.amplitude_m !== null && c.phase_deg !== null)
    .map((c) => ({ name: c.name, amplitude: c.amplitude_m!, phase: c.phase_deg! }));
  if (!samples.length || !constants.length)
    throw new Error(`${id}: ${samples.length} values in ${year} and ${constants.length} constants`);
  const version = candidates.find((c) => c.id === id)!.version;
  return { samples, constants, version };
}

const lines: string[] = [
  "# Short gaps in the tidal-band score",
  "",
  `The Godin filter behind the [tidal-band RMS](../fits.md#scores) reads across gaps of up to ${MAX_GAP_HOURS} hours along a straight line, and scores only hours that have values. [\`scripts/gap-check.ts\`](../../scripts/gap-check.ts) writes this page from the store's good values on the hour, in each station's first epoch, and the constants the store publishes for it; the Fit column is the \`version\` of the fit they are from. The levels are predicted with ${engineVersion()}.`,
  "",
  "## Hours removed from a record",
  "",
  `Runs of hours are removed from a year's record with ${KEPT} hours kept between them, and read across whatever their length and number. The score on the hours left is compared with the whole record's on the same hours, where the whole record's own gaps allow one. Each cell is the change in that RMS, in mm, and in brackets the RMS of the hour-by-hour difference. Runs of ${MAX_GAP_HOURS} hours with ${KEPT} between them are the densest gaps the filter reads across: it scores no hour whose 71 hold a stretch of ${GAP_SPAN_HOURS} with more than ${MAX_GAP_HOURS} missing. Key West's and Grand Isle's 2005 hold hurricanes.`,
  "",
  `| Station | Year | Fit | RMS, mm | ${LENGTHS.map((g) => `${g} h`).join(" | ")} |`,
  `|---|---|---|---|${LENGTHS.map(() => "---").join("|")}|`,
];
for (const { id, name, year } of REMOVED) {
  const { samples, constants, version } = await load(id, year);
  const whole = tidalResiduals(constants, samples);
  const cells = LENGTHS.map((g) => {
    const left = samples.filter((s) => Math.floor(s.time / HOUR) % (KEPT + g) >= g);
    const scored = tidalResiduals(constants, left, undefined, { gap: g, inSpan: Infinity });
    const hours = [...scored.keys()].filter((h) => whole.has(h));
    if (!hours.length) throw new Error(`${id}: no hour of ${year} is scored with ${g} h removed`);
    const change = rms(hours.map((h) => scored.get(h)!)) - rms(hours.map((h) => whole.get(h)!));
    const difference = rms(hours.map((h) => scored.get(h)! - whole.get(h)!));
    return `${change >= 0 ? "+" : "−"}${mm(Math.abs(change))} (${mm(difference)})`;
  });
  lines.push(
    `| \`${id}\` ${name} | ${year} | \`${version}\` | ${mm(rmsOf(whole).rms)} | ${cells.join(" | ")} |`,
  );
}

lines.push(
  "",
  "## A record's own gaps",
  "",
  `Each year is scored reading across no gap and under the filter's limits. Without the reading across, a single missing hour takes the 70 hours around it out of the score. The last three columns are the calendar month whose returned hours have the largest RMS.`,
  "",
  `| Station | Year | Fit | Gaps of up to ${MAX_GAP_HOURS} hours | Hours scored, none read across | RMS, mm | Hours scored | RMS, mm | Hours returned | Their RMS, mm | Month | Hours returned in it | Their RMS, mm |`,
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
);
for (const { id, name, year } of OWN) {
  const { samples, constants, version } = await load(id, year);
  const before = tidalResiduals(constants, samples, undefined, { gap: 0, inSpan: 0 });
  const after = tidalResiduals(constants, samples);
  const present = new Set(samples.map((s) => Math.floor(s.time / HOUR)));
  let gaps = 0;
  for (let h = Math.min(...present), run = 0; h <= Math.max(...present); h++) {
    if (!present.has(h)) run++;
    else {
      if (run > 0 && run <= MAX_GAP_HOURS) gaps++;
      run = 0;
    }
  }
  if (!before.size) throw new Error(`${id}: no hour of ${year} is scored without reading across`);
  const returned = [...after].filter(([h]) => !before.has(h));
  const months = Map.groupBy(returned, ([h]) => new Date(h * HOUR).toISOString().slice(0, 7));
  const of = (rows: [number, number][]) => rms(rows.map(([, v]) => v));
  const [month, worst] = [...months].sort((a, b) => of(b[1]) - of(a[1]))[0] ?? [];
  if (!month || !worst) throw new Error(`${id}: ${year} has no gap the filter reads across`);
  lines.push(
    `| \`${id}\` ${name} | ${year} | \`${version}\` | ${gaps} | ${before.size} | ${mm(rmsOf(before).rms)} | ${after.size} | ${mm(rmsOf(after).rms)} | ${returned.length} | ${mm(of(returned))} | ${month} | ${worst.length} | ${mm(of(worst))} |`,
  );
}
writeFileSync("docs/results/gap-bridging.md", `${lines.join("\n")}\n`);
console.log("wrote docs/results/gap-bridging.md");
