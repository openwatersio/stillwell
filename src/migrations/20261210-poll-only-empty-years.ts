import { isDeepStrictEqual } from "node:util";
import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { readYears } from "../store/years.ts";
import { sourceOf } from "../sources/index.ts";
import { withoutWithheld } from "../refresh.ts";
import { backfillStatus } from "../backfilled.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

/** The sources that serve some stations only their last days, read on 2026-12-10. */
const SOURCES = ["qld", "pegelonline", "eccc", "unam"];

// `missing_years` is worked out at publish, so a station its source serves only its last days of, with nothing
// stored, lists only its last judged year at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description:
    "List only the last judged year at a station its source serves only its last days of, with nothing stored",
  touches: SOURCES,
  steps: [
    { ingest: "publish" },
    {
      check:
        "each station served only its last days with nothing stored lists what this build judges, at most one year, and Queensland's Gold Coast lists only this year",
      async verify(store) {
        const published = new Map(
          (await readRows(stationsPath(store))).map((r) => [
            String(r.id),
            r.missing_years == null ? null : list(r.missing_years),
          ]),
        );
        let judged = 0;
        for (const id of SOURCES) {
          const source = sourceOf(id);
          const [stations, years] = await Promise.all([
            readStationList(stationListPath(store, id)),
            readYears(store, id),
          ]);
          if (!stations || !years) throw new Error(`${id} has no station list or years file`);
          const stored = new Set(
            [...years.values()].filter((r) => r.year !== null).map((r) => r.id),
          );
          // What this build judges, from the same files as the publish before it.
          const kept = withoutWithheld(source, stations);
          const status = await backfillStatus(store, source, kept, Date.now());
          for (const s of kept) {
            if (!s.products.includes("levels") || !source.pollOnly?.(s) || stored.has(s.id))
              continue;
            const listed = published.get(s.id) ?? null;
            const want = status?.missing.get(s.id) ?? null;
            // Null while a run has the station marked in the years file; run publish again once it's done.
            if (!isDeepStrictEqual(listed, want))
              throw new Error(
                `${s.id} lists ${JSON.stringify(listed)}, not ${JSON.stringify(want)}`,
              );
            if (listed && listed.length > 1)
              throw new Error(`${s.id} has nothing stored and lists ${JSON.stringify(listed)}`);
            judged++;
          }
        }
        if (!judged) throw new Error("No station served only its last days with nothing stored");
        // Its feed sends −99 for every time, so it has nothing stored, and it listed every year from 1983.
        const goldcoast = published.get("qld/goldcoast");
        if (goldcoast?.length !== 1)
          throw new Error(`qld/goldcoast lists ${JSON.stringify(goldcoast)}, not one year`);
      },
    },
  ],
} satisfies Migration;
