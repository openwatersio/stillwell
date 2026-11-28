/**
 * The per-station search for missing constituents (`src/fit/station-lines.ts`)
 * run at every gauge of the selection lab, for the test stated in
 * docs/station-lines.md: four arms on each gauge's latest 19-year window with
 * five years after it, and, where the record allows, on a window five years
 * earlier with ten years after it.
 *
 * Usage:
 *   node scripts/station-test.ts --lab dir --bars            measure the bar for each window length
 *   node scripts/station-test.ts --lab dir --list            print the gauges that have a window
 *   node scripts/station-test.ts --lab dir --gauge id        run one gauge, kept in the lab directory
 *   node scripts/station-test.ts --lab dir --report          write docs/results/station-test.{json,md}
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { astro } from "@slackwater/engine";
import type { Span } from "../src/fit/comparison.ts";
import { blockStamp, halfHour, halfOf, Lab, spanOf, stampOf } from "../src/fit/lab.ts";
import { barFor } from "../src/fit/residual-spectrum.ts";
import { f, signed, table } from "../src/fit/rules-report.ts";
import { findLines, type Scored } from "../src/fit/station-lines.ts";

interface LabGauge {
  id: string;
  name: string;
  source: string;
  final_year: number;
  years: [number, number];
  key: string;
}

/** Years fitted, years scored after the latest window, and after the earlier one. */
const FITTED = 19;
const AFTER = 5;
const LONG = 10;
/** The share of a window's hours a gauge must hold. */
const SHARE = 2 / 3;
/** Cycles over the record a free line must be from every catalog line in the fit. */
const CLEAR = 3;
const ARMS = ["standard", "one pass", "peaks", "peaks and free"] as const;
type Arm = (typeof ARMS)[number];

interface WindowResult {
  kind: "latest" | "early";
  fitted: [number, number];
  share: number;
  arms: Record<Arm, Scored>;
  /** Passes that named catalog lines, and that fitted free lines. */
  passes: [number, number];
  /** Lines over the bar in the standard fit's residual and in the final fit's. */
  standing: [number, number];
  added: { name: string; amplitude: number }[];
  free: { speed: number; amplitude: number }[];
  decoys: { lines: number; fitted: number };
  seconds: number;
}

interface GaugeResult {
  id: string;
  name: string;
  windows: WindowResult[];
}

const { values } = parseArgs({
  options: {
    lab: { type: "string" },
    gauge: { type: "string" },
    bars: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
    report: { type: "boolean", default: false },
  },
});
if (!values.lab) throw new Error("--lab is needed");
const dir = `${values.lab}/stations`;
const gauges = JSON.parse(await readFile(`${values.lab}/gauges.json`, "utf8")) as LabGauge[];
const lab = new Lab(values.lab);

/** A gauge's windows: the latest with five of its years after, and one five years earlier with ten. */
function windowsOf(gauge: LabGauge): { kind: "latest" | "early"; span: Span; horizon: number }[] {
  const series = lab.series(gauge.id);
  const last = Math.min(gauge.years[1], gauge.final_year);
  const out: { kind: "latest" | "early"; span: Span; horizon: number }[] = [];
  for (const [kind, horizon] of [
    ["latest", AFTER],
    ["early", LONG],
  ] as const) {
    const scored = last - horizon + 1;
    const first = scored - FITTED;
    if (first < Math.max(gauge.years[0], lab.basis.first)) continue;
    const span = { from: halfOf(first), to: halfOf(scored), scored };
    const { count } = spanOf(series, halfHour(span.from), halfHour(span.to));
    if (count < SHARE * (halfHour(span.to) - halfHour(span.from))) continue;
    out.push({ kind, span, horizon });
  }
  return out;
}
const lengthOf = (span: Span) => halfHour(span.to) - halfHour(span.from);
const barPath = (n: number) => `${values.lab}/bar-${n}.json`;

async function put(path: string, body: string): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

if (values.list) {
  for (const gauge of gauges) if (windowsOf(gauge).length) console.log(gauge.id);
  process.exit(0);
}

