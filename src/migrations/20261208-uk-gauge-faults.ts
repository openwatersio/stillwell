import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { lacking } from "../store/misplaced.ts";
import { readObservationsBetween } from "../store/parquet.ts";
import { seriesPath } from "../store/paths.ts";
import { Flag } from "../schema.ts";
import type { Migration } from "../jobs/migrations.ts";

const ZEROS = ["bodc-millport-2023-zero", "bodc-ullapool-2017-zero", "cmems-ullapool-2017-zero"];
const FLAGGED = [
  "cmems-aberdeen-2018-low-readings",
  "cmems-aberdeen-2025-low-readings",
  "cmems-millport-2018-high-readings",
  "cmems-ullapool-2022-low-readings",
  "cmems-leith-2018-erratic",
  "cmems-leith-2005-offset",
  "gesla-ullapool-2017-offset",
];

// The values each record holds in each flagged span, which a requalify must not lose.
const HELD: Record<string, Record<string, number>> = {
  "cmems-aberdeen-2018-low-readings": {
    "cmems/Aberdeen": 2184,
    "gesla/aberdeen-abe-gbr-cmems": 2184,
  },
  "cmems-aberdeen-2025-low-readings": {
    "cmems/Aberdeen": 672,
    "gesla/aberdeen-abe-gbr-cmems": 672,
  },
  "cmems-millport-2018-high-readings": {
    "cmems/Millport": 3048,
    "gesla/millport-mil-gbr-cmems": 3048,
    "gesla/millport-mil-gbr-bodc": 12192,
  },
  "cmems-ullapool-2022-low-readings": {
    "cmems/Ullapool": 3941,
    "gesla/ullapool-ull-gbr-cmems": 3941,
  },
  "cmems-leith-2018-erratic": {
    "cmems/Leith": 1400,
    "gesla/leith-lei-gbr-cmems": 1400,
    "gesla/leith-lei-gbr-bodc": 7872,
  },
  "cmems-leith-2005-offset": {
    "cmems/Leith": 1690,
    "gesla/leith-lei-gbr-cmems": 1690,
    "gesla/leith-lei-gbr-bodc": 6824,
  },
  "gesla-ullapool-2017-offset": {
    "gesla/ullapool-ull-gbr-cmems": 42466,
    "gesla/ullapool-ull-gbr-bodc": 175939,
  },
};

// Fewest values each year of the split records holds in the epoch it moves into, by `<station> <epoch> <year>`.
const MOVED: Record<string, number> = {
  "cmems/Ullapool 2 2017": 5600,
  "cmems/Ullapool 2 2018": 8700,
  "cmems/Ullapool 2 2019": 8400,
  "cmems/Ullapool 2 2020": 8500,
  "cmems/Ullapool 2 2021": 8500,
  "cmems/Ullapool 2 2022": 2400,
  "cmems/Ullapool 3 2022": 5300,
  "cmems/Ullapool 3 2023": 3100,
  "cmems/Ullapool 3 2024": 7300,
  "cmems/Ullapool 3 2025": 7600,
  "bodc/ull 2 2023": 22500,
  "bodc/ull 2 2024": 22600,
};

// CMEMS's history copy trails its latest dataset, so the readings the store took from the latest dataset,
// `preliminary` or worse by their source flag, may no longer be fetchable into a new epoch. Until a refetch
// finds them, they are only in the earlier epoch's files, outside the combined series.
const UNSERVED = [Date.parse("2026-10-15T00:00:00Z"), Date.parse("2026-11-16T00:00:00Z")] as const;

