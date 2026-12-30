import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import { checked, metadata } from "../sources/keskkonnaagentuur/index.ts";
import { readObservationFile, readPublishedStations } from "../store/parquet.ts";
import { seriesPath, stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";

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

/** The hours of the last whole years. The service has them all, but for `GAPS_2025`. */
const HOURS: Record<number, number> = { 2023: 8760, 2024: 8784, 2025: 8760 };
/** The hours of 2025 the telemetry lacks at each station with any missing; the checked data can only fill them. */
const GAPS_2025: Record<string, number> = {
  "26045": 878,
  "26120": 112,
  "26128": 16,
  "26215": 496,
  "86087": 38,
};
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export default {
  description: "Load the Estonian Environment Agency's coastal sea levels",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    // To the end of 2027, so a run after New Year has its current year: the adapter asks nothing of one that hasn't begun.
    // About 225 requests of 11 seconds each, a few at a time: 15 minutes, with room for the service's slow days.
    { ingest: `backfill ${metadata.id} all 2012 2028 --with-inactive`, timeout: 120 },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "The Estonian coastal stations, and no others, are published in EH2000 with each year of their records and no other, and as many hours of 2023 to 2025 as the service has",
      async verify(store) {
        const yearOf = (time: number) => new Date(time).getUTCFullYear();
        const now = Date.now();
        const published = (await readPublishedStations(stationsPath(store))).filter((s) =>
          s.id.startsWith(`${metadata.id}/`),
        );
        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error(`${metadata.id} has no year inventory`);
        const files = [...inventory.values()];
        for (const { id } of [...published, ...files])
          if (!RECORDS[id.slice(metadata.id.length + 1)])
            throw new Error(`${id} isn't one of the agency's coastal stations`);
        for (const [code, { first, closed = [] }] of Object.entries(RECORDS)) {
          const id = `${metadata.id}/${code}`;
          const row = published.find((s) => s.id === id);
          if (!row || row.datum !== "EH2000" || Number(row.first?.slice(0, 4)) !== first)
            throw new Error(`${id} isn't published in EH2000 from ${first}`);
          if (row.missing_years?.length !== 0)
            throw new Error(`${id}'s missing years are ${row.missing_years?.join(", ")}, not none`);
          const held = files.filter((f) => f.id === id && (f.hours ?? 0) > 0).map((f) => f.year!);
          const outside = held.filter((y) => y < first || closed.includes(y) || y > yearOf(now));
          if (outside.length)
            throw new Error(`${id} has levels in ${outside.join(", ")}, outside its record`);
          // A gauge can be out for the first weeks of a year.
          for (let year = first; year <= yearOf(now - 31 * DAY_MS); year++)
            if (!closed.includes(year) && !held.includes(year))
              throw new Error(`${id} has no levels in ${year}`);
          for (const [y, hours] of Object.entries(HOURS)) {
            const year = Number(y);
            const least = hours - (year === 2025 ? (GAPS_2025[code] ?? 0) : 0);
            const { rows, datums } = await readObservationFile(
              seriesPath(store, "levels", metadata.id, code, year),
            );
            if (datums.join() !== "EH2000" || rows.length < least)
              throw new Error(
                `${id} holds ${rows.length} levels in ${year} on ${datums.join(", ")}, not ${least} or more on EH2000`,
              );
            if (rows.some((o) => o.time % HOUR_MS !== HOUR_MS / 2 || yearOf(o.time) !== year))
              throw new Error(
                `${id} has a ${year} level that isn't at the middle of an hour of it`,
              );
            const final = year <= checked.through;
            if (rows.some((o) => (o.source_flag ?? o.flag) < Flag.preliminary !== final))
              throw new Error(`${id} has a ${year} level that ${final ? "isn't" : "is"} final`);
            // Centimeters read as meters, or the gauge zero left in, would put the mean far off.
            const mean = rows.reduce((sum, o) => sum + o.level, 0) / rows.length;
            if (Math.abs(mean) > 0.5)
              throw new Error(`${id}'s mean level in ${year} is ${mean.toFixed(2)} m`);
          }
        }
        // The service runs a day behind, so by the 5th some station has the new year.
        const newest = Math.max(...published.map((s) => Date.parse(s.last ?? "") || 0));
        if (yearOf(newest) < yearOf(now - 5 * DAY_MS))
          throw new Error(
            `${metadata.id} ends at ${new Date(newest).toISOString()}, before this year`,
          );
      },
    },
  ],
} satisfies Migration;
