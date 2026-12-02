/**
 * The check that another build of `@slackwater/engine` fits as the installed
 * one does: `fitSamples` on the records the test of the candidate rule fitted
 * (docs/fit-rule-test.md), by each engine, compared against the criteria
 * below. A change to the engine's arithmetic, such as a faster solver, passes
 * it before a store's fits are made with it.
 *
 * Criteria, for every gauge and record length the rule test fitted:
 * 1. The same constituents are kept, under the same names in the same order.
 * 2. Each kept constituent's amplitude is within 0.01 mm of the reference's,
 *    and its phase within 0.01°.
 * 3. The score on each year after the record, the RMS of the tidal-band
 *    residual, is within 0.01 mm of the reference's.
 * Every other difference (each candidate's verdict, its SNR and intervals,
 * z0, the RMS, the yearly scatter) is reported with its largest size. A gauge
 * of the rule test's report or a length either run lacks, a fit at another
 * cut, or a value anywhere that isn't a finite number where the other run has
 * one, fails the check, which exits nonzero.
 *
 * Usage:
 *   node scripts/fit-equivalence.ts --cache dir --out dir --label name [--engine pkg] --run [--jobs n]
 *   node scripts/fit-equivalence.ts --cache dir --out dir --label name --gauge id
 *   node scripts/fit-equivalence.ts --cache dir --out dir --compare reference candidate
 *
 * The rule test's report (docs/results/fit-rule-test.json) names the gauges,
 * the years after each record and the lengths fitted; `--cache` is the rule
 * test's cache, which holds their hourly series and record years. `--run` fits
 * every gauge, one process each, into `<out>/<label>/`, with the engine
 * package in the directory `--engine` (its `dist/index.js`), or the installed
 * one without it, and keeps a gauge's result where that build fitted it at
 * the rule test's cut with the same `src/fit/`. `--compare` writes
 * docs/results/fit-equivalence.md, fails where the report's scored years
 * aren't the five after the cache's cut, and refuses two runs that share a
 * build or a run that holds more than one build or `src/fit/`.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Sample } from "../src/types.ts";

const HOUR_MS = 3_600_000;
/** The rule test's hourly grid starts here. */
const ORIGIN = Date.UTC(1990, 0, 1);
/** Millimeters and degrees: the criteria's tolerances. */
const AMPLITUDE_MM = 0.01;
const PHASE_DEG = 0.01;
const SCORE_MM = 0.01;

interface Window {
  years: number;
  hours: number;
  seconds: number;
  z0: number;
  rms: number;
  kept: { name: string; amplitude: number; phase: number }[];
  candidates: {
    name: string;
    kept: boolean;
    reason: string | null;
    snr: number | null;
    amplitudeInterval: number | null;
    phaseInterval: number | null;
  }[];
  yearly: unknown;
  /** RMS of the tidal-band residual on each year after the record, in meters. */
  scores: { year: number; rms: number | null }[];
}
interface Result {
  id: string;
  engine: string;
  /** The first 12 hex digits of the SHA-256 of the engine build's entry point. */
  build?: string;
  /** Where the records end: the first year the rule test scores. */
  cut?: number;
  /** What `fitSamples` let each fit keep of its rows, `ROW_CACHE_BYTES`. */
  rowCacheBytes?: number;
  /** A digest of `src/fit/` when the gauge was fitted. */
  code?: string;
  /** Peak resident memory of the process, MB. */
  peakMB: number;
  windows: Window[];
}

const { values, positionals } = parseArgs({
  options: {
    cache: { type: "string" },
    out: { type: "string" },
    label: { type: "string" },
    engine: { type: "string" },
    gauge: { type: "string" },
    run: { type: "boolean", default: false },
    jobs: { type: "string" },
    compare: { type: "boolean", default: false },
  },
  allowPositionals: true,
});
/** The rule test's cache names a gauge's series this way. */
const seriesFile = (id: string) => id.replace("/", "-");
/** A result's file, one to a gauge whatever its ID holds. */
const resultFile = (id: string) => `${encodeURIComponent(id)}.json`;
/** A digest of an engine build's entry point, which names the build where versions don't. */
const buildOf = (entry: string) =>
  createHash("sha256").update(readFileSync(entry)).digest("hex").slice(0, 12);
/** The entry point the gauge processes load: `--engine`'s, or the installed engine's, resolved without loading it. */
const entryPoint = () =>
  values.engine
    ? `${values.engine}/dist/index.js`
    : fileURLToPath(import.meta.resolve("@slackwater/engine"));
