/**
 * Rules for naming lines that share a frequency or lie closer than a record
 * separates, tried on L2 with 2MN2 and on 2N2 with the line two turns of the
 * perigee below it, and the cut that decides which candidates a fit keeps.
 * Each rule is an arm: a list of candidates and how it is fitted. Every arm
 * is fitted over windows cut from a gauge's record and scored on the five
 * years after each window.
 */
import { CANDIDATES } from "./candidates.ts";
import {
  constantIn,
  fitList,
  halfOf,
  observe,
  scoreOn,
  spanOf,
  yearHour,
  type Lab,
  type ListFit,
  type ListOptions,
  type Model,
  type Observed,
} from "./lab.ts";
import { coefficientsOf, columnsOf, constantOf, project } from "./normal.ts";
import { COMPOUNDS } from "./residual-spectrum.ts";

/** Raised when what a gauge's results hold changes. */
export const RULES_VERSION = 2;

/** Lengths of window, in years. */
export const LENGTHS = [19, 5, 2, 1] as const;
/** Years between the starts of windows of each length. */
const STEP: Record<number, number> = { 19: 19, 5: 3, 2: 2, 1: 2 };
/** Years scored after each window. */
export const GAPS = 5;
/** The share of a window's hours, and of a scored year's, that must have a value. */
export const WINDOW_SHARE = 2 / 3;
export const YEAR_SHARE = 1 / 2;
/** From this length a record separates lines two turns of the perigee apart (4.42 years). */
export const PERIGEE_YEARS = 5;

/**
 * Schureman's mean coefficients of the equilibrium tide (Special Publication
 * 98, Table 2), by which he infers L2 and 2N2 from M2 and N2 (¶232).
 */
const MEAN = { M2: 0.4543, N2: 0.088, L2: 0.0126, "2N2": 0.0117 } as const;

interface Constant {
  amplitude: number;
  phase: number;
}

/**
 * The astronomical L2 or 2N2 a gauge's M2 and N2 imply: the response, each
 * line's size and lag over its equilibrium coefficient, taken as linear in
 * frequency across the three lines, which are evenly spaced. It is
 * Schureman's inference with both neighbors used for the size as well as the
 * lag.
 */
export function inferred(target: "L2" | "2N2", m2: Constant, n2: Constant): Constant {
  const z = (c: Constant, mean: number) => {
    const [x, y] = coefficientsOf(c.amplitude / mean, c.phase);
    return [x, y] as const;
  };
  const [a, b] = [z(m2, MEAN.M2), z(n2, MEAN.N2)];
  const [near, far] = target === "L2" ? [a, b] : [b, a];
  const { amplitude, phase } = constantOf(2 * near[0] - far[0], 2 * near[1] - far[1]);
  return { amplitude: amplitude * MEAN[target], phase };
}

/** A window of a gauge's record: `years` before the start of `end`. */
export interface Window {
  years: number;
  end: number;
}

/** The windows of each length a record from `first` to `final` gives, each with five years after it. */
export function windowsOf(first: number, final: number): Window[] {
  const out: Window[] = [];
  for (const years of LENGTHS)
    for (let end = final - GAPS + 1; end - years >= first; end -= STEP[years]!)
      out.push({ years, end });
  return out;
}

export type Base = "79" | "138";

interface Context {
  lab: Lab;
  years: number;
  /** The base list's lines, in order. */
  base: number[];
  /** M2 and N2 of the base list's fit over the window. */
  m2: Constant;
  n2: Constant;
}

interface Built {
  candidates: number[];
  options?: ListOptions;
}

export interface Arm {
  name: string;
  /** The shortest and longest windows it is fitted over, in years. */
  from?: number;
  to?: number;
  /** Only on this base list. */
  base?: Base;
  build: (context: Context) => Built;
}

export const swap = (list: number[], out: number, lines: number[]) =>
  list.flatMap((l) => (l === out ? lines : [l]));
export const follow = (list: number[], after: number, lines: number[]) =>
  list.flatMap((l) => (l === after ? [l, ...lines] : [l]));
export const fixedOn = (line: number, constant: Constant) => {
  const [c, s] = columnsOf(line);
  const [x, y] = coefficientsOf(constant.amplitude, constant.phase);
  return [
    [c, x],
    [s, y],
  ] as [number, number][];
};

