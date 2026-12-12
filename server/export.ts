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
import { exists, writeRecent, type StationObservation } from "../src/store/parquet.ts";
import { recentDayPath, stationListPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

/** Stations a page holds: a 1-minute station's day is 1,440 values, which the Worker parses within its 128 MB. */
const PAGE = 50;

const [source, days] = process.argv.slice(2);
if (!source || !days) throw new Error("usage: export.ts <source> <YYYY-MM-DD,...>");
// An empty daily file would prevent the first refresh from starting the list.
if (!(await exists(stationListPath(STORE, source)))) {
  console.error(`${source}: daily export waits for the station list`);
  process.exit(0);
}
const store = liveStore(process.env.STILLWELL_LIVE ?? "");
const dir = mkdtempSync(join(tmpdir(), "export-"));
try {
  for (const day of days.split(",")) {
    let values = 0;
    async function* pages(): AsyncIterable<StationObservation[]> {
      for (let after = ""; ;) {
        const page = await store.day(source!, day, after, PAGE);
        values += page.rows.length;
        if (page.rows.length) yield page.rows;
        if (!page.next) return;
        after = page.next;
      }
    }
    const local = join(dir, `${day}.parquet`);
    try {
      await writeRecent(local, pages());
      await store.put(recentDayPath("", source, day), readFileSync(local));
      // One line per completed upload, so even an interrupted export can report the days it wrote.
      console.log(day);
      console.error(`${source} ${day}: ${values ? `${values} values` : "no values"}`);
    } catch (error) {
      console.error(
        `${source} ${day}: export failed: ${error instanceof Error ? error.message : error}`,
      );
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
