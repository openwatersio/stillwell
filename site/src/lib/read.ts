// Reads of the store's Parquet files with hyparquet, in the browser and in the Worker: ranged requests, no DuckDB.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { decompress } from "fzstd";

// The store writes every file with ZSTD. fzstd decodes it in plain JavaScript, which a Worker can run; a Worker can't
// compile the WebAssembly that hyparquet-compressors builds for Snappy as it loads.
const compressors = { ZSTD: (input: Uint8Array) => decompress(input) };

type Row = Record<string, any>;

/** The columns a file has of those asked for: older files can lack an optional one, such as source_flag. */
const present = (metadata: Awaited<ReturnType<typeof parquetMetadataAsync>>, columns: string[]) => {
  const names = new Set(metadata.schema.map((e) => e.name));
  return columns.filter((c) => names.has(c));
};

/**
 * Whether `error` is a missing file, which reads as no rows. Not for a read pinned to a copy the caller saw with
 * `If-Match` (src/lib/live.ts): that file existed, so a 404 there fails the read rather than reading as empty.
 */
const missing = (error: unknown, requestInit?: RequestInit) =>
  String(error).includes("404") && !new Headers(requestInit?.headers).has("If-Match");

/** Some columns of a whole file, or [] when it doesn't exist. */
export async function readFile(
  url: string,
  columns: string[],
  requestInit?: RequestInit,
): Promise<Row[]> {
  try {
    const file = await asyncBufferFromUrl({ url, requestInit });
    const metadata = await parquetMetadataAsync(file);
    return await parquetReadObjects({
      file,
      metadata,
      columns: present(metadata, columns),
      compressors,
    });
  } catch (error) {
    if (missing(error, requestInit)) return [];
    throw error;
  }
}

/**
 * One station's rows from a file sorted by station, such as a daily file: only the row groups
 * whose station statistics can hold it are read.
 */
export const readStation = (url: string, station: string, columns: string[]) =>
  readStations(url, new Set([station]), columns);

/**
 * Some stations' rows from a file sorted by `key`, reading only the row groups whose statistics can hold one of them,
 * one group at a time. The Worker passes `requestInit` for its User-Agent.
 */
export async function readStations(
  url: string,
  stations: Set<string>,
  columns: string[],
  key = "station",
  requestInit?: RequestInit,
): Promise<Row[]> {
  let file;
  try {
    file = await asyncBufferFromUrl({ url, requestInit });
  } catch (error) {
    // A daily file may be missing before its first successful export.
    if (missing(error, requestInit)) return [];
    throw error;
  }
  const metadata = await parquetMetadataAsync(file);
  const out: Row[] = [];
  let start = 0;
  for (const group of metadata.row_groups) {
    const rows = Number(group.num_rows);
    const stats = group.columns.find((c) => c.meta_data?.path_in_schema[0] === key)?.meta_data
      ?.statistics;
    const min = stats?.min_value ?? stats?.min;
    const max = stats?.max_value ?? stats?.max;
    const holds = (id: string) =>
      min == null || max == null || (id >= String(min) && id <= String(max));
    if ([...stations].some(holds)) {
      const read = await parquetReadObjects({
        file,
        metadata,
        compressors,
        columns: present(metadata, [key, ...columns]),
        rowStart: start,
        rowEnd: start + rows,
      });
      for (const r of read) if (stations.has(r[key])) out.push(r);
    }
    start += rows;
  }
  return out;
}

/** The newest value in a file, from its footer's statistics alone. */
export async function latest(url: string, column = "time"): Promise<Date | undefined> {
  const metadata = await parquetMetadataAsync(await asyncBufferFromUrl({ url }));
  let newest: Date | undefined;
  for (const group of metadata.row_groups) {
    const stats = group.columns.find((c) => c.meta_data?.path_in_schema[0] === column)?.meta_data
      ?.statistics;
    const max = stats?.max_value ?? stats?.max;
    const time =
      max instanceof Date
        ? max
        : typeof max === "bigint"
          ? new Date(Number(max / 1000n))
          : undefined;
    if (time && (!newest || time > newest)) newest = time;
  }
  return newest;
}
