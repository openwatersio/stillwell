/**
 * Ways of choosing a fit's constituents, compared on years the fits didn't
 * read: the candidates as they are, the candidates with the naming rules of
 * `rules.ts`, the 59 compounds after them, every catalog line a window
 * separates under several cuts, a filter on year-to-year phase, and the
 * residual's spectrum choosing between the short list and the long one. Each
 * is fitted over windows of half a year to 19 years cut from across a gauge's
 * record, so what a window's place in the record does to the kept set and the
 * score shows.
 */
import { CANDIDATES } from "./candidates.ts";
import { DECOY_CLEAR, T_TIDE } from "./cuts.ts";
import {
  constantIn,
  fitList,
  godin,
  halfHour,
  FIRST_YEAR,
  halfOf,
  spanOf,
  yearHour,
  type Lab,
  type LabLine,
  type ListFit,
  type ListOptions,
  type Model,
} from "./lab.ts";
import { coefficientsOf, columnsOf } from "./normal.ts";
import {
  barFor,
  bandsOf,
  COMPOUNDS,
  continuum,
  halfWidth,
  peaksOf,
  spectrum,
} from "./residual-spectrum.ts";
import {
  comparisons,
  fixedOn,
  follow,
  GAPS,
  inferred,
  L2_PARENTS,
  scoreYears,
  scorer,
  swap,
  unique,
  WINDOW_SHARE,
  type YearScore,
} from "./rules.ts";

/** Raised when what a gauge's results hold changes. */
export const COMPARISON_VERSION = 2;

/** Lengths of window, in half years, and the half years between the starts of windows of each length. */
export const SPANS: { halves: number; step: number }[] = [
  { halves: 1, step: 3 },
  { halves: 2, step: 4 },
  { halves: 4, step: 4 },
  { halves: 10, step: 6 },
  { halves: 38, step: 10 },
];
/** From this many half years a window separates lines two turns of the perigee apart. */
const PERIGEE_HALVES = 10;
/** Years after a window the residual's spectrum is taken over, as the residual spectra are. */
export const SPECTRUM_YEARS = 3;
/**
 * The residual spectra's cut on line energy in the third-diurnal and higher
 * species of one held-out year, in meters, above which a gauge gains from a
 * longer list. It was set on these gauges.
 */
export const TRIGGER = 0.0092;
/** The largest circular standard deviation of a line's yearly phases, in degrees, the steadiness filter keeps (Rijkswaterstaat 1984). */
export const STEADY_PHASE = 45;
/** The fewest yearly fits a line's steadiness is judged on. */
const STEADY_YEARS = 4;
/** Cycles a pair must separate by in the yearly fits, so a year of 365 days keeps the lines a cycle a year apart. */
const YEAR_RAYLEIGH = 0.9;

/** A window: half years `from` to before `to`, scored on the years from `scored`. */
export interface Span {
  from: number;
  to: number;
  scored: number;
}

/** The windows of each length a record gives, each ending at the start of a year or half a year before it. */
export function spansOf(first: number, final: number): Span[] {
  const out: Span[] = [];
  const last = halfOf(final - GAPS + 1);
  for (const { halves, step } of SPANS)
    for (let to = last; to - halves >= halfOf(first); to -= step)
      // A window that ends mid-year is scored from the next January.
      out.push({ from: to - halves, to, scored: FIRST_YEAR + Math.ceil(to / 2) });
  return out;
}

interface Context {
  lab: Lab;
  id: string;
  span: Span;
  /** M2 and N2 of the candidates' fit over the window, for the inferred lines. */
  m2: { amplitude: number; phase: number };
  n2: { amplitude: number; phase: number };
}

interface Built {
  candidates: number[];
  options?: ListOptions;
}

/**
 * A list under the naming rules: M1 for NO1; 2MN2 for L2, with the line two
 * turns of the perigee above it (NKM2) where the window separates them; 2MK2
 * beside 2N2 where the window separates them; and in a shorter window L2 and
 * 2N2 held at what M2 and N2 imply, with 2MN2 and 2MK2 fitted to the rest. A
 * compound with L2 as a parent goes under the catalog's name without it.
 */
