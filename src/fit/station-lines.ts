/**
 * Finding the constituents one station is missing, as Zetler and Cummings
 * (1967, J. Mar. Res. 25, 103-114) did for Anchorage: fit the standard list,
 * take the spectrum of the residual over the fitted years, name each line
 * that stands above the continuum from the catalog, fit again with those
 * lines, and repeat until none stands. The residual of the fitted years finds
 * the lines; years the fit didn't read say whether adding them helps.
 */
import { CANDIDATES } from "./candidates.ts";
import { catalogList, named, type Span } from "./comparison.ts";
import {
  constantIn,
  fitList,
  godin,
  halfHour,
  noiseLevels,
  scoreOn,
  yearHour,
  FIRST_YEAR,
  spanOf,
  type Lab,
  type ListFit,
  type Model,
} from "./lab.ts";
import {
  accumulate,
  coefficientsOf,
  columnsOf,
  emptyNormal,
  nearestBand,
  ratioOf,
  solve,
  type Normal,
  type Solution,
} from "./normal.ts";
import { barFor, continuum, halfWidth, peaksOf, spectrum, type Peak } from "./residual-spectrum.ts";
import { baseLines, comparisons, GAPS, scorer, type YearScore } from "./rules.ts";

/** Speeds this close are one frequency, degrees per hour. */
const SAME_SPEED = 1e-5;
/** The speed of the lunar node, degrees per hour: the spacing of a constituent's nodal sidelines. */
const NODE_SPEED = 0.0022064;
/** The condition number over which two names of one frequency aren't fitted together. */
const TOGETHER = 1000;
/** The most passes the procedure makes. */
const PASSES = 12;

/** A line of the residual's spectrum and what the catalog makes of it. */
export interface Found {
  /** Degrees per hour. */
  speed: number;
  species: number;
  /** Millimeters. */
  amplitude: number;
  /** Power over the continuum at its bin; a line stands at `bar` or more. */
  ratio: number;
  /**
   * `added`: a catalog line at the frequency that the record separates from
   * every fitted line. `fitted`: the nearest catalog line is already in the
   * fit, so the peak is that constituent changing over the years. `tried`: a
   * catalog line is there and an earlier pass's fit dropped it. `free`: the
   * catalog has no line there, and one is fitted with no nodal correction at
   * the frequency the astronomical arguments give. `none`: no line the record
   * separates from the fit's is left to add.
   */
  match: "added" | "free" | "fitted" | "tried" | "none";
  /** The line added, the fitted or tried line the peak lies on, or the astronomical arguments of a line fitted free. */
  name: string | null;
  /** Other catalog names within a bin of the peak. */
  others: string[];
  /** The nearest fitted line, the peak's speed less its own in degrees per hour, and that in cycles of the lunar node. */
  beside: { name: string; offset: number; nodes: number } | null;
  /** For a peak the catalog doesn't name: a sum of main constituents at the frequency, where one is. */
  built: string | null;
}

/** A fit's residual over the fitted years and its error on the years after. */
export interface Scored {
  /** Lines fitted, Sa and Ssa among them. */
  lines: number;
  /** RMS of the tidal-band residual over the fitted years, mm. */
  inside: number;
  /** The same on the years after, their mean, and each year's. */
  outside: number;
  years: (YearScore | null)[];
  /** RMS of the high and low waters' heights, mm, and times, minutes, on the years after. */
  height: number;
  time: number;
}

/** A line the catalog doesn't name, fitted at constant amplitude. */
export interface FreeLine {
  /** Degrees per hour. */
  speed: number;
  /** Multiples of τ, s, h, p and N′. */
  doodson: number[];
  /** A sum of main constituents at the frequency, where one is. */
  built: string | null;
  pass: number;
  /** Millimeters, in the final fit. */
  amplitude: number;
  ratio: number;
  /** The nearest catalog line in the fit and the line's speed less its own, in cycles of the lunar node. */
  beside: { name: string; nodes: number } | null;
}

export interface Pass {
  /** Whether the pass names lines from the catalog or fits those it doesn't name. */
  stage: "catalog" | "free";
  /** The fit the pass's residual is of. */
  fit: Scored;
  /** Lines of that residual over the bar, strongest first. */
  peaks: Found[];
  /** The names fitted next, and those of them the fit's ratio cut dropped. */
  added: string[];
  dropped: string[];
  /** Lines fitted free next, and how many of them the ratio dropped. */
  free: number;
  free_dropped: number;
  seconds: number;
}

