/**
 * Least squares from normal equations kept by block of time, for experiments
 * that fit one gauge many times: with many lists of constituents over many
 * windows. A block holds XᵀX, Xᵀy and yᵀy of its hours, where a row of X is 1
 * and then each line's f·cos(V + u) and f·sin(V + u). Blocks add, so the fit
 * of any window over any subset of the lines is one small solve, and so is
 * its residual over any other block.
 *
 * The store's fits don't use this. They solve by QR in the engine, which
 * holds up where columns are nearly dependent and normal equations lose half
 * their digits; `solve` reports the condition number so a caller can tell.
 */

/** The normal equations of some hours: `width` columns, the first the constant. */
export interface Normal {
  width: number;
  /** Hours with a value. */
  n: number;
  /** Σ y². */
  yy: number;
  /** XᵀX, its upper triangle by rows. */
  g: Float64Array;
  /** Xᵀy. */
  b: Float64Array;
}

export const triangle = (width: number) => (width * (width + 1)) / 2;
/** Where XᵀX's entry (i, j) is, for i ≤ j. */
export const at = (width: number, i: number, j: number) => i * width - (i * (i - 1)) / 2 + (j - i);

export function emptyNormal(width: number): Normal {
  return {
    width,
    n: 0,
    yy: 0,
    g: new Float64Array(triangle(width)),
    b: new Float64Array(width),
  };
}

/**
 * Add hours to a block. `columns` holds each hour's row without its constant,
 * `width − 1` values an hour; hours whose level isn't a number are left out.
 */
export function accumulate(
  normal: Normal,
  columns: Float64Array,
  levels: ArrayLike<number>,
  from = 0,
  to = levels.length,
): void {
  const { width, g, b } = normal;
  const per = width - 1;
  const row = new Float64Array(width);
  row[0] = 1;
  for (let t = from; t < to; t++) {
    const y = levels[t]!;
    if (!Number.isFinite(y)) continue;
    row.set(columns.subarray(t * per, (t + 1) * per), 1);
    let o = 0;
    for (let i = 0; i < width; i++) {
      const x = row[i]!;
      for (let j = i; j < width; j++) g[o++]! += x * row[j]!;
      b[i]! += x * y;
    }
    normal.yy += y * y;
    normal.n++;
  }
}

export function addNormals(blocks: readonly Normal[], width: number): Normal {
  const out = emptyNormal(width);
  for (const block of blocks) {
    if (block.width !== width) throw new Error("blocks of different widths don't add");
    out.n += block.n;
    out.yy += block.yy;
    for (let i = 0; i < out.g.length; i++) out.g[i]! += block.g[i]!;
    for (let i = 0; i < width; i++) out.b[i]! += block.b[i]!;
  }
  return out;
}

/** The two columns of line `l`, counting lines from 0. */
export const columnsOf = (l: number): [number, number] => [1 + 2 * l, 2 + 2 * l];

/**
 * The normal equations with a fixed part taken out of the levels: `fixed`
 * maps a column to the coefficient held on it. What is left is fitted as if
 * the levels were y − Σ coefficient × column.
 */
export function withFixed(normal: Normal, fixed: ReadonlyMap<number, number>): Normal {
  const { width } = normal;
  const entry = (i: number, j: number) => normal.g[i <= j ? at(width, i, j) : at(width, j, i)]!;
  const b = normal.b.slice();
  let yy = normal.yy;
  for (const [c, coefficient] of fixed) {
    yy -= 2 * coefficient * normal.b[c]!;
    for (const [d, other] of fixed) yy += coefficient * other * entry(c, d);
    for (let i = 0; i < width; i++) b[i]! -= coefficient * entry(i, c);
  }
  return { ...normal, b, yy };
}

export interface Solution {
  /** The columns solved for, in the order given, less any left out as dependent. */
  columns: number[];
  /** A coefficient for each of `columns`. */
  beta: Float64Array;
  /** Columns left out because the hours can't tell them from the ones before them. */
  dependent: number[];
  /** Σ (y − Xβ)² over the hours solved on. */
  rss: number;
  n: number;
  /** The condition number of XᵀX once each column is scaled to unit length: the square of X's own. */
  condition: number;
  /** (XᵀX)⁻¹ at (p, q), positions in `columns`. */
  covariance: (p: number, q: number) => number;
}

