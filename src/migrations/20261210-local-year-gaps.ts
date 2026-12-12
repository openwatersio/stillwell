import { isDeepStrictEqual } from "node:util";
import { stationListPath, stationsPath } from "../store/paths.ts";
import { readPublishedEpochs, readRows, readStationList } from "../store/parquet.ts";
import { unwrittenSplits } from "../store/splits.ts";
import { sourceOf } from "../sources/index.ts";
import { withoutWithheld } from "../refresh.ts";
import { backfillStatus } from "../backfilled.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

/** The sources on local time whose stores hold a thin year between a station's first and last, read on 2026-12-10. */
const SOURCES = ["qld", "jodc", "usace", "pegelonline"];

// `missing_years` is worked out at publish, so a year whose file holds no more hours than its source's offset is
// listed at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description:
    "List a year whose file holds no more hours than its source's offset from UTC in missing_years",
  touches: SOURCES,
  steps: [
    { ingest: "publish" },
    {
      check:
        "each station with levels at these sources lists what this build judges, and Tangalooma lists 2021 but not 2020 or 2022",
      async verify(store) {
        const published = new Map(
          (await readRows(stationsPath(store))).map((r) => [
            String(r.id),
            r.missing_years == null ? null : list(r.missing_years),
          ]),
        );
        const earlier = await readPublishedEpochs(stationsPath(store));
        let judged = 0;
        for (const id of SOURCES) {
          const source = sourceOf(id);
          const stations = await readStationList(stationListPath(store, id));
          if (!stations) throw new Error(`${id} has no station list`);
          // What this build judges, from the same files as the publish before it.
          const kept = withoutWithheld(source, stations);
          const status = await backfillStatus(store, source, kept, Date.now());
          // Publish judges a station whose new epochs aren't written yet on its published ones, which this doesn't.
          const unwritten = earlier
            ? await unwrittenSplits(
                store,
                id,
                kept,
                earlier.epochs,
                Date.now(),
                source.overrides?.withdrawn,
              )
            : new Map<string, string>();
          for (const s of kept) {
            if (!s.products.includes("levels") || unwritten.has(s.id)) continue;
            const listed = published.get(s.id) ?? null;
            const want = status?.missing.get(s.id) ?? null;
            // Null while a run has the station marked in the years file; run publish again once it's done.
            if (!isDeepStrictEqual(listed, want))
              throw new Error(
                `${s.id} lists ${JSON.stringify(listed)}, not ${JSON.stringify(want)}`,
              );
            judged++;
          }
        }
        if (!judged) throw new Error("No station with levels was found to check");
        const tangalooma = published.get("qld/tangalooma");
        if (!tangalooma?.includes(2021) || tangalooma.includes(2020) || tangalooma.includes(2022))
          throw new Error(
            `qld/tangalooma lists ${JSON.stringify(tangalooma)}, not 2021 without 2020 or 2022`,
          );
      },
    },
  ],
} satisfies Migration;
