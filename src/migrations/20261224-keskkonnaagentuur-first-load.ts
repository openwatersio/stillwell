import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import { metadata } from "../sources/keskkonnaagentuur/index.ts";
import { exists, readObservationFile, readPublishedStations } from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";

/** Each station's first year in the service, and the years it was closed for. */
const RECORDS: Record<string, { first: number; closed?: number[] }> = {
  "26045": { first: 2012 },
  "26115": { first: 2012 },
  "26120": { first: 2012 },
  "26128": { first: 2012 },
  "26215": { first: 2012 },
  "26227": { first: 2012 },
  "41801": { first: 2012 },
  "41803": { first: 2012 },
  "86031": { first: 2012 },
  "86087": { first: 2012 },
  "86094": { first: 2012 },
  "86100": { first: 2016 },
  "86101": { first: 2012 },
  "86110": { first: 2012 },
  "86120": { first: 2012, closed: [2015, 2016, 2017, 2018] },
};

/** The service has every hour of this checked year at every station. */
const WHOLE_YEAR = 2023;
const LAST_YEAR = 2026;
const HOUR_MS = 3_600_000;

export default {
  description: "Load the Estonian Environment Agency's coastal sea levels",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    // About 225 requests of 5 seconds each, so half an hour with room for the service's slow days.
    { ingest: `backfill ${metadata.id} all 2012 2027 --with-inactive`, timeout: 120 },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "Every Estonian coastal station is published in EH2000 with each year of its record, and 2023 whole and final",
      async verify(store) {
        const published = new Map(
          (await readPublishedStations(stationsPath(store))).map((s) => [s.id, s]),
        );
        for (const [code, { first, closed = [] }] of Object.entries(RECORDS)) {
          const id = `${metadata.id}/${code}`;
          const row = published.get(id);
          if (!row || row.datum !== "EH2000" || Number(row.first?.slice(0, 4)) !== first)
            throw new Error(`${id} isn't published in EH2000 from ${first}`);
          for (let year = first; year <= LAST_YEAR; year++)
            if (
              !closed.includes(year) &&
              !(await exists(seriesPath(store, "levels", metadata.id, code, year)))
            )
              throw new Error(`${id} has no ${year} file`);
          const { rows, datums } = await readObservationFile(
            seriesPath(store, "levels", metadata.id, code, WHOLE_YEAR),
          );
          const start = Date.UTC(WHOLE_YEAR, 0, 1);
          const hours = (Date.UTC(WHOLE_YEAR + 1, 0, 1) - start) / HOUR_MS;
          if (datums.join() !== "EH2000" || rows.length !== hours)
            throw new Error(
              `${id} holds ${rows.length} levels in ${WHOLE_YEAR} on ${datums.join(", ")}, not ${hours} on EH2000`,
            );
          if (rows.some((o, i) => o.time !== start + (i + 0.5) * HOUR_MS))
            throw new Error(`${id} has a ${WHOLE_YEAR} level that isn't at the middle of its hour`);
          if (rows.some((o) => (o.source_flag ?? o.flag) > Flag.interpolated))
            throw new Error(`${id} has a ${WHOLE_YEAR} level that isn't final`);
          // Centimeters read as meters, or the gauge zero left in, would put the mean far off.
          const mean = rows.reduce((sum, o) => sum + o.level, 0) / rows.length;
          if (Math.abs(mean) > 0.5)
            throw new Error(`${id}'s mean level in ${WHOLE_YEAR} is ${mean.toFixed(2)} m`);
        }
      },
    },
  ],
} satisfies Migration;
