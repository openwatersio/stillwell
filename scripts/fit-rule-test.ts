/**
 * The test of the fit's candidate rule, as docs/fit-rule-test.md states it:
 * the store's own fit code on 121 gauges' records of 19, 5, 2 and 1 years, by
 * the rule and from the 79 candidates at a ratio of 2, each scored on the five
 * years after.
 *
 * It reads a local copy of the store (STILLWELL_STORE) once, into `--cache`,
 * and fits from there. It never writes to the store.
 *
 * Usage:
 *   STILLWELL_STORE=<copy> node scripts/fit-rule-test.ts --cache dir --extract   read each gauge's levels
 *   node scripts/fit-rule-test.ts --cache dir --list                             print the gauges
 *   node scripts/fit-rule-test.ts --cache dir --gauge id                         fit one gauge
 *   node scripts/fit-rule-test.ts --cache dir --gauge id --agency                score NOAA's constants again, from the stored fit
 *   node scripts/fit-rule-test.ts --cache dir --report                           write docs/results/fit-rule-test.{json,md}
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { Erratum } from "../src/errata.ts";
import { candidateOf } from "../src/fit/calibration.ts";
import { CANDIDATES } from "../src/fit/candidates.ts";
import { engineVersion } from "../src/fit/fit.ts";
import { rmsOf, tidalResiduals } from "../src/fit/scores.ts";
import { emptyInputs, readSeries } from "../src/fit/series.ts";
import { fitSamples, MIN_SNR } from "../src/fit/window.ts";
import { harmonicConstants } from "../src/sources/coops/index.ts";
import { sourceOf } from "../src/sources/index.ts";
import type { Sample } from "../src/types.ts";
import { openCopy, stationOf } from "./calibration-run.ts";

// prettier-ignore
/** The gauges: those the comparison of lists was measured on that have 19 years with five after. */
export const GAUGES: string[] = [
  ...["1612340", "1820000", "1770000", "8410140", "8443970", "8518750", "8545240", "8574680", "8638610", "8665530", "8724580", "8729840", "8761724", "8771450", "9410170", "9435380", "9449880", "9455920", "9462620", "9751639"].map((id) => `coops/${id}`),
  ...["AES", "ANX", "BGO", "BOO", "HAR", "HEI", "HFT", "HRO", "HVG", "KAB", "KSU", "MAY", "MSU", "NVK", "NYA", "OSC", "OSL", "RVK", "SVG", "TOS", "TRD", "TRG", "VAW", "VIK"].map((id) => `kartverket/${id}`),
  ...["vlissingen", "rilland.bath", "hoekvanholland", "ijmuiden.buitenhaven", "denhelder.marsdiep", "harlingen.waddenzee", "delfzijl"].map((id) => `rws/${id}`),
  ...["9340020", "9510070", "5990020", "9530020", "5952050"].map((id) => `pegelonline/${id}`),
  ...["700", "071", "335", "333", "331", "175", "168", "166", "169", "334", "336", "165a", "081", "684", "093", "015", "023", "103", "151", "149", "171", "370", "328", "326a", "322a", "140a", "699", "329", "386a", "389a", "355", "362", "353", "349", "364", "360", "347", "207", "830", "211", "276", "274", "579", "543a", "540", "572a", "302", "245", "055", "750a"].map((id) => `uhslc/${id}`),
  ...["3", "410", "4", "2", "37", "399", "397", "398", "94", "524", "68", "339", "300", "110"].map((id) => `refmar/${id}`),
  ...["2083", "2069", "2088", "2056", "2157", "2111", "2110"].map((id) => `smhi/${id}`),
];

const HOUR_MS = 3_600_000;
const FIRST_YEAR = 1990;
const ORIGIN = Date.UTC(FIRST_YEAR, 0, 1);
const AFTER = 5;
const LENGTHS = [19, 5, 2, 1];
/** The share of a window's or a year's hours a gauge must hold. */
const SHARE = 2 / 3;
/** The ratio the 79 candidates are cut at for the comparison: the one stored fits are from. */
const STANDARD_SNR = 2;

interface Meta {
  id: string;
  name: string;
  final_year: number;
  /** First and last years with a final value on the hour. */
  years: [number, number];
}
interface Arm {
  lines: number;
  /** Mean over the years after of the RMS of the tidal-band residual, mm. */
  outside: number;
  seconds: number;
}
interface Window {
  years: number;
  rule: Arm;
  standard: Arm;
}
interface Result {
  id: string;
  name: string;
  scored: number[];
  windows: Window[];
  /** The 19-year fit's kept names. */
  kept: string[];
  /** NOAA's published constants scored on the same years, for a CO-OPS gauge. */
  agency: { constants: number; outside: number; lacking: string[] } | null;
}