/** The first year the rule test scores a gauge on, as it works it out: five years back from its last. */
function cutOf(cache: string, id: string): number {
  const metas = JSON.parse(readFileSync(`${cache}/gauges.json`, "utf8")) as {
    id: string;
    final_year: number;
    years: [number, number];
  }[];
  const meta = metas.find((m) => m.id === id);
  if (!meta) throw new Error(`the rule test's cache has no ${id}`);
  return Math.min(meta.years[1], meta.final_year) - 5 + 1;
}
if (values.label !== undefined && !/^[\w.-]+$/.test(values.label))
  throw new Error("--label is a plain name");
if (values.label === "." || values.label === "..") throw new Error("--label is a plain name");
const yearHour = (year: number) => (Date.UTC(year, 0, 1) - ORIGIN) / HOUR_MS;

async function put(path: string, body: string): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

/** A digest of the fit's code, so a change to it fits a gauge again. */
const codeDigest = () => {
  const dir = fileURLToPath(new URL("../src/fit/", import.meta.url));
  const hash = createHash("sha256");
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .sort())
    hash.update(f).update(readFileSync(`${dir}${f}`));
  return hash.digest("hex").slice(0, 12);
};

interface RuleResult {
  id: string;
  scored: number[];
  windows: { years: number }[];
}
/**
 * Each gauge of the rule test's committed report, the years after its records
 * and the lengths fitted, so a partial or changing cache can't shrink the check.
 */
const ruleResults = (): RuleResult[] =>
  JSON.parse(
    readFileSync(new URL("../docs/results/fit-rule-test.json", import.meta.url), "utf8"),
  ) as RuleResult[];

if (values.gauge) {
  // Read before the fit's code loads, so a change made while it runs isn't recorded as what fitted.
  // Two builds can carry one version, so the build's digest names it too.
  const build = buildOf(fileURLToPath(import.meta.resolve("@slackwater/engine")));
  const code = codeDigest();
  // Imported here, so `--run` and `--compare` load no engine: `--run`'s processes each load the one it names.
  const { engineVersion } = await import("../src/fit/fit.ts");
  const { rmsOf, tidalResiduals } = await import("../src/fit/scores.ts");
  const { fitSamples, ROW_CACHE_BYTES } = await import("../src/fit/window.ts");
  if (!values.cache || !values.out || !values.label)
    throw new Error("--cache, --out and --label are needed");
  const rule = ruleResults().find((r) => r.id === values.gauge);
  if (!rule) throw new Error(`the rule test fitted no ${values.gauge}`);
  const bytes = readFileSync(`${values.cache}/series/${seriesFile(rule.id)}.f32`);
  const series = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  // How far from its hour each value is stamped, in ms, as the rule test's cache keeps it.
  const stampsPath = `${values.cache}/series/${seriesFile(rule.id)}.i32`;
  if (!existsSync(stampsPath))
    throw new Error(`${stampsPath} is missing; run the rule test's --extract again`);
  const stamps = readFileSync(stampsPath);
  const offsets = new Int32Array(stamps.buffer, stamps.byteOffset, stamps.byteLength / 4);
  const samplesOf = (from: number, to: number): Sample[] => {
    const out: Sample[] = [];
    for (let h = yearHour(from); h < Math.min(yearHour(to), series.length); h++)
      if (Number.isFinite(series[h]!))
        out.push({ time: ORIGIN + h * HOUR_MS + offsets[h]!, level: series[h]! } as Sample);
    return out;
  };
  // The records end where the rule test's scored years begin, though it scored only those
  // years with enough hours.
  const first = cutOf(values.cache, rule.id);
  const after = rule.scored.map((year) => ({ year, samples: samplesOf(year, year + 1) }));
  const windows: Window[] = [];
  for (const { years } of rule.windows) {
    const samples = samplesOf(first - years, first);
    const began = performance.now();
    const fit = fitSamples(samples);
    const seconds = (performance.now() - began) / 1000;
    const byName = new Map(fit.fitted.map((c) => [c.name, c]));
    windows.push({
      years,
      hours: fit.hours,
      seconds,
      z0: fit.z0,
      rms: fit.rms,
      kept: fit.constituents.map(({ name, amplitude, phase }) => ({ name, amplitude, phase })),
      candidates: fit.verdicts.map((v) => ({
        name: v.name,
        kept: v.kept,
        reason: v.reason,
        snr: byName.get(v.name)?.snr ?? v.snr,
        amplitudeInterval: byName.get(v.name)?.amplitudeInterval ?? null,
        phaseInterval: byName.get(v.name)?.phaseInterval ?? null,
      })),
      yearly: fit.yearly,
      scores: after.map(({ year, samples }) => {
        const score = rmsOf(tidalResiduals(fit.constituents, samples));
        return { year, rms: score.hours > 0 && Number.isFinite(score.rms) ? score.rms : null };
      }),
    });
    console.error(
      `${rule.id} ${years} y: ${fit.constituents.length} kept, ${seconds.toFixed(1)} s`,
    );
  }
  const dir = `${values.out}/${values.label}`;
  await mkdir(dir, { recursive: true });
  const result: Result = {
    id: rule.id,
    engine: `${engineVersion()} (build ${build})`,
    build,
    cut: first,
    rowCacheBytes: ROW_CACHE_BYTES,
    code,
    peakMB: Math.round(process.resourceUsage().maxRSS / 1024),
    windows,
  };
  await put(`${dir}/${resultFile(rule.id)}`, JSON.stringify(result));
  process.exit(0);
}

