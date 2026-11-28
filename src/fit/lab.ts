/**
 * What the constituent-selection experiments share: a basis of lines on an
 * hourly grid, each gauge's levels on that grid and its normal equations by
 * half year (`normal.ts`), fits of any list over any window from those, and
 * the scores of a fit on years it didn't read.
 *
 * The fits here are ordinary least squares with the engine's own columns, so
 * a list fitted here is the engine's plain fit of it. The store's fits add
 * robust weights after choosing constituents; the experiments say where they
 * measured what that changes.
 */
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import type { Sample } from "../types.ts";
import {
  addNormals,
  columnsOf,
  NOISE_BANDS,
  nearestBand,
  ratioOf,
  solve,
  triangle,
  withFixed,
  type Normal,
  type Solution,
} from "./normal.ts";
import { dft } from "./residual-spectrum.ts";
import { compareTurns, pickTurns, type Turn, type TurnScores } from "./scores.ts";

export const HOUR_MS = 3_600_000;
/** The first year of the hourly grid. */
export const FIRST_YEAR = 1990;
const ORIGIN = Date.UTC(FIRST_YEAR, 0, 1) / HOUR_MS;
/** Hours from the grid's start to the start of a year. */
export const yearHour = (year: number) => Date.UTC(year, 0, 1) / HOUR_MS - ORIGIN;
/** Hours from the grid's start to the start of a half year, counted from the grid's first: even ones start in January, odd ones in July. */
export const halfHour = (index: number) =>
  Date.UTC(FIRST_YEAR + Math.floor(index / 2), index % 2 ? 6 : 0, 1) / HOUR_MS - ORIGIN;
/** The half year that starts a year. */
export const halfOf = (year: number) => 2 * (year - FIRST_YEAR);
/** The epoch hour (ms / 3600000) of a grid hour. */
export const epochHour = (hour: number) => hour + ORIGIN;

/** A line of the basis. */
export interface LabLine {
  name: string;
  /** Degrees per hour. */
  speed: number;
  /**
   * `catalog` for a line the engine names, `free` for a line with no nodal
   * correction, and `decoy` for one where no tide is expected, by which a
   * rule's false positives are counted.
   */
  kind: "catalog" | "free" | "decoy";
  /** Multiples of τ, s, h, p, N′ and p′, where the line has them. */
  doodson: number[] | null;
  /** Whether the engine builds the line's argument from its members: a shallow-water compound. */
  compound: boolean;
  /** Its members as the engine has them: the parents of a compound, or the lines whose nodal correction it takes. */
  members: [string, number][];
  /** Other catalog names of the same line with the same correction. */
  same: string[];
}

export interface Basis {
  digest: string;
  engine: string;
  node_corrections: string;
  first: number;
  last: number;
  lines: LabLine[];
}

/** A fitted model: coefficients on columns of the basis, the constant among them. */
export interface Model {
  columns: number[];
  beta: Float64Array;
}

/** The basis and the gauges' series and normal equations, read from a directory the lab script filled. */
export class Lab {
  readonly width: number;
  private readonly byName = new Map<string, number>();
  private readonly years = new Map<number, Float32Array>();
  private readonly gauges = new Map<string, { series: Float32Array; blocks?: Normal[] }>();
  readonly dir: string;
  readonly basis: Basis;

  constructor(dir: string) {
    this.dir = dir;
    this.basis = JSON.parse(readFileSync(`${dir}/basis.json`, "utf8")) as Basis;
    this.width = 1 + 2 * this.basis.lines.length;
    this.basis.lines.forEach((line, i) => {
      this.byName.set(line.name, i);
      for (const other of line.same) if (!this.byName.has(other)) this.byName.set(other, i);
    });
  }

