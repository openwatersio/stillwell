import { flaggedSpan, medianGap, splitInto, type ErrataFile } from "../../errata.ts";

export default {
  errata: [
    {
      id: "imgw-gdynia-step-2014",
      stations: ["imgw/154180120"],
      since: null,
      until: "2014-01-01",
      handling: "kept",
      error:
        "Gdynia's levels fall about 6 cm between 23:50 UTC on 31 December 2013 and 00:00 on 1 January 2014, with no note of a change. The median difference from Hel goes from 8.0 cm in December to 1.9 cm in January, from Puck 0.0 to −6.8 cm and from Władysławowo 2.9 to −0.9 cm.",
      response:
        "Levels from 2014 are in a later datum epoch. The earlier one has no `to_current`, since only neighboring gauges measure the step, so the API doesn't convert across it.",
      evidence:
        "The archive's December 2013 and January 2014 files. The daily median difference from Hel is 7.2 to 8.4 cm on each of the last 12 days of December and 1.1 to 2.8 cm on each of the first 16 days of January. Puck, Władysławowo and Ustka show the fall too, and Hel's differences from Puck and Władysławowo show none.",
      check: async (store, e) => {
        await splitInto(store, "imgw/154180120", ["2014-01-01T00:00:00Z"], [null, 0]);
        const hel = "imgw/153180120";
        const before = await medianGap(store, hel, "imgw/154180120", "2013-12-01", e.until!);
        const after = await medianGap(store, hel, "imgw/154180120", e.until!, "2014-02-01");
        if (!(Math.abs(before - after - 0.061) < 0.01))
          throw new Error(
            `Gdynia stands ${before.toFixed(3)} m above Hel in December 2013 and ${after.toFixed(3)} m in January 2014`,
          );
      },
    },
    {
      id: "imgw-oslonka-lag",
      stations: ["imgw/154190030"],
      since: null,
      until: "2013-09-23",
      handling: "flagged",
      error:
        "Osłonka's levels follow the rest of the Vistula Lagoon about two hours late from the start of the archive, and more than three hours late with less than half the movement in 2013. The lag is longer in winter than in summer, the reverse of a local clock's, as a blocked connection to the lagoon would give. In late September 2013 it ends.",
      response:
        "Osłonka's levels before 23 September 2013 are flagged `suspect`, keeping IMGW's own flag as `source_flag`.",
      evidence:
        "Six-hour changes at Osłonka against Tolkmicko, a quarter at a time: they fit best with Osłonka 110 to 180 minutes late in each quarter of 2008 to 2012 that both gauges cover, 230 minutes late in the first half of 2013, and within 20 minutes of zero in every quarter from October 2013 to the end of 2015. Yearly fits stay within 20 minutes after that. In the first half of 2013 they are half the size of Tolkmicko's. On 1 to 5 September 2013 Tolkmicko moves 96 cm and Osłonka 35 cm. No other source in the store has a copy of Osłonka's record.",
      check: async (store, e) => {
        await flaggedSpan(store, { ...e, since: "2013-01-01" }, undefined, { sinceDay: false });
        const range = async (id: string) => {
          const levels = (await store.levels(id, "2013-09-01", "2013-09-06")).map((o) => o.level);
          if (levels.length < 500) throw new Error(`${id} holds ${levels.length} levels`);
          return Math.max(...levels) - Math.min(...levels);
        };
        const [oslonka, tolkmicko] = [await range("imgw/154190030"), await range("imgw/154190090")];
        if (!(oslonka < tolkmicko / 2))
          throw new Error(
            `Osłonka moves ${oslonka.toFixed(2)} m and Tolkmicko ${tolkmicko.toFixed(2)} m on 1 to 5 September 2013`,
          );
      },
    },
    {
      id: "imgw-kolobrzeg-high-2018",
      stations: ["imgw/154150030"],
      since: "2018-03-30",
      until: "2018-04-01",
      handling: "flagged",
      error:
        "Kołobrzeg's levels rise against its neighbors' on 30 March 2018, stand about 25 cm too high through the 31st, and fall 28 cm between 23:50 UTC that day and 00:00 on 1 April, when the next month's file begins.",
      response:
        "Kołobrzeg's levels on 30 and 31 March 2018 are flagged `suspect`, keeping IMGW's own flag as `source_flag`.",
      evidence:
        "The median difference from Ustka is within 7 cm on every day from 20 February to 29 March, 20.5 cm on the 30th, 26 cm on the 31st and 2 cm on 1 April. Łeba and Świnoujście show the same rise. No other source in the store has a copy of Kołobrzeg's record.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const near = await store.levels("imgw/154150030", "2018-03-31", "2018-04-02");
        const at = (t: string) => near.find((o) => o.time === Date.parse(t))?.level ?? NaN;
        const fall = at("2018-03-31T23:50Z") - at("2018-04-01T00:00Z");
        if (!(Math.abs(fall - 0.28) < 0.005))
          throw new Error(`Kołobrzeg falls ${fall} m at midnight on 1 April 2018, not 0.28 m`);
      },
    },
    {
      id: "imgw-lebsko-high-2024",
      stations: ["imgw/154170330"],
      since: "2024-05-29",
      until: "2024-05-30",
      from: "2024-05-29T09:20Z",
      to: "2024-05-29T10:00Z",
      handling: "flagged",
      error:
        "Łebsko reads 7.38 to 8.16 m from 09:20 to 09:50 UTC on 29 May 2024, about 3 m above the level either side.",
      response:
        "The four levels from 09:20 to before 10:00 UTC on 29 May 2024 are flagged `suspect`, keeping IMGW's own flag as `source_flag`.",
      evidence:
        "The archive's May 2024 file has 492 cm at 09:10, then 738, 816, 815 and 814, and 479 cm at 10:00. Łeba, 1.6 km away, stays within 12 cm all day. No other source in the store has a copy of Łebsko's record.",
      check: async (store, e) => {
        // Łebsko repeats 492 cm until 07:50 that day, which the store's quality checks flag themselves.
        await flaggedSpan(store, e, undefined, { sinceDay: false });
        const high = (await store.levels("imgw/154170330", e.since!, e.until!)).filter(
          (o) => o.level > 7,
        );
        if (high.length !== 4)
          throw new Error(`Łebsko holds ${high.length} levels above 7 m on 29 May 2024, not 4`);
      },
    },
    {
      id: "imgw-nowy-swiat-ujscie-low-2026",
      stations: ["imgw/154190180"],
      since: "2026-01-22",
      until: "2026-01-24",
      from: "2026-01-22T10:00Z",
      to: "2026-01-23T01:20Z",
      handling: "flagged",
      error:
        "Nowy Świat-ujście drops from 497 cm to 149 cm at 10:00 UTC on 22 January 2026 and reads about 2.5 m low, on and off, until 01:10 on the 23rd.",
      response:
        "Levels from 10:00 UTC on 22 January to before 01:20 on 23 January 2026 are flagged `suspect`, keeping IMGW's own flag as `source_flag`.",
      evidence:
        "The archive's January 2026 file has 75 levels between 149 and 401 cm in that span, and 484 to 499 cm either side. Nowy Świat-zalew, 1.5 km away on the lagoon side, moves 16 cm on the 22nd. No other source in the store has a copy of the gauge's record.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const low = (await store.levels("imgw/154190180", e.since!, e.until!)).filter(
          (o) => o.level < 4.5,
        );
        if (low.length !== 75)
          throw new Error(`Nowy Świat-ujście holds ${low.length} levels below 4.5 m, not 75`);
      },
    },
    {
      id: "imgw-fill-values",
      stations: ["imgw/154190180", "imgw/154190200"],
      since: "2023-01-31",
      until: "2023-02-16",
      handling: "dropped",
      error:
        "The archive's description gives 999 as the mark for a missing or wrong value. Two levels hold −999 instead: Nowy Świat-zalew's at 17:50 UTC on 31 January 2023, its first in the archive, and Nowy Świat-ujście's at 11:19 on 15 February.",
      response: "The adapter leaves out −999 as it does 999.",
      evidence:
        "The archive's files from January 2008 to November 2026 hold no 999 for a gauge the store takes, and those two −999.",
      check: async (store, e) => {
        for (const id of e.stations!) {
          const levels = await store.levels(id, e.since!, "2023-03-01");
          if (!levels.length) throw new Error(`${id} holds no levels in February 2023`);
          if (levels.some((o) => o.level < 0)) throw new Error(`${id} holds a level below 0`);
        }
      },
    },
  ],
  retired: [],
  questions: [
    {
      id: "imgw-gauge-zero-reference",
      stations: "every station",
      question:
        "What surface are the coastal and lagoon gauges' zeros (`rzedna_zerawodowskazu`, such as −4.913 m at Gdynia) measured from: Amsterdam (PL-EVRF2007-NH), Kronstadt 86, or another? Has any of these gauges' zeros moved, or its published height changed, since 2008, and on what dates?",
      why: "With the surface known, the store could give each gauge's offset to it, and its levels could be compared with the neighboring countries'. With the dates, it would keep levels on two zeros apart.",
      meanwhile:
        "Levels are stored above each gauge's own zero (`ZERO`), with no offset to another datum. The published height is kept in the station's `gauge_zero_m`, and a change in it opens a datum epoch.",
      asked: null,
      answer: null,
    },
    {
      id: "imgw-lebsko-gauge-zero",
      stations: ["imgw/154170330"],
      question:
        "What is the height of Łebsko's gauge zero? Neither the hydro API nor the archive's station list gives one.",
      why: "Without it, a move of the gauge's zero can't be seen, and its levels can't be put beside Łeba's.",
      meanwhile:
        "Łebsko's levels are stored above its own zero, with `gauge_zero_m` null. A height published later is recorded at the next list refresh.",
      asked: null,
      answer: null,
    },
    {
      id: "imgw-commercial-use",
      stations: "every station",
      question:
        "Are the hydrological telemetry readings, live and archived, high-value data under Regulation (EU) 2023/138, so that § 5 of the terms allows their free use for any purpose, business included?",
      why: "The terms make data free for private, non-profit use, and for every purpose only where it is high-value data. They don't say which of the published data that is.",
      meanwhile:
        "The source is marked as not open to commercial use, and its terms are shown with the data.",
      asked: null,
      answer: null,
    },
  ],
} satisfies ErrataFile;
