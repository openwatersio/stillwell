// Copy steps: steps in the difference between two records of one gauge (a source and another agency's
// or GESLA's copy of it), which hold their offset to the millimeter when both are right, so a step of a
// centimeter shows. Exploratory, for docs/qc/fault-scan-benchmark.md.
//
//   node docs/qc/scripts/copy-steps.ts <dir> <a> <b> <year>[,<year>] [...]
//
// Reads <dir>/<source>/levels/<id>/1/<year>.parquet (epoch 1) for each record; prints each step cross-check's
// `steps` finds in the daily median of the differences at the instants both records hold (values the source
// passes, 12 or more a day), for windows of 10 and 30 days and minimum steps of 1, 2 and 5 cm.
import { DuckDBInstance } from "@duckdb/node-api";
import { existsSync } from "node:fs";
import { steps } from "../../../src/cross-check.ts";

const [dir, ...args] = process.argv.slice(2) as [string, ...string[]];
const db = await DuckDBInstance.create(":memory:", { memory_limit: "1GB", threads: "1" });
const con = await db.connect();
const H = 3_600_000;

// Values the source passes, keyed by their time in milliseconds: the known steps are erratum spans the store
// flags, so stored flags would hide them.
async function values(sid: string, years: number[]): Promise<Map<number, number>> {
  const [source, ...rest] = sid.split("/");
  const files = years
    .map((y) => `${dir}/${source}/levels/${rest.join("/")}/1/${y}.parquet`)
    .filter((f) => existsSync(f));
  if (!files.length) return new Map();
  const r = await con.runAndReadAll(
    `select epoch_ms(time)::double t, level_m::double from read_parquet([${files.map((f) => `'${f}'`).join(",")}], union_by_name = true) where coalesce(source_flag, flag) < 3 and level_m is not null`,
  );
  return new Map(r.getRows().map(([t, l]) => [t as number, l as number]));
}

const median = (v: number[]) => {
  const s = [...v].sort((p, q) => p - q);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

for (let k = 0; k + 2 < args.length; k += 3) {
  const [a, b, ys] = [args[k]!, args[k + 1]!, args[k + 2]!];
  const years = ys.split(",").map(Number);
  const [va, vb] = [await values(a, years), await values(b, years)];
  // Differences at the instants both records hold, never bin means: a 6-minute record's hourly mean lags an
  // hourly record's instant value by about half an hour, which in a large tide is tens of centimeters.
  const perDay = new Map<number, number[]>();
  for (const [t, x] of va) {
    const y = vb.get(t);
    if (y === undefined) continue;
    const d = Math.floor(t / 86_400_000);
    (perDay.get(d) ?? perDay.set(d, []).get(d)!).push(x - y);
  }
  const daily = new Map<number, number>();
  for (const [d, v] of perDay) if (v.length >= 12) daily.set(d, median(v));
  const found: string[] = [];
  for (const window of [10, 30])
    for (const minStep of [0.01, 0.02, 0.05])
      for (const s of steps(daily, { window, minStep, maxSpanDays: 4 * window }))
        found.push(
          `w${window} min${minStep * 100}cm ${new Date(s.day * 86_400_000).toISOString().slice(0, 10)} ${(s.size * 100).toFixed(1)}cm`,
        );
  console.log(
    `${a} − ${b} ${ys}: ${daily.size} days; ${found.length ? found.join("; ") : "no step"}`,
  );
}
