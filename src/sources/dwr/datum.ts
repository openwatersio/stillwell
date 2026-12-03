/**
 * Where DWR's stage files change zero. A file holds each reading on the zero of
 * its day, with no note of it, so each change opens a datum epoch
 * (`overrides.splits`), and the earlier epochs convert to the current one by
 * the sum of the changes after them. Erratum `dwr-stage-zero-changes` gives the
 * evidence.
 */
import type { Overrides } from "../../schema.ts";

const FOOT = 0.3048;

interface Step {
  /** The first PST day on the new zero. */
  since: string;
  /** Meters to add to a level on the old zero to put it on the new one; null where nothing measures it. */
  add: number | null;
  note: string;
}

/**
 * DWR's adjustments to NAVD88 in feet, by station, as its CDEC page "October
 * 2006 Datum Change Information" lists them
 * (http://cdec.water.ca.gov/misc/datum_change2006.html). The stage files take
 * them on 1 October 2005, the start of that water year. Its row "B91560,
 * Sacramento River at Walnut Gr." is Walnut Grove's B91651, and B95218 takes
 * the row of Rock Slough, which it lists as B95220.
 */
const NAVD88_FEET: Record<string, number> = {
  A02104: -0.54, B91212: -0.6, B91510: 2.59, B91560: -1.04, B91651: -0.36, B91750: -0.45,
  B94100: -0.46, B94150: -0.41, B94175: -0.75, B95020: -0.11, B95060: -0.66, B95100: -0.27,
  B95218: -0.45, B95250: -0.59, B95260: -0.36, B95261: -0.31, B95270: -0.28, B95283: -0.38,
  B95290: -0.66, B95300: -0.58, B95310: -0.58, B95325: -0.53, B95340: -0.49, B95365: -0.42,
  B95366: -0.42, B95380: -0.49, B95400: -0.52, B95420: -0.48, B95421: -0.48, B95460: -0.27,
  B95468: -0.2, B95500: -0.47, B95503: -0.54, B95530: -0.79, B95540: -0.71, B95580: -0.35,
  B95660: -0.87, B95740: -0.73, B95765: -0.73, B95820: 2.38,
}; // prettier-ignore

/**
 * The day each gauge's file moves from NGVD29 to the USED datum, whose levels
 * read 3 ft higher: the zero DWR's CDEC page means by "NGVD29 datum + 3 feet".
 */
const TOOK_USED: Record<string, string> = {
  B91651: "1987-10-01",
  B94100: "1987-10-01",
  B94150: "1987-10-01",
  B94175: "1987-10-01",
  B95020: "1985-10-01",
  B95060: "1987-10-01",
  B95100: "1987-10-01",
  B95270: "1987-10-01",
  B95400: "1987-10-01",
  B95420: "1987-10-01",
  B95421: "1995-10-01",
  B95500: "1987-10-01",
  E33510: "1987-10-01",
};

