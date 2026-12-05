// The station page's reads of the store, made per request in the Worker. stations.parquet takes about 460 MB once
// parsed, more than a Worker's 128 MB, so a page reads only the row groups holding the stations it shows.
import { readHarmonicFit } from "./harmonic-fit.ts";
import { readFile, readStations } from "./read.ts";
import { url, USER_AGENT } from "./paths.ts";
import { retryRewrite } from "../../../src/store/rewrite.ts";

type Row = Record<string, any>;

const init = { headers: { "User-Agent": USER_AGENT } };

// What the station page shows of its own station and of linked ones.
const STATION = [
  "id",
  "source",
  "name",
  "lat",
  "lon",
  "country_code",
  "kind",
  "interval_s",
  "datum",
  "datums",
  "datums_source",
  "datums_epoch",
  "datums_attribution",
  "chart_datum",
  "official_chart_datum_offset_m",
  "products",
  "first",
  "last",
  "missing_years",
  "license",
  "commercial_use",
  "attribution",
  "tide_station",
  "same_as",
  "preferred",
  "errata",
  "status",
  "live",
  "source_qc_start",
  "source_qc_start_inferred",
  "tidal",
  "tide_m",
  "source_url",
  "epochs",
];
const YEARS = ["epoch", "year", "hours", "good", "interpolated", "preliminary", "suspect", "bad"];

/** A station's row as the build's DuckDB reads give it: dates as text, and {} or [] where a field is null. */
function normalize(s: Row): Row {
  const day = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : d);
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d);
  for (const k of ["datums", "datums_source", "datums_epoch"]) s[k] ??= {};
  for (const k of ["datums_attribution", "epochs", "same_as", "errata", "products"]) s[k] ??= [];
  for (const e of Object.values<Row>(s.datums_epoch)) {
    e.start = day(e.start);
    e.end = day(e.end);
  }
  for (const e of s.epochs)
    for (const k of ["since", "until", "seen", "reference_since"]) e[k] = iso(e[k]);
  return s;
}

/**
 * A read of a store file pinned to the copy its first request sees: every request after carries that copy's ETag in
 * If-Match, so a file the store replaces mid-read fails with 412 and the read starts over on the new one, as the
 * build's DuckDB reads do (src/store/rewrite.ts). Undefined when the file doesn't exist.
 */
function pinned<T>(
  path: string,
  read: (requestInit: RequestInit) => Promise<T>,
): Promise<T | undefined> {
  return retryRewrite(
    async () => {
      const head = await fetch(url(path), { method: "HEAD", headers: init.headers });
      if (head.status === 404) return undefined;
      if (!head.ok) throw new Error(`${path}: HTTP ${head.status}`);
      const etag = head.headers.get("ETag");
      if (!etag) throw new Error(`${path}: no ETag to pin the read to`);
      return read({ headers: { ...init.headers, "If-Match": etag } });
    },
    3,
    250,
  );
}

/** Stations' rows by id, without the ids the store doesn't list. */
export async function stationsById(ids: string[]): Promise<Map<string, Row>> {
  if (!ids.length) return new Map();
  const rows = await pinned("stations.parquet", (requestInit) =>
    readStations(url("stations.parquet"), new Set(ids), STATION, "id", requestInit),
  );
  if (!rows) throw new Error("stations.parquet: HTTP 404");
  return new Map(rows.map((r) => [r.id, normalize(r)]));
}

/** A station's row, or undefined for an id the store doesn't list. */
export const station = async (id: string) => (await stationsById([id])).get(id);

/** A station's years in the store, oldest first; empty for a source with no levels written yet, which has no file. */
export async function years(source: string, id: string): Promise<Row[]> {
  const path = `${source}/inventory.parquet`;
  const rows = await pinned(path, (requestInit) =>
    readStations(url(path), new Set([id]), YEARS, "id", requestInit),
  );
  return (rows ?? [])
    .filter((r) => r.year != null)
    .sort((a, b) => a.epoch - b.epoch || a.year - b.year);
}

// Kept for the life of the Worker's isolate, at most an hour. Both are small, and a stale copy only changes which
// station ids get links and which errata show. Only values are kept: a Worker request can't wait on I/O another
// request started.
const HOUR = 3600e3;
let ids: { at: number; value: Set<string> } | undefined;
const jsons = new Map<string, { at: number; value: any }>();

/** Every station id in the store, read from the id column alone. */
export async function stationIds(): Promise<Set<string>> {
  if (ids && Date.now() - ids.at < HOUR) return ids.value;
  const rows = await pinned("stations.parquet", (requestInit) =>
    readFile(url("stations.parquet"), ["id"], requestInit),
  );
  if (!rows) throw new Error("stations.parquet: HTTP 404");
  ids = { at: Date.now(), value: new Set(rows.map((r) => r.id)) };
  return ids.value;
}

/** A JSON file in the store, such as errata.json. */
export async function json(path: string): Promise<any> {
  const hit = jsons.get(path);
  if (hit && Date.now() - hit.at < HOUR) return hit.value;
  const r = await fetch(url(path), init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  const value = await r.json();
  jsons.set(path, { at: Date.now(), value });
  return value;
}

/** Optional fit data must not prevent a station's observations from rendering. */
export async function harmonicFit(s: Row) {
  return readHarmonicFit(
    s,
    async (path, columns) =>
      (await pinned(path, (requestInit) =>
        readStations(url(path), new Set([s.id]), columns, "id", requestInit),
      )) ?? [],
  );
}
