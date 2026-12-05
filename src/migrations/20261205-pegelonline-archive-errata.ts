import { unpublished } from "../jobs/errata.ts";
import type { Migration } from "../jobs/migrations.ts";
import { Flag } from "../schema.ts";
import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readJsonArray, readRows } from "../store/parquet.ts";
import { errataPath, stationsPath } from "../store/paths.ts";

export default {
  description: "Release obsolete flags on PEGELONLINE archive readings and publish the errata",
  touches: ["pegelonline"],
  steps: [
    { ingest: "requalify pegelonline 4970030 2026-11-11 2026-11-12" },
    { ingest: "requalify pegelonline 47900118 2026-11-06 2026-11-08" },
    { ingest: "publish" },
    {
      check: "PEGELONLINE publishes the archive errata and releases the obsolete flags",
      async verify(store) {
        const rows = (await readJsonArray(errataPath(store))) ?? [];
        const stations = await readRows(stationsPath(store));
        const problems = unpublished(rows as object[], stations, "pegelonline", errata);
        if (problems.length) throw new Error(problems.join("\n"));

        const reader = errataReader(() => store, store);
        for (const id of [
          "pegelonline-eichhorst-zero",
          "pegelonline-rechtenfleth-2026-11-11",
          "pegelonline-nienburg-2026-11-06",
        ]) {
          const entry = errata.find((e) => e.id === id);
          if (!entry?.check) throw new Error(`${id} has no check`);
          await entry.check(reader, entry);
        }

        const released = [
          [
            "pegelonline/4970030",
            "2026-11-11",
            "2026-11-12",
            "2026-11-11T08:33Z",
            "2026-11-11T11:29Z",
            160,
          ],
          [
            "pegelonline/47900118",
            "2026-11-06",
            "2026-11-08",
            "2026-11-06T00:00Z",
            "2026-11-08T00:00Z",
            145,
          ],
        ] as const;
        for (const [id, since, until, start, end, minimum] of released) {
          const from = Date.parse(start);
          const to = Date.parse(end);
          const clear = (await reader.levels(id, since, until)).filter(
            (row) =>
              row.time >= from &&
              row.time < to &&
              row.flag < Flag.suspect &&
              row.flag === row.source_flag,
          ).length;
          if (clear < minimum) throw new Error(`${id} has only ${clear} released archive flags`);
        }
      },
    },
  ],
} satisfies Migration;
