import { unpublished } from "../jobs/errata.ts";
import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readJsonArray, readRows } from "../store/parquet.ts";
import { errataPath, stationsPath } from "../store/paths.ts";

export default {
  description: "Publish the observed end of Holyhead's gap",
  touches: ["bodc"],
  steps: [
    { ingest: "publish" },
    {
      check: "The store publishes the BODC errata and holds the Holyhead gap",
      verify: async (store: string) => {
        const rows = (await readJsonArray(errataPath(store))) ?? [];
        const stations = await readRows(stationsPath(store));
        const problems = unpublished(rows as object[], stations, "bodc", errata);
        if (problems.length) throw new Error(problems.join("\n"));
        const gap = errata.find((e) => e.id === "bodc-erddap-gaps");
        if (!gap?.check) throw new Error("bodc-erddap-gaps has no check");
        await gap.check(
          errataReader(() => store, store),
          gap,
        );
      },
    },
  ],
} satisfies Migration;
