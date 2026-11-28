/**
 * The tables of the fit-rules experiment (`scripts/fit-rules.ts`): each
 * naming rule and each cut against the fit as it stands, by paired difference
 * on the years after each window.
 */
import type { CutResult, GaugeCuts } from "./cuts.ts";
import type { Basis, LabLine } from "./lab.ts";
import {
  GAPS,
  LENGTHS,
  type ArmResult,
  type Base,
  type GaugeRules,
  type YearScore,
} from "./rules.ts";

export interface GaugeInfo {
  id: string;
  name: string;
  source: string;
  final_year: number;
  years: [number, number];
}

/** Paired differences across gauges, each gauge's the mean over its windows and scored years, in millimeters. */
export interface Stat {
  gauges: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  /** Gauges better, and worse, by half a millimeter or more. */
  better: number;
  worse: number;
}

export interface ArmRow {
  arm: string;
  /** Residual RMS against the baseline, over the gauges that gain from the compounds and over the rest. */
  gain: Stat | null;
  rest: Stat | null;
  /** The same over all gauges for the semidiurnal band, and for high and low waters' heights (mm) and times (min). */
  semidiurnal: number | null;
  height: number | null;
  time: number | null;
  /** Mean difference over the gauges that gain, by years after the window. */
  by_gap: (number | null)[];
}

export interface NameTable {
  years: number;
  base: Base;
  windows: number;
  arms: ArmRow[];
}

/** How steady a line's constant is across a gauge's windows of one length, under one name. */
export interface Steadiness {
  years: number;
  arm: string;
  line: string;
  gauges: number;
  /** Medians over gauges: the amplitude's standard deviation over its mean, and the phase's circular standard deviation in degrees. */
  amplitude_cv: number;
  phase_sd: number;
}

export interface SidelineRow {
  id: string;
  group: "L2" | "2N2";
  line: string;
  main_mm: number;
  ratio: number;
  observed: [number, number];
  named: Record<string, [number, number]>;
  /** The name whose sideline is nearest the observed one. */
  nearest: string;
}

export interface GaugeRow {
  id: string;
  name: string;
  gains: boolean;
  /** Baseline RMS on the years after the 19-year window, mm. */
  baseline: number;
  /** Difference of each of a few arms, mm. */
  arms: Record<string, number | null>;
  /** Amplitudes in mm from the 19-year fit that holds each line. */
  constants: Record<string, number | null>;
}

export interface Spread {
  years: number;
  arm: string;
  /** Median over gauges of the standard deviation, over windows, of the RMS on the first year after each window, mm. */
  rms_sd: number;
  /** Median over gauges of the largest RMS over the smallest. */
  rms_range: number;
  /** Median over gauges of the share of the union of kept lines that every window kept. */
  kept_shared: number | null;
}

export interface CutRow {
  cut: string;
  kept: number;
  dropped: number;
  all: Stat | null;
  gain: Stat | null;
  rest: Stat | null;
  condition_median: number;
  condition_max: number;
}

export interface DecoyRow {
  kind: "between" | "beside";
  decoys: number;
  /** The share with a ratio of at least 2, 4, 7.7 and 12. */
  over: number[];
  /** The share still fitted when failing lines go weakest first, at 2 and at 7.7. */
  survive: [number, number];
  /** The median standard error of a decoy's amplitude, mm. */
  se_mm: number;
}

export interface CutTable {
  years: number;
  base: Base;
  windows: number;
  cuts: CutRow[];
  decoys: DecoyRow[];
}

export interface Group {
  speed: number;
  names: string[];
}

/** Whose values the gauges' levels are, as the lab directory records them. */
export interface Credits {
  sources: Record<
    string,
    { name: string; attribution: string; license: string; license_url: string }
  >;
  /** The credit of each gauge whose values carry one other than its source's. */
  gauges: Record<string, string>;
}

/** The credits as a section of a report. */
export function renderCredits(credits: Credits): string[] {
  return [
    "## Sources",
    "",
    "The levels are the store's hourly final values of these sources.",
    "",
    ...Object.entries(credits.sources).map(
      ([id, s]) =>
        `- **${s.name}** (\`${id}\`): ${s.attribution}. [${s.license}](${s.license_url}).`,
    ),
    ...Object.entries(credits.gauges).map(([id, credit]) => `- \`${id}\`: ${credit}.`),
    "",
  ];
}