if (values.run) {
  if (!values.cache || !values.out || !values.label)
    throw new Error("--cache, --out and --label are needed");
  const jobs = Number(values.jobs ?? Math.max(1, availableParallelism() >> 1));
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error("--jobs is a whole number from 1");
  const build = buildOf(entryPoint());
  const code = codeDigest();
  // A gauge's result is kept only where this build fitted it at the rule test's cut, with this code.
  const current = (id: string) => {
    const path = `${values.out}/${values.label}/${resultFile(id)}`;
    if (!existsSync(path)) return false;
    const r = JSON.parse(readFileSync(path, "utf8")) as Result;
    return r.build === build && r.cut === cutOf(values.cache!, id) && r.code === code;
  };
  const script = fileURLToPath(import.meta.url);
  const hook = fileURLToPath(new URL("./engine-hook.ts", import.meta.url));
  const queue = ruleResults()
    .map((r) => r.id)
    .filter((id) => !current(id))
    .sort();
  let failed = 0;
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      // So a fit that fails leaves no earlier result for --compare to read.
      rmSync(`${values.out}/${values.label}/${resultFile(id)}`, { force: true });
      const args = [
        ...(values.engine ? ["--import", hook] : []),
        script,
        ...[
          "--cache",
          values.cache!,
          "--out",
          values.out!,
          "--label",
          values.label!,
          "--gauge",
          id,
        ],
      ];
      const env = { ...process.env, ...(values.engine ? { STILLWELL_ENGINE: values.engine } : {}) };
      const code = await new Promise<number | null>((done) =>
        spawn(process.execPath, args, { env, stdio: "inherit" }).on("close", done),
      );
      if (code !== 0) {
        failed++;
        console.error(`${id}: exited ${code}`);
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  process.exit(failed ? 1 : 0);
}

if (!values.compare) throw new Error("one of --gauge, --run and --compare is needed");
if (!values.cache || !values.out || positionals.length !== 2)
  throw new Error("--compare takes --cache, --out and two labels");
for (const label of positionals)
  if (!/^[\w.-]+$/.test(label) || label === "." || label === "..")
    throw new Error("labels are plain names");
const [reference, candidate] = positionals as [string, string];
const read = (label: string) => {
  const results = new Map<string, Result>();
  for (const f of readdirSync(`${values.out}/${label}`).filter((f) => f.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(`${values.out}/${label}/${f}`, "utf8")) as Result;
    if (results.has(r.id)) throw new Error(`${label} holds two results for ${r.id}`);
    results.set(r.id, r);
  }
  return results;
};
const [before, after] = [read(reference), read(candidate)];
// The rule test's gauges and lengths, which both runs must have fitted.
const expected = ruleResults();
const buildsOf = (results: Map<string, Result>) =>
  new Set([...results.values()].map((r) => r.build ?? /\(build (\w+)\)/.exec(r.engine)?.[1]));
for (const [label, results] of [
  [reference, before],
  [candidate, after],
] as const)
  if (buildsOf(results).size > 1)
    throw new Error(`${label} holds fits by builds ${[...buildsOf(results)].join(", ")}`);
// A run stopped partway after a change to the fit's code holds results of two versions of it.
for (const [label, results] of [
  [reference, before],
  [candidate, after],
] as const) {
  const codes = new Set([...results.values()].map((r) => r.code));
  if (codes.size > 1) throw new Error(`${label} holds fits by more than one src/fit/`);
}
const shared = [...buildsOf(before)].filter((b) => buildsOf(after).has(b));
if (shared.length)
  throw new Error(`both runs hold fits by build ${shared.join(", ")}: compare two builds`);
const angle = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** The largest difference between two values of the same shape, over every number in them. */
const deepest = (a: unknown, b: unknown): number => {
  if (typeof a === "number" && typeof b === "number")
    return a === b || (Number.isNaN(a) && Number.isNaN(b)) ? 0 : Math.abs(a - b);
  if (a && b && typeof a === "object" && typeof b === "object") {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return Math.max(
      0,
      ...[...keys].map((k) =>
        deepest((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
      ),
    );
  }
  return a === b ? 0 : Infinity;
};
const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};
const f = (x: number, digits = 1) => (Number.isFinite(x) ? x.toPrecision(digits + 1) : String(x));
const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");

interface Row {
  id: string;
  years: number;
  sameKept: boolean;
  amplitudeMm: number;
  phaseDeg: number;
  scoreMm: number;
  verdicts: number;
  snr: number;
  intervalMm: number;
  phaseIntervalDeg: number;
  z0Mm: number;
  rmsMm: number;
  yearly: number;
  seconds: [number, number];
}
const rows: Row[] = [];
const missing: string[] = [];
// A number to compare, or nothing where a run gave none or one that isn't finite.
const value = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const differ = (x: unknown, y: unknown, scale = 1) => {
  const [a, b] = [value(x), value(y)];
  if (a === null || b === null) return x === null && y === null ? 0 : Infinity;
  return scale * Math.abs(a - b);
};
for (const rule of expected) {
  const { id } = rule;
  const [a, b] = [before.get(id), after.get(id)];
  if (!a || !b) {
    missing.push(`${id} (no ${!a ? reference : candidate} result)`);
    continue;
  }
  const cut = cutOf(values.cache, id);
  if (a.cut !== cut)
    missing.push(`${id} (${reference} cut at ${a.cut ?? "an unrecorded year"}, not ${cut})`);
  if (b.cut !== cut)
    missing.push(`${id} (${candidate} cut at ${b.cut ?? "an unrecorded year"}, not ${cut})`);
  // The report's scored years are the five after the record, though some lack the hours to score.
  if (rule.scored.some((year) => year < cut || year >= cut + 5))
    missing.push(`${id} (scored on ${rule.scored.join(", ")}, not the five years from ${cut})`);
  for (const { years } of rule.windows) {
    const [wa, wb] = [
      a.windows.find((w) => w.years === years),
      b.windows.find((w) => w.years === years),
    ];
    if (!wa || !wb) {
      missing.push(`${id} at ${years} years (no ${!wa ? reference : candidate} fit)`);
      continue;
    }
    const kept = new Map(wb.kept.map((c) => [c.name, c]));
    const both = wa.kept.flatMap((c) =>
      kept.has(c.name) ? [[c, kept.get(c.name)!] as const] : [],
    );
    const verdict = new Map(wb.candidates.map((c) => [c.name, c]));
    rows.push({
      id,
      years: wa.years,
      sameKept: wa.kept.map((c) => c.name).join() === wb.kept.map((c) => c.name).join(),
      amplitudeMm: Math.max(0, ...both.map(([x, y]) => differ(x.amplitude, y.amplitude, 1000))),
      phaseDeg: Math.max(
        0,
        ...both.map(([x, y]) =>
          value(x.phase) === null || value(y.phase) === null ? Infinity : angle(x.phase, y.phase),
        ),
      ),
      scoreMm: Math.max(
        0,
        ...wa.scores.map((s, i) => {
          const t = wb.scores[i];
          if (!t || t.year !== s.year || wb.scores.length !== wa.scores.length) return Infinity;
          return differ(s.rms, t.rms, 1000);
        }),
      ),
      verdicts: wa.candidates.filter((c) => {
        const d = verdict.get(c.name);
        return !d || d.kept !== c.kept || d.reason !== c.reason;
      }).length,
      snr: Math.max(
        0,
        ...wa.candidates.map((c) => {
          const d = verdict.get(c.name);
          if (!d) return Infinity;
          const [x, y] = [value(c.snr), value(d.snr)];
          if (x === null || y === null) return c.snr === d.snr ? 0 : Infinity;
          return Math.abs(x - y) / Math.max(Math.abs(x), 1e-300);
        }),
      ),
      intervalMm: Math.max(
        0,
        ...wa.candidates.map((c) =>
          differ(c.amplitudeInterval, verdict.get(c.name)?.amplitudeInterval ?? null, 1000),
        ),
      ),
      phaseIntervalDeg: Math.max(
        0,
        ...wa.candidates.map((c) =>
          differ(c.phaseInterval, verdict.get(c.name)?.phaseInterval ?? null),
        ),
      ),
      z0Mm: differ(wa.z0, wb.z0, 1000),
      rmsMm: differ(wa.rms, wb.rms, 1000),
      yearly: deepest(wa.yearly, wb.yearly),
      seconds: [wa.seconds, wb.seconds],
    });
  }
}
const ids = new Set(expected.map((r) => r.id));
for (const id of [...before.keys(), ...after.keys()])
  if (!ids.has(id)) missing.push(`${id} (not a gauge of the rule test)`);

const lengths = [...new Set(rows.map((r) => r.years))].sort((a, b) => b - a);
/** Columns only reported, which fail where a value is lost or isn't finite. */
const REPORTED = ["snr", "intervalMm", "phaseIntervalDeg", "z0Mm", "rmsMm", "yearly"] as const;
const lost = (r: Row) => REPORTED.filter((k) => r[k] === Infinity);
const failures = rows.filter(
  (r) =>
    !r.sameKept ||
    r.amplitudeMm > AMPLITUDE_MM ||
    r.phaseDeg > PHASE_DEG ||
    r.scoreMm > SCORE_MM ||
    lost(r).length > 0,
);
const passed = !failures.length && !missing.length;
const peak = (results: Map<string, Result>) =>
  Math.max(...[...results.values()].map((r) => r.peakMB));
const engines = (results: Map<string, Result>) =>
  [...new Set([...results.values()].map((r) => r.engine))].join(", ");
const caches = (results: Map<string, Result>) =>
  [
    ...new Set(
      [...results.values()].map((r) =>
        r.rowCacheBytes === undefined ? "not recorded" : `${r.rowCacheBytes / 2 ** 20} MiB`,
      ),
    ),
  ].join(", ");
const out = [
  "# The check of an engine's fits: results",
  "",
  `Written by \`scripts/fit-equivalence.ts\`, which states the criteria. The reference, \`${reference}\`, is ${engines(before)}; the candidate, \`${candidate}\`, is ${engines(after)}. ${expected.length} gauges, the records the [test of the candidate rule](../fit-rule-test.md) fitted, each scored on the years after it. Differences are the largest over a length's fits. Seconds are \`fitSamples\` alone, one process a gauge, on a machine shared with other work. Rows kept between a fit's passes (\`ROW_CACHE_BYTES\`): ${caches(before)} for the reference, ${caches(after)} for the candidate.`,
  "",
  `**${passed ? "Passed" : "Failed"}.**`,
  "",
  table(
    [
      "Record",
      "Fits",
      "Same kept",
      "Amplitude (mm)",
      "Phase (°)",
      "Score (mm)",
      "Verdicts changed",
      "SNR (relative)",
      "Interval (mm)",
      "Phase interval (°)",
      "z0 (mm)",
      "RMS (mm)",
      "Yearly scatter",
      "Seconds, median",
      "Seconds, longest",
    ],
    lengths.map((years) => {
      const at = rows.filter((r) => r.years === years);
      const max = (k: keyof Row) => f(Math.max(...at.map((r) => r[k] as number)));
      const s = (i: 0 | 1, pick: (xs: number[]) => number) =>
        pick(at.map((r) => r.seconds[i])).toFixed(1);
      return [
        `${years} ${years === 1 ? "year" : "years"}`,
        `${at.length}`,
        `${at.filter((r) => r.sameKept).length}`,
        max("amplitudeMm"),
        max("phaseDeg"),
        max("scoreMm"),
        `${at.reduce((n, r) => n + r.verdicts, 0)}`,
        max("snr"),
        max("intervalMm"),
        max("phaseIntervalDeg"),
        max("z0Mm"),
        max("rmsMm"),
        max("yearly"),
        `${s(0, median)} → ${s(1, median)}`,
        `${s(0, (xs) => Math.max(...xs))} → ${s(1, (xs) => Math.max(...xs))}`,
      ];
    }),
  ),
  "",
  `Peak memory of a gauge's process: ${peak(before)} MB for the reference, ${peak(after)} MB for the candidate.`,
  "",
  "## Failures",
  "",
  failures.length || missing.length
    ? [
        ...failures.map(
          (r) =>
            `- \`${r.id}\` at ${r.years} years: ${r.sameKept ? "" : "other constituents kept; "}amplitude ${f(r.amplitudeMm)} mm, phase ${f(r.phaseDeg)}°, score ${f(r.scoreMm)} mm${lost(r).length ? `; no finite ${lost(r).join(", ")} on one side` : ""}`,
        ),
        ...missing.map((m) => `- ${m}`),
      ].join("\n")
    : "None.",
  "",
];
await put("docs/results/fit-equivalence.md", out.join("\n"));
console.log(passed ? "passed" : `failed: ${failures.length} fits, ${missing.length} missing`);
process.exitCode = passed ? 0 : 1;
