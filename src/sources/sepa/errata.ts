import {
  dayAfter,
  flaggedSpan,
  splitInto,
  type ErrataFile,
  type Erratum,
  type StoreReader,
} from "../../errata.ts";
import { WRONG_ZEROS } from "./index.ts";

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

/**
 * Throws unless `e`'s levels are suspect and keep SEPA's own codes, and each of its runs holds some in every year it
 * touches: `flaggedSpan` counts an erratum's runs together, so it passes with one of them never loaded.
 */
async function flagged(store: StoreReader, e: Erratum) {
  if (!e.since || !e.until)
    throw new Error(`${e.id} has an open span, whose years can't be counted`);
  await flaggedSpan(store, e, undefined, { requireSourceFlag: true });
  for (const [since, until] of e.days ?? [[e.since, e.until]])
    for (let from = since; from < until;) {
      const next = `${Number(from.slice(0, 4)) + 1}-01-01`;
      const to = next < until ? next : until;
      await levels(store, e.stations![0]!, from, to);
      from = to;
    }
}

/** How the offsets that follow were found, and what counts as one. */
const FOUND =
  "Found by comparing SEPA's daily mean at each gauge with those of the four nearest of its other gauges, each less its own median, and looking for a week or more about 0.4 m or further off. Each run's ends were then read in the 15-minute levels, most of them against the tide at the nearest gauge in GESLA.";

