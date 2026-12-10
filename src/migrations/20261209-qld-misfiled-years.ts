import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { checkPublishedErrata } from "../store/errata-reader.ts";

const IDS = ["qld-years-filed-under-another", "qld-tangalooma-2020-holds-shorncliffe"];

// The adapter refused the misfiled files before, so the store lacks the years they hold. Each
// backfill takes the UTC years that read them: a local year's first 10 hours fall in the UTC year before.
export default {
  description: "Read the Queensland years MSQ filed under another year's name",
  touches: ["qld"],
  steps: [
    { ingest: "backfill qld pinkenba 2015 2018 --refetch" },
    { ingest: "backfill qld tangalooma 2019 2022 --refetch" },
    { ingest: "backfill qld munna-point-noosa-river 2019 2022 --refetch" },
    { ingest: "compact qld --rebuild-bounds" },
    { ingest: "publish" },
    {
      check: "the Queensland misfiled-years errata read back from the published store",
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