  /** The index of a line by any of its names. */
  line(name: string): number {
    const index = this.byName.get(name);
    if (index === undefined) throw new Error(`the basis has no ${name}`);
    return index;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  static file(id: string): string {
    return id.replace("/", "-");
  }

  /** A gauge's hourly levels from the grid's start, NaN where it has none. */
  series(id: string): Float32Array {
    let gauge = this.gauges.get(id);
    if (!gauge) {
      const bytes = readFileSync(`${this.dir}/series/${Lab.file(id)}.f32`);
      gauge = {
        series: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4).slice(),
      };
      this.gauges.set(id, gauge);
    }
    return gauge.series;
  }

  /** A gauge's normal equations, one for each half year of the grid. */
  blocks(id: string): Normal[] {
    this.series(id);
    const gauge = this.gauges.get(id)!;
    if (!gauge.blocks) {
      const { width } = this;
      const size = 2 + width + triangle(width);
      const path = `${this.dir}/blocks-${this.basis.digest.slice(0, 12)}/${Lab.file(id)}.f64`;
      const count = 2 * (this.basis.last - this.basis.first + 1);
      const fd = openSync(path, "r");
      gauge.blocks = [];
      try {
        for (let i = 0; i < count; i++) {
          const data = new Float64Array(size);
          const bytes = Buffer.from(data.buffer);
          if (readSync(fd, bytes, 0, bytes.length, i * size * 8) !== bytes.length)
            throw new Error(`${path} is cut short`);
          gauge.blocks.push({
            width,
            n: data[0]!,
            yy: data[1]!,
            b: data.subarray(2, 2 + width),
            g: data.subarray(2 + width),
          });
        }
      } finally {
        closeSync(fd);
      }
    }
    return gauge.blocks;
  }

  /**
   * Forget a gauge's blocks, which are about 250 MB. The basis stays: every
   * gauge reads the same years, about 32 MB each as held here, 1.2 GB for 36.
   */
  release(id: string): void {
    this.gauges.delete(id);
  }

  /** The basis over one year: each hour's row without its constant. */
  columns(year: number): Float32Array {
    let held = this.years.get(year);
    if (!held) {
      const bytes = readFileSync(`${this.dir}/basis-${this.basis.digest.slice(0, 12)}/${year}.f64`);
      const hours = yearHour(year + 1) - yearHour(year);
      if (bytes.byteLength !== hours * (this.width - 1) * 8)
        throw new Error(
          `the basis file of ${year} isn't ${hours} hours of ${this.width - 1} columns`,
        );
      held = Float32Array.from(
        new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8),
      );
      this.years.set(year, held);
    }
    return held;
  }

  /** The normal equations of the half years `from` to before `to`. */
  window(id: string, from: number, to: number): Normal {
    return addNormals(this.blocks(id).slice(from, to), this.width);
  }

  /** The levels a model gives for the grid hours `from` to before `to`. */
  predict(model: Model, from: number, to: number): Float32Array {
    const out = new Float32Array(to - from);
    const per = this.width - 1;
    const first = FIRST_YEAR + Math.floor(from / 8760) - 1;
    for (let year = Math.max(first, this.basis.first); year <= this.basis.last; year++) {
      const start = yearHour(year);
      const end = yearHour(year + 1);
      if (end <= from) continue;
      if (start >= to) break;
      const x = this.columns(year);
      for (let h = Math.max(from, start); h < Math.min(to, end); h++) {
        const row = (h - start) * per - 1;
        let sum = 0;
        for (let i = 0; i < model.columns.length; i++) {
          const c = model.columns[i]!;
          sum += model.beta[i]! * (c === 0 ? 1 : x[row + c]!);
        }
        out[h - from] = sum;
      }
    }
    return out;
  }

  /** Observed minus the model's levels over grid hours, NaN where the gauge has no value. */
  residual(id: string, model: Model, from: number, to: number): Float32Array {
    const series = this.series(id);
    const out = this.predict(model, from, to);
    for (let h = from; h < to; h++) out[h - from] = (series[h] ?? NaN) - out[h - from]!;
    return out;
  }
}

