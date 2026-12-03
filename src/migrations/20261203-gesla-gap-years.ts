import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { source } from "../sources/gesla/index.ts";
import { withoutWithheld } from "../refresh.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

// GESLA's gaps inside a record are accounted for once a backfill has asked for them, and `--skip-written`
// asks only for the years with no file. It ends at 2026, which can't be recorded while it's under way.
export default {
  description: "Stop listing GESLA's gaps inside a record as not accounted for",
  steps: [
    { ingest: "backfill gesla all 1800 2026 --skip-written", timeout: 360 },
    { ingest: "publish" },
    {
      check: "no GESLA station lists a year before 2026, and a gap and a full record read right",
      async verify(store) {
        const stations = await readStationList(stationListPath(store, "gesla"));
        if (!stations) throw new Error("GESLA has no station list");
        const rows = new Map(
          (await readRows(stationsPath(store)))
            .filter((r) => r.source === "gesla")
            .map((r) => [String(r.id), r]),
        );
        for (const s of withoutWithheld(source, stations)) {
          if (!s.products.includes("levels")) continue;
          const missing = rows.get(s.id)?.missing_years;
          // Null while a run has the station marked in the years file; run publish again once it's done.
          if (!missing) throw new Error(`${s.id} has no missing_years`);
          // 2026 on can't be recorded by a run made before it ends.
          const year = list(missing).find((y) => y < 2026);
          if (year !== undefined) throw new Error(`${s.id} lists ${year}`);
        }
        // Pointe-à-Pitre's record has no values in 1985, and a file in 1984.
        const gap = rows.get("gesla/pointe_a_pitre-125-fra-refmar");
        if (!gap?.first || !gap.missing_years || list(gap.missing_years).includes(1985))
          throw new Error("Pointe-à-Pitre still lists 1985, or has no record");
      },
    },
  ],
} satisfies Migration;
