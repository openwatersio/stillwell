import {
  dayAfter,
  flaggedSpan,
  type ErrataFile,
  type Erratum,
  type StoreReader,
} from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { clocksGoBack, repeatedHours } from "./clock.ts";

/** A station's levels in the years from `since` to before `until`; throws when the store holds none. */
async function levels(store: StoreReader, id: string, since: number, until = since + 1) {
  const rows = await store.levels(id, `${since}-01-01`, `${until}-01-01`);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

/** The years to read at each station the entry lists, from `years`; throws for a station it has none for. */
function sample(e: Erratum, years: Record<string, [number, number?]>) {
  return e.stations!.map((id) => {
    const [since, until] = years[id] ?? [];
    if (since === undefined) throw new Error(`no year to read at ${id}`);
    return [id, since, until ?? since + 1] as const;
  });
}

/**
 * The runs of UTC days, `[since, until)`, on which West Bay Harbour's gauge falls toward its floor (erratum
 * `cco-west-bay-floor`, which says how they're picked).
 */
const WEST_BAY_FLOOR: [string, string][] = [
  ["2011-12-13", "2011-12-14"],
  ["2012-04-20", "2012-04-21"],
  ["2012-05-10", "2012-05-11"],
  ["2012-06-07", "2012-06-09"],
  ["2012-06-22", "2012-06-23"],
  ["2012-06-24", "2012-06-25"],
  ["2012-07-03", "2012-07-06"],
  ["2012-07-07", "2012-07-09"],
  ["2012-08-01", "2012-08-02"],
  ["2012-08-09", "2012-08-10"],
  ["2012-10-17", "2012-10-19"],
  ["2012-11-04", "2012-11-05"],
  ["2012-11-20", "2012-11-22"],
  ["2012-11-24", "2012-11-28"],
  ["2012-12-14", "2012-12-16"],
  ["2012-12-20", "2012-12-21"],
  ["2012-12-22", "2012-12-23"],
  ["2012-12-28", "2013-01-01"],
  ["2013-01-12", "2013-01-16"],
  ["2013-01-25", "2013-01-28"],
  ["2013-01-30", "2013-02-02"],
  ["2013-02-10", "2013-02-12"],
  ["2013-02-13", "2013-02-15"],
  ["2013-03-16", "2013-03-18"],
  ["2013-03-22", "2013-03-23"],
  ["2013-06-10", "2013-06-11"],
  ["2013-08-14", "2013-08-15"],
  ["2013-10-28", "2013-10-29"],
  ["2013-12-18", "2013-12-19"],
  ["2013-12-21", "2013-12-22"],
  ["2013-12-23", "2013-12-25"],
  ["2013-12-30", "2014-01-08"],
  ["2014-01-16", "2014-01-20"],
  ["2014-01-22", "2014-01-23"],
  ["2014-01-26", "2014-01-27"],
  ["2014-02-01", "2014-02-02"],
  ["2014-02-05", "2014-02-08"],
  ["2014-02-11", "2014-02-12"],
  ["2014-02-14", "2014-02-16"],
  ["2014-02-18", "2014-02-21"],
  ["2014-02-27", "2014-03-01"],
  ["2014-03-02", "2014-03-05"],
  ["2014-03-14", "2014-03-15"],
  ["2014-03-29", "2014-03-30"],
  ["2014-05-22", "2014-05-23"],
  ["2014-08-10", "2014-08-11"],
  ["2014-11-11", "2014-11-13"],
  ["2015-01-04", "2015-01-05"],
  ["2015-01-08", "2015-01-09"],
  ["2015-01-15", "2015-01-16"],
  ["2015-02-03", "2015-02-04"],
  ["2015-02-23", "2015-02-24"],
  ["2015-08-14", "2015-08-15"],
  ["2015-11-05", "2015-11-06"],
  ["2015-12-16", "2015-12-17"],
  ["2015-12-31", "2016-01-01"],
  ["2016-01-02", "2016-01-04"],
  ["2016-01-07", "2016-01-08"],
  ["2016-01-09", "2016-01-13"],
  ["2016-01-18", "2016-01-19"],
  ["2016-01-22", "2016-01-23"],
  ["2016-01-24", "2016-01-25"],
  ["2016-01-27", "2016-01-28"],
  ["2016-02-06", "2016-02-09"],
  ["2016-03-09", "2016-03-11"],
  ["2016-03-28", "2016-03-29"],
  ["2016-11-20", "2016-11-22"],
  ["2017-01-12", "2017-01-13"],
  ["2017-01-28", "2017-02-04"],
  ["2017-02-22", "2017-02-23"],
  ["2017-03-03", "2017-03-04"],
  ["2017-10-19", "2017-10-21"],
  ["2017-11-04", "2017-11-05"],
  ["2017-11-08", "2017-11-10"],
  ["2017-11-18", "2017-11-19"],
  ["2018-01-24", "2018-01-25"],
  ["2018-02-14", "2018-02-16"],
  ["2018-03-30", "2018-03-31"],
  ["2018-04-02", "2018-04-04"],
  ["2018-05-03", "2018-05-05"],
  ["2019-02-11", "2019-02-13"],
  ["2019-09-26", "2019-09-27"],
  ["2020-10-12", "2020-10-13"],
  ["2020-10-25", "2020-10-26"],
  ["2022-02-01", "2022-02-02"],
];

/** The runs of UTC days on which Lymington's gauge failed (erratum `cco-lymington-sensor-failures`). */
const LYMINGTON_FAILURES: [string, string][] = [
  ["2013-06-07", "2013-06-08"],
  ["2013-07-12", "2013-07-16"],
  ["2013-08-15", "2013-08-16"],
  ["2013-08-22", "2013-08-23"],
  ["2013-10-30", "2013-10-31"],
  ["2013-11-11", "2013-11-12"],
  ["2014-04-24", "2014-04-26"],
  ["2014-04-27", "2014-04-29"],
  ["2014-05-08", "2014-05-12"],
  ["2014-05-22", "2014-05-29"],
  ["2014-07-23", "2014-07-24"],
  ["2014-08-02", "2014-08-07"],
  ["2014-08-25", "2014-08-31"],
  ["2014-09-12", "2014-09-14"],
  ["2014-10-06", "2014-10-15"],
  ["2014-10-17", "2014-10-24"],
  ["2014-10-29", "2014-11-07"],
  ["2014-11-11", "2014-11-12"],
  ["2014-11-17", "2014-11-18"],
  ["2014-12-05", "2015-03-06"],
  ["2015-06-12", "2015-06-13"],
  ["2015-06-22", "2015-06-23"],
  ["2015-12-12", "2015-12-16"],
];

// Levels are stored to 0.1 mm, so −9.99999 reads back as −10.
const FILL = [99.999, -99.999, -10];

export default {
  errata: [
    {
      id: "cco-fill-values",
      stations: ["cco/86", "cco/88", "cco/90", "cco/93", "cco/117", "cco/126"],
      handling: "dropped",
      error:
        "CCO's levels hold fill values where a gauge sent nothing, with no flag: 999.9999 or −999.9999, and at some gauges exactly 99.999, −99.999, −10 or −9.99999. A year of Exmouth's has 16 readings of 999.9999 from 18:30 on 18 December 2019, Hastings Pier's 2019 has 2 on 19 June, and Swanage Pier's 2018 has 2 of −999.9999 on 23 April. Deal Pier has 3,249 readings of exactly ±99.999 between April 2012 and August 2020, Brighton 167 of −9.99999 between August 2018 and September 2020, and Arun Platform 1 on 10 February 2014. GESLA's records of CCO's gauges and CMEMS's copies of them hold such values too, and erratum `gesla-fill-values` and `cmems-fill-values` leave out only those outside the store's span. The store's span of −500 to 9,000 m admits 999.9999, 99.999 and −10, and its QC marks the rest doubtful or bad after the fact.",
      response:
        "A level of 999 m or more in either direction, or exactly 99.999, −99.999, −10 or −9.99999, is left out as missing, as is 9999. No tide reaches those, and no gauge here reads exactly −10 or −9.99999. A fetch counts the ones outside the store's span, and backfill writes a year of nothing else as its rows flagged `bad`.",
      evidence:
        "Every stored CCO reading, 13.1 million from 2005 to 2026, read on 2026-11-17: the sentinels above, found by the exact level. 999.9999 and −999.9999 were found in one year of readings at six sites, 2013 to 2020, read from the API on 2026-11-16: Deal Pier 2015, Arun Platform 2012, Brighton 2020, Swanage Pier 2018, Exmouth 2019 and Hastings Pier 2019. The other years of those, and the other sites, weren't scanned from the API.",
      reported: "2026-11-17",
      report:
        "Sent to the Channel Coastal Observatory's API team on 2026-11-17. The observatory said on 2026-11-18 that these were old raw readings and that its quality-controlled annual files now replace them at Deal, Brighton, Exmouth, Hastings and Swanage Pier; a missing valid reading is now null with its QC flag.",
      check: async (store, e) => {
        // The years the entry's error gives for each station.
        const years = sample(e, {
          "cco/117": [2019],
          "cco/126": [2019],
          "cco/93": [2018],
          "cco/86": [2012, 2021],
          "cco/88": [2018, 2021],
          "cco/90": [2014],
        });
        for (const [id, since, until] of years) {
          const fill = (await levels(store, id, since, until)).filter(
            (o) =>
              o.flag !== Flag.bad &&
              (Math.abs(o.level) >= 999 || FILL.some((f) => Math.abs(o.level - f) < 5e-5)),
          );
          if (fill.length)
            throw new Error(
              `the store holds ${fill.length} fill values at ${id} from ${since}, such as ${fill[0]!.level} at ${new Date(fill[0]!.time).toISOString()}`,
            );
        }
      },
    },
    {
      id: "cco-duplicate-stamps",
      stations: ["cco/87", "cco/95"],
      handling: "dropped",
      error:
        "For stretches of 2011 at West Bay Harbour, CCO sends each reading twice, stamped a second apart, as 11:20:02 and 11:20:03, with nearly the same level. West Bay Harbour has 6,513 such pairs, about 6,500 of them within 5 mm and about 6,150 within 2 mm, counted on the stored levels, which are single-precision. Lymington has a few more pairs a second apart, some within 5 mm.",
      response:
        "A reading within 2 seconds of the last one kept, with a level within 5 mm of it, is left out, so the first of each pair stays: about 6,500 readings. The rule applies at every site. A pair whose levels differ by more is kept.",
      evidence:
        "Every stored CCO reading, read on 2026-11-17, compared with the one before it at the same site: West Bay Harbour on 30 March 2011 has 11:20:02 and 11:20:03, 2.081 and 2.080 m, then 11:30:02 and 11:30:03, 2.099 m twice.",
      reported: "2026-11-17",
      report:
        "Sent to the Channel Coastal Observatory's API team on 2026-11-17. The observatory said on 2026-11-18 that West Bay Harbour's duplicates remain until its quality-controlled files are loaded. Port Isaac's, which the first report also named, are gone from its API.",
      check: async (store, e) => {
        const years = sample(e, {
          "cco/95": [2011],
          "cco/87": [2013, 2018],
        });
        for (const [id, since, until] of years) {
          const rows = await levels(store, id, since, until);
          const pairs = rows.filter(
            (o, i) =>
              i &&
              o.time - rows[i - 1]!.time <= 2000 &&
              // Stored levels are rounded to 0.1 mm, so a pair just over 5 mm apart can read as 5 mm.
              Math.abs(o.level - rows[i - 1]!.level) < 0.0049,
          );
          if (pairs.length)
            throw new Error(
              `the store holds ${pairs.length} ${id} readings within 2 s and 5 mm of the one before, from ${since} to ${until}, the first at ${new Date(pairs[0]!.time).toISOString()}`,
            );
        }
      },
    },
    {
      id: "cco-repeated-hour",
      stations: "every station",
      handling: "flagged",
      error:
        "On the last Sunday of October, when UK clocks go back, CCO's unchecked readings can put both of the hours that read 01:00 to 01:59 local onto one UTC hour. Readings of 01:00 to 01:59 UTC are stamped 00:00 to 00:59 there, and take the place of that hour's own readings or alternate with them, and the other hour is empty. Arun Platform's 28 October 2012 had 4.033 m at 00:09:43 and 2.837 m at 00:09:44, where CCO's checked record has them at 00:10 and 01:10. Some years put the pairs at 01:00 to 01:59 instead. Spring's change repeats no hour and isn't judged.",
      response:
        "00:00 to 02:00 UTC on the day the clocks go back is flagged `suspect`, keeping CCO's own flag as `source_flag`, unless each of the two hours holds readings of its own: where only one does, or two readings fall less than a minute apart. The adapter flags what it fetches and requalify what the store holds, so a refetch that brings both hours clears the flags.",
      evidence:
        "Every autumn change in the stored files of all 15 gauges, 1996 to 2026, read on 2026-11-28: of 250 with readings in the two hours, 235 hold them in only one hour, one holds them less than a minute apart in both (Lymington 2004), and 14 hold both, with CCO's current values at every stamp. One request per station and year to CCO's API the same day, for the four hours ending 03:00 UTC: for the 185 station-years that hold only 00:00 to 00:59 and that CCO has since flagged and now has both hours of, the values the store holds at 00:xx are the ones CCO now has at 01:xx in 138, every other one in 33, and in 14, mostly Scarborough's and Arun Platform's, CCO's checked values differ. A harmonic fit of the hours around each change puts the unchecked 00:xx readings of West Bay Harbour from 2021 to 2025 and of Penarth from 2021 to 2025, which CCO still sends there, an hour early too. GESLA's own records of CCO's gauges hold both hours where CCO's here hold one, apart from two partial days, Sandown Pier's in 2014 and Second Severn Crossing's in 2016, which CCO itself now has in the first hour alone. CMEMS's copies carry the error (erratum `cmems-cco-repeated-hour`).",
      check: async (store) => {
        // The two hours the clocks' change leaves in doubt, as the store holds them.
        const hours = async (id: string, year: number) => {
          const from = clocksGoBack(year);
          const day = new Date(from).toISOString().slice(0, 10);
          const rows = (await store.levels(id, day, dayAfter(day, 1))).filter(
            (o) => o.time < from + 2 * 3_600_000,
          );
          if (!rows.length)
            throw new Error(`the store holds no ${id} levels as ${year}'s clocks go back`);
          return rows;
        };
        for (const [id, year] of [
          ["cco/88", 2008],
          ["cco/87", 2006],
          ["cco/95", 2016],
          ["cco/119", 2025],
        ] as const) {
          const rows = await hours(id, year);
          if (!repeatedHours(rows).length)
            throw new Error(
              `${id} now holds both hours as ${year}'s clocks go back, so CCO's change is in`,
            );
          const missed = rows.filter((o) => o.flag < Flag.suspect);
          if (missed.length)
            throw new Error(
              `${missed.length} of ${id}'s ${rows.length} levels in ${year}'s repeated hour aren't suspect`,
            );
        }
        // Herne Bay's 1997 holds both hours, and stays as CCO sent it.
        const sound = await hours("cco/89", 1997);
        if (repeatedHours(sound).length || sound.every((o) => o.flag >= Flag.suspect))
          throw new Error("cco/89's sound hours in 1997 are flagged");
      },
    },
    {
      id: "cco-west-bay-floor",
      stations: ["cco/95", "gesla/west_bay_harbour-wbh-gbr-cco"],
      days: WEST_BAY_FLOOR,
      handling: "flagged",
      error:
        "On days from December 2011 to February 2022, West Bay Harbour's gauge falls to a floor between about −0.18 and 0.2 m above chart datum and sits there or scatters above it, at low water and at other states of the tide. On 22 January 2016 it reads the floor for hours across a high water. CCO flags none of it. GESLA's record of the gauge holds the same values, many of them unflagged.",
      response:
        "Each UTC day on which the fault shows is flagged `suspect` whole, keeping each record's own flag as `source_flag`, since the fall into the floor and the recovery read as tide. A day on which the fault shows only near low water, such as 9 or 10 February 2016, isn't picked, and its readings keep QC's flags.",
      evidence:
        "The store's levels, read on 2026-11-28, against the standard set of constituents fitted to the gauge's hourly readings of 2021 to 2025: the days are those with at least three readings both under 0.3 m and more than 0.7 m below the fit. That is 149 days in 85 runs, none after February 2022. Spring low waters reach 0 m smoothly on days such as 11 March 2016, so a level alone can't tell the floor from the tide. A shallower threshold than 0.7 m picks days of 2023 to 2026, which read soundly. GESLA's copy holds 19,204 of the 19,252 readings the two share on 146 of the days. CMEMS's record of the gauge starts in 2024, after the last. At 380 of the readings that pick 94 of the days, West Bay reads a median 1.48 m below its fit while Weymouth, 25 km east (GESLA's copy of BODC's record), reads 0.08 m above a fit of its own, so no surge explains them; on 14 February 2013, 14 March 2014 and 1 February 2022 Weymouth reads low too, and a surge may account for part.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          const rows = await store.levels(id, "2016-01-22", "2016-01-23");
          if (rows.filter((o) => o.level < 0.2).length < 20)
            throw new Error(`${id} no longer holds its floor on 22 January 2016`);
        }
      },
    },
    {
      id: "cco-lymington-sensor-failures",
      stations: [
        "cco/87",
        "cmems/LymingtonTG",
        "gesla/lymington-lym-gbr-cco",
        "gesla/lymingtontg-lym-gbr-cmems",
      ],
      days: LYMINGTON_FAILURES,
      handling: "flagged",
      error:
        "Between June 2013 and December 2015, Lymington's gauge failed for days to months at a time: it reads about 9.66, 8.76 or 11.26 m above chart datum with no tide, steps between whole values, drops to about −0.19 m, or sits about 2 m high, at a gauge whose sound years rarely pass 4.1 m.",
      response:
        "Each UTC day of a failure is flagged `suspect` whole, keeping each record's own flag as `source_flag`. A refetch keeps the days flagged. The entry stays while any record it lists lacks flags of its own for the failures: a refetch brings CCO's flags to `cco/87` only, not to the copies.",
      evidence:
        "The store's levels and CCO's API answers for 2013 to 2015, read on 2026-11-28: the days are those on which CCO now flags at least half the stored readings 4, 7, 8 or 9, or the store holds a reading above 5 m. That is 162 days in 23 runs, with 18,495 of their 21,439 readings flagged by CCO. Outside the runs CCO flags 2,918 more of the readings the store held: 1,602 bad (4 or 8) and 576 doubtful (7), which keep those flags, and 740 it sends with no value. Its API also no longer lists about 3,400 stamps of 2013 to 2015 that the store held, most of them a minute off the 10-minute grid. A refetch drops both from `cco/87` in each month CCO sends values for. It sends none for February 2015, so the store keeps its 3,834 readings of that month. GESLA's record of the gauge, and CMEMS's copy with GESLA's copy of that, hold the same values on 134 of the days, at every time they share: 17,008, 15,121 and 17,008 readings. Each leaves about 2,000 of them unflagged.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!) {
          const rows = await store.levels(id, "2014-08-29", "2014-08-30");
          if (!rows.some((o) => Math.abs(o.level - 11.26) < 0.001))
            throw new Error(`${id} no longer holds 11.26 m on 29 August 2014`);
        }
      },
    },
  ],
  questions: [
    {
      id: "cco-qc-west-bay-penarth",
      stations: ["cco/95", "cco/119"],
      question:
        "When will the quality-controlled annual files for West Bay Harbour and Penarth be loaded into the API? Both still hold the earlier readings, with placeholder values and no flags from before 2026.",
      why: "The store re-reads those two gauges' history through the API once the files are loaded, which drops their placeholder values and brings in the flags, and lets `cco-duplicate-stamps` retire at West Bay Harbour.",
      meanwhile:
        "The store keeps the readings it holds, drops placeholder values and duplicate stamps as the adapter finds them, and leaves the other gauges' history as it is. The history re-read waits until the files are loaded.",
      asked: "2026-11-19",
      answer:
        "The Channel Coastal Observatory answered on 2026-11-20 that West Bay Harbour's quality-controlled files had not been loaded yet and it would say when they were. For Penarth, it said to use the annual quality-controlled files for 2017 to 2025 and monthly files for 2026: the tide and wave readings share one table and one flag column, so it had not loaded the older tide files into the API and had no date for separating them. On 2026-11-21 it said West Bay Harbour was still unchanged.",
    },
    {
      id: "cco-truncated-answer",
      stations: ["cco/89"],
      question:
        "A request for Herne Bay's tides for the year ending 31 December 2003 (`duration=8760`) once came back cut off after about 10 MB, in the middle of a reading, with status 200. Two repeats returned the full 29.7 MB. Is a very large answer cut off when the server is busy, and is a shorter window safer?",
      why: "The adapter reads a year at a time, as the observatory's page allows. A cut-off body fails to parse. If the observatory says to ask for less, the adapter shortens its windows.",
      meanwhile: "A cut-off answer fails to parse and the run stops; a rerun reads the year again.",
      asked: null,
      answer: null,
    },
  ],
  retired: ["cco-empty-window-answers", "cco-west-bay-position"],
} satisfies ErrataFile;
