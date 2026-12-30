import { dayAfter, type ErrataFile } from "../../errata.ts";

/**
 * The gauges besides Alert whose hourly CSV gives some hours on more than one
 * row: the runs of UTC days with repeats, the hours each holds a level for,
 * and the first row's level at the first repeated hour.
 */
const REPEATS: {
  id: string;
  name: string;
  runs: { days: [string, string]; hours: number }[];
  first: [time: string, level: number];
}[] = [
  {
    id: "612",
    name: "NORTH SYDNEY",
    runs: [{ days: ["2011-04-28", "2011-04-29"], hours: 24 }],
    first: ["2011-04-28T15:00Z", 0.47],
  },
  {
    id: "6380",
    name: "ULUKHAKTOK",
    runs: [{ days: ["2021-04-01", "2021-04-02"], hours: 24 }],
    first: ["2021-04-01T07:00Z", 0.43],
  },
  {
    id: "6485",
    name: "Tuktoyaktuk",
    runs: [
      { days: ["2017-12-22", "2017-12-24"], hours: 48 },
      { days: ["2021-06-11", "2021-06-14"], hours: 72 },
    ],
    first: ["2017-12-22T17:00Z", 0.49],
  },
  {
    id: "10750",
    name: "MICHIPICOTEN, ONTARIO",
    runs: [{ days: ["2013-09-12", "2013-09-13"], hours: 24 }],
    first: ["2013-09-12T00:00Z", 0.24],
  },
  {
    id: "11010",
    name: "SAULT STE MARIE, ONTARIO",
    runs: [{ days: ["2012-12-14", "2012-12-15"], hours: 24 }],
    first: ["2012-12-14T13:00Z", -0.56],
  },
  {
    id: "11195",
    name: "LITTLE CURRENT, ONTARIO",
    runs: [{ days: ["2009-10-27", "2009-10-28"], hours: 24 }],
    first: ["2009-10-27T12:00Z", 0.26],
  },
  {
    id: "11500",
    name: "COLLINGWOOD, ONTARIO",
    runs: [
      { days: ["2011-02-03", "2011-02-07"], hours: 96 },
      { days: ["2011-02-08", "2011-02-09"], hours: 17 },
    ],
    first: ["2011-02-03T05:00Z", -0.24],
  },
  {
    id: "11860",
    name: "GODERICH, ONTARIO",
    runs: [{ days: ["2012-05-28", "2012-05-29"], hours: 24 }],
    first: ["2012-05-28T17:00Z", 0.02],
  },
  {
    id: "11940",
    name: "POINT EDWARD, ONTARIO",
    runs: [{ days: ["2013-01-09", "2013-01-10"], hours: 23 }],
    first: ["2013-01-09T05:00Z", -0.33],
  },
  {
    id: "11950",
    name: "PORT LAMBTON, ONTARIO",
    runs: [
      { days: ["2009-10-27", "2009-10-28"], hours: 24 },
      { days: ["2019-06-09", "2019-06-10"], hours: 24 },
    ],
    first: ["2009-10-27T12:00Z", 0.53],
  },
  {
    id: "13030",
    name: "PORT WELLER, ONTARIO",
    runs: [{ days: ["2009-12-17", "2009-12-18"], hours: 24 }],
    first: ["2009-12-17T05:00Z", 0.32],
  },
  {
    id: "13150",
    name: "BURLINGTON, ONTARIO",
    runs: [
      { days: ["2010-06-16", "2010-06-17"], hours: 24 },
      { days: ["2010-06-24", "2010-06-25"], hours: 24 },
      { days: ["2014-04-03", "2014-04-04"], hours: 24 },
    ],
    first: ["2010-06-16T05:00Z", 0.69],
  },
  {
    id: "13320",
    name: "TORONTO, ONTARIO",
    runs: [{ days: ["2017-12-22", "2017-12-23"], hours: 24 }],
    first: ["2017-12-22T11:00Z", 0.65],
  },
  {
    id: "14400",
    name: "BROCKVILLE, ONTARIO",
    runs: [{ days: ["2009-12-22", "2009-12-23"], hours: 19 }],
    first: ["2009-12-22T05:00Z", 0.23],
  },
  {
    id: "14600",
    name: "UPPER IROQUOIS, ONTARIO",
    runs: [{ days: ["2014-01-25", "2014-01-26"], hours: 24 }],
    first: ["2014-01-25T18:00Z", 0.29],
  },
  {
    id: "15220",
    name: "Pointe-des-Cascades",
    runs: [{ days: ["2011-09-04", "2011-09-07"], hours: 72 }],
    first: ["2011-09-04T05:00Z", 0.75],
  },
  {
    id: "15330",
    name: "Pointe-Claire",
    runs: [{ days: ["2011-09-03", "2011-09-07"], hours: 88 }],
    first: ["2011-09-03T23:00Z", 0.73],
  },
  {
    id: "16005",
    name: "Sainte-Anne-de-Bellevue",
    runs: [{ days: ["2011-09-03", "2011-09-07"], hours: 88 }],
    first: ["2011-09-03T23:00Z", 0.15],
  },
];

