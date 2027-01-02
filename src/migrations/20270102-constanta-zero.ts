import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import {
  readObservationsBetween,
  readPublishedEpochs,
  readStationBounds,
} from "../store/parquet.ts";
import { boundsPath, seriesPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

const ID = "cmems/IOC-csta3";
const ERRATA = ["cmems-constanta-2025-zero", "cmems-constanta-2023-08-failing"];
// The values the first epoch's files held on 2 January 2027, by year, which no step may lose. Those of 2026
// are past its end, and CMEMS no longer serves them, so no other file has them.
const HELD = { 2022: 824, 2023: 3325, 2026: 6162 };

export default {
  description: "Start Constanta's datum epoch where its zero moved, and flag its last days of 2023",
  touches: ["cmems", "gesla"],
  steps: [
    { ingest: "stations cmems --no-publish", timeout: 120 },
    // No backfill: CMEMS serves nothing of the new epoch, as asked on 2 January 2027.
    { ingest: "requalify cmems IOC-csta3 2023 2024" },
    { ingest: "requalify gesla ioc_csta3-ioc-rou-cmems 2023 2024" },
    // Without a rebuild the bounds keep a preliminary value from the first epoch's file as the new epoch's.
    { ingest: "compact cmems --rebuild-bounds", timeout: 240 },
    { ingest: "publish" },
    {
      check:
        "Constanta is published in two epochs with every value kept, and each erratum's check passes",
      async verify(store) {
        // A publish waiting for a new epoch's values leaves the station its earlier epochs.
        const epochs = (await readPublishedEpochs(stationsPath(store)))?.epochs.get(ID);
        const found = JSON.stringify(epochs?.map((e) => [e.id, e.since, e.until, e.to_current]));
        const moved = "2025-12-08T00:00:00Z";
        if (
          found !==
          JSON.stringify([
            [1, null, moved, null],
            [2, moved, null, 0],
          ])
        )
          throw new Error(`stations.parquet gives ${ID} the epochs ${found}`);
        for (const [year, count] of Object.entries(HELD)) {
          const rows = await readObservationsBetween(
            seriesPath(store, "levels", "cmems", "IOC-csta3", Number(year), 1),
            Date.UTC(Number(year), 0, 1),
            Date.UTC(Number(year) + 1, 0, 1),
          );
          if (rows.length !== count)
            throw new Error(
              `${ID}'s first epoch holds ${rows.length} values in ${year}, not ${count}`,
            );
        }
        const bounds = (await readStationBounds(boundsPath(store, "cmems"))).get(ID);
        // The gauge may have returned by now, with levels after those CMEMS withdrew.
        const since = (at?: string | null) => !!at && at >= "2026-11-28";
        if (
          bounds?.first !== "2022-11-09T11:00:00Z" ||
          !(bounds.last === "2023-08-23T03:00:00Z" || since(bounds.last)) ||
          !(bounds.preliminary === null || since(bounds.preliminary))
        )
          throw new Error(`${ID}'s bounds are ${JSON.stringify(bounds)}`);
        const reader = errataReader(() => store, store);
        const stations = await reader.rows("stations.parquet");
        for (const id of ERRATA) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          for (const station of e.stations!) {
            const listed = JSON.stringify(stations.find((r) => r.id === station)?.errata ?? null);
            if (!listed.includes(id))
              throw new Error(`stations.parquet lists no ${id} for ${station}`);
          }
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
