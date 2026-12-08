// DuckDB in the browser, served with the site rather than from a CDN. Only the query page loads it.
import * as duckdb from "@duckdb/duckdb-wasm";
import { queryDataPath, queryFile, querySources, queryVersion } from "./query-data";
import { queryWithRecovery } from "./query-recovery";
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

interface Connection {
  file: string;
  policy: string;
  versions: (string | null)[];
  sql: duckdb.AsyncDuckDBConnection;
}

interface Session {
  disposed?: boolean;
  worker?: Worker;
  database?: Promise<duckdb.AsyncDuckDB>;
  connection?: Connection;
}

let session: Session = {};
let queue: Promise<unknown> = Promise.resolve();
const CATALOGUE = "stations.parquet";

/** A blob URL of a .wasm the build stored gzipped (gzipWasm in astro.config.mjs); dev serves it as it is. */
async function unzipped(url: string) {
  if (import.meta.env.DEV) return url;
  const response = await fetch(`${url}.gz`);
  if (!response.ok) throw new Error(`${url}.gz: HTTP ${response.status}`);
  const wasm = response.body!.pipeThrough(new DecompressionStream("gzip"));
  const blob = await new Response(wasm, { headers: { "Content-Type": "application/wasm" } }).blob();
  return URL.createObjectURL(blob);
}

function database(current: Session) {
  return (current.database ??= (async () => {
    const bundle = await duckdb.selectBundle({
      mvp: { mainModule: mvpWasm, mainWorker: mvpWorker },
      eh: { mainModule: ehWasm, mainWorker: ehWorker },
    });
    if (current.disposed) throw new Error("The query was cancelled.");
    current.worker = new Worker(bundle.mainWorker!);
    const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), current.worker);
    const wasm = await unzipped(bundle.mainModule);
    try {
      await db.instantiate(wasm, bundle.pthreadWorker);
    } finally {
      if (!import.meta.env.DEV) URL.revokeObjectURL(wasm);
    }
    return db;
  })());
}

async function connect(current: Session, file: string, reload: boolean) {
  const allowed = await querySources();
  if (!allowed.length) throw new Error("The catalogue has no sources approved for browser SQL.");
  if (file) queryDataPath(file, allowed);
  const paths = file ? [CATALOGUE, file] : [CATALOGUE];
  const policy = allowed.join(",");
  const cached = current.connection;
  if (
    !reload &&
    cached?.file === file &&
    cached.policy === policy &&
    cached.versions.every(Boolean)
  ) {
    const versions = await Promise.all(paths.map(queryVersion));
    if (versions.every((version, index) => version === cached.versions[index])) return cached.sql;
  }

  const files = await Promise.all(paths.map(queryFile));
  const db = await database(current);
  await cached?.sql.close();
  current.connection = undefined;
  await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
  const sql = await db.connect();
  const [stations, observations] = files;
  await db.registerFileBuffer("catalogue.parquet", stations!.bytes);
  if (observations) await db.registerFileBuffer("observations.parquet", observations.bytes);
  await sql.query("SET TimeZone = 'UTC'");
  const selected = allowed.map((id) => `'${id}'`).join(", ");
  // Keep the published preference when it is available in the browser table.
  await sql.query(`CREATE TABLE stations AS
    SELECT * REPLACE (
      first_value(id) OVER (
        PARTITION BY coalesce(preferred, id)
        ORDER BY (preferred = id) DESC NULLS LAST,
          list_contains(products, 'levels') DESC, (status = 'active') DESC, last DESC NULLS LAST, id
      ) AS preferred
    )
    FROM 'catalogue.parquet'
    WHERE ${selected ? `source IN (${selected})` : "false"}`);
  if (observations)
    await sql.query("CREATE TABLE observations AS SELECT * FROM 'observations.parquet'");
  await db.dropFiles();
  await sql.query("SET autoinstall_known_extensions = false");
  await sql.query("SET autoload_known_extensions = false");
  await sql.query("SET enable_external_access = false");
  await sql.query("SET lock_configuration = true");
  current.connection = { file, policy, versions: files.map((entry) => entry.version), sql };
  return sql;
}

/** Run the editor's SQL only after trusted tables are loaded and external access is locked. */
export function query(sql: string, file: string, reload = false) {
  const result = queue.then(async () => {
    const current = session;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let reusable = false;
    let timedOut = false;
    try {
      return await Promise.race([
        (async () => {
          const c = await connect(current, file, reload);
          reusable = true;
          const table = await queryWithRecovery(c, sql, () => {
            reusable = false;
          });
          return {
            rows: rowsOf(table),
            version: (await c.query("SELECT version() AS v")).toArray()[0]?.v,
          };
        })(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            timedOut = true;
            reject(new Error("The query exceeded the one-minute limit."));
          }, 60_000);
        }),
      ]);
    } catch (error) {
      if (!reusable || timedOut) {
        session = {};
        current.disposed = true;
        current.worker?.terminate();
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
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