if (values.bars) {
  const lengths = new Set(gauges.flatMap((g) => windowsOf(g).map((w) => lengthOf(w.span))));
  for (const n of lengths) {
    if (existsSync(barPath(n))) continue;
    const began = performance.now();
    const family = barFor(n).family;
    await put(barPath(n), JSON.stringify({ family, seconds: (performance.now() - began) / 1000 }));
    console.error(`bar for ${n} hours: ${family.toFixed(2)}`);
  }
  process.exit(0);
}

if (values.gauge) {
  const gauge = gauges.find((g) => g.id === values.gauge);
  if (!gauge) throw new Error(`${values.lab}/gauges.json has no ${values.gauge}`);
  if (
    blockStamp(`${values.lab}/blocks-${lab.basis.digest.slice(0, 12)}`, gauge.id) !==
    stampOf(gauge.key, lab.basis)
  )
    throw new Error(`${gauge.id}'s equations aren't of its series as the lab has it`);
  // Degrees per hour of τ, s, h, p and N′, as the engine has them.
  const a = astro(new Date("2026-01-01T00:00:00Z"));
  const rates = [a["T+h-s"].speed, a.s.speed, a.h.speed, a.p.speed, -a.N.speed];
  const windows: WindowResult[] = [];
  for (const { kind, span, horizon } of windowsOf(gauge)) {
    const bar = JSON.parse(await readFile(barPath(lengthOf(span)), "utf8")) as { family: number };
    const began = performance.now();
    const { result: r } = findLines(lab, gauge.id, span, null, bar.family, rates, CLEAR, {
      horizon,
      lite: true,
    });
    const catalogPasses = r.passes.filter((p) => p.stage === "catalog").length;
    windows.push({
      kind,
      fitted: r.fitted,
      share: r.share,
      arms: {
        standard: r.passes[0]!.fit,
        "one pass": r.catalog[0]!.fit,
        peaks: r.catalog_fit,
        "peaks and free": r.final,
      },
      passes: [catalogPasses, r.passes.length - catalogPasses],
      standing: [r.passes[0]!.peaks.length, r.remaining.length],
      added: r.added.map(({ name, amplitude }) => ({ name, amplitude })),
      free: r.free.map(({ speed, amplitude }) => ({ speed, amplitude })),
      decoys: r.decoys,
      seconds: (performance.now() - began) / 1000,
    });
  }
  await mkdir(dir, { recursive: true });
  const result: GaugeResult = { id: gauge.id, name: gauge.name, windows };
  await put(`${dir}/${Lab.file(gauge.id)}.json`, JSON.stringify(result));
  console.error(
    `${gauge.id}: ${windows.map((w) => `${w.kind} ${w.arms.standard.outside.toFixed(1)} → ${w.arms["peaks and free"].outside.toFixed(1)} mm, ${w.seconds.toFixed(0)} s`).join("; ")}`,
  );
  process.exit(0);
}

if (!values.report) throw new Error("one of --bars, --list, --gauge and --report is needed");

// ---------------------------------------------------------------------------
// The report

const results: GaugeResult[] = [];
for (const gauge of gauges) {
  const path = `${dir}/${Lab.file(gauge.id)}.json`;
  if (existsSync(path)) results.push(JSON.parse(await readFile(path, "utf8")) as GaugeResult);
}
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const stat = (xs: readonly number[]) => {
  const m = mean(xs);
  return {
    n: xs.length,
    mean: m,
    se:
      xs.length > 1
        ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) / xs.length)
        : NaN,
  };
};
const finite = (xs: readonly number[]) => xs.filter((x) => Number.isFinite(x));
/** An arm's RMS over some of the years after, mm; `species` picks a band, the third-diurnal and up as one. */
const over = (s: Scored, from: number, to: number, species?: number) => {
  const years = s.years.slice(from, to).filter((y) => y !== null);
  if (!years.length) return NaN;
  const pick = (y: (typeof years)[number]) =>
    species === undefined
      ? y.rms
      : species < 2
        ? y.species[species]!
        : Math.sqrt(y.species.slice(2).reduce((sum, x) => sum + x * x, 0));
  return 1000 * mean(years.map(pick));
};
const window = (g: GaugeResult, kind: WindowResult["kind"]) =>
  g.windows.find((w) => w.kind === kind);
