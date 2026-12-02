import { stationListPath, stationsPath } from "../store/paths.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { readYears } from "../store/years.ts";
import { source } from "../sources/gesla/index.ts";
import { withoutWithheld } from "../refresh.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list as DuckDB reads it from Parquet. */
const list = (value: unknown): number[] =>
  ((value as { items?: unknown[] }).items ?? (value as unknown[])).map(Number);

// `missing_years` is worked out at publish, so judging each GESLA station within its stated record reaches the
// store at the next publish. Compact daily publishes nightly; this publishes now.
export default {
  description: "List only years within a GESLA record as missing",
  steps: [
    { ingest: "publish" },
    {
      check: "every GESLA station lists its gaps, and no year it holds or outside its record",
      async verify(store) {
        const stations = await readStationList(stationListPath(store, "gesla"));
        const years = await readYears(store, "gesla");
        if (!stations || !years) throw new Error("GESLA has no station list or years file");
        const stored = new Map<string, Set<number>>();
        for (const { id, year } of years.values())
          if (year !== null) stored.set(id, (stored.get(id) ?? new Set()).add(year));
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
          const { first, last } = source.recordSpan!(s);
          const from = first === null ? -Infinity : new Date(first).getUTCFullYear();
          const to = last === null ? Infinity : new Date(last).getUTCFullYear();
          const outside = listed.find((y) => y < from || y > to);
          if (outside !== undefined)
            throw new Error(`${s.id} lists ${outside}, outside its record of ${from} to ${to}`);
          const had = stored.get(s.id) ?? new Set<number>();
          const held = listed.find((y) => had.has(y));
          if (held !== undefined) throw new Error(`${s.id} lists ${held}, which has a file`);
          // GESLA is never polled, so a year between two files with none of its own is a gap.
          for (let y = Math.min(...had); y < Math.max(...had); y++)
            if (!had.has(y) && !listed.includes(y)) throw new Error(`${s.id} doesn't list ${y}`);
        }
        const alitak = missing.get("gesla/alitak-9457804-usa-noaa");
        if (!alitak || alitak.length)
          throw new Error(`Alitak lists ${alitak ? alitak.join(", ") : "nothing known"}`);
      },
    },
  ],
} satisfies Migration;
