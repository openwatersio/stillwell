/**
 * Counts where each year file's values sit against the UTC hour, for the
 * question of which values a harmonic fit can read: how many hours of a year
 * hold a good or preliminary value, and how many of those have one on the
 * hour, within 1, 5, 10 or 15 minutes of it, or only further off.
 *
 * It reads the `time` and `flag` columns of every year file the years files
 * list, over HTTPS, and never writes to the store.
 *
 *   node scripts/stamp-count.ts --out dir [--sources a,b] [--concurrency 6]   scan into dir/<source>.csv
 *
 * A scan is resumable: a file already in a source's CSV isn't read again.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { USER_AGENT } from "../src/http.ts";

const STORE = "https://stillwell.openwaters.io";
/** Year files in one query. */
const BATCH = 40;
export const STAMP_COLUMNS = [
  "id",
  "epoch",
  "year",
  // Good or preliminary values, and the UTC hours (nearest to each value) that hold one.
  "usable",
  "hours",
  // Of those hours, the ones whose closest value is on the hour, and within 1, 5, 10 and 15 minutes of it.
  "on_hour",
  "within_1",
  "within_5",
  "within_10",
  "within_15",
  // The most common distance of an hour's closest value from the hour, in seconds, and the most common step between values.
  "mode_offset_s",
  "mode_step_s",
] as const;

const { values: args } = parseArgs({
  options: {
    out: { type: "string" },
    sources: { type: "string" },
    concurrency: { type: "string", default: "6" },
  },
});

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;

async function rows(db: DuckDBConnection, sql: string): Promise<unknown[][]> {
  return (await db.runAndReadAll(sql)).getRows() as unknown[][];
}

interface YearFile {
  id: string;
  epoch: number;
  year: number;
  url: string;
}

async function yearFiles(db: DuckDBConnection, source: string): Promise<YearFile[]> {
  const found = await rows(
    db,
    `SELECT id, epoch, year FROM read_parquet(${quote(`${STORE}/stations/years/${source}.parquet`)}) WHERE year IS NOT NULL AND epoch IS NOT NULL ORDER BY id, epoch, year`,
  );
  return found.map(([id, epoch, year]) => {
    const sourceId = String(id).slice(source.length + 1);
    const dir = `${STORE}/obs/${source}/${sourceId}${Number(epoch) === 1 ? "" : `/${epoch}`}`;
    return {
      id: String(id),
      epoch: Number(epoch),
      year: Number(year),
      url: `${dir}/${year}.parquet`,
    };
  });
}

/** One row of counts per file that has a usable value. */
function countSql(urls: string[]): string {
  return `
    WITH v AS (
      SELECT filename AS f, epoch_ms(time) AS t
      FROM read_parquet([${urls.map(quote).join(", ")}], filename = true, union_by_name = true)
      WHERE flag IN (0, 2) AND level_m IS NOT NULL AND NOT isnan(level_m)
    ), s AS (
      SELECT f, t, t - lag(t) OVER (PARTITION BY f ORDER BY t) AS step FROM v
    ), h AS (
      SELECT f, (t + 1800000) // 3600000 AS r,
        min(abs(t - ((t + 1800000) // 3600000) * 3600000)) AS d, count(*) AS c
      FROM v GROUP BY f, r
    ), steps AS (
      SELECT f, mode(step) AS step FROM s WHERE step > 0 GROUP BY f
    )
    SELECT h.f, sum(c), count(*), count(*) FILTER (d = 0), count(*) FILTER (d <= 60000),
      count(*) FILTER (d <= 300000), count(*) FILTER (d <= 600000), count(*) FILTER (d <= 900000),
      mode(d) / 1000, any_value(steps.step) / 1000
    FROM h LEFT JOIN steps ON steps.f = h.f GROUP BY h.f`;
}

async function scan(instance: DuckDBInstance, source: string, out: string, concurrency: number) {
  const setup = await instance.connect();
  const files = await yearFiles(setup, source);
  const path = `${out}/${source}.csv`;
  if (!existsSync(path)) appendFileSync(path, `${STAMP_COLUMNS.join(",")}\n`);
  const done = new Set(
    readFileSync(path, "utf8")
      .split("\n")
      .slice(1)
      .map((line) => line.split(",").slice(0, 3).join(",")),
  );
  const key = (f: YearFile) => `${f.id},${f.epoch},${f.year}`;
  const todo = files.filter((f) => !done.has(key(f)));
  console.log(`${source}: ${files.length} year files, ${todo.length} to read`);
  const batches: YearFile[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  let next = 0;
  let read = 0;
  const started = Date.now();
  const work = async () => {
    const db = await instance.connect();
    while (next < batches.length) {
      const batch = batches[next++]!;
      const counted = new Map<string, unknown[]>();
      const run = async (part: YearFile[]) => {
        for (const row of await rows(db, countSql(part.map((f) => f.url))))
          counted.set(String(row[0]), row.slice(1));
      };
      try {
        await run(batch);
      } catch {
        // One file that can't be read fails its batch: read each alone, and record what fails.
        for (const f of batch)
          try {
            await run([f]);
          } catch (error) {
            counted.set(f.url, ["error", String(error).replaceAll(/[\n,]/g, " ").slice(0, 120)]);
          }
      }
      // A file with no usable value has no row from the query, and is recorded with zeros.
      const lines = batch.map((f) => {
        const c = counted.get(f.url) ?? [0, 0, 0, 0, 0, 0, 0, "", ""];
        return `${key(f)},${c.map((x) => (x === null ? "" : String(x))).join(",")}`;
      });
      appendFileSync(path, `${lines.join("\n")}\n`);
      read += batch.length;
      if (next % 25 === 0) {
        const rate = read / ((Date.now() - started) / 1000);
        console.log(
          `${source}: ${read}/${todo.length}, ${rate.toFixed(1)} files/s, ${((todo.length - read) / rate / 60).toFixed(0)} min left`,
        );
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, work));
}

if (args.out) {
  mkdirSync(args.out, { recursive: true });
  const instance = await DuckDBInstance.create(":memory:", {
    threads: "4",
    memory_limit: "3GB",
    custom_user_agent: USER_AGENT,
  });
  const setup = await instance.connect();
  await setup.run("INSTALL httpfs; LOAD httpfs; SET http_retries = 5; SET http_keep_alive = true;");
  const listed = (await (
    await fetch(`${STORE}/sources.json`, { headers: { "user-agent": USER_AGENT } })
  ).json()) as { id: string }[];
  const sources = args.sources ? args.sources.split(",") : listed.map((s) => s.id);
  for (const source of sources) {
    try {
      await scan(instance, source, args.out, Number(args.concurrency));
    } catch (error) {
      console.error(`${source}: ${String(error)}`);
    }
  }
}
