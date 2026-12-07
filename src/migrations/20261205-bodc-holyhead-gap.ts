import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

export default {
  description: "Publish the observed end of Holyhead's gap",
  touches: ["bodc"],
  steps: [
    { ingest: "publish" },
    {
      check: "The public catalog lists the corrected BODC gap erratum and exposes the Holyhead gap",
      verify: async (store: string) => {
        const gap = errata.find((e) => e.id === "bodc-erddap-gaps");
        if (!gap) throw new Error("bodc-erddap-gaps is missing");
        await checkPublishedErrata(store, [gap]);
      },
    },
  ],
} satisfies Migration;