/** One erratum for each gauge in `REPEATS`, since an erratum's days apply to every station it lists. */
function repeated({
  id,
  name,
  runs,
  first: [time, level],
}: (typeof REPEATS)[number]): ErrataFile["errata"][number] {
  const station = `meds/${id}`;
  return {
    id: `meds-repeated-hours-${id}`,
    stations: [station],
    days: runs.map((r) => r.days),
    handling: "dropped",
    error: `${name}'s hourly CSV gives some hours on these days on more than one row, at some hours with another level. ${time.replace("T", " ").replace("Z", " UTC")} reads ${level} m on its first row.`,
    response:
      "On these days at this gauge, the adapter keeps an hour's first row and skips the rows after it that give the same hour. A skipped row whose level isn't a number or empty, a level after an empty first row, a repeat with no level field, a repeat anywhere else, or a time out of order fails the file.",
    evidence:
      "Every hourly CSV of the catalogued gauges, requested a year at a time on 2026-12-10 and 11: the years the adapter refused for a repeated hour were scanned whole, and no row in them goes back in time. At every repeated hour with another level, GESLA's copy of the gauge holds the first row's level.",
    check: async (store) => {
      for (const { days, hours } of runs) {
        const rows = await store.levels(station, days[0], days[1]);
        if (rows.length !== hours)
          throw new Error(
            `the store holds ${rows.length} ${station} levels from ${days[0]} to ${days[1]}, not ${hours}`,
          );
      }
      const day = time.slice(0, 10);
      const stored = (await store.levels(station, day, dayAfter(day, 1))).find(
        (o) => o.time === Date.parse(time),
      );
      if (!stored || Math.abs(stored.level - level) > 0.0001)
        throw new Error(`${station} at ${time} is ${stored?.level ?? "missing"}, not ${level} m`);
    },
  };
}

export default {
  errata: [
    {
      id: "meds-repeated-hours",
      stations: ["meds/3765"],
      days: [
        ["2018-11-08", "2018-11-10"],
        ["2019-08-23", "2019-08-25"],
        ["2019-08-30", "2019-08-31"],
      ],
      handling: "dropped",
      error:
        "Alert's hourly CSV gives some hours twice, on consecutive rows with the same level: 24 hours on 8 and 9 November 2018, 21 on 23 and 24 August 2019 and one on 30 August 2019. 2019-08-23 06:00 reads 0.57 m on two rows, then 07:00 reads 0.59 m on two rows.",
      response:
        "On these days at Alert, the adapter keeps an hour's first row and skips the rows after it that give the same hour, so each hour is stored once with the level MEDS gives it. A skipped row whose level isn't a number or empty, a level after an empty first row, a repeat with no level field, a repeat anywhere else, or a time out of order fails the file.",
      evidence:
        "Alert's hourly CSVs, requested on 2026-12-10: each of the 46 repeats is next to its first copy and has the same level. GESLA's copy (`gesla/alert-3765-can-meds`) holds one level at each of these hours, and the same levels as the adapter's at all 8,388 hours of 2018 and 8,686 of 2019 the two share. The other gauges with repeated hours have their own errata.",
      check: async (store, e) => {
        // MEDS gives a level for every hour of these days, the repeated ones included.
        for (const [since, until] of e.days ?? []) {
          const rows = await store.levels("meds/3765", since, until);
          const hours = (Date.parse(`${until}T00:00Z`) - Date.parse(`${since}T00:00Z`)) / 3_600_000;
          if (rows.length !== hours)
            throw new Error(
              `the store holds ${rows.length} meds/3765 levels from ${since} to ${until}, not one for each of ${hours} hours`,
            );
        }
        const levels = await store.levels("meds/3765", "2019-08-23", dayAfter("2019-08-23", 1));
        for (const [time, level] of [
          ["2019-08-23T06:00:00Z", 0.57],
          ["2019-08-23T07:00:00Z", 0.59],
        ] as const) {
          const stored = levels.find((o) => o.time === Date.parse(time));
          if (!stored || Math.abs(stored.level - level) > 0.0001)
            throw new Error(
              `meds/3765 at ${time} is ${stored?.level ?? "missing"}, not ${level} m`,
            );
        }
      },
    },
    ...REPEATS.map(repeated),
  ],
  questions: [
    {
      id: "meds-reference-differences",
      stations: ["meds/491", "meds/8074", "meds/8735", "meds/10750", "meds/11070", "meds/12710"],
      question:
        "At Bedford Institute (491), Campbell River (8074) and Winter Harbour (8735), the archive's levels differ from GESLA's copy of the same record by 0.05 to 0.3 m over runs of years, and at Winter Harbour in 2022 the archive gives IWLS's levels where GESLA's copy does not. At Michipicoten (10750), Thessalon (11070) and Port Dover (12710), a few hours of 1961 or 1962 differ by up to 8 cm. Were these years revised for a change of the gauge's reference, and on which datum are the archive's levels for them?",
      why: "It decides whether these gauges need a datum epoch where the archive's levels change reference.",
      meanwhile: "The store keeps the archive's levels as served, in one datum for each gauge.",
      asked: null,
      answer:
        "Held back until the catalogue merges, to go with the other CHS questions in one message.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