export function named(context: Context, list: number[]): Built {
  const { lab, span, m2, n2 } = context;
  const line = (name: string) => lab.line(name);
  const long = span.to - span.from >= PERIGEE_HALVES;
  let candidates = swap(list, line("NO1"), [line("M1")]);
  candidates = swap(candidates, line("L2"), long ? [line("2MN2"), line("NKM2")] : [line("2MN2")]);
  candidates = long
    ? follow(candidates, line("2N2"), [line("2MK2")])
    : swap(candidates, line("2N2"), [line("2MK2")]);
  candidates = candidates.map((l) => {
    const twin = L2_PARENTS[lab.basis.lines[l]!.name];
    return twin ? line(twin) : l;
  });
  return {
    candidates: unique(candidates),
    options: long
      ? {}
      : {
          fixed: new Map([
            ...fixedOn(line("L2"), inferred("L2", m2, n2)),
            ...fixedOn(line("2N2"), inferred("2N2", m2, n2)),
          ]),
        },
  };
}

/**
 * Catalog lines left out of the long list: other forms of lines a candidate's
 * correction already carries (M1's two parts, and L2's with its own
 * correction, which the naming rules replace), and other names of the line
 * 2MK2 is fitted on.
 */
const LEFT_OUT = ["M1A", "M1B", "L2", "NO1", "O2", "NLK2"];

/** How many waves a compound combines: the sum of its members' factors, each without its sign. */
const order = (line: LabLine) => line.members.reduce((s, [, factor]) => s + Math.abs(factor), 0);

/**
 * Every catalog line, in the order the Rayleigh test takes them: the
 * candidates, the 59 compounds, the catalog's other lines that aren't
 * compounds, by speed, and its other compounds, those of the fewest waves
 * first and those with L2 as a parent last.
 */
export function catalogList(lab: Lab): number[] {
  const { lines } = lab.basis;
  const first = [...CANDIDATES.map((c) => c.name), ...COMPOUNDS].map((name) => lab.line(name));
  const out = new Set(LEFT_OUT.map((name) => lab.line(name)));
  const rest = lines
    .map((line, i) => ({ line, i }))
    .filter(({ line, i }) => line.kind === "catalog" && !first.includes(i));
  const withL2 = ({ line }: { line: LabLine }) => line.members.some(([name]) => name === "L2");
  const plain = rest
    .filter(({ line }) => !line.compound)
    .sort((a, b) => a.line.speed - b.line.speed);
  const compounds = rest
    .filter(({ line }) => line.compound)
    .sort(
      (a, b) =>
        Number(withL2(a)) - Number(withL2(b)) ||
        order(a.line) - order(b.line) ||
        a.line.speed - b.line.speed,
    );
  return unique([...first, ...plain.map((x) => x.i), ...compounds.map((x) => x.i)]).filter(
    (l) => !out.has(l) || first.includes(l),
  );
}

function fitOver(
  lab: Lab,
  id: string,
  from: number,
  to: number,
  built: Built,
): ListFit | undefined {
  const [start, end] = [halfHour(from), halfHour(to)];
  const { hours, count } = spanOf(lab.series(id), start, end);
  if (count < WINDOW_SHARE * (end - start)) return undefined;
  return fitList(
    lab.basis,
    lab.window(id, from, to),
    hours,
    built.candidates,
    (model) => lab.residual(id, model, start, end),
    {
      always: new Set([lab.line("Sa"), lab.line("Ssa")]),
      comparison: comparisons(lab),
      ...built.options,
    },
  );
}

/** The circular standard deviation, in degrees, of each line's phase over yearly fits of a list; lines no year fits are absent. */
export function yearlyPhases(
  lab: Lab,
  id: string,
  span: Span,
  built: Built,
  lines: readonly number[],
) {
  const vectors = new Map<number, { x: number; y: number; n: number }>();
  for (let from = span.from + (span.from % 2); from + 2 <= span.to; from += 2) {
    const fit = fitOver(lab, id, from, from + 2, {
      candidates: built.candidates.filter((l) => lines.includes(l)),
      options: { ...built.options, minRatio: 0, rayleigh: YEAR_RAYLEIGH },
    });
    if (!fit) continue;
    for (const l of fit.lines) {
      const { amplitude, phase } = constantIn(fit.model, l);
      if (!(amplitude > 0)) continue;
      const v = vectors.get(l) ?? { x: 0, y: 0, n: 0 };
      v.x += Math.cos((phase * Math.PI) / 180);
      v.y += Math.sin((phase * Math.PI) / 180);
      v.n++;
      vectors.set(l, v);
    }
  }
  const out = new Map<number, number>();
  for (const [l, { x, y, n }] of vectors)
    if (n >= STEADY_YEARS)
      out.set(l, (Math.sqrt(-2 * Math.log(Math.min(Math.hypot(x, y) / n, 1))) * 180) / Math.PI);
  return out;
}

