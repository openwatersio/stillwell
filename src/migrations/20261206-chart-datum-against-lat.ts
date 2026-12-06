import { CHART_ABOVE_M, FIXED_CHARTS } from "../datums.ts";
import { sources } from "../sources/index.ts";
import { readRows } from "../store/parquet.ts";
import { stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A map column as DuckDB returns it. */
const map = (value: unknown): Record<string, unknown> =>
  Object.fromEntries(
    ((value as { entries?: { key: string; value: unknown }[] } | null)?.entries ?? []).map((e) => [
      e.key,
      e.value,
    ]),
  );

/** Rounded as the rule rounds it. */
const round = (m: number) => Math.round(m * 1e4) / 1e4;

// `chart_datum` is worked out at publish, so the rule for fixed chart surfaces reaches `stations.parquet` at the
// next one. This publishes now, and reads the rule back from `stations.parquet` alone.
export default {
  description: "Name a fixed chart datum only where it stands near the lowest tide",
  steps: [
    { ingest: "publish" },
    {
      check: `no station names SKN or CD more than ${CHART_ABOVE_M} m above the LAT in its datums, none that names nothing leaves its source's within that unnamed, some name one within it, and some hold one of their own source's above it without the name`,
      async verify(store) {
        const rows = await readRows(stationsPath(store));
        let [within, refused] = [0, 0];
        for (const r of rows) {
          const id = String(r.id);
          const datum = String(r.datum);
          const chart = r.chart_datum === null ? null : String(r.chart_datum);
          const datums = map(r.datums) as Record<string, number>;
          const from = map(r.datums_source);
          const offset = (key: string) => (key === datum ? 0 : datums[key]);
          const lat = offset("LAT");
          if (lat === undefined) continue;
          for (const surface of FIXED_CHARTS) {
            const at = offset(surface);
            if (at === undefined) continue;
            const above = round(lat - at);
            if (chart === surface) {
              if (above > CHART_ABOVE_M)
                throw new Error(`${id} names ${surface}, ${above} m above its LAT`);
              within++;
            } else if (above > CHART_ABOVE_M && (surface === datum || from[surface] === "source"))
              refused++;
            // The other way: a station that names nothing, whose source charts to this surface, names it within the limit.
            else if (
              above <= CHART_ABOVE_M &&
              chart === null &&
              sources[String(r.source)]?.metadata.chart_datum === surface
            )
              throw new Error(`${id} doesn't name ${surface}, ${above} m above its LAT`);
          }
        }
        // A read that came back short would pass the loop above with nothing in it.
        if (!within || !refused)
          throw new Error(
            `${within} stations name SKN or CD within ${CHART_ABOVE_M} m of their LAT, and ${refused} hold one of their source's above it without the name`,
          );
        console.log(
          `${within} stations name SKN or CD within ${CHART_ABOVE_M} m of their LAT; ${refused} hold one of their source's above it without the name`,
        );
      },
    },
  ],
} satisfies Migration;
