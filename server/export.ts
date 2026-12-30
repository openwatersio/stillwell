/**
 * Writes one source's daily files, `<source>/recent/<YYYY-MM-DD>.parquet`, from the live store, run by
 * server/ingest.ts in a process of its own so a large day's file doesn't hold the poller's memory
 * (workers/live/README.md, The daily files).
 *
 *   node server/export.ts <source> <YYYY-MM-DD,...>
 *
 * Once a source's list exists, a day with no values writes an empty file, so values the live store no longer holds, as after a withholding,
 * leave the day's file too.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveStore } from "../src/realtime/live.ts";
import { sourceOf } from "../src/sources/index.ts";
import { withheldReason } from "../src/withhold.ts";
import { liveDay } from "../workers/live/types.ts";
import { exists, limitDuckDb, writeRecent, type StationObservation } from "../src/store/parquet.ts";
import { FOLD_DAYS, recentDayPath, stationListPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

/** Stations a page holds: a 1-minute station's day is 1,440 values, which the Worker parses within its 128 MB. */
const PAGE = 50;

const [source, days] = process.argv.slice(2);
if (!source || !days) throw new Error("usage: export.ts <source> <YYYY-MM-DD,...>");
const adapter = sourceOf(source);
const dates = days.split(",");
for (const day of dates)
  if (!liveDay(day, Date.now())) throw new Error(`${day} outside the live window`);
const store = liveStore(process.env.STILLWELL_LIVE ?? "");
const dir = mkdtempSync(join(tmpdir(), "export-"));
try {
  // A remote station-list check already opens DuckDB. Its default spill
  // directory is relative to the working directory and ignores TMPDIR.
  limitDuckDb({ temp_directory: join(dir, "spill") });
  // An empty daily file would prevent the first refresh from starting the list.
  if (!(await exists(stationListPath(STORE, source)))) {
    console.error(`${source}: daily export waits for the station list`);
  } else
    for (const day of dates) {
      let values = 0;
      async function* pages(): AsyncIterable<StationObservation[]> {
        for (let after = ""; ;) {
          const page = await store.day(source!, day, after, PAGE);
          // The poller's cleanup may still be in progress when we read this page.
          const allowed = page.rows.filter((row) => !withheldReason(adapter, row.station));
          values += allowed.length;
          if (allowed.length) yield allowed;
          if (!page.next) return;
          after = page.next;
        }
      }
      const local = join(dir, `${day}.parquet`);
      try {
        await writeRecent(local, pages());
        const uploaded = await store.put(recentDayPath("", source, day), readFileSync(local));
        // The last scheduled fold can start while the upload is in flight.
        if (
          Math.max(Date.now(), uploaded ?? 0) >=
          Date.parse(day) + FOLD_DAYS * 86_400_000 + 40 * 60_000
        )
          console.error(
            `${source} ${day}: export may have missed its last routine fold, check the next Compact daily run for gaps that need review`,
          );
        // One line per completed upload, so even an interrupted export can report the days it wrote.
        console.log(day);
        console.error(`${source} ${day}: ${values ? `${values} values` : "no values"}`);
      } catch (error) {
        console.error(
          `${source} ${day}: export failed: ${error instanceof Error ? error.message : error}`,
        );
        process.exitCode = 1;
        // One timed-out request can already hold a poll slot for five minutes.
        // Leave this and the remaining days for the next run.
        if (error instanceof Error && error.name === "TimeoutError") break;
      }
    }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
