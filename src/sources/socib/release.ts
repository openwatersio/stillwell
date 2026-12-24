import { inflateSync } from "node:zlib";
import { Flag, type Observation } from "../../schema.ts";

/** Where a variable's compressed chunks lie in the file, in order: each one's byte offset and length. */
type Chunks = [offset: number, length: number][];

/** What a release file's HDF5 index says of the three variables read here, as h5py's `get_chunk_info` gives it. */
export interface Layout {
  rows: number;
  TIME: Chunks;
  SLEV: Chunks;
  SLEV_QC: Chunks;
}

/** A file's readings: UTC milliseconds, meters and SOCIB's flags. */
export interface Series {
  time: Float64Array;
  level: Float64Array;
  qc: Uint8Array;
}

const EPOCH = Date.UTC(1950, 0, 1);
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** netCDF's default fill for a double, which both files hold as this or its shorter `9.96921e+36`. */
const FILL = 9.9e36;

/** A variable's values, undoing HDF5's deflate and shuffle filters: shuffle stores every value's first byte, then every second byte. */
function inflate(file: Buffer, chunks: Chunks, rows: number, width: number): Uint8Array {
  const values = Buffer.concat(
    chunks.map(([offset, length]) => {
      const bytes = inflateSync(file.subarray(offset, offset + length));
      if (width === 1) return bytes;
      const out = Buffer.allocUnsafe(bytes.length);
      const n = bytes.length / width;
      for (let b = 0; b < width; b++)
        for (let i = 0; i < n; i++) out[i * width + b] = bytes[b * n + i]!;
      return out;
    }),
  );
  if (values.length < rows * width)
    throw new Error(`SOCIB's release holds ${values.length / width} rows, not ${rows}`);
  // The last chunk is padded to its full size.
  return values.subarray(0, rows * width);
}

const doubles = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return Float64Array.from({ length: bytes.length / 8 }, (_, i) => view.getFloat64(i * 8, true));
};

/** `series`, or throws where its times aren't whole minutes in order, which `observed` searches them by, or its columns differ in length. */
export function whole<T extends Series>(series: T): T {
  const { time, level, qc } = series;
  if (level.length !== time.length || qc.length !== time.length)
    throw new Error(
      `SOCIB's file has ${time.length} times, ${level.length} levels and ${qc.length} flags`,
    );
  time.forEach((t, i) => {
    // A NaN's remainder is NaN, so it fails here too.
    if (t % MINUTE_MS !== 0) throw new Error(`SOCIB's time ${t} isn't a whole minute`);
    if (i && t <= time[i - 1]!)
      throw new Error(`SOCIB's times are out of order at ${new Date(t).toISOString()}`);
  });
  return series;
}

/** A release file's series. The layout stands only for the file whose checksum it was read from. */
export function readRelease(file: Buffer, { rows, TIME, SLEV, SLEV_QC }: Layout): Series {
  return whole({
    // A day's fraction in a double is short of whole milliseconds by less than a microsecond.
    time: doubles(inflate(file, TIME, rows, 8)).map((day) => EPOCH + Math.round(day * DAY_MS)),
    level: doubles(inflate(file, SLEV, rows, 8)),
    qc: inflate(file, SLEV_QC, rows, 1),
  });
}

/** SOCIB's flags on the store's scale. 6 is a spike in the monthly files' own convention; the release, in Copernicus Marine's, never holds it. */
const FLAGS = new Map<number, Flag | null>([
  [0, Flag.preliminary],
  [1, Flag.good],
  [2, Flag.good],
  [3, Flag.suspect],
  [4, Flag.bad],
  [6, Flag.bad],
  [9, null],
]);

/** The index of the first time at or after `at`. */
function firstAt(time: Float64Array, at: number): number {
  let [low, high] = [0, time.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (time[mid]! < at) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** The levels over [start, end) of a series `whole` has passed. A fill is a gap whatever its flag (erratum `socib-missing-flagged-good`). */
export function observed(
  { time, level, qc }: Series,
  start = -Infinity,
  end = Infinity,
): Observation[] {
  const out: Observation[] = [];
  for (let i = firstAt(time, start); i < time.length && time[i]! < end; i++) {
    const flag = FLAGS.get(qc[i]!);
    if (flag === undefined) throw new Error(`SOCIB's file has the flag ${qc[i]}`);
    if (flag === null || !(Math.abs(level[i]!) < FILL)) continue;
    out.push({ time: time[i]!, level: level[i]!, flag });
  }
  return out;
}
