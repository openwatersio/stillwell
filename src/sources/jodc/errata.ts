import { flaggedSpan, medianGap, splitInto, type ErrataFile } from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { median } from "../../stats.ts";

export default {
  errata: [
    {
      id: "jodc-day-zero",
      stations: ["jodc/0132", "jodc/7315", "jodc/7317", "jodc/7318", "jodc/7319"],
      since: "2012-01-08",
      until: "2021-09-02",
      handling: "corrected",
      error:
        "Eight lines in JODC's port files are dated day 00 of a month: 0132's 2012/01/00, 7315's 2021/05/00, 7317's 2021/01/00, 2021/03/00 and 2021/09/00, 7318's 2021/08/00, and 7319's 2021/04/00 and 2021/08/00. Each sits where the month's one missing day belongs.",
      response:
        "A line dated day 00 is read as the day after the line before it, or the month's first day at the top of a file, and refused if that falls outside the month it names.",
      evidence:
        'Every day-00 line is the only missing day of its month and sits between the lines for the days either side of it (2012/01/08 and 2012/01/10 for 0132), and its levels continue the tide from the line before. Without the exception, the backfill fails every year of these stations on "no day".',
      // Each month with a day-00 line holds every day, each hour once.
      check: async (store) => {
        for (const [id, month] of [
          ["jodc/0132", "2012-01"],
          ["jodc/7315", "2021-05"],
          ["jodc/7317", "2021-01"],
          ["jodc/7317", "2021-03"],
          ["jodc/7317", "2021-09"],
          ["jodc/7318", "2021-08"],
          ["jodc/7319", "2021-04"],
          ["jodc/7319", "2021-08"],
        ]) {
          const start = new Date(`${month}-01T00:00:00Z`);
          const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
          const rows = await store.levels(id, `${month}-01`, end.toISOString().slice(0, 10));
          const hours = (end.getTime() - start.getTime()) / 3_600_000;
          const times = new Set(rows.map((o) => o.time)).size;
          const onHour = rows.every((o) => o.time % 3_600_000 === 0);
          if (rows.length !== hours || times !== hours || !onHour)
            throw new Error(
              `the store holds ${rows.length} ${id} levels at ${times} times in ${month}, not one in each of its ${hours} hours`,
            );
        }
      },
    },
    {
      id: "jodc-zip-duplicates",
      stations: [
        "jodc/GS01",
        "jodc/GS02",
        "jodc/GS03",
        "jodc/GS04",
        "jodc/GS05",
        "jodc/GS06",
        "jodc/GS07",
        "jodc/GS08",
        "jodc/GS09",
      ],
      handling: "kept",
      error: "The zips of GSI's GS01 to GS09 hold their 1965 file twice.",
      response:
        "The copies are identical, so the year is read once; a zip whose copies differ is refused.",
      evidence:
        "The zips' central directories list 1965's file twice, with the same contents in GS01's and GS02's.",
      // The evidence compared GS01's and GS02's copies.
      check: async (store, e) => {
        for (const id of e.stations!.slice(0, 2)) {
          const rows = await store.levels(id, "1965-01-01", "1966-01-01");
          if (!rows.length) throw new Error(`the store holds no ${id} levels in 1965`);
          const times = new Set(rows.map((o) => o.time)).size;
          if (times !== rows.length)
            throw new Error(
              `the store holds ${rows.length} ${id} levels in 1965 at only ${times} times`,
            );
        }
      },
    },
    {
      id: "jodc-ominato-1952-offset",
      stations: ["jodc/HD04"],
      since: "1952-05-31",
      until: "1952-11-01",
      handling: "flagged",
      error:
        "JODC's Ōminato (HD04) levels sit about 2.1 m high from the start of its record, 1 June 1952 JST, to the end of October 1952.",
      response:
        "31 May 1952 UTC to the end of 31 October 1952 is flagged `suspect`, keeping the source's own flag as `source_flag`. The step isn't measured, since the record has a gap across it, so the months are flagged, as in GESLA's copy, rather than given a datum epoch of their own.",
      evidence:
        "Monthly means of JODC's values are 3.62 to 3.80 m from June to October 1952 and, after a gap to 19 November, 1.52 m for the rest of November and 1.42 to 1.72 m through 1953; every year from 1953 to 2008, the record's last, averages 1.49 to 1.73 m. GESLA's copy of the gauge, `gesla/ominato-hd04-jpn-jodc_jcg`, has the same step on the same days, which GESLA's metadata marks \"Possible datum issues\" and its datum-jump check flags (erratum `gesla-datum-jumps`).",
      // The record starts with the span and has a gap after it, so 1953 stands for the levels outside it.
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const id = e.stations![0]!;
        const span = await store.levels(id, e.since!, e.until!);
        const later = await store.levels(id, "1953-01-01", "1954-01-01");
        if (!span.length || !later.length)
          throw new Error("the store holds no HD04 levels in June to October 1952 or in 1953");
        const suspect = later.filter((o) => o.flag >= Flag.suspect).length;
        if (suspect > later.length / 10)
          throw new Error(
            `${suspect} of ${later.length} HD04 levels in 1953 are flagged suspect or worse`,
          );
        const step = median(span.map((o) => o.level)) - median(later.map((o) => o.level));
        if (step < 1.8 || step > 2.4)
          throw new Error(
            `HD04's levels in June to October 1952 sit ${step.toFixed(2)} m above 1953's, not about 2.1`,
          );
      },
    },
    {
      id: "jodc-tadotsu-2021-zero",
      stations: ["jodc/7319"],
      since: null,
      until: "2021-01-01",
      handling: "corrected",
      error:
        "JODC's Tadotsu levels (7319) before 2021 are on a zero 1.22 m above the one from 2021 on, in one record with one datum. JODC's station page dates the move of the zero to 2014.",
      response:
        "The record splits into a datum epoch on 1 January 2021 JST, and the epoch before converts to today's zero by adding 1.218 m. The values stay as served. The six hours from 00:00 to 06:00 JST that day fall in neither epoch.",
      evidence:
        "The levels rise from 2.80 m at 23:00 JST on 31 December 2020 to 4.08 m at 00:00 on 1 January 2021. JODC's station page (https://www.jodc.go.jp/TideAttrib/tide_attrib_7319_j.htm) gives the zero 174.6 cm below T.P. from 2011 and 296.4 cm below it from 2014, a 121.8 cm move. The yearly median difference from Yoshima (`7315`) and JMA's Uno and Takamatsu steps by 1.20 to 1.23 m from 2020 to 2021–2023 and holds still in the years either side, 2014 included. GESLA's copy holds the same values at all 113,767 times the two share, and its jump check flags 2021 on.",
      reported: null,
      report:
        "Not sent. To ask JODC: Tadotsu's station page dates the new zero to 2014, but the levels move on 1 January 2021; which date is right, and are 2014 to 2020 on the old zero?",
      check: async (store) => {
        await splitInto(store, "jodc/7319", ["2020-12-31T21:00:00Z"], [1.218, 0]);
        const gap = (since: string, until: string) =>
          medianGap(store, "jodc/7315", "jodc/7319", since, until);
        const step =
          (await gap("2021-02-01", "2021-04-01")) - (await gap("2020-10-01", "2020-12-01"));
        if (Math.abs(step - 1.218) > 0.03)
          throw new Error(`Tadotsu against Yoshima steps ${step.toFixed(3)} m, not about 1.218`);
        // JMA's Uno is another agency's gauge.
        const uno = (since: string, until: string) =>
          medianGap(store, "jma/UN", "jodc/7319", since, until);
        const other =
          (await uno("2021-02-01", "2021-04-01")) - (await uno("2020-10-01", "2020-12-01"));
        if (Math.abs(other - 1.218) > 0.04)
          throw new Error(`Tadotsu against Uno steps ${other.toFixed(3)} m, not about 1.218`);
      },
    },
    {
      id: "jodc-soma-zero-moves",
      stations: ["jodc/GS18"],
      since: null,
      until: "2015-09-01",
      handling: "kept",
      error:
        "JODC's Soma record (GS18) holds three zeros under one datum: the gauge's before the March 2011 tsunami, a temporary gauge's from June 2011, about 0.7 m lower, and the new station's from September 2015, about 1.6 m higher than that.",
      response:
        "The record splits into datum epochs on 15 June 2011 and 1 September 2015 JST. Neither earlier epoch has an offset to today's zero, so both stay out of the combined series, readable on their own zeros. The values stay as served. The six hours from 00:00 to 06:00 JST on 1 September 2015 fall in neither of the last two epochs.",
      evidence:
        "The record stops at 04:00 UTC on 11 March 2011 and resumes at 05:00 on 15 June, and it steps from 1.64 m at 23:00 JST on 31 August 2015 to 3.26 m at 00:00 on 1 September. JODC's station page (https://www.jodc.go.jp/TideAttrib/tide_attrib_GS18_j.htm) says the tsunami took the gauge, an instrument at Soma port recorded from 15 June 2011, and a new station opened on 1 September 2015, and gives the zero 273.9 cm below T.P. from April 2002, 212.1 cm from November 2011 and 326.2 cm from September 2015. Monthly median differences from JMA's Ayukawa, Onahama and Ofunato and from Sendaiko (`0112`) step by 1.62 to 1.64 m from August to September 2015, 0.48 m more than the page's 114.1 cm, so no offset is set. The 2011 move can't be measured, since the earthquake moved the neighbors too. Against Onahama, June and July 2011 match 2012 within 2 cm, so the November 2011 entry shows no step, and neither does April 2002's 20.6 cm change against Ayukawa, Onahama and Ofunato.",
      reported: null,
      report:
        "Not sent. To ask JODC: what zero are Soma's levels on from June 2011 to August 2015 and from September 2015, and how do they relate to each other and to the zero before the tsunami? The page's zeros below T.P. (212.1 and 326.2 cm) differ by 114.1 cm, and the levels step by about 1.62 m.",
      check: async (store) => {
        await splitInto(
          store,
          "jodc/GS18",
          ["2011-06-14T21:00:00Z", "2015-08-31T21:00:00Z"],
          [null, null, 0],
        );
        const gap = (since: string, until: string) =>
          medianGap(store, "jma/ON", "jodc/GS18", since, until);
        const step =
          (await gap("2015-09-02", "2015-10-01")) - (await gap("2015-08-01", "2015-08-31"));
        if (Math.abs(step - 1.62) > 0.05)
          throw new Error(`Soma against Onahama steps ${step.toFixed(2)} m, not about 1.62`);
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
