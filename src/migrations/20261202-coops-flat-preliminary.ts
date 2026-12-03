import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "coops-bangor-2004-flat-preliminary",
  "coops-battery-2004-flat-preliminary",
  "coops-fort-point-2004-flat-preliminary",
  "coops-conimicut-2004-flat-preliminary",
  "coops-mattituck-2004-flat-preliminary",
  "coops-mattituck-2005-flat-preliminary",
  "coops-south-jamesport-2005-flat-preliminary",
  "coops-mccreadys-creek-2004-flat-preliminary",
  "coops-fort-mchenry-marsh-2004-flat-preliminary",
  "coops-wachapreague-2001-ceiling-flat-preliminary",
  "coops-chesapeake-light-2003-flat-preliminary",
  "coops-galveston-jetty-2002-flat-preliminary",
];

export default {
  description: "Flag stretches where CO-OPS's preliminary water levels lose the tide",
  steps: [
    { ingest: "requalify coops 8414612,8771416 2002 2006" },
    { ingest: "requalify coops 8423898,8452944,8512668,8512735,8518750,8571559,8574683 2004 2006" },
    { ingest: "requalify coops 8631044 2001 2003" },
    { ingest: "requalify coops 8638979 2003 2005" },
    { ingest: "publish" },
    {
      check: "the flat preliminary spans read back flagged",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const stations = await reader.rows("stations.parquet");
        for (const id of IDS) {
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
