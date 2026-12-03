import {
  flaggedSpan,
  impossibleDropped,
  medianGap,
  splitInto,
  type ErrataFile,
} from "../../errata.ts";

export default {
  errata: [
    {
      id: "cdec-fall-back-clock",
      stations: "every station",
      handling: "corrected",
      error:
        "CDEC's pages say its times are PST, but they follow daylight saving. On the day it ends, CDEC sends the repeated hour once, as standard time, and its clock switches to standard time at 00:30, 00:45 or 01:00, so a 00:30 or 00:45 stamp can be either daylight or standard time.",
      response:
        "The adapter reads the stamps after the level's jump across the skipped hour as standard time and the ones before it as daylight time, so a 00:30 or 00:45 reading follows the clock it was taken on. Where no jump stands out, or the reply doesn't cover the hour, it drops the stamps from 00:30 to 01:00. The poller's later window fills them in once its reply covers the hour.",
      evidence:
        "Fisherman's Cut's stage, a gauge the store doesn't hold, against DWR's record of it (B95050Q, PST all year): the clock switched at 00:30 in 2018 and at 00:45 in 2017, 2019 and 2021 to 2023, and no jump stood out in 2020 and 2024. Martinez's 2025 stage drops 1.25 ft from 00:30 to 00:45. Applied to the fall-back day of each of the store's 41 stations for 2018 to 2025 (a day counts when a station has 40 or more readings), the rule put the switch at 01:00, with every 00:xx stamp in daylight time, at 25 to 32 stations a year (of 28 to 36 with readings), at 00:45 at 0 to 7, never at 00:30, and dropped the stamps at 0 to 3. Which stations switched at 00:45 differs by year. No station other than Fisherman's Cut has been checked against another agency's record.",
      reported: null,
      report: null,
      check: async (store) => {
        const day = (await store.levels("cdec/MRZ", "2025-11-02", "2025-11-03")).map((l) =>
          new Date(l.time).toISOString(),
        );
        if (!day.includes("2025-11-02T08:45:00.000Z"))
          throw new Error("cdec/MRZ has no reading at 00:45 PST on 2 November 2025");
        if (day.includes("2025-11-02T07:45:00.000Z"))
          throw new Error("cdec/MRZ has a reading at 00:45 PDT on 2 November 2025");
      },
    },
    {
      id: "cdec-fill-values",
      stations: [
        "cdec/DLC",
        "cdec/FAL",
        "cdec/GSS",
        "cdec/HLT",
        "cdec/HOL",
        "cdec/LPS",
        "cdec/ORQ",
        "cdec/OSJ",
        "cdec/PRI",
        "cdec/SDC",
        "cdec/SSS",
        "cdec/SUT",
        "cdec/TRN",
        "cdec/VCU",
      ],
      since: "2004-01-01",
      handling: "dropped",
      error:
        "These 14 CDEC stations hold levels no gauge can read, outside the store's span of −500 to 9,000 m: 8,131 values in 23 station-years from 2004 to 2009, all −7,999 ft (−2,438.095 m) or −99,999 ft (−30,479.695 m).",
      response:
        "The store leaves out a level outside its span (`SPAN_M` in src/span.ts) wherever it fetches levels, and requalify drops any it holds. Backfill writes a year of nothing else as its rows flagged `bad`, and requalify and compaction keep such a file, with a warning.",
      evidence:
        "A scan of the range of levels in every year file of every source in the store (335,320 files) found 383 holding a level outside the span, which were then read in full; each of them also has a `bad` value, as QC flags every level outside the span.",
      // DLC's 2005 file held fill values among real levels: they're left out, or kept flagged bad where nothing else is left.
      check: (store) => impossibleDropped(store, "cdec/DLC", 2005),
    },
    {
      id: "cdec-lib-early-zero-moves",
      stations: ["cdec/LIB", "gesla/liberty_island_at_approx_cntr_s_end-lib-usa-cdwr"],
      since: null,
      until: "2015-01-30",
      handling: "flagged",
      error:
        "CDEC's Liberty Island stage (LIB) moves between zeros from December 2010 to January 2015, by 0.07 to 4.6 m at a time, with no change of datum marked.",
      response:
        "Everything before 30 January 2015 is flagged `suspect`, keeping the source's own flag as `source_flag`. The hour from 07:00 UTC on each day the record splits falls in neither epoch. The record splits into datum epochs on 20 October 2011, the largest move, and on 29 January 2015, from which the stage is on one zero. Neither epoch before 2015 has an offset to today's zero, since each holds more than one.",
      evidence:
        "Daily mean stage less USGS's Cache Slough at Ryer Island (`usgs/11455350`, 3.5 km away): −0.31 m in December 2010 and January 2011, moving to −0.46 m by September; 0.03 m from 5 to 19 October 2011; 4.57 to 4.60 m from 21 October, after the stage rises from 1.18 to 5.79 m between 22:45 and 23:15 UTC on the 20th; 4.40 m from 1 November and 4.61 m from 23 November; 4.73 m from early July 2013; 5.05 m from 27 August 2014, 4.95 to 5.01 m in January 2015; and 5.33 m from 30 January 2015. USGS's Deep Water Ship Channel gauge (`usgs/11455335`, 2.2 km) shows the same moves, and the two USGS gauges stay 5.75 to 5.84 m apart. The lows also stop at 5.76 m from late November 2014 to 28 January 2015, as at a sensor's floor. From 1 February 2015, where USGS's `11455315` record of the site begins, the two agree to the millimeter.",
      reported: null,
      report:
        "Not sent. To ask CDEC and DWR: what zero or sensor changes Liberty Island's stage had from 2010 to January 2015, and whether corrected values exist.",
      check: async (store, e) => {
        // The GESLA copy's next days are flagged by an erratum of its own.
        const [original, copy] = e.stations!;
        await flaggedSpan(store, e, [original!]);
        await flaggedSpan(store, e, [copy!], { untilDay: false });
        await splitInto(
          store,
          "cdec/LIB",
          ["2011-10-20T08:00:00Z", "2015-01-29T08:00:00Z", "2019-10-08T08:00:00Z"],
          [null, null, -5.188, 0],
        );
        const gap = async (since: string, until: string) =>
          medianGap(store, "usgs/11455350", "cdec/LIB", since, until);
        const step =
          (await gap("2012-01-01", "2012-03-01")) - (await gap("2011-08-01", "2011-09-01"));
        if (step < 4.9 || step > 5.2)
          throw new Error(
            `Liberty Island against Ryer Island steps ${step.toFixed(2)} m from August 2011 to early 2012, not about 5.06`,
          );
      },
    },
    {
      id: "cdec-lib-2019-zero",
      stations: ["cdec/LIB"],
      since: "2015-01-29",
      until: "2019-10-08",
      handling: "corrected",
      error:
        "CDEC's Liberty Island stage (LIB) from 29 January 2015 to 8 October 2019 reads 5.19 m higher than on today's zero, with no change of datum marked. USGS's record of the same gauge (`11455315`) moves to today's zero on 20 September 2018, over a year earlier.",
      response:
        "The record splits into a datum epoch on 8 October 2019, and the epoch from 29 January 2015 converts to today's zero by adding −5.188 m. The values stay as served.",
      evidence:
        "The stage drops from 7.07 m at 07:45 UTC to 1.91 m at 08:15 on 8 October 2019. CDEC's values equal USGS's `11455315` to the millimeter from February 2015 to June 2017 and from October 2019, at most hours; from February to September 2019 CDEC is 5.188 m higher (median; 10th and 90th percentiles 5.187 and 5.191 m). CDEC holds nothing from 14 June 2017 to 22 February 2019. CDEC's station page says the stage comes through USGS's service. Against gauges of their own, CDEC less DWR's Sacramento River at Rio Vista Bridge (`dwr/B91212`, 9 km away) has monthly medians of 5.17 to 5.33 m from February 2015 to September 2019, the high-water months of January and February 2017 aside, and within 0.02 m of 0 from October 2019, July 2020 aside; against `usgs/11455350` they are 5.30 to 5.38 m from February 2015 to April 2019, those two months aside. USGS's own move is not among this erratum's stations.",
      reported: null,
      report:
        "Not sent. To ask CDEC and DWR: whether the 8 October 2019 change of Liberty Island's stage is a datum change, what its size is, and why it follows USGS's by a year.",
      check: async (store) => {
        const gap = (since: string, until: string) =>
          medianGap(store, "usgs/11455315", "cdec/LIB", since, until);
        const [before, after] = [
          await gap("2019-03-01", "2019-09-01"),
          await gap("2019-11-01", "2020-03-01"),
        ];
        if (Math.abs(before - 5.188) > 0.01 || Math.abs(after) > 0.01)
          throw new Error(
            `Liberty Island is ${before.toFixed(3)} m from USGS's in 2019 before October and ${after.toFixed(3)} m after, not 5.188 and 0`,
          );
        const river = (since: string, until: string) =>
          medianGap(store, "dwr/B91212", "cdec/LIB", since, until);
        const step =
          (await river("2015-06-01", "2015-12-01")) - (await river("2020-01-01", "2020-06-01"));
        if (step < 5.1 || step > 5.3)
          throw new Error(
            `Liberty Island against Rio Vista steps ${step.toFixed(2)} m from 2015 to 2020, not about 5.2`,
          );
      },
    },
    {
      id: "cdec-lib-july-2020-offset",
      stations: ["cdec/LIB", "gesla/liberty_island_at_approx_cntr_s_end-lib-usa-cdwr"],
      since: "2020-07-14",
      until: "2020-07-31",
      handling: "flagged",
      error: "CDEC's Liberty Island stage (LIB) reads 1.14 m high from 14 to 30 July 2020.",
      response:
        "14 to 30 July 2020 are flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "CDEC less USGS's record of the same gauge (`usgs/11455315`) is within 1 mm of 0 through June and early July 2020, 1.139 to 1.147 m from 18:45 UTC on 14 July into 30 July, and within 7 mm of 0 again by 31 July.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const gap = await medianGap(
          store,
          "usgs/11455315",
          e.stations![0]!,
          "2020-07-16",
          "2020-07-29",
        );
        if (Math.abs(gap - 1.143) > 0.01)
          throw new Error(`Liberty Island is ${gap.toFixed(3)} m from USGS's, not 1.143`);
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
