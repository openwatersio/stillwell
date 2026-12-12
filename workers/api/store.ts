// What the levels Worker reads: the live window from D1 and everything older
// from the store's Parquet files on R2 (README.md).

import { decompress } from "fzstd";
import {
  type AsyncBuffer,
  parquetMetadataAsync,
  parquetReadObjects,
  type ParquetRow,
} from "hyparquet";
import { buildCatalog, type Catalog, type CatalogStation } from "../../src/api/catalog.ts";
import type { EpochSpan, LevelsData } from "../../src/api/handler.ts";
import { MAX_VALUES, stepSampler, type StoredLevel, TooManyValues } from "../../src/api/levels.ts";
import { Flag } from "../../src/schema.ts";
import { offsetRows, type OffsetStation } from "../../src/offsets.ts";
import { seriesPath, stationsPath } from "../../src/store/paths.ts";
import { retryRewrite } from "../../src/store/rewrite.ts";

/** The parts of a D1 binding the Worker uses. */
export interface D1 {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T>(): Promise<{ results: T[] }>;
      first<T>(): Promise<T | null>;
    };
  };
}

/** The parts of an R2 binding the Worker uses. */
export interface Bucket {
  head?(key: string): Promise<{ etag: string } | null>;
  get(
    key: string,
    options?: {
      range?: { offset: number; length: number } | { suffix: number };
      onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string };
    },
  ): Promise<{
    size: number;
    etag: string;
    body?: ReadableStream<Uint8Array>;
    arrayBuffer?(): Promise<ArrayBuffer>;
  } | null>;
}

const DAY = 86_400_000;
/** How many UTC days D1 holds: today and the 7 before. */
const LIVE_DAYS = 8;
/** How much of a file's end the first read takes: the footer, and the whole of most year files. */
const TAIL_BYTES = 1 << 20;
/**
 * How often a year file rewritten while it's read is read in all, and how much longer each wait before the next try
 * is. R2 has the new file as soon as it refuses the old one, so the waits only get past rewrites in quick succession,
 * and a request that someone is waiting on gives up soon.
 */
const TRIES = 3;
const WAIT_MS = 250;

// The store writes zstd (src/store/parquet.ts, copyOut); fzstd is pure JavaScript, which a Worker can run.
const compressors = {
  ZSTD: (input: Uint8Array, length: number) => decompress(input, new Uint8Array(length)),
};
// Times as epoch ms, which take less memory than Dates.
const parsers = {
  timestampFromMilliseconds: (ms: bigint) => Number(ms),
  timestampFromMicroseconds: (us: bigint) => Number(us / 1000n),
  timestampFromNanoseconds: (ns: bigint) => Number(ns / 1_000_000n),
};

/**
 * An R2 object as a file the Parquet reader reads in ranges, or null when
 * it doesn't exist: one read of its last megabyte, then one per range before
 * that, so a year file larger than a Worker's memory still reads. Each later
 * range is read only from the version the first read found, so a file
 * the store rewrites meanwhile fails the read rather than mix two versions.
 */
export async function r2File(
  bucket: Bucket,
  key: string,
  check?: () => void,
): Promise<AsyncBuffer | null> {
  // The catalogue or a sibling query can retire this read while R2 answers.
  function checkReply(reply: Awaited<ReturnType<Bucket["get"]>>) {
    try {
      check?.();
    } catch (error) {
      if (reply?.body && !reply.body.locked) void reply.body.cancel().catch(() => {});
      throw error;
    }
  }
  check?.();
  const tail = await bucket.get(key, { range: { suffix: TAIL_BYTES } });
  checkReply(tail);
  if (!tail?.arrayBuffer) return null;
  const end = await tail.arrayBuffer();
  check?.();
  const from = tail.size - end.byteLength;
  return {
    byteLength: tail.size,
    async slice(start, stop = tail.size) {
      check?.();
      if (start >= from) return end.slice(start - from, stop - from);
      const part = await bucket.get(key, {
        range: { offset: start, length: stop - start },
        onlyIf: { etagMatches: tail.etag },
      });
      checkReply(part);
      if (!part) throw new Error(`${key} is gone`);
      // R2 answers a failed condition with the object's metadata and no body.
      if (!part.arrayBuffer) throw new Error(`${key} changed while it was read`);
      const bytes = await part.arrayBuffer();
      check?.();
      return bytes;
    },
  };
}