export default {
  description: "Split Ullapool's records where its zero moved, and flag faulty spans at UK gauges",
  touches: ["bodc", "cmems", "gesla", "links", "matches"],
  steps: [
    // The new epochs: the lists first, then their values into the epochs' files. The earlier epochs' files
    // keep their copies for readers still on the earlier list, and Compact daily drops them.
    { ingest: "stations bodc --no-publish" },
    { ingest: "stations cmems --no-publish", timeout: 120 },
    { ingest: "backfill bodc ull 2022 2027" },
    { ingest: "backfill cmems Ullapool 2017 2027", timeout: 240 },
    { ingest: "publish" },
    // The flagged errata's spans in the values already stored.
    { ingest: "requalify cmems Aberdeen,Leith,Millport,Ullapool 2005 2026", timeout: 120 },
    {
      ingest:
        "requalify gesla aberdeen-abe-gbr-cmems,leith-lei-gbr-bodc,leith-lei-gbr-cmems,millport-mil-gbr-bodc,millport-mil-gbr-cmems,ullapool-ull-gbr-bodc,ullapool-ull-gbr-cmems 2005 2026",
      timeout: 120,
    },
    { ingest: "compact bodc --rebuild-bounds" },
    { ingest: "compact cmems --rebuild-bounds", timeout: 240 },
    { ingest: "publish" },
    // Links are measured by epoch, so the split gauge loses its linked datums until measured again.
    { ingest: "matches", timeout: 360 },
    { ingest: "links", timeout: 360 },
    { ingest: "publish" },
    {
      check: "Ullapool's values moved into the new epochs, and each erratum's check passes",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of ["bodc/ull", "cmems/Ullapool"]) {
          const station = await reader.station(id);
          if (!station) throw new Error(`the store doesn't list ${id}`);
          const split = station.epochs[1]?.since;
          if (!split) throw new Error(`${id}'s record isn't split`);
          for (
            let year = new Date(split).getUTCFullYear();
            year <= new Date().getUTCFullYear();
            year++
          )
            for (const epoch of station.epochs) {
              const rows = await readObservationsBetween(
                seriesPath(store, "levels", station.source, station.source_id, year, epoch.id),
                Date.UTC(year, 0, 1),
                Date.UTC(year + 1, 0, 1),
              );
              const floor = MOVED[`${id} ${epoch.id} ${year}`];
              const held = rows.filter(
                (o) =>
                  (epoch.since === null || o.time >= Date.parse(epoch.since)) &&
                  (epoch.until === null || o.time < Date.parse(epoch.until)),
              ).length;
              if (floor && held < floor)
                throw new Error(
                  `${id}'s epoch ${epoch.id} holds ${held} values in ${year}, not ${floor}`,
                );
              // A value in an earlier epoch's file that the file of the epoch spanning its time lacks is
              // missing from the series: the backfill came back short.
              const missing = new Set(await lacking(store, station, epoch.id, year));
              if (!missing.size) continue;
              if (
                station.source !== "cmems" ||
                rows.some(
                  (o) =>
                    missing.has(o.time) &&
                    (o.time < UNSERVED[0] ||
                      o.time >= UNSERVED[1] ||
                      !(o.source_flag! >= Flag.preliminary)),
                )
              )
                throw new Error(
                  `${missing.size} of ${id}'s values in epoch ${epoch.id}'s ${year} file are missing from the series`,
                );
              console.warn(
                `${missing.size} ${id} values the refetch didn't return stay only in epoch ${epoch.id}, ${year}`,
              );
            }
        }
        const stations = await reader.rows("stations.parquet");
        for (const id of [...ZEROS, ...FLAGGED]) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          for (const station of e.stations!) {
            const listed = JSON.stringify(stations.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(id))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
          }
          await e.check(reader, e);
          // A flagged entry's check samples its span; every value its stations hold in it is read here.
          if (e.handling !== "flagged") continue;
          for (const station of e.stations!) {
            const rows = await reader.levels(station, e.since!, e.until!);
            const floor = HELD[id]![station]!;
            if (rows.length < floor)
              throw new Error(
                `${station} holds ${rows.length} values from ${e.since}, not ${floor}`,
              );
            const unflagged = rows.filter((o) => o.flag < Flag.suspect).length;
            if (unflagged)
              throw new Error(`${unflagged} of ${station}'s values from ${e.since} aren't flagged`);
          }
        }
      },
    },
  ],
} satisfies Migration;
