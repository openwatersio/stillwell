/**
 * The tables of the comparison of ways to choose a fit's constituents
 * (`comparison.ts`): each arm against the 79 candidates as the fit has them,
 * by paired difference on the years after each window.
 */
import {
  ARM_NAMES,
  SPANS,
  SPECTRUM_YEARS,
  STEADY_PHASE,
  TRIGGER,
  type ArmOutcome,
  type GaugeComparison,
  type RobustResult,
  type SpanResult,
} from "./comparison.ts";
import { T_TIDE } from "./cuts.ts";
import type { Basis } from "./lab.ts";
import {
  f,
  HEIGHT,
  mean,
  median,
  paired,
  present,
  renderCredits,
  RMS,
  SEMIDIURNAL,
  signed,
  statCells,
  statOf,
  table,
  TIME,
  type Credits,
  type GaugeInfo,
  type Pick,
  type Stat,
} from "./rules-report.ts";
import { GAPS } from "./rules.ts";

const BASELINE = "79";
/** RMS over the third-diurnal and higher species, in millimeters. */
const HIGHER: Pick = (s) =>
  1000 * Math.sqrt(s.species.slice(2).reduce((sum, x) => sum + (x ?? NaN) * (x ?? NaN), 0));

export interface CompareRow {
  arm: string;
  /** Windows the arm was fitted over. */
  windows: number;
  /** Median lines fitted. */
  kept: number;
  gain: Stat | null;
  rest: Stat | null;
  semidiurnal: number | null;
  higher: number | null;
  height: number | null;
  time: number | null;
  by_gap: (number | null)[];
  /** Over a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after, mm. Medians over gauges. */
  shared: number | null;
  rms_sd: number | null;
  /** The residual over the three years after the window, medians over the gaining gauges and the rest: line energy in the third-diurnal and higher species, mm, and lines beside no fitted constituent. */
  left: { gain: [number, number] | null; rest: [number, number] | null };
}

/** An arm ranked by the decision rule: its difference from the 79 and from the best arm, over every gauge. */
export interface RankRow {
  arm: string;
  /** Median lines fitted. */
  kept: number;
  gauges: number;
  /** Mean over gauges of the paired difference from the 79, mm, and its standard error. */
  mean: number;
  se: number;
  /** The same from the arm of the lowest mean, over the gauges both have. */
  from_best: number;
  from_best_se: number;
  /** Gauges worse than the 79 by half a millimeter or more. */
  worse: number;
  /** Whether the rule can't tell the arm from the best. */
  tied: boolean;
}

/** A difference from the best arm is real when it is over this many standard errors and over the floor, mm. */
export const RULE = { errors: 2, floor: 0.1 } as const;

/** Mean and standard error of the mean, with gauges as the unit. */
function meanSe(xs: readonly number[]): { mean: number; se: number } {
  const m = mean(xs);
  const n = xs.length;
  return {
    mean: m,
    se: n > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1) / n) : NaN,
  };
}

/**
 * Rank a length's arms: the best has the lowest mean difference from the 79
 * over every gauge, an arm is tied with it unless its paired difference from
 * it is real by `RULE`, and the choice is the tied arm of the fewest lines.
 */