/** Fit a list, then again without the lines whose yearly phases scatter more than `STEADY_PHASE`. */
function steady(lab: Lab, id: string, span: Span, built: Built): ListFit | undefined {
  const first = fitOver(lab, id, span.from, span.to, built);
  if (!first) return undefined;
  const always = new Set([lab.line("Sa"), lab.line("Ssa")]);
  const phases = yearlyPhases(lab, id, span, built, first.lines);
  const kept = first.lines.filter((l) => always.has(l) || !((phases.get(l) ?? 0) > STEADY_PHASE));
  if (kept.length === first.lines.length) return first;
  return fitOver(lab, id, span.from, span.to, {
    candidates: built.candidates.filter((l) => kept.includes(l)),
    options: built.options,
  });
}

/** What the spectrum of a model's residual over some years holds: the residual spectra's measures. */
export interface Left {
  /** Line energy in the third-diurnal and higher species, as its square root in meters. */
  lines3: number;
  /** Lines over the bar, and those beside no fitted constituent. */
  lines: number;
  beside_none: number;
}

export function leftOver(
  lab: Lab,
  id: string,
  model: Model,
  names: ReadonlySet<string>,
  from: number,
  to: number,
): Left | null {
  const series = lab.series(id);
  if (to > series.length || spanOf(series, from, to).count < WINDOW_SHARE * (to - from))
    return null;
  const spec = spectrum(godin(lab.residual(id, model, from, to)));
  const floor = continuum(spec.power, halfWidth(spec.n));
  const peaks = peaksOf(spec, floor, barFor(spec.n).family, names);
  const bands = bandsOf(spec, floor, peaks);
  return {
    lines3: Math.sqrt(bands.filter((b) => b.species >= 3).reduce((s, b) => s + b.lines, 0)),
    lines: peaks.length,
    beside_none: peaks.filter((p) => p.fitted === null).length,
  };
}

export interface ArmOutcome {
  arm: string;
  /** The lines fitted, by their place in the basis. */
  kept: number[];
  condition: number;
  scores: (YearScore | null)[];
  /** The spectrum of the residual over the three years after the window; null where they lack hours. */
  left: Left | null;
  /** For the triggered arm: the measure it read, in meters, and whether it took the long list. */
  trigger?: { lines3: number; long: boolean };
}

export interface SpanResult extends Span {
  hours: number;
  arms: ArmOutcome[];
  /** Decoys fitted with every catalog line: each one's ratio, and whether the steadiness filter keeps it, null where no yearly fit holds the decoy to judge it. */
  decoys: { name: string; ratio: number; steady: boolean | null }[];
}

export interface GaugeComparison {
  id: string;
  spans: SpanResult[];
}

export const ARM_NAMES = [
  "79",
  "79, 0.9 of the separation",
  "79 named",
  "138",
  "138 named",
  "catalog, no cut",
  "catalog, 2",
  "catalog, 7.7",
  "catalog, 12",
  "catalog, 7.7, 0.9 of the separation",
  "catalog, 7.7, steady",
  "triggered",
] as const;

