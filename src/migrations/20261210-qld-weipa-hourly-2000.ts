import type { Migration } from "../jobs/migrations.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";
import { readRows } from "../store/parquet.ts";
import { readYears } from "../store/years.ts";

const ID = "qld/number-2-beacon-weipa";
/** The file's first and last readings, 20 April and 8 May 2000 AEST, in UTC. */
const FIRST = Date.parse("2000-04-19T23:00:00Z");
const LAST = Date.parse("2000-05-08T03:00:00Z");
const READINGS = 437;

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);
const ms = (t: unknown) =>
  typeof t === "object" && t !== null && "micros" in t
    ? Number((t as { micros: bigint }).micros / 1000n)
    : Date.parse(String(t));

// The adapter left No 2 Beacon Weipa's hourly 2000 file out, so the backfill that read its years found 2000 empty.
export default {
  description: "Read No 2 Beacon Weipa's hourly 2000, its only file between its ten-minute years",
  touches: ["qld"],
  steps: [
    { ingest: "backfill qld number-2-beacon-weipa 2000 2001 --refetch" },
    { ingest: "compact qld --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: `${ID}'s 2000 holds the file's ${READINGS} readings on the hour, from 20 April to 8 May AEST, and isn't listed missing, while 1999 and 2001 still are`,
      async verify(store) {
        const years = await readYears(store, "qld");
        if (!years) throw new Error("qld has no years file");
        const row = [...years.values()].find((r) => r.id === ID && r.year === 2000);
        if (!row) throw new Error(`${ID} has no 2000 file`);
        const rows = await readRows(
          seriesPath(store, "levels", "qld", "number-2-beacon-weipa", 2000, row.epoch ?? 1),
        );
        const times = rows.map((r) => ms(r.time)).sort((a, b) => a - b);
        if (times.length !== READINGS)
          throw new Error(`${ID}'s 2000 holds ${times.length} readings, not ${READINGS}`);
        if (times[0] !== FIRST || times.at(-1) !== LAST)
          throw new Error(
            `${ID}'s 2000 runs ${new Date(times[0]!).toISOString()} to ${new Date(times.at(-1)!).toISOString()}`,
          );
        const off = times.find((t) => t % 3_600_000);
        if (off !== undefined)
          throw new Error(
            `${ID}'s 2000 has a reading off the hour, ${new Date(off).toISOString()}`,
          );
        const published = (await readRows(stationsPath(store))).find((r) => String(r.id) === ID);
        if (!published) throw new Error(`${ID} isn't in stations.parquet`);
        // 2000 is had now; 1999 and 2001, which no file holds, are still missing.
        const missing = published.missing_years == null ? null : list(published.missing_years);
        if (
          !missing ||
          missing.includes(2000) ||
          !missing.includes(1999) ||
          !missing.includes(2001)
        )
          throw new Error(`${ID} lists ${JSON.stringify(missing)} missing`);
      },
    },
  ],
} satisfies Migration;