/** What a gauge's equations were made from: its series and the years the basis covers. */
export const stampOf = (key: string, basis: Pick<Basis, "first" | "last">) =>
  `${key} ${basis.first} ${basis.last}`;

/** The stamp of a gauge's equations in a blocks directory; undefined where they have none. */
export function blockStamp(blocks: string, id: string): string | undefined {
  try {
    return readFileSync(`${blocks}/${Lab.file(id)}.f64.key`, "utf8");
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Fitting a list

/** One candidate of a fit. */
export interface Listed {
  line: number;
  kept: boolean;
  /** Why it wasn't kept. */
  reason?: "rayleigh" | "dependent" | "ratio";
  /** The line a `rayleigh` candidate couldn't be separated from. */
  conflict?: number;
  /** Its ratio in the last fit that held it. */
  ratio?: number;
}

export interface ListOptions {
  /** Cycles a pair must separate by over the window. */
  rayleigh?: number;
  /** The least ratio a line keeps; 0 keeps every line. */
  minRatio?: number;
  /** Drop the weakest failing line and solve again, until none fails, rather than every failing line at once. */
  stepwise?: boolean;
  /**
   * Lines fitted whatever their ratio and outside the Rayleigh test, as the
   * store's fit has Sa and Ssa. Over a window under two years they are fitted
   * and left out of the model.
   */
  always?: ReadonlySet<number>;
  /**
   * The line the Rayleigh criterion tests a candidate against, as the fit's
   * candidates carry Foreman's comparisons. A candidate without one is tested
   * against every candidate kept before it.
   */
  comparison?: (line: number) => number | undefined;
  /** Pairs fitted together though the window doesn't separate their speeds. */
  together?: (a: number, b: number) => boolean;
  /** Coefficients held on columns, taken out of the levels before the fit and part of the model after it. */
  fixed?: ReadonlyMap<number, number>;
}

export interface ListFit {
  listed: Listed[];
  /** The lines fitted, in candidate order. */
  lines: number[];
  solution: Solution;
  /** The fit with the fixed part: what predicts. */
  model: Model;
  /** Each fitted line's ratio. */
  ratios: Map<number, number>;
  /** The residual's level in each noise band, over white noise of its variance. */
  levels: number[];
  /** The condition number of the first solve, of every separable candidate. */
  condition: number;
  spanHours: number;
}

/** The span from a window's first value to its last, in hours, and how many it has. */
export function spanOf(series: Float32Array, from: number, to: number) {
  let first = -1;
  let last = -1;
  let count = 0;
  for (let h = from; h < to; h++)
    if (Number.isFinite(series[h]!)) {
      if (first < 0) first = h;
      last = h;
      count++;
    }
  return { hours: first < 0 ? 0 : last - first, count };
}

/** The span under which a line held as always is fitted and not predicted with: a year and a half. */
const SEASONAL_HOURS = 1.5 * 365.25 * 24;

/** How many frequencies of a band the engine reads its noise level from. */
const BAND_FREQUENCIES = 100;

/**
 * The level of an hourly residual in each noise band, as the engine takes it
 * for a fit's ratios: the mean Hann periodogram over up to a hundred evenly
 * spaced frequencies of the band, a whole number of cycles over the span from
 * the first value to the last, over white noise of the same variance.
 * Frequencies within one cycle over the span of a fitted line are left out,
 * where the fit has taken the residual away.
 */
export function noiseLevels(residual: Float32Array, speeds: readonly number[]): number[] {
  const hours: number[] = [];
  const values: number[] = [];
  for (let t = 0; t < residual.length; t++) {
    const r = residual[t]!;
    if (!Number.isFinite(r)) continue;
    hours.push(t);
    values.push(r);
  }
  const count = hours.length;
  if (count < 2) return NOISE_BANDS.map(() => 1);
  const origin = hours[0]!;
  const span = hours[count - 1]! - origin;
  const fitted = speeds.map((speed) => speed / 360);
  const tapered = new Float64Array(count);
  const offsets = new Float64Array(count);
  let squares = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const t = hours[i]! - origin;
    const h = Math.sin((Math.PI * t) / span) ** 2;
    tapered[i] = h * values[i]!;
    offsets[i] = t;
    squares += h * h;
    total += values[i]! * values[i]!;
  }
  if (!total) return NOISE_BANDS.map(() => 1);
  const white = (squares * total) / count;
  return NOISE_BANDS.map(([lo, hi]) => {
    const first = Math.ceil(lo * span);
    const last = Math.floor(hi * span);
    const stride = Math.max(1, Math.ceil((last - first + 1) / BAND_FREQUENCIES));
    const steps = last >= first ? Math.floor((last - first) / stride) + 1 : 0;
    const re = new Float64Array(steps);
    const im = new Float64Array(steps);
    // Each value turns through the band's frequencies by one rotation a step, as the engine's does.
    for (let i = 0; i < count; i++) {
      const v = tapered[i]!;
      const start = (-2 * Math.PI * first * offsets[i]!) / span;
      const step = (-2 * Math.PI * stride * offsets[i]!) / span;
      let [zr, zi] = [Math.cos(start), Math.sin(start)];
      const [sr, si] = [Math.cos(step), Math.sin(step)];
      for (let m = 0; m < steps; m++) {
        re[m]! += v * zr;
        im[m]! += v * zi;
        [zr, zi] = [zr * sr - zi * si, zr * si + zi * sr];
      }
    }
    let power = 0;
    let used = 0;
    for (let m = 0; m < steps; m++) {
      const frequency = (first + m * stride) / span;
      if (fitted.some((f) => Math.abs(f - frequency) * span < 1)) continue;
      power += re[m]! ** 2 + im[m]! ** 2;
      used++;
    }
    return used ? power / used / white : 1;
  });
}

/**
 * Fit a list of candidate lines over a window, as the store's fit chooses
 * them: a candidate the window doesn't separate from one kept before it is
 * left out, the rest are fitted together, and those whose ratio is under
 * `minRatio` are dropped before a last fit. `residualOf` gives a model's
 * residual over the window's hours.
 */
export function fitList(
  basis: Basis,
  normal: Normal,
  spanHours: number,
  candidates: readonly number[],
  residualOf: (model: Model) => Float32Array,
  options: ListOptions = {},
): ListFit {
  const { rayleigh = 1, minRatio = 2, stepwise = false, always, together, fixed } = options;
  const { comparison } = options;
  const speed = (l: number) => basis.lines[l]!.speed;
  const listed: Listed[] = [];
  let lines: number[] = [];
  for (const line of candidates) {
    // A line always kept isn't tested, as Sa and Ssa aren't in the store's fit. A candidate with
    // no comparison of its own is still tested against it.
    if (always?.has(line)) {
      lines.push(line);
      listed.push({ line, kept: true });
      continue;
    }
    const against = comparison?.(line);
    const conflict = (against === undefined ? lines : [against]).find(
      (other) =>
        (Math.abs(speed(line) - speed(other)) * spanHours) / 360 < rayleigh &&
        !together?.(line, other),
    );
    if (conflict === undefined) lines.push(line);
    listed.push(
      conflict === undefined
        ? { line, kept: true }
        : { line, kept: false, reason: "rayleigh", conflict },
    );
  }
  const entry = new Map(listed.map((l) => [l.line, l]));
  const system = fixed?.size ? withFixed(normal, fixed) : normal;
  // A line with either column dependent goes whole, and the rest are solved again, as the engine does.
  const solveLines = (ls: readonly number[]) => {
    for (let kept = [...ls]; ;) {
      const solution = solve(system, [0, ...kept.flatMap((l) => columnsOf(l))]);
      if (solution.dependent.includes(0)) throw new Error("the constant is dependent");
      if (!solution.dependent.length) return { solution, lines: kept };
      const out = new Set(solution.dependent.map((c) => (c - 1) >> 1));
      for (const l of out) Object.assign(entry.get(l)!, { kept: false, reason: "dependent" });
      kept = kept.filter((l) => !out.has(l));
    }
  };
  const modelOf = (solution: Solution): Model => ({
    columns: [...solution.columns, ...(fixed?.keys() ?? [])],
    beta: Float64Array.from([...solution.beta, ...(fixed?.values() ?? [])]),
  });
  // Under two years the store's fit has no yearly spread to judge Sa and Ssa by: it fits them and
  // leaves them out of the constants.
  const silent = spanHours < SEASONAL_HOURS && always?.size ? always : undefined;
  const predicted = (solution: Solution): Model => {
    const model = modelOf(solution);
    if (silent)
      model.columns.forEach((c, i) => {
        if (c > 0 && silent.has((c - 1) >> 1)) model.beta[i] = 0;
      });
    return model;
  };
  let solved = solveLines(lines);
  lines = solved.lines;
  const condition = solved.solution.condition;
  const levels = noiseLevels(residualOf(modelOf(solved.solution)), lines.map(speed));
  const ratiosOf = ({ solution, lines: ls }: typeof solved) =>
    new Map(
      ls.map((l) => [
        l,
        ratioOf(
          solution,
          solution.columns.indexOf(columnsOf(l)[0]),
          levels[nearestBand(speed(l) / 360)]!,
        ),
      ]),
    );
  let ratios = ratiosOf(solved);
  for (const [l, r] of ratios) entry.get(l)!.ratio = r;
  if (minRatio > 0) {
    for (;;) {
      const failing = lines.filter((l) => !always?.has(l) && !(ratios.get(l)! >= minRatio));
      if (!failing.length) break;
      const out = new Set(
        stepwise ? [failing.reduce((a, b) => (ratios.get(b)! < ratios.get(a)! ? b : a))] : failing,
      );
      for (const l of out) Object.assign(entry.get(l)!, { kept: false, reason: "ratio" });
      solved = solveLines(lines.filter((l) => !out.has(l)));
      lines = solved.lines;
      ratios = ratiosOf(solved);
      for (const [l, r] of ratios) entry.get(l)!.ratio = r;
      if (!stepwise) break;
    }
  }
  return {
    listed,
    lines,
    solution: solved.solution,
    model: predicted(solved.solution),
    ratios,
    levels,
    condition,
    spanHours,
  };
}

/** A line's amplitude and phase lag in a model; zero where the model lacks it. */
export function constantIn(model: Model, line: number): { amplitude: number; phase: number } {
  const [c, s] = columnsOf(line);
  let x = 0;
  let y = 0;
  model.columns.forEach((column, i) => {
    if (column === c) x += model.beta[i]!;
    if (column === s) y += model.beta[i]!;
  });
  return { amplitude: Math.hypot(x, y), phase: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 };
}

// ---------------------------------------------------------------------------
// Scoring

/**
 * An hourly series with its slow part taken out by a Godin filter (24, 24 and
 * 25-hour running means; Godin 1972), as `tidalResiduals` does: an hour counts
 * only where the 71 hours around it all have a value.
 */
export function godin(hourly: Float32Array): Float32Array {
  const mean = (xs: Float64Array, width: number, lead: number) => {
    const n = xs.length;
    const out = new Float64Array(n).fill(NaN);
    const sums = new Float64Array(n + 1);
    const gaps = new Int32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const ok = Number.isFinite(xs[i]!);
      sums[i + 1] = sums[i]! + (ok ? xs[i]! : 0);
      gaps[i + 1] = gaps[i]! + (ok ? 0 : 1);
    }
    for (let i = lead; i + width - lead <= n; i++) {
      const lo = i - lead;
      const hi = lo + width;
      if (gaps[hi]! - gaps[lo]! === 0) out[i] = (sums[hi]! - sums[lo]!) / width;
    }
    return out;
  };
  const slow = mean(mean(mean(Float64Array.from(hourly), 24, 11), 24, 12), 25, 12);
  return hourly.map((x, i) => x - slow[i]!);
}