export function rank(
  arms: readonly { arm: string; kept: number; by_id: ReadonlyMap<string, number> }[],
): { ranking: RankRow[]; choice: string | null } {
  const full = Math.max(0, ...arms.map((a) => a.by_id.size));
  // An arm fitted at a part of the gauges isn't compared with the others.
  const whole = arms.filter((a) => a.by_id.size === full && full > 1);
  if (!whole.length) return { ranking: [], choice: null };
  const stat = (a: (typeof whole)[number]) => meanSe([...a.by_id.values()]);
  const best = whole.reduce((x, y) => (stat(y).mean < stat(x).mean ? y : x));
  const ranking = whole.map((a) => {
    const diffs = [...a.by_id].flatMap(([id, v]) =>
      best.by_id.has(id) ? [v - best.by_id.get(id)!] : [],
    );
    const from = a === best ? { mean: 0, se: 0 } : meanSe(diffs);
    return {
      arm: a.arm,
      kept: a.kept,
      gauges: a.by_id.size,
      ...stat(a),
      from_best: from.mean,
      from_best_se: from.se,
      worse: [...a.by_id.values()].filter((v) => v >= 0.5).length,
      tied: !(from.mean > RULE.errors * from.se && from.mean > RULE.floor),
    };
  });
  const tied = ranking.filter((r) => r.tied);
  const choice = tied.reduce((x, y) => (y.kept < x.kept ? y : x));
  return { ranking: ranking.sort((a, b) => a.mean - b.mean), choice: choice.arm };
}

export interface CompareTable {
  /** Length of window in years. */
  years: number;
  windows: number;
  arms: CompareRow[];
  /** The arms fitted at every gauge, best first, and the arm the decision rule takes. */
  ranking: RankRow[];
  choice: string | null;
  /** The triggered arm: windows that took the long list, of those read, at the gaining gauges and at the rest. */
  trigger: { gain: [number, number]; rest: [number, number] } | null;
  /** Decoys fitted beside every catalog line: how many, the share with a ratio of at least 2, 7.7 and 12, and, of those at 7.7 or more that a yearly fit holds, the share the steadiness filter keeps, with how many it judged and how many no yearly fit holds. */
  decoys: {
    fitted: number;
    over: number[];
    steady: number | null;
    judged: number;
    unjudged: number;
  } | null;
}

export interface CompareGauge {
  id: string;
  name: string;
  gains: boolean;
  /** The length of the windows the row is of, the gauge's longest, in years. */
  years: number;
  baseline: number;
  arms: Record<string, number | null>;
  kept: Record<string, number | null>;
}

export interface ComparisonReport {
  /** Where the gaining class is from: the residual spectra's 19-year fits, or these fits' own difference between the 138 and the 79. */
  classed: "spectra" | "lab";
  engine: string;
  node_corrections: string;
  basis: string;
  credits: Credits;
  gauges: (GaugeInfo & { gains: boolean })[];
  tables: CompareTable[];
  by_gauge: CompareGauge[];
  /** The engine's fit with robust weights against the plain fit of the same lines, over the latest 19-year window. */
  robust: RobustRow[];
}

export interface RobustRow {
  id: string;
  name: string;
  gains: boolean;
  arm: string;
  kept: number;
  /** The plain fit's RMS on the years after the window, mm, and the robust fit's less it. */
  plain: number;
  difference: number | null;
  /** The largest difference of a constant between the two, mm. */
  largest: number;
}

const BARS = [2, T_TIDE, 12];

/** A gauge's windows of its longest length. */
function longest(g: GaugeComparison): SpanResult[] {
  const halves = Math.max(0, ...g.spans.map((s) => s.to - s.from));
  return g.spans.filter((s) => s.to - s.from === halves);
}

/** The bar a gauge's gain from the 59 compounds must reach for the gaining class, mm. */
export const GAIN_MM = 1;

/**
 * What the 59 compounds take off a gauge's RMS over its longest windows, in
 * millimeters: the class of a gauge the residual spectra don't hold.
 */
export function compoundGain(g: GaugeComparison): number | null {
  const pairs = longest(g).flatMap((span) => {
    const a = span.arms.find((x) => x.arm === "138");
    const b = span.arms.find((x) => x.arm === BASELINE);
    return a && b ? [{ a: a.scores, b: b.scores }] : [];
  });
  const d = paired(pairs, RMS);
  return d === null ? null : -d;
}

