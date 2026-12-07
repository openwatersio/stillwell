import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import {
  ALLISTON,
  BACKFILL_START,
  HANDOFF,
  source,
  waterofficeWindowStart,
} from "../sources/eccc-wateroffice/index.ts";
import {
  exists,
  readObservationFile,
  readPublishedStations,
  readRecent,
} from "../store/parquet.ts";
import { recentDayPath, seriesPath, stationsPath } from "../store/paths.ts";

export default {
  description: "Backfill recent Wateroffice stages at Alliston",
  touches: ["eccc", "eccc-wateroffice"],
  steps: [
    { ingest: "stations eccc-wateroffice --no-publish" },
    { ingest: `backfill eccc-wateroffice ${ALLISTON} ${BACKFILL_START} 2027 --refetch` },
    { ingest: "compact eccc-wateroffice --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "Alliston has historical GAGE stages with source quality and Wateroffice terms",
      async verify(store) {
        const stations = await readPublishedStations(stationsPath(store));
        const station = stations.find((row) => row.id === `eccc-wateroffice/${ALLISTON}`);
        const live = stations.find((row) => row.id === `eccc/${ALLISTON}`);
        if (
          station?.datum !== "GAGE" ||
          station.license !== source.metadata.license.id ||
          station.commercial_use ||
          !station.attribution.includes(source.metadata.attribution) ||
          station.missing_years?.length !== 0 ||
          !station.first ||
          !station.last ||
          Date.parse(station.last) !== HANDOFF - 300_000 ||
          !live?.commercial_use ||
          !station.same_as.includes(live.id)
        )
          throw new Error(
            "Published Alliston terms, datum, coverage or link to Datamart are incorrect",
          );

        const day = new Date(HANDOFF).toISOString().slice(0, 10);
        const liveYear = seriesPath(store, "levels", "eccc", ALLISTON, Number(day.slice(0, 4)));
        const liveDay = recentDayPath(store, "eccc", day);
        const compacted = (await exists(liveYear))
          ? (await readObservationFile(liveYear)).rows
          : [];
        const recent = (await exists(liveDay)) ? await readRecent(liveDay, [live.id]) : [];
        const handoff = [...compacted, ...recent].find(({ time }) => time === HANDOFF);
        if (!handoff || Math.abs(handoff.level - 6.841) > 0.000001)
          throw new Error("Alliston Datamart is missing the verified Wateroffice handoff reading");

        const retainedFrom = waterofficeWindowStart();
        const observations = new Map<
          number,
          Awaited<ReturnType<typeof readObservationFile>>["rows"]
        >();
        for (const year of [2025, 2026]) {
          const file = seriesPath(store, "levels", source.metadata.id, ALLISTON, year);
          if (Date.UTC(year + 1, 0) <= retainedFrom && !(await exists(file))) continue;
          const { rows, datums } = await readObservationFile(file);
          if (
            datums.length !== 1 ||
            datums[0] !== "GAGE" ||
            rows.some(({ time }) => time >= HANDOFF)
          )
            throw new Error(`Alliston Wateroffice datum or handoff is incorrect in ${year}`);
          observations.set(year, rows);
        }
        // Alliston's sampled months have over 97% of their five-minute slots.
        const from = new Date(retainedFrom);
        for (let month = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1); month < HANDOFF;) {
          const date = new Date(month);
          const year = date.getUTCFullYear();
          const next = Date.UTC(year, date.getUTCMonth() + 1, 1);
          const start = Math.max(retainedFrom, month);
          const end = Math.min(HANDOFF, next);
          const count =
            observations.get(year)?.filter(({ time }) => time >= start && time < end).length ?? 0;
          if (count < Math.floor(((end - start) / 300_000) * 0.9))
            throw new Error(
              `Too few Alliston Wateroffice readings in ${date.toISOString().slice(0, 7)}`,
            );
          month = next;
        }

        for (const [instant, level, flag] of [
          ["2025-07-01T00:00:00Z", 6.756, Flag.good],
          ["2026-12-07T03:35:00Z", 6.841, Flag.preliminary],
        ] as const) {
          const time = Date.parse(instant);
          const row = observations
            .get(new Date(time).getUTCFullYear())
            ?.find((observation) => observation.time === time);
          if (time < retainedFrom && !row) continue;
          if (
            !row ||
            Math.abs(row.level - level) > 0.000001 ||
            (row.source_flag !== flag &&
              !(flag === Flag.preliminary && row.source_flag === Flag.good))
          )
            throw new Error(
              `Alliston stage or source quality differs from Wateroffice at ${instant}`,
            );
        }
      },
    },
  ],
} satisfies Migration;