/** The changes DWR's pages don't list under these two rules. */
const OTHERS: Record<string, Step[]> = {
  A02100: [
    {
      since: "2016-09-06",
      add: 2.37 * FOOT,
      note: "I Street's file steps up about 0.71 m between 12:15 and 13:00 PST on 6 September 2016, to NAVD88; DWR's CDEC page \"October 2016 Datum Change Information\" adds 2.37 ft to NGVD29.",
    },
  ],
  A02104: [
    {
      since: "1988-10-01",
      add: null,
      note: "Bryte's file steps up about 0.74 m at 00:00 PST on 1 October 1988, not the 3 ft of the gauges moving to USED, and neighboring gauges put the step near 0.6 m.",
    },
  ],
  B91475: [
    {
      since: "1996-10-01",
      add: null,
      note: "Miner Slough's file steps up about 1.2 m at 00:00 PST on 1 October 1996. No page of DWR's lists it, and no record measures it closely.",
    },
  ],
  B91511: [
    {
      since: "2023-02-28",
      add: 0.091,
      note: "The Liberty Island canal gauge's file steps up 0.091 m (0.30 ft) at 09:30 PST on 28 February 2023, against GESLA's copy, which holds the same values until then and stays 0.091 m below after.",
    },
  ],
  B95020: [
    {
      since: "1995-10-01",
      add: -0.075,
      note: "Antioch's file steps down 0.07 m at 00:00 PST on 1 October 1995, and its daily means, highs and lows stay 0.07 to 0.08 m lower against the other DWR gauges over the 30 days and the 350 days either side, about 0.075 m.",
    },
  ],
  B95100: [
    {
      since: "2022-09-02",
      add: null,
      note: "San Andreas's record resumes on 2 September 2022, after a gap from July 2020, about 0.17 m lower against five neighboring DWR gauges. No page of DWR's lists a change, and no record measures it closely.",
    },
  ],
  B95421: [
    {
      since: "1996-10-01",
      add: -3 * FOOT,
      note: "Tom Paine Slough above Intake's file steps down about 3 ft against the gauge below it at 00:00 PST on 1 October 1996, back to NGVD29 (erratum `dwr-tom-paine-intake-1996`).",
    },
    {
      since: "1997-08-01",
      add: 3 * FOOT,
      note: "Tom Paine Slough above Intake's record resumes on 1 August 1997, after a gap, on the USED datum again (erratum `dwr-tom-paine-intake-1996`).",
    },
  ],
};

/** Whether a gauge's stage file changes zero, so the store reads its stage. */
export const changesZero = (number: string): boolean => number in zeroSteps();

/** Every gauge's changes of zero, oldest first. */
export function zeroSteps(): Record<string, Step[]> {
  const steps: Record<string, Step[]> = {};
  const add = (station: string, step: Step) => (steps[station] ??= []).push(step);
  for (const [station, since] of Object.entries(TOOK_USED))
    add(station, {
      since,
      add: 3 * FOOT,
      note: `The file steps up 3 ft at ${since}, from NGVD29 to the USED datum.`,
    });
  for (const [station, feet] of Object.entries(NAVD88_FEET))
    add(station, {
      since: "2005-10-01",
      add: feet * FOOT,
      note: `The file moves to NAVD88 on 1 October 2005; DWR's adjustment is ${feet} ft.`,
    });
  for (const [station, list] of Object.entries(OTHERS)) for (const s of list) add(station, s);
  for (const list of Object.values(steps)) list.sort((a, b) => a.since.localeCompare(b.since));
  return steps;
}

/** The splits, and the conversion of each epoch before the current one, that the changes make. */
export function zeroOverrides(source: string): Required<Pick<Overrides, "splits" | "epochs">> {
  const splits: NonNullable<Overrides["splits"]> = {};
  const epochs: NonNullable<Overrides["epochs"]> = {};
  for (const [number, steps] of Object.entries(zeroSteps())) {
    const id = `${source}/${number}`;
    splits[id] = steps.map(({ since, note }) => ({
      since,
      note: `${note} Erratum \`dwr-stage-zero-changes\`.`,
    }));
    let toCurrent: number | null = 0;
    for (let i = steps.length - 1; i >= 0; i--) {
      const step = steps[i]!;
      toCurrent = toCurrent === null || step.add === null ? null : toCurrent + step.add;
      if (toCurrent === null) continue;
      // An epoch is keyed by its start, the PST day of the step before it.
      const start = i === 0 ? "start" : `${steps[i - 1]!.since}T08:00:00Z`;
      const meters = Math.round(toCurrent * 1000) / 1000;
      epochs[`${id} ${start}`] = {
        to_current: meters,
        note: `Add ${meters} m to put this epoch on the gauge's current zero (erratum \`dwr-stage-zero-changes\`).`,
      };
    }
  }
  return { splits, epochs };
}