/** The highest species scored. */
export const SPECIES = 8;

/**
 * The RMS of an hourly series within each species' band, n ± 0.5 cycles per
 * day for n from 1, from its Hann periodogram, whose bins sum to the variance.
 */
export function speciesRms(series: Float32Array): number[] {
  const n = series.length;
  const tapered = new Float64Array(n);
  let squares = 0;
  let sum = 0;
  let count = 0;
  for (const x of series)
    if (Number.isFinite(x)) {
      sum += x;
      count++;
    }
  const mean = count ? sum / count : 0;
  for (let t = 0; t < n; t++) {
    if (!Number.isFinite(series[t]!)) continue;
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * t) / n));
    tapered[t] = w * (series[t]! - mean);
    squares += w * w;
  }
  const { re, im } = dft(tapered);
  return Array.from({ length: SPECIES }, (_, i) => {
    let power = 0;
    const from = Math.ceil(((i + 0.5) * n) / 24);
    const to = Math.min(Math.ceil(((i + 1.5) * n) / 24), n >> 1);
    for (let k = from; k < to; k++) power += (2 * (re[k]! ** 2 + im[k]! ** 2)) / (n * squares);
    return Math.sqrt(power);
  });
}

/** A model scored on hours it didn't read. */
export interface Score {
  /** RMS of the residual after the Godin filter, in meters. */
  rms: number;
  hours: number;
  /** The same residual's RMS in each species' band, from the diurnal. */
  species: number[];
  turns: TurnScores;
}