export interface RulesReport {
  engine: string;
  node_corrections: string;
  basis: string;
  lines: { catalog: number; free: number; decoy: number };
  credits: Credits;
  gauges: (GaugeInfo & { gains: boolean })[];
  names: NameTable[];
  steadiness: Steadiness[];
  sidelines: SidelineRow[];
  by_gauge: GaugeRow[];
  spread: Spread[];
  cuts: CutTable[];
  /** Catalog names at one frequency with different corrections, and pairs two turns of the perigee apart. */
  same_frequency: Group[];
  perigee_pairs: { speed: number; lower: string[]; upper: string[] }[];
}

const BASELINE = "L2";
const HALF_MM = 0.5;
export const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
export const median = (xs: readonly number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export function statOf(values: readonly number[]): Stat | null {
  if (!values.length) return null;
  return {
    gauges: values.length,
    mean: mean(values),
    median: median(values),
    min: Math.min(...values),
    max: Math.max(...values),
    better: values.filter((v) => v <= -HALF_MM).length,
    worse: values.filter((v) => v >= HALF_MM).length,
  };
}

export type Pick = (score: YearScore) => number;
/** A value a results file may hold as null, which is how JSON keeps one that isn't a number. */
const value = (x: number | null | undefined) => x ?? NaN;
export const RMS: Pick = (s) => 1000 * value(s.rms);
export const SEMIDIURNAL: Pick = (s) => 1000 * value(s.species[1]);
export const HEIGHT: Pick = (s) => 1000 * value(s.height_rms_m);
export const TIME: Pick = (s) => value(s.time_rms_min);

/** Each gauge's mean paired difference of `pick` between two sets of scores, over windows and years; `gap` keeps one year. */
export function paired(
  windows: readonly { a: readonly (YearScore | null)[]; b: readonly (YearScore | null)[] }[],
  pick: Pick,
  gap?: number,
): number | null {
  const ds: number[] = [];
  for (const { a, b } of windows)
    a.forEach((score, j) => {
      const other = b[j];
      if (score && other && (gap === undefined || gap === j)) {
        // Both sides must have the score: a missing one is not a zero.
        const [mine, theirs] = [pick(score), pick(other)];
        if (Number.isFinite(mine) && Number.isFinite(theirs)) ds.push(mine - theirs);
      }
    });
  return ds.length ? mean(ds) : null;
}

export const present = (xs: readonly (number | null)[]) =>
  xs.filter((x): x is number => x !== null);

function nameTables(names: readonly GaugeRules[], gains: ReadonlySet<string>): NameTable[] {
  const tables: NameTable[] = [];
  for (const years of LENGTHS)
    for (const base of ["79", "138"] as const) {
      const armNames = new Set<string>();
      let windows = 0;
      for (const g of names)
        for (const w of g.windows.filter((w) => w.years === years)) {
          if (base === "79") windows++;
          for (const a of w.arms) if (a.base === base && a.arm !== BASELINE) armNames.add(a.arm);
        }
      const arms: ArmRow[] = [];
      for (const arm of armNames) {
        const perGauge = names.map((g) => {
          const pairs = g.windows
            .filter((w) => w.years === years)
            .flatMap((w) => {
              const a = w.arms.find((x) => x.base === base && x.arm === arm);
              const b = w.arms.find((x) => x.base === base && x.arm === BASELINE);
              return a && b ? [{ a: a.scores, b: b.scores }] : [];
            });
          return { id: g.id, pairs };
        });
        const over = (pick: Pick, keep: (id: string) => boolean, gap?: number) =>
          present(perGauge.filter((g) => keep(g.id)).map((g) => paired(g.pairs, pick, gap)));
        const all = () => true;
        const avg = (xs: number[]) => (xs.length ? mean(xs) : null);
        arms.push({
          arm,
          gain: statOf(over(RMS, (id) => gains.has(id))),
          rest: statOf(over(RMS, (id) => !gains.has(id))),
          semidiurnal: avg(over(SEMIDIURNAL, all)),
          height: avg(over(HEIGHT, all)),
          time: avg(over(TIME, all)),
          by_gap: Array.from({ length: GAPS }, (_, gap) =>
            avg(over(RMS, (id) => gains.has(id), gap)),
          ),
        });
      }
      if (arms.length) tables.push({ years, base, windows, arms });
    }
  return tables;
}

/** Which arm's constant of which line is followed across windows. */
const FOLLOWED: [string, string][] = [
  ["L2", "L2"],
  ["2MN2", "2MN2"],
  ["2N2, 2MK2", "2MK2"],
  ["2N2, O2", "O2"],
  ["2N2, NLK2", "NLK2"],
  ["2N2, free 2N2 −2p", "free 2N2 −2p"],
];
/** The least mean amplitude, in meters, a line's steadiness is taken at. */
const STEADY_FROM = 0.005;

function steadinessOf(names: readonly GaugeRules[]): Steadiness[] {
  const out: Steadiness[] = [];
  for (const years of LENGTHS)
    for (const [arm, line] of FOLLOWED) {
      const cvs: number[] = [];
      const sds: number[] = [];
      for (const g of names) {
        const constants = g.windows
          .filter((w) => w.years === years)
          .flatMap((w) => {
            const c = w.arms.find((a) => a.base === "79" && a.arm === arm)?.constants[line];
            return c ? [c] : [];
          });
        if (constants.length < 3) continue;
        const amplitudes = constants.map((c) => c[0]);
        const m = mean(amplitudes);
        if (m < STEADY_FROM) continue;
        cvs.push(Math.sqrt(mean(amplitudes.map((a) => (a - m) ** 2))) / m);
        const [x, y] = [
          mean(constants.map((c) => Math.cos((c[1] * Math.PI) / 180))),
          mean(constants.map((c) => Math.sin((c[1] * Math.PI) / 180))),
        ];
        sds.push((Math.sqrt(-2 * Math.log(Math.min(Math.hypot(x, y), 1))) * 180) / Math.PI);
      }
      if (cvs.length)
        out.push({
          years,
          arm,
          line,
          gauges: cvs.length,
          amplitude_cv: median(cvs),
          phase_sd: median(sds),
        });
    }
  return out;
}

/** The least free main line, in meters, whose sidelines are compared. */
const SIDELINE_FROM = 0.01;

function sidelinesOf(names: readonly GaugeRules[]): SidelineRow[] {
  const rows: SidelineRow[] = [];
  for (const g of names)
    for (const s of g.sidelines) {
      if (s.main < SIDELINE_FROM) continue;
      for (const l of s.lines) {
        const distance = ([x, y]: [number, number]) =>
          Math.hypot(x - l.observed[0], y - l.observed[1]);
        const nearest = Object.entries(l.named).reduce((a, b) =>
          distance(b[1]) < distance(a[1]) ? b : a,
        )[0];
        rows.push({
          id: g.id,
          group: s.group,
          line: l.line,
          main_mm: 1000 * s.main,
          ratio: l.ratio,
          observed: l.observed,
          named: l.named,
          nearest,
        });
      }
    }
  return rows;
}

const SHOWN_ARMS = ["2MN2", "2MN2, NKM2", "2N2, 2MK2", "2MN2, NKM2 and 2N2, 2MK2", "both inferred"];
const SHOWN_LINES: [string, string][] = [
  ["L2", "L2"],
  ["L2", "L2, 2MN2"],
  ["2MN2", "L2, 2MN2"],
  ["L2", "inferred L2, 2MN2"],
  ["NKM2", "2MN2, NKM2"],
  ["3L2", "L2"],
  ["2N2", "L2"],
  ["2N2", "2N2, 2MK2"],
  ["2MK2", "2N2, 2MK2"],
  ["2N2", "inferred 2N2, 2MK2"],
];

function byGauge(
  names: readonly GaugeRules[],
  info: ReadonlyMap<string, GaugeInfo>,
  gains: ReadonlySet<string>,
): GaugeRow[] {
  const rows: GaugeRow[] = [];
  for (const g of names) {
    const w = g.windows.find((x) => x.years === 19);
    if (!w) continue;
    const arm = (name: string) => w.arms.find((a) => a.base === "79" && a.arm === name);
    const base = arm(BASELINE);
    if (!base) continue;
    const scores = present(base.scores.map((s) => (s ? RMS(s) : null)));
    if (!scores.length) continue;
    rows.push({
      id: g.id,
      name: info.get(g.id)?.name ?? g.id,
      gains: gains.has(g.id),
      baseline: mean(scores),
      arms: Object.fromEntries(
        SHOWN_ARMS.map((name) => {
          const a = arm(name);
          return [name, a ? paired([{ a: a.scores, b: base.scores }], RMS) : null];
        }),
      ),
      constants: Object.fromEntries(
        SHOWN_LINES.map(([line, from]) => {
          const c = arm(from)?.constants[line];
          return [`${line} (${from})`, c ? 1000 * c[0] : null];
        }),
      ),
    });
  }
  return rows;
}

function spreadOf(names: readonly GaugeRules[]): Spread[] {
  const out: Spread[] = [];
  for (const years of LENGTHS.filter((y) => y < 19))
    for (const arm of [BASELINE, "both inferred"]) {
      const sds: number[] = [];
      const ranges: number[] = [];
      for (const g of names) {
        const firsts = present(
          g.windows
            .filter((w) => w.years === years)
            .map((w) => {
              const s = w.arms.find((a) => a.base === "79" && a.arm === arm)?.scores[0];
              return s ? RMS(s) : null;
            }),
        );
        if (firsts.length < 3) continue;
        const m = mean(firsts);
        sds.push(Math.sqrt(mean(firsts.map((x) => (x - m) ** 2))));
        ranges.push(Math.max(...firsts) / Math.min(...firsts));
      }
      if (sds.length)
        out.push({ years, arm, rms_sd: median(sds), rms_range: median(ranges), kept_shared: null });
    }
  return out;
}

const DECOY_BARS = [2, 4, 2 * 1.96 ** 2, 12];

function cutTables(cuts: readonly GaugeCuts[], gains: ReadonlySet<string>): CutTable[] {
  const tables: CutTable[] = [];
  for (const years of LENGTHS)
    for (const base of ["79", "138"] as const) {
      const windows = cuts.flatMap((g) =>
        g.windows.filter((w) => w.years === years).map((w) => ({ id: g.id, w })),
      );
      if (!windows.length) continue;
      const names = [
        ...new Set(
          windows.flatMap(({ w }) => w.cuts.filter((c) => c.base === base).map((c) => c.cut)),
        ),
      ];
      const find = (w: (typeof windows)[number]["w"], cut: string): CutResult | undefined =>
        w.cuts.find((c) => c.base === base && c.cut === cut);
      const rows: CutRow[] = names.map((cut) => {
        const held = windows.flatMap(({ w }) => {
          const c = find(w, cut);
          return c ? [c] : [];
        });
        const perGauge = cuts.map((g) => ({
          id: g.id,
          pairs: g.windows
            .filter((w) => w.years === years)
            .flatMap((w) => {
              const a = find(w, cut);
              const b = find(w, "2");
              return a && b ? [{ a: a.scores, b: b.scores }] : [];
            }),
        }));
        const over = (keep: (id: string) => boolean) =>
          present(perGauge.filter((g) => keep(g.id)).map((g) => paired(g.pairs, RMS)));
        return {
          cut,
          kept: median(held.map((c) => c.kept)),
          dropped: median(held.map((c) => c.dropped)),
          all: statOf(over(() => true)),
          gain: statOf(over((id) => gains.has(id))),
          rest: statOf(over((id) => !gains.has(id))),
          condition_median: median(held.map((c) => c.condition)),
          condition_max: Math.max(...held.map((c) => c.condition)),
        };
      });
      const decoys: DecoyRow[] = (["between", "beside"] as const).flatMap((kind) => {
        const all = windows.flatMap(({ w }) => w.decoys[base].filter((d) => d.kind === kind));
        if (!all.length) return [];
        const share = (keep: (d: (typeof all)[number]) => boolean) =>
          all.filter(keep).length / all.length;
        return [
          {
            kind,
            decoys: all.length,
            over: DECOY_BARS.map((bar) => share((d) => d.ratio >= bar)),
            survive: [share((d) => d.survives[0]), share((d) => d.survives[1])] as [number, number],
            se_mm: 1000 * median(all.map((d) => value(d.se)).filter((x) => Number.isFinite(x))),
          },
        ];
      });
      tables.push({ years, base, windows: windows.length, cuts: rows, decoys });
    }
  return tables;
}

function groupsOf(lines: readonly LabLine[]) {
  const catalog = lines.filter((l) => l.kind === "catalog" && l.doodson);
  const by = new Map<string, LabLine[]>();
  for (const l of catalog) {
    const key = l.doodson!.join();
    by.set(key, [...(by.get(key) ?? []), l]);
  }
  // An asterisk marks a line that isn't a compound.
  const tag = (l: LabLine) => (l.compound ? l.name : `${l.name}*`);
  const same = [...by.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ speed: g[0]!.speed, names: g.map(tag) }))
    .sort((a, b) => a.speed - b.speed);
  const pairs: RulesReport["perigee_pairs"] = [];
  for (const [key, lower] of by) {
    const up = key.split(",").map(Number);
    up[3]! += 2;
    const upper = by.get(up.join());
    if (upper) pairs.push({ speed: lower[0]!.speed, lower: lower.map(tag), upper: upper.map(tag) });
  }
  return { same, pairs: pairs.sort((a, b) => a.speed - b.speed) };
}

