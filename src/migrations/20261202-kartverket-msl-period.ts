import { readStationList } from "../store/parquet.ts";
import { stationListPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";
import type { KartverketStation } from "../sources/kartverket/index.ts";

// Mean sea level's period comes from `stationlevels` into Kartverket's list, as `datums_period`,
// and a publish gives it to the offsets that are Kartverket's own or carried from them.
export default {
  description: "Date Kartverket's mean sea level",
  steps: [
    { ingest: "stations kartverket --no-publish" },
    { ingest: "publish" },
    {
      check:
        "each Kartverket MSL is listed with its period, and stations.parquet dates the source's own by it",
      async verify(store) {
        const list = await readStationList(stationListPath(store, "kartverket"));
        const stations = await readStationList(stationsPath(store));
        if (!list?.length || !stations?.length)
          throw new Error("no stations.parquet or Kartverket list");
        const periods = new Map<string, string>();
        for (const s of list) {
          const period = (s as Partial<KartverketStation>).datums_period;
          if ((s.datums.MSL === undefined) !== !period)
            throw new Error(`${s.id}: MSL ${s.datums.MSL} with period ${JSON.stringify(period)}`);
          if (period) periods.set(s.id, `${period.start} ${period.end}`);
        }
        if (periods.get("kartverket/BGO") !== "1996-01-01 2014-12-31")
          throw new Error(`Bergen's MSL period is ${periods.get("kartverket/BGO")}`);
        let own = 0;
        for (const s of stations) {
          if (s.source !== "kartverket") continue;
          if (s.datums_epoch?.NN2000) throw new Error(`${s.id}: NN2000 has a period`);
          if (s.datums_source?.MSL !== "source") continue;
          const epoch = s.datums_epoch?.MSL;
          const dated = epoch && `${epoch.start} ${epoch.end}`;
          if (dated !== periods.get(s.id))
            throw new Error(`${s.id}: MSL dated ${dated}, listed as ${periods.get(s.id)}`);
          own++;
        }
        if (!own) throw new Error("no Kartverket station publishes Kartverket's own MSL");
      },
    },
  ],
} satisfies Migration;
