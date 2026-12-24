import {
  dayAfter,
  flaggedSpan,
  splitInto,
  type ErrataFile,
  type StoreReader,
} from "../../errata.ts";

/** `station`'s levels from `since` to before `until`, a day by default; throws when the store holds none. */
async function levels(store: StoreReader, id: string, since: string, until = dayAfter(since, 1)) {
  const rows = (await store.levels(id, since, until)).map((o) => o.level);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Throws unless the tide is missing from `id` on each of `days`: its levels lie within `range` meters. */
async function tideless(store: StoreReader, id: string, days: string[], range: number) {
  for (const day of days) {
    const rows = await levels(store, id, day);
    const found = Math.max(...rows) - Math.min(...rows);
    if (found > range)
      throw new Error(`${id}'s levels on ${day} range over ${found.toFixed(2)} m, past ${range} m`);
  }
}

/** Throws unless `id`'s mean on `bad` less its mean on `good` is past `limit`, on the side of its sign. */
async function moved(store: StoreReader, id: string, bad: string, good: string, limit: number) {
  const d = mean(await levels(store, id, bad)) - mean(await levels(store, id, good));
  if (limit < 0 ? d >= limit : d <= limit)
    throw new Error(
      `${id}'s mean on ${bad} is ${d.toFixed(2)} m from ${good}'s, not past ${limit}`,
    );
}

/** Throws unless `id` less `other` moves past `limit`, on the side of its sign, from the span `good` to the span `bad`. */
async function apart(
  store: StoreReader,
  id: string,
  other: string,
  bad: [string, string],
  good: [string, string],
  limit: number,
) {
  const gap = async (span: [string, string]) =>
    mean(await levels(store, id, ...span)) - mean(await levels(store, other, ...span));
  const d = (await gap(bad)) - (await gap(good));
  if (limit < 0 ? d >= limit : d <= limit)
    throw new Error(
      `${id} less ${other} moves ${d.toFixed(2)} m from ${good[0]} to ${bad[0]}, not past ${limit}`,
    );
}

/** How the offsets that follow were found, and what counts as one. */
const FOUND =
  "Found by comparing SEPA's daily mean at each gauge with those of the four nearest of its other gauges, each less its own median, and looking for a week or more about 0.4 m or further off.";

export default {
  errata: [
    {
      id: "sepa-rothesay-zero",
      stations: ["sepa/133139"],
      until: "2016-06-08",
      handling: "avoided",
      error:
        "SEPA gives one height for the zero of its Rothesay gauge, dated 8 June 2016, and the levels before that date are on another zero, which reads about 0.25 m lower. No level lies between April 2007 and that day.",
      response:
        "Rothesay is split into two datum epochs at 10:45 UTC on 8 June 2016, the time SEPA gives its zero. The height above Ordnance Datum applies to the later one, and the earlier has none.",
      evidence:
        "Rothesay's levels less CMEMS's record of Millport (`cmems/Millport`), 12 km away, are a median 0.04, −0.02 and 0.01 m in 2002, 2003 and 2006, and 0.23, 0.29 and 0.22 m in 2016, 2017 and 2020. SEPA's daily means less those at Corpach move by the same amount. None of the other gauges whose zero SEPA dates within its levels shows a step there.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await splitInto(store, id, ["2016-06-08T10:45:00Z"], [null, 0]);
        const { epochs, datums } = (await store.station(id))!;
        if (Object.keys(epochs[0]!.datums).length || datums.AOD === undefined)
          throw new Error(`${id} converts its levels before ${e.until}, or none after`);
      },
    },
    {
      id: "sepa-gauge-datum-heights",
      stations: ["sepa/336675", "sepa/116037"],
      handling: "avoided",
      error:
        "The heights above Ordnance Datum SEPA gives for the zeros of its Arbroath and Tarbert gauges, −3.19 and −1.777 m, put their levels about 0.4 and 0.2 m lower than those of the gauges around them.",
      response:
        "The levels are kept on the gauge's own zero, and neither station gives an offset to Ordnance Datum. A height SEPA changes is taken as given.",
      evidence:
        "With SEPA's heights applied, the mean level at its other gauges with a height is 0.27 to 0.63 m above Ordnance Datum in 2026, and within 0.15 m of the Environment Agency's nearest gauge, leaving out Musselburgh and Kingston, which dry at low water and whose high waters agree within 0.1 m. Arbroath's is −0.09 m, 0.50 m below Aberdeen (`ea/E70739`), with its high and low waters both low. Tarbert's is 0.24 m, 0.32 m below Millport (`ea/E74039`) and 0.27 m below Girvan. By SEPA's daily means Arbroath has sat 0.3 to 0.5 m low against Buckie since 2007, and Tarbert 0.2 to 0.35 m low against Girvan since 1999, so neither gauge moved.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const id of e.stations!) {
          const station = await store.station(id);
          if (!station) throw new Error(`the store doesn't list ${id}`);
          if (station.datums.AOD !== undefined)
            throw new Error(`${id} gives an offset to Ordnance Datum`);
        }
        const above = async (id: string, height: number) =>
          mean(await levels(store, id, "2025-01-01", "2026-01-01")) + height;
        const arbroath = await above("sepa/336675", -3.19);
        const tarbert = (await above("sepa/116037", -1.777)) - (await above("sepa/133137", -1.374));
        if (arbroath > 0.05 || tarbert > -0.15)
          throw new Error(
            `SEPA's heights put 2025 at ${arbroath.toFixed(2)} m at Arbroath, and Tarbert ${tarbert.toFixed(2)} m from Girvan`,
          );
      },
    },
    {
      id: "sepa-tarbert-faults",
      stations: ["sepa/116037"],
      days: [
        ["1995-07-01", "1995-07-20"],
        ["1997-07-01", "1997-10-15"],
        ["1999-09-24", "1999-10-25"],
        ["2000-03-08", "2000-04-12"],
        ["2004-07-18", "2004-08-26"],
        ["2007-09-27", "2007-10-23"],
        ["2010-06-20", "2010-12-14"],
      ],
      handling: "flagged",
      error:
        "SEPA's Tarbert levels hold no tide from 1 to 19 July 1995 (0.00 m throughout) and from July to mid-October 1997 (0.36 m, then a slow ramp), and sit up to about 2 m off in five runs of weeks between 1999 and 2010. Most are coded good or unchecked.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. The last level of 2010 at a wrong height, on 13 December, is flagged with its day.",
      evidence: `${FOUND} The daily mean is off by a median 1.88 m in July 1995, 1.50 m in 1997, −0.92 and then 0.55 m in 1999, 0.62 and then −0.79 m in 2000, 0.84 and then −0.65 m in 2004, 0.95 and then −0.85 m in 2007, and 1.10 m in 2010. In the 15-minute levels of 1995, 1997 and 2010, less a tide fitted to 2024, the first two have no tide in them, and 2010 has the whole tide, raised by 0.2 to 2 m.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await tideless(store, e.stations![0]!, ["1995-07-10", "1997-08-03", "1997-09-12"], 0.1);
        await moved(store, e.stations![0]!, "2010-12-12", "2010-12-15", 1);
      },
    },
    {
      id: "sepa-rothesay-faults",
      stations: ["sepa/133139"],
      days: [
        ["1998-12-22", "1999-01-12"],
        ["2002-07-04", "2002-08-01"],
        ["2003-03-05", "2003-03-22"],
        ["2006-10-03", "2006-11-10"],
        ["2007-04-04", "2007-04-17"],
      ],
      handling: "flagged",
      error:
        "SEPA's Rothesay levels follow a straight line in place of the tide in July 2002, March 2003 and October 2006, stand at 0.40 m in April 2007, and lose the lower half of the tide from 25 October to 9 November 2006. In December 1998 and January 1999 they sit about 2 m low. All but April 2007 and November 2006 are coded good.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. Each run includes the part days it starts and ends on.",
      evidence: `${FOUND} The 15-minute levels of 2002, 2003, 2006 and 2007 show the lines: 1.36 to 0.78 m from 5 to 30 July 2002, 3.20 to 3.64 m from 6 to 20 March 2003, and 2.59 to 3.56 m from 4 to 23 October 2006, each with less than 0.06 m of change in a day.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await tideless(
          store,
          e.stations![0]!,
          ["2002-07-15", "2003-03-12", "2006-10-15", "2007-04-11"],
          0.1,
        );
      },
    },
    {
      id: "sepa-gourock-2014-drift",
      stations: ["sepa/363624"],
      since: "2014-09-12",
      until: "2015-01-19",
      handling: "flagged",
      error:
        "SEPA's Gourock levels climb from 0.3 m high when the record starts in September 2014 to about 9 m high in January 2015, coded unchecked. Its next levels, from late March 2015, are sound.",
      response:
        "The record from its start to 18 January 2015 is flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence:
        "Less a tide fitted to the gauge's own 2019, the levels are 0.3 m high on 12 September, 0.4 m on 2 October, 1.4 m on 1 November, 1.1 m on 1 December, 5.5 m on 21 December and 8.7 m on 10 January, and within 0.3 m from 27 March 2015.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await moved(store, e.stations![0]!, "2014-12-21", "2014-09-17", 4);
      },
    },
    {
      id: "sepa-girvan-offsets",
      stations: ["sepa/133137"],
      days: [
        ["2002-03-27", "2002-05-02"],
        ["2003-11-26", "2003-12-07"],
        ["2003-12-26", "2004-01-19"],
        ["2004-02-07", "2004-03-04"],
      ],
      handling: "flagged",
      error:
        "SEPA's Girvan levels wander about its zero between March 2002 and March 2004: about 0.5 m high for five weeks from late March 2002, and half a meter to a meter off, both ways, from late November 2003. They are coded good or unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} The runs are off by a median 0.50, 0.48, −0.55 and 0.54 m. Less a tide fitted to 2024, high and low waters of the 15-minute levels move together in all but the first, where low waters are raised most.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await moved(store, e.stations![0]!, "2004-02-08", "2004-02-06", 0.5);
      },
    },
    {
      id: "sepa-renfrew-2005-offset",
      stations: ["sepa/133138"],
      since: "2005-05-07",
      until: "2006-06-07",
      handling: "flagged",
      error:
        "SEPA's Renfrew levels sit about 0.4 m low from May 2005 to 6 June 2006, coded good, and come back overnight.",
      response:
        "7 May 2005 to 6 June 2006 is flagged `suspect`, keeping SEPA's own code as `source_flag`. The levels sink over the spring of 2005, so no day marks the start.",
      evidence: `${FOUND} Renfrew's daily mean is a median 0.42 m low over the span. Against Rothesay's it is 0.43 m low on 6 June 2006 and 0.11 m high on 7 June. High and low waters are low alike.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await apart(
          store,
          e.stations![0]!,
          "sepa/133139",
          ["2006-05-08", "2006-06-06"],
          ["2006-06-08", "2006-07-08"],
          -0.3,
        );
      },
    },
    {
      id: "sepa-arbroath-faults",
      stations: ["sepa/336675"],
      days: [
        ["2008-04-30", "2008-05-10"],
        ["2008-05-28", "2008-07-08"],
        ["2008-07-16", "2008-07-24"],
        ["2012-03-01", "2012-03-19"],
        ["2012-03-24", "2012-04-11"],
        ["2012-05-14", "2012-05-29"],
      ],
      handling: "flagged",
      error:
        "SEPA's Arbroath levels lose the top of the tide in runs of days from 30 April to 23 July 2008, by up to 2 m, coded good, and sit 0.4 to 0.8 m high in three runs between March and May 2012, coded unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} Less a tide fitted to 2024, the 15-minute levels of 19 to 22 June 2008 are 2.1 to 2.2 m low about high water and within 0.1 m about low water. Those of 2012 are raised by the same amount at both.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flaggedSpan(store, e);
        const highest = Math.max(...(await levels(store, id, "2008-06-20", "2008-06-23")));
        if (highest > 3.5)
          throw new Error(`${id} reaches ${highest.toFixed(2)} m from 20 to 22 June 2008`);
        await moved(store, id, "2012-05-24", "2012-05-10", 0.4);
      },
    },
    {
      id: "sepa-newport-offsets",
      stations: ["sepa/14914"],
      days: [
        ["2002-09-16", "2002-10-17"],
        ["2007-04-08", "2009-08-15"],
        ["2009-09-08", "2009-09-13"],
        ["2020-12-23", "2021-03-05"],
        ["2021-06-30", "2021-07-31"],
      ],
      handling: "flagged",
      error:
        "SEPA's Newport levels sit about 0.5 m low for a month in autumn 2002 and from April 2007 to August 2009, with breaks of days, and climb to 0.8 and 1.0 m high in the winter of 2020 and in July 2021 before dropping back within a day or two. They are coded good.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. The breaks between April 2007 and August 2009 are flagged with the rest, since the level goes on moving by tenths of a meter within them.",
      evidence: `${FOUND} The runs are off by a median 0.5 m, against Arbroath and Buckie alike. In the 15-minute levels of 2002 and 2008, less a tide fitted to 2024, high and low waters are low by the same amount.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await apart(
          store,
          e.stations![0]!,
          "sepa/336675",
          ["2008-10-01", "2008-11-01"],
          ["2012-10-01", "2012-11-01"],
          -0.3,
        );
      },
    },
    {
      id: "sepa-buckie-2016-high-waters",
      stations: ["sepa/116009"],
      since: "2016-06-08",
      until: "2016-08-28",
      handling: "flagged",
      error:
        "SEPA's Buckie levels lose up to 1.5 m of high water on most days from 8 June to 27 August 2016, coded good, and lag the tide by up to an hour.",
      response:
        "8 June to 27 August 2016 is flagged `suspect` whole, keeping SEPA's own code as `source_flag`, since the fault comes and goes within it.",
      evidence: `${FOUND} Less a tide fitted to 2024, the 15-minute levels about high water are 1.35 m low on 10 June, 1.46 m on 19 July and 1.51 m on 6 August, and those about low water within 0.4 m. The month's best fit to the tide at Moray Firth comes 35 to 50 minutes late in June to August, and 5 to 10 in the other months.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await moved(store, e.stations![0]!, "2016-07-19", "2016-09-02", -0.4);
      },
    },
    {
      id: "sepa-kirkcudbright-faults",
      stations: ["sepa/506171"],
      days: [
        ["2018-07-19", "2018-08-01"],
        ["2018-08-15", "2018-09-05"],
        ["2018-10-03", "2018-10-10"],
        ["2019-08-31", "2019-10-03"],
        ["2025-07-23", "2025-08-02"],
      ],
      handling: "flagged",
      error:
        "SEPA's Kirkcudbright Bay levels hold little or no tide in runs of days from July to October 2018, where the gauge ranges over 7 m, sit about 0.75 m high in September 2019, and are a scatter of readings, many 0.00 m, from 23 July to 1 August 2025. Days of each are coded good, estimated or unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} In the 15-minute levels, high waters of 20 to 30 July 2018 reach 1.1 to 2.2 m, against 7.6 m the day before. From 4 to 8 October 2018 every level is within 0.04 m of 0.60 m.`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await tideless(store, e.stations![0]!, ["2018-08-19", "2018-08-25", "2018-10-05"], 0.1);
      },
    },
  ],
  questions: [
    {
      id: "sepa-gauge-datum-zero",
      stations: ["sepa/116009", "sepa/234184", "sepa/234187", "sepa/133137", "sepa/14914"],
      question:
        "Your API gives the gauge datum of Buckie, Clachnaharry and Corpach as 0 with no unit, and those of Girvan and Newport as −1.374 and −2.9 with no unit, where your other tide gauges say AOD. Is each a height in meters above Ordnance Datum, and are the three zeros surveyed or a default?",
      why: "The store would give Buckie, Clachnaharry and Corpach an offset to Ordnance Datum.",
      meanwhile:
        "The three have no offset to Ordnance Datum, though their mean levels would suit one of 0. Girvan's and Newport's heights are used, since they put their mean levels where the gauges around them have theirs.",
    },
    {
      id: "sepa-island-ordnance-datum",
      stations: ["sepa/536545", "sepa/536544", "sepa/511674", "sepa/511675"],
      question:
        "Which Ordnance Datum are your gauge datums at Kirkwall, Stromness, Eriskay and Berneray above: Newlyn, or the islands' own local datum?",
      why: "The store would name the datum, and could compare the islands' levels with the mainland's.",
      meanwhile: "They are labeled `AOD`, as SEPA labels them, like every other gauge.",
    },
    {
      id: "sepa-credits-by-referer",
      stations: "every station",
      question:
        "We read your tide gauges every hour with no key, sending our project's address as the `Referer` your documentation asks for. How many credits a day does that give us, and would you rather we registered for a key?",
      why: "It decides how many years a backfill can read in a day.",
      meanwhile:
        "Backfills are kept within the 5,000 credits a day your documentation gives anonymous use.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