const { values } = parseArgs({
  options: {
    cache: { type: "string" },
    gauge: { type: "string" },
    extract: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
    report: { type: "boolean", default: false },
    agency: { type: "boolean", default: false },
  },
});
if (!values.cache) throw new Error("--cache is needed");
const file = (id: string) => id.replace("/", "-");
const metaPath = `${values.cache}/gauges.json`;
const seriesPath = (id: string) => `${values.cache}/series/${file(id)}.f32`;
const resultPath = (id: string) => `${values.cache}/fit-rule-test/${file(id)}.json`;
const yearHour = (year: number) => (Date.UTC(year, 0, 1) - ORIGIN) / HOUR_MS;

async function put(path: string, body: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

if (values.extract) {
  await mkdir(`${values.cache}/series`, { recursive: true });
  const metas: Meta[] = existsSync(metaPath) ? JSON.parse(await readFile(metaPath, "utf8")) : [];
  for (const sourceId of [...new Set(GAUGES.map((id) => id.split("/")[0]!))]) {
    const copy = await openCopy(sourceId);
    const metadata = sourceOf(sourceId).metadata;
    for (const id of GAUGES.filter((g) => g.startsWith(`${sourceId}/`))) {
      if (metas.some((m) => m.id === id) && existsSync(seriesPath(id))) continue;
      const station = await stationOf(copy, id);
      const series = new Float32Array(yearHour(copy.final + 1)).fill(NaN);
      let [first, last] = [Infinity, -Infinity];
      for (let year = FIRST_YEAR; year <= copy.final; year++) {
        const samples = await readSeries(
          station,
          { start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) },
          "final",
          {
            store: copy.store,
            metadata,
            years: new Map(copy.years),
            errata: copy.errata as Erratum[],
            now: copy.now,
            inputs: emptyInputs(),
          },
        );
        for (const { time, level } of samples)
          if (time % HOUR_MS === 0) series[(time - ORIGIN) / HOUR_MS] = level;
        if (samples.length) [first, last] = [Math.min(first, year), Math.max(last, year)];
      }
      if (!Number.isFinite(first)) throw new Error(`${id} has no final values on the hour`);
      await put(seriesPath(id), new Uint8Array(series.buffer));
      metas.push({ id, name: station.name, final_year: copy.final, years: [first, last] });
      await put(metaPath, JSON.stringify(metas, null, 1));
      console.error(`${id}: ${first} to ${last}`);
    }
  }
  process.exit(0);
}

const metas = JSON.parse(await readFile(metaPath, "utf8")) as Meta[];
const usable = (m: Meta) =>
  GAUGES.includes(m.id) &&
  Math.min(m.years[1], m.final_year) - AFTER + 1 - LENGTHS[0]! >= m.years[0];

if (values.list) {
  for (const m of metas) if (usable(m)) console.log(m.id);
  process.exit(0);
}

