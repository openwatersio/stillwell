import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import {
  BACKFILL_START,
  HANDOFF,
  WATEROFFICE_DATUMS,
  metadata,
  waterofficeWindowStart,
} from "../sources/eccc-wateroffice/index.ts";
import {
  exists,
  readObservationFile,
  readPublishedStations,
  readRecent,
} from "../store/parquet.ts";
import { recentDayPath, seriesPath, stationsPath } from "../store/paths.ts";

const GAUGES = [
  { id: "02ED003", finalSample: 5.487, lastHistory: 5.768, firstLive: 5.768 },
  { id: "02HA013", finalSample: 172.478, lastHistory: 172.212, firstLive: 172.208 },
  { id: "05TF004", finalSample: 257.596, lastHistory: 258.149, firstLive: 258.149 },
] as const;
const FIVE_MINUTES = 300_000;
const FINAL_SAMPLE_TIME = Date.parse("2025-07-01T00:00:00Z");

export default {
  description: "Backfill Wateroffice stages at Baxter, Fort Erie and Rat Lake",
  touches: ["eccc", metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    {
      ingest: `backfill ${metadata.id} ${GAUGES.map(({ id }) => id).join(",")} ${BACKFILL_START} 2027 --refetch`,
    },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "Baxter, Fort Erie and Rat Lake have linked Wateroffice history and a verified live handoff",
      async verify(store) {
        const stations = await readPublishedStations(stationsPath(store));
        const liveDay = recentDayPath(store, "eccc", new Date(HANDOFF).toISOString().slice(0, 10));
        const recent = (await exists(liveDay))
          ? await readRecent(
              liveDay,
              GAUGES.map(({ id }) => `eccc/${id}`),
            )
          : [];
        const retainedFrom = waterofficeWindowStart();
        for (const gauge of GAUGES) {
          const { id } = gauge;
          const datum = WATEROFFICE_DATUMS.get(id);
          const history = stations.find((s) => s.id === `${metadata.id}/${id}`);
          const live = stations.find((s) => s.id === `eccc/${id}`);
          if (
            !history ||
            !live ||
            history.datum !== datum ||
            live.datum !== datum ||
            history.license !== metadata.license.id ||
            history.commercial_use ||
            !live.commercial_use ||
            !history.attribution.includes(metadata.attribution) ||
            !history.attribution.includes(live.attribution) ||
            !history.same_as.includes(live.id) ||
            !live.same_as.includes(history.id) ||
            !history.first ||
            Date.parse(history.last ?? "") !== HANDOFF - FIVE_MINUTES ||
            history.missing_years?.length !== 0
          )
            throw new Error(
              `Published Wateroffice datum, coverage, credit or link is incorrect for ${id}`,
            );

          const liveYear = seriesPath(store, "levels", "eccc", id, 2026);
          const compacted = (await exists(liveYear)) ? await readObservationFile(liveYear) : null;
          const firstRecent = recent.find(({ station }) => station === live.id);
          const firstLive = [compacted?.rows[0], firstRecent]
            .filter((row) => row !== undefined)
            .sort((a, b) => a.time - b.time)[0];
          if (
            (compacted?.rows.length &&
              (compacted.datums.length !== 1 || compacted.datums[0] !== datum)) ||
            (firstRecent && firstRecent.epoch !== 1) ||
            !firstLive ||
            firstLive.time !== HANDOFF ||
            Math.fround(firstLive.level) !== Math.fround(gauge.firstLive)
          )
            throw new Error(`Datamart handoff is missing or differs for ${id}`);

          for (const year of [2025, 2026]) {
            const file = seriesPath(store, "levels", metadata.id, id, year);
            if (Date.UTC(year + 1, 0) <= retainedFrom && !(await exists(file))) continue;
            const { rows, datums } = await readObservationFile(file);
            if (
              datums.length !== 1 ||
              datums[0] !== datum ||
              rows.some(({ time, source_flag }) => time >= HANDOFF || source_flag == null)
            )
              throw new Error(
                `Wateroffice datum, handoff or source quality is incorrect for ${id} in ${year}`,
              );

            for (let month = 0; month < 12; month++) {
              const start = Math.max(Date.UTC(year, month), retainedFrom);
              const end = Math.min(Date.UTC(year, month + 1), HANDOFF);
              if (start >= end) continue;
              const count = rows.filter(({ time }) => start <= time && time < end).length;
              if (count < Math.floor(((end - start) / FIVE_MINUTES) * 0.9))
                throw new Error(
                  `Too few Wateroffice readings for ${id} in ${new Date(start).toISOString().slice(0, 7)}`,
                );
            }
            if (year === 2025) {
              const sample = rows.find(({ time }) => time === FINAL_SAMPLE_TIME);
              if (
                (sample || retainedFrom <= FINAL_SAMPLE_TIME) &&
                (!sample ||
                  sample.source_flag !== Flag.good ||
                  Math.fround(sample.level) !== Math.fround(gauge.finalSample))
              )
                throw new Error(`Final Wateroffice sample or source flag differs for ${id}`);
            } else {
              const last = rows.find(({ time }) => time === HANDOFF - FIVE_MINUTES);
              if (!last || Math.fround(last.level) !== Math.fround(gauge.lastHistory))
                throw new Error(`Wateroffice handoff is missing or differs for ${id}`);
              if (last.source_flag !== Flag.preliminary && last.source_flag !== Flag.good)
                throw new Error(`Wateroffice handoff source flag differs for ${id}`);
            }
          }
        }
      },
    },
  ],
} satisfies Migration;