export function measureComparison(
  basis: Basis,
  gauges: readonly GaugeInfo[],
  gains: ReadonlySet<string>,
  results: readonly GaugeComparison[],
  robust: readonly RobustResult[] = [],
  credits: Credits = { sources: {}, gauges: {} },
  classed: ComparisonReport["classed"] = "spectra",
): ComparisonReport {
  const info = new Map(gauges.map((g) => [g.id, g]));
  const tables: CompareTable[] = [];
  for (const { halves } of SPANS) {
    const of = (g: GaugeComparison) => g.spans.filter((s) => s.to - s.from === halves);
    const all = results.flatMap((g) => of(g).map((span) => ({ id: g.id, span })));
    if (!all.length) continue;
    const find = (span: SpanResult, arm: string): ArmOutcome | undefined =>
      span.arms.find((a) => a.arm === arm);
    const arms: CompareRow[] = [];
    const ranked: { arm: string; kept: number; by_id: Map<string, number> }[] = [];
    for (const arm of ARM_NAMES) {
      if (arm === BASELINE) continue;
      const held = all.flatMap(({ span }) => {
        const a = find(span, arm);
        return a ? [a] : [];
      });
      if (!held.length) continue;
      const perGauge = results.map((g) => {
        const mine = of(g).flatMap((span) => {
          const a = find(span, arm);
          const b = find(span, BASELINE);
          return a && b ? [{ a, b }] : [];
        });
        return { id: g.id, mine, pairs: mine.map(({ a, b }) => ({ a: a.scores, b: b.scores })) };
      });
      const over = (pick: Pick, keep: (id: string) => boolean, gap?: number) =>
        present(perGauge.filter((g) => keep(g.id)).map((g) => paired(g.pairs, pick, gap)));
      const every = () => true;
      const avg = (xs: number[]) => (xs.length ? mean(xs) : null);
      const shared: number[] = [];
      const sds: number[] = [];
      for (const g of perGauge) {
        if (g.mine.length < 3) continue;
        const sets = g.mine.map(({ a }) => new Set(a.kept));
        const union = new Set(sets.flatMap((s) => [...s]));
        shared.push([...union].filter((l) => sets.every((s) => s.has(l))).length / union.size);
        const firsts = present(g.mine.map(({ a }) => (a.scores[0] ? RMS(a.scores[0]) : null)));
        if (firsts.length >= 3) {
          const m = mean(firsts);
          sds.push(Math.sqrt(mean(firsts.map((x) => (x - m) ** 2))));
        }
      }
      const left = (keep: (id: string) => boolean): [number, number] | null => {
        const ls = perGauge
          .filter((g) => keep(g.id))
          .flatMap((g) => g.mine.flatMap(({ a }) => (a.left ? [a.left] : [])));
        return ls.length
          ? [1000 * median(ls.map((l) => l.lines3)), median(ls.map((l) => l.beside_none))]
          : null;
      };
      ranked.push({
        arm,
        kept: median(held.map((a) => a.kept.length)),
        by_id: new Map(
          perGauge.flatMap((g) => {
            const d = paired(g.pairs, RMS);
            return d === null || !Number.isFinite(d) ? [] : [[g.id, d] as const];
          }),
        ),
      });
      arms.push({
        arm,
        windows: held.length,
        kept: median(held.map((a) => a.kept.length)),
        gain: statOf(over(RMS, (id) => gains.has(id))),
        rest: statOf(over(RMS, (id) => !gains.has(id))),
        semidiurnal: avg(over(SEMIDIURNAL, every)),
        higher: avg(over(HIGHER, every)),
        height: avg(over(HEIGHT, every)),
        time: avg(over(TIME, every)),
        by_gap: Array.from({ length: GAPS }, (_, gap) =>
          avg(over(RMS, (id) => gains.has(id), gap)),
        ),
        shared: shared.length ? median(shared) : null,
        rms_sd: sds.length ? median(sds) : null,
        left: { gain: left((id) => gains.has(id)), rest: left((id) => !gains.has(id)) },
      });
    }
    // The 79 are zero at every gauge any arm was scored at.
    const baseKept = all.flatMap(({ span }) => find(span, BASELINE)?.kept.length ?? []);
    const scored = new Set(ranked.flatMap((r) => [...r.by_id.keys()]));
    if (baseKept.length && scored.size)
      ranked.unshift({
        arm: BASELINE,
        kept: median(baseKept),
        by_id: new Map([...scored].map((id) => [id, 0])),
      });
    const triggered = all.flatMap(({ id, span }) => {
      const t = find(span, "triggered")?.trigger;
      return t ? [{ id, long: t.long }] : [];
    });
    const count = (keep: (id: string) => boolean): [number, number] => {
      const mine = triggered.filter((t) => keep(t.id));
      return [mine.filter((t) => t.long).length, mine.length];
    };
    const decoys = all.flatMap(({ span }) => span.decoys);
    const strong = decoys.filter((d) => d.ratio >= T_TIDE);
    // A decoy no yearly fit holds can't be judged by its yearly phases, and counts neither way.
    const judged = strong.filter((d) => d.steady !== null && d.steady !== undefined);
    tables.push({
      years: halves / 2,
      windows: all.length,
      arms,
      ...rank(ranked),
      trigger: triggered.length
        ? { gain: count((id) => gains.has(id)), rest: count((id) => !gains.has(id)) }
        : null,
      decoys: decoys.length
        ? {
            fitted: decoys.length,
            over: BARS.map((bar) => decoys.filter((d) => d.ratio >= bar).length / decoys.length),
            steady: judged.length ? judged.filter((d) => d.steady).length / judged.length : null,
            judged: judged.length,
            unjudged: strong.length - judged.length,
          }
        : null,
    });
  }
  const by_gauge: CompareGauge[] = [];
  for (const g of results) {
    const spans = longest(g);
    const pairs = (arm: string) =>
      spans.flatMap((span) => {
        const a = span.arms.find((x) => x.arm === arm);
        const b = span.arms.find((x) => x.arm === BASELINE);
        return a && b ? [{ a, b }] : [];
      });
    const base = present(
      spans
        .flatMap((s) => s.arms.find((a) => a.arm === BASELINE)?.scores ?? [])
        .map((s) => (s ? RMS(s) : null)),
    );
    if (!base.length) continue;
    by_gauge.push({
      id: g.id,
      name: info.get(g.id)?.name ?? g.id,
      gains: gains.has(g.id),
      years: (spans[0]!.to - spans[0]!.from) / 2,
      baseline: mean(base),
      arms: Object.fromEntries(
        ARM_NAMES.filter((a) => a !== BASELINE).map((arm) => [
          arm,
          paired(
            pairs(arm).map(({ a, b }) => ({ a: a.scores, b: b.scores })),
            RMS,
          ),
        ]),
      ),
      kept: Object.fromEntries(
        ARM_NAMES.map((arm) => {
          const ks = spans.flatMap((s) => {
            const a = s.arms.find((x) => x.arm === arm);
            return a ? [a.kept.length] : [];
          });
          return [arm, ks.length ? median(ks) : null];
        }),
      ),
    });
  }
  return {
    classed,
    engine: basis.engine,
    node_corrections: basis.node_corrections,
    basis: basis.digest.slice(0, 12),
    credits,
    gauges: gauges.map(({ id, name, source, final_year, years }) => ({
      id,
      name,
      source,
      final_year,
      years,
      gains: gains.has(id),
    })),
    tables,
    by_gauge,
    robust: robust.flatMap((r) =>
      r.arms.map((a) => ({
        id: r.id,
        name: info.get(r.id)?.name ?? r.id,
        gains: gains.has(r.id),
        arm: a.arm,
        kept: a.kept,
        plain: mean(present(a.plain.map((x) => (x ? RMS(x) : null)))),
        difference: paired([{ a: a.robust, b: a.plain }], RMS),
        largest: 1000 * a.largest,
      })),
    ),
  };
}