if (values.gauge) {
  const meta = metas.find((m) => m.id === values.gauge);
  if (!meta || !usable(meta)) throw new Error(`${values.gauge} has no 19 years with five after`);
  const bytes = readFileSync(seriesPath(meta.id));
  const series = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const samplesOf = (from: number, to: number): Sample[] => {
    const out: Sample[] = [];
    for (let h = yearHour(from); h < Math.min(yearHour(to), series.length); h++)
      if (Number.isFinite(series[h]!))
        out.push({ time: ORIGIN + h * HOUR_MS, level: series[h]! } as Sample);
    return out;
  };
  const scored = Math.min(meta.years[1], meta.final_year) - AFTER + 1;
  const after = Array.from({ length: AFTER }, (_, i) => scored + i)
    .map((year) => ({ year, samples: samplesOf(year, year + 1) }))
    .filter(({ year, samples }) => samples.length >= SHARE * (yearHour(year + 1) - yearHour(year)));
  type Constant = { name: string; amplitude: number; phase: number };
  const outside = (constants: Constant[]) => {
    const scores = after
      .map(({ samples }) => rmsOf(tidalResiduals(constants, samples)))
      .filter((s) => s.hours > 0 && Number.isFinite(s.rms));
    return (1000 * scores.reduce((sum, s) => sum + s.rms, 0)) / scores.length;
  };
  // `--agency` takes the fits from the gauge's stored result and scores the agency's constants again.
  const stored = values.agency
    ? (JSON.parse(await readFile(resultPath(meta.id), "utf8")) as Result)
    : null;
  const windows: Window[] = stored?.windows ?? [];
  let kept: string[] = stored?.kept ?? [];
  for (const length of stored ? [] : LENGTHS) {
    const samples = samplesOf(scored - length, scored);
    if (samples.length < SHARE * (yearHour(scored) - yearHour(scored - length))) continue;
    const arm = (choices: Parameters<typeof fitSamples>[1]): Arm & { names: string[] } => {
      const began = performance.now();
      const fit = fitSamples(samples, choices);
      return {
        lines: fit.constituents.length,
        outside: outside(fit.constituents),
        seconds: (performance.now() - began) / 1000,
        names: fit.constituents.map((c) => c.name),
      };
    };
    const { names, ...rule } = arm({});
    const { names: _, ...standard } = arm({ list: CANDIDATES, minSnr: STANDARD_SNR });
    if (length === LENGTHS[0]) kept = names;
    windows.push({ years: length, rule, standard });
    console.error(
      `${meta.id} ${length} y: ${standard.outside.toFixed(1)} → ${rule.outside.toFixed(1)} mm, ${rule.lines} lines, ${rule.seconds.toFixed(0)} s`,
    );
  }
  let agency: Result["agency"] = null;
  const [source, sourceId] = meta.id.split("/") as [string, string];
  if (source === "coops") {
    const answer = await harmonicConstants(sourceId);
    if (answer.units !== "meters" || !answer.HarmonicConstituents?.length)
      throw new Error(`NOAA gave no constants in meters for ${sourceId}`);
    const published = answer.HarmonicConstituents.map((c) => ({
      name: candidateOf(c.name)?.name ?? c.name,
      amplitude: c.amplitude,
      phase: c.phase_GMT,
    }));
    agency = {
      constants: published.length,
      outside: outside(published),
      lacking: published
        .filter((c) => c.amplitude > 0 && !kept.includes(c.name))
        .map((c) => c.name),
    };
  }
  await mkdir(`${values.cache}/fit-rule-test`, { recursive: true });
  const result: Result = {
    id: meta.id,
    name: meta.name,
    scored: after.map((a) => a.year),
    windows,
    kept,
    agency,
  };
  await put(resultPath(meta.id), JSON.stringify(result));
  process.exit(0);
}

if (!values.report) throw new Error("one of --extract, --list, --gauge and --report is needed");

/** What the same lists gave by ordinary least squares on the same records: mean gain and its standard error, mm, and the gauges left worse. */
const BEFORE: Record<number, { mean: number; se: number; worse: number }> = {
  19: { mean: -5.92, se: 1.08, worse: 0 },
  5: { mean: -5.27, se: 1.04, worse: 4 },
  2: { mean: -4.53, se: 0.93, worse: 10 },
  1: { mean: -4.27, se: 0.93, worse: 16 },
};
const HARM = 0.5;
const WORST = 10;
const results: Result[] = [];
for (const m of metas)
  if (existsSync(resultPath(m.id)))
    results.push(JSON.parse(await readFile(resultPath(m.id), "utf8")) as Result);
