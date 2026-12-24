import {
  dayAfter,
  flaggedSpan,
  medianGap,
  splitInto,
  type ErrataFile,
  type StoreReader,
} from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { RELEASE as DOI } from "./index.ts";

type Span = [since: string, until: string];

/** Throws unless `station` stands `m` meters higher in `span` than in `reference`, within 3 cm, against Puertos del Estado's gauges at Alcúdia and Palma. */
async function standsHigher(
  store: StoreReader,
  station: string,
  span: Span,
  reference: Span,
  m: number,
) {
  for (const neighbor of ["cmems/AlcudiaTG", "cmems/PalmadeMallorcaTG"]) {
    const shift =
      (await medianGap(store, neighbor, station, ...span)) -
      (await medianGap(store, neighbor, station, ...reference));
    if (Math.abs(shift - m) > 0.03)
      throw new Error(
        `${station} against ${neighbor} stands ${shift.toFixed(3)} m higher from ${span[0]} than from ${reference[0]}, not about ${m} m`,
      );
  }
}

/** Throws unless the store holds `station`'s level at `time` as `m`, in the source's `flag`. */
async function holds(store: StoreReader, station: string, time: string, m: number, flag: Flag) {
  const day = time.slice(0, 10);
  const row = (await store.levels(station, day, dayAfter(day, 1))).find(
    (o) => o.time === Date.parse(time),
  );
  if (!row || Math.abs(row.level - m) > 0.0001 || (row.source_flag ?? row.flag) !== flag)
    throw new Error(
      `${station} at ${time} is ${row ? `${row.level} m, flag ${row.source_flag ?? row.flag}` : "missing"}, not ${m} m`,
    );
}

const POLLENSA = "socib/Station_Pollensa";
const PORTO_CRISTO = "socib/Station_PortoCristo";
const SANT_ANTONI = "socib/Station_SantAntoni";
const SA_RAPITA = "socib/Station_SaRapita";
const RELEASE = `SOCIB's Zenodo release (https://doi.org/${DOI})`;

