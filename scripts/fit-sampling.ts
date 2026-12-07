/**
 * The test of which values a fit reads, as docs/fit-sampling-test.md states
 * it: each way of reading a record finer than hourly, fitted by the store's
 * own fit to the years before a held-out year and scored on that year at the
 * record's own interval.
 *
 * It reads the store once, into `--cache`, and fits from there. It never
 * writes to the store.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io node scripts/fit-sampling.ts --cache dir --extract
 *   node scripts/fit-sampling.ts --cache dir --list [--years 19]
 *   node scripts/fit-sampling.ts --cache dir --gauge id [--years 5] [--ways hour,nearest]
 *   node scripts/fit-sampling.ts --cache dir --report
 */
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createTidePredictor, type HarmonicConstituent } from "@slackwater/engine";
import { lowPass } from "../src/fit/butterworth.ts";
import { noaaConstants } from "../src/fit/calibration.ts";
import { engineVersion } from "../src/fit/fit.ts";
import { LINES } from "../src/fit/names.ts";
import {
  compareTurns,
  gaugeMinRange,
  hourOf,
  NODE_CORRECTIONS,
  pickTurns,
  rmsOf,
  tidalResiduals,
  type Turn,
} from "../src/fit/scores.ts";
import { emptyInputs, METHOD, readSeries, Unfit } from "../src/fit/series.ts";
import { fitSamples } from "../src/fit/window.ts";
import { listOf } from "../src/refresh.ts";
import { harmonicConstants } from "../src/sources/coops/index.ts";
import { errata, sourceOf } from "../src/sources/index.ts";
import { resolvedWith } from "../src/store/parquet.ts";
import { stationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";
import { readYears } from "../src/store/years.ts";
import type { Sample } from "../src/types.ts";

/** The CO-OPS gauges of the fit calibration, which are also fitted over 19 years. */
const CALIBRATION = [
  ...["1612340", "1820000", "1770000", "8410140", "8443970", "8518750", "8545240"],
  ...["8574680", "8638610", "8665530", "8724580", "8729840", "8761724", "8771450"],
  ...["9410170", "9435380", "9449880", "9455920", "9462620", "9751639"],
].map((id) => `coops/${id}`);

/** The gauges, with what each is in the set for. */
export const GAUGES: Record<string, string> = {
  ...Object.fromEntries(CALIBRATION.map((id) => [id, "calibration"])),
  "coops/9419750": "harbor seiche",
  "coops/1617760": "harbor seiche",
  "coops/9413450": "harbor seiche",
  "coops/8658120": "river overtides",
  "coops/9063063": "lake, no tide",
  "pegelonline/5990020": "1-minute, overtides",
  "pegelonline/5952050": "1-minute, river overtides",
  "pegelonline/9510070": "1-minute",
  "pegelonline/3970010": "1-minute, overtides",
  "pegelonline/9640015": "1-minute, tide under 10 cm",
  "linz/WLGT": "1-minute, harbor seiche",
  "linz/OTAT": "1-minute",
  "linz/NAPT": "1-minute, harbor seiche",
  "linz/TAUT": "1-minute",
  "refmar/3": "1-minute",
  "refmar/4": "1-minute, overtides",
  "refmar/37": "1-minute, river overtides",
  "refmar/524": "1-minute, tide under 10 cm",
  "rws/hoekvanholland": "10-minute means",
  "rws/vlissingen": "10-minute means",
  "rws/delfzijl": "10-minute means, overtides",
  "rws/harlingen.waddenzee": "10-minute means, overtides",
  "kartverket/OSL": "10-minute, filtered by the source",
  "kartverket/BGO": "10-minute, filtered by the source",
  "kartverket/TOS": "10-minute, filtered by the source",
  "ispra/trieste": "10-minute, seiche",
  "ispra/venezia": "10-minute, seiche",
  "bodc/iom": "15-minute",
  "bodc/hol": "15-minute",
  "marine-institute/galway-port": "5- and 6-minute",
  "marine-institute/dublin-port": "5- and 6-minute",
  "usgs/01037050": "15-minute, river overtides",
  "usgs/021989773": "15-minute, river overtides",
  "dmi/25149": "10-minute",
  "cco/89": "10-minute",
  "cco/102": "10-minute",
};

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 86_400_000;
/** The years fitted before the held-out year, and the longer window of the calibration gauges. */
const SHORT = 5;
const LONG = 19;
/** The share of a held-out year's hours that must hold a value, and of a window's. */
const HELD_SHARE = 0.9;
const WINDOW_SHARE = 2 / 3;
/** The longest gap a filter reads across along a straight line. */
const FILL = HOUR;
/** The low-pass of the `butter` way and of the turns: a zero-phase Butterworth. */
const BUTTER = { order: 6, cutoff_hours: 2 };
/** What a Butterworth run needs at each end for its start-up, and the shortest run filtered. */
const TRIM = 12 * HOUR;
const MIN_RUN = 2 * DAY;
/** A corrected constant is left out where its filter's response is under this. */
const MIN_RESPONSE = 0.2;
const BLOCK = 30 * DAY;

export const WAYS = [
  "hour",
  "nearest",
  "pugh",
  "butter",
  "godin",
  "mean60",
  "pick30",
  "mean30",
  "native",
] as const;
type Way = (typeof WAYS)[number];

// prettier-ignore
/** Pugh's low-pass for 5-minute values (1987, Appendix 1): the center weight and the 54 on one side. */
const PUGH_5 = [0.0648148, 0.0643225, 0.0628604, 0.0604728, 0.0572315, 0.0532331, 0.0485954, 0.0434525, 0.0379505, 0.0322412, 0.0264773, 0.0208063, 0.0153661, 0.0102800, 0.0056529, 0.0015685, -0.0019127, -0.0047544, -0.0069445, -0.0084938, -0.0094346, -0.0098173, -0.0097074, -0.0091818, -0.0083247, -0.0072233, -0.0059642, -0.0046296, -0.0032942, -0.0020225, -0.0008672, 0.0001321, 0.0009493, 0.0015716, 0.0019984, 0.0022398, 0.0023148, 0.0022492, 0.0020729, 0.0018178, 0.0015155, 0.0011954, 0.0008830, 0.0005986, 0.0003568, 0.0001662, 0.0000294, -0.0000560, -0.0000970, -0.0001032, -0.0000862, -0.0000578, -0.0000288, -0.0000077, 0];

interface Meta {
  id: string;
  name: string;
  held_out: number;
  /** The first year held, at most `LONG` before the held-out year. */
  first: number;
  /** The most common step between values, in ms, and where its marks sit in the step. */
  step: number;
  phase: number;
  values: number;
}

const { values: args } = parseArgs({
  options: {
    cache: { type: "string" },
    gauge: { type: "string" },
    years: { type: "string", default: String(SHORT) },
    ways: { type: "string" },
    extract: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
    report: { type: "boolean", default: false },
  },
});
if (!args.cache) throw new Error("--cache is needed");
const fileOf = (id: string) => id.replace("/", "-");
const metaPath = `${args.cache}/gauges.json`;
const seriesPath = (id: string, kind: "t" | "v") => `${args.cache}/series/${fileOf(id)}.${kind}`;
const resultPath = (id: string, years: number) =>
  `${args.cache}/results/${fileOf(id)}.${years}.json`;
const yearSpan = (y: number) => ({ start: Date.UTC(y, 0, 1), end: Date.UTC(y + 1, 0, 1) });

async function put(path: string, body: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

/** The most common value of `xs`. */
function mode(xs: Iterable<number>): number {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? NaN;
}

function stepOf(samples: readonly Sample[]): { step: number; phase: number } {
  const steps: number[] = [];
  for (let i = 1; i < samples.length; i++) steps.push(samples[i]!.time - samples[i - 1]!.time);
  const step = mode(steps);
  return { step, phase: mode(samples.map((s) => s.time % step)) };
}

if (args.extract) {
  await mkdir(`${args.cache}/series`, { recursive: true });
  const metas: Meta[] = existsSync(metaPath) ? JSON.parse(await readFile(metaPath, "utf8")) : [];
  const skipped: string[] = [];
  for (const sourceId of [...new Set(Object.keys(GAUGES).map((id) => id.split("/")[0]!))]) {
    const source = sourceOf(sourceId);
    const list = await listOf(STORE, source);
    // An erratum given by a rule is at the stations of this list it takes, as a fit reads them.
    const ruled = await resolvedWith(stationsPath(STORE), errata, list);
    const years = await readYears(STORE, sourceId);
    if (!years) throw new Error(`${STORE} has no inventory for ${sourceId}`);
    const now = new Date();
    for (const id of Object.keys(GAUGES).filter((g) => g.startsWith(`${sourceId}/`))) {
      const station = list.find((s) => s.id === id);
      if (!station) throw new Error(`${STORE} lists no ${id}`);
      // The ways read every value and choose among them, which matches the fit's reader only without one.
      if (station.epochs.some((e) => e.state === "rejected"))
        throw new Error(`${id} has a rejected datum epoch`);
      if (metas.some((m) => m.id === id) && existsSync(seriesPath(id, "t"))) continue;
      const read = async (y: number) => {
        try {
          // Every final value: a spacing of 1 ms thins none.
          return await readSeries(
            station,
            yearSpan(y),
            "final",
            {
              store: STORE,
              metadata: source.metadata,
              years,
              errata: ruled,
              now,
              inputs: emptyInputs(),
            },
            1,
          );
        } catch (error) {
          if (error instanceof Unfit) return [];
          throw error;
        }
      };
      const held = [...years.values()]
        .filter((r) => r.id === id && r.year !== null)
        .map((r) => r.year!);
      const [earliest, latest] = [Math.min(...held), Math.max(...held)];
      const hoursIn = (rows: readonly Sample[]) =>
        new Set(rows.map((s) => Math.floor(s.time / HOUR))).size;
      const whole = (y: number) => (yearSpan(y).end - yearSpan(y).start) / HOUR;
      let heldOut: number | undefined;
      let rows: Sample[] = [];
      for (let y = latest; y > earliest; y--) {
        const found = await read(y);
        if (hoursIn(found) >= HELD_SHARE * whole(y)) {
          heldOut = y;
          rows = found;
          break;
        }
      }
      if (heldOut === undefined) {
        skipped.push(`${id}: no year with ${HELD_SHARE * 100}% of its hours final`);
        continue;
      }
      const long = CALIBRATION.includes(id) ? LONG : SHORT;
      const first = Math.max(earliest, heldOut - long);
      const before: Sample[] = [];
      // Pushed one at a time: a year of 1-minute values is more arguments than a call takes.
      for (let y = first; y < heldOut; y++) for (const s of await read(y)) before.push(s);
      const window = before.filter((s) => s.time >= yearSpan(heldOut - SHORT).start);
      if (hoursIn(window) < WINDOW_SHARE * SHORT * 8766) {
        skipped.push(
          `${id}: under two thirds of the hours of the ${SHORT} years before ${heldOut}`,
        );
        continue;
      }
      const all = before.concat(rows);
      await put(seriesPath(id, "t"), new Uint8Array(Float64Array.from(all, (s) => s.time).buffer));
      await put(seriesPath(id, "v"), new Uint8Array(Float32Array.from(all, (s) => s.level).buffer));
      const at = metas.findIndex((m) => m.id === id);
      metas.splice(at < 0 ? metas.length : at, at < 0 ? 0 : 1, {
        id,
        name: station.name,
        held_out: heldOut,
        first,
        ...stepOf(rows),
        values: all.length,
      });
      await put(metaPath, JSON.stringify(metas, null, 1));
      console.error(`${id}: ${first} to ${heldOut}, ${all.length} values`);
    }
  }
  await put(`${args.cache}/skipped.json`, JSON.stringify(skipped, null, 1));
  for (const line of skipped) console.error(`skipped ${line}`);
  process.exit(0);
}

const metas = JSON.parse(await readFile(metaPath, "utf8")) as Meta[];

if (args.list) {
  const years = Number(args.years);
  // A gauge is done where its result is of this method and of the ways asked for.
  const named = args.ways?.split(",") ?? [...WAYS];
  const asked = WAYS.filter((w) => named.includes(w)).join(",");
  const done = (id: string) => {
    if (!existsSync(resultPath(id, years))) return false;
    const r = JSON.parse(readFileSync(resultPath(id, years), "utf8")) as Result;
    return r.method === METHOD && r.engine === engineVersion() && r.requested?.join(",") === asked;
  };
  for (const m of metas)
    if (m.id in GAUGES && m.held_out - m.first >= years && !done(m.id)) console.log(m.id);
  process.exit(0);
}

/** A record on its own even grid: NaN where it has no value, gaps of up to `FILL` filled along a line. */
interface Grid {
  step: number;
  /** The time of index 0. */
  start: number;
  levels: Float64Array;
}

function gridOf(samples: readonly Sample[], step: number, phase: number): Grid {
  const index = (time: number) => Math.round((time - phase) / step);
  const first = index(samples[0]!.time);
  const levels = new Float64Array(index(samples.at(-1)!.time) - first + 1).fill(NaN);
  for (const s of samples) {
    const i = index(s.time);
    // A value far from its mark belongs to no mark.
    if (Math.abs(s.time - (i * step + phase)) <= step / 4) levels[i - first] = s.level;
  }
  let last = -1;
  for (let i = 0; i < levels.length; i++) {
    if (Number.isNaN(levels[i]!)) continue;
    if (last >= 0 && i - last > 1 && (i - last) * step <= FILL)
      for (let k = last + 1; k < i; k++)
        levels[k] = levels[last]! + ((levels[i]! - levels[last]!) * (k - last)) / (i - last);
    last = i;
  }
  return { step, start: first * step + phase, levels };
}

/** The grid's marks nearest each UTC hour, as samples of `levels`. */
function onTheHour(grid: Grid, levels: ArrayLike<number>): Sample[] {
  const perHour = Math.round(HOUR / grid.step);
  // Among the marks of an hour, the offset nearest the hour.
  let best = 0;
  let distance = Infinity;
  for (let k = 0; k < perHour; k++) {
    const offset = (((grid.start + k * grid.step) % HOUR) + HOUR) % HOUR;
    const d = Math.min(offset, HOUR - offset);
    if (d < distance) [best, distance] = [k, d];
  }
  const out: Sample[] = [];
  for (let i = best; i < levels.length; i += perHour)
    if (Number.isFinite(levels[i]!))
      out.push({ time: grid.start + i * grid.step, level: levels[i]! });
  return out;
}

/** Symmetric weights about a center, as offsets in steps: `weights[m]` is at ±m. */
type Fir = number[];

function applyFir(grid: Grid, weights: Fir): Float64Array {
  const half = weights.length - 1;
  const x = grid.levels;
  const out = new Float64Array(x.length).fill(NaN);
  // How many values are missing before each index, so a window with a gap is skipped in one test.
  const missing = new Int32Array(x.length + 1);
  for (let i = 0; i < x.length; i++) missing[i + 1] = missing[i]! + (Number.isNaN(x[i]!) ? 1 : 0);
  for (let i = half; i + half < x.length; i++) {
    if (missing[i + half + 1]! - missing[i - half]!) continue;
    let sum = weights[0]! * x[i]!;
    for (let m = 1; m <= half; m++) sum += weights[m]! * (x[i - m]! + x[i + m]!);
    out[i] = sum;
  }
  return out;
}

const normalized = (weights: number[]): Fir => {
  const sum = weights[0]! + 2 * weights.slice(1).reduce((s, w) => s + w, 0);
  return weights.map((w) => w / sum);
};

/** Pugh's filter at another step: his 5-minute weights are samples of one curve, read along a line between them. */
function pugh(step: number): Fir {
  const at = (minutes: number) => {
    const x = minutes / 5;
    const i = Math.floor(x);
    if (i + 1 >= PUGH_5.length) return 0;
    return PUGH_5[i]! + (PUGH_5[i + 1]! - PUGH_5[i]!) * (x - i);
  };
  const half = Math.floor((54 * 5 * MINUTE) / step);
  return normalized(Array.from({ length: half + 1 }, (_, m) => at((m * step) / MINUTE)));
}

/** Godin's running means of n, n and n + 1 values, n the values in an hour (1972; Foreman 1978, §2.3). */
function godin(step: number): Fir {
  const n = Math.round(HOUR / step);
  const box = (k: number) => Array.from({ length: k }, () => 1 / k);
  // Two even means make an odd-length sequence, as does the odd mean.
  const seq = (w: number[], v: number[]) => {
    const out = new Array<number>(w.length + v.length - 1).fill(0);
    w.forEach((p, i) => v.forEach((q, j) => (out[i + j]! += p * q)));
    return out;
  };
  const [even, odd] = n % 2 ? [n + 1, n] : [n, n + 1];
  const all = seq(seq(box(even), box(even)), box(odd));
  return normalized(all.slice((all.length - 1) / 2));
}

/** The mean of the values within half an hour of a mark, the two at the ends at half weight. */
function hourMean(step: number): Fir {
  const half = Math.round(HOUR / step / 2);
  return normalized(Array.from({ length: half + 1 }, (_, m) => (m === half ? 0.5 : 1)));
}

/** A symmetric filter's response at `speed` degrees an hour. */
const firResponse = (weights: Fir, step: number) => (speed: number) => {
  const w = (speed * Math.PI) / 180 / (HOUR / step);
  return weights[0]! + 2 * weights.slice(1).reduce((s, x, m) => s + x * Math.cos((m + 1) * w), 0);
};

/** `levels` through the Butterworth low-pass, run by run, with each run's ends left out. */
function butter(grid: Grid, levels: ArrayLike<number> = grid.levels): Float64Array {
  const out = new Float64Array(levels.length).fill(NaN);
  const trim = Math.round(TRIM / grid.step);
  const flush = (from: number, to: number) => {
    if ((to - from) * grid.step < MIN_RUN) return;
    const run = Array.from({ length: to - from }, (_, k) => levels[from + k]!);
    const smooth = lowPass(run, BUTTER.order, BUTTER.cutoff_hours, grid.step / HOUR);
    for (let k = trim; k < smooth.length - trim; k++) out[from + k] = smooth[k]!;
  };
  let from = -1;
  for (let i = 0; i <= levels.length; i++) {
    const present = i < levels.length && Number.isFinite(levels[i]!);
    if (present && from < 0) from = i;
    if (!present && from >= 0) {
      flush(from, i);
      from = -1;
    }
  }
  return out;
}

/** The Butterworth's response at `speed`, measured on a cosine of that speed through the filter itself. */
function butterResponse(step: number): (speed: number) => number {
  const known = new Map<number, number>();
  return (speed) => {
    if (!known.has(speed)) {
      const n = Math.round((8 * DAY) / step);
      const w = (speed * Math.PI) / 180 / (HOUR / step);
      const wave = Array.from({ length: n }, (_, i) => Math.cos(w * (i - n / 2)));
      const smooth = lowPass(wave, BUTTER.order, BUTTER.cutoff_hours, step / HOUR);
      // The least-squares gain over the middle half.
      let [num, den] = [0, 0];
      for (let i = n / 4; i < (3 * n) / 4; i++) {
        num += smooth[i]! * wave[i]!;
        den += wave[i]! * wave[i]!;
      }
      known.set(speed, speed ? num / den : 1);
    }
    return known.get(speed)!;
  };
}

/**
 * For each mark `every` ms apart, the value nearest it within half that, at
 * its own time, the earlier of two equally near. A mark belongs to the window
 * that holds it, so one at or after `end` takes no value, as `readSeries`
 * reads an hour. `readSeries` differs only where a station has a rejected
 * epoch, and the extract refuses such a gauge.
 */
function nearest(samples: readonly Sample[], every: number, end = Infinity): Sample[] {
  const out = new Map<number, Sample>();
  for (const s of samples) {
    const mark = Math.floor(s.time / every + 0.5);
    if (mark * every >= end) continue;
    const held = out.get(mark);
    if (!held || Math.abs(s.time - mark * every) < Math.abs(held.time - mark * every))
      out.set(mark, s);
  }
  return [...out.values()];
}

/**
 * The mean of the values nearest each mark `every` ms apart, stamped at the
 * mean of their times, where the block holds half the values a whole one does.
 */
function blockMeans(samples: readonly Sample[], every: number, step: number): Sample[] {
  const whole = Math.max(1, Math.round(every / step));
  const blocks = new Map<number, { time: number; level: number; n: number }>();
  for (const s of samples) {
    const mark = Math.floor(s.time / every + 0.5);
    const b = blocks.get(mark) ?? { time: 0, level: 0, n: 0 };
    b.time += s.time;
    b.level += s.level;
    b.n++;
    blocks.set(mark, b);
  }
  return [...blocks.values()]
    .filter((b) => b.n >= whole / 2)
    .map((b) => ({ time: b.time / b.n, level: b.level / b.n }));
}

/** A whole block's response: the values' offsets from their mean time, as a mean of cosines. */
const blockResponse = (every: number, step: number, phase: number) => (speed: number) => {
  const offsets: number[] = [];
  for (let t = phase - step; t < every + step; t += step)
    if (Math.floor(t / every + 0.5) === 0 || Math.floor((t - every) / every + 0.5) === 0)
      offsets.push(((t + every / 2) % every) - every / 2);
  const unique = [...new Set(offsets)];
  const mean = unique.reduce((s, x) => s + x, 0) / unique.length;
  const w = (speed * Math.PI) / 180 / HOUR;
  return unique.reduce((s, x) => s + Math.cos(w * (x - mean)), 0) / unique.length;
};

interface Reduced {
  samples: Sample[];
  /** The response a constant's amplitude is divided by; none for a way that filters nothing. */
  response?: (speed: number) => number;
}

function reduce(way: Way, samples: readonly Sample[], step: number, phase: number): Reduced {
  // The window ends where its last value's year does.
  const end = Date.UTC(new Date(samples.at(-1)!.time).getUTCFullYear() + 1, 0, 1);
  switch (way) {
    case "hour":
      return { samples: samples.filter((s) => s.time % HOUR === 0) };
    case "nearest":
      return { samples: nearest(samples, HOUR, end) };
    case "pick30":
      return { samples: nearest(samples, HOUR / 2, end) };
    case "mean30":
      return {
        samples: blockMeans(samples, HOUR / 2, step),
        response: blockResponse(HOUR / 2, step, phase),
      };
    case "native":
      return step >= 5 * MINUTE
        ? { samples: [...samples] }
        : {
            samples: blockMeans(samples, 5 * MINUTE, step),
            response: blockResponse(5 * MINUTE, step, phase),
          };
    case "butter": {
      const grid = gridOf(samples, step, phase);
      return { samples: onTheHour(grid, butter(grid)), response: butterResponse(step) };
    }
    default: {
      const grid = gridOf(samples, step, phase);
      const weights = way === "pugh" ? pugh(step) : way === "godin" ? godin(step) : hourMean(step);
      return {
        samples: onTheHour(grid, applyFir(grid, weights)),
        response: firResponse(weights, step),
      };
    }
  }
}

const SPEED = new Map(LINES.map((c) => [c.name, c.speed]));

interface Constant {
  name: string;
  amplitude: number;
  phase: number;
  interval: number | null;
}

interface Score {
  /** Constituents in the set, and those a correction left out. */
  constants: Constant[];
  dropped: string[];
  hourly_rms: number;
  full_rms: number;
  /** The sum of squared full-rate residuals and their count, by 30-day block of the held-out year. */
  blocks: [number, number][];
  /** The predicted curve against `hour`'s at the year's values: RMS and largest difference, in meters. */
  curve: { rms: number; max: number } | null;
  turns: {
    matched: number;
    unmatched: number;
    time_mean: number;
    time_rms: number;
    height_mean: number;
    height_rms: number;
  };
}

interface Result {
  id: string;
  years: number;
  engine: string;
  method: number;
  /** The ways asked for, in the order of `WAYS`, and those of them the window was too short to fit. */
  requested: string[];
  unfit: string[];
  held_out: number;
  step: number;
  phase: number;
  /** The held-out year's values, and their RMS above twelve cycles a day once `native`'s tide is out. */
  held_values: number;
  fast_rms: number | null;
  noaa: Constant[] | null;
  ways: Record<
    string,
    {
      values: number;
      /** UTC hours of the window with a value fitted. */
      hours: number;
      kept: number;
      seconds: number;
      /** The process's peak memory when the fit ended, in MB: fits run in the order of `WAYS`. */
      peak_mb: number;
      score: Score;
      corrected?: Score;
    }
  >;
}

if (args.gauge) {
  const meta = metas.find((m) => m.id === args.gauge);
  const years = Number(args.years);
  if (!meta || meta.held_out - meta.first < years)
    throw new Error(`${args.gauge} has no ${years} years before a held-out year in the cache`);
  const read = (kind: "t" | "v") => readFileSync(seriesPath(meta.id, kind));
  const [tb, vb] = [read("t"), read("v")];
  const times = new Float64Array(tb.buffer, tb.byteOffset, tb.byteLength / 8);
  const levels = new Float32Array(vb.buffer, vb.byteOffset, vb.byteLength / 4);
  const between = (start: number, end: number): Sample[] => {
    const out: Sample[] = [];
    for (let i = 0; i < times.length; i++)
      if (times[i]! >= start && times[i]! < end) out.push({ time: times[i]!, level: levels[i]! });
    return out;
  };
  const held = between(yearSpan(meta.held_out).start, yearSpan(meta.held_out).end);
  const window = between(yearSpan(meta.held_out - years).start, yearSpan(meta.held_out).start);
  const { step, phase } = meta;

  // The held-out year, once for every way: its grid, its smoothed turns and its hours' edges.
  const heldGrid = gridOf(held, step, phase);
  const onHour = held.filter((s) => s.time % HOUR === 0);
  const hourly = onHour.length >= held.length / (2 * (HOUR / step)) ? onHour : nearest(held, HOUR);
  const minRange = gaugeMinRange(hourly);
  /** Turns of a series on the held-out grid, through the 2-hour low-pass, picked as the fit's scores pick hourly ones. */
  const turnsOf = (series: ArrayLike<number>): Turn[] => {
    const smooth = butter(heldGrid, series);
    const pseudo: Sample[] = [];
    for (let i = 0; i < smooth.length; i++)
      if (Number.isFinite(smooth[i]!)) pseudo.push({ time: i * HOUR, level: smooth[i]! });
    return pickTurns(pseudo, minRange).map((t) => ({
      ...t,
      time: heldGrid.start + (t.time / HOUR) * step,
    }));
  };
  const observedTurns = turnsOf(heldGrid.levels);

  const predicted = (constants: HarmonicConstituent[], at: readonly number[]): Float64Array => {
    const predictor = createTidePredictor(constants, {
      offset: false,
      nodeCorrections: NODE_CORRECTIONS,
    });
    return Float64Array.from(at, (t) => predictor.getWaterLevelAtTime({ time: new Date(t) }).level);
  };
  const heldTimes = held.map((s) => s.time);
  let reference: Float64Array | null = null;

  const score = (constants: Constant[], dropped: string[]): Score => {
    const curve = predicted(constants, heldTimes);
    const raw = held.map((s, i) => ({ time: s.time, level: s.level - curve[i]! }));
    // The slow part, from the hourly means of the residual: each hour's mean less what the Godin filter leaves of it.
    const fast = tidalResiduals([], raw);
    const sums = new Map<number, { sum: number; n: number }>();
    for (const r of raw) {
      const h = hourOf(r.time);
      const e = sums.get(h) ?? { sum: 0, n: 0 };
      e.sum += r.level;
      e.n++;
      sums.set(h, e);
    }
    const slow = (h: number) => {
      const f = fast.get(h);
      const m = sums.get(h);
      return f === undefined || !m ? undefined : m.sum / m.n - f;
    };
    const blocks = new Map<number, [number, number]>();
    let [sum, n] = [0, 0];
    for (const r of raw) {
      // Along the line between the two hours around the value, each the center of its values.
      const x = r.time / HOUR;
      const h = Math.floor(x);
      const [a, b] = [slow(h), slow(h + 1)];
      if (a === undefined || b === undefined) continue;
      const e = r.level - (a + (b - a) * (x - h));
      const block = Math.floor((r.time - yearSpan(meta.held_out).start) / BLOCK);
      const held = blocks.get(block) ?? [0, 0];
      blocks.set(block, [held[0] + e * e, held[1] + 1]);
      sum += e * e;
      n++;
    }
    // Turns of the prediction at the grid's marks, with the observed record's gaps, shifted to its mean.
    const marks = Array.from(heldGrid.levels, (_, i) => heldGrid.start + i * step);
    const tide = predicted(constants, marks);
    let [shift, count] = [0, 0];
    for (let i = 0; i < tide.length; i++)
      if (Number.isFinite(heldGrid.levels[i]!)) {
        shift += heldGrid.levels[i]! - tide[i]!;
        count++;
      }
    const shaped = Float64Array.from(tide, (x, i) =>
      Number.isFinite(heldGrid.levels[i]!) ? x + shift / count : NaN,
    );
    const turns = compareTurns(observedTurns, turnsOf(shaped));
    let difference: Score["curve"] = null;
    if (reference) {
      let [mean, square, max] = [0, 0, 0];
      for (let i = 0; i < curve.length; i++) mean += (curve[i]! - reference[i]!) / curve.length;
      for (let i = 0; i < curve.length; i++) {
        const d = curve[i]! - reference[i]! - mean;
        square += d * d;
        max = Math.max(max, Math.abs(d));
      }
      difference = { rms: Math.sqrt(square / curve.length), max };
    } else reference = curve;
    return {
      constants,
      dropped,
      hourly_rms: rmsOf(
        tidalResiduals(
          [],
          raw.filter((r) => r.time % HOUR === 0),
        ),
      ).rms,
      full_rms: Math.sqrt(sum / n),
      blocks: [...blocks].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
      curve: difference,
      turns: {
        matched: turns.matched,
        unmatched: turns.unmatched,
        time_mean: turns.timeMean,
        time_rms: turns.timeRms,
        height_mean: turns.heightMean,
        height_rms: turns.heightRms,
      },
    };
  };

  const result: Result = {
    id: meta.id,
    years,
    engine: engineVersion(),
    method: METHOD,
    requested: [],
    unfit: [],
    held_out: meta.held_out,
    step,
    phase,
    held_values: held.length,
    fast_rms: null,
    noaa: null,
    ways: {},
  };
  const chosen = (args.ways?.split(",") as Way[] | undefined) ?? [...WAYS];
  const unknown = chosen.filter((w) => !WAYS.includes(w));
  if (unknown.length) throw new Error(`no way is called ${unknown.join(", ")}`);
  result.requested = WAYS.filter((w) => chosen.includes(w));
  for (const way of WAYS.filter((w) => chosen.includes(w))) {
    const started = Date.now();
    const { samples, response } = reduce(way, window, step, phase);
    let fitted;
    try {
      fitted = fitSamples(samples);
    } catch (error) {
      if (!(error instanceof Unfit)) throw error;
      console.error(`${meta.id} ${way}: ${error.message}`);
      result.unfit.push(way);
      continue;
    }
    const seconds = (Date.now() - started) / 1000;
    const constants: Constant[] = fitted.constituents.map((c) => ({
      name: c.name,
      amplitude: c.amplitude,
      phase: c.phase,
      interval: c.amplitudeInterval ?? null,
    }));
    const entry: Result["ways"][string] = {
      values: samples.length,
      hours: new Set(samples.map((s) => Math.round(s.time / HOUR))).size,
      kept: constants.length,
      seconds,
      peak_mb: Math.round(process.resourceUsage().maxRSS / 1024),
      score: score(constants, []),
    };
    if (response) {
      const dropped: string[] = [];
      const corrected = constants.flatMap((c) => {
        const gain = response(SPEED.get(c.name) ?? 0);
        if (Math.abs(gain) < MIN_RESPONSE) {
          dropped.push(c.name);
          return [];
        }
        return [
          {
            ...c,
            amplitude: c.amplitude / Math.abs(gain),
            phase: gain < 0 ? (c.phase + 180) % 360 : c.phase,
            interval: c.interval === null ? null : c.interval / Math.abs(gain),
          },
        ];
      });
      entry.corrected = score(corrected, dropped);
    }
    result.ways[way] = entry;
    console.error(
      `${meta.id} ${way}: ${samples.length} values, ${constants.length} kept, ${seconds.toFixed(0)} s, full ${(entry.score.full_rms * 1000).toFixed(2)} mm`,
    );
  }

  // What the record holds above twelve cycles a day, once the best tide to hand is out.
  const best =
    result.ways.native?.corrected ?? result.ways.native?.score ?? result.ways.hour?.score;
  if (best) {
    const marks = Array.from(heldGrid.levels, (_, i) => heldGrid.start + i * step);
    const tide = predicted(best.constants, marks);
    const residual = Float64Array.from(heldGrid.levels, (x, i) => x - tide[i]!);
    const smooth = butter(heldGrid, residual);
    let [sum, n] = [0, 0];
    for (let i = 0; i < smooth.length; i++)
      if (Number.isFinite(smooth[i]!)) {
        sum += (residual[i]! - smooth[i]!) ** 2;
        n++;
      }
    result.fast_rms = n ? Math.sqrt(sum / n) : null;
  }
  // A gauge with no tide, as on a lake, has no constants from NOAA.
  if (meta.id.startsWith("coops/"))
    try {
      result.noaa = noaaConstants(
        meta.id,
        await harmonicConstants(meta.id.split("/")[1]!),
      ).constants.map((c) => ({ ...c, interval: null }));
    } catch (error) {
      // Only at a gauge in the set for having no tide: anywhere else a failed request would leave a tidal gauge out of the comparison.
      if (!GAUGES[meta.id]?.includes("no tide")) throw error;
      console.error(`${meta.id}: NOAA publishes no constants`);
    }

  await mkdir(`${args.cache}/results`, { recursive: true });
  await put(resultPath(meta.id, years), JSON.stringify(result));
  process.exit(0);
}

if (args.report) {
  const { report } = await import("./fit-sampling-report.ts");
  report(args.cache, GAUGES);
}