/**
 * Compounds of the 59 that have L2 as a parent, each with the catalog's line
 * of the same speed built without it. A parent L2 carries L2's nodal
 * correction, perigee term included, into the compound.
 */
export const L2_PARENTS: Record<string, string> = {
  MLN2S2: "3M2S2",
  "2ML2S2": "MnuS2",
  "2MLS4": "Mnu4",
  ML4: "3MN4",
  SL4: "2MSN4",
  "2NMLS6": "3MNS6",
  "2MLNS6": "4MS6",
  "3MLS6": "2Mnu6",
  "2ML6": "4MN6",
  MSL6: "3MSN6",
  "4MLS8": "3Mnu8",
};

export const ARMS: Arm[] = [
  { name: "L2", build: ({ base }) => ({ candidates: base }) },
  {
    name: "2MN2",
    build: ({ lab, base }) => ({ candidates: swap(base, lab.line("L2"), [lab.line("2MN2")]) }),
  },
  {
    name: "2MN2, NKM2",
    from: PERIGEE_YEARS,
    build: ({ lab, base }) => ({
      candidates: swap(base, lab.line("L2"), [lab.line("2MN2"), lab.line("NKM2")]),
    }),
  },
  {
    name: "2MN2, NKM2, no 3L2",
    from: 19,
    build: ({ lab, base }) => ({
      candidates: swap(base, lab.line("L2"), [lab.line("2MN2"), lab.line("NKM2")]).filter(
        (l) => l !== lab.line("3L2"),
      ),
    }),
  },
  {
    name: "L2, 2MN2",
    from: PERIGEE_YEARS,
    build: ({ lab, base }) => ({
      candidates: follow(base, lab.line("L2"), [lab.line("2MN2")]),
      options: {
        together: (a, b) => [a, b].includes(lab.line("L2")) && [a, b].includes(lab.line("2MN2")),
      },
    }),
  },
  {
    name: "free L2",
    from: PERIGEE_YEARS,
    build: ({ lab, base, years }) => ({
      candidates: swap(base, lab.line("L2"), [
        lab.line("free L2"),
        lab.line("free L2 +2p"),
        ...(years >= 19 ? [lab.line("free L2 −N"), lab.line("free L2 +N")] : []),
      ]),
    }),
  },
  {
    name: "inferred L2, 2MN2",
    build: ({ lab, base, m2, n2 }) => ({
      candidates: swap(base, lab.line("L2"), [lab.line("2MN2")]),
      options: { fixed: new Map(fixedOn(lab.line("L2"), inferred("L2", m2, n2))) },
    }),
  },
  ...["2MK2", "O2", "NLK2", "free 2N2 −2p"].map((name): Arm => ({
    name: `2N2, ${name}`,
    from: PERIGEE_YEARS,
    build: ({ lab, base, years }) => ({
      candidates: follow(base, lab.line("2N2"), [
        lab.line(name),
        ...(name.startsWith("free") && years >= 19
          ? [lab.line("free 2N2 −2p −N"), lab.line("free 2N2 −2p +N")]
          : []),
      ]),
    }),
  })),
  {
    name: "2MK2 for 2N2",
    to: PERIGEE_YEARS - 1,
    build: ({ lab, base }) => ({ candidates: swap(base, lab.line("2N2"), [lab.line("2MK2")]) }),
  },
  {
    name: "inferred 2N2, 2MK2",
    build: ({ lab, base, m2, n2 }) => ({
      candidates: swap(base, lab.line("2N2"), [lab.line("2MK2")]),
      options: { fixed: new Map(fixedOn(lab.line("2N2"), inferred("2N2", m2, n2))) },
    }),
  },
  {
    name: "2MN2, NKM2 and 2N2, 2MK2",
    from: PERIGEE_YEARS,
    build: ({ lab, base }) => ({
      candidates: follow(
        swap(base, lab.line("L2"), [lab.line("2MN2"), lab.line("NKM2")]),
        lab.line("2N2"),
        [lab.line("2MK2")],
      ),
    }),
  },
  {
    name: "both inferred",
    build: ({ lab, base, m2, n2 }) => ({
      candidates: swap(swap(base, lab.line("L2"), [lab.line("2MN2")]), lab.line("2N2"), [
        lab.line("2MK2"),
      ]),
      options: {
        fixed: new Map([
          ...fixedOn(lab.line("L2"), inferred("L2", m2, n2)),
          ...fixedOn(lab.line("2N2"), inferred("2N2", m2, n2)),
        ]),
      },
    }),
  },
  {
    name: "compounds without L2",
    base: "138",
    build: ({ lab, base }) => ({
      candidates: base.map((l) => {
        const twin = L2_PARENTS[lab.basis.lines[l]!.name];
        return twin ? lab.line(twin) : l;
      }),
    }),
  },
  {
    name: "compounds without L2, 2MN2, NKM2 and 2N2, 2MK2",
    base: "138",
    from: PERIGEE_YEARS,
    build: ({ lab, base }) => ({
      candidates: follow(
        swap(base, lab.line("L2"), [lab.line("2MN2"), lab.line("NKM2")]),
        lab.line("2N2"),
        [lab.line("2MK2")],
      ).map((l) => {
        const twin = L2_PARENTS[lab.basis.lines[l]!.name];
        return twin ? lab.line(twin) : l;
      }),
    }),
  },
  {
    name: "compounds without L2, both inferred",
    base: "138",
    build: ({ lab, base, m2, n2 }) => ({
      candidates: swap(swap(base, lab.line("L2"), [lab.line("2MN2")]), lab.line("2N2"), [
        lab.line("2MK2"),
      ]).map((l) => {
        const twin = L2_PARENTS[lab.basis.lines[l]!.name];
        return twin ? lab.line(twin) : l;
      }),
      options: {
        fixed: new Map([
          ...fixedOn(lab.line("L2"), inferred("L2", m2, n2)),
          ...fixedOn(lab.line("2N2"), inferred("2N2", m2, n2)),
        ]),
      },
    }),
  },
];

