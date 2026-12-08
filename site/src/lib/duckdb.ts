// DuckDB in the browser, served with the site rather than from a CDN. Only the query page loads it.
import * as duckdb from "@duckdb/duckdb-wasm";
import { queryData } from "./query-data";
import mvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import mvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import ehWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import ehWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";

// Arrow's Timestamp type; the store's times are TIMESTAMPTZ, which arrive as epoch milliseconds.
const TIMESTAMP = 10;
// Arrow's Date type, which arrives as epoch milliseconds too.
const DATE = 8;
// Arrow's Float type; precision 1 is single precision, the store's levels.
const FLOAT = 3;

let worker: Promise<duckdb.AsyncDuckDB> | undefined;
let connection: { file: string; sql: duckdb.AsyncDuckDBConnection } | undefined;
// The editor can start another query while one is running. Only one may use or replace the database.
let queue: Promise<unknown> = Promise.resolve();

/** A blob URL of a .wasm the build stored gzipped (gzipWasm in astro.config.mjs); dev serves it as it is. */
async function unzipped(url: string) {
  if (import.meta.env.DEV) return url;
  const response = await fetch(`${url}.gz`);
  if (!response.ok) throw new Error(`${url}.gz: HTTP ${response.status}`);
  const wasm = response.body!.pipeThrough(new DecompressionStream("gzip"));
  const blob = await new Response(wasm, { headers: { "Content-Type": "application/wasm" } }).blob();
  return URL.createObjectURL(blob);
}

function database() {
  return (worker ??= (async () => {
    const bundle = await duckdb.selectBundle({
      mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
      eh: { mainModule: ehWasm, mainWorker: ehWorker },
    });
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(bundle.mainWorker!));
    await db.instantiate(await unzipped(bundle.mainModule), bundle.pthreadWorker);
    return db;
  })());
}

async function connect(file: string) {
  if (connection?.file === file) return connection.sql;
  const data = await queryData(file);
  const db = await database();
  await connection?.sql.close();
  connection = undefined;
  await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
  const sql = await db.connect();
  try {
    await db.registerFileBuffer("catalogue.parquet", data.stations);
    if (data.observations) await db.registerFileBuffer("observations.parquet", data.observations);
    await sql.query("SET TimeZone = 'UTC'");
    const selected = data.allowed.map((id) => `'${id}'`).join(", ");
    await sql.query(`CREATE TABLE stations AS SELECT * FROM 'catalogue.parquet'
      WHERE ${selected ? `source IN (${selected})` : "false"}`);
    if (data.observations)
      await sql.query("CREATE TABLE observations AS SELECT * FROM 'observations.parquet'");
    await db.dropFiles();
    await sql.query("SET autoinstall_known_extensions = false");
    await sql.query("SET autoload_known_extensions = false");
    await sql.query("SET enable_external_access = false");
    await sql.query("SET lock_configuration = true");
    connection = { file, sql };
    return sql;
  } catch (error) {
    await sql.close();
    throw error;
  }
}

/** Run the editor's SQL only after trusted tables are loaded and external access is locked. */
export function query(sql: string, file: string) {
  const result = queue.then(async () => {
    const c = await connect(file);
    return {
      rows: rowsOf(await c.query(sql)),
      version: (await c.query("SELECT version() AS v")).toArray()[0]?.v,
    };
  });
  queue = result.catch(() => undefined);
  return result;
}

function rowsOf(
  table: Awaited<ReturnType<duckdb.AsyncDuckDBConnection["query"]>>,
): Record<string, any>[] {
  const times = table.schema.fields.filter((f) => f.type.typeId === TIMESTAMP).map((f) => f.name);
  const dates = table.schema.fields.filter((f) => f.type.typeId === DATE).map((f) => f.name);
  const singles = table.schema.fields
    .filter((f) => f.type.typeId === FLOAT && (f.type as any).precision === 1)
    .map((f) => f.name);
  return table.toArray().map((row) => {
    const o = row.toJSON();
    for (const k of times) if (o[k] != null) o[k] = new Date(Number(o[k]));
    for (const k of dates)
      if (o[k] != null) o[k] = new Date(Number(o[k])).toISOString().slice(0, 10);
    // A 32-bit level such as 1.68 widens to 1.6799999475479126; seven significant digits is what it stores.
    for (const k of singles) if (o[k] != null) o[k] = Number(o[k].toPrecision(7));
    return o;
  });
}
