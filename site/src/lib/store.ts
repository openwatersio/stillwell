// Build-time reads of the store, through DuckDB in Node. Pages render from these once per build.
import { DuckDBInstance } from "@duckdb/node-api";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { PUBLIC_STORE, STORE, url, USER_AGENT } from "./paths";
import { retryRewrite } from "../../../src/store/rewrite.ts";

const connection = await (
  await DuckDBInstance.create(":memory:", { custom_user_agent: USER_AGENT })
).connect();
await connection.run("SET TimeZone = 'UTC'");

type Row = Record<string, any>;

/** Rows as JavaScript values: Dates for times, BigInts for 64-bit integers. */
export async function rows(sql: string): Promise<Row[]> {
  return retryRewrite(async () => (await connection.runAndReadAll(sql)).getRowObjectsJS() as Row[]);
}

/**
 * A query's result as DuckDB itself prints each value, for showing it beside its SQL. Statements before
 * the last one (SET, SET VARIABLE) run first, as they would in the CLI.
 */
export function table(sql: string, limit = 50): Promise<Table> {
  if (!import.meta.env.DEV) return runTable(sql, limit);
  const key = createHash("sha256").update(`${limit}\n${sql}`).digest("hex").slice(0, 16);
  const hit = tableCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = cachedTable(key, sql, limit).catch((error) => {
    // A failure isn't kept, so fixing the query, or the cause, and saving runs it again.
    tableCache.delete(key);
    throw error;
  });
  tableCache.set(key, { at: Date.now(), result });
  return result;
}

type Table = { columns: string[]; types: string[]; rows: string[][] };

// In dev only, so saving a page doesn't run its queries against the store again; a build always runs them,
// so it still fails where one breaks. Results keep for a day, in memory and on disk; delete site/.cache/queries
// and restart the dev server to rerun them sooner.
const tableCache = new Map<string, { at: number; result: Promise<Table> }>();
const CACHE_DIR = ".cache/queries";
const CACHE_MS = 86_400_000;

async function cachedTable(key: string, sql: string, limit: number): Promise<Table> {
  const file = `${CACHE_DIR}/${key}.json`;
  const fresh = await stat(file).then(
    (s) => Date.now() - s.mtimeMs < CACHE_MS,
    () => false,
  );
  // A file that can't be read or parsed, such as one deleted since, is a miss rather than an error.
  if (fresh) {
    const cached = await readFile(file, "utf8")
      .then((text) => JSON.parse(text) as Table)
      .catch(() => undefined);
    if (cached) return cached;
  }
  const result = await runTable(sql, limit);
  await mkdir(CACHE_DIR, { recursive: true });
  // Written beside it and renamed, so a dev server stopped mid-write leaves no partial file.
  const partial = `${file}.${process.pid}.tmp`;
  await writeFile(partial, JSON.stringify(result));
  await rename(partial, file);
  return result;
}

// One query at a time on the shared connection, so one block's SET VARIABLE can't land between another's
// SET and its read.
let queue: Promise<unknown> = Promise.resolve();

function runTable(sql: string, limit: number): Promise<Table> {
  const run = queue.then(() => retryRewrite(() => readTable(sql, limit)));
  queue = run.catch(() => undefined);
  return run;
}

async function readTable(sql: string, limit: number): Promise<Table> {
  // The docs name the public store; a build that reads another reads it there.
  const statements = sql
    .replaceAll(PUBLIC_STORE, STORE)
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
  const last = statements.pop()!;
  for (const s of statements) await connection.run(s);
  const typed = await connection.runAndReadAll(`SELECT * FROM (${last}) LIMIT 0`);
  const reader = await connection.runAndReadAll(
    `SELECT COLUMNS(*)::VARCHAR FROM (${last}) LIMIT ${limit}`,
  );
  return {
    columns: reader.columnNames(),
    types: typed.columnTypes().map(String),
    rows: (reader.getRows() as (string | null)[][]).map((r) => r.map((v) => v ?? "NULL")),
  };
}

let stationsCache: Promise<Row[]> | undefined;

/** Every station, with nested fields as plain objects. Loaded once per build. */
export function stations(): Promise<Row[]> {
  stationsCache ??= rows(`
    SELECT * EXCLUDE (datums, datums_source, datums_epoch, datums_attribution, epochs, same_as, errata, products),
      to_json(datums)::VARCHAR AS datums, to_json(datums_source)::VARCHAR AS datums_source,
      to_json(datums_epoch)::VARCHAR AS datums_epoch, to_json(datums_attribution)::VARCHAR AS datums_attribution,
      to_json(epochs)::VARCHAR AS epochs, to_json(same_as)::VARCHAR AS same_as, to_json(errata)::VARCHAR AS errata,
      to_json(products)::VARCHAR AS products
    FROM '${url("stations.parquet")}'`).then((all) =>
    all.map((s) => {
      for (const k of ["datums", "datums_source", "datums_epoch"])
        s[k] = JSON.parse(s[k] ?? "null") ?? {};
      for (const k of ["datums_attribution", "epochs", "same_as", "errata", "products"])
        s[k] = JSON.parse(s[k] ?? "null") ?? [];
      // to_json writes times as "2005-01-01 00:00:00+00", which not every browser parses; pages get ISO 8601.
      for (const e of s.epochs)
        for (const k of ["since", "until", "seen", "reference_since"])
          if (e[k]) e[k] = new Date(e[k]).toISOString();
      return s;
    }),
  );
  return stationsCache;
}

let byIdCache: Promise<Map<string, Row>> | undefined;

/** Every station by its id, built once per build rather than once per page. */
export function stationsById(): Promise<Map<string, Row>> {
  byIdCache ??= stations().then((all) => new Map(all.map((s) => [s.id, s])));
  return byIdCache;
}

const yearsCache = new Map<string, Promise<Map<string, Row[]>>>();

/** A source's years list, by station id; empty for a source with no levels written yet, which has no file. */
export function years(source: string): Promise<Map<string, Row[]>> {
  if (!yearsCache.has(source))
    yearsCache.set(
      source,
      rows(`
        SELECT id, epoch, year, hours, good, interpolated, preliminary, suspect, bad
        FROM '${url(`${source}/years.parquet`)}' WHERE year IS NOT NULL ORDER BY id, epoch, year`).then(
        (all) => {
          const byId = new Map<string, Row[]>();
          for (const r of all) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
          return byId;
        },
        (error) => {
          if (/\b404\b/.test(String(error))) return new Map();
          throw error;
        },
      ),
    );
  return yearsCache.get(source)!;
}

const jsonCache = new Map<string, Promise<any>>();

/** A JSON file in the store, such as sources.json, errata.json or datapackage.json. */
export function json(path: string): Promise<any> {
  if (!jsonCache.has(path))
    jsonCache.set(
      path,
      fetch(url(path), { headers: { "User-Agent": USER_AGENT } }).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
      }),
    );
  return jsonCache.get(path)!;
}
