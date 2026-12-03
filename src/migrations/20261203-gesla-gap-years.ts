import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { source } from "../sources/gesla/index.ts";
import { withoutWithheld } from "../refresh.ts";
import { readBackfilled, statedYears } from "../backfilled.ts";
import { readYears } from "../store/years.ts";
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
      check:
        "GESLA lists no year before 2026, and every year of a record with no file was asked for",
      async verify(store) {
        const stations = await readStationList(stationListPath(store, "gesla"));
        const years = await readYears(store, "gesla");
        if (!stations || !years) throw new Error("GESLA has no station list or years file");
        const stored = new Map<string, Set<number>>();
        for (const { id, year } of years.values())
          if (year !== null) stored.set(id, (stored.get(id) ?? new Set()).add(year));
        const asked = await readBackfilled(store, "gesla");
        const missing = new Map(
          (await readRows(stationsPath(store)))
            .filter((r) => r.source === "gesla")
            .map((r) => [String(r.id), r.missing_years === null ? null : list(r.missing_years)]),
        );
        for (const s of withoutWithheld(source, stations)) {
          if (!s.products.includes("levels")) continue;
          const listed = missing.get(s.id);
          // Null while a run has the station marked in the years file; run publish again once it's done.
          if (!listed) throw new Error(`${s.id} has no missing_years`);
          // 2026 on can't be recorded by a run made before it ends.
          const year = listed.find((y) => y < 2026);
          if (year !== undefined) throw new Error(`${s.id} lists ${year}`);
          const had = stored.get(s.id);
          if (!had) throw new Error(`${s.id} has no year file`);
          const ranges = [...(asked.get(s.id)?.values() ?? [])].flat();
          const [first, last] = statedYears(source, s);
          for (let y = first; y <= Math.min(last, 2025); y++)
            if (!had.has(y) && !ranges.some(([from, to]) => y >= from && y < to))
              throw new Error(
                `${s.id} has no file for ${y}, and no backfill recorded asking for it`,
              );
        }
        // Pointe-à-Pitre's record holds values in 1984 and none in 1985.
        const gap = stored.get("gesla/pointe_a_pitre-125-fra-refmar");
        if (!gap?.has(1984) || gap.has(1985))
          throw new Error("Pointe-à-Pitre should have a file for 1984 and none for 1985");
      },
    },
  ],
} satisfies Migration;