/** Columns a file may lack, which then read as absent. Every other column asked for must be there. */
const OPTIONAL_COLUMNS = ["official_chart_datum_offset_m", "received"];

/**
 * Each row of a Parquet file, one row group at a time, which holds the
 * reader's memory to one group's: the whole station list at once takes over
 * 128 MB. `groups` picks the row groups to read from their columns'
 * statistics and their number of rows.
 */
async function eachRow(
  file: AsyncBuffer,
  columns: string[],
  each: (row: ParquetRow) => void,
  groups: (
    columns: Record<string, { min?: unknown; max?: unknown }>,
    rows: number,
  ) => boolean = () => true,
): Promise<number> {
  const metadata = await parquetMetadataAsync(file);
  // A file written before a column was added reads without it, so a deploy ahead of the publish
  // that adds the column, or a publish from an earlier build, still gives a catalog.
  const names = new Set(metadata.schema.map((e) => e.name));
  columns = columns.filter((c) => names.has(c) || !OPTIONAL_COLUMNS.includes(c));
  let rowStart = 0;
  for (const group of metadata.row_groups) {
    const rowEnd = rowStart + Number(group.num_rows);
    const stats = Object.fromEntries(
      group.columns.map((c) => [
        c.meta_data?.path_in_schema[0] ?? "",
        { min: c.meta_data?.statistics?.min_value, max: c.meta_data?.statistics?.max_value },
      ]),
    );
    if (groups(stats, rowEnd - rowStart))
      for (const row of await parquetReadObjects({
        file,
        metadata,
        columns,
        compressors,
        parsers,
        rowStart,
        rowEnd,
      }))
        each(row);
    rowStart = rowEnd;
  }
  return Number(metadata.num_rows);
}

const STATION_COLUMNS = [
  "id",
  "source",
  "name",
  "lat",
  "lon",
  "country_code",
  "kind",
  "status",
  "live",
  "first",
  "last",
  "preferred",
  "same_as",
  "datum",
  "datums",
  "datums_source",
  "chart_datum",
  "official_chart_datum_offset_m",
  "frame",
  "commercial_use",
  "attribution",
  "datums_attribution",
  "tide_station",
  "min_interval_s",
  "interval_s",
  "products",
  "epochs",
];

export type VersionedCatalog = Catalog & { etag: string };

// In workerd an aborted pipe may still be waiting for the next chunk.
// Cancel the reader itself so that a stalled transfer releases its slot.
async function readStationBody(
  body: ReadableStream<Uint8Array>,
  size: number,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== size) throw new Error("incomplete stations.parquet");
    return bytes.buffer;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/**
 * A publish can stop between offsets.parquet and stations.parquet. Take each
 * station and its offsets from the same row, with the publisher's offsetRows.
 * The ETag belongs to the very object these rows came from.
 */