export function measureRules(
  basis: Basis,
  gauges: readonly GaugeInfo[],
  gains: ReadonlySet<string>,
  names: readonly GaugeRules[],
  cuts: readonly GaugeCuts[],
  credits: Credits = { sources: {}, gauges: {} },
): RulesReport {
  const info = new Map(gauges.map((g) => [g.id, g]));
  const count = (kind: LabLine["kind"]) => basis.lines.filter((l) => l.kind === kind).length;
  const { same, pairs } = groupsOf(basis.lines);
  return {
    engine: basis.engine,
    node_corrections: basis.node_corrections,
    basis: basis.digest.slice(0, 12),
    lines: { catalog: count("catalog"), free: count("free"), decoy: count("decoy") },
    credits,
    gauges: gauges.map(({ id, name, source, final_year, years }) => ({
      id,
      name,
      source,
      final_year,
      years,
      gains: gains.has(id),
    })),
    names: nameTables(names, gains),
    steadiness: steadinessOf(names),
    sidelines: sidelinesOf(names),
    by_gauge: byGauge(names, info, gains),
    spread: spreadOf(names),
    cuts: cutTables(cuts, gains),
    same_frequency: same,
    perigee_pairs: pairs,
  };
}

// ---------------------------------------------------------------------------
// Markdown