const f = (x: number, digits = 2) => x.toFixed(digits).replace("-", "−");
const signed = (x: number, digits = 2) => (x > 0 ? "+" : "") + f(x, digits);
const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const out: string[] = [
  "# The test of the fit's candidate rule: results",
  "",
  `Written by \`scripts/fit-rule-test.ts\` with ${engineVersion()}. ${results.length} gauges. The criteria are in [the test](../fit-rule-test.md). The rule keeps a constituent at a ratio of ${MIN_SNR}; the 79 candidates are cut at ${STANDARD_SNR}. Errors are the RMS of the tidal-band residual on the five years after a record, in millimeters.`,
  "",
  "## 1. The gain",
  "",
];
const verdicts: boolean[] = [];
const gainRows: string[][] = [];
const harmRows: string[][] = [];
for (const length of LENGTHS) {
  const rows = results.flatMap((r) => {
    const w = r.windows.find((x) => x.years === length);
    return w && Number.isFinite(w.rule.outside) && Number.isFinite(w.standard.outside)
      ? [{ r, w, d: w.rule.outside - w.standard.outside }]
      : [];
  });
  const mean = rows.reduce((s, x) => s + x.d, 0) / rows.length;
  const se = Math.sqrt(
    rows.reduce((s, x) => s + (x.d - mean) ** 2, 0) / (rows.length - 1) / rows.length,
  );
  const before = BEFORE[length]!;
  const within = Math.abs(mean - before.mean) <= before.se;
  verdicts.push(within);
  gainRows.push([
    `${length} ${length === 1 ? "year" : "years"}`,
    `${rows.length}`,
    f(mean),
    f(se),
    `${f(before.mean)} (${f(before.se)})`,
    within ? "passed" : "failed",
    `${median(rows.map((x) => x.w.standard.lines))}`,
    `${median(rows.map((x) => x.w.rule.lines))}`,
    f(median(rows.map((x) => x.w.standard.seconds)), 0),
    f(median(rows.map((x) => x.w.rule.seconds)), 0),
    f(Math.max(...rows.map((x) => x.w.rule.seconds)), 0),
  ]);
  const worse = rows.filter((x) => x.d >= HARM).sort((a, b) => b.d - a.d);
  const limit = Math.max(1, Math.floor(1.5 * before.worse));
  const harmed = worse.length <= limit && !worse.some((x) => x.d >= WORST);
  verdicts.push(harmed);
  harmRows.push([
    `${length} ${length === 1 ? "year" : "years"}`,
    `${worse.length}`,
    `${before.worse}`,
    `${limit}`,
    harmed ? "passed" : "failed",
    worse.map((x) => `${x.r.name} (\`${x.r.id}\`, ${signed(x.d, 1)})`).join(", ") || "none",
  ]);
}
out.push(
  table(
    [
      "Record",
      "Gauges",
      "Mean gain",
      "SE",
      "Measured beforehand (SE)",
      "Criterion",
      "Lines, the 79 (median)",
      "the rule",
      "Seconds a fit, the 79 (median)",
      "the rule",
      "the rule's longest",
    ],
    gainRows,
  ),
  "",
  "## 2. Harm",
  "",
  `Gauges the rule leaves worse than the 79 by ${HARM} mm or more.`,
  "",
  table(["Record", "Gauges worse", "Beforehand", "Allowed", "Criterion", "The gauges"], harmRows),
  "",
  "## 3. Against agencies' constants",
  "",
  "Neither the store's reference records nor the reference database they come from hold constants published by Rijkswaterstaat or by SHOM for REFMAR's gauges, so the criterion has no gauge to fail at, and the rule is untested against those agencies' own constants.",
  "",
  "## A further check: NOAA's constants",
  "",
  `The criteria don't include this check. NOAA's published constants are scored for its gauges on the same five years as the 19-year fits, and the check fails where the rule's error is above NOAA's by ${HARM} mm or more.`,
  "",
);
const passed = verdicts.every(Boolean);
const agencies = results.flatMap((r) => {
  const w = r.windows.find((x) => x.years === LENGTHS[0]);
  return r.agency && w ? [{ r, w, d: w.rule.outside - r.agency.outside }] : [];
});
const lost = agencies.filter((x) => x.d >= HARM);
out.push(
  table(
    [
      "Gauge",
      "NOAA's constants",
      "NOAA's error",
      "The 79's",
      "The rule's",
      "The rule's less NOAA's",
      "NOAA's that the fit lacks",
    ],
    agencies.map(({ r, w, d }) => [
      `${r.name} (\`${r.id}\`)`,
      `${r.agency!.constants}`,
      f(r.agency!.outside, 2),
      f(w.standard.outside, 2),
      f(w.rule.outside, 2),
      signed(d, 2),
      d >= HARM ? r.agency!.lacking.join(", ") || "none" : `${r.agency!.lacking.length}`,
    ]),
  ),
  "",
  lost.length
    ? `The rule's error is above NOAA's by ${HARM} mm or more at ${lost.length} of ${agencies.length} gauges: ${lost.map((x) => `${x.r.name} (${signed(x.d, 2)}, where the 79 are ${signed(x.w.standard.outside - x.r.agency!.outside, 2)})`).join(", ")}. The check failed.`
    : `The rule's error is above NOAA's by ${HARM} mm or more at none of ${agencies.length} gauges. The check passed.`,
  "",
  "## Verdict",
  "",
  (passed
    ? "The three criteria passed."
    : `${verdicts.filter((v) => !v).length} of the criteria's ${verdicts.length} parts failed.`) +
    ` The further check on NOAA's constants ${lost.length ? `failed at ${lost.length} of ${agencies.length} gauges` : "passed"}.`,
  "",
);
await mkdir("docs/results", { recursive: true });
await put("docs/results/fit-rule-test.md", out.join("\n"));
await put("docs/results/fit-rule-test.json", JSON.stringify(results, null, 1) + "\n");
console.error(
  `wrote docs/results/fit-rule-test.md: the criteria ${passed ? "passed" : "failed"}, the check on NOAA's constants ${lost.length ? "failed" : "passed"}`,
);
