import { flaggedSpan, type ErrataFile } from "../../errata.ts";
import { Flag } from "../../schema.ts";

type Entry = ErrataFile["errata"][number];
type Run = [since: string, until: string];

const id = (code: string) => `keskkonnaagentuur/${code}`;

/** An entry over runs of UTC days at one station, and at the records that copy it (`copies`), whose values are flagged. */
const flagged = (
  name: string,
  code: string,
  runs: Run[],
  entry: Pick<Entry, "error" | "response" | "evidence" | "from" | "to">,
  copies: string[] = [],
): Entry => ({
  id: `keskkonnaagentuur-${name}`,
  stations: [id(code), ...copies],
  ...(runs.length > 1 ? { days: runs } : { since: runs[0]![0], until: runs[0]![1] }),
  handling: "flagged",
  ...entry,
  check: (store, e) => flaggedSpan(store, e),
});

const FLAGGED =
  "The days are flagged `suspect`, whole, so a few sound hours at their ends are too.";

const COPY_FOUND =
  "Found by comparing every pair of the agency's coastal stations: over 12 hours or more, the two levels differ by a constant to within a standard deviation of 1.5 mm, or the hour-to-hour changes agree to about 1 mm for days, where the pair's usual hour-to-hour disagreement is 3.5 to 17 mm. The agreement starts and ends abruptly, and none is found in a year not yet replaced with checked data.";

/** A station whose gaps the agency filled from another, as other agencies' gauges beside it show. */
const copied = (name: string, code: string, from: string, runs: Run[], shown: string): Entry =>
  flagged(`${name}-copied`, code, runs, {
    error: `In these days the checked levels are those of ${from}, moved by a constant or a slow ramp, with nothing in the service to say so.`,
    response: `${FLAGGED} ${from} keeps its own flags in the same days.`,
    evidence: `${COPY_FOUND} ${shown}`,
  });

/** A station that agrees so with another, where nothing shows which of the two was filled. */
const shared = (name: string, code: string, others: string, runs: Run[]): Entry =>
  flagged(`${name}-shared`, code, runs, {
    error: `In these days the checked levels are those of ${others}, moved by a constant or a slow ramp. One station's gap was filled from the other, or both from a third, with nothing in the service to say which.`,
    response: `${FLAGGED} The other station's are flagged too, since which was filled isn't known.`,
    evidence: `${COPY_FOUND} The gauges nearby don't tell the filled station from the measured one here.`,
  });

const STUCK_FOUND =
  "Found by comparing each station's range over 24 hours with the median of its two or more neighbors, including other agencies' gauges: 2 cm or less where theirs is 8 cm or more, for a day and a half or longer.";

/** A station that hardly moved while its neighbors did. */
const stuck = (
  name: string,
  code: string,
  runs: Run[],
  shown: string,
  copies: string[] = [],
): Entry =>
  flagged(
    `${name}-stuck`,
    code,
    runs,
    {
      error:
        "In these days the levels hardly change, or creep by millimeters a day, while the sea moves at the gauges around, as where the gauge is cut off from the sea by low water, ice or a blocked inlet.",
      response: FLAGGED,
      evidence: `${STUCK_FOUND} ${shown}`,
    },
    copies,
  );