const pct = (x: number | null) => (x === null ? "" : `${f(100 * x, 0)}%`);
const pair = (x: [number, number] | null) => (x ? `${f(x[0], 1)} mm, ${f(x[1], 0)}` : "");

export function renderComparison(report: ComparisonReport): string {
  const gaining = report.gauges.filter((g) => g.gains).length;
  const shown = ARM_NAMES.filter((a) => a !== BASELINE);
  const out: string[] = [
    `# Choosing a fit's constituents: results${report.classed === "lab" ? " at the added gauges" : ""}`,
    "",
    `Written by \`scripts/fit-rules.ts\`. ${report.gauges.length} gauges, of which ${gaining} gain ${GAIN_MM} mm or more from the 59 compounds ${report.classed === "spectra" ? "in the [residual spectra](residual-spectra.md); the rest don't or have no 19-year fit there" : "in these fits, over each gauge's longest windows; the rest don't"}. Engine ${report.engine}, ${report.node_corrections} nodal corrections. The fits, windows' two-thirds rule and scores are those of the [fit rules](fit-rules.md#method).`,
    "",
    "## Arms",
    "",
    "- **79.** The candidates as the fit has them: the baseline every difference is from.",
    "- **0.9 of the separation.** The Rayleigh test asks for 0.9 of a cycle over the window, not a whole one.",
    "- **Named.** The naming rules: M1 for NO1; 2MN2 for L2, with NKM2 from 5 years; 2MK2 beside 2N2 from 5 years; under 5 years L2 and 2N2 held at what M2 and N2 imply, with 2MN2 and 2MK2 fitted to the rest; a compound with L2 as a parent under the catalog's name without it.",
    "- **138.** The 59 compounds after the 79.",
    "- **Catalog.** Every line of the engine's catalog the window separates, under the naming rules, with no cut or a ratio of 2, 7.7 or 12. M1A, M1B, O2 and NLK2 are left out, each being another name for a line the list has. The Rayleigh test takes them in the order of the candidates, the 59, the other lines that aren't compounds, then the other compounds, those of the fewest waves first.",
    `- **Steady.** The catalog at 7.7 without the lines whose phase, over fits of each year of the window, has a circular standard deviation over ${STEADY_PHASE}°. Windows of 5 years or more.`,
    `- **Triggered.** The named 79 are fitted without the window's last year; where that year's residual has ${f(1000 * TRIGGER, 1)} mm or more of line energy in the third-diurnal and higher species, the cut the residual spectra set on these gauges, the window gets the catalog at 7.7, and otherwise the named 79. Windows of 2 years or more.`,
    "",
  ];
  for (const t of report.tables) {
    out.push(`## ${t.years} ${t.years === 1 ? "year" : "years"}`, "", `${t.windows} windows.`, "");
    out.push(
      table(
        [
          "Arm",
          "Windows",
          "Kept",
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
          "Third-diurnal and up",
          "Height",
          "Time (min)",
        ],
        t.arms.map((a) => [
          a.arm,
          `${a.windows}`,
          f(a.kept, 0),
          ...statCells(a.gain),
          ...statCells(a.rest),
          signed(a.semidiurnal),
          signed(a.higher),
          signed(a.height),
          signed(a.time),
        ]),
      ),
      "",
      "By years after the window, mean over the gaining gauges, and across a gauge's windows: the share of the lines any window kept that every window kept, and the standard deviation of the RMS on the first year after.",
      "",
      table(
        [
          "Arm",
          ...Array.from({ length: GAPS }, (_, i) => `Year ${i + 1}`),
          "Kept by every window",
          "SD (mm)",
        ],
        t.arms.map((a) => [a.arm, ...a.by_gap.map((d) => signed(d)), pct(a.shared), f(a.rms_sd)]),
      ),
      "",
    );
    if (t.ranking.length)
      out.push(
        `Ranked by the decision rule over every gauge: each arm's mean difference from the 79 with its standard error, gauges being the unit, and its paired difference from the best arm. An arm is tied with the best unless that difference is over ${RULE.errors} standard errors and over ${RULE.floor} mm. The rule takes the tied arm of the fewest lines: **${t.choice}**.`,
        "",
        table(
          [
            "Arm",
            "Kept",
            "Gauges",
            "From the 79",
            "SE",
            "From the best",
            "SE",
            "Worse by 0.5",
            "Tied",
          ],
          t.ranking.map((r) => [
            r.arm,
            f(r.kept, 0),
            `${r.gauges}`,
            signed(r.mean),
            f(r.se),
            signed(r.from_best),
            f(r.from_best_se),
            `${r.worse}`,
            r.tied ? "yes" : "",
          ]),
        ),
        "",
      );
    if (t.arms.some((a) => a.left.gain || a.left.rest))
      out.push(
        `What the residual holds over the ${SPECTRUM_YEARS} years after the window: line energy in the third-diurnal and higher species, and lines beside no fitted constituent. Medians.`,
        "",
        table(
          ["Arm", "Gaining", "Rest"],
          t.arms.map((a) => [a.arm, pair(a.left.gain), pair(a.left.rest)]),
        ),
        "",
      );
    if (t.trigger)
      out.push(
        `The trigger took the long list for ${t.trigger.gain[0]} of ${t.trigger.gain[1]} windows at the gaining gauges and ${t.trigger.rest[0]} of ${t.trigger.rest[1]} at the rest.`,
        "",
      );
    if (t.decoys)
      out.push(
        `${t.decoys.fitted} decoys fitted beside every catalog line: ${pct(t.decoys.over[0]!)} have a ratio of 2 or more, ${pct(t.decoys.over[1]!)} of 7.7 or more and ${pct(t.decoys.over[2]!)} of 12 or more.${t.decoys.steady === null ? "" : ` Of those at 7.7 or more, a yearly fit holds ${t.decoys.judged}, of which the steadiness filter keeps ${pct(t.decoys.steady)}; the other ${t.decoys.unjudged} can't be judged by their yearly phases.`}`,
        "",
      );
  }
  out.push(
    "## Each gauge",
    "",
    "The baseline's RMS on the years after a gauge's longest windows, each arm's difference, in millimeters, and the lines each arm keeps.",
    "",
    table(
      ["Gauge", "Gains", "Years", "79", ...shown, ...ARM_NAMES.map((a) => `Kept: ${a}`)],
      report.by_gauge.map((g) => [
        `${g.name} (\`${g.id}\`)`,
        g.gains ? "yes" : "",
        f(g.years, g.years < 1 ? 1 : 0),
        f(g.baseline, 1),
        ...shown.map((a) => signed(g.arms[a])),
        ...ARM_NAMES.map((a) => f(g.kept[a], 0)),
      ]),
    ),
    "",
  );
  if (report.robust.length)
    out.push(
      "## Robust weights",
      "",
      "The lines two arms keep over a gauge's latest 19-year window, fitted again by the engine with robust weights, as the store's fit does after choosing its lines. The plain fit's RMS on the five years after, the robust fit's less it, and the largest difference of any constant between the two. Millimeters.",
      "",
      table(
        [
          "Gauge",
          "Gains",
          "Arm",
          "Kept",
          "Plain",
          "Robust less plain",
          "Largest constant difference",
        ],
        report.robust.map((r) => [
          `${r.name} (\`${r.id}\`)`,
          r.gains ? "yes" : "",
          r.arm,
          `${r.kept}`,
          f(r.plain, 1),
          signed(r.difference),
          f(r.largest, 1),
        ]),
      ),
      "",
    );
  out.push(...renderCredits(report.credits));
  return out.join("\n");
}
