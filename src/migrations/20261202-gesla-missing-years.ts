import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { source } from "../sources/gesla/index.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const years = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

// `missing_years` is worked out at publish, so judging each GESLA station within its stated record reaches the
// store at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description: "List only years within a GESLA record as missing",
  steps: [
    { ingest: "publish" },
    {
      check: "no GESLA station lists a year outside its record, and a gap inside one stays listed",
      async verify(store) {
        const list = await readStationList(stationListPath(store, "gesla"));
        if (!list) throw new Error("GESLA has no station list");
        const missing = new Map(
          (await readRows(stationsPath(store)))
            .filter((r) => r.source === "gesla")
            .map((r) => [String(r.id), r.missing_years === null ? null : years(r.missing_years)]),
        );
        let judged = 0;
        for (const s of list) {
          const listed = missing.get(s.id);
          if (!listed) continue;
          judged++;
          const { first, last } = source.recordSpan!(s);
          const from = new Date(first!).getUTCFullYear();
          const to = new Date(last!).getUTCFullYear();
          const outside = listed.filter((y) => y < from || y > to);
          if (outside.length)
            throw new Error(`${s.id} lists ${outside[0]}, outside its record of ${from} to ${to}`);
        }
        // A short read would pass the loop above.
        if (judged < 6000) throw new Error(`only ${judged} GESLA stations have missing_years`);
        const alitak = missing.get("gesla/alitak-9457804-usa-noaa");
        if (!alitak || alitak.length)
          throw new Error(`Alitak lists ${alitak ? alitak.join(", ") : "nothing known"}`);
        // GESLA has no values for Pointe-à-Pitre in 1985, inside its record.
        if (!missing.get("gesla/pointe_a_pitre-125-fra-refmar")?.includes(1985))
          throw new Error("Pointe-à-Pitre no longer lists 1985");
      },
    },
  ],
} satisfies Migration;