/** Two names of one frequency, and the residual each leaves over the fitted years. */
export interface NameTrial {
  speed: number;
  /** The names tried, the first being the one the fit had. */
  names: string[];
  /** Each name alone: the fitted years' residual sum of squares less the first name's, as a share of it, and the amplitude, mm. */
  alone: { name: string; rss: number; amplitude: number; outside: number }[];
  /** All of them together, where the fit can tell them apart. */
  together: { rss: number; condition: number; outside: number } | null;
  /** The name with the least residual over the fitted years. */
  chosen: string;
}

export interface AddedLine {
  name: string;
  speed: number;
  pass: number;
  /** Millimeters and degrees in the final fit. */
  amplitude: number;
  phase: number;
  ratio: number;
  /** What leaving it out of the final fit does to the RMS on the years after, mm: positive where the line helps. */
  alone: number;
}

export interface Published {
  name: string;
  speed: number;
  amplitude: number;
  phase: number;
}

export interface StationLines {
  id: string;
  /** The fitted years, first and last, and the years after. */
  fitted: [number, number];
  scored: number[];
  hours: number;
  share: number;
  /** Degrees per hour of one bin of the residual's spectrum. */
  bin: number;
  /** Cycles over the record a free line must be from every catalog line in the fit. */
  free_clear: number;
  /** Power over the continuum a line must reach, and how it is set. */
  bar: number;
  standard: { kept: string[]; left: { name: string; reason: string }[] };
  passes: Pass[];
  /** The fit of catalog lines alone, when no more of them could be named. */
  catalog_fit: Scored;
  /** The fit no line stands above, or the last pass's. */
  final: Scored;
  free: FreeLine[];
  /** What the free lines do together and by size: the final fit without those under each amplitude, mm, on the years after, less the final fit. */
  free_effect: { under: number; lines: number; outside: number }[];
  /** The lab's decoys, frequencies with no tide expected, and how many a free line was fitted on. */
  decoys: { lines: number; fitted: number };
  /** Lines over the bar in the final fit's residual. */
  remaining: Found[];
  names: NameTrial[];
  added: AddedLine[];
  /** The final fit's lines, by name. */
  set: string[];
  agency: {
    constants: number;
    /** The agency's constants scored on the years after, where every name is in the catalog. */
    scored: Scored | null;
    unknown: string[];
    /** Names in both; the agency's that the final fit lacks, with the agency's amplitude in mm; the final fit's that the agency lacks, with the fit's. */
    both: string[];
    missed: { name: string; amplitude: number; why: string }[];
    extra: { name: string; amplitude: number }[];
  } | null;
  /** Every catalog line the record separates, fitted in one pass at two ratio cuts. */
  catalog: { cut: number; fit: Scored; only: string[]; lacks: string[] }[];
  seconds: {
    bar: number;
    catalog_passes: number;
    free_passes: number;
    names: number;
    alone: number;
    catalog: number;
  };
}

/** What draws a figure of one residual's spectrum. */
export interface Drawing {
  n: number;
  amplitude: Float64Array;
  floor: Float64Array;
  scale: number;
  bar: number;
  peaks: { cpd: number; amplitude: number; label: string }[];
}

const mm = (meters: number) => 1000 * meters;
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function rmsOf(xs: Float32Array): number {
  let squares = 0;
  let count = 0;
  for (const x of xs)
    if (Number.isFinite(x)) {
      squares += x * x;
      count++;
    }
  return Math.sqrt(squares / count);
}

/** A free line while the procedure runs. */
interface Free {
  speed: number;
  doodson: number[];
  built: string | null;
  pass: number;
}

/** A fit of catalog lines and free lines. */
interface Whole {
  lines: number[];
  model: Model;
  free: Free[];
  /** A cosine and a sine coefficient for each free line, on hours from the grid's start. */
  freeBeta: Float64Array;
  ratios: Map<number, number>;
  freeRatios: number[];
}

/**
 * Run the procedure for one gauge over `span`, a 19-year window and the years
 * after it. `bar` is the power over the continuum a line must reach, `rates`
 * the degrees per hour of τ, s, h, p and N′, and `agency` a published set of
 * constants for the gauge, in meters and degrees of Greenwich phase lag. A
 * free line must be `freeClear` cycles over the record from every catalog
 * line in the fit: one separates it, and three leaves a constituent's nodal
 * sidelines, which 19 years separate by 1.02 cycles each, to its correction.
 */