const latest = results.flatMap((g) => {
  const w = window(g, "latest");
  return w ? [{ g, w }] : [];
});
const early = results.flatMap((g) => {
  const w = window(g, "early");
  return w ? [{ g, w }] : [];
});

const out: string[] = [
  "# The per-station search across stations: results",
  "",
  `Written by \`scripts/station-test.ts\`. ${results.length} gauges, ${latest.length} with a ${FITTED}-year window and ${AFTER} years after it, ${early.length} with one ${LONG - AFTER} years earlier and ${LONG} years after it. Errors are the RMS of the tidal-band residual on the years after a window, in millimeters. A free line must be ${CLEAR} cycles over the record from every catalog line in the fit. The code has had no review.`,
  "",
  "## A. The arms",
  "",
  "Means over gauges of each arm's error on the years after the latest window, and of its paired difference from the arm before it and from the standard fit, with the standard error over gauges.",
  "",
];
const pairs: [Arm, Arm][] = [
  ["one pass", "standard"],
  ["peaks", "standard"],
  ["peaks", "one pass"],
  ["peaks and free", "standard"],
  ["peaks and free", "peaks"],
  ["peaks and free", "one pass"],
];
out.push(
  table(
    ["Arm", "Lines (median)", "Years after", "Diurnal", "Semidiurnal", "Third-diurnal and up"],
    ARMS.map((arm) => {
      const lines = latest.map(({ w }) => w.arms[arm].lines).sort((a, b) => a - b);
      return [
        arm,
        `${lines[lines.length >> 1]}`,
        f(mean(finite(latest.map(({ w }) => over(w.arms[arm], 0, AFTER)))), 1),
        ...[0, 1, 2].map((s) =>
          f(mean(finite(latest.map(({ w }) => over(w.arms[arm], 0, AFTER, s)))), 1),
        ),
      ];
    }),
  ),
  "",
  table(
    [
      "Difference",
      "Gauges",
      "Mean",
      "SE",
      "Better by 0.5",
      "Worse by 0.5",
      "Diurnal",
      "Semidiurnal",
      "Third-diurnal and up",
    ],
    pairs.map(([a, b]) => {
      const d = finite(
        latest.map(({ w }) => over(w.arms[a], 0, AFTER) - over(w.arms[b], 0, AFTER)),
      );
      const s = stat(d);
      return [
        `${a} less ${b}`,
        `${s.n}`,
        signed(s.mean),
        f(s.se),
        `${d.filter((x) => x <= -0.5).length}`,
        `${d.filter((x) => x >= 0.5).length}`,
        ...[0, 1, 2].map((sp) =>
          signed(
            mean(
              finite(
                latest.map(
                  ({ w }) => over(w.arms[a], 0, AFTER, sp) - over(w.arms[b], 0, AFTER, sp),
                ),
              ),
            ),
          ),
        ),
      ];
    }),
  ),
  "",
);

// B. Horizon.
out.push(
  "## B. Horizon",
  "",
  `Each arm's gain over the standard fit 1 to ${AFTER} and ${AFTER + 1} to ${LONG} years after the earlier window, means over the gauges with both. The criterion: the later gain is at least half the earlier.`,
  "",
);
const horizonRows = ARMS.slice(1).map((arm) => {
  const both = early
    .map(({ w }) => ({
      near: over(w.arms.standard, 0, AFTER) - over(w.arms[arm], 0, AFTER),
      far: over(w.arms.standard, AFTER, LONG) - over(w.arms[arm], AFTER, LONG),
    }))
    .filter((x) => Number.isFinite(x.near) && Number.isFinite(x.far));
  const near = stat(both.map((x) => x.near));
  const far = stat(both.map((x) => x.far));
  const kept = stat(both.map((x) => x.far - x.near));
  return { arm, n: both.length, near, far, kept, pass: far.mean >= 0.5 * near.mean };
});
out.push(
  table(
    [
      "Arm",
      "Gauges",
      `Gain, years 1 to ${AFTER}`,
      `Gain, years ${AFTER + 1} to ${LONG}`,
      "Later less earlier",
      "SE",
      "Share kept",
      "Criterion",
    ],
    horizonRows.map((r) => [
      r.arm,
      `${r.n}`,
      f(r.near.mean),
      f(r.far.mean),
      signed(r.kept.mean),
      f(r.kept.se),
      `${f((100 * r.far.mean) / r.near.mean, 0)}%`,
      r.pass ? "passed" : "failed",
    ]),
  ),
  "",
  `The standard fit's own error: ${f(mean(finite(early.map(({ w }) => over(w.arms.standard, 0, AFTER)))), 1)} mm at 1 to ${AFTER} years and ${f(mean(finite(early.map(({ w }) => over(w.arms.standard, AFTER, LONG)))), 1)} mm at ${AFTER + 1} to ${LONG}, over the same gauges.`,
  "",
);