export const f = (x: number | null | undefined, digits = 2) =>
  x === null || x === undefined || !Number.isFinite(x) ? "" : x.toFixed(digits).replace(/^-/, "−");
export const signed = (x: number | null | undefined, digits = 2) =>
  x === null || x === undefined || !Number.isFinite(x) ? "" : (x > 0 ? "+" : "") + f(x, digits);
export const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
export const statCells = (s: Stat | null) =>
  s
    ? [
        signed(s.mean),
        signed(s.median),
        `${signed(s.min, 1)} to ${signed(s.max, 1)}`,
        `${s.better}`,
        `${s.worse}`,
      ]
    : ["", "", "", "", ""];
const complex = ([x, y]: [number, number]) =>
  `${f(Math.hypot(x, y))} at ${f(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, 0)}°`;

export function renderRules(report: RulesReport): string {
  const gaining = report.gauges.filter((g) => g.gains).length;
  const out: string[] = [
    "# Fit rules: results",
    "",
    `Written by \`scripts/fit-rules.ts\`. ${report.gauges.length} gauges, of which ${gaining} gain 1 mm or more from the 59 compounds in the [residual spectra](residual-spectra.md) and ${report.gauges.length - gaining} don't or have no 19-year fit there. Engine ${report.engine}, ${report.node_corrections} nodal corrections. The basis holds ${report.lines.catalog} catalog lines, ${report.lines.free} lines with no nodal correction and ${report.lines.decoy} decoys.`,
    "",
    "## Method",
    "",
    "- **Fits.** Ordinary least squares on hourly final levels, with the engine's own columns: each line's nodal factor and phase at each day, as the engine's predictor gives them. A list fitted here is the engine's plain fit of that list. Candidates are chosen as the store's fit chooses them: the Rayleigh criterion against each candidate's comparison, or against every candidate kept before it, then one fit of the rest, then a ratio of 2, the ratio being the engine's. Sa and Ssa are fitted in every window and aren't tested. Over windows under two years they are left out of the prediction, as the store's fit leaves them when it has no yearly spread to judge them by; over longer windows the store keeps each where its amplitude clears that spread, and these fits keep both. The store's fit chooses its lines in a fit without Sa and Ssa and then adds robust weights; these fits hold Sa and Ssa throughout and have no robust weights.",
    `- **Windows.** One of 19 years, and windows of 5, 2 and 1 years starting every 3, 2 and 2 years back to 1990 or the record's start, each ending ${GAPS} years or more before the source's last year of final values. A window needs two thirds of its hours.`,
    `- **Scores.** Each fit predicts the ${GAPS} years after its window. A year with half its hours is scored: the RMS of observed minus predicted after a Godin filter, the same within the semidiurnal band, and the RMS differences in height and time of high and low waters. A difference is an arm's score less the baseline's on the same year, averaged over a gauge's windows and years, so each gauge counts once. Negative is better.`,
    '- **Baseline.** The 79 candidates as the fit has them, with L2 under its own name and 2N2 alone. "138" adds the 59 compounds after the 79.',
    "- **Inferred.** L2 and 2N2 held at the size and lag M2 and N2 imply, with the response linear in frequency across the lines and Schureman's mean coefficients (Special Publication 98, Table 2 and ¶232), and the compound of the same speed (2MN2) or two turns of the perigee below (2MK2) fitted to what is left.",
    '- **Decoys.** Lines 3, 5 and 7 cycles a year either side of O1, K1, M2, S2, M4, MS4, M6 and M8 ("between"), and 5 and 8 nodal cycles either side of six of them ("beside", inside the rise around the line, which windows of 5 and 19 years resolve). A decoy is fitted where the window puts it 1.5 cycles or more from every candidate and every other decoy.',
    "",
    "## Names",
    "",
  ];
  for (const t of report.names) {
    out.push(`### ${t.years} years, the ${t.base}`, "");
    out.push(
      table(
        [
          "Arm",
          "Gain: mean",
          "median",
          "range",
          "better",
          "worse",
          "Rest: mean",
          "median",
          "range",
          "better",
          "worse",
          "Semidiurnal",
          "Height",
          "Time (min)",
        ],
        t.arms.map((a) => [
          a.arm,
          ...statCells(a.gain),
          ...statCells(a.rest),
          signed(a.semidiurnal),
          signed(a.height),
          signed(a.time),
        ]),
      ),
      "",
    );
  }
  out.push(
    "### By years after the window",
    "",
    "Mean difference over the gauges that gain, the 79, in millimeters.",
    "",
  );
  for (const t of report.names.filter((t) => t.base === "79"))
    out.push(
      `**${t.years} years**`,
      "",
      table(
        ["Arm", ...Array.from({ length: GAPS }, (_, i) => `Year ${i + 1}`)],
        t.arms.map((a) => [a.arm, ...a.by_gap.map((d) => signed(d))]),
      ),
      "",
    );
  out.push(
    "### Each gauge, 19 years",
    "",
    "The baseline's RMS on the five years after the window, each arm's difference from it, and amplitudes from the fit named in brackets. Millimeters.",
    "",
    table(
      [
        "Gauge",
        "Gains",
        "Baseline",
        ...SHOWN_ARMS,
        ...SHOWN_LINES.map(([l, from]) => `${l} (${from})`),
      ],
      report.by_gauge.map((g) => [
        `${g.name} (\`${g.id}\`)`,
        g.gains ? "yes" : "",
        f(g.baseline, 1),
        ...SHOWN_ARMS.map((a) => signed(g.arms[a])),
        ...SHOWN_LINES.map(([l, from]) => f(g.constants[`${l} (${from})`], 1)),
      ]),
    ),
    "",
    "### How steady a constant is from window to window",
    "",
    `Over a gauge's windows of one length, for lines of ${1000 * STEADY_FROM} mm or more and three windows or more: the amplitude's standard deviation over its mean, and the circular standard deviation of the phase. Medians over gauges.`,
    "",
    table(
      ["Years", "Arm", "Line", "Gauges", "Amplitude", "Phase"],
      report.steadiness.map((s) => [
        `${s.years}`,
        s.arm,
        s.line,
        `${s.gauges}`,
        `${f(100 * s.amplitude_cv, 0)}%`,
        `${f(s.phase_sd, 1)}°`,
      ]),
    ),
    "",
    "### Sidelines over 19 years",
    "",
    `Each line fitted with no nodal correction beside lines one nodal cycle either side and, for L2, two turns of the perigee above. A sideline is given over its main line, as a size and a phase difference: what the levels hold, and what each name's correction puts there. Gauges whose main line is ${1000 * SIDELINE_FROM} mm or more.`,
    "",
    table(
      ["Gauge", "Sideline", "Main (mm)", "Ratio", "Observed", "Named", "Nearest"],
      report.sidelines.map((s) => [
        `\`${s.id}\``,
        s.line,
        f(s.main_mm, 1),
        f(s.ratio, 0),
        complex(s.observed),
        Object.entries(s.named)
          .map(([n, v]) => `${n} ${complex(v)}`)
          .join("; "),
        s.nearest,
      ]),
    ),
    "",
    "### Which window",
    "",
    "Over a gauge's windows of one length: the standard deviation of the RMS on the first year after each window, and the largest of those over the smallest. Medians over gauges.",
    "",
    table(
      ["Years", "Arm", "SD (mm)", "Largest over smallest"],
      report.spread.map((s) => [`${s.years}`, s.arm, f(s.rms_sd), f(s.rms_range)]),
    ),
    "",
    "## Cuts",
    "",
    "Differences are from a ratio of 2 with every failing line dropped at once, which is the fit as it stands.",
    "",
  );
  for (const t of report.cuts) {
    out.push(`### ${t.years} years, the ${t.base}`, "");
    out.push(
      table(
        [
          "Cut",
          "Kept",
          "Dropped",
          "All: mean",
          "median",
          "range",
          "better",
          "worse",
          "Gain: mean",
          "Rest: mean",
          "Condition: median",
          "largest",
        ],
        t.cuts.map((c) => [
          c.cut,
          f(c.kept, 0),
          f(c.dropped, 0),
          ...statCells(c.all),
          signed(c.gain?.mean),
          signed(c.rest?.mean),
          f(c.condition_median, 1),
          f(c.condition_max, 0),
        ]),
      ),
      "",
    );
    if (t.decoys.length)
      out.push(
        table(
          [
            "Decoys",
            "Fitted",
            "Ratio ≥ 2",
            "≥ 4",
            "≥ 7.7",
            "≥ 12",
            "Kept weakest first at 2",
            "at 7.7",
            "Median standard error (mm)",
          ],
          t.decoys.map((d) => [
            d.kind,
            `${d.decoys}`,
            ...d.over.map((x) => `${f(100 * x, 1)}%`),
            ...d.survive.map((x) => `${f(100 * x, 1)}%`),
            f(d.se_mm),
          ]),
        ),
        "",
      );
  }
  out.push(
    "## Catalog lines at one frequency",
    "",
    `The engine's catalog holds ${report.same_frequency.length} groups of names with the same Doodson numbers and different nodal corrections. An asterisk marks a name that isn't a compound.`,
    "",
    table(
      ["°/h", "Names"],
      report.same_frequency.map((g) => [f(g.speed, 4), g.names.join(", ")]),
    ),
    "",
    "## Catalog lines two turns of the perigee apart",
    "",
    `${report.perigee_pairs.length} pairs 0.0093°/h apart, which 4.42 years separate.`,
    "",
    table(
      ["°/h", "Lower", "Upper"],
      report.perigee_pairs.map((p) => [f(p.speed, 4), p.lower.join(", "), p.upper.join(", ")]),
    ),
    "",
  );
  out.push(...renderCredits(report.credits));
  return out.join("\n");
}

export type { ArmResult };
