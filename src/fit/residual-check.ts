/**
 * What a fit leaves in the levels it read: the tidal-band residual over the
 * fitted years, and the lines that still stand in its spectrum. A fit whose
 * residual holds lines is missing constituents the catalog doesn't name, or
 * holds some whose size or timing changed over the years. A fit whose error
 * on a later year is well above its error on the fitted years is of a tide
 * that has changed since.
 */

/** In place radix-2 FFT of a length that is a power of two. */
function fft2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b]! * cr - im[b]! * ci;
        const xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a] = re[a]! + xr;
        im[a] = im[a]! + xi;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

/**
 * The discrete Fourier transform of a real series of any length, at its own
 * N frequencies k/N, by Bluestein's chirp transform: no padding, so the bins
 * are the series' own and independent of each other.
 */
function dft(x: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = x.length;
  let m = 1;
  while (m < 2 * n - 1) m <<= 1;
  const cos = new Float64Array(n);
  const sin = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    // k² mod 2n keeps the angle exact for long series.
    const angle = (Math.PI * ((k * k) % (2 * n))) / n;
    cos[k] = Math.cos(angle);
    sin[k] = Math.sin(angle);
  }
  const ar = new Float64Array(m);
  const ai = new Float64Array(m);
  const br = new Float64Array(m);
  const bi = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    ar[k] = x[k]! * cos[k]!;
    ai[k] = -x[k]! * sin[k]!;
    br[k] = cos[k]!;
    bi[k] = sin[k]!;
    if (k) {
      br[m - k] = cos[k]!;
      bi[m - k] = sin[k]!;
    }
  }
  fft2(ar, ai);
  fft2(br, bi);
  for (let k = 0; k < m; k++) {
    const r = ar[k]! * br[k]! - ai[k]! * bi[k]!;
    // Conjugated, so the forward transform below is the inverse.
    ai[k] = -(ar[k]! * bi[k]! + ai[k]! * br[k]!);
    ar[k] = r;
  }
  fft2(ar, ai);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const r = ar[k]! / m;
    const i = -ai[k]! / m;
    re[k] = r * cos[k]! + i * sin[k]!;
    im[k] = i * cos[k]! - r * sin[k]!;
  }
  return { re, im };
}

/** The lowest frequency examined, in cycles per day: below it the Godin filter has taken the residual out. */
const LOWEST_CPD = 0.5;
/** Half the width of the running median the continuum is taken from, in cycles per day, and the fewest bins it spans. */
const CONTINUUM_CPD = 0.04;
const CONTINUUM_BINS = 30;
/** The chance that a spectrum of noise alone has any bin over the bar. */
const FAMILY_RATE = 0.05;
/** A line must stand this many times over what the stronger lines found leak into its bin. */
const LEAK_MARGIN = 4;

export interface ResidualCheck {
  /** RMS of the tidal-band residual over the fitted years, in meters; NaN where no hour can be filtered. */
  rms: number;
  /** Lines over the bar in the residual's spectrum; NaN, as `linesRms` is, where the hours are too few to give a spectrum a continuum. */
  lines: number;
  /** What those lines amount to together: the root of half the sum of their amplitudes squared, in meters. */
  linesRms: number;
}

/**
 * Read a residual, by UTC hour (ms / 3600000), as `tidalResiduals` gives it.
 *
 * The spectrum is a Hann-tapered periodogram of the hours from the first to
 * the last, with missing hours given no weight, from 0.5 cycles a day up. The
 * continuum under it is the running median of the power over 0.04 cycles a
 * day either side, over ln 2, which is the mean of the exponential
 * distribution a periodogram's noise has. A line is a bin whose power is at
 * least ln(bins / 0.05) times the continuum, the level any bin of white noise
 * reaches in 5% of spectra, and no less than its neighbors'. A bin within two
 * of a stronger line, or one the stronger lines' leakage through the taper
 * and the gaps could fill, isn't counted; a line tens of times the noise in a
 * record with regular gaps still shows sidebands that are. The noise near a large constituent
 * rises above the median around it, so a count of a few lines there is not a
 * count of missing constituents.
 */