export function compareGauge(lab: Lab, id: string, first: number, final: number): GaugeComparison {
  const series = lab.series(id);
  const years = scorer(series);
  const line = (name: string) => lab.line(name);
  const seventyNine = unique(CANDIDATES.map((c) => line(c.name)));
  const longer = unique([...seventyNine, ...COMPOUNDS.map(line)]);
  const catalog = catalogList(lab);
  const decoyLines = lab.basis.lines.flatMap((l, i) => (l.kind === "decoy" ? [i] : []));
  const speed = (l: number) => lab.basis.lines[l]!.speed;
  const spans: SpanResult[] = [];
  for (const span of spansOf(first, final)) {
    const plain = fitOver(lab, id, span.from, span.to, { candidates: seventyNine });
    if (!plain) continue;
    const context: Context = {
      lab,
      id,
      span,
      m2: constantIn(plain.model, line("M2")),
      n2: constantIn(plain.model, line("N2")),
    };
    const halves = span.to - span.from;
    const cut = (built: Built, options: ListOptions): Built => ({
      candidates: built.candidates,
      options: { ...built.options, ...options },
    });
    const all = named(context, catalog);
    const short = named(context, seventyNine);
    const builds: Record<string, () => ListFit | undefined> = {
      "79": () => plain,
      "79, 0.9 of the separation": () =>
        fitOver(lab, id, span.from, span.to, {
          candidates: seventyNine,
          options: { rayleigh: 0.9 },
        }),
      "79 named": () => fitOver(lab, id, span.from, span.to, short),
      "138": () => fitOver(lab, id, span.from, span.to, { candidates: longer }),
      "138 named": () => fitOver(lab, id, span.from, span.to, named(context, longer)),
      "catalog, no cut": () => fitOver(lab, id, span.from, span.to, cut(all, { minRatio: 0 })),
      "catalog, 2": () => fitOver(lab, id, span.from, span.to, all),
      "catalog, 7.7": () => fitOver(lab, id, span.from, span.to, cut(all, { minRatio: T_TIDE })),
      "catalog, 12": () => fitOver(lab, id, span.from, span.to, cut(all, { minRatio: 12 })),
      "catalog, 7.7, 0.9 of the separation": () =>
        fitOver(lab, id, span.from, span.to, cut(all, { minRatio: T_TIDE, rayleigh: 0.9 })),
      "catalog, 7.7, steady": () =>
        halves >= 2 * (STEADY_YEARS + 1)
          ? steady(lab, id, span, cut(all, { minRatio: T_TIDE }))
          : undefined,
    };
    const fits = new Map<string, ListFit>();
    const arms: ArmOutcome[] = [];
    const outcome = (arm: string, fit: ListFit, trigger?: ArmOutcome["trigger"]): ArmOutcome => {
      const names = new Set(
        fit.model.columns
          .filter((c) => c % 2 === 1)
          .map((c) => lab.basis.lines[(c - 1) >> 1]!.name),
      );
      return {
        arm,
        kept: fit.lines,
        condition: fit.condition,
        scores: scoreYears(lab, id, years, fit.model, span.scored),
        left:
          halves >= PERIGEE_HALVES
            ? leftOver(
                lab,
                id,
                fit.model,
                names,
                yearHour(span.scored),
                yearHour(span.scored + SPECTRUM_YEARS),
              )
            : null,
        ...(trigger === undefined ? {} : { trigger }),
      };
    };
    for (const [arm, build] of Object.entries(builds)) {
      const fit = build();
      if (!fit) continue;
      fits.set(arm, fit);
      arms.push(outcome(arm, fit));
    }
    // The residual's spectrum chooses: the named candidates are fitted without the window's last
    // year, M2 and N2 for the inferred lines included, and that year's line energy says whether
    // the whole window gets the long list. A window whose last year can't be read has no such arm.
    if (halves >= 4 && span.to % 2 === 0) {
      const earlier = { ...span, to: span.to - 2 };
      const alone = fitOver(lab, id, earlier.from, earlier.to, { candidates: seventyNine });
      const before =
        alone &&
        fitOver(
          lab,
          id,
          earlier.from,
          earlier.to,
          named(
            {
              ...context,
              span: earlier,
              m2: constantIn(alone.model, line("M2")),
              n2: constantIn(alone.model, line("N2")),
            },
            seventyNine,
          ),
        );
      const names = new Set((before?.lines ?? []).map((l) => lab.basis.lines[l]!.name));
      const read = before
        ? leftOver(lab, id, before.model, names, halfHour(span.to - 2), halfHour(span.to))
        : null;
      const fit = read && fits.get(read.lines3 >= TRIGGER ? "catalog, 7.7" : "79 named");
      if (read && fit)
        arms.push(outcome("triggered", fit, { lines3: read.lines3, long: read.lines3 >= TRIGGER }));
    }
    // Decoys beside every catalog line the window separates, and through the steadiness filter.
    const { hours } = spanOf(series, halfHour(span.from), halfHour(span.to));
    const base = fits.get("catalog, no cut");
    const decoys: SpanResult["decoys"] = [];
    if (base) {
      const clear = (a: number, b: number) => (Math.abs(speed(a) - speed(b)) * hours) / 360;
      const valid: number[] = [];
      for (const d of decoyLines)
        if (
          all.candidates.every((c) => clear(d, c) >= DECOY_CLEAR) &&
          valid.every((v) => clear(d, v) >= DECOY_CLEAR)
        )
          valid.push(d);
      if (valid.length) {
        const list: Built = {
          candidates: [...all.candidates, ...valid],
          options: { ...all.options, minRatio: 0 },
        };
        const fit = fitOver(lab, id, span.from, span.to, list);
        const phases =
          fit && halves >= 2 * (STEADY_YEARS + 1)
            ? yearlyPhases(lab, id, span, list, fit.lines)
            : undefined;
        for (const d of valid) {
          const ratio = fit?.ratios.get(d);
          if (ratio !== undefined)
            decoys.push({
              name: lab.basis.lines[d]!.name,
              ratio,
              steady: phases?.has(d) ? !(phases.get(d)! > STEADY_PHASE) : null,
            });
        }
      }
    }
    spans.push({ ...span, hours: plain.solution.n, arms, decoys });
  }
  return { id, spans };
}