export async function loadCatalog(
  bucket: Bucket,
  previous?: VersionedCatalog | null,
  reload?: {
    signal: AbortSignal;
    observed(etag: string | null): void;
    body(readBody: () => Promise<ArrayBuffer>): Promise<ArrayBuffer>;
    check(): void;
  },
): Promise<VersionedCatalog> {
  const object = await bucket.get(
    stationsPath(""),
    previous ? { onlyIf: { etagDoesNotMatch: previous.etag } } : undefined,
  );
  let file: ArrayBuffer;
  try {
    // Even a late reply can confirm a withdrawal. A thrown read cannot.
    reload?.observed(object?.etag ?? null);
    // An unchanged object has metadata alone when the condition fails.
    if (previous && previous.etag === object?.etag) return previous;
    if (!object?.arrayBuffer) throw new Error("no stations.parquet in the store");
    // A timed-out GET can still return an object. Only the current attempt
    // may start a transfer. Cancel a streaming body when its budget expires.
    reload?.check();
    file = reload
      ? await reload.body(() =>
          object.body
            ? readStationBody(object.body, object.size, reload.signal)
            : object.arrayBuffer!(),
        )
      : await object.arrayBuffer();
    reload?.check();
  } catch (error) {
    // A late reply can be discarded before a reader ever takes the stream.
    if (object?.body && !object.body.locked) void object.body.cancel().catch(() => {});
    throw error;
  }
  type Epoch = OffsetStation["epochs"][number] & {
    since: number | null;
    until: number | null;
  };
  const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
  // Whole seconds, as the API writes every other time.
  const seconds = (t: unknown) => iso((t as number | null) ?? null)?.replace(".000Z", "Z") ?? null;
  const catalog: Catalog = new Map();
  // Keep only the finished entries. On a reload, the previous list also has to fit in memory.
  const addStation = (s: ParquetRow) => {
    const list = s.epochs as Epoch[];
    if (
      !Array.isArray(list) ||
      !list.some((e) => e.state === "open") ||
      new Set(list.map((e) => e.id)).size !== list.length
    )
      throw new Error(`invalid epochs in stations.parquet for ${s.id}`);
    if (
      !s.datums ||
      !s.datums_source ||
      (s.official_chart_datum_offset_m != null &&
        !Number.isFinite(s.official_chart_datum_offset_m)) ||
      list.some((e) => !e.datums || (e.to_current !== null && !Number.isFinite(e.to_current))) ||
      [s.datums, ...list.map((e) => e.datums)].some((m) => !Object.values(m).every(Number.isFinite))
    )
      throw new Error(`invalid datum in stations.parquet for ${s.id}`);
    // Before chart zeros were stored in the map, the publisher added this
    // identity only to the bulk offsets. Preserve any explicit fitted value.
    if (s.datum && s.datum === s.chart_datum && !Object.hasOwn(s.datums, s.datum))
      s.datums[s.datum] = 0;
    if (s.chart_datum && !Object.hasOwn(s.datums, s.chart_datum))
      throw new Error(`missing chart datum in stations.parquet for ${s.id}`);
    const offsets = offsetRows(s as OffsetStation);
    buildCatalog(
      [
        {
          ...s,
          first: seconds(s.first),
          last: seconds(s.last),
          epoch_ids: list.map((e) => e.id),
          since: list.map((e) => iso(e.since)),
          until: list.map((e) => iso(e.until)),
          to_current: list.map((e) => e.to_current),
          state: list.map((e) => e.state),
        },
      ],
      offsets,
      catalog,
    );
  };
  const expected = await eachRow(file, STATION_COLUMNS, addStation, () => {
    reload?.check();
    return true;
  });
  reload?.check();
  if (!catalog.size) throw new Error("no stations in stations.parquet");
  if (catalog.size !== expected)
    throw new Error("station count differs from stations.parquet footer");
  return Object.assign(catalog, { etag: object.etag });
}

/** One D1 `live` value: epoch, time, level, flag, source flag and received, times in epoch ms. */
type LiveValue = [number, number, number, number, number | null, number | null];

