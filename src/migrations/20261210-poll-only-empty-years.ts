import { isDeepStrictEqual } from "node:util";
import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { readYears } from "../store/years.ts";
import { sourceOf } from "../sources/index.ts";
import { withoutWithheld } from "../refresh.ts";
import { backfillStatus, RECENT_DAYS } from "../backfilled.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

/** The sources that serve some stations only their last days, read on 2026-12-10. */
const SOURCES = ["qld", "pegelonline", "eccc", "unam"];

// `missing_years` is worked out at publish, so a station its source serves only its last days of, with nothing
// stored, lists only the years its source can still serve at the next publish. Compact daily publishes nightly;
// this publishes now.
export default {
  description:
    "List only the years a source can still serve at a station it serves only its last days of, with nothing stored",
  touches: SOURCES,
  steps: [
    { ingest: "publish" },
    {
      check:
        "each station served only its last days with nothing stored is published and lists what this build judges: nothing where it isn't live, and otherwise only years from the one RECENT_DAYS back, never the source's first",
      async verify(store) {
        const published = new Map(
          (await readRows(stationsPath(store))).map((r) => [
            String(r.id),
            r.missing_years == null ? null : list(r.missing_years),
          ]),
        );
        const now = Date.now();
        // The years a live station with nothing stored can be missing; never earlier.
        const recent = new Date(now - RECENT_DAYS * 86_400_000).getUTCFullYear();
        let judged = 0;
        for (const id of SOURCES) {
          const source = sourceOf(id);
          const [stations, years] = await Promise.all([
            readStationList(stationListPath(store, id)),
            readYears(store, id),
          ]);
          if (!stations || !years) throw new Error(`${id} has no station list or years file`);
          const rows = [...years.values()];
          const stored = new Set(rows.filter((r) => r.year !== null).map((r) => r.id));
          // A run, or a fold of its first values, that marked a station since the publish changes what it's judged.
          const marked = new Set(rows.filter((r) => r.year === null).map((r) => r.id));
          // What this build judges, from the same files as the publish before it.
          const kept = withoutWithheld(source, stations);
          const status = await backfillStatus(store, source, kept, now);
          for (const s of kept) {
            if (!s.products.includes("levels") || !source.pollOnly?.(s)) continue;
            if (stored.has(s.id) || marked.has(s.id)) continue;
            if (!published.has(s.id)) throw new Error(`${s.id} isn't in stations.parquet`);
            const listed = published.get(s.id)!;
            const want = status?.missing.get(s.id) ?? null;
            if (!isDeepStrictEqual(listed, want))
              throw new Error(
                `${s.id} lists ${JSON.stringify(listed)}, not ${JSON.stringify(want)}`,
              );
            if (!listed) continue;
            if (!s.live ? listed.length : listed.some((y) => y < recent))
              throw new Error(`${s.id} has nothing stored and lists ${JSON.stringify(listed)}`);
            judged++;
          }
        }
        if (!judged) throw new Error("No station served only its last days with nothing stored");
      },
    },
  ],
} satisfies Migration;
