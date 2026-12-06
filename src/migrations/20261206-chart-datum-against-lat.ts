import { CHART_ABOVE_M } from "../datums.ts";
import { fittedLats } from "../fit/datums-store.ts";
import { sources } from "../sources/index.ts";
import { readAnalysis } from "../store/analysis.ts";
import { readRows, readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** Chart datums fixed for a stretch of coast, as `src/datums.ts` names them. */
const FIXED = ["SKN", "CD"];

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
// next one. This publishes now, and reads the rule back over every station.
export default {
  description: "Name a fixed chart datum only where it stands near the lowest tide",
  steps: [
    { ingest: "publish" },
    {
      check: `no station names SKN or CD more than ${CHART_ABOVE_M} m above its LAT, and each whose source charts to one within that names it`,
      async verify(store) {
        const rows = await readRows(stationsPath(store));
        if (!rows.length) throw new Error("stations.parquet has no stations");
        // Each station's LAT from its own fit, read as publish reads it, for those `datums` gives none.
        const fitted = new Map<string, number>();
        for (const source of new Set(rows.map((r) => String(r.source)))) {
          const list = await readStationList(stationListPath(store, source));
          if (!list) throw new Error(`${source} has stations published and no list`);
          const analysis = await readAnalysis(store, source);
          const stations = list.map((s) => ({ ...s, tidal: analysis.get(s.id)?.tidal ?? null }));
          for (const [id, lat] of await fittedLats(store, source, stations)) fitted.set(id, lat);
        }
        let [named, tested, refused] = [0, 0, 0];
        for (const r of rows) {
          const id = String(r.id);
          const datum = String(r.datum);
          const chart = r.chart_datum === null ? null : String(r.chart_datum);
          const datums = map(r.datums) as Record<string, number>;
          const from = map(r.datums_source);
          const offset = (key: string) => (key === datum ? 0 : datums[key]);
          const lat = offset("LAT") ?? fitted.get(id);
          const above = (key: string) =>
            lat === undefined || offset(key) === undefined ? undefined : round(lat - offset(key)!);
          if (chart && FIXED.includes(chart)) {
            named++;
            const m = above(chart);
            if (m !== undefined) tested++;
            if (m !== undefined && m > CHART_ABOVE_M)
              throw new Error(`${id} names ${chart}, ${m} m above its LAT`);
          }
          // The other way: a station whose source charts to a fixed surface it has an offset to names it, unless
          // the surface stands too far above its LAT or slackwater-database names another for its record.
          const own = sources[String(r.source)]?.metadata.chart_datum;
          if (!own || !FIXED.includes(own) || offset(own) === undefined || chart === own) continue;
          const m = above(own);
          if (m !== undefined && m > CHART_ABOVE_M) {
            refused++;
            continue;
          }
          if (chart === null || from[chart] !== "slackwater-database")
            throw new Error(
              `${id} doesn't name ${own}, ${m === undefined ? "with no LAT to test it" : `${m} m above its LAT`}, but ${chart ?? "nothing"}`,
            );
        }
        // A read that came back short would pass the loop above with nothing in it.
        if (!named || !tested)
          throw new Error(`${named} stations name SKN or CD, ${tested} tested`);
        console.log(
          `${named} stations name SKN or CD, ${tested} of them tested against LAT; ${refused} whose source charts to one don't`,
        );
      },
    },
  ],
} satisfies Migration;
