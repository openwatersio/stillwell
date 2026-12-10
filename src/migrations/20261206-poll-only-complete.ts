import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { readYears } from "../store/years.ts";
import { source as pegelonline } from "../sources/pegelonline/index.ts";
import { source as unam } from "../sources/unam/index.ts";
import { withoutWithheld } from "../refresh.ts";
import { backfillStatus } from "../backfilled.ts";
import { isDeepStrictEqual } from "node:util";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

// `missing_years` is worked out at publish, so a station its source serves only its last days of
// counts as complete at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description: "List no missing year at a station its source serves only its last days of",
  touches: ["pegelonline", "unam"],
  steps: [
    { ingest: "publish" },
    {
      check:
        "each PEGELONLINE and SMN station served only its last days lists no year once it has files, and one without files isn't complete",
      async verify(store) {
        const published = await readRows(stationsPath(store));
        for (const source of [pegelonline, unam]) {
          const id = source.metadata.id;
          const stations = await readStationList(stationListPath(store, id));
          const years = await readYears(store, id);
          if (!stations || !years) throw new Error(`${id} has no station list or years file`);
          const stored = new Set(
            [...years.values()].filter((r) => r.year !== null).map((r) => r.id),
          );
          const missing = new Map(
            published
              .filter((r) => r.source === id)
              .map((r) => [String(r.id), r.missing_years == null ? null : list(r.missing_years)]),
          );
          // What this build judges, from the same files as the publish before it.
          const kept = withoutWithheld(source, stations);
          const status = await backfillStatus(store, source, kept, Date.now());
          let judged = 0;
          for (const s of kept) {
            if (!s.products.includes("levels") || !source.pollOnly!(s)) continue;
            const listed = missing.get(s.id) ?? null;
            const want = status?.missing.get(s.id) ?? null;
            // Null while a run has the station marked in the years file; run publish again once it's done.
            if (!isDeepStrictEqual(listed, want))
              throw new Error(
                `${s.id} lists ${JSON.stringify(listed)}, not ${JSON.stringify(want)}`,
              );
            if (listed && !listed.length) {
              // One with no file lists none once it isn't live, since nothing can add to it.
              if (!stored.has(s.id) && !s.live) continue;
              if (!stored.has(s.id))
                throw new Error(`${s.id} has no file and lists no missing year`);
              judged++;
            }
          }
          if (!judged) throw new Error(`${id} has no station served only its last days with files`);
        }
      },
    },
  ],
} satisfies Migration;
