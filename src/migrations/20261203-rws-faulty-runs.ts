import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "rws-petten-meetraai3-2012-zero",
  "rws-petten-meetraai16-2002-march-levels",
  "rws-petten-meetraai17-2009-spring-levels",
  "rws-petten-meetraai18-2009-spring-levels",
  "rws-petten-meetraai18-2003-may-levels",
  "rws-petten-meetraai16-2012-levels",
  "rws-petten-meetraai3-stray-days",
  "rws-petten-meetraai3-2012-january-levels",
  "rws-petten-meetraai6-1995-held",
  "rws-petten-meetraai18-2005-value",
  "rws-petten-meetraai6-low-water-floor",
  "rws-petten-meetraai67-low-water-floor",
  "rws-nieuwegein-doorslag-flow-meter",
  "rws-2009-not-water-levels",
  "rws-zuidwillemsvaart-sluis11-three-waters",
  "rws-sluis15-zuidwillemsvaart-two-waters",
  "rws-wilhelminakanaal-two-waters",
  "rws-wilhelminakanaal-sluisi-other-water",
  "rws-westervoort-geul-2013-ijssel",
  "rws-eisdenmazenhove-2026-swap",
  "rws-eemdijk-flow-meter",
  "rws-maastricht-sintpieter-float-high",
  "rws-tennesseehaven-hour-early",
];

const meetraai = ["3", "6", "16", "17", "18", "67"].map((n) => `petten.meetraai${n}`).join(",");
const eisden = ["maas", "maesbempdergreend"].map((n) => `eisdenmazenhove.${n}`).join(",");
const copies = ["03", "16", "17", "18"].map((n) => `petten_meetraai_${n}-pet-nld-rws`).join(",");

export default {
  description: "Flag more faulty water levels at Rijkswaterstaat gauges",
  steps: [
    { ingest: `requalify rws ${meetraai} 1994 2014` },
    { ingest: `requalify gesla ${copies} 1999 2014` },
    { ingest: "requalify rws nieuwegein.doorslag 2021 2025" },
    { ingest: "requalify rws alblasserdam,delden.sluis.schuif1,haringvlietbrug.1 2009 2010" },
    { ingest: "requalify gesla alblasserdam-alb-nld-rws,haringvlietbrug_1-har-nld-rws 2009 2010" },
    { ingest: "requalify rws zuidwillemsvaart.sluis11,sluis15.zuidwillemsvaart 1987 2015" },
    {
      ingest:
        "requalify rws wilhelminakanaal.sluisi,wilhelminakanaal.sluisiii,wilhelminakanaal.sluisiv 2003 2015",
    },
    { ingest: "requalify rws westervoort.hondsbroekschepleij.geul 2013 2014" },
    { ingest: `requalify rws ${eisden} 2026 2027` },
    { ingest: "requalify rws maastricht.sintpieter 2016 2021" },
    { ingest: "requalify rws tennesseehaven 2005 2023" },
    { ingest: "requalify gesla tennesseehaven-ten-nld-rws 2005 2023" },
    // Reads the float gauge in place of the flow meter, whose values the stored years hold.
    { ingest: "backfill rws eemdijk 2021 2025 --refetch", timeout: 120 },
    { ingest: "publish" },
    {
      check: "the new errata read back",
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
