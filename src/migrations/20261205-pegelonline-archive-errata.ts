import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkArchiveCorrection } from "../sources/pegelonline/archive-corrections.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

const ids = [
  "pegelonline-eichhorst-zero",
  "pegelonline-rechtenfleth-2026-11-11",
  "pegelonline-nienburg-2026-11-06",
];

function corrections() {
  return ids.map((id) => {
    const entry = errata.find((e) => e.id === id);
    if (!entry) throw new Error(`${id} is missing`);
    return entry;
  });
}

export default {
  description: "Requalify PEGELONLINE archive readings and publish the errata",
  touches: ["pegelonline"],
  steps: [
    { ingest: "publish" },
    {
      check: "The public catalog exposes the replacement archive readings before flag changes",
      async verify(store) {
        await checkPublishedErrata(
          store,
          corrections().map((entry) => ({
            ...entry,
            async check(reader) {
              for (const id of entry.stations!)
                await checkArchiveCorrection(reader, id.split("/")[1]!, false);
            },
          })),
        );
      },
    },
    // Include Eichhorst so the public read-back can verify all three errata in this migration.
    { ingest: "requalify pegelonline 4970030,47900118,693320,693330 2026 2027" },
    {
      check: "The public store holds the archive readings with the flags recomputed",
      verify: (store) => checkPublishedErrata(store, corrections()),
    },
  ],
} satisfies Migration;