// ---------------------------------------------------------------------------
// Robust weights

/** What the robust check asks of the engine's fit beside the nodal corrections, as the store's fit does. */
export const ROBUST_OPTIONS = { robust: true, dropDependent: true } as const;

/** The gauges the robust check is run on: six that gain and six of the rest. */
export const ROBUST_GAUGES = [
  "coops/9455920",
  "pegelonline/5952050",
  "rws/vlissingen",
  "coops/8410140",
  "coops/8545240",
  "pegelonline/5990020",
  "coops/1612340",
  "coops/9410170",
  "kartverket/BGO",
  "coops/8665530",
  "kartverket/TOS",
  "coops/8771450",
];

export interface RobustResult {
  id: string;
  arms: {
    arm: string;
    kept: number;
    /** Scores of the lab's plain fit and of the engine's fit of the same lines with robust weights. */
    plain: (YearScore | null)[];
    robust: (YearScore | null)[];
    /** The largest difference of any constant between the two, meters. */
    largest: number;
  }[];
}

/**
 * The lines two arms keep over a gauge's latest 19-year window, fitted again
 * by `refit`, the engine with robust weights, and scored beside the plain
 * fit. `refit` gives each name's amplitude and phase.
 */
export function robustCheck(
  lab: Lab,
  id: string,
  first: number,
  final: number,
  refit: (
    samples: { time: Date; value: number }[],
    names: string[],
  ) => { name: string; amplitude: number; phase: number; offset?: number }[] & { offset?: number },
): RobustResult {
  const span = spansOf(first, final).find((s) => s.to - s.from === 38);
  const out: RobustResult = { id, arms: [] };
  if (!span) return out;
  const line = (name: string) => lab.line(name);
  const series = lab.series(id);
  const years = scorer(series);
  const seventyNine = unique(CANDIDATES.map((c) => line(c.name)));
  const plain = fitOver(lab, id, span.from, span.to, { candidates: seventyNine });
  if (!plain) return out;
  const context: Context = {
    lab,
    id,
    span,
    m2: constantIn(plain.model, line("M2")),
    n2: constantIn(plain.model, line("N2")),
  };
  const all = named(context, catalogList(lab));
  const fits: [string, ListFit | undefined][] = [
    ["79", plain],
    [
      "catalog, 7.7",
      fitOver(lab, id, span.from, span.to, {
        ...all,
        options: { ...all.options, minRatio: T_TIDE },
      }),
    ],
  ];
  const samples: { time: Date; value: number }[] = [];
  const origin = Date.UTC(FIRST_YEAR, 0, 1);
  for (let h = halfHour(span.from); h < halfHour(span.to); h++)
    if (Number.isFinite(series[h]!))
      samples.push({ time: new Date(origin + h * 3_600_000), value: series[h]! });
  for (const [arm, fit] of fits) {
    if (!fit) continue;
    const names = fit.lines.map((l) => lab.basis.lines[l]!.name);
    const constants = refit(samples, names);
    const columns = [0];
    const beta = [constants.offset ?? 0];
    let largest = 0;
    for (const c of constants) {
      const [cos, sin] = columnsOf(line(c.name));
      const [x, y] = coefficientsOf(c.amplitude, c.phase);
      columns.push(cos, sin);
      beta.push(x, y);
      const ours = constantIn(fit.model, line(c.name));
      const [ox, oy] = coefficientsOf(ours.amplitude, ours.phase);
      largest = Math.max(largest, Math.hypot(x - ox, y - oy));
    }
    out.arms.push({
      arm,
      kept: names.length,
      plain: scoreYears(lab, id, years, fit.model, span.scored),
      robust: scoreYears(lab, id, years, { columns, beta: Float64Array.from(beta) }, span.scored),
      largest,
    });
  }
  return out;
}
