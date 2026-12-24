import type { Migration } from "../jobs/migrations.ts";
import { errata } from "../sources/index.ts";
import { metadata } from "../sources/sepa/index.ts";
import { errataReader } from "../store/errata-reader.ts";
import { readPublishedStations } from "../store/parquet.ts";
import { stationsPath } from "../store/paths.ts";
import { readYears } from "../store/years.ts";

/** SEPA's gauges that report, and the one that stopped in 2020. */
const LIVE = [
  ...["116009", "116037", "133137", "133138", "133139", "14914", "234184", "234187", "336675"],
  ...["341339", "490749", "492364", "494728", "503411", "506171", "511674", "511675", "525180"],
  ...["536544", "536545", "557485"],
];
const GOUROCK = "363624";

/** The fewest hours of levels a gauge holds in a year: all but a few weeks of a settled one. */
const HOURS = 7_500;
/** Gourock's by year, whose record starts in September 2014 and ends in May 2020, with gaps in 2014 and 2015. */
const GOUROCK_HOURS: Record<number, number> = {
  2014: 2_000,
  2015: 6_500,
  2016: HOURS,
  2017: HOURS,
  2018: HOURS,
  2019: HOURS,
  2020: 2_900,
};

/** Errata whose checks read only what the steps load. */
const CHECKED = ["sepa-rothesay-zero", "sepa-gauge-datum-heights", "sepa-gourock-2014-drift"];

// Each step's years cost about 36 of SEPA's credits a gauge, and the two together stay under the 5,000 a day
// its documentation gives a caller with no key. Earlier years take the Ingest workflow a day's share at a time.
export default {
  description: "Load SEPA's tide gauges from 2023, and Gourock's whole record",
  touches: [metadata.id],
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    { ingest: `backfill ${metadata.id} all 2023 2027` },
    { ingest: `backfill ${metadata.id} ${GOUROCK} 2014 2021` },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "Every SEPA tide gauge is published on its own zero with levels in each year from 2023, and Gourock from 2014 to 2020",
      async verify(store) {
        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error("SEPA has no year inventory");
        const hours = new Map<string, number>();
        for (const { id, year, hours: held } of inventory.values())
          hours.set(`${id} ${year}`, (hours.get(`${id} ${year}`) ?? 0) + (held ?? 0));
        const published = new Map(
          (await readPublishedStations(stationsPath(store))).map((s) => [s.id, s]),
        );
        const holds = (sourceId: string, year: number, fewest: number) => {
          const id = `${metadata.id}/${sourceId}`;
          const row = published.get(id);
          if (!row) throw new Error(`${id} isn't published`);
          if (row.datum !== "GZ") throw new Error(`${id} is published on ${row.datum}, not GZ`);
          const held = hours.get(`${id} ${year}`) ?? 0;
          if (held < fewest) throw new Error(`${id} holds ${held} hours in ${year}, not ${fewest}`);
          if (Number(row.first?.slice(0, 4)) > year || !row.first)
            throw new Error(`${id} is published from ${row.first}, and holds ${year}`);
        };
        for (const id of LIVE)
          // 2026's hours depend on the day the backfill runs, which is after November.
          for (const year of [2023, 2024, 2025, 2026]) holds(id, year, HOURS);
        for (const [year, fewest] of Object.entries(GOUROCK_HOURS))
          holds(GOUROCK, Number(year), fewest);
        const reader = errataReader(() => store, store);
        for (const id of CHECKED) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
