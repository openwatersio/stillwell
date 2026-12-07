import { flaggedSpan, medianGap, type ErrataFile, type StoreReader } from "../../errata.ts";
import { zeroOverrides, zeroSteps } from "./datum.ts";

/** GESLA's copy of Three Mile Slough, which holds DWR's stage on NAVD88 throughout. */
const THREE_MILE = "gesla/three_mile_slough_at_san_joaquin_river-b95060-usa-cdwr";

/**
 * Throws unless the store keeps every gauge of `datum.ts` in an epoch for each
 * zero, converted as the table says, and B95060's values on either side of its
 * last change differ from GESLA's as those conversions say.
 */
async function zeroEpochs(store: StoreReader): Promise<void> {
  const { splits, epochs } = zeroOverrides("dwr");
  for (const [id, days] of Object.entries(splits)) {
    const station = await store.station(id);
    if (!station) throw new Error(`the store doesn't list ${id}`);
    if (station.datum !== "GZ") throw new Error(`${id} reads ${station.datum}, not stage`);
    const starts = [null, ...days.map((d) => `${d.since}T08:00:00Z`)];
    const want = starts.map((since, i) => [
      since?.slice(0, 10) ?? null,
      i === days.length ? 0 : (epochs[`${id} ${since ?? "start"}`]?.to_current ?? null),
    ]);
    const got = station.epochs.map((e) => [e.since?.slice(0, 10) ?? null, e.to_current]);
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(`${id}'s epochs are ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
  // GESLA's copy, on NAVD88 throughout, less the store's own values. September 2004 shares too few
  // hours to judge: both records have a gap, and DWR's readings of 23 to 28 September are off the hour.
  for (const [since, until, expected] of [
    ["1986-09-01", "1986-10-01", 0.713],
    ["2003-09-01", "2003-10-01", -0.201],
    ["2006-09-01", "2006-10-01", 0],
  ] as const) {
    const gap = await medianGap(store, "dwr/B95060", THREE_MILE, since, until);
    if (Math.abs(gap - expected) > 0.005)
      throw new Error(`GESLA's Three Mile Slough is ${gap} m above dwr/B95060 in ${since}`);
  }
}

export default {
  errata: [
    {
      id: "dwr-stage-zero-changes",
      stations: Object.keys(zeroSteps()).map((number) => `dwr/${number}`),
      since: null,
      until: "2023-03-01",
      handling: "corrected",
      error:
        "WDL's stage files hold each reading on the gauge zero of its day, under one name and with no note of a change. Many gauges are on NAVD88 from 1 October 2005, most of them from the USED datum, whose levels read 3 ft above NGVD29's, and Sacramento at I Street from 6 September 2016. Some of them move from NGVD29 to USED on 1 October 1987 (Antioch in 1985, Tom Paine Slough above Intake in 1995, and back for 1996-97). Antioch (1995), Miner Slough (1996), Bryte (1988), San Andreas (2022) and the Liberty Island canal gauge (2023) change at other times.",
      response:
        "Each change opens a datum epoch (`overrides.splits`, from the table in `datum.ts`). Earlier epochs convert to the current one by DWR's listed NAVD88 adjustments, by 3 ft between NGVD29 and USED, by 0.075 m at Antioch in 1995 and by 0.091 m at the canal gauge. Epochs before the changes at Miner Slough, Bryte and San Andreas don't convert, since nothing measures those steps closely.",
      evidence:
        "DWR's CDEC pages [October 2006 Datum Change Information](http://cdec.water.ca.gov/misc/datum_change2006.html), which gives the older zero as NGVD29 plus 3 ft, and [October 2016 Datum Change Information](http://cdec.water.ca.gov/misc/datum_change2016.html) list each gauge's adjustment. The files step by it at 00:00 PST on 1 October 2005, and by 3 ft at 00:00 PST on 1 October of the year they take USED. Against NOAA's Port Chicago (9415144), August and September means of B91212, B95020, B95060, B95460, B95580 and B95660 differ from 2005 to 2006 by 0.1 to 1.9 cm after conversion. Against the same gauge, Antioch's August and September mean falls 6.7 cm from 1995 to 1996 as filed, while those of B95580 and B95060 rise 1.4 and 0.7 cm. GESLA's copies, which DWR supplied and which hold most gauges on NAVD88 throughout, match the converted epochs to 1 mm at most gauges.",
      check: zeroEpochs,
    },
    {
      id: "dwr-tom-paine-intake-1996",
      stations: ["dwr/B95421", "gesla/tom_paine_slough_above_intake_structure-b95421-usa-cdwr"],
      since: "1995-10-01",
      until: "1997-08-01",
      handling: "flagged",
      error:
        "Tom Paine Slough above Intake Structure (B95421) holds, from 1 October 1995 to 30 September 1996, the same values as Tom Paine Slough above Mouth (B95420). From 1 October 1996 to its gap in January 1997 it reads about 0.8 m below that gauge, as it did before 1995 on NGVD29.",
      response:
        "1 October 1995 to 31 July 1997 is flagged `suspect`, keeping the source's own flag as `source_flag`. GESLA's copy holds the same values and is flagged with it.",
      evidence:
        "The two WDL files compared at every shared time: identical from 1 October 1995 to 30 September 1996, and by day about 0.9 m apart before and 0.8 m after. B95421's record resumes on 1 August 1997.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "dwr-a02100-zero-change-day",
      stations: ["dwr/A02100"],
      since: "2016-09-06",
      until: "2016-09-07",
      handling: "flagged",
      error:
        "Sacramento at I Street changes zero between 12:15 and 13:00 PST on 6 September 2016. A datum epoch starts on a whole day, so that morning's values fall in the epoch of the new zero.",
      response:
        "6 September 2016 (UTC) is flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence: "The WDL file's step between consecutive readings.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "dwr-b91511-zero-change-day",
      stations: ["dwr/B91511"],
      since: "2023-02-28",
      until: "2023-03-01",
      handling: "flagged",
      error:
        "The Liberty Island canal gauge changes zero at 09:30 PST on 28 February 2023. A datum epoch starts on a whole day, so that morning's values fall in the epoch of the new zero.",
      response:
        "28 February 2023 (UTC) is flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence: "The WDL file's step between consecutive readings, against GESLA's copy.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "dwr-b95620-another-header",
      stations: [],
      handling: "refused",
      error:
        "WDL's raw stage file for San Joaquin River at Rindge Pump (B95620) carries the header of another station, B95468 (Middle River at Middle River).",
      response:
        "The adapter refuses a file that names another station, so the store has no `dwr` station or values for B95620 until WDL fixes it. A refresh lists B95620 only while its file is usable. `stations` stays empty, since the store lists no such station.",
      evidence:
        "On 2026-12-03 the file's header names B95468, with variable code 821 and no notes, where B95620's own number and its stage variable, 233, belong. B95468's own stage file names B95468 with variable 233. Refreshes of the list on 2026-11-25 and 2026-12-03 found the same header.",
      // Another WDL station's levels show the read isn't empty for another reason.
      check: async (store) => {
        if (!(await store.levels("dwr/B95060", "2025-01-01", "2026-01-01")).length)
          throw new Error("the store holds no B95060 levels in 2025");
        if (await store.station("dwr/B95620")) throw new Error("the store lists dwr/B95620");
      },
    },
  ],
  retired: ["dwr-b95580-another-header"],
  questions: [
    {
      id: "dwr-stage-zero-history-question",
      stations: [
        "dwr/A02104",
        "dwr/B91475",
        "dwr/B91511",
        "dwr/B95020",
        "dwr/B95100",
        "dwr/B95421",
      ],
      question:
        "Your Water Data Library stage files change gauge zero on 1 October 2005 by the NAVD88 adjustments on your CDEC datum change page, and 3 ft earlier where a gauge moved from NGVD29 to the USED datum. What changed at Bryte (A02104) on 1 October 1988, Miner Slough (B91475) on 1 October 1996, Antioch (B95020) on 1 October 1995, San Andreas (B95100) between July 2020 and September 2022, and the Liberty Island canal gauge (B91511) on 28 February 2023, and by how much? Is Tom Paine Slough above Intake (B95421) from October 1995 to January 1997 meant to hold its own readings?",
      why: "The amounts would convert the earlier readings at Bryte, Miner Slough and San Andreas, and replace the ones measured at Antioch and the canal gauge.",
      meanwhile:
        "Each change opens a datum epoch. Bryte, Miner Slough and San Andreas aren't converted across theirs, Antioch converts by 0.075 m and the canal gauge by 0.091 m, and Tom Paine Slough's span is flagged `suspect`.",
    },
  ],
} satisfies ErrataFile;
