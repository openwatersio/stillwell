import { readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";
import type { KartverketStation } from "../sources/kartverket/index.ts";

// Mean sea level's period comes from `stationlevels` into Kartverket's list, as `datums_period`,
// and a publish gives it to `datums_epoch`. A gauge whose offsets the refresh couldn't read, or
// whose reply names no period, has none until a later refresh, so the check names it and goes on.
export default {
  description: "Date Kartverket's mean sea level",
  steps: [
    { ingest: "stations kartverket --no-publish" },
    { ingest: "publish" },
    {
      check: "stations.parquet dates each Kartverket station's own MSL as its list does",
      async verify(store) {
        const list = await readStationList(stationListPath(store, "kartverket"));
        const stations = await readStationList(stationsPath(store));
        if (!list?.length || !stations?.length)
          throw new Error("no stations.parquet or Kartverket list");
        const periods = new Map<string, string>();
        const undated: string[] = [];
        for (const s of list) {
          const period = (s as Partial<KartverketStation>).datums_period;
          if (period) periods.set(s.id, `${period.start} ${period.end}`);
          else if (s.status === "active" && s.datums.MSL !== undefined) undated.push(s.id);
        }
        if (!periods.size) throw new Error("no Kartverket station lists a period for its MSL");
        if (undated.length) console.warn(`MSL with no period: ${undated.join(", ")}`);
        let own = 0;
        for (const s of stations) {
          if (s.source !== "kartverket") continue;
          if (s.datums_epoch?.NN2000) throw new Error(`${s.id}: NN2000 has a period`);
          if (s.datums_source?.MSL !== "source") continue;
          const epoch = s.datums_epoch?.MSL;
          const dated = epoch && `${epoch.start} ${epoch.end}`;
          if (dated !== periods.get(s.id))
            throw new Error(`${s.id}: MSL dated ${dated}, listed as ${periods.get(s.id)}`);
          if (dated) own++;
        }
        if (!own) throw new Error("no Kartverket station publishes its own MSL with a period");
      },
    },
  ],
} satisfies Migration;
