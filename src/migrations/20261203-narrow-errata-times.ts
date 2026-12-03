import { dayAfter, type Erratum } from "../errata.ts";
import { Flag } from "../schema.ts";
import { errata } from "../sources/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";
import type { StoreReader } from "../errata.ts";

const IDS = [
  "cmems-kornwerderzand-2025-10-05-ramp",
  "cmems-kornwerderzand-2026-07-26-off",
  "cmems-wangerooge-west-2026-dropout",
  "gesla-kornwerderzand-2025-10-05-ramp",
  "linz-boat-cove-sensor-fault-2014",
  "linz-fishing-rock-sensor-fault",
  "linz-kaikoura-uplift",
  "marine-institute-castletownbere-2026-offsets",
  "marine-institute-kilrush-2024-offset",
  "marine-institute-kilrush-2025-01-09-offset",
  "marine-institute-kilrush-2025-08-09-offset",
  "marine-institute-malin-head-2026-may-offset",
  "marine-institute-malin-head-2026-offset",
  "pegelonline-rechtenfleth-2026-11-11",
  "pegelonline-schillig-2026-dropout",
  "pegelonline-wangerooge-west-2026-dropout",
  "refmar-le-havre-tgb-2026-09-dropouts",
  "rws-petten-meetraai3-2012-zero",
];

/**
 * Throws unless the part of each narrowed day outside the entry's times reads
 * back unflagged. QC flags a few of those values on its own, so one in ten may
 * stay suspect. A row with no source flag isn't counted, since whether its flag
 * is the source's isn't known.
 */
export async function released(store: StoreReader, e: Erratum) {
  const days = [
    e.from && { day: e.since!, outside: (t: number) => t < Date.parse(e.from!) },
    e.to && { day: dayAfter(e.until!, -1), outside: (t: number) => t >= Date.parse(e.to!) },
  ].filter((d) => !!d);
  for (const station of e.stations!)
    for (const { day, outside } of days) {
      const rows = (await store.levels(station, day, dayAfter(day, 1))).filter(
        (o) => outside(o.time) && o.source_flag !== undefined && o.source_flag < Flag.suspect,
      );
      const stuck = rows.filter((o) => o.flag >= Flag.suspect).length;
      if (!rows.length || stuck > rows.length / 10)
        throw new Error(
          `${stuck} of ${station}'s ${rows.length} levels on ${day} outside ${e.id}'s times are still suspect`,
        );
    }
}

export default {
  description: "Unflag sound water levels on the first and last days of errata spans",
  steps: [
    { ingest: "requalify cmems KornwerderzandBuitenTG,KornwerderzandTG 2025 2027" },
    { ingest: "requalify cmems MalinHead,WangeroogeTG 2026 2027" },
    {
      ingest:
        "requalify gesla kornwerderzandbuitentg-kor-nld-cmems,kornwerderzandtg-kor-nld-cmems 2025 2026",
    },
    { ingest: "requalify gesla kilrush_lough-kil-irl-mi_c 2024 2026" },
    {
      ingest:
        "requalify gesla castletownbere_port-cas-irl-mi_c,malin_head_portmore_pier-mal-irl-mi_c 2026 2027",
    },
    { ingest: "requalify gesla petten_meetraai_03-pet-nld-rws 2012 2013" },
    { ingest: "requalify linz KAIT,RBCT,RFRT 2014 2018" },
    { ingest: "requalify marine-institute kilrush-lough 2024 2026" },
    {
      ingest: "requalify marine-institute castletownbere-port,malin-head-portmore-pier 2026 2027",
    },
    { ingest: "requalify pegelonline 4970030,9420040,9430030 2026 2027" },
    { ingest: "requalify refmar 6372 2026 2027" },
    { ingest: "requalify rws petten.meetraai3 2012 2013" },
    { ingest: "publish" },
    {
      check: "the narrowed errata spans read back flagged, and the sound values beside them don't",
      async verify(store) {
        const reader = errataReader(() => store, store);
        for (const id of IDS) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
          await released(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
