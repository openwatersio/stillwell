import type { Migration } from "../jobs/migrations.ts";
import { Flag, type Observation, type Station } from "../schema.ts";
import { verifyWaterofficeCoverage } from "../sources/eccc-wateroffice/coverage.ts";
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
import { RECENT_DAYS, recentDayPaths, seriesPath, stationsPath } from "../store/paths.ts";

const GAUGES = [
  { id: "02ED003", finalSample: 5.487, firstLive: 5.768 },
  { id: "02HA013", finalSample: 172.478, firstLive: 172.208 },
  { id: "05TF004", finalSample: 257.596, firstLive: 258.149 },
] as const;
const FIVE_MINUTES = 300_000;
const HANDOFF_TOLERANCE_M = 0.05;
const FINAL_SAMPLE_TIME = Date.parse("2025-07-01T00:00:00Z");

async function readLiveHandoffs(
  store: string,
  stations: Station[],
): Promise<Map<string, Observation>> {
  const liveIds = GAUGES.map(({ id }) => `eccc/${id}`);
  const files = await Promise.all(
    recentDayPaths(store, "eccc", HANDOFF, RECENT_DAYS).map(async (day) =>
      (await exists(day)) ? day : null,
    ),
  );
  const recent = await readRecent(
    files.filter((day) => day !== null),
    liveIds,
  );
  const handoffs = new Map<string, Observation>();
  for (const gauge of GAUGES) {
    const { id } = gauge;
    const live = stations.find((row) => row.id === `eccc/${id}`);
    const datum = WATEROFFICE_DATUMS.get(id);
    const liveYear = seriesPath(store, "levels", "eccc", id, 2026);
    const priorYear = seriesPath(store, "levels", "eccc", id, 2025);
    const compacted = (await exists(liveYear)) ? await readObservationFile(liveYear) : null;
    const firstRecent = recent.find(({ station }) => station === live?.id);
    const first = [compacted?.rows[0], firstRecent]
      .filter((row) => row !== undefined)
      .sort((a, b) => a.time - b.time)[0];
    if (
      !live ||
      live.datum !== datum ||
      !live.commercial_use ||
      (live.first !== null && Date.parse(live.first) < HANDOFF) ||
      (await exists(priorYear)) ||
      (compacted?.rows.length &&
        (compacted.datums.length !== 1 || compacted.datums[0] !== datum)) ||
      (firstRecent && firstRecent.epoch !== 1) ||
      !first ||
      first.time !== HANDOFF ||
      Math.abs(first.level - gauge.firstLive) > HANDOFF_TOLERANCE_M
    )
      throw new Error(`Datamart handoff is missing or differs for ${id}`);
    handoffs.set(id, first);
  }
  return handoffs;
}

export default {
  description: "Backfill Wateroffice stages at Baxter, Fort Erie and Rat Lake",
  touches: ["eccc", metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    {
      check: "The first Datamart observations follow the Wateroffice cutoff",
      async verify(store) {
        await readLiveHandoffs(store, await readPublishedStations(stationsPath(store)));
      },
    },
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
        const liveHandoffs = await readLiveHandoffs(store, stations);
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

          const firstLive = liveHandoffs.get(id)!;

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

            verifyWaterofficeCoverage(
              id,
              Math.max(Date.UTC(year, 0), retainedFrom),
              Date.UTC(year + 1, 0),
              rows,
            );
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
              if (!last || Math.abs(last.level - firstLive.level) > HANDOFF_TOLERANCE_M)
                throw new Error(`Wateroffice handoff is missing or differs for ${id}`);
              if (last.source_flag === Flag.bad)
                throw new Error(`Wateroffice handoff source flag differs for ${id}`);
            }
          }
        }
      },
    },
  ],
} satisfies Migration;