// C. Two windows.
const shared = results.flatMap((g) => {
  const [a, b] = [window(g, "early"), window(g, "latest")];
  if (!a || !b) return [];
  const hours = FITTED * 8766;
  const inBoth = (w: WindowResult, other: WindowResult) => {
    let all = 0;
    let both = 0;
    for (const line of w.added) {
      all += line.amplitude ** 2;
      if (other.added.some((x) => x.name === line.name)) both += line.amplitude ** 2;
    }
    let freeAll = 0;
    let freeBoth = 0;
    for (const line of w.free) {
      freeAll += line.amplitude ** 2;
      if (other.free.some((x) => (Math.abs(x.speed - line.speed) * hours) / 360 < 1))
        freeBoth += line.amplitude ** 2;
    }
    return { all, both, freeAll, freeBoth };
  };
  const [x, y] = [inBoth(a, b), inBoth(b, a)];
  return [
    {
      id: g.id,
      name: g.name,
      catalog: x.all + y.all > 0 ? (x.both + y.both) / (x.all + y.all) : NaN,
      free: x.freeAll + y.freeAll > 0 ? (x.freeBoth + y.freeBoth) / (x.freeAll + y.freeAll) : NaN,
      lines: [a.added.length, b.added.length, a.free.length, b.free.length],
    },
  ];
});
const sharedCatalog = finite(shared.map((s) => s.catalog));
const sharedFree = finite(shared.map((s) => s.free));
out.push(
  "## C. Two windows",
  "",
  `The share of the added lines' amplitude squared that is in lines both of a gauge's windows select, the windows being ${LONG - AFTER} years apart. The criterion: 80% or more.`,
  "",
  table(
    ["Lines", "Gauges", "Mean share", "Lowest", "Gauges at 80% or more", "Criterion"],
    [
      ["Catalog names", sharedCatalog],
      ["Free lines", sharedFree],
    ].map(([label, xs]) => {
      const v = xs as number[];
      return [
        label as string,
        `${v.length}`,
        v.length ? `${f(100 * mean(v), 0)}%` : "",
        v.length ? `${f(100 * Math.min(...v), 0)}%` : "",
        `${v.filter((x) => x >= 0.8).length}`,
        v.length && v.every((x) => x >= 0.8) ? "passed" : "failed",
      ];
    }),
  ),
  "",
);

// D. Kinds of station.
const small = ["coops/1612340", "uhslc/055"];
const worse = latest
  .map(({ g, w }) => ({
    g,
    d: over(w.arms["peaks and free"], 0, AFTER) - over(w.arms["one pass"], 0, AFTER),
    p: over(w.arms.peaks, 0, AFTER) - over(w.arms["one pass"], 0, AFTER),
  }))
  .filter((x) => Number.isFinite(x.d));