export default {
  errata: [
    {
      id: "keskkonnaagentuur-hours-stamped-at-start",
      stations: "every station",
      handling: "corrected",
      error:
        "The service gives each hourly mean one time on the hour and doesn't say which hour it covers. The time is the start of the hour averaged.",
      response:
        "Each mean is stored at the middle of its hour, 30 minutes after the service's time, as the store keeps every hourly mean.",
      evidence:
        "Against the readings of 10 minutes or less that Copernicus relays, the disagreement is the same at the service's time and an hour after it, and larger beyond, so the mean is centered half an hour after its time. At Virtsu the standard deviation is 24.28 and 24.24 mm against Tallinn University of Technology's own gauge in 2025 and 2026, and over 33 mm an hour outside either.",
      reported: null,
      report: null,
      check: async (store) => {
        const [first, ...rest] = await store.levels(id("26045"), "2024-01-01", "2024-01-02");
        if (
          first?.time !== Date.parse("2024-01-01T00:30:00Z") ||
          rest.some((o) => new Date(o.time).getUTCMinutes() !== 30)
        )
          throw new Error(`${id("26045")} doesn't hold 1 January 2024's means at half past`);
      },
    },
    {
      id: "keskkonnaagentuur-straight-lines",
      stations: "every station",
      handling: "corrected",
      error:
        "Some gaps are filled with a straight line between the values either side, up to 35 hours long, with nothing in the service to say so. Six stations have one over 22 and 23 February 2012.",
      response:
        "A straight line with ten hours or more between its ends, which rises or falls at least 1 cm, has those hours flagged `interpolated`, once the agency has checked their year. Until then they stay `preliminary`. Shorter ones can't be told from a quiet sea, so they aren't marked.",
      evidence:
        "Every station's values from 2012 on were tested: each hour of such a run lies within rounding of the line between the run's ends, while the neighboring gauges rise and fall.",
      reported: null,
      report: null,
      check: async (store) => {
        const rows = await store.levels(id("41803"), "2012-02-22", "2012-02-24");
        const filled = rows.filter((o) => (o.source_flag ?? o.flag) === Flag.interpolated);
        if (filled.length !== 25)
          throw new Error(
            `${id("41803")} has ${filled.length} interpolated hours on 22 and 23 February 2012, not 25`,
          );
      },
    },
    copied(
      "dirhami",
      "86101",
      "Haapsalu's",
      [
        ["2017-12-22", "2018-01-06"],
        ["2022-07-13", "2022-10-14"],
      ],
      "Dirhami's hour-to-hour changes then differ from those of Copernicus's Heltermaa, Paldiski, Rohukula and Tallinn gauges and the Finnish Hanko gauge as much as Haapsalu's do, and up to twice as much or more as its own usually do. From 8 to 12 September 2022 Dirhami, Haapsalu and Heltermaa hold one nearly flat curve, while the sea moved by 15 cm and more a day elsewhere.",
    ),
    copied(
      "haapsalu",
      "86110",
      "Dirhami's",
      [["2024-02-01", "2024-05-07"]],
      "Haapsalu's hour-to-hour changes then agree with those of the same five gauges twice as closely as its own usually do, and as closely as Dirhami's do.",
    ),
    copied(
      "heltermaa",
      "26120",
      "Virtsu's",
      [["2019-12-24", "2020-01-08"]],
      "Tallinn University of Technology has a gauge of its own at Heltermaa, 15 m away. The hour-to-hour changes usually differ from it by 6 mm, and then by 14 mm.",
    ),
    copied(
      "parnu",
      "41803",
      "Häädemeeste's",
      [
        ["2020-06-28", "2020-07-05"],
        ["2020-08-07", "2020-08-10"],
        ["2021-12-04", "2021-12-09"],
        ["2024-11-04", "2024-11-08"],
      ],
      "Pärnu's hour-to-hour changes usually differ from those of ten other agencies' gauges by about 20 mm, since its bay swings in the wind, and then by 4 to 18 mm, near Häädemeeste's usual 10 to 12 mm.",
    ),
    copied(
      "narva-joesuu",
      "41801",
      "Kunda's",
      [["2022-08-09", "2022-10-10"]],
      "Narva-Jõesuu's hour-to-hour changes then fit the agency's other stations as Kunda's usually do, and not as its own do.",
    ),
    shared("dirhami", "86101", "Ristna, Heltermaa or Paldiski", [
      ["2022-05-18", "2022-05-21"],
      ["2023-08-29", "2023-09-05"],
      ["2023-09-11", "2023-09-18"],
      ["2023-09-29", "2023-10-03"],
      ["2023-10-09", "2023-10-13"],
      ["2023-10-17", "2023-11-01"],
      ["2023-11-24", "2023-11-28"],
      ["2024-11-02", "2024-11-05"],
    ]),
    shared("haapsalu", "86110", "Virtsu, Heltermaa or Dirhami", [
      ["2022-09-08", "2022-09-13"],
      ["2023-12-15", "2023-12-17"],
    ]),
    shared("heltermaa", "26120", "Ristna, Dirhami or Haapsalu", [
      ["2020-12-27", "2020-12-30"],
      ["2022-09-08", "2022-09-13"],
      ["2023-10-25", "2023-11-01"],
      ["2023-11-24", "2023-11-28"],
      ["2024-11-02", "2024-11-05"],
    ]),
    shared("kunda", "26045", "Loksa or Narva-Jõesuu", [
      ["2020-12-05", "2020-12-09"],
      ["2021-06-15", "2021-06-18"],
      ["2021-09-30", "2021-10-02"],
      ["2021-10-04", "2021-10-06"],
      ["2021-10-17", "2021-10-20"],
      ["2022-12-28", "2023-01-04"],
    ]),
    shared("loksa", "86087", "Kunda or Pirita", [
      ["2020-12-05", "2020-12-09"],
      ["2021-06-15", "2021-06-18"],
      ["2021-09-30", "2021-10-02"],
      ["2021-10-17", "2021-10-20"],
      ["2024-10-11", "2024-10-15"],
    ]),
    shared("montu", "86120", "Roomassaare", [
      ["2024-09-09", "2024-09-12"],
      ["2024-09-13", "2024-09-18"],
    ]),
    shared("narva-joesuu", "41801", "Kunda", [
      ["2021-10-04", "2021-10-06"],
      ["2022-12-28", "2023-01-04"],
    ]),
    shared("paldiski", "86100", "Dirhami", [["2022-05-18", "2022-05-21"]]),
    shared("pirita", "86094", "Loksa", [["2024-10-11", "2024-10-15"]]),
    shared("ristna", "26115", "Dirhami or Heltermaa", [
      ["2020-12-27", "2020-12-30"],
      ["2023-08-29", "2023-09-05"],
      ["2023-09-11", "2023-09-18"],
      ["2023-09-29", "2023-10-03"],
      ["2023-10-09", "2023-10-13"],
      ["2023-10-17", "2023-10-31"],
    ]),
    shared("roomassaare", "26215", "Mõntu", [
      ["2024-09-09", "2024-09-12"],
      ["2024-09-13", "2024-09-18"],
    ]),
    shared("virtsu", "26128", "Haapsalu", [["2023-12-15", "2023-12-17"]]),
    stuck(
      "haademeeste",
      "86031",
      [
        ["2013-03-09", "2013-03-13"],
        ["2013-03-17", "2013-04-01"],
        ["2013-06-14", "2013-06-18"],
        ["2014-01-29", "2014-02-01"],
        ["2014-02-03", "2014-02-06"],
        ["2016-10-21", "2016-10-24"],
        ["2019-04-23", "2019-04-27"],
        ["2019-11-21", "2019-11-23"],
        ["2020-10-02", "2020-10-05"],
        ["2021-01-04", "2021-01-08"],
        ["2021-02-08", "2021-02-13"],
        ["2021-02-16", "2021-02-21"],
        ["2021-09-16", "2021-09-22"],
        ["2022-03-20", "2022-03-24"],
        ["2022-04-01", "2022-04-04"],
        ["2022-09-04", "2022-09-15"],
        ["2022-09-27", "2022-09-30"],
        ["2022-11-28", "2022-12-07"],
        ["2026-01-08", "2026-01-11"],
        ["2026-01-21", "2026-01-24"],
        ["2026-02-09", "2026-02-10"],
        ["2026-03-13", "2026-03-15"],
        ["2026-04-18", "2026-04-21"],
      ],
      "From 8 to 13 September 2022 the levels fall steadily from 4.99 to 4.97 m above the gauge zero, while Pärnu, Ruhnu and Virtsu move by up to 20 cm a day, up to 0.4 m lower. The two values of 9 February 2026, alone in a gap of weeks, are 0.67 m above all three. Copernicus's relay (`cmems/Haademeeste`), which begins on 17 January 2026, holds the same values to within 1.4 cm at the 175 hours the two share in these days, on all 9 of them since.",
      ["cmems/Haademeeste"],
    ),
    stuck(
      "haapsalu",
      "86110",
      [
        ["2013-03-31", "2013-04-03"],
        ["2014-11-16", "2014-11-19"],
        ["2016-10-09", "2016-10-12"],
        ["2016-10-15", "2016-10-22"],
        ["2021-09-18", "2021-09-22"],
      ],
      "The neighbors are Heltermaa, Virtsu and Tallinn University of Technology's Rohukula.",
    ),
    stuck(
      "loksa",
      "86087",
      [["2026-02-10", "2026-02-17"]],
      "The levels stay at 4.391 m above the gauge zero to 11 February 2026 and between 4.56 and 4.57 m to the 14th, then climb in a straight line to the 16th, up to 0.25 m from Kunda, Pirita and Helsinki. Copernicus's relay (`cmems/Loksa`) is stuck too, at all 138 hours it has in these 7 days: 0.174 m above the service to 11 February, and at the same values from the 12th.",
      ["cmems/Loksa"],
    ),
    flagged("ristna-2024-damped", "26115", [["2024-02-25", "2024-10-09"]], {
      error:
        "From 25 February to 8 October 2024 Ristna's levels follow the sea smoothed, with its changes over a few hours missing, as where the gauge's well was nearly blocked.",
      response: "The days are flagged `suspect`.",
      evidence:
        "The bend from one hour to the next, a median of 2.6 mm in the station's other months, is 0.5 mm in every month from March to September 2024. From 22 to 29 May 2024 the levels change by 1 cm on most days, where Tallinn University of Technology's Sõru gauge and Finland's Hanko rise and fall by up to 9 cm. They recover at a step on 9 October 2024.",
    }),
    flagged("dirhami-2012-step", "86101", [["2012-07-31", "2012-08-08"]], {
      from: "2012-07-31T23:00Z",
      to: "2012-08-07T12:00Z",
      error:
        "Dirhami's levels step up by 0.15 m at 23:00 UTC on 31 July 2012 and stay about 0.25 m high until 7 August.",
      response:
        "The levels from 23:00 UTC on 31 July to before 12:00 UTC on 7 August are flagged `suspect`.",
      evidence:
        "Tallinn University of Technology's Paldiski gauge and Finland's Hanko show neither, and both put Dirhami 0.2 to 0.3 m above its usual difference from them in those days. It's already about 0.14 m high from 23 July, which isn't flagged.",
    }),
    flagged("virtsu-2013-drift", "26128", [["2013-05-05", "2013-06-05"]], {
      error:
        "Virtsu's levels drift up from the start of May 2013, by 0.1 m on the 5th and 0.3 m on 4 June, when they stop. They resume on 6 June without it.",
      response:
        "The days from where the drift passes 0.1 m to the gap that ends it are flagged `suspect`.",
      evidence:
        "Each day's median against Roomassaare, Heltermaa and Tallinn University of Technology's gauges at Virtsu and Rohukula, the usual difference from each taken out. All four show it.",
    }),
    flagged(
      "pirita-steps",
      "86094",
      [
        ["2025-07-16", "2025-07-29"],
        ["2025-07-31", "2025-08-27"],
        ["2025-10-31", "2025-11-02"],
        ["2025-11-03", "2025-12-07"],
        ["2026-06-18", "2026-07-08"],
      ],
      {
        error:
          "Pirita's levels step up or down by 0.1 to 0.3 m and stay there for days or weeks: up to 0.34 m high from 16 to 28 July 2025, 0.27 m low from 31 July to 26 August, 0.19 m high from 31 October to 1 November, 0.19 m low from 3 November to 6 December, and 0.26 m low from 18 June to 7 July 2026. Most of the returns, and the last start, are at 00:00 UTC.",
        response:
          "The days are flagged `suspect`, whole. The agency's checked data for the two years may correct them.",
        evidence:
          "Tallinn University of Technology's Tallinn gauge, 3 km away, and the agency's own Loksa and Paldiski show none of the steps. Copernicus's relay of the gauge (`cmems/Pirita`), which begins in 2026, doesn't have that year's: it reads 0.28 m above the service from 18 June to 7 July and the same before and after.",
      },
    ),
    flagged("roomassaare-2025-07-step", "26215", [["2025-07-25", "2025-07-29"]], {
      from: "2025-07-25T13:00Z",
      to: "2025-07-28T06:00Z",
      error:
        "Roomassaare's levels step down by 0.2 m at 13:00 UTC on 25 July 2025 and stay low until 06:00 UTC on 28 July.",
      response:
        "The levels from 13:00 UTC on 25 July to before 06:00 UTC on 28 July are flagged `suspect`.",
      evidence:
        "The levels then sit 0.3 m below their usual difference from Mõntu, Ruhnu and Tallinn University of Technology's Virtsu gauge.",
    }),
    flagged(
      "dirhami-2026-spikes",
      "86101",
      [
        ["2026-09-08", "2026-09-09"],
        ["2026-09-29", "2026-09-30"],
        ["2026-12-09", "2026-12-10"],
        ["2026-12-13", "2026-12-15"],
      ],
      {
        error:
          "Dirhami's hourly means jump by up to 4.2 m for a few hours, as to 939.85 cm above the gauge zero at 21:00 UTC on 9 December 2026, from 519.93 cm three hours before.",
        response: FLAGGED,
        evidence:
          "No sea level at any Estonian station has come near it, and the levels either side of each run of spikes agree with each other. Copernicus's relay (`cmems/Dirhami`) has no value at the hours of December's spikes, and none at all on September's days.",
      },
    ),
    flagged(
      "ristna-2026-spikes",
      "26115",
      [
        ["2026-07-26", "2026-07-27"],
        ["2026-08-04", "2026-08-05"],
        ["2026-08-26", "2026-08-27"],
      ],
      {
        error:
          "Ristna's hourly means drop by 0.4 to 2 m for an hour or two, as to 328.27 cm above the gauge zero at 08:00 UTC on 4 August 2026, between 529.20 and 529.73 cm.",
        response: FLAGGED,
        evidence:
          "The hours either side of each drop agree with each other within 1 cm or two. Copernicus's relay (`cmems/Ristna`) reads on through the drops of July and August's last, and has no value at the other.",
      },
    ),
  ],
  retired: [],
  questions: [
    {
      id: "keskkonnaagentuur-averaging-hour",
      stations: "every station",
      question:
        "In the service's `WL avg` series, does the time mark the start of the hour averaged? Other agencies' gauges beside yours fit that and not the middle or the end.",
      why: "The store keeps an hourly mean at the middle of its hour, so it has to know which hour each covers.",
      meanwhile: "The time is read as the start of the hour.",
    },
    {
      id: "keskkonnaagentuur-checked-years",
      stations: "every station",
      question:
        "Which years hold checked data now? Your description says the past year's are replaced once its final check is done after the first quarter, but the service doesn't show when that has happened. Could the service carry a field that says whether a value is checked?",
      why: "The store marks a value final once it's checked, and preliminary before.",
      meanwhile:
        "A year is read as checked once its values stop looking like the telemetry's, which give a hundredth of a centimeter, and as preliminary until then.",
    },
    {
      id: "keskkonnaagentuur-filled-gaps",
      stations: "every station",
      question:
        "The checked years fill some gaps with a straight line, or with another station's levels moved by a constant, as at Dirhami from July to October 2022 with Haapsalu's and at Haapsalu from February to May 2024 with Dirhami's. Could you list the periods filled, and with what, or publish the levels without them?",
      why: "A filled value read as a measured one misleads anyone who compares the two stations or studies storms and extremes.",
      meanwhile:
        "The periods the store found are flagged `suspect`, or `interpolated` for straight lines. Shorter ones, and fills from a source it can't compare with, may remain.",
    },
    {
      id: "keskkonnaagentuur-zero-corrections",
      stations: "every station",
      question:
        "Your levels in the service and the ones Copernicus Marine relays from you agree at some times, and at others differ by a constant of 2 to 7 cm for months, as at Kunda from October 2026 (6.6 cm lower in the service) and at Virtsu from May 2026. Are these corrections to the gauge zero, and is the service's the corrected value?",
      why: "The two records are of one gauge, and a reader has to know which to use.",
      meanwhile: "Each record is stored as it's served.",
    },
    {
      id: "keskkonnaagentuur-slow-wander",
      stations: [id("26227"), id("86101"), id("26120"), id("26215"), id("86120")],
      question:
        "These stations' monthly levels wander by about 0.1 m from their neighbors' for months at a time, as Ruhnu's does from 2016 to 2024. Were the gauge zeroes checked by levelling in these years, and are there corrections still to apply?",
      why: "The wander is several times what the sea does between gauges this close, and it limits studies of mean sea level.",
      meanwhile: "The levels are kept as served, and the README gives the limit.",
    },
  ],
} satisfies ErrataFile;