/** What scoring a gauge's year needs of its observations, which every model scored on it shares. */
export interface Observed {
  from: number;
  to: number;
  samples: Sample[];
  minRange: number;
  turns: Turn[];
}

/** The observed side of a year's scores: its turns, and the least range that counts as one. */
export function observe(series: Float32Array, from: number, to: number): Observed {
  const levels = series.slice(from, to);
  const band = godin(levels).filter((x) => Number.isFinite(x));
  const mean = band.reduce((s, x) => s + x, 0) / band.length;
  // A fifth of the tidal band's standard deviation, as `gaugeMinRange` has it.
  const minRange = 0.2 * Math.sqrt(band.reduce((s, x) => s + (x - mean) ** 2, 0) / band.length);
  const samples: Sample[] = [];
  levels.forEach((level, i) => {
    if (Number.isFinite(level)) samples.push({ time: epochHour(from + i) * HOUR_MS, level });
  });
  return { from, to, samples, minRange, turns: pickTurns(samples, minRange) };
}

/** Score a model's levels (`predicted`, over the same hours) against a year's observations. */
export function scoreOn(observed: Observed, series: Float32Array, predicted: Float32Array): Score {
  const { from, to } = observed;
  const residual = new Float32Array(to - from);
  let shift = 0;
  for (let h = from; h < to; h++) {
    residual[h - from] = series[h]! - predicted[h - from]!;
    if (Number.isFinite(residual[h - from]!)) shift += residual[h - from]!;
  }
  shift /= observed.samples.length;
  const fast = godin(residual);
  let squares = 0;
  let hours = 0;
  for (const x of fast)
    if (Number.isFinite(x)) {
      squares += x * x;
      hours++;
    }
  // Shifted by the mean difference, so turns compare by shape, as `predictAt` does.
  const curve = observed.samples.map(({ time }) => ({
    time,
    level: predicted[time / HOUR_MS - epochHour(from)]! + shift,
  }));
  return {
    rms: Math.sqrt(squares / hours),
    hours,
    species: speciesRms(fast),
    turns: compareTurns(observed.turns, pickTurns(curve, observed.minRange)),
  };
}
