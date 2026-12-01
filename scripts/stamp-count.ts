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
 *   node scripts/stamp-count.ts --report dir                                  write docs/results/stamp-count.md
 *
 * A scan is resumable: a file already in a source's CSV isn't read again,
 * unless its read failed. The counts are of each file as it stood when read: a
 * year file rewritten since keeps its row. The report refuses CSVs that lack a
 * year file the years files list, or hold one that couldn't be read.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
    report: { type: "string" },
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
      SELECT f, floor((t + 1800000) / 3600000.0)::BIGINT AS r,
        min(abs(t - (floor((t + 1800000) / 3600000.0)::BIGINT) * 3600000)) AS d, count(*) AS c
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
  // Rows of files that couldn't be read leave the CSV, so this run reads them again.
  const kept = existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .slice(1)
        .filter((line) => line && line.split(",")[3] !== "error")
    : [];
  writeFileSync(path, `${[STAMP_COLUMNS.join(","), ...kept].join("\n")}\n`);
  const done = new Set(kept.map((line) => line.split(",").slice(0, 3).join(",")));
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
    memory_limit: "1GB",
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
      // A source that couldn't be scanned fails the run, and the report refuses its missing rows.
      console.error(`${source}: ${String(error)}`);
      process.exitCode = 1;
    }
  }
}

/** A year file loses hours where under this share of its hours have a value on the hour. */
const LOSS = 0.97;

if (args.report) {
  const dir = args.report;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const n = (x: number) => x.toLocaleString("en-US");
  const share = (a: number, b: number) =>
    b ? `${((100 * a) / b).toFixed(a / b < 0.1 ? 2 : 1)}%` : "";
  const lines: string[] = [
    "# Where values sit against the hour",
    "",
    `What a fit can read of each source's year files under each rule for the values it takes, counted by [\`scripts/stamp-count.ts\`](../../scripts/stamp-count.ts) from the \`time\` and \`flag\` columns of every year file of levels the store's years files list. A value counts where its flag is good or preliminary, which is more than a fit reads of a source that finalizes its values. Each value belongs to the UTC hour nearest it, and an hour counts as on the hour where its closest value is stamped on it. [The test of which values a fit reads](../fit-sampling-test.md) says what the counts are for.`,
    "",
    `A year file loses hours where under ${LOSS * 100}% of its hours with a value have one on the hour.`,
    "",
    "| Source | Year files | With values | None on the hour | Stations with none in any year | Losing hours | Hours with a value | On the hour | Not on it, within 10 minutes | Not on it, further |",
    "|---|---|---|---|---|---|---|---|---|---|",
  ];
  const total = {
    files: 0,
    valued: 0,
    none: 0,
    stations: 0,
    losing: 0,
    hours: 0,
    on: 0,
    near: 0,
    far: 0,
  };
  const worst: string[] = [];
  // Every source the store lists, each with every year file its years file lists.
  const instance = await DuckDBInstance.create(":memory:", { custom_user_agent: USER_AGENT });
  const db = await instance.connect();
  await db.run("INSTALL httpfs; LOAD httpfs;");
  const listed = (await (
    await fetch(`${STORE}/sources.json`, { headers: { "user-agent": USER_AGENT } })
  ).json()) as { id: string }[];
  for (const source of listed.map((s) => s.id).sort()) {
    const expected = await yearFiles(db, source);
    if (!expected.length) continue;
    if (!existsSync(`${dir}/${source}.csv`)) throw new Error(`${source} hasn't been scanned`);
    const read = readFileSync(`${dir}/${source}.csv`, "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => line.split(","));
    // Only the files the store lists now: a row of one it has since dropped is left out.
    const wanted = new Set(expected.map((f) => `${f.id},${f.epoch},${f.year}`));
    const rows = read.filter((r) => wanted.has(r.slice(0, 3).join(",")));
    const scanned = new Set(rows.map((r) => r.slice(0, 3).join(",")));
    const lacking = expected.filter((f) => !scanned.has(`${f.id},${f.epoch},${f.year}`));
    if (lacking.length)
      throw new Error(`${source}: ${lacking.length} year files haven't been scanned; scan again`);
    const failed = rows.filter((r) => r[3] === "error");
    if (failed.length)
      throw new Error(`${source}: ${failed.length} year files couldn't be read; scan again`);
    const counted = rows.map((r) => ({
      id: r[0]!,
      hours: Number(r[4]),
      on: Number(r[5]),
      within10: Number(r[8]),
    }));
    const valued = counted.filter((r) => r.hours > 0);
    const none = valued.filter((r) => r.on === 0);
    const byStation = Map.groupBy(valued, (r) => r.id);
    const stations = [...byStation].filter(([, files]) => files.every((r) => r.on === 0));
    const losing = valued.filter((r) => r.on > 0 && r.on < LOSS * r.hours);
    const row = {
      files: counted.length,
      valued: valued.length,
      none: none.length,
      stations: stations.length,
      losing: losing.length,
      hours: sum(valued.map((r) => r.hours)),
      on: sum(valued.map((r) => r.on)),
      near: sum(valued.map((r) => r.within10 - r.on)),
      far: sum(valued.map((r) => r.hours - r.within10)),
    };
    for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += row[key];
    lines.push(
      `| \`${source}\` | ${n(row.files)} | ${n(row.valued)} | ${n(row.none)} | ${n(row.stations)} of ${n(byStation.size)} | ${n(row.losing)} | ${n(row.hours)} | ${share(row.on, row.hours)} | ${share(row.near, row.hours)} | ${share(row.far, row.hours)} |`,
    );
    if (stations.length)
      worst.push(
        `- \`${source}\`: ${stations
          .slice(0, 12)
          .map(([id]) => `\`${id}\``)
          .join(", ")}${stations.length > 12 ? ` and ${stations.length - 12} more` : ""}`,
      );
  }
  lines.push(
    `| All | ${n(total.files)} | ${n(total.valued)} | ${n(total.none)} | ${n(total.stations)} | ${n(total.losing)} | ${n(total.hours)} | ${share(total.on, total.hours)} | ${share(total.near, total.hours)} | ${share(total.far, total.hours)} |`,
    "",
    "## Stations with no value on the hour",
    "",
    ...worst,
  );
  writeFileSync("docs/results/stamp-count.md", `${lines.join("\n")}\n`);
  console.log("wrote docs/results/stamp-count.md");
}