export default {
  errata: [
    {
      id: "socib-missing-flagged-good",
      stations: [SANT_ANTONI, SA_RAPITA],
      since: "2011-05-05",
      until: "2026-03-18",
      handling: "dropped",
      error: `${RELEASE} flags its missing minutes 1, good. Each holds netCDF's fill value, 9.96921e+36.`,
      response: "The minutes are left out as gaps.",
      evidence:
        "492,661 of Sant Antoni's 5,628,037 minutes and 1,113,684 of Sa Rapita's 7,608,037 hold the fill value, all flagged 1. SOCIB's monthly files flag the same minutes 9, missing.",
      async check(store) {
        if ((await store.levels(SA_RAPITA, "2011-05-05", "2011-06-05")).length)
          throw new Error(`the store holds ${SA_RAPITA} levels in a month SOCIB has none for`);
        const year = await store.levels(SA_RAPITA, "2016-01-01", "2017-01-01");
        if (!year.length || year.some((o) => Math.abs(o.level) > 15))
          throw new Error(`${SA_RAPITA}'s 2016 is empty or holds a fill value`);
      },
    },
    {
      id: "socib-release-interval",
      stations: [SANT_ANTONI, SA_RAPITA],
      handling: "corrected",
      error: `The description of ${RELEASE} says its measurements are every 10 minutes. The files hold one every minute, as their own \`time_sampling\` says.`,
      response: "The stations are listed at one-minute intervals, and every minute is stored.",
      evidence:
        "The files' times step by 60 s throughout, apart from gaps. Neighboring minutes hold the same level 6% of the time at Sant Antoni and under 1% at Sa Rapita, so the minutes aren't 10-minute values repeated.",
      async check(store) {
        for (const id of [SANT_ANTONI, SA_RAPITA]) {
          const rows = await store.levels(id, "2020-01-01", "2020-01-02");
          if (rows.length < 1000 || (await store.station(id))?.interval_s !== 60)
            throw new Error(`${id} holds ${rows.length} levels on 2020-01-01, not one a minute`);
        }
      },
    },
    {
      id: "socib-sant-antoni-release-clock",
      stations: [SANT_ANTONI],
      since: "2026-03-01",
      until: "2026-03-18",
      handling: "avoided",
      error: `${RELEASE} stamps Sant Antoni's readings from 1 to 17 March 2026 up to 4 hours late, and starts March with 4 hours of one repeated pair of levels.`,
      response:
        "The release is read to the end of February 2026, and SOCIB's monthly files from March.",
      evidence:
        "The release's readings are those of SOCIB's March 2026 file, 242 minutes later to 16 March and then 96 minutes later. Lagged against Puertos del Estado's Ibiza and Formentera gauges, the release fits best 220 minutes late and the monthly file within 20 minutes. In every month from March 2015 to February 2026 the two agree minute for minute, 0.025 m apart (erratum `socib-sant-antoni-release-zero`).",
      async check(store) {
        await holds(store, SANT_ANTONI, "2026-03-02T00:02:00Z", -0.128, Flag.good);
      },
    },
    {
      id: "socib-sant-antoni-release-zero",
      stations: [SANT_ANTONI],
      since: "2015-03-06",
      until: "2026-03-01",
      handling: "corrected",
      error: `${RELEASE} gives Sant Antoni 0.025 m lower than SOCIB's monthly files, which it reprocessed in December 2026. Both call the reference the geoid or the local vertical datum, and neither mentions a change.`,
      response:
        "The release's readings are a datum epoch of their own, to the end of February 2026, which converts to the monthly files' zero by adding 0.025 m. The values stay as served.",
      evidence:
        "Every one of the release's good readings from March 2015 to February 2026 is 0.025 m below the monthly file's for the same minute. Which zero is right isn't known.",
      async check(store) {
        await splitInto(store, SANT_ANTONI, ["2026-03-01T00:00:00Z"], [0.025, 0]);
        await holds(store, SANT_ANTONI, "2026-02-28T23:59:00Z", -0.137, Flag.good);
      },
    },
    {
      id: "socib-sa-rapita-2015-zero",
      stations: [SA_RAPITA],
      since: "2011-05-05",
      until: "2015-11-12",
      handling: "corrected",
      error:
        "Sa Rapita's levels return from the gap of July to November 2015 about 5 cm lower than before it, in one record with one datum. SOCIB doesn't mention a change.",
      response:
        "The record splits into datum epochs at 12:37 UTC on 12 November 2015, its first reading after the gap. The earlier one converts to the later by subtracting 0.05 m. The values stay as served.",
      evidence:
        "Median differences of daily means from Puertos del Estado's gauges, November 2011 to July 2015 against November 2015 to December 2025: 0.044 m higher by Alcúdia, 0.054 m by Palma and 0.052 m by Ibiza. SOCIB's catalog has another pressure sensor, SCB-SBE26003, from 12 November 2015, and the constant between its files' levels and their pressures goes from -1.85 to -1.89 m with it.",
      async check(store) {
        await splitInto(store, SA_RAPITA, ["2015-11-12T12:37:00Z"], [-0.05, 0]);
        await standsHigher(
          store,
          SA_RAPITA,
          ["2013-01-01", "2013-07-01"],
          ["2017-01-01", "2017-07-01"],
          0.05,
        );
      },
    },
    {
      id: "socib-sa-rapita-february-levels",
      stations: [SA_RAPITA],
      days: [
        ["2014-02-04", "2014-03-01"],
        ["2015-02-05", "2015-03-01"],
      ],
      handling: "flagged",
      error:
        "In February 2014, from the 4th, and February 2015, from the 5th, Sa Rapita's levels swing from about 20 cm below to 30 cm above where they usually stand against its neighbors'. SOCIB flags them good.",
      response:
        "The spans are flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "SOCIB's monthly files give the water and air pressure beside each level. They account for it to a millimeter in every other month they're both given, and in these two they don't. The day's median difference from Puertos del Estado's Palma gauge, 0.02 to 0.10 m in the weeks around them, runs from -0.06 to 0.37 m in 2014 and from -0.18 to 0.18 m in 2015, and from Alcúdia's it does the same. Copernicus Marine's and GESLA's records of the gauge start in 2020, so neither copies the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "socib-sa-rapita-monthly-flags",
      stations: [SA_RAPITA],
      since: "2011-05-05",
      until: "2025-12-12",
      handling: "avoided",
      error:
        "SOCIB's monthly files for Sa Rapita flag about 5,200 ordinary levels bad and give about 2,700 the flag for a missing value, and flag good the 1,029 levels of 10 July 2015 that read 1.4 m low.",
      response:
        "The levels and flags are read from SOCIB's Zenodo release for as long as it runs, and from the monthly files after that.",
      evidence:
        "The two hold the same level at each of the 6,494,353 minutes they share. The monthly files have one minute the release lacks, on 18 November 2020, flagged a spike, and the release none they lack. In each of the ten longest runs the monthly files call bad, the levels stand within 4 cm of their usual difference from Puertos del Estado's Palma, Alcúdia and Ibiza gauges.",
      async check(store) {
        await holds(store, SA_RAPITA, "2013-06-14T00:00:00Z", -0.0906, Flag.good);
        await holds(store, SA_RAPITA, "2015-07-10T05:11:00Z", -1.5702, Flag.bad);
      },
    },
    {
      id: "socib-pollensa-2012-dry",
      stations: [POLLENSA],
      since: "2012-08-28",
      until: "2012-08-29",
      from: "2012-08-28T10:01Z",
      to: "2012-08-28T10:59Z",
      handling: "flagged",
      error:
        "For an hour on 28 August 2012 Pollensa's pressure gauge reads about -1.89 m, as it would out of the water. SOCIB flags 14 of the levels good.",
      response:
        "Levels from 10:01 to before 10:59 UTC are flagged `suspect` where SOCIB calls them good, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "SOCIB's level is the water's pressure less the air's, as a height, less 1.86 m, so a gauge in the air reads about that. The levels on either side are within 0.35 m of the record's median. Copernicus Marine's and GESLA's records of the gauge start later, so neither copies the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "socib-pollensa-2022-06-no-levels",
      stations: [POLLENSA],
      since: "2022-06-01",
      until: "2022-06-16",
      handling: "refused",
      error:
        "SOCIB's file of Pollensa's pressure gauge for June 2022 has no sea level variable, unlike its other months. It runs from 1 to 15 June.",
      response:
        "The file is passed over, so those days are missing. It will be read once it has a sea level.",
      evidence:
        "The file lists the pressures and the water's temperature, with every water pressure missing, and neither `SLEV` nor its flags. From February 2020 the gauge's other files flag every level missing, so this one may have held none.",
      async check(store) {
        if ((await store.levels(POLLENSA, "2022-06-01", "2022-06-16")).length)
          throw new Error(`the store holds ${POLLENSA} levels for 1 to 15 June 2022`);
        if (!(await store.levels(POLLENSA, "2022-06-17", "2022-06-18")).length)
          throw new Error(`the store holds no ${POLLENSA} levels for 17 June 2022`);
      },
    },
    {
      id: "socib-pollensa-zeros",
      stations: [POLLENSA],
      since: "2012-03-12",
      until: "2022-06-16",
      handling: "corrected",
      error:
        "Pollensa's levels come back from three gaps, in August and November 2013 and November 2016, 4 to 6 cm lower than they went in, and its radar gauge, from June 2022, reads about 18 cm above the pressure gauge it replaced. SOCIB describes each as relative to the geoid.",
      response:
        "The record splits into datum epochs at the first reading after each gap. The four earlier ones convert to the radar gauge's by adding 0.07, 0.13, 0.17 and 0.18 m. The values stay as served.",
      evidence:
        "Median differences of daily means from Puertos del Estado's gauges at Alcúdia and Palma. The radar gauge's record, without January to March 2025, stands above the earlier spans by 0.069 and 0.061 m, 0.132 and 0.128 m, 0.173 and 0.162 m, and 0.184 and 0.182 m. Ibiza, across the channel from Mallorca, gives 0.055, 0.105, 0.148 and 0.181 m: its own level against Alcúdia's moves between 0 and 0.05 m from year to year. The constant between the pressure gauge's levels and its pressures goes from -1.86 to -1.89 m in August 2013 and stays there, so SOCIB made no allowance for the other steps. The pressure and radar gauges share no reading.",
      async check(store) {
        await splitInto(
          store,
          POLLENSA,
          [
            "2013-08-06T13:05:00Z",
            "2013-11-26T14:14:00Z",
            "2016-11-17T12:12:00Z",
            "2022-06-16T16:04:00Z",
          ],
          [0.07, 0.13, 0.17, 0.18, 0],
        );
        const radar: Span = ["2023-01-01", "2023-12-31"];
        await standsHigher(store, POLLENSA, ["2012-07-01", "2013-06-30"], radar, -0.07);
        await standsHigher(store, POLLENSA, ["2013-08-07", "2013-11-23"], radar, -0.13);
        await standsHigher(store, POLLENSA, ["2014-01-01", "2014-12-31"], radar, -0.17);
        await standsHigher(store, POLLENSA, ["2018-01-01", "2018-12-31"], radar, -0.18);
      },
    },
    {
      id: "socib-pollensa-2024-dropouts",
      stations: [POLLENSA],
      since: "2024-12-04",
      until: "2024-12-05",
      from: "2024-12-04T12:57Z",
      to: "2024-12-04T13:21Z",
      handling: "flagged",
      error:
        "At 12:57 and 13:20 UTC on 4 December 2024 Pollensa's radar gauge reads -17.157 and -15.271 m between ordinary levels. SOCIB flags both good.",
      response:
        "Levels from 12:57 to before 13:21 UTC are flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "The minutes before and after each are within 0.2 m of each other. Andratx's radar gauge, of the same model, does the same (erratum `socib-andratx-radar-faults`). Copernicus Marine's and GESLA's records of the gauge end in 2016, so neither copies the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "socib-pollensa-2025-radar-fault",
      stations: [POLLENSA],
      since: "2025-01-24",
      until: "2025-03-21",
      from: "2025-01-24T09:15Z",
      to: "2025-03-20T10:03Z",
      handling: "flagged",
      error:
        "Pollensa's radar gauge reads about 6 cm high after a gap on 24 January 2025, and through February sends levels as low as -98.69 m. SOCIB flags them good.",
      response:
        "Levels from 09:15 UTC on 24 January to before 10:03 UTC on 20 March 2025, when SOCIB's next deployment starts, are flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Against Puertos del Estado's gauges at Alcúdia and Palma, daily means stand 0.06 m higher than both before the gap and after 20 March. In February 1,098 readings flagged good are more than 0.8 m from the median. Copernicus Marine's and GESLA's records of the gauge end in 2016, so neither copies the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "socib-porto-cristo-2026-drift",
      stations: [PORTO_CRISTO],
      since: "2026-03-25",
      until: "2026-09-06",
      handling: "flagged",
      error:
        "Porto Cristo's levels climb about 20 cm against its neighbors' from late March to August 2026, and from late July jump by decimeters between minutes. They stop on 5 September. SOCIB flags most of them good.",
      response:
        "The span is flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "Monthly median differences from Puertos del Estado's Alcúdia gauge rise from -0.39 m in February to -0.34 m in April, -0.29 m in July and -0.18 m in August 2026, and from Palma's by as much. Copernicus Marine's record of the gauge ends in 2020, so it doesn't copy the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "socib-porto-cristo-zero",
      stations: [PORTO_CRISTO],
      since: "2024-09-01",
      until: "2026-10-08",
      handling: "corrected",
      error:
        "Porto Cristo's levels return on 8 October 2026 about 11 cm lower than they stood before the gauge began to drift (erratum `socib-porto-cristo-2026-drift`). SOCIB describes both as relative to the geoid.",
      response:
        "The record splits into datum epochs at 10:46 UTC on 8 October 2026, its first reading after the gap. The earlier one converts to the later by subtracting 0.11 m. The values stay as served.",
      evidence:
        "Median differences of daily means from Puertos del Estado's gauges, September 2024 to 24 March 2026 against 8 October to early December 2026: 0.114 m higher by Alcúdia, 0.115 m by Mahón and 0.101 m by Palma, over the later span's 36 days to compare. The gauges across the channel, at Ibiza and Formentera, give 0.17 and 0.16 m, since the sea there stood 5 cm higher against Alcúdia's than before: in October to December that difference has moved between -0.05 and 0.08 m from year to year, and Palma's and Mahón's by less than half as much. SOCIB's catalog has another pressure sensor, PIB-SBE54001, from October 2026, and its files keep one constant between levels and pressures throughout, -1.416 m, so it made no allowance for the change.",
      async check(store) {
        await splitInto(store, PORTO_CRISTO, ["2026-10-08T10:46:00Z"], [-0.11, 0]);
        await standsHigher(
          store,
          PORTO_CRISTO,
          ["2025-01-01", "2025-10-01"],
          ["2026-10-09", "2026-12-01"],
          0.11,
        );
      },
    },
    {
      id: "socib-andratx-radar-faults",
      stations: ["socib/Station_Andratx"],
      days: [
        ["2024-06-01", "2024-06-20"],
        ["2024-06-26", "2024-06-27"],
        ["2024-06-28", "2024-06-29"],
        ["2024-08-01", "2024-08-02"],
        ["2024-08-14", "2024-08-15"],
        ["2024-08-21", "2024-08-22"],
        ["2024-08-23", "2024-08-24"],
        ["2024-11-03", "2024-11-05"],
        ["2024-11-14", "2024-11-15"],
        ["2025-09-08", "2025-09-13"],
        ["2025-09-16", "2025-09-18"],
        ["2025-10-01", "2025-10-02"],
        ["2025-10-16", "2025-10-17"],
        ["2025-10-29", "2025-10-30"],
      ],
      handling: "flagged",
      error:
        "On some days in 2024 and 2025 Andratx's radar gauge sends levels meters below the sea, as low as -98.617 m, among ordinary ones. SOCIB flags 1,151 of them good.",
      response:
        "Those days are flagged `suspect`, keeping the source flag as `source_flag`. The values stay as served.",
      evidence:
        "They are the days with a reading flagged good more than 0.8 m from the record's median, and from 1 to 19 June 2024 every day but one is. Of those readings 941 are within 0.05 m of -98.6 m. Copernicus Marine's and GESLA's records of the gauge end in 2020, so neither copies the error.",
      check: (store, e) => flaggedSpan(store, e),
    },
  ],
  questions: [
    {
      id: "socib-datum-reference",
      stations: "every station",
      question:
        "How is the zero of each gauge tied to the reference your files call `geoid`, and is there a leveled benchmark at each gauge? If there is, what are its height and the zero's height below it?",
      why: "With each zero tied to a benchmark, the levels could be converted to other datums and compared between gauges.",
      meanwhile: "The datum is stored as `geoid`, as SOCIB gives it, and converts to no other.",
    },
    {
      id: "socib-zero-moves",
      stations: [POLLENSA, PORTO_CRISTO, SA_RAPITA],
      question:
        "Did the zero change with work on the gauges at Pollensa in August and November 2013, November 2016 and June 2022, at Sa Rapita in November 2015 and at Porto Cristo in October 2026, and by how much? Was Porto Cristo's sensor drifting from March 2026?",
      why: "Leveling at the visits would replace the offsets estimated from neighboring gauges, which are good to a centimeter or two.",
      meanwhile: "Each change opens a datum epoch, converted by the estimate.",
    },
    {
      id: "socib-sant-antoni-zero",
      stations: [SANT_ANTONI],
      question:
        "Your monthly files for Sant Antoni, reprocessed in December 2026, are 0.025 m higher than your Zenodo release. Which zero is right, and will a new version of the release follow? It would also correct the times of 1 to 17 March 2026 and the missing minutes flagged good.",
      why: "The epoch the release's readings are in would go, or the monthly files' offset would change.",
      meanwhile: "The release's readings convert to the monthly files' zero.",
    },
    {
      id: "socib-withdrawn-months",
      stations: ["socib/Station_Andratx", "socib/Station_ColoniaSantPere", POLLENSA, PORTO_CRISTO],
      question:
        "Will you publish again on THREDDS, and when, the months of Andratx before August 2023, of Colònia de Sant Pere and Porto Cristo before September 2024, and of Pollensa after March 2026?",
      why: "The store would hold them, where it now has only the part of the earlier ones that Copernicus Marine relays.",
      meanwhile: "Only the months THREDDS serves are stored.",
    },
    {
      id: "socib-minute-means",
      stations: "every station",
      question:
        "Is each one-minute level a mean or a single reading, and if a mean, does its time give the start, middle or end of the minute? The Zenodo files say both `average` and `instantaneous values`.",
      why: "The times could be off by up to a minute, and fast oscillations read differently in a mean.",
      meanwhile: "The times are stored as SOCIB gives them.",
    },
  ],
  retired: [],
} satisfies ErrataFile;