export function residualCheck(residuals: ReadonlyMap<number, number>): ResidualCheck {
  if (!residuals.size) return { rms: NaN, lines: NaN, linesRms: NaN };
  let [first, last] = [Infinity, -Infinity];
  let squares = 0;
  for (const [hour, value] of residuals) {
    first = Math.min(first, hour);
    last = Math.max(last, hour);
    squares += value * value;
  }
  const rms = Math.sqrt(squares / residuals.size);
  const n = last - first + 1;
  const per = n / 24;
  const from = Math.ceil(LOWEST_CPD * per);
  const end = Math.floor(n / 2) - 1;
  // Under half the span's hours, the gaps' leakage is most of what a spectrum would show.
  if (end - from < 2 * CONTINUUM_BINS || residuals.size < n / 2)
    return { rms, lines: NaN, linesRms: NaN };

  const mean = [...residuals.values()].reduce((s, x) => s + x, 0) / residuals.size;
  const tapered = new Float64Array(n);
  const taper = new Float64Array(n);
  let weight = 0;
  for (const [hour, value] of residuals) {
    const t = hour - first;
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * t) / n));
    taper[t] = w;
    tapered[t] = w * (value - mean);
    weight += w;
  }
  const half = Math.floor(n / 2);
  const power = new Float64Array(half + 1);
  const amplitude = new Float64Array(half + 1);
  const leak = new Float64Array(half + 1);
  const x = dft(tapered);
  const w = dft(taper);
  for (let k = 0; k <= half; k++) {
    const square = x.re[k]! ** 2 + x.im[k]! ** 2;
    power[k] = square;
    amplitude[k] = (2 * Math.sqrt(square)) / weight;
    leak[k] = w.re[k]! ** 2 + w.im[k]! ** 2;
  }

  const width = Math.max(Math.round(CONTINUUM_CPD * per), CONTINUUM_BINS);
  const window = new Float64Array(2 * width + 1);
  const floor = (k: number) => {
    const lo = Math.max(1, k - width);
    const hi = Math.min(half, k + width);
    const slice = window.subarray(0, hi - lo + 1);
    slice.set(power.subarray(lo, hi + 1));
    slice.sort();
    const mid = slice.length >> 1;
    return (slice.length % 2 ? slice[mid]! : (slice[mid - 1]! + slice[mid]!) / 2) / Math.LN2;
  };
  const bar = Math.log((end - from) / FAMILY_RATE);
  const found: number[] = [];
  for (let k = from; k < end; k++)
    if (power[k]! >= power[k - 1]! && power[k]! >= power[k + 1]!) {
      const level = floor(k);
      if (level > 0 && power[k]! >= bar * level) found.push(k);
    }
  found.sort((a, b) => power[b]! - power[a]!);
  const kept: number[] = [];
  for (const k of found) {
    let leaked = 0;
    let close = false;
    for (const j of kept) {
      const d = Math.abs(k - j);
      if (d <= 2) close = true;
      // A line between two bins leaks as the taper does a bin either side of the offset.
      const most = Math.max(leak[Math.max(d - 1, 0)]!, leak[d]!, leak[Math.min(d + 1, half)]!);
      leaked += power[j]! * (most / leak[0]!);
    }
    if (!close && power[k]! > LEAK_MARGIN * leaked) kept.push(k);
  }
  // A line between two bins shows less than its amplitude in either; the larger neighbor says how far between it lies (Grandke 1983, IEEE Trans. Instrum. Meas. 32, 350-355).
  const amplitudeOf = (k: number) => {
    const side = amplitude[k + 1]! > amplitude[k - 1]! ? 1 : -1;
    const alpha = amplitude[k + side]! / amplitude[k]!;
    const delta = Math.min(0.5, Math.max(0, (2 * alpha - 1) / (alpha + 1)));
    const scallop =
      delta < 1e-9 ? 1 : (Math.PI * delta * (1 - delta * delta)) / Math.sin(Math.PI * delta);
    return amplitude[k]! * scallop;
  };
  return {
    rms,
    lines: kept.length,
    linesRms: Math.sqrt(kept.reduce((s, k) => s + amplitudeOf(k) ** 2, 0) / 2),
  };
}
