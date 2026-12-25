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
const ROTHESAY = "133139";

/** The first year loaded for every live gauge. */
const SINCE = 2023;
const HOUR_MS = 3_600_000;
/** The hours of a year a gauge may lack, about seven weeks, and so the fewest one that has ended holds. */
const LACKING = 1_260;
const HOURS = 365 * 24 - LACKING;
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

/**
 * The years before 2023 that the flagged errata's spans and the errata's checks read, as gauges and `[first, last)`
 * years. Two hold no flagged span: Newport's 2012, which a check compares with, and Rothesay's 2016, when its zero moved.
 */
const ERRATA_YEARS: [string, number, number][] = [
  ["116037", 1995, 1996],
  ["116037", 1997, 1998],
  ["133139", 1998, 2000],
  ["116037", 1999, 2001],
  ["133137,133139", 2002, 2004],
  ["14914", 2002, 2003],
  ["116037,133137", 2004, 2005],
  ["133138", 2005, 2007],
  ["133139", 2006, 2008],
  ["116037", 2007, 2008],
  ["14914", 2007, 2010],
  ["336675", 2008, 2009],
  ["116037", 2010, 2011],
  ["14914,336675", 2012, 2013],
  ["116009,133139", 2016, 2017],
  ["506171", 2018, 2020],
  ["14914", 2020, 2022],
];

// SEPA charges about 36 credits for a gauge's year, or as much of it as has passed. It doesn't state the daily allowance
// of a caller that names itself in Referer, which every other run here shares. In December 2026 the steps cost about
// 4,350, and each ten days of 2027 add 21. A step SEPA refuses for credits fails, keeps the years it wrote, and waits for a maintainer to dispatch `retry` or
// for a fix to merge. `--skip-written` then leaves those years out. A year that hasn't begun costs nothing.
export default {
  description:
    "Load SEPA's tide gauges from 2023, Gourock's whole record, and the years its errata read",
  touches: [metadata.id],
  fixed:
    "SEPA counts credits by the host in Referer, so the adapter sends stillwell.openwaters.io, not github.com, whose credits other callers share",
  steps: [
    { ingest: `stations ${metadata.id} --no-publish` },
    ...ERRATA_YEARS.map(([ids, first, end]) => ({
      ingest: `backfill ${metadata.id} ${ids} ${first} ${end} --skip-written`,
    })),
    { ingest: `backfill ${metadata.id} ${GOUROCK} 2014 2021 --skip-written` },
    { ingest: `backfill ${metadata.id} all ${SINCE} 2026 --skip-written` },
    // 2027 is there for a run after New Year, which would otherwise leave its first days to the poller. Neither year is
    // skipped, since 2026 written in December and retried in January would lack its last days.
    { ingest: `backfill ${metadata.id} all 2026 2028` },
    { ingest: `compact ${metadata.id} --rebuild-bounds` },
    { ingest: "publish" },
    {
      check:
        "SEPA's 22 tide gauges and no other are published on their own zeros, with levels in each year from 2023, in Gourock's from 2014 to 2020 and in those the errata read, and in no other year, and every SEPA erratum's check passes",
      async verify(store) {
        const inventory = await readYears(store, metadata.id);
        if (!inventory) throw new Error("SEPA has no year inventory");
        const hours = new Map<string, number>();
        for (const { id, year, hours: held } of inventory.values()) {
          if (year === null) throw new Error(`${id}'s files are still being written`);
          hours.set(`${id} ${year}`, (hours.get(`${id} ${year}`) ?? 0) + (held ?? 0));
        }
        const published = new Map(
          (await readPublishedStations(stationsPath(store)))
            .filter((s) => s.source === metadata.id)
            .map((s) => [s.id, s]),
        );
        const gauges = new Set([...LIVE, GOUROCK].map((id) => `${metadata.id}/${id}`));
        const extra = [...published.keys()].filter((id) => !gauges.has(id));
        if (extra.length) throw new Error(`${extra.join(", ")} is published, and wasn't expected`);
        const expected = new Set<string>();
        const holds = (sourceId: string, year: number, fewest: number) => {
          const id = `${metadata.id}/${sourceId}`;
          expected.add(`${id} ${year}`);
          const row = published.get(id);
          if (!row) throw new Error(`${id} isn't published`);
          if (row.datum !== "GZ") throw new Error(`${id} is published on ${row.datum}, not GZ`);
          const held = hours.get(`${id} ${year}`) ?? 0;
          if (held < fewest) throw new Error(`${id} holds ${held} hours in ${year}, not ${fewest}`);
          if (held && (!row.first || Number(row.first.slice(0, 4)) > year))
            throw new Error(`${id} is published from ${row.first}, and holds ${year}`);
        };
        const now = Date.now();
        const thisYear = new Date(now).getUTCFullYear();
        const passed = (now - Date.UTC(thisYear, 0, 1)) / HOUR_MS;
        for (const id of LIVE) {
          for (let year = SINCE; year < thisYear; year++) holds(id, year, HOURS);
          // In its first weeks a year may hold little yet, or nothing on its first day.
          holds(id, thisYear, Math.max(passed > 14 * 24 ? 1 : 0, Math.floor(passed) - LACKING));
        }
        for (const [year, fewest] of Object.entries(GOUROCK_HOURS))
          holds(GOUROCK, Number(year), fewest);
        // A flagged span's check passes with some of its years missing, so each is looked for here.
        for (const [ids, first, end] of ERRATA_YEARS)
          for (const id of ids.split(","))
            for (let year = first; year < end; year++) holds(id, year, 1);
        const unasked = [...hours.keys()].filter((key) => !expected.has(key));
        if (unasked.length)
          throw new Error(`the store holds ${unasked.join(", ")}, never asked for`);

        const reader = errataReader(() => store, store);
        const rothesay = `${metadata.id}/${ROTHESAY}`;
        const epochs = (await reader.station(rothesay))?.epochs ?? [];
        for (const [i, year] of [2007, 2016].entries()) {
          const rows = await reader.levels(rothesay, `${year}-01-01`, `${year + 1}-01-01`);
          if (!rows.length || rows.some((o) => o.epoch !== epochs[i]?.id))
            throw new Error(`${rothesay}'s ${year} levels aren't all in its datum epoch ${i + 1}`);
        }
        const own = errata.filter((e) => e.source === metadata.id);
        if (!own.length) throw new Error("SEPA has no errata to check");
        for (const e of own) {
          if (!e.check) throw new Error(`${e.id} has no check`);
          await e.check(reader, e).catch((error: Error) => {
            throw new Error(`${e.id}: ${error.message}`, { cause: error });
          });
        }
      },
    },
  ],
} satisfies Migration;
