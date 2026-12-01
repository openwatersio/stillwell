import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "rws-petten-transects-2000",
  "rws-petten-transects-2001-clock",
  "rws-petten-transects-2002-october-clock",
  "rws-petten-transects-2002-november-clock",
  "rws-petten-zuid-2010-may-clock",
  "rws-petten-zuid-2010-spring-clock",
  "rws-petten-zuid-2011-lag",
  "rws-petten-zuid-2013-clock",
  "rws-petten-foreshore",
  "rws-borndiep-three-series",
];

const meetraai = (...n: string[]) => n.map((x) => `petten.meetraai${x}`).join(",");
const copies = (...n: string[]) => n.map((x) => `petten_meetraai_${x}-pet-nld-rws`).join(",");

export default {
  description: "Flag faulty water levels at the Petten and Borndiep gauges",
  steps: [
    {
      ingest: `requalify rws ${meetraai("3", "6", "7", "8", "16", "17", "18")},petten.zuid 1997 2014`,
    },
    { ingest: "requalify rws borndiep 2007 2009" },
    {
      ingest: `requalify gesla ${copies("03", "06", "07", "08", "16", "17", "18")},petten_zuid-pet-nld-rws,petten_zuid-pettzd-nld-rws_hist 1997 2014`,
    },
    { ingest: "requalify gesla borndiep-bor-nld-rws 2007 2009" },
    { ingest: "publish" },
    {
      check: "the Petten and Borndiep errata read back",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
