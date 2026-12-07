import type { Migration } from "../jobs/migrations.ts";
import { readPublishedStations, readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import { source as eccc } from "../sources/eccc/index.ts";

export default {
  description: "Start the public ECCC Datamart station list",
  touches: ["eccc"],
  steps: [
    { ingest: "stations eccc --no-publish" },
    { ingest: "publish" },
    {
      check:
        "ECCC stations are published with their declared datum and ECCC and contributor credit",
      async verify(store) {
        const listed = await readStationList(stationListPath(store, "eccc"));
        if (!listed?.length) throw new Error("ECCC station list is absent or empty");
        const published = new Map(
          (await readPublishedStations(stationsPath(store)))
            .filter((station) => station.source === "eccc")
            .map((station) => [station.id, station]),
        );
        if (published.size !== listed.length)
          throw new Error(`ECCC published ${published.size} of ${listed.length} stations`);
        for (const station of listed) {
          const row = published.get(station.id);
          if (
            !row ||
            row.datum !== station.datum ||
            row.attribution !== station.attribution ||
            !row.attribution.includes(eccc.metadata.attribution) ||
            row.license !== eccc.metadata.license.id ||
            row.commercial_use !== eccc.metadata.license.commercial_use
          )
            throw new Error(`${station.id} has incorrect public datum, credit or licence`);
        }
      },
    },
  ],
} satisfies Migration;