/**
 * Other names one line can be fitted under: the candidate the list keeps, and
 * a catalog name with the same Doodson numbers and another nodal correction.
 */
export const OTHER_NAMES: [string, string][] = [
  ["NO1", "M1"],
  ["MO3", "2MK3"],
  ["mu2", "2MS2"],
  ["eps2", "MNS2"],
  ["tau1", "MP1"],
  ["2MK5", "3MO5"],
  ["SO3", "MP3"],
  ["eta2", "KJ2"],
];
/** From this length both names of a line are fitted together, told apart by their nodal modulation. */
export const NODAL_YEARS = 19;

export const unique = (list: number[]) => [...new Set(list)];

ARMS.push(
  ...OTHER_NAMES.flatMap(([kept, other]): Arm[] => [
    {
      name: `${other} for ${kept}`,
      build: ({ lab, base }) => ({
        candidates: unique(swap(base, lab.line(kept), [lab.line(other)])),
      }),
    },
    {
      name: `${kept}, ${other}`,
      from: NODAL_YEARS,
      build: ({ lab, base }) => ({
        candidates: unique(follow(base, lab.line(kept), [lab.line(other)])),
        options: {
          together: (a, b) => [a, b].includes(lab.line(kept)) && [a, b].includes(lab.line(other)),
        },
      }),
    },
  ]),
);

/** The lines whose constants each arm's result keeps. */
export const WATCHED = [
  "M2",
  "N2",
  "S2",
  "K2",
  "O1",
  "L2",
  "2MN2",
  "NKM2",
  "3L2",
  "lambda2",
  "2N2",
  "2MK2",
  "O2",
  "NLK2",
  "mu2",
  ...OTHER_NAMES.flat(),
  "free L2",
  "free L2 +2p",
  "free L2 −N",
  "free L2 +N",
  "free 2N2 −2p",
  "free 2N2 −2p −N",
  "free 2N2 −2p +N",
];

/** A model's score on one year, as the results keep it. */
export interface YearScore {
  year: number;
  hours: number;
  /** RMS of the tidal-band residual, in meters. */
  rms: number;
  /** The same in each species' band from the diurnal. */
  species: number[];
  /** High and low waters: RMS of the time difference in minutes, and of the height difference in meters. */
  time_rms_min: number;
  height_rms_m: number;
  turns: number;
}