/** Pivots under this share of a unit-length column are dependence: √ε of the squares a Cholesky factor holds. */
const DEPENDENT = 1e-7;

/**
 * Solve the normal equations for some of their columns, by Cholesky on the
 * matrix with each column scaled to unit length. A column whose pivot shows
 * it is a combination of the ones before it is left out, as the engine's
 * `dropDependent` does, so pass columns in priority order.
 */
export function solve(normal: Normal, columns: readonly number[]): Solution {
  const { width } = normal;
  const entry = (i: number, j: number) => normal.g[i <= j ? at(width, i, j) : at(width, j, i)]!;
  let kept = [...columns];
  const dependent: number[] = [];
  for (;;) {
    const k = kept.length;
    const scale = Float64Array.from(kept, (c) => 1 / Math.sqrt(entry(c, c)));
    const a = new Float64Array(k * k);
    for (let i = 0; i < k; i++)
      for (let j = 0; j <= i; j++) a[i * k + j] = entry(kept[i]!, kept[j]!) * scale[i]! * scale[j]!;
    // In place: the lower triangle becomes L of A = LLᵀ.
    const l = a.slice();
    let bad = -1;
    for (let j = 0; j < k && bad < 0; j++) {
      let d = l[j * k + j]!;
      for (let p = 0; p < j; p++) d -= l[j * k + p]! ** 2;
      if (!(d > DEPENDENT)) {
        bad = j;
        break;
      }
      const root = Math.sqrt(d);
      l[j * k + j] = root;
      for (let i = j + 1; i < k; i++) {
        let s = l[i * k + j]!;
        const ri = i * k;
        const rj = j * k;
        for (let p = 0; p < j; p++) s -= l[ri + p]! * l[rj + p]!;
        l[ri + j] = s / root;
      }
    }
    if (bad >= 0) {
      dependent.push(kept[bad]!);
      kept = kept.filter((_, i) => i !== bad);
      continue;
    }
    const forward = (v: Float64Array) => {
      for (let i = 0; i < k; i++) {
        let s = v[i]!;
        for (let p = 0; p < i; p++) s -= l[i * k + p]! * v[p]!;
        v[i] = s / l[i * k + i]!;
      }
      return v;
    };
    const backward = (v: Float64Array) => {
      for (let i = k - 1; i >= 0; i--) {
        let s = v[i]!;
        for (let p = i + 1; p < k; p++) s -= l[p * k + i]! * v[p]!;
        v[i] = s / l[i * k + i]!;
      }
      return v;
    };
    const scaled = backward(forward(Float64Array.from(kept, (c, i) => normal.b[c]! * scale[i]!)));
    const beta = scaled.map((x, i) => x * scale[i]!);
    let fit = 0;
    for (let i = 0; i < k; i++) fit += beta[i]! * normal.b[kept[i]!]!;

    // Largest eigenvalue by power iteration, smallest by the same on the inverse.
    const iterate = (step: (v: Float64Array) => Float64Array) => {
      let v = Float64Array.from({ length: k }, (_, i) => 1 + ((i * 7919) % 13) / 13);
      let value = 0;
      for (let round = 0; round < 60; round++) {
        const next = step(v.slice());
        const norm = Math.sqrt(next.reduce((s, x) => s + x * x, 0));
        if (!(norm > 0)) break;
        const before = value;
        value = norm / Math.sqrt(v.reduce((s, x) => s + x * x, 0));
        v = next.map((x) => x / norm);
        if (Math.abs(value - before) <= 1e-6 * value) break;
      }
      return value;
    };
    const multiply = (v: Float64Array) => {
      const out = new Float64Array(k);
      for (let i = 0; i < k; i++) {
        let s = 0;
        for (let j = 0; j < k; j++) s += (j <= i ? a[i * k + j]! : a[j * k + i]!) * v[j]!;
        out[i] = s;
      }
      return out;
    };
    const condition = iterate(multiply) * iterate((v) => backward(forward(v)));

    let inverse: Float64Array | undefined;
    const covariance = (p: number, q: number) => {
      if (!inverse) {
        // L⁻¹, lower triangular, a column at a time.
        inverse = new Float64Array(k * k);
        for (let j = 0; j < k; j++) {
          inverse[j * k + j] = 1 / l[j * k + j]!;
          for (let i = j + 1; i < k; i++) {
            let s = 0;
            for (let m = j; m < i; m++) s += l[i * k + m]! * inverse[m * k + j]!;
            inverse[i * k + j] = -s / l[i * k + i]!;
          }
        }
      }
      let s = 0;
      for (let m = Math.max(p, q); m < k; m++) s += inverse[m * k + p]! * inverse[m * k + q]!;
      return s * scale[p]! * scale[q]!;
    };
    return {
      columns: kept,
      beta,
      dependent,
      rss: Math.max(normal.yy - fit, 0),
      n: normal.n,
      condition,
      covariance,
    };
  }
}

