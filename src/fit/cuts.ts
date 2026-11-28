/**
 * The cut that decides which candidates a fit keeps, measured: the ratio a
 * line must reach, whether failing lines go all at once or weakest first, and
 * how many lines with no tide in them each cut keeps. Decoys, lines at
 * frequencies where no tide is expected, are fitted with the candidates over
 * each window, and the share of them a cut keeps is its false-positive rate
 * on that gauge's own residual.
 */
import {
  constantIn,
  fitList,
  halfOf,
  spanOf,
  yearHour,
  type Lab,
  type ListOptions,
} from "./lab.ts";
import {
  baseLines,
  comparisons,
  scoreYears,
  scorer,
  WINDOW_SHARE,
  windowsOf,
  type Base,
  type Window,
  type YearScore,
} from "./rules.ts";

/** Raised when what a gauge's results hold changes. */
export const CUTS_VERSION = 1;

/**
 * t_tide's cut of 2 in the engine's ratio. t_tide divides the amplitude by
 * the half-width of its 95% interval, 1.96 standard errors, before squaring
 * (Pawlowicz, Beardsley and Lentz 2002), so its 2 is 2 × 1.96² here.
 */
export const T_TIDE = 2 * 1.96 ** 2;

export interface Cut {
  name: string;
  options: ListOptions;
}

export const CUTS: Cut[] = [
  { name: "none", options: { minRatio: 0 } },
  { name: "2", options: { minRatio: 2 } },
  { name: "2, weakest first", options: { minRatio: 2, stepwise: true } },
  { name: "4", options: { minRatio: 4 } },
  { name: "7.7", options: { minRatio: T_TIDE } },
  { name: "7.7, weakest first", options: { minRatio: T_TIDE, stepwise: true } },
  { name: "12", options: { minRatio: 12 } },
  { name: "2, half the separation", options: { minRatio: 2, rayleigh: 0.5 } },
  { name: "7.7, half the separation", options: { minRatio: T_TIDE, rayleigh: 0.5 } },
];

/** Cycles over the window a decoy must lie from every candidate, and from every other decoy. */
export const DECOY_CLEAR = 1.5;

export interface DecoyResult {
  name: string;
  /** `between` the groups of a species, or `beside` a main line, inside the rise around it. */
  kind: "between" | "beside";
  /** Its ratio in the fit of every separable candidate and decoy. */
  ratio: number;
  /** The standard error of its amplitude there, in meters. */
  se: number;
  /** Whether it is still fitted once failing lines are dropped weakest first, at ratios of 2 and of 7.7. */
  survives: [boolean, boolean];
}

export interface CutResult {
  cut: string;
  base: Base;
  kept: number;
  /** Candidates the window doesn't separate, and those the cut dropped. */
  unseparated: number;
  dropped: number;
  condition: number;
  scores: (YearScore | null)[];
}

export interface CutWindow extends Window {
  hours: number;
  cuts: CutResult[];
  decoys: Record<Base, DecoyResult[]>;
}

export interface GaugeCuts {
  id: string;
  windows: CutWindow[];
}

export function cutsOf(lab: Lab, id: string, first: number, final: number): GaugeCuts {
  const series = lab.series(id);
  const years = scorer(series);
  const always = new Set([lab.line("Sa"), lab.line("Ssa")]);
  const comparison = comparisons(lab);
  const decoyLines = lab.basis.lines.flatMap((l, i) => (l.kind === "decoy" ? [i] : []));
  const speed = (l: number) => lab.basis.lines[l]!.speed;
  const windows: CutWindow[] = [];
  for (const window of windowsOf(first, final)) {
    const [from, to] = [yearHour(window.end - window.years), yearHour(window.end)];
    const { hours, count } = spanOf(series, from, to);
    if (count < WINDOW_SHARE * (to - from)) continue;
    const normal = lab.window(id, halfOf(window.end - window.years), halfOf(window.end));
    const residualOf = (model: Parameters<typeof lab.residual>[1]) =>
      lab.residual(id, model, from, to);
    const cuts: CutResult[] = [];
    const decoys = { "79": [], "138": [] } as Record<Base, DecoyResult[]>;
    for (const base of ["79", "138"] as const) {
      const candidates = baseLines(lab, base);
      for (const cut of CUTS) {
        const fit = fitList(lab.basis, normal, hours, candidates, residualOf, {
          always,
          comparison,
          ...cut.options,
        });
        cuts.push({
          cut: cut.name,
          base,
          kept: fit.lines.length,
          unseparated: fit.listed.filter((l) => l.reason === "rayleigh").length,
          dropped: fit.listed.filter((l) => l.reason === "ratio").length,
          condition: fit.condition,
          scores: scoreYears(lab, id, years, fit.model, window.end),
        });
      }
      // The decoys this window resolves from every candidate and from each other.
      const clear = (a: number, b: number) => (Math.abs(speed(a) - speed(b)) * hours) / 360;
      const valid: number[] = [];
      for (const d of decoyLines)
        if (
          candidates.every((c) => clear(d, c) >= DECOY_CLEAR) &&
          valid.every((v) => clear(d, v) >= DECOY_CLEAR)
        )
          valid.push(d);
      if (!valid.length) continue;
      const list = [...candidates, ...valid];
      const all = fitList(lab.basis, normal, hours, list, residualOf, {
        always,
        comparison,
        minRatio: 0,
      });
      const stepped = [2, T_TIDE].map(
        (minRatio) =>
          new Set(
            fitList(lab.basis, normal, hours, list, residualOf, {
              always,
              comparison,
              minRatio,
              stepwise: true,
            }).lines,
          ),
      );
      for (const d of valid) {
        const ratio = all.ratios.get(d);
        if (ratio === undefined) continue;
        const { amplitude } = constantIn(all.model, d);
        decoys[base].push({
          name: lab.basis.lines[d]!.name,
          kind: /N$/.test(lab.basis.lines[d]!.name) ? "beside" : "between",
          ratio,
          se: amplitude / Math.sqrt(ratio),
          survives: [stepped[0]!.has(d), stepped[1]!.has(d)],
        });
      }
    }
    windows.push({ ...window, hours: count, cuts, decoys });
  }
  return { id, windows };
}
