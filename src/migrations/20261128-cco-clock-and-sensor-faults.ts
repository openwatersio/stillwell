import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const IDS = [
  "cco-repeated-hour",
  "cco-west-bay-floor",
  "cco-lymington-sensor-failures",
  "cmems-cco-repeated-hour",
];

export default {
  description: "Flag CCO's repeated clock-change hour and the faults of two of its gauges",
  steps: [
    { ingest: "requalify cco all 1996 2027", timeout: 240 },
    // The copies of West Bay Harbour's and Lymington's faults.
    { ingest: "requalify gesla west_bay_harbour-wbh-gbr-cco 2011 2023" },
    { ingest: "requalify gesla lymington-lym-gbr-cco,lymingtontg-lym-gbr-cmems 2013 2016" },
    { ingest: "requalify cmems LymingtonTG 2013 2016" },
    // CMEMS's copies of the repeated hour, and GESLA's copies of those.
    {
      ingest:
        "requalify cmems BrightonTG,DealPierTG,ExmouthTG,HastingsPierTG,HerneBayTG,LymingtonTG,PortIsaacTG,SandownPierTG,ScarboroughTG,SecondSevernCrossingTG,SwanagePierTG,WestBayHarbourTG,WhitbyHarbourTG 2024 2027",
    },
    {
      ingest:
        "requalify gesla brightontg-bri-gbr-cmems,dealpiertg-dea-gbr-cmems,exmouthtg-exm-gbr-cmems,hastingspiertg-has-gbr-cmems,hernebaytg-her-gbr-cmems,lymingtontg-lym-gbr-cmems,portisaactg-por-gbr-cmems,sandownpiertg-san-gbr-cmems,scarboroughtg-sca-gbr-cmems,secondseverncrossingtg-sec-gbr-cmems,swanagepiertg-swa-gbr-cmems,westbayharbourtg-wes-gbr-cmems,whitbyharbourtg-whi-gbr-cmems 2024 2027",
    },
    { ingest: "publish" },
    {
      check: "the four errata read back",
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