export interface ArmResult {
  arm: string;
  base: Base;
  /** Lines fitted. */
  kept: number;
  /** The condition number of the fit of every separable candidate. */
  condition: number;
  /** RMS of the fit's residual over its own window, in meters. */
  window_rms: number;
  /** Amplitude in meters, phase lag in degrees and ratio of each watched line the model holds. */
  constants: Record<string, [number, number, number | null]>;
  /** One for each of the five years after the window; null where the year has too few hours. */
  scores: (YearScore | null)[];
}

export interface WindowResult extends Window {
  hours: number;
  arms: ArmResult[];
}

/** What a named line would put on free lines, and what the free lines hold: each sideline over the main line. */
export interface Sidelines {
  group: "L2" | "2N2";
  /** The free main line's amplitude, in meters. */
  main: number;
  /** For each sideline: the observed ratio to the main line as [real, imaginary], and each name's. */
  lines: {
    line: string;
    observed: [number, number];
    ratio: number;
    named: Record<string, [number, number]>;
  }[];
}

export interface GaugeRules {
  id: string;
  windows: WindowResult[];
  sidelines: Sidelines[];
}

/** Every observed year a gauge is scored on, made once. */
class Years {
  private readonly held = new Map<number, Observed | null>();
  private readonly series: Float32Array;
  constructor(series: Float32Array) {
    this.series = series;
  }
  of(year: number): Observed | null {
    let observed = this.held.get(year);
    if (observed === undefined) {
      const [from, to] = [yearHour(year), yearHour(year + 1)];
      const { count } = spanOf(this.series, from, Math.min(to, this.series.length));
      observed =
        to <= this.series.length && count >= YEAR_SHARE * (to - from)
          ? observe(this.series, from, to)
          : null;
      this.held.set(year, observed);
    }
    return observed;
  }
}

/** Score a model on the years after a window. */
export function scoreYears(
  lab: Lab,
  id: string,
  years: Years,
  model: Model,
  end: number,
): (YearScore | null)[] {
  const series = lab.series(id);
  return Array.from({ length: GAPS }, (_, gap) => {
    const observed = years.of(end + gap);
    if (!observed) return null;
    const score = scoreOn(observed, series, lab.predict(model, observed.from, observed.to));
    // A year whose hours the filter leaves none of has no score, though it has half its hours.
    if (!(score.hours > 0) || !Number.isFinite(score.rms)) return null;
    return {
      year: end + gap,
      hours: score.hours,
      rms: score.rms,
      species: score.species,
      time_rms_min: score.turns.timeRms,
      height_rms_m: score.turns.heightRms,
      turns: score.turns.matched,
    };
  });
}

export const scorer = (series: Float32Array) => new Years(series);

/** Sa and Ssa, which the store's fit judges by their yearly spread and these fits keep. */
const seasonal = (lab: Lab) => new Set([lab.line("Sa"), lab.line("Ssa")]);

/** Each candidate's Rayleigh comparison, by line, as the store's fit passes them to the engine. */
export function comparisons(lab: Lab): (line: number) => number | undefined {
  const map = new Map(
    CANDIDATES.flatMap((c) =>
      c.comparison ? [[lab.line(c.name), lab.line(c.comparison)] as const] : [],
    ),
  );
  return (line) => map.get(line);
}

export function baseLines(lab: Lab, base: Base): number[] {
  const names = [...CANDIDATES.map((c) => c.name), ...(base === "138" ? COMPOUNDS : [])];
  return [...new Set(names.map((name) => lab.line(name)))];
}

/** Fit one arm's list over a window. */
export function fitArm(lab: Lab, id: string, window: Window, built: Built): ListFit | undefined {
  const [from, to] = [yearHour(window.end - window.years), yearHour(window.end)];
  const { hours, count } = spanOf(lab.series(id), from, to);
  if (count < WINDOW_SHARE * (to - from)) return undefined;
  const normal = lab.window(id, halfOf(window.end - window.years), halfOf(window.end));
  return fitList(
    lab.basis,
    normal,
    hours,
    built.candidates,
    (model) => lab.residual(id, model, from, to),
    { always: seasonal(lab), comparison: comparisons(lab), ...built.options },
  );
}