/** Σ (y − Xβ)² of a solution over other hours' normal equations, and those hours' count. */
export function residualSquares(normal: Normal, solution: Pick<Solution, "columns" | "beta">) {
  const { width } = normal;
  const { columns, beta } = solution;
  const entry = (i: number, j: number) => normal.g[i <= j ? at(width, i, j) : at(width, j, i)]!;
  let sum = normal.yy;
  for (let i = 0; i < columns.length; i++) {
    sum -= 2 * beta[i]! * normal.b[columns[i]!]!;
    for (let j = 0; j < columns.length; j++)
      sum += beta[i]! * beta[j]! * entry(columns[i]!, columns[j]!);
  }
  return { squares: Math.max(sum, 0), n: normal.n };
}

/** A line's amplitude and phase lag, in degrees, from its cosine and sine coefficients. */
export function constantOf(cos: number, sin: number): { amplitude: number; phase: number } {
  return {
    amplitude: Math.hypot(cos, sin),
    phase: ((Math.atan2(sin, cos) * 180) / Math.PI + 360) % 360,
  };
}

/** The cosine and sine coefficients of an amplitude and a phase lag in degrees. */
export function coefficientsOf(amplitude: number, phase: number): [number, number] {
  const g = (phase * Math.PI) / 180;
  return [amplitude * Math.cos(g), amplitude * Math.sin(g)];
}

/**
 * The engine's ratio for a line: its amplitude squared over the variance of
 * its amplitude, the variance being the least-squares one times `level`, the
 * residual's spectral level in the line's band over white noise of the same
 * variance (Pawlowicz, Beardsley and Lentz 2002; Codiga 2011, eq. 83).
 * `position` is where the line's cosine column is in the solution.
 */
export function ratioOf(solution: Solution, position: number, level: number): number {
  const variance = (solution.rss / (solution.n - solution.columns.length)) * level;
  const [x, y] = [solution.beta[position]!, solution.beta[position + 1]!];
  const a2 = x * x + y * y;
  if (!(a2 > 0)) return 0;
  const [vcc, vcs, vss] = [
    solution.covariance(position, position),
    solution.covariance(position, position + 1),
    solution.covariance(position + 1, position + 1),
  ];
  return a2 / (((x * x * vcc + 2 * x * y * vcs + y * y * vss) / a2) * variance);
}

/**
 * The frequency bands, in cycles per hour, the engine takes a fit's noise
 * level from (t_tide's): the long-period band, one around each species to the
 * sixth, and two above.
 */
export const NOISE_BANDS: readonly (readonly [number, number])[] = [
  [1e-4, 0.00417],
  [0.03192, 0.04859],
  [0.07218, 0.08884],
  [0.11243, 0.1291],
  [0.15269, 0.16936],
  [0.19295, 0.20961],
  [0.2332, 0.251],
  [0.26, 0.29],
  [0.3, 0.5],
];

/** The noise band nearest a frequency in cycles per hour, as the engine picks it. */
export function nearestBand(frequency: number): number {
  const distance = ([lo, hi]: readonly [number, number]) =>
    Math.max(lo - frequency, frequency - hi, 0);
  let best = 0;
  NOISE_BANDS.forEach((band, i) => {
    if (distance(band) < distance(NOISE_BANDS[best]!)) best = i;
  });
  return best;
}

/**
 * The least-squares coefficients of one column on others over the hours of
 * `normal`: how much of each of `columns` the `target` column holds.
 */
export function project(normal: Normal, target: number, columns: readonly number[]): Solution {
  const { width } = normal;
  const entry = (i: number, j: number) => normal.g[i <= j ? at(width, i, j) : at(width, j, i)]!;
  const b = Float64Array.from({ length: width }, (_, i) => entry(i, target));
  return solve({ ...normal, b, yy: entry(target, target) }, columns);
}
