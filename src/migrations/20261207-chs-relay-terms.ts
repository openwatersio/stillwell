import type { Migration } from "../jobs/migrations.ts";
import { NOTICES } from "../sources/uhslc/notices.ts";
import { readPublishedStations } from "../store/parquet.ts";
import { stationsPath } from "../store/paths.ts";

const UHSLC_STATIONS = ["273", "274", "275", "276", "276a", "540", "542", "543a", "705a", "833"];
const GESLA_STATIONS = [
  "churchill-274-can-uhslc_fd",
  "churchill-274a-can-uhslc_rq",
  "halifax-275-can-uhslc_fd",
  "halifax-275a-can-uhslc_rq",
  "l_cornwallis_i-705a-can-uhslc_rq",
  "nain-833-can-uhslc_fd",
  "nain-833a-can-uhslc_rq",
  "port_aux_basques-273-can-uhslc_fd",
  "prince_rupert-540-can-uhslc_fd",
  "prince_rupert-540a-can-uhslc_rq",
  "st_johns-276-can-uhslc_fd",
  "st_johns-276a-can-uhslc_rq",
  "st_johns-276b-can-uhslc_rq",
  "tofino-542-can-uhslc_fd",
  "tofino-542a-can-uhslc_rq",
  "victoria_bc-543a-can-uhslc_rq",
];

export default {
  description: "Publish the non-commercial terms of known CHS gauge relays",
  touches: ["uhslc", "gesla"],
  steps: [
    { ingest: "stations uhslc --no-publish" },
    { ingest: "stations gesla --no-publish" },
    { ingest: "publish" },
    {
      check: "Previously published CHS relays disallow commercial use and credit CHS",
      async verify(store) {
        const stations = new Map(
          (await readPublishedStations(stationsPath(store))).map((row) => [row.id, row]),
        );
        for (const id of [
          ...UHSLC_STATIONS.map((code) => `uhslc/${code}`),
          ...GESLA_STATIONS.map((code) => `gesla/${code}`),
        ]) {
          const row = stations.get(id);
          if (!row || row.commercial_use || !row.attribution.includes(NOTICES.meds!.credit!))
            throw new Error(`Missing published CHS relay terms for ${id}`);
        }
      },
    },
  ],
} satisfies Migration;