const decoyLines = latest.reduce((s, { w }) => s + w.decoys.lines, 0);
const decoyHits = latest.reduce((s, { w }) => s + w.decoys.fitted, 0);
out.push(
  "## D. Kinds of station",
  "",
  "- **Open coast with a small tide.** At most 10 lines added and a change on the years after within 0.3 mm.",
  "",
  table(
    [
      "Gauge",
      "Catalog lines added",
      "Free lines",
      "Standard",
      "Peaks",
      "Peaks and free",
      "Criterion",
    ],
    latest
      .filter(({ g }) => small.includes(g.id))
      .map(({ g, w }) => {
        const change = over(w.arms["peaks and free"], 0, AFTER) - over(w.arms.standard, 0, AFTER);
        const lines = w.added.length + w.free.length;
        return [
          `${g.name} (\`${g.id}\`)`,
          `${w.added.length}`,
          `${w.free.length}`,
          f(over(w.arms.standard, 0, AFTER), 1),
          f(over(w.arms.peaks, 0, AFTER), 1),
          f(over(w.arms["peaks and free"], 0, AFTER), 1),
          lines <= 10 && Math.abs(change) <= 0.3 ? "passed" : "failed",
        ];
      }),
  ),
  "",
  `- **No gauge worse than the one-pass catalog arm by more than 0.5 mm.** With free lines, ${worse.filter((x) => x.d > 0.5).length} of ${worse.length} gauges are: ${worse.filter((x) => x.d > 0.5).length ? "failed" : "passed"}. With catalog names alone, ${worse.filter((x) => x.p > 0.5).length} are: ${worse.filter((x) => x.p > 0.5).length ? "failed" : "passed"}.`,
  `- **Decoys.** ${decoyHits} of ${decoyLines} decoys over these windows had a free line fitted on them, ${f((100 * decoyHits) / decoyLines, 1)}%: ${decoyHits / decoyLines <= 0.02 ? "passed" : "failed"} at 2%.`,
  "",
);
const worst = [...worse].sort((a, b) => b.d - a.d).filter((x) => x.d > 0.5);
if (worst.length)
  out.push(
    table(
      ["Worse than the one-pass arm with free lines", "By (mm)", "Catalog names alone"],
      worst.map((x) => [`${x.g.name} (\`${x.g.id}\`)`, signed(x.d), signed(x.p)]),
    ),
    "",
  );

// Each gauge.
out.push(
  "## Each gauge",
  "",
  "The latest window. Errors on the years after, lines added, lines over the bar in the standard fit's residual and in the final fit's, and the seconds the search took on one core.",
  "",
  table(
    [
      "Gauge",
      "Fitted",
      ...ARMS,
      "Catalog lines added",
      "Free lines",
      "Standing before",
      "after",
      "Decoys fitted",
      "Seconds",
    ],
    latest.map(({ g, w }) => [
      `${g.name} (\`${g.id}\`)`,
      `${w.fitted[0]} to ${w.fitted[1]}`,
      ...ARMS.map((arm) => f(over(w.arms[arm], 0, AFTER), 1)),
      `${w.added.length}`,
      `${w.free.length}`,
      `${w.standing[0]}`,
      `${w.standing[1]}`,
      `${w.decoys.fitted}`,
      f(w.seconds, 0),
    ]),
  ),
  "",
  "## The earlier window",
  "",
  `Errors 1 to ${AFTER} and ${AFTER + 1} to ${LONG} years after.`,
  "",
  table(
    [
      "Gauge",
      "Fitted",
      ...ARMS.flatMap((arm) => [`${arm}: 1 to ${AFTER}`, `${AFTER + 1} to ${LONG}`]),
    ],
    early.map(({ g, w }) => [
      `${g.name} (\`${g.id}\`)`,
      `${w.fitted[0]} to ${w.fitted[1]}`,
      ...ARMS.flatMap((arm) => [
        f(over(w.arms[arm], 0, AFTER), 1),
        f(over(w.arms[arm], AFTER, LONG), 1),
      ]),
    ]),
  ),
  "",
);
await mkdir("docs/results", { recursive: true });
await put("docs/results/station-test.md", out.join("\n"));
await put(
  "docs/results/station-test.json",
  JSON.stringify(
    { engine: lab.basis.engine, results, horizon: horizonRows, shared },
    (_, v: unknown) =>
      typeof v === "number" && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v,
    1,
  ) + "\n",
);
console.error("wrote docs/results/station-test.md");