/** Why no flagged erratum lists a copy of its levels in another source. */
const NO_COPY =
  "No other source's record stands within 9 km of a SEPA gauge, so none copies these levels.";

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
        "With SEPA's heights applied, the mean level at its other gauges with a height is 0.27 to 0.63 m above Ordnance Datum in 2026, and within 0.2 m of the Environment Agency's nearest gauge, leaving out Musselburgh and Kingston, which dry at low water and whose high waters agree within 0.1 m. The heights were reviewed by hand in December 2026, and one that put a gauge 0.3 m or more from the gauges around it was left out. Arbroath's is −0.09 m, 0.50 m below Aberdeen (`ea/E70739`), with its high and low waters both low. Tarbert's is 0.24 m, 0.32 m below Millport (`ea/E74039`) and 0.27 m below Girvan. By SEPA's daily means Arbroath has sat 0.3 to 0.5 m low against Buckie since 2007, and Tarbert 0.2 to 0.35 m low against Girvan since 1999, so neither gauge moved.",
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
        const girvan = (await store.station("sepa/133137"))?.datums.AOD;
        if (girvan === undefined)
          throw new Error("sepa/133137 gives no offset to compare Tarbert with");
        const arbroath = await above("sepa/336675", WRONG_ZEROS["336675"]);
        const tarbert =
          (await above("sepa/116037", WRONG_ZEROS["116037"])) -
          (await above("sepa/133137", girvan));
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
        ["1997-07-01", "1997-10-16"],
        ["1999-09-24", "1999-10-26"],
        ["2000-03-08", "2000-04-13"],
        ["2004-07-19", "2004-08-27"],
        ["2007-09-27", "2007-10-24"],
        ["2010-06-20", "2010-12-14"],
      ],
      handling: "flagged",
      error:
        "SEPA's Tarbert levels hold no tide in six runs of weeks. They stand at 0.00 m from 1 to 19 July 1995, at 0.36 m and then on a slow ramp from July to mid-October 1997, and at 2.83 m and then 1.00 and 1.23 m from 27 September to 23 October 2007, and follow a straight line in place of the tide in the autumn of 1999, the spring of 2000 and the summer of 2004. From June to December 2010 they hold the tide, up to about 2 m high. Most are coded good or unchecked.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. The last level of 2010 at a wrong height, on 13 December, is flagged with its day.",
      evidence: `${FOUND} The lines run from 0.92 to 2.91 m between 04:45 on 24 September and 14:15 on 25 October 1999, from 2.93 to 0.60 m between 11:45 on 8 March and 12:00 on 12 April 2000, and from 3.37 to 1.06 m between 01:15 on 19 July and 13:30 on 26 August 2004, each moving about 0.065 m a day. In 2007 the levels stand at 2.83 m until 10 October, at 1.00 m until 15 October and at 1.23 m until 08:30 on the 23rd. Less a tide fitted to 2024, those of 2010 have the whole tide, raised by 0.2 to 2 m. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
        await tideless(
          store,
          e.stations![0]!,
          [
            "1995-07-10",
            "1997-08-03",
            "1997-09-12",
            "1999-10-05",
            "2000-03-25",
            "2004-08-01",
            "2007-10-07",
          ],
          0.1,
        );
        await moved(store, e.stations![0]!, "2010-12-12", "2010-12-15", 1);
      },
    },
    {
      id: "sepa-rothesay-faults",
      stations: ["sepa/133139"],
      days: [
        ["1998-12-22", "1999-01-14"],
        ["2002-07-04", "2002-08-01"],
        ["2003-03-05", "2003-03-22"],
        ["2006-10-03", "2006-11-10"],
        ["2007-04-04", "2007-04-17"],
      ],
      handling: "flagged",
      error:
        "SEPA's Rothesay levels follow a straight line in place of the tide in July 2002, March 2003 and October 2006, stand at 0.40 m in April 2007, and lose the lower half of the tide from 25 October to 9 November 2006. They stand at 0.00 m from the night of 26 December 1998 to 11 January 1999, after days with drops toward 0 in them, and then repeat the levels of 11 January, drop and all, about a day later. All but April 2007 and November 2006 are coded good.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. Each run includes the part days it starts and ends on.",
      evidence: `${FOUND} The 15-minute levels of 2002, 2003, 2006 and 2007 show the lines: 1.36 to 0.78 m from 5 to 30 July 2002, 3.20 to 3.64 m from 6 to 20 March 2003, and 2.59 to 3.56 m from 4 to 23 October 2006, each with less than 0.06 m of change in a day. The levels from 11:15 on 11 January 1999 to 08:45 the next day come again exactly a day later. High waters agree with Millport's (\`gesla/millport-mil-gbr-bodc\`) within 0.05 m the first time, and are 0.24 and 0.38 m high in the repeat. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
        await tideless(
          store,
          e.stations![0]!,
          ["1999-01-05", "2002-07-15", "2003-03-12", "2006-10-15", "2007-04-11"],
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
      evidence: `Less a tide fitted to the gauge's own 2019, the levels are 0.3 m high on 12 September, 0.4 m on 2 October, 1.4 m on 1 November, 1.1 m on 1 December, 5.5 m on 21 December and 8.7 m on 10 January, and within 0.3 m from 27 March 2015. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
        await moved(store, e.stations![0]!, "2014-12-21", "2014-09-17", 4);
      },
    },
    {
      id: "sepa-girvan-offsets",
      stations: ["sepa/133137"],
      days: [
        ["2002-03-27", "2002-05-03"],
        ["2003-11-26", "2003-12-07"],
        ["2003-12-26", "2004-01-20"],
        ["2004-02-07", "2004-03-04"],
      ],
      handling: "flagged",
      error:
        "SEPA's Girvan levels wander about its zero between March 2002 and March 2004: about 0.5 m high for five weeks from late March 2002, and half a meter to a meter off, both ways, from late November 2003. They are coded good or unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} The runs are off by a median 0.50, 0.48, −0.55 and 0.54 m. Less a tide fitted to 2024, high and low waters of the 15-minute levels move together in all but the first, where low waters are raised most. Against Portpatrick, low waters come down by 0.5 m during 2 May 2002, and high and low waters rise by 0.8 m or more during 19 January 2004. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
        await moved(store, e.stations![0]!, "2004-02-08", "2004-02-06", 0.5);
      },
    },
    {
      id: "sepa-renfrew-2005-offset",
      stations: ["sepa/133138"],
      since: "2005-05-07",
      until: "2006-06-08",
      handling: "flagged",
      error:
        "SEPA's Renfrew levels sit about 0.4 m low from May 2005 to 7 June 2006, coded good, and come back about noon that day.",
      response:
        "7 May 2005 to 7 June 2006 is flagged `suspect`, keeping SEPA's own code as `source_flag`. The levels sink over the spring of 2005, so no day marks the start.",
      evidence: `${FOUND} Renfrew's daily mean is a median 0.42 m low over the span. High and low waters are low alike. Against Millport's, both rise by 0.5 to 0.7 m between the morning and the afternoon of 7 June 2006. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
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
        ["2008-05-28", "2008-07-11"],
        ["2008-07-16", "2008-07-25"],
        ["2012-03-01", "2012-03-19"],
        ["2012-03-24", "2012-04-11"],
        ["2012-05-14", "2012-05-30"],
      ],
      handling: "flagged",
      error:
        "SEPA's Arbroath levels lose the top of the tide in runs of days from 30 April to 24 July 2008, by up to 2 m, coded good, and sit 0.4 to 0.8 m high in three runs between March and May 2012, coded unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} Less a tide fitted to 2024, the 15-minute levels of 19 to 22 June 2008 are 2.1 to 2.2 m low about high water and within 0.1 m about low water. Those of 2012 are raised by the same amount at both. Against Aberdeen's, high waters are back to within 0.1 m of their usual height from 10 May, 11 July and 25 July 2008, while those of the evenings of 8 to 10 July are still 0.2 to 0.5 m low. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await flagged(store, e);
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
        ["2002-09-16", "2002-10-18"],
        ["2007-04-08", "2009-08-16"],
        ["2009-09-08", "2009-09-14"],
        ["2020-12-10", "2021-03-05"],
        ["2021-07-01", "2021-07-31"],
      ],
      handling: "flagged",
      error:
        "SEPA's Newport levels sit about 0.5 m low for a month in autumn 2002 and from April 2007 to August 2009, with breaks of days, and up to 0.8 m low from 8 to 13 September 2009. They are 0.3 to 0.4 m high by December 2020, climb to 0.7 m by the start of March 2021 and drop back on the 4th, and are 0.5 to 0.9 m high from 1 to 26 July 2021, then sink over the days after. They are coded good.",
      response:
        "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`. The breaks between April 2007 and August 2009 are flagged with the rest, since the level goes on moving by tenths of a meter within them. The run of 2020 is flagged from the first day compared, and the levels of the weeks before it may be high too.",
      evidence: `${FOUND} The runs are off by a median 0.5 m, against Arbroath and Buckie alike. In the 15-minute levels of 2002 and 2008, less a tide fitted to 2024, high and low waters are low by the same amount. Newport's daily mean less Leith's (\`gesla/leith-lei-gbr-bodc\`) is a median 0.05 to 0.15 m in March to June and in August 2021, 0.41 to 0.52 m from 10 to 19 December 2020, 0.85 m on 1 March 2021, 0.16 m on 30 June, 0.64 m on 1 July and 0.98 m on 25 July. Its highest level, on 16 November 2020, is 0.31 m above Leith's. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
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
      until: "2016-08-29",
      handling: "flagged",
      error:
        "SEPA's Buckie levels lose up to 1.5 m of high water on most days from 8 June to 28 August 2016, coded good, and lag the tide by up to an hour.",
      response:
        "8 June to 28 August 2016 is flagged `suspect` whole, keeping SEPA's own code as `source_flag`, since the fault comes and goes within it.",
      evidence: `${FOUND} Less a tide fitted to 2024, the 15-minute levels about high water are 1.35 m low on 10 June, 1.46 m on 19 July and 1.51 m on 6 August, and those about low water within 0.4 m. The month's best fit to the tide at Moray Firth comes 35 to 50 minutes late in June to August, and 5 to 10 in the other months. Against Aberdeen's, the morning high water of 28 August is still about 0.6 m low, and those from the 29th are sound. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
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
        ["2019-08-31", "2019-10-04"],
        ["2025-07-23", "2025-08-02"],
      ],
      handling: "flagged",
      error:
        "SEPA's Kirkcudbright Bay levels hold little or no tide in runs of days from July to October 2018, where the gauge ranges over 7 m, sit 0.5 to 1.1 m high from 31 August to 3 October 2019, and are a scatter of readings, many 0.00 m, from 23 July to 1 August 2025. Days of each are coded good, estimated or unchecked.",
      response: "Those days are flagged `suspect`, keeping SEPA's own code as `source_flag`.",
      evidence: `${FOUND} In the 15-minute levels, high waters of 20 to 30 July 2018 reach 1.1 to 2.2 m, against 7.6 m the day before. From 4 to 8 October 2018 every level is within 0.04 m of 0.60 m. Less a tide fitted to the rest of 2019, high and low waters of September 2019 are high alike. ${NO_COPY}`,
      reported: null,
      report: null,
      check: async (store, e) => {
        await flagged(store, e);
        await tideless(store, e.stations![0]!, ["2018-08-19", "2018-08-25", "2018-10-05"], 0.1);
      },
    },
  ],
  questions: [
    {
      id: "sepa-gauge-datum-zero",
      stations: ["sepa/116009", "sepa/234184", "sepa/234187"],
      question:
        'At Buckie (116009), Clachnaharry (234184) and Corpach (234187) your API gives `station_gauge_datum` as 0.0 and `station_gauge_datum_unit` as "---". At seven other tide gauges, such as Cromarty (492364), it gives 0.0 with the unit "AOD". Does 0.0 with "---" mean that the levels are already in meters above Ordnance Datum, as at Cromarty, or that no datum has been entered?',
      why: "If they are above Ordnance Datum, the store would give the three gauges an offset to it.",
      meanwhile:
        "The three have no offset to Ordnance Datum, though their mean levels in 2026 are within 0.1 m of the Environment Agency's nearest gauge with an offset of 0.",
    },
    {
      id: "sepa-island-ordnance-datum",
      stations: ["sepa/536545", "sepa/536544", "sepa/511674", "sepa/511675"],
      question:
        "At Kirkwall (536545), Stromness (536544), Eriskay (511674) and Berneray (511675) your API gives `station_gauge_datum` as 0.0 and `station_gauge_datum_unit` as \"AOD\". Is that Ordnance Datum Newlyn, or the islands' own Ordnance Datum, such as Stornoway's for Eriskay and Berneray?",
      why: "The store would name the datum, and could compare the islands' levels with the mainland's.",
      meanwhile:
        "They are labeled `AOD`, as SEPA labels them, like every other gauge. Their mean levels in 2026 are 0.08 and 0.14 m above Wick's at Kirkwall and Stromness, and 0.14 and 0.12 m below Ullapool's at Eriskay and Berneray, too close to tell the datums apart.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