/** The UTC day of a time, as `live` keys it. */
function dayOf(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** The UTC day of a time as a number, which is quicker to look up than its date. */
function dayNumber(time: number): number {
  return Math.floor(time / DAY);
}

/** `levels`' values from D1's `live` for the last 8 days, and the year files on R2 for any time D1 doesn't hold. */
export function storeData(
  db: D1,
  bucket: Bucket,
  now: () => number = Date.now,
  check?: () => void,
): LevelsData {
  return {
    async readLevels(station, from, to, sampling) {
      // The values the request holds, and a year file's until the whole of it has been read.
      const collect = (room: number) => {
        const sampler = sampling && stepSampler(sampling.step, sampling.usable);
        const held: StoredLevel[] = [];
        return {
          add(v: StoredLevel) {
            if (sampler) return sampler.add(v);
            if (held.length >= room) throw new TooManyValues();
            held.push(v);
          },
          values: () => (sampler ? sampler.values() : held),
        };
      };
      const all = collect(MAX_VALUES.held);
      const add = all.add;
      const first = dayOf(Math.max(from, now() - (LIVE_DAYS - 1) * DAY));
      const last = dayOf(to);
      const live =
        first <= last
          ? (
              await db
                .prepare("SELECT day, rows FROM live WHERE station = ? AND day >= ? AND day <= ?")
                .bind(station.id, first, last)
                .all<{ day: string; rows: string }>()
            ).results
          : [];
      // Each day D1 holds, from its first value on: before that, as on the day the poller started or came back from an
      // outage longer than its lookback, the year files have it.
      check?.();
      const heldFrom = new Map<number, number>();
      for (const { day, rows } of live) {
        const values = JSON.parse(rows) as LiveValue[];
        if (values.length) heldFrom.set(dayNumber(Date.parse(day)), values[0]![1]);
        for (const [epoch, time, level, flag, , received] of values)
          if (time >= from && time <= to) add({ epoch, time, level, flag, received });
      }
      // Only the times D1 doesn't hold, so it wins where both have a time.
      const missing = (t: number) => {
        const since = heldFrom.get(dayNumber(t));
        return since === undefined || t < since;
      };
      let firstMissing: number | undefined;
      let lastMissing: number | undefined;
      for (let day = dayNumber(from) * DAY; day <= to; day += DAY)
        if (missing(Math.max(day, from))) [firstMissing, lastMissing] = [firstMissing ?? day, day];
      if (firstMissing !== undefined) {
        const range = [Math.max(from, firstMissing), Math.min(to, lastMissing! + DAY - 1)] as const;
        // A sampler's picks from each file give the same picks as all of its values would.
        await readYears(
          bucket,
          station,
          ...range,
          missing,
          () => collect(MAX_VALUES.held - (sampling ? 0 : all.values().length)),
          add,
          check,
        );
      }
      return all.values().sort((a, b) => a.time - b.time);
    },

    async newest(station, epochs) {
      if (!epochs.length) return null;
      const { results } = await db
        .prepare("SELECT rows FROM live WHERE station = ? ORDER BY day DESC")
        .bind(station)
        .all<{ rows: string }>();
      check?.();
      for (const { rows } of results) {
        const values = JSON.parse(rows) as LiveValue[];
        for (let i = values.length - 1; i >= 0; i--) {
          const [epoch, time, , flag] = values[i]!;
          if (flag !== Flag.bad && within(epochs, epoch, time)) return time;
        }
      }
      return null;
    },

    async lastPass(source, group) {
      const row = await db
        .prepare(
          `SELECT max(finished) AS t FROM polls
           WHERE source = ? AND ok = 1
             AND (json_array_length(intervals) = 0 OR EXISTS (SELECT 1 FROM json_each(polls.intervals) WHERE value = ?))`,
        )
        .bind(source, group)
        .first<{ t: number | null }>();
      return row?.t ?? null;
    },
  };
}

function within(epochs: EpochSpan[], epoch: number, time: number): boolean {
  const e = epochs.find((e) => e.id === epoch);
  return !!e && (e.since === null || time >= e.since) && (e.until === null || time < e.until);
}

/**
 * Gives `add` the station's values from `from` to `to` in its year files,
 * at the times `keep` takes: each UTC year's file of each epoch whose span
 * meets the range, skipping row groups outside it. A file that doesn't exist
 * has none. Row groups of more than `MAX_VALUES.read` values in all throw
 * `TooManyValues` before they're read. A file rewritten while it's read is
 * read again from its end, and its values reach `add` only from a read that
 * finishes, collected in `part` until then.
 */
async function readYears(
  bucket: Bucket,
  station: CatalogStation,
  from: number,
  to: number,
  keep: (time: number) => boolean,
  part: () => { add(v: StoredLevel): void; values(): StoredLevel[] },
  add: (v: StoredLevel) => void,
  check?: () => void,
): Promise<void> {
  const sourceId = station.id.slice(station.source.length + 1);
  const files: { epoch: number; year: number }[] = [];
  for (const [epoch, span] of station.epochs) {
    if ((span.since !== null && to < span.since) || (span.until !== null && from >= span.until))
      continue;
    for (let year = new Date(from).getUTCFullYear(); year <= new Date(to).getUTCFullYear(); year++)
      files.push({ epoch, year });
  }
  let read = 0;
  // One file at a time, so only one is in memory.
  for (const { epoch, year } of files) {
    // The root is the bucket's, so the key is the path without its leading slash.
    const key = seriesPath("", "levels", station.source, sourceId, year, epoch);
    const done = await retryRewrite(
      async () => {
        const values = part();
        let rowsRead = read;
        const file = await r2File(bucket, key, check);
        if (file)
          await eachRow(
            file,
            ["time", "level_m", "flag", "received"],
            (r) => {
              if (r.time >= from && r.time <= to && keep(r.time))
                values.add({
                  epoch,
                  time: r.time,
                  level: r.level_m,
                  flag: r.flag,
                  received: r.received ?? null,
                });
            },
            ({ time }, rows) => {
              check?.();
              if (Number(time?.max) < from || Number(time?.min) > to) return false;
              if ((rowsRead += rows) > MAX_VALUES.read) throw new TooManyValues();
              return true;
            },
          );
        return { values: values.values(), rowsRead };
      },
      TRIES,
      WAIT_MS,
    );
    read = done.rowsRead;
    for (const v of done.values) add(v);
  }
}
