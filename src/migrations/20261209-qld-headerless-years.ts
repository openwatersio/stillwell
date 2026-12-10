import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

const IDS = [
  "qld-years-without-header",
  "qld-townsville-2020-no-reading",
  "qld-cape-ferguson-clock-drift",
];

// The adapter refused the headerless files before, so the store's MSQ records start in about 2020.
// The backfill starts in UTC 1995 for the first 10 hours of local 1996. Townsville's 2020 is read
// again, for the 9.999 levels the store kept from it.
export default {
  description: "Read the Queensland archive years whose files have no header",
  touches: ["qld"],
  steps: [
    { ingest: "backfill qld all 1995 2020 --with-inactive" },
    // Without --refetch the backfill skips 2020 as already complete.
    { ingest: "backfill qld townsville 2020 2021 --refetch" },
    { ingest: "compact qld --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the Queensland headerless-years errata read back from the published store",
      async verify(store) {
        const entries = IDS.map((id) => {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          return e;
        });
        await checkPublishedErrata(store, entries);
      },
    },
  ],
} satisfies Migration;
