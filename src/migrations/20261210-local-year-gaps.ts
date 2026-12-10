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

/** The sources on local time whose stores hold a thin year between a station's first and last, read on 2026-12-10. */
const SOURCES = ["qld", "jodc", "usace", "pegelonline"];

// `missing_years` is worked out at publish, so a year whose file holds only a neighbouring local year's hours is
// listed at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description:
    "List a year whose file holds only a neighbouring local year's hours in missing_years",
  touches: SOURCES,
  steps: [
    { ingest: "publish" },
    {
      check:
        "each station with a thin year between its first and last stored ones lists what this build judges, and Tangalooma lists 2021 but not 2020 or 2022",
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
          const offset = Math.max(...(source.metadata.utc_offsets ?? [0, 0]).map(Math.abs));
          const [stations, years] = await Promise.all([
            readStationList(stationListPath(store, id)),
            readYears(store, id),
          ]);
          if (!stations || !years) throw new Error(`${id} has no station list or years file`);
          const hours = new Map<string, Map<number, number>>();
          for (const r of years.values()) {
            if (r.year === null) continue;
            const m = hours.get(r.id) ?? new Map<number, number>();
            m.set(r.year, (m.get(r.year) ?? 0) + (r.hours ?? Infinity));
            hours.set(r.id, m);
          }
          const thin = new Set(
            [...hours]
              .filter(([, byYear]) => {
                const [first, last] = [Math.min(...byYear.keys()), Math.max(...byYear.keys())];
                return [...byYear].some(([y, h]) => y > first && y < last && h <= offset);
              })
              .map(([station]) => station),
          );
          // What this build judges, from the same files as the publish before it.
          const kept = withoutWithheld(source, stations);
          const status = await backfillStatus(store, source, kept, Date.now());
          for (const s of kept) {
            if (!thin.has(s.id)) continue;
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
        if (!judged) throw new Error("No station with a thin year was found to check");
        const tangalooma = published.get("qld/tangalooma");
        if (!tangalooma?.includes(2021) || tangalooma.includes(2020) || tangalooma.includes(2022))
          throw new Error(
            `qld/tangalooma lists ${JSON.stringify(tangalooma)}, not 2021 without 2020 or 2022`,
          );
      },
    },
  ],
} satisfies Migration;