function sidelines(lab: Lab, id: string, window: Window): Sidelines[] {
  const normal = lab.window(id, halfOf(window.end - window.years), halfOf(window.end));
  const base = baseLines(lab, "79");
  const groups = [
    {
      group: "L2" as const,
      out: "L2",
      main: "free L2",
      sides: ["free L2 +2p", "free L2 −N", "free L2 +N"],
      names: ["L2", "2MN2"],
    },
    {
      group: "2N2" as const,
      out: "",
      main: "free 2N2 −2p",
      sides: ["free 2N2 −2p −N", "free 2N2 −2p +N"],
      names: ["2MK2", "O2", "NLK2"],
    },
  ];
  const out: Sidelines[] = [];
  for (const { group, out: dropped, main, sides, names } of groups) {
    const free = [main, ...sides].map((n) => lab.line(n));
    const candidates = [...base.filter((l) => !dropped || l !== lab.line(dropped)), ...free];
    const fit = fitArm(lab, id, window, { candidates, options: { minRatio: 0 } });
    if (!fit) continue;
    const top = constantIn(fit.model, free[0]!);
    const over = (c: Constant, m: Constant): [number, number] => {
      const r = c.amplitude / m.amplitude;
      const d = ((c.phase - m.phase) * Math.PI) / 180;
      return [r * Math.cos(d), r * Math.sin(d)];
    };
    const freeColumns = free.flatMap((l) => columnsOf(l));
    const named = names.map((name) => {
      const p = project(normal, columnsOf(lab.line(name))[0], freeColumns);
      const constants = free.map((_, i) => constantOf(p.beta[2 * i]!, p.beta[2 * i + 1]!));
      return { name, constants };
    });
    out.push({
      group,
      main: top.amplitude,
      lines: sides.map((line, i) => {
        const c = constantIn(fit.model, free[i + 1]!);
        return {
          line,
          observed: over(c, top),
          ratio: fit.ratios.get(free[i + 1]!) ?? 0,
          named: Object.fromEntries(
            named.map(({ name, constants }) => [name, over(constants[i + 1]!, constants[0]!)]),
          ),
        };
      }),
    });
  }
  return out;
}

/** Every arm over every window of one gauge. */
export function gaugeRules(lab: Lab, id: string, first: number, final: number): GaugeRules {
  const series = lab.series(id);
  const years = scorer(series);
  const windows: WindowResult[] = [];
  let free: Sidelines[] = [];
  for (const window of windowsOf(first, final)) {
    const arms: ArmResult[] = [];
    let hours = 0;
    for (const base of ["79", "138"] as const) {
      const lines = baseLines(lab, base);
      const plain = fitArm(lab, id, window, { candidates: lines });
      if (!plain) break;
      hours = plain.solution.n;
      const context: Context = {
        lab,
        years: window.years,
        base: lines,
        m2: constantIn(plain.model, lab.line("M2")),
        n2: constantIn(plain.model, lab.line("N2")),
      };
      for (const arm of ARMS) {
        if (arm.base && arm.base !== base) continue;
        if (window.years < (arm.from ?? 0) || window.years > (arm.to ?? Infinity)) continue;
        const fit = arm.name === "L2" ? plain : fitArm(lab, id, window, arm.build(context));
        if (!fit) continue;
        const constants: ArmResult["constants"] = {};
        for (const name of WATCHED) {
          const line = lab.line(name);
          const c = constantIn(fit.model, line);
          if (c.amplitude > 0)
            constants[name] = [c.amplitude, c.phase, fit.ratios.get(line) ?? null];
        }
        arms.push({
          arm: arm.name,
          base,
          kept: fit.lines.length,
          condition: fit.condition,
          window_rms: Math.sqrt(fit.solution.rss / fit.solution.n),
          constants,
          scores: scoreYears(lab, id, years, fit.model, window.end),
        });
      }
    }
    if (arms.length) windows.push({ ...window, hours, arms });
    if (window.years === 19 && arms.length) free = sidelines(lab, id, window);
  }
  return { id, windows, sidelines: free };
}