export function findLines(
  lab: Lab,
  id: string,
  span: Span,
  agency: readonly Published[] | null,
  bar: number,
  rates: readonly number[],
  freeClear = 1,
  /** Years after the window that are scored, and whether to leave out the name trials and each line's own effect. */
  { horizon = GAPS, lite = false }: { horizon?: number; lite?: boolean } = {},
): { result: StationLines; drawings: { standard: Drawing; catalog: Drawing; final: Drawing } } {
  const { lines } = lab.basis;
  const series = lab.series(id);
  const [start, end] = [halfHour(span.from), halfHour(span.to)];
  const { hours, count } = spanOf(series, start, end);
  const normal = lab.window(id, span.from, span.to);
  const years = scorer(series);
  const always = new Set([lab.line("Sa"), lab.line("Ssa")]);
  const comparison = comparisons(lab);
  const name = (l: number) => lines[l]!.name;
  const speed = (l: number) => lines[l]!.speed;
  const cycles = (a: number, b: number) => (Math.abs(a - b) * hours) / 360;
  const separated = (a: number, b: number) => cycles(speed(a), speed(b)) >= 1;
  const n = end - start;
  const bin = 360 / n;

  /** The levels a fit gives for grid hours. */
  const predict = (fit: Pick<Whole, "model" | "free" | "freeBeta">, from: number, to: number) => {
    const out = lab.predict(fit.model, from, to);
    fit.free.forEach((line, j) => {
      const omega = (line.speed * Math.PI) / 180;
      const [c, s] = [fit.freeBeta[2 * j]!, fit.freeBeta[2 * j + 1]!];
      for (let h = from; h < to; h++)
        out[h - from]! += c * Math.cos(omega * h) + s * Math.sin(omega * h);
    });
    return out;
  };
  const residualOf = (fit: Pick<Whole, "model" | "free" | "freeBeta">) => {
    const out = predict(fit, start, end);
    for (let h = start; h < end; h++) out[h - start] = (series[h] ?? NaN) - out[h - start]!;
    return out;
  };
  const noFree = (model: Model) => ({ model, free: [], freeBeta: new Float64Array(0) });
  const scoresOf = (fit: Pick<Whole, "model" | "free" | "freeBeta">): (YearScore | null)[] =>
    Array.from({ length: horizon }, (_, gap) => {
      const observed = years.of(span.scored + gap);
      if (!observed) return null;
      const score = scoreOn(observed, series, predict(fit, observed.from, observed.to));
      if (!(score.hours > 0) || !Number.isFinite(score.rms)) return null;
      return {
        year: span.scored + gap,
        hours: score.hours,
        rms: score.rms,
        species: score.species,
        time_rms_min: score.turns.timeRms,
        height_rms_m: score.turns.heightRms,
        turns: score.turns.matched,
      };
    });
  const scoreOf = (fit: Pick<Whole, "model" | "free" | "freeBeta">, fitted: number): Scored => {
    const scores = scoresOf(fit);
    const held = scores.filter((s): s is YearScore => s !== null);
    return {
      lines: fitted,
      inside: mm(rmsOf(godin(residualOf(fit)))),
      outside: mm(mean(held.map((s) => s.rms))),
      years: scores,
      height: mm(mean(held.map((s) => s.height_rms_m))),
      time: mean(held.map((s) => s.time_rms_min)),
    };
  };
  const outsideOf = (fit: Pick<Whole, "model" | "free" | "freeBeta">) =>
    mm(
      mean(
        scoresOf(fit)
          .filter((s): s is YearScore => s !== null)
          .map((s) => s.rms),
      ),
    );
  /** A plain solve of some catalog lines, with no test and no cut. */
  const plain = (ls: readonly number[]) => {
    const solution = solve(normal, [0, ...ls.flatMap((l) => columnsOf(l))]);
    return { solution, model: { columns: solution.columns, beta: solution.beta } as Model };
  };

  // The catalog's lines in the order a tie between names is settled: candidates, the 59
  // compounds, other lines that aren't compounds, then compounds of the fewest waves.
  const order = new Map<number, number>();
  for (const l of [...baseLines(lab, "138"), ...catalogList(lab)])
    if (!order.has(l)) order.set(l, order.size);
  const catalog = lines.flatMap((line, l) => (line.kind === "catalog" ? [l] : []));
  const decoys = lines.flatMap((line, l) => (line.kind === "decoy" ? [l] : []));
  const rank = (l: number) => order.get(l) ?? Infinity;

  const spectrumOf = (fit: Pick<Whole, "model" | "free" | "freeBeta" | "lines">) => {
    const spec = spectrum(godin(residualOf(fit)));
    const floor = continuum(spec.power, halfWidth(spec.n));
    const peaks = peaksOf(spec, floor, bar, new Set(fit.lines.map(name)));
    return { spec, floor, peaks };
  };

  /** Name a peak from the catalog. `tried` holds lines an earlier fit dropped. */
  const match = (peak: Peak, fit: Pick<Whole, "lines" | "free">, tried: ReadonlySet<number>) => {
    const fitted = fit.lines;
    const near = catalog
      .filter((l) => Math.abs(speed(l) - peak.speed) <= bin)
      .sort(
        (a, b) =>
          Math.abs(speed(a) - peak.speed) - Math.abs(speed(b) - peak.speed) || rank(a) - rank(b),
      );
    const nearest = fitted.reduce<number | null>(
      (best, l) =>
        best === null || Math.abs(speed(l) - peak.speed) < Math.abs(speed(best) - peak.speed)
          ? l
          : best,
      null,
    );
    const beside =
      nearest === null
        ? null
        : {
            name: name(nearest),
            offset: peak.speed - speed(nearest),
            nodes: (peak.speed - speed(nearest)) / NODE_SPEED,
          };
    const base = {
      speed: peak.speed,
      species: peak.species,
      amplitude: mm(peak.amplitude),
      ratio: peak.ratio,
      beside,
      built: peak.kind === "built" ? peak.name : null,
    };
    const clear = (s: number) =>
      fitted.every((f) => cycles(s, speed(f)) >= 1) &&
      fit.free.every((f) => cycles(s, f.speed) >= 1);
    const fresh = near.filter((l) => !fitted.includes(l) && !tried.has(l) && clear(speed(l)));
    if (fresh.length) {
      // Of names at one frequency, the first in the catalog's order; the name trials test the others.
      const best = fresh
        .filter((l) => Math.abs(speed(l) - speed(fresh[0]!)) < SAME_SPEED)
        .sort((a, b) => rank(a) - rank(b))[0]!;
      const found: Found = {
        ...base,
        match: "added",
        name: name(best),
        others: near.filter((l) => l !== best).map(name),
      };
      return { line: best, clear, found };
    }
    const held = near.find((l) => fitted.includes(l));
    const dropped = near.find((l) => tried.has(l));
    const found: Found = {
      ...base,
      match: held !== undefined ? "fitted" : dropped !== undefined ? "tried" : "none",
      name: held !== undefined ? name(held) : dropped !== undefined ? name(dropped) : null,
      others: near.filter((l) => l !== (held ?? dropped)).map(name),
    };
    return { line: null, clear, found };
  };

  /**
   * The frequency the astronomical arguments give nearest a peak: of the sums
   * of τ, s, h, p and N′ within 0.15 of a bin, the one of the smallest
   * multiples, and otherwise the nearest.
   */
  const snap = (f: number, species: number) => {
    let best: { speed: number; doodson: number[]; order: number; off: number } | null = null;
    let nearest: { speed: number; doodson: number[]; off: number } | null = null;
    const [tau, s, h, p, node] = rates as [number, number, number, number, number];
    for (let b = -12; b <= 12; b++)
      for (let c = -12; c <= 12; c++) {
        const partial = species * tau + b * s + c * h;
        if (Math.abs(partial - f) > 0.05) continue;
        for (let d = -4; d <= 4; d++)
          for (let e = -3; e <= 3; e++) {
            const v = partial + d * p + e * node;
            const off = Math.abs(v - f);
            const doodson = [species, b, c, d, e];
            if (!nearest || off < nearest.off) nearest = { speed: v, doodson, off };
            if (off > 0.15 * bin) continue;
            const order = Math.abs(b) + Math.abs(c) + Math.abs(d) + Math.abs(e);
            if (!best || order < best.order || (order === best.order && off < best.off))
              best = { speed: v, doodson, order, off };
          }
      }
    return best ?? (nearest && nearest.off <= bin / 2 ? nearest : null);
  };

  /** The normal equations of some catalog lines and free lines over the fitted years. */
  const normalOf = (ls: readonly number[], free: readonly Free[]): Normal => {
    const per = 2 * (ls.length + free.length);
    const labPer = 2 * lines.length;
    const out = emptyNormal(1 + per);
    const columns = ls.map((l) => columnsOf(l));
    const omegas = free.map((f) => (f.speed * Math.PI) / 180);
    for (let year = FIRST_YEAR + Math.floor(span.from / 2); yearHour(year) < end; year++) {
      const [from, to] = [Math.max(start, yearHour(year)), Math.min(end, yearHour(year + 1))];
      if (from >= to) continue;
      const x = lab.columns(year);
      const packed = new Float64Array((to - from) * per);
      for (let hour = from; hour < to; hour++) {
        const row = (hour - yearHour(year)) * labPer - 1;
        const o = (hour - from) * per;
        columns.forEach(([c, s], i) => {
          packed[o + 2 * i] = x[row + c]!;
          packed[o + 2 * i + 1] = x[row + s]!;
        });
        omegas.forEach((omega, j) => {
          packed[o + 2 * (ls.length + j)] = Math.cos(omega * hour);
          packed[o + 2 * (ls.length + j) + 1] = Math.sin(omega * hour);
        });
      }
      accumulate(out, packed, series.subarray(from, to));
    }
    return out;
  };

  /** Fit catalog lines and free lines together, and drop those whose ratio is under 2, as the store's fit does. */
  const fitWhole = (ls: readonly number[], free: readonly Free[]) => {
    const system = normalOf(ls, free);
    const total = ls.length + free.length;
    const whole = (solution: Solution): Whole => {
      const at = new Map(solution.columns.map((c, i) => [c, i]));
      const has = (i: number) => at.has(1 + 2 * i) && at.has(2 + 2 * i);
      const keptLines = ls.filter((_, i) => has(i));
      const keptFree = free.filter((_, j) => has(ls.length + j));
      const coefficient = (i: number, k: number) => solution.beta[at.get(1 + 2 * i + k)!]!;
      return {
        lines: keptLines,
        model: {
          columns: [0, ...keptLines.flatMap((l) => columnsOf(l))],
          beta: Float64Array.from([
            solution.beta[at.get(0)!]!,
            ...ls.flatMap((_, i) => (has(i) ? [coefficient(i, 0), coefficient(i, 1)] : [])),
          ]),
        },
        free: keptFree,
        freeBeta: Float64Array.from(
          free.flatMap((_, j) =>
            has(ls.length + j)
              ? [coefficient(ls.length + j, 0), coefficient(ls.length + j, 1)]
              : [],
          ),
        ),
        ratios: new Map(),
        freeRatios: [],
      };
    };
    const solveOf = (keep: readonly number[]) => {
      for (let kept = [...keep]; ;) {
        const solution = solve(system, [0, ...kept.flatMap((i) => [1 + 2 * i, 2 + 2 * i])]);
        if (!solution.dependent.length) return { solution, kept };
        const out = new Set(solution.dependent.map((c) => (c - 1) >> 1));
        kept = kept.filter((i) => !out.has(i));
      }
    };
    const speedOf = (i: number) => (i < ls.length ? speed(ls[i]!) : free[i - ls.length]!.speed);
    let solved = solveOf(Array.from({ length: total }, (_, i) => i));
    const levels = noiseLevels(residualOf(whole(solved.solution)), solved.kept.map(speedOf));
    const ratiosOf = ({ solution, kept }: typeof solved) =>
      new Map(
        kept.map((i) => [
          i,
          ratioOf(
            solution,
            solution.columns.indexOf(1 + 2 * i),
            levels[nearestBand(speedOf(i) / 360)]!,
          ),
        ]),
      );
    let ratios = ratiosOf(solved);
    const failing = solved.kept.filter(
      (i) => !(i < ls.length && always.has(ls[i]!)) && !(ratios.get(i)! >= 2),
    );
    if (failing.length) {
      const out = new Set(failing);
      solved = solveOf(solved.kept.filter((i) => !out.has(i)));
      ratios = ratiosOf(solved);
    }
    const fit = whole(solved.solution);
    fit.ratios = new Map(fit.lines.map((l) => [l, ratios.get(ls.indexOf(l))!]));
    fit.freeRatios = fit.free.map((f) => ratios.get(ls.length + free.indexOf(f))!);
    /** The fit without some of its free lines, solved on the same equations. */
    const without = (drop: (f: Free, j: number) => boolean) =>
      whole(
        solveOf(
          solved.kept.filter(
            (i) =>
              i < ls.length || !drop(free[i - ls.length]!, fit.free.indexOf(free[i - ls.length]!)),
          ),
        ).solution,
      );
    return { fit, without };
  };

  // The catalog's passes, on the equations the lab holds.
  const startedCatalogPasses = performance.now();
  const fitOf = (list: readonly number[]): Whole => {
    const fit = fitList(lab.basis, normal, hours, list, (model) => residualOf(noFree(model)), {
      always,
      comparison,
    });
    return { ...noFree(fit.model), lines: fit.lines, ratios: fit.ratios, freeRatios: [] };
  };
  const standardFit: ListFit = fitList(
    lab.basis,
    normal,
    hours,
    baseLines(lab, "79"),
    (model) => residualOf(noFree(model)),
    { always, comparison },
  );
  let fit: Whole = {
    ...noFree(standardFit.model),
    lines: standardFit.lines,
    ratios: standardFit.ratios,
    freeRatios: [],
  };
  const tried = new Set<number>();
  const passOf = new Map<number, number>();
  const passes: Pass[] = [];
  let standardShown: ReturnType<typeof spectrumOf> | undefined;
  let shown = spectrumOf(fit);
  let scored = scoreOf(fit, fit.lines.length);
  let found: Found[] = [];
  const sorted = (peaks: readonly Peak[]) => [...peaks].sort((a, b) => b.amplitude - a.amplitude);
  for (let pass = 1; pass <= PASSES; pass++) {
    const started = performance.now();
    standardShown ??= shown;
    const matched = sorted(shown.peaks).map((p) => match(p, fit, tried));
    found = matched.map((m) => m.found);
    const add = [...new Set(matched.flatMap((m) => (m.line === null ? [] : [m.line])))];
    const row = { stage: "catalog" as const, fit: scored, peaks: found, free: 0, free_dropped: 0 };
    if (!add.length) {
      passes.push({
        ...row,
        added: [],
        dropped: [],
        seconds: (performance.now() - started) / 1000,
      });
      break;
    }
    const next = fitOf([...fit.lines, ...add]);
    const out = add.filter((l) => !next.lines.includes(l));
    for (const l of out) tried.add(l);
    for (const l of add) if (!passOf.has(l)) passOf.set(l, pass);
    fit = next;
    shown = spectrumOf(fit);
    scored = scoreOf(fit, fit.lines.length);
    passes.push({
      ...row,
      added: add.map(name),
      dropped: out.map(name),
      seconds: (performance.now() - started) / 1000,
    });
  }
  const catalogPassSeconds = (performance.now() - startedCatalogPasses) / 1000;
  const catalogFit = fit;
  const catalogScored = scored;
  const catalogShown = shown;
  const catalogFound = sorted(shown.peaks).map((p) => match(p, fit, tried).found);

  // Names of one frequency: each of the catalog fit's lines that shares its speed with another
  // catalog line of another correction is fitted under each name, and under all of them.
  const startedNames = performance.now();
  const names: NameTrial[] = [];
  const outside = catalogScored.outside;
  const base = plain(fit.lines);
  for (const l of lite ? [] : fit.lines) {
    const twins = catalog.filter(
      (t) => t !== l && Math.abs(speed(t) - speed(l)) < SAME_SPEED && !fit.lines.includes(t),
    );
    if (!twins.length) continue;
    const alone = [l, ...twins].map((t) => {
      const solved = plain(fit.lines.map((x) => (x === l ? t : x)));
      return {
        name: name(t),
        rss: solved.solution.rss / base.solution.rss - 1,
        amplitude: mm(constantIn(solved.model, t).amplitude),
        outside: outsideOf(noFree(solved.model)) - outside,
      };
    });
    const both = plain([...fit.lines, ...twins]);
    const together =
      both.solution.dependent.length || both.solution.condition > TOGETHER
        ? null
        : {
            rss: both.solution.rss / base.solution.rss - 1,
            condition: both.solution.condition,
            outside: outsideOf(noFree(both.model)) - outside,
          };
    names.push({
      speed: speed(l),
      names: [name(l), ...twins.map(name)],
      alone,
      together,
      chosen: alone.reduce((a, b) => (b.rss < a.rss ? b : a)).name,
    });
  }
  const namesSeconds = (performance.now() - startedNames) / 1000;

  // Each added catalog line's own effect: the catalog fit without it, on the years after.
  const startedAlone = performance.now();
  const kept = new Set(standardFit.lines);
  const added: AddedLine[] = fit.lines
    .filter((l) => !kept.has(l))
    .map((l) => {
      const { amplitude, phase } = constantIn(catalogFit.model, l);
      const without = lite ? null : plain(catalogFit.lines.filter((x) => x !== l));
      return {
        name: name(l),
        speed: speed(l),
        pass: passOf.get(l) ?? 0,
        amplitude: mm(amplitude),
        phase,
        ratio: catalogFit.ratios.get(l) ?? NaN,
        alone: without ? outsideOf(noFree(without.model)) - outside : NaN,
      };
    })
    .sort((a, b) => b.amplitude - a.amplitude);
  const aloneSeconds = (performance.now() - startedAlone) / 1000;

  // Lines the catalog doesn't name, fitted free, until none stands or none can be added.
  const startedFree = performance.now();
  const triedFree: number[] = [];
  let last: ReturnType<typeof fitWhole> | undefined;
  for (let pass = passes.length + 1; pass <= PASSES; pass++) {
    const started = performance.now();
    const matched = sorted(shown.peaks).map((p) => ({ p, ...match(p, fit, tried) }));
    const addLines: number[] = [];
    const addFree: Free[] = [];
    for (const m of matched) {
      if (m.line !== null) {
        if (!addLines.includes(m.line)) addLines.push(m.line);
        continue;
      }
      const at = snap(m.p.speed, m.p.species);
      if (
        !at ||
        !m.clear(at.speed) ||
        fit.lines.some((l) => cycles(speed(l), at.speed) < freeClear) ||
        triedFree.some((s) => cycles(s, at.speed) < 1) ||
        addFree.some((f) => cycles(f.speed, at.speed) < 1) ||
        addLines.some((l) => cycles(speed(l), at.speed) < 1)
      )
        continue;
      addFree.push({ speed: at.speed, doodson: at.doodson, built: m.found.built, pass });
      m.found.match = "free";
      m.found.name = at.doodson.join(" ");
    }
    found = matched.map((m) => m.found);
    const row = { stage: "free" as const, fit: scored, peaks: found };
    if (!addLines.length && !addFree.length) {
      passes.push({
        ...row,
        added: [],
        dropped: [],
        free: 0,
        free_dropped: 0,
        seconds: (performance.now() - started) / 1000,
      });
      break;
    }
    last = fitWhole([...fit.lines, ...addLines], [...fit.free, ...addFree]);
    const next = last.fit;
    const out = addLines.filter((l) => !next.lines.includes(l));
    for (const l of out) tried.add(l);
    for (const l of addLines) if (!passOf.has(l)) passOf.set(l, pass);
    const outFree = [...fit.free, ...addFree].filter((f) => !next.free.includes(f));
    for (const f of outFree) triedFree.push(f.speed);
    fit = next;
    shown = spectrumOf(fit);
    scored = scoreOf(fit, fit.lines.length + fit.free.length);
    passes.push({
      ...row,
      added: addLines.map(name),
      dropped: out.map(name),
      free: addFree.length,
      free_dropped: outFree.length,
      seconds: (performance.now() - started) / 1000,
    });
    found = sorted(shown.peaks).map((p) => match(p, fit, tried).found);
  }
  const free_effect =
    last && !lite
      ? [1, 2, 5, Infinity].map((under) => {
          const amplitude = (j: number) =>
            mm(Math.hypot(fit.freeBeta[2 * j]!, fit.freeBeta[2 * j + 1]!));
          const small = fit.free.filter((_, j) => amplitude(j) < under);
          return {
            under,
            lines: small.length,
            outside: outsideOf(last!.without((f) => small.includes(f))) - scored.outside,
          };
        })
      : [];
  const freeSeconds = (performance.now() - startedFree) / 1000;

  // Every catalog line the record separates, in one pass, under the naming rules.
  const startedCatalog = performance.now();
  const m2 = constantIn(standardFit.model, lab.line("M2"));
  const n2 = constantIn(standardFit.model, lab.line("N2"));
  const built = named({ lab, id, span, m2, n2 }, catalogList(lab));
  const set = new Set(catalogFit.lines);
  const catalogArms = [2, 7.683].map((cut) => {
    const whole = fitList(
      lab.basis,
      normal,
      hours,
      built.candidates,
      (model) => residualOf(noFree(model)),
      {
        always,
        comparison,
        ...built.options,
        minRatio: cut,
      },
    );
    return {
      cut,
      fit: scoreOf(noFree(whole.model), whole.lines.length),
      only: whole.lines.filter((l) => !set.has(l)).map(name),
      lacks: catalogFit.lines.filter((l) => !whole.lines.includes(l)).map(name),
    };
  });
  const catalogSeconds = (performance.now() - startedCatalog) / 1000;

  // The agency's constants, by the catalog's names.
  let agencyOut: StationLines["agency"] = null;
  if (agency) {
    const spellings = new Map(
      CANDIDATES.flatMap((c) => (c.spellings ?? []).map((s) => [s, c.name] as const)),
    );
    const resolve = (p: Published): number | null => {
      for (const candidate of [p.name, spellings.get(p.name), spellings.get(p.name.toUpperCase())])
        if (candidate && lab.has(candidate)) return lab.line(candidate);
      const upper = catalog.find((l) => name(l).toUpperCase() === p.name.toUpperCase());
      if (upper !== undefined) return upper;
      // A name the catalog spells another way: the line of the same speed, a candidate or one of the 59 first.
      const same = catalog
        .filter((l) => Math.abs(speed(l) - p.speed) < 2e-5)
        .sort((a, b) => rank(a) - rank(b));
      return same[0] ?? null;
    };
    const resolved = agency.map((p) => ({ p, line: resolve(p) }));
    const unknown = resolved.filter((r) => r.line === null).map((r) => r.p.name);
    const theirs = new Map(
      resolved.flatMap((r) => (r.line === null ? [] : [[r.line, r.p] as const])),
    );
    const model: Model = {
      columns: [...theirs.keys()].flatMap((l) => columnsOf(l)),
      beta: Float64Array.from(
        [...theirs.values()].flatMap((p) => coefficientsOf(p.amplitude, p.phase)),
      ),
    };
    // A line of the agency's and one of the fit's are one where they share a frequency.
    const sameAs = (l: number, pool: Iterable<number>) =>
      [...pool].find((x) => x === l || Math.abs(speed(x) - speed(l)) < SAME_SPEED);
    const standardOut = new Map(
      standardFit.listed.flatMap((x) => (x.kept ? [] : [[x.line, x.reason ?? ""] as const])),
    );
    const ours = catalogFit.lines;
    agencyOut = {
      constants: agency.length,
      scored: unknown.length ? null : scoreOf(noFree(model), theirs.size),
      unknown,
      both: [...theirs.keys()].filter((l) => sameAs(l, ours) !== undefined).map(name),
      missed: [...theirs]
        .filter(([l]) => sameAs(l, ours) === undefined)
        .map(([l, p]) => ({
          name: name(l),
          amplitude: mm(p.amplitude),
          why: tried.has(l)
            ? "added from a peak and dropped by the ratio"
            : standardOut.has(l)
              ? `a candidate the standard fit left out (${standardOut.get(l)})`
              : ours.some((f) => !separated(l, f))
                ? `not separated from ${name(ours.find((f) => !separated(l, f))!)}`
                : "no peak over the bar",
        }))
        .sort((a, b) => b.amplitude - a.amplitude),
      extra: ours
        .filter((l) => sameAs(l, theirs.keys()) === undefined)
        .map((l) => ({ name: name(l), amplitude: mm(constantIn(catalogFit.model, l).amplitude) }))
        .sort((a, b) => b.amplitude - a.amplitude),
    };
  }

  const drawing = (s: ReturnType<typeof spectrumOf>, of: readonly Found[]): Drawing => ({
    n: s.spec.n,
    amplitude: s.spec.amplitude,
    floor: s.floor,
    scale: s.spec.scale,
    bar,
    peaks: s.peaks.map((p) => {
      const f = of.find((x) => Math.abs(x.speed - p.speed) < 1e-9);
      return {
        cpd: p.cpd,
        amplitude: p.amplitude,
        label:
          f?.match === "added" || f?.match === "fitted" || f?.match === "tried"
            ? f.name!
            : (f?.built ?? `${p.speed.toFixed(4)}°/h`),
      };
    }),
  });
  const nearestLine = (s: number) => {
    const l = fit.lines.reduce((a, b) => (Math.abs(speed(b) - s) < Math.abs(speed(a) - s) ? b : a));
    return { name: name(l), nodes: (s - speed(l)) / NODE_SPEED };
  };
  return {
    result: {
      id,
      fitted: [FIRST_YEAR + Math.floor(span.from / 2), FIRST_YEAR + Math.ceil(span.to / 2) - 1],
      scored: scored.years.flatMap((s) => (s ? [s.year] : [])),
      hours: count,
      share: count / (end - start),
      bin,
      free_clear: freeClear,
      bar,
      standard: {
        kept: standardFit.lines.map(name),
        left: standardFit.listed
          .filter((x) => !x.kept)
          .map((x) => ({
            name: name(x.line),
            reason:
              x.reason === "rayleigh" && x.conflict !== undefined
                ? `not separated from ${name(x.conflict)}`
                : (x.reason ?? ""),
          })),
      },
      passes,
      catalog_fit: catalogScored,
      final: scored,
      remaining: found,
      names,
      added,
      set: fit.lines.map(name),
      free: fit.free
        .map((f, j) => ({
          speed: f.speed,
          doodson: f.doodson,
          built: f.built,
          pass: f.pass,
          amplitude: mm(Math.hypot(fit.freeBeta[2 * j]!, fit.freeBeta[2 * j + 1]!)),
          ratio: fit.freeRatios[j]!,
          beside: nearestLine(f.speed),
        }))
        .sort((a, b) => b.amplitude - a.amplitude),
      free_effect,
      decoys: {
        lines: decoys.length,
        fitted: decoys.filter((d) => fit.free.some((f) => cycles(f.speed, speed(d)) < 1)).length,
      },
      agency: agencyOut,
      catalog: catalogArms,
      seconds: {
        bar: 0,
        catalog_passes: catalogPassSeconds,
        free_passes: freeSeconds,
        names: namesSeconds,
        alone: aloneSeconds,
        catalog: catalogSeconds,
      },
    },
    drawings: {
      standard: drawing(standardShown!, passes[0]!.peaks),
      catalog: drawing(catalogShown, catalogFound),
      final: drawing(shown, found),
    },
  };
}
