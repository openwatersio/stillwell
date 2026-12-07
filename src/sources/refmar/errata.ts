import {
  dayAfter,
  flaggedSpan,
  medianGap,
  type ErrataFile,
  type StoreReader,
} from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { median } from "../../stats.ts";

/** A station's levels from `since` to before `until`, a day by default; throws when the store holds none. */
async function levels(store: StoreReader, id: string, since: string, until = dayAfter(since, 1)) {
  const rows = await store.levels(id, since, until);
  if (!rows.length) throw new Error(`the store holds no ${id} levels from ${since} to ${until}`);
  return rows;
}

/** Throws when most of `id`'s levels on `day`, outside the span, are flagged suspect or worse. */
async function unflagged(store: StoreReader, id: string, day: string) {
  const rows = await levels(store, id, day);
  // QC flags a few values of its own around a fault, so only most of the day is asked of it.
  const n = rows.filter((o) => o.flag >= Flag.suspect).length;
  if (n > rows.length / 2)
    throw new Error(`${n} of ${rows.length} ${id} levels on ${day}, outside the span, are flagged`);
}

const dayMedian = async (store: StoreReader, id: string, day: string) =>
  median((await levels(store, id, day)).map((o) => o.level));

/** Throws unless `id`'s median on `bad` less its median on `good` is past `limit`, on the side of its sign. */
async function offset(store: StoreReader, id: string, bad: string, good: string, limit: number) {
  const d = (await dayMedian(store, id, bad)) - (await dayMedian(store, id, good));
  if (limit < 0 ? d >= limit : d <= limit)
    throw new Error(
      `${id}'s median on ${bad} is ${d.toFixed(2)} m from ${good}'s, not past ${limit} m`,
    );
}

/** Gauge `a`'s levels less gauge `b`'s at the times both have from `since` to before `until`. */
async function paired(
  store: StoreReader,
  a: string,
  b: string,
  since: string,
  until = dayAfter(since, 1),
) {
  const other = new Map((await levels(store, b, since, until)).map((o) => [o.time, o.level]));
  const diffs = (await levels(store, a, since, until))
    .filter((o) => other.has(o.time))
    .map((o) => o.level - other.get(o.time)!);
  // Half a day of hourly pairs.
  if (diffs.length < 12)
    throw new Error(`${a} and ${b} share ${diffs.length} times from ${since} to ${until}`);
  return diffs;
}

/** Throws unless more than a quarter of TGB HAROPA LH's (`id`) levels on `day` are over 0.3 m off VIGIE HAROPA LH's, on the same zero. */
async function dropouts(store: StoreReader, id: string, day: string) {
  const diffs = await paired(store, id, "refmar/6366", day);
  const off = diffs.filter((d) => Math.abs(d) > 0.3).length;
  if (off <= diffs.length / 4)
    throw new Error(
      `${off} of ${diffs.length} TGB HAROPA LH levels on ${day} are over 0.3 m off VIGIE HAROPA LH's`,
    );
}

/**
 * The shift in minutes, in tens within four hours, at which `id`'s levels less
 * `ref`'s spread least from `since` to before `until`: how far `id` runs behind.
 */
async function behind(store: StoreReader, id: string, ref: string, since: string, until: string) {
  const other = new Map((await levels(store, ref, since, until)).map((o) => [o.time, o.level]));
  const values = await levels(store, id, since, until);
  let best = { lag: 0, spread: Infinity };
  for (let lag = -240; lag <= 240; lag += 10) {
    const d = values.flatMap((o) => {
      const v = other.get(o.time - lag * 60_000);
      return v === undefined ? [] : [o.level - v];
    });
    if (d.length < 100) continue;
    const mean = d.reduce((a, b) => a + b, 0) / d.length;
    const spread = d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length;
    if (spread < best.spread) best = { lag, spread };
  }
  if (best.spread === Infinity)
    throw new Error(`${id} and ${ref} share too few times from ${since} to ${until}`);
  return best.lag;
}

/**
 * Throws unless `id` runs at least 90 minutes further behind Brest in July 2005
 * than in July 2008, and 40 in January 2006 than in January 2008, as a clock on
 * French legal time does against one on UTC.
 */
async function legalTime(store: StoreReader, id: string) {
  for (const [month, least] of [
    ["07-01", 90],
    ["01-01", 40],
  ] as const) {
    const lag = (year: number) => {
      const since = `${year}-${month}`;
      return behind(store, id, "refmar/3", since, dayAfter(since, 31));
    };
    // The same month with the gauge on legal time, and on UTC two or three years later.
    const [before, after] = month === "07-01" ? [2005, 2008] : [2006, 2008];
    const moved = (await lag(before)) - (await lag(after));
    if (moved < least)
      throw new Error(
        `${id} runs ${moved} minutes further behind Brest from ${before}-${month} than from ${after}-${month}, not ${least}`,
      );
  }
}

/** Throws unless `id` reads over 1.3 m under PORT2000 HAROPA LH at `least` times or more on `day`. */
async function drops(store: StoreReader, id: string, day: string, least: number) {
  const off = (await paired(store, "refmar/6367", id, day)).filter((d) => d > 1.3).length;
  if (off < least)
    throw new Error(
      `${id} is over 1.3 m under PORT2000 HAROPA LH at ${off} times on ${day}, not ${least} or more`,
    );
}

async function station(store: StoreReader, id: string) {
  const s = await store.station(id);
  if (!s) throw new Error(`the store doesn't list ${id}`);
  return s;
}

const day = (time: string | null) => time?.slice(0, 10) ?? null;

export default {
  errata: [
    {
      id: "refmar-pointe-a-pitre-clock",
      stations: [
        "refmar/125",
        "cmems/PointeAPitreTG",
        "gesla/pointe_a_pitre-125-fra-refmar",
        "gesla/pointeapitretg_60minute-poi-fra-cmems",
      ],
      since: "2023-01-01",
      until: "2025-01-01",
      handling: "flagged",
      error:
        "SHOM's Pointe-à-Pitre levels run late through 2023 and 2024: 30 to 40 minutes in January to June 2023, 90 in July to December, 60 to 70 across 2023 against UHSLC's, CMEMS's and REFMAR's own TICON records, and hardly fit at all in 2024, with no steady offset. 2020 to 2022 and 2025 fit.",
      response:
        "2023 and 2024 are flagged `suspect`, keeping SHOM's own flag as `source_flag`. The entry can end once `scripts/clock-check.ts`, with the entry taken out locally, finds 2023 and 2024 each within 10 minutes of the TICON records, as it does 2020 to 2022.",
      evidence:
        "`scripts/clock-check.ts`, fitting the predictions from the constants of the gauge's three TICON records (`pointe_a_pitre-125-fra-refmar`, `pointeapitretg_60minute-poi-fra-cmems`, `pointe_pitre-272a-fra-uhslc_rq`) to SHOM's levels: within 10 minutes in 2020 to 2022 (r 0.92 to 0.94); by month 10 or 20 minutes through 2022, 20 in June, October and December, which is the scatter of a one-month fit; within 10 minutes in 2025 and, against UHSLC's record, in 2015 and 2018; 30 minutes in January to March 2023, 40 in April to June and 90 in July to December, 60 to 70 minutes across 2023 against all three; r 0.15 in 2024, from 23,319 values, 6,336 of them from July to December; 170 minutes in January to March and 180 in July to December. An earlier report to SHOM gave r 0.36 for 2020; 2020 to 2022 match SHOM's current values to the millimeter and fit the TICON records (r 0.92 to 0.94). CMEMS's record (`cmems/PointeAPitreTG`) and GESLA's copies of REFMAR's and CMEMS's (`gesla/pointe_a_pitre-125-fra-refmar` and `gesla/pointeapitretg_60minute-poi-fra-cmems`) hold REFMAR's values, within 0.3 cm RMS at the 1,406 to 1,440 times each shares with REFMAR's, on 59 or 60 of the 150 days read in five 30-day pieces spread over the span's 731.",
      reported: "2026-11-06",
      report:
        "Sent to REFMAR (refmar@shom.fr) on 2026-11-06, in French, with a fuller follow-up on 2026-11-07. No answer yet.",
      // The store holds no independent record of the gauge for 2023 (CMEMS's copy is SHOM's), so this reads only the flags.
      check: async (store, e) => {
        await flaggedSpan(store, e);
        // The record has no values from 1 to 18 January 2025.
        await unflagged(store, e.stations![0]!, "2025-01-20");
      },
    },
    {
      id: "refmar-kerguelen-raw-hour-late",
      stations: ["refmar/23"],
      since: "1993-04-05",
      until: "2013-06-04",
      handling: "corrected",
      error:
        "SHOM serves Kerguelen's raw series (2), hourly from 5 April 1993 to 3 June 2013, an hour late: each value is the one its 1-minute series (1) carries an hour earlier, and the one UHSLC's, CMEMS's and GESLA's records of the gauge carry an hour earlier.",
      response:
        "The adapter moves the raw series' values at Kerguelen labeled before 4 June 2013 an hour earlier. SHOM's validated hourly series (4), which covers a few months of the span such as November 2001 to March 2003, is on time and kept as served.",
      evidence:
        "For every month the raw series covers, SHOM's raw series equals its 1-minute series an hour earlier on every whole hour, and the store's values from it equal GESLA's copy of CMEMS's Kerguelen record (`gesla/kerguelentg_60minute-ker-fra-cmems`) an hour earlier to the millimeter (standard deviation 0.0 cm), while the months the validated series covers equal it at the same time. M2's phase in the store's values is 50 to 57° in 1993 to 2013, against 22 to 28° in UHSLC's record (`uhslc/180`), CMEMS's, GESLA's copy of REFMAR's from an earlier download, and REFMAR's own values before 1993 and from 2017. The store's level match found the gauge equal to UHSLC, GESLA and CMEMS only at an hour's offset, at 0.00 cm. Of SHOM's 173 gauges, only Kerguelen and Dumont d'Urville serve both raw series as hourly values on 1 June 2000 and 1 June 2010. Dumont d'Urville's differ by an hour on 1 June 2000 too, but its stored values, mostly SHOM's validated series, hold one M2 phase from 1996 to 2026, so it isn't moved.",
      // The raw series of June 2010 and the validated one of December 2001 both equal GESLA's copy of CMEMS's record at the same time.
      check: async (store, e) => {
        for (const month of ["2010-06", "2001-12"]) {
          const diffs = await paired(
            store,
            e.stations![0]!,
            "gesla/kerguelentg_60minute-ker-fra-cmems",
            `${month}-01`,
            `${month}-28`,
          );
          // A few of the validated series' values differ from CMEMS's by a centimeter or more.
          const off = diffs.filter((d) => Math.abs(d) > 0.005).length;
          if (off > diffs.length / 20)
            throw new Error(
              `${off} of ${diffs.length} Kerguelen levels in ${month} differ from GESLA's copy of CMEMS's at the same time`,
            );
        }
      },
    },
    {
      id: "refmar-first-observation-late",
      stations: [
        "refmar/736",
        "refmar/795",
        "refmar/796",
        "refmar/804",
        "refmar/832",
        "refmar/833",
        "refmar/6143",
        "refmar/6269",
        "refmar/6270",
        "refmar/6271",
      ],
      since: null,
      until: null,
      handling: "corrected",
      error:
        "SHOM's first observation (`date_prem_obs`) is later than the first values it serves at ten gauges, by months to decades: La Cotinière (given as 6 September 2012), Nuku Hiva's two gauges (23 June 2008), Port-Camargue (1 January 2013), Sainte-Marie and Le Prêcheur (22 May 2013), Nantes Salorges (1 September 2011), Pont du Brault (26 June 2014), Ciboure and Convergent (1 October 2014).",
      response:
        "The adapter asks five of them from the first month whose values sit on the zero and clock of the gauge's later ones: Port-Camargue from November 2009, Sainte-Marie from October 2011, Le Prêcheur from January 2010, Ciboure from March 2009 and Convergent from May 2007. Their values before those months aren't in the store. The other five, whose earlier values aren't confirmed to be on that zero, are asked from a month before SHOM's date, as every dated gauge is.",
      evidence:
        "A probe of every published gauge, five days in each June and December from 1990 to the month the adapter asked from, found values before it at these ten and at gauges with no first observation. Hourly differences from a neighboring gauge, month by month: Port-Camargue less Sète is −0.01 m from November 2009, as it is from 2013, and 0.12 m in August and September 2009; Sainte-Marie less Pointe des Galets and Le Prêcheur less Fort-de-France are within 0.04 m of zero, as later, from the first values SHOM serves at each, in October 2011 and January 2010; Ciboure less Saint-Jean-de-Luz Socoa is 0.00 to 0.03 m from March 2009 and 0.15 to 0.19 m from 2005 to 2008, with nothing to compare in January and February 2009; Convergent less Bayonne Boucau is within 0.04 m from May 2007, while January to April 2007 and 2005 and 2006 spread over 0.7 m or more. Clock check against each gauge's constants, or Bayonne Boucau's for Convergent, fits best at no lag in every year added, with K1 within 11 minutes where there's enough of a year to fit it. Those constants are fitted to SHOM's values, and no other agency records any of the five, so this shows only that the clock hasn't changed since. Of the other five: Nuku Hiva's (`refmar/796`) 1989 to 1997 values less UHSLC's of the gauge (`uhslc/031`) are 0.09 m lower than from 2016; its other gauge (`refmar/795`) changes zero by meters between the years served; La Cotinière less La Rochelle-Pallice is −0.36 m in 2009 and 2010, −0.55 to −0.59 m from 2012 to 2014 and −0.68 to −0.80 m from 2016, so the values the store holds from September 2012 aren't on one zero either; Nantes Salorges less Nantes is 0.02 to 0.06 m from June to October 2011 and 0.07 to 0.14 m in those months of 2012 to 2015 (the store holds it from August 2011); and Pont du Brault has no neighbor on its river.",
      check: async (store, e) => {
        for (const [id, since] of [
          ["refmar/804", "2009-11-01"],
          ["refmar/832", "2011-10-01"],
          ["refmar/833", "2010-01-01"],
          ["refmar/6270", "2009-03-01"],
          ["refmar/6271", "2007-05-01"],
        ] as const) {
          const s = (await station(store, id)) as { first_observation?: string | null };
          const given = Date.parse(s.first_observation ?? "");
          // The month before SHOM's date's is where the adapter would start without this entry.
          const asked = new Date(given - 31 * 86_400_000);
          asked.setUTCDate(1);
          if (!(Date.parse(since) < asked.getTime()))
            throw new Error(`SHOM gives ${id} a first observation of ${s.first_observation}`);
          // The first month, and the span as a whole.
          await levels(store, id, since, dayAfter(since, 31));
          await levels(store, id, since, asked.toISOString().slice(0, 10));
        }
        // Port-Camargue sits at Sète's level in the years added, as after.
        const d = median(await paired(store, "refmar/804", "refmar/250", "2011-06-15"));
        if (Math.abs(d) > 0.08)
          throw new Error(`refmar/804 less refmar/250 is ${d.toFixed(2)} m on 2011-06-15`);
        for (const id of e.stations!) await station(store, id);
      },
    },
    {
      id: "refmar-hiva-oa-uhslc-2020-datum",
      stations: ["refmar/495"],
      handling: "corrected",
      error:
        "REFMAR's Hiva Oa (UHSLC) levels before March 2020 read 1.35 m lower than on the current zero.",
      response:
        "The record splits into datum epochs on 5 March 2020, and the epoch before converts to today's zero by adding 1.35 m. That epoch holds through 4 March, as the record's first values back, from 23:00 UTC on the 5th, are already on the new zero. The values stay as served.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed by daily-mean differences against UHSLC's record of the gauge (`uhslc/017`), which has no step: REFMAR's sits 0.24 m above it every year from 2010 to 2015 and 1.59 m above it from 2020 on. UHSLC's record starts in September 2010; REFMAR's yearly medians from 1977 to 2017 stay between 0.68 and 0.91 m, and from 2020 read 2.2 m, so the years before 2010 are on the same zero as 2010 to 2015.",
      until: "2020-03-05",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const [before, after, ...rest] = (await station(store, id)).epochs;
        if (
          rest.length ||
          day(before?.until ?? null) !== e.until ||
          before?.to_current !== 1.35 ||
          day(after?.since ?? null) !== e.until ||
          after?.to_current !== 0
        )
          throw new Error(
            `Hiva Oa's epochs aren't split at 5 March 2020 with 1.35 m before: ${JSON.stringify([before, after, ...rest])}`,
          );
        await unflagged(store, id, "2015-06-15");
        const m = async (since: string, until: string) =>
          median((await levels(store, id, since, until)).map((o) => o.level));
        const d =
          (await m("2021-06-01", "2021-07-01")) - (await m("2015-06-01", "2015-07-01")) - 1.35;
        if (Math.abs(d) > 0.3)
          throw new Error(
            `Hiva Oa's June 2015 median plus 1.35 m is ${d.toFixed(2)} m from June 2021's`,
          );
      },
    },
    {
      id: "refmar-nuku-hiva-old-clock-and-datum",
      stations: ["refmar/795"],
      since: "2008-08-16",
      until: "2014-01-01",
      handling: "flagged",
      error:
        "REFMAR's old Nuku Hiva gauge (UHSLC) serves its 2008 to 2013 levels an hour or two early, as UTC times read as French local time and converted again would be, and about 3.9 to 4.5 m above UHSLC's record of the gauge.",
      response:
        "16 August 2008 to 31 December 2013 is flagged `suspect`, keeping the source's own flag as `source_flag`. UHSLC's record (`uhslc/031`) holds the gauge for those years.",
      evidence:
        "Against UHSLC's record at 10-minute steps, every month fits at a 60 or 120 minute lag: 60 minutes from November to March and 120 from April to October, as French winter and summer time differ. Most months then differ by 1 to 5 cm (standard deviation), against 15 to 40 cm at no lag. The offset at the fitted lag is 3.89 m to August 2010 and 4.46 m from September 2010. The gauge's other REFMAR record (`refmar/796`) agrees with UHSLC's at no lag, so the lag is this record's. None of GESLA's or UHSLC's records of the gauge holds these values (`npm run errata:copies`).",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        // In June the values are two hours early: that shift fits them to UHSLC's, and no shift doesn't.
        const uhslc = new Map(
          (await levels(store, "uhslc/031", "2011-06-01", "2011-07-01")).map((o) => [
            o.time,
            o.level,
          ]),
        );
        const rows = await levels(store, e.stations![0]!, "2011-06-01", "2011-06-30");
        const spread = (hours: number) => {
          const diffs = rows
            .filter((o) => uhslc.has(o.time + hours * 3_600_000))
            .map((o) => o.level - uhslc.get(o.time + hours * 3_600_000)!);
          if (diffs.length < 300) throw new Error(`${diffs.length} hours shared with uhslc/031`);
          const mid = median(diffs);
          return { mid, spread: median(diffs.map((d) => Math.abs(d - mid))) };
        };
        const [as, shifted] = [spread(0), spread(2)];
        if (shifted.spread > 0.05 || as.spread < 3 * shifted.spread || shifted.mid <= 3)
          throw new Error(
            `refmar/795 less uhslc/031 spreads ${as.spread.toFixed(2)} m as stamped and ${shifted.spread.toFixed(2)} m two hours later, around ${shifted.mid.toFixed(2)} m`,
          );
      },
    },
    {
      id: "refmar-socoa-1998-2001-raw-zero",
      stations: ["refmar/95"],
      days: [
        ["1998-09-22", "1999-08-28"],
        ["2001-02-27", "2001-05-09"],
      ],
      handling: "flagged",
      error:
        "REFMAR's Saint-Jean-de-Luz Socoa levels from 22 September 1998 to 27 August 1999 and from 27 February to 8 May 2001, raw values SHOM never validated, move off their zero and back by up to about 0.4 m, mostly low.",
      response:
        "22 September 1998 to 27 August 1999 and 27 February to 8 May 2001 are flagged `suspect` whole, keeping SHOM's own flag as `source_flag`. Within them the zero moves in steps and over days, so the days that sit at its usual height aren't told apart.",
      evidence:
        "Daily median differences, at the times both gauges have, from Bilbao (`cmems/BilbaoTG`, Puertos del Estado) run from 0.08 to 0.28 m on 98% of the 4,789 days of Socoa's values from July 1992 to 2012 outside 15 September 1998 to 2001, and 29 of those days are under 0.08 m. In the first span they run from −0.27 to 0.37 m, with 182 of 301 days under 0.08 m, and in the second from −0.06 to 0.18 m, with 55 of 69. From 21 to 23 September 1998 the difference falls from 0.29 to 0.02 m, and on 27 February 2001 from 0.19 to −0.01 m. Santander (`gesla/santander-sant-esp-ieo`, IEO) shows the same moves. Bayonne Boucau (`refmar/94`) doesn't make them: on the days of the two spans it shares with Bilbao, it sits 0.15 to 0.28 m above it in the first and 0.21 to 0.38 m in the second, within its range from 1999 to 2004, so Socoa less Boucau's median of −0.17 m and −0.21 m is Socoa's. Boucau, in the Adour's mouth, also reads above Socoa when the river is high, mostly at low water. Socoa's other raw days keep to its usual range or just above it, in daily medians from Bilbao: 0.24 to 0.30 m from 15 to 21 September 1998, 0.16 to 0.22 m from 20 to 26 February 2001, and 0.15 to 0.35 m (median 0.21) from 9 to 29 May 2001. Its raw values stop on 27 August 1999, with none until 20 February 2001, and again on 29 May 2001. No other record holds Socoa's values on the flagged days: CMEMS's and GESLA's records of the gauge have none.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const id = e.stations![0]!;
        const bilbao = (since: string, until: string) =>
          medianGap(store, id, "cmems/BilbaoTG", since, until);
        // Bilbao less Socoa: about −0.24 m on validated values, near zero or above it in the spans.
        const [usual, first, second] = [
          await bilbao("1998-06-01", "1998-09-01"),
          await bilbao("1999-03-09", "1999-06-01"),
          await bilbao("2001-03-01", "2001-05-01"),
        ];
        if (usual > -0.18 || first < 0 || second < -0.08)
          throw new Error(
            `Bilbao less Socoa is ${usual.toFixed(2)} m in summer 1998, ${first.toFixed(2)} m in spring 1999 and ${second.toFixed(2)} m in spring 2001`,
          );
      },
    },
    {
      id: "refmar-socoa-2018-clock-and-zero",
      stations: [
        "refmar/95",
        "cmems/SocoaTG",
        "gesla/saint_jean_de_luz_socoa-95-fra-refmar",
        "gesla/socoatg_60minute-soc-fra-cmems",
      ],
      since: "2018-01-26",
      until: "2019-01-11",
      handling: "flagged",
      error:
        "REFMAR's Saint-Jean-de-Luz Socoa levels have wrong times from late January to 27 February 2018, off by up to 12 hours, and then read about 0.24 m low until 10 January 2019.",
      response:
        "26 January 2018 to 10 January 2019 is flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "Against Ciboure (`refmar/6270`), 1.7 km away, and Bayonne Boucau (`refmar/94`), hour by hour at 10-minute lags: from 26 January 2018 the best lag moves day by day, and from 28 January to 27 February no lag brings either difference's standard deviation under 0.3 m on most days, against about 0.1 m before. From 28 February no lag is needed, and the daily median differences are −0.24 m from both (0.01 and −0.02 m otherwise), until a step back during 10 January 2019. CMEMS's record and GESLA's two hold 1 to 16 January and 29 March to 4 April 2018 of the span's year, within a median of 5 mm of REFMAR's, and from 29 March to 4 April sit 0.34 m below Boucau, as REFMAR's own values do on those days.",
      check: async (store, e) => {
        const [id, ...copies] = e.stations!;
        await flaggedSpan(store, e, [id!]);
        // The copies hold only a few weeks of the span, 29 March to 4 April among them, and may hold sound values just outside it.
        await flaggedSpan(store, e, copies, { sinceDay: false, untilDay: false });
        for (const copy of copies) await levels(store, copy, "2018-03-29", "2018-04-05");
        const d = median(await paired(store, e.stations![0]!, "refmar/94", "2018-06-15"));
        if (d >= -0.15)
          throw new Error(
            `Socoa less Boucau is ${d.toFixed(2)} m on 15 June 2018, not under −0.15 m`,
          );
      },
    },
    {
      id: "refmar-pont-du-brault-2017-2018-zero",
      stations: ["refmar/6269"],
      since: "2017-02-23",
      until: "2018-04-05",
      handling: "flagged",
      error:
        "REFMAR's Pont du Brault levels read about 0.75 m high from the afternoon of 23 February 2017 to 4 April 2018.",
      response:
        "23 February 2017 to 4 April 2018 is flagged `suspect`, keeping the source's own flag as `source_flag`. An erratum spans whole UTC days, so the hours of 23 February before the step are flagged with it.",
      evidence:
        "Daily median differences from La Rochelle-Pallice (`refmar/34`) are 0.01 m over the span against −0.73 m outside it, and from L'Aiguillon-la-Presqu'île (`refmar/6257`) −0.15 m against −0.91 m. The step comes between 16:00 and 20:00 UTC on 23 February 2017. The offset is the same at low water, high water and between, 0.72 to 0.80 m by L'Aiguillon, where water held by the river or the locks would raise low water most. Neither GESLA's nor CMEMS's records of the gauge reach 2017.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const d = median(await paired(store, e.stations![0]!, "refmar/34", "2017-06-15"));
        if (d <= -0.4)
          throw new Error(
            `Pont du Brault less La Rochelle is ${d.toFixed(2)} m on 15 June 2017, not over −0.4 m`,
          );
      },
    },
    {
      id: "refmar-ciboure-2023-2024-offsets",
      stations: ["refmar/6270"],
      days: [
        ["2023-10-29", "2023-11-11"],
        ["2024-02-10", "2024-02-16"],
        ["2024-03-10", "2024-03-15"],
      ],
      handling: "flagged",
      error:
        "REFMAR's Ciboure levels are off their zero three times: about 1 m high on 29 and 30 October 2023 and then 0.4 to 0.6 m low to 10 November, and about 0.4 to 0.5 m high from 10 February and from 10 March 2024, starting within an hour and fading over days.",
      response:
        "29 October to 10 November 2023, 10 to 15 February 2024 and 10 to 14 March 2024 are flagged `suspect`, keeping the source's own flag as `source_flag`; whole days, so the hours before each jump go with them. Smaller offsets, under 0.2 m, linger for some days after each and aren't flagged.",
      evidence:
        "Daily median differences from both Saint-Jean-de-Luz Socoa (`refmar/95`) and Bayonne Boucau (`refmar/94`) are 0.2 m or more from their usual −0.01 and −0.03 m on those days. On 10 March 2024 the difference jumps by about 0.8 m between 03:00 and 04:00 UTC and has fallen to a daily median of about 0.4 to 0.5 m by the next days, and the offsets are as large at high water as at low, which a river in flood wouldn't give. CMEMS's and GESLA's records of the gauge hold nothing on these days.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const low = median(await paired(store, e.stations![0]!, "refmar/95", "2023-11-05"));
        const high = median(await paired(store, e.stations![0]!, "refmar/95", "2024-02-12"));
        if (low >= -0.2 || high <= 0.2)
          throw new Error(
            `Ciboure less Socoa is ${low.toFixed(2)} m on 5 November 2023 and ${high.toFixed(2)} m on 12 February 2024`,
          );
      },
    },
    {
      id: "refmar-le-precheur-low-spans",
      stations: ["refmar/833"],
      days: [
        ["2021-06-23", "2021-06-30"],
        ["2022-06-04", "2022-06-15"],
        ["2022-06-23", "2022-07-01"],
        ["2023-05-02", "2023-09-04"],
      ],
      handling: "flagged",
      error:
        "REFMAR's Le Prêcheur levels drop below their zero in four spells: by 0.4 m in late June 2021, 0.7 m for eleven days from 4 June 2022 and again from 23 June 2022, and from 2 May to 3 September 2023 by 0.4 m growing to over 2 m by late August.",
      response:
        "23 to 29 June 2021, 4 to 14 June 2022, 23 to 30 June 2022 and 2 May to 3 September 2023 are flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "Daily median differences from Le Robert (`refmar/224`) are −0.40 to −1.22 m over the spells against 0.06 m otherwise, and from Fort-de-France (`refmar/126`), where it has values, −0.45 to −1.32 m against −0.04 m. Daily medians in the 2023 spell run from −0.4 m in May to −2.3 m by September. Each spell starts and, where the values continue, ends in a step. CMEMS's and GESLA's records of the gauge end in 2011.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const [day, limit] of [
          ["2022-06-08", -0.4],
          ["2023-08-01", -0.8],
        ] as const) {
          const d = median(await paired(store, e.stations![0]!, "refmar/224", day));
          if (d >= limit)
            throw new Error(
              `Le Prêcheur less Le Robert is ${d.toFixed(2)} m on ${day}, not under ${limit} m`,
            );
        }
      },
    },
    {
      id: "refmar-deshaies-2026-offset",
      stations: ["refmar/673", "cmems/DeshaiesTG"],
      since: "2026-06-09",
      until: null,
      handling: "flagged",
      error:
        "REFMAR's Deshaies levels read about 2 m high from 9 June 2026, by an amount that varies between about 1.2 and 2.7 m.",
      response:
        "Levels from 9 June 2026 on are flagged `suspect`, keeping the source's own flag as `source_flag`, until SHOM's values are back on the gauge's zero.",
      evidence:
        "Daily median differences from Pointe-à-Pitre (`refmar/125`) are 2.10 m from 10 June to late November 2026, against 0.07 m before. The only other gauge near, La Désirade, has no values in 2026. CMEMS's record (`cmems/DeshaiesTG`) holds the same values at all 4,085 times the two share, from 15 October to 15 November 2026, and flags them itself. CMEMS's record holds nothing between 9 June and 14 October 2026.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const d = median(await paired(store, e.stations![0]!, "refmar/125", "2026-07-15"));
        if (d <= 1)
          throw new Error(
            `Deshaies less Pointe-à-Pitre is ${d.toFixed(2)} m on 15 July 2026, not over 1 m`,
          );
        // The span is open, so the newest days must still be off: once they aren't, it needs an end.
        const recent = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
        const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
        const own = await store.levels(e.stations![0]!, recent, tomorrow);
        if (!own.length) return;
        const at = (t: number) => Math.round(t / 600_000);
        const other = new Map(
          (await store.levels("refmar/125", recent, tomorrow)).map((o) => [at(o.time), o.level]),
        );
        const newest = own
          .filter((o) => other.has(at(o.time)))
          .slice(-1000)
          .map((o) => o.level - other.get(at(o.time))!);
        if (newest.length < 12)
          throw new Error(
            `Deshaies' newest values share ${newest.length} times with Pointe-à-Pitre's`,
          );
        if (median(newest) <= 0.5)
          throw new Error(
            `Deshaies' newest values are ${median(newest).toFixed(2)} m from Pointe-à-Pitre's: give the entry an end`,
          );
      },
    },
    {
      id: "refmar-la-cotiniere-2015-zero",
      stations: ["refmar/736"],
      since: null,
      until: "2015-01-01",
      handling: "corrected",
      error:
        "REFMAR's La Cotinière levels before 2015, on an unknown instrument zero, read about 0.13 m higher than from late 2020 on.",
      response:
        "The record splits into datum epochs on 1 January 2015, within the months the gauge has no values, and the epoch before converts to the current zero by adding −0.13 m. The values stay as served.",
      evidence:
        "Median daily differences from La Rochelle-Pallice (`refmar/34`) and Île d'Aix (`refmar/189`) are −0.58 and −0.61 m from 2012 to 2014 against −0.72 and −0.76 m from April 2016 to July 2019, and −0.71 and −0.74 m from November 2020. The gauge has no values from January to September 2015, and only a few from October 2015 to March 2016, whose daily medians read from −0.70 to −0.93 m, the lowest from a day with 13 values, outside the spells of `refmar-la-cotiniere-offsets-2016-2020`: too few to place a zero. CMEMS's and GESLA's records of it hold nothing from 2011 to 2024.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const [before, after, ...rest] = (await station(store, id)).epochs;
        if (
          rest.length ||
          day(before?.until ?? null) !== e.until ||
          before?.to_current !== -0.13 ||
          day(after?.since ?? null) !== e.until ||
          after?.to_current !== 0
        )
          throw new Error(
            `La Cotinière's epochs aren't split at 1 January 2015 with −0.13 m before: ${JSON.stringify([before, after, ...rest])}`,
          );
        // A month each, since the difference moves by a few centimeters from day to day.
        const gap = async (since: string) =>
          median(await paired(store, id, "refmar/34", since, dayAfter(since, 30)));
        const [early, now] = [await gap("2013-06-01"), await gap("2022-06-01")];
        if (early - now <= 0.07)
          throw new Error(
            `La Cotinière less La Rochelle is ${early.toFixed(2)} m in June 2013 and ${now.toFixed(2)} m in June 2022`,
          );
      },
    },
    {
      id: "refmar-la-cotiniere-offsets-2016-2020",
      stations: ["refmar/736"],
      days: [
        ["2016-01-15", "2016-01-17"],
        ["2016-02-24", "2016-02-26"],
        ["2019-08-02", "2020-10-15"],
      ],
      handling: "flagged",
      error:
        "REFMAR's La Cotinière levels are off their zero in three spells: by up to 1.7 m on 15 and 16 January and on 24 and 25 February 2016, as the gauge's values resume, and about 0.12 m low from 2 August 2019 to 14 October 2020.",
      response:
        "15 and 16 January 2016, 24 and 25 February 2016 and 2 August 2019 to 14 October 2020 are flagged `suspect`, keeping the source's own flag as `source_flag`.",
      evidence:
        "Daily median differences from La Rochelle-Pallice (`refmar/34`) and Île d'Aix (`refmar/189`), usually −0.72 and −0.75 m: 0.1 to 1.0 m on 15 and 16 January 2016 and −0.3 to 0.4 m on 24 and 25 February 2016; and −0.83 and −0.88 m from August 2019 to September 2020, stepping down within two days from 2 August and drifting back through the middle of October 2020. CMEMS's and GESLA's records of the gauge hold none of these days.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const gap = async (since: string) =>
          median(await paired(store, e.stations![0]!, "refmar/34", since, dayAfter(since, 30)));
        const [low, now] = [await gap("2020-03-01"), await gap("2022-06-01")];
        if (now - low <= 0.05)
          throw new Error(
            `La Cotinière less La Rochelle is ${low.toFixed(2)} m in March 2020 and ${now.toFixed(2)} m in June 2022`,
          );
      },
    },
    {
      id: "refmar-saint-louis-mourillon-zero-change",
      stations: ["refmar/5219"],
      since: "2018-06-15",
      until: "2024-11-01",
      handling: "kept",
      error:
        "REFMAR's Saint-Louis Mourillon levels read about 0.2 m lower on their zero from 2018 to 2021, and about 0.1 m lower from 2023 to March 2024, than since November 2024.",
      response:
        "Kept as served: the values are too few to date either change, so no epoch splits the record. Don't compare mean levels from before November 2024 with later ones, or from 2021 or earlier with 2023's, without allowing for the changes.",
      evidence:
        "Median daily differences from Toulon (`refmar/68`), 2.3 km away: 0.03 m on the six days with values from 2018 to 2021, 0.10 m on nine days from May 2023 to March 2024, and 0.21 m on 92 days from November 2024. The record is too sparse to date the changes. Toulon holds its zero over those years: it differs from Marseille (`refmar/524`) by −0.04 to −0.06 m in every year from 2018 to 2025.",
      // The gauge stamps its values seconds past the minute, so they're matched to Toulon's by ten minutes.
      check: async (store, e) => {
        const gap = async (on: string) => {
          const at = (t: number) => Math.round(t / 600_000);
          const toulon = new Map(
            (await levels(store, "refmar/68", on)).map((o) => [at(o.time), o.level]),
          );
          const diffs = (await levels(store, e.stations![0]!, on))
            .filter((o) => toulon.has(at(o.time)))
            .map((o) => o.level - toulon.get(at(o.time))!);
          if (diffs.length < 6)
            throw new Error(`${diffs.length} times shared with Toulon on ${on}`);
          return median(diffs);
        };
        const [before, after] = [await gap("2018-06-15"), await gap("2025-07-05")];
        if (after - before <= 0.1)
          throw new Error(
            `Saint-Louis Mourillon less Toulon is ${before.toFixed(2)} m, then ${after.toFixed(2)} m`,
          );
      },
    },
    {
      id: "refmar-cancale-vigicrues-2021-2025-datum",
      stations: ["refmar/6438"],
      until: "2025-01-21",
      handling: "flagged",
      error:
        "REFMAR's Cancale (Vigicrues) levels from 12 September 2021 to 20 January 2025 are on a zero 1.4 to 2.8 m from the current one, and drift by about 0.8 m within that time.",
      response:
        "The record splits into datum epochs on 12 September 2021 and 21 January 2025. 12 September 2021 to 20 January 2025 is flagged `suspect`, keeping the source's own flag as `source_flag`, and its epoch has no offset to today's zero because it drifts. The epoch before 2021 converts to today's zero by adding 0.13 m.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed by daily-mean differences against Saint-Malo (`refmar/410`), 13 km away: Cancale less Saint-Malo is 0.95 m before 12 September 2021, 3.80 m from 18 to 27 September, 3.23 to 3.28 m in the 90 days after, 2.48 m in the 90 days before 21 January 2025, and 1.04 to 1.11 m since. The values before 2021 are within 0.15 m of the current ones.",
      since: "2021-09-12",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const epochs = (await station(store, id)).epochs;
        const [a, b, c] = epochs;
        if (
          epochs.length !== 3 ||
          day(a!.until) !== e.since ||
          a!.to_current !== 0.13 ||
          day(b!.since) !== e.since ||
          day(b!.until) !== e.until ||
          b!.to_current !== null ||
          day(c!.since) !== e.until
        )
          throw new Error(
            `Cancale's epochs aren't split on 12 September 2021 and 21 January 2025 as the entry says: ${JSON.stringify(epochs)}`,
          );
        await flaggedSpan(store, e);
        const d =
          (await dayMedian(store, id, "2022-06-15")) -
          (await dayMedian(store, "refmar/410", "2022-06-15"));
        if (d <= 2)
          throw new Error(
            `Cancale less Saint-Malo is ${d.toFixed(2)} m on 15 June 2022, not over 2 m`,
          );
      },
    },
    {
      id: "refmar-huahine-2021-datum",
      stations: ["refmar/587"],
      handling: "kept",
      error:
        "SHOM's Huahine levels from 10 October 2021 on are on a zero about 6 m from the record's earlier one, with no change of datum marked.",
      response:
        "The store keeps the values as served: the store holds no independent record of the gauge to show which zero is wrong, so nothing is flagged.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`) over every record the store lists as coastal; the store holds no other record of the gauge or gauge nearby to compare, so this rests on the record's own medians. Yearly medians are 0.33 to 0.50 m from 2011 to 2013 and 6.35 to 6.57 m from 2021 on. No other gauge in the store lies within 150 km; GESLA's copies hold the same values.",
      since: "2021-10-10",
      check: async (store, e) => {
        const id = e.stations![0]!;
        await unflagged(store, id, "2011-12-01");
        await unflagged(store, id, "2022-06-15");
        await offset(store, id, "2022-06-15", "2011-12-01", 4);
      },
    },
    {
      id: "refmar-rikitea-2007-datum",
      stations: ["refmar/43"],
      since: "2007-12-25",
      until: "2012-05-14",
      handling: "flagged",
      error:
        "SHOM's Rikitea levels from 25 December 2007 to 13 May 2012 are on other zeros than the record's later one, about 5 to 6 m apart. The record starts at 23:00 UTC on 25 December 2007 and has no values from 18 April to 14 May 2012, whose first value, at 21:54 UTC, is on the later zero.",
      response:
        "25 December 2007 to 13 May 2012 is flagged `suspect`, keeping SHOM's own flag as `source_flag`.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed by daily-mean differences against UHSLC's record of the gauge (`uhslc/016`), 0.6 km away: the difference is 4.93 m to September 2010, 5.86 m to May 2012, and −0.30 m after.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await offset(store, e.stations![0]!, "2011-06-15", "2013-06-15", 4);
      },
    },
    {
      id: "refmar-papeete-uhslc-2010-offset",
      stations: ["refmar/6385"],
      since: "2010-09-13",
      until: "2011-09-13",
      handling: "flagged",
      error:
        "REFMAR's Papeete (UHSLC) levels sit about 0.95 m high from 22:00 UTC on 13 September 2010 to 12 September 2011.",
      response:
        "13 September 2010 to 12 September 2011 is flagged `suspect`, keeping the source's own flag as `source_flag`. An erratum spans whole UTC days, so the 22 hours of 13 September before the step are flagged with them.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`, a 30-day median shift of more than 0.75 m) over every record the store lists as coastal, and confirmed by daily-mean differences against SHOM's Papeete (`refmar/383`) and Vairao (`refmar/317`): the differences are 0.01 to 0.04 m before and after and 0.96 to 0.99 m over the span.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const d = median(await paired(store, e.stations![0]!, "refmar/383", "2011-03-15"));
        if (d <= 0.7)
          throw new Error(
            `Papeete (UHSLC) less SHOM's Papeete is ${d.toFixed(2)} m on 15 March 2011, not over 0.7 m`,
          );
      },
    },
    {
      id: "refmar-dumont-durville-datums",
      stations: ["refmar/108"],
      since: "1997-02-28",
      handling: "kept",
      error:
        "SHOM's Dumont d'Urville levels change zero four times with no change of datum marked: about 1.1 m in 1996 and from December 1997 to February 2000, 6.0 m from March to October 1997 and from March 2000 to 2005, 5.1 m from 2006 to 9 March 2023, and 1.3 m since, from 23:20 UTC on 9 March.",
      response:
        "The record splits into a datum epoch at each change of zero, and the store keeps the values as served. The store holds no independent record of the gauge to measure the offsets, so the epochs before March 2023 have none and stay out of the combined series, readable on their own zeros; nothing is flagged. The last epoch starts on 10 March 2023, so the two values at 23:20 and 23:40 UTC on 9 March, already on the new zero, sit at the end of the epoch before; an erratum flags whole days, and flagging the 9th would mark 24 good values to catch two.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`) over every record the store lists as coastal; UHSLC's record of the gauge (`uhslc/189`) equals this one to the millimeter from 2008 to February 2023, so it is a copy rather than a check, and this rests on the record's own medians. Monthly medians are about 1.1 m in early 1996 and from December 1997 to February 2000, 5.9 to 6.1 m from March to October 1997 and from March 2000 to 2005, 5.0 to 5.3 m from 2006 to 2022, and 1.2 to 1.3 m from March 2023 on. GESLA's REFMAR copy holds the same values.",
      check: async (store, e) => {
        const id = e.stations![0]!;
        const epochs = (await station(store, id)).epochs;
        const since = epochs
          .slice(1)
          .map((e) => day(e.since))
          .join(", ");
        if (
          since !== `${e.since}, 1997-12-17, 2000-03-03, 2006-01-09, 2023-03-10` ||
          epochs.slice(0, -1).some((e) => e.to_current !== null) ||
          epochs.at(-1)!.to_current !== 0
        )
          throw new Error(
            `Dumont d'Urville's epochs aren't the entry's, with offsets only on the last: ${JSON.stringify(epochs)}`,
          );
        for (const d of ["1997-06-15", "2008-06-15", "2025-06-15"]) await unflagged(store, id, d);
        await offset(store, id, "1997-06-15", "2025-06-15", 3);
        await offset(store, id, "2008-06-15", "2025-06-15", 3);
      },
    },
    {
      id: "refmar-dumont-durville-january-2024-instrument",
      stations: [
        "refmar/108",
        "cmems/DumontDUrvilleTG",
        "gesla/dumont_d_urville-108-fra-refmar",
        "gesla/dumontdurvilletg_60minute-dum-fra-cmems",
      ],
      since: "2024-01-03",
      until: "2024-01-13",
      handling: "kept",
      error:
        "SHOM's validated Dumont d'Urville values from 3 to 12 January 2024 are for days when the station's cabled pressure gauge was off its cable or out of the water, and SHOM doesn't say what measured them.",
      response:
        "The values stay as served, as validated values. They follow the station's tide with no time offset and sit at its level to within the spread of its own 10-day means, but nothing confirms their instrument, clock or zero beyond that.",
      evidence:
        "LEGOS, which runs the gauge, reports that it stopped transmitting on 3 January 2024, was found torn from its cable on 4 January and was reinstalled on 12 January (https://www.legos.obs-mip.fr/soa/rosame/rapports/nivmer-terre-adelie/Kerebel_Brachet_Nivmer24_DDU_R2_2024v6.pdf). SHOM's raw series reads a constant -3.8 m on 8 to 10 January, while its validated series holds 3,091 values with a tide from 3 to 12 January, mostly 5 minutes apart. Against a tide of 11 constituents fitted to the station's raw values from 10 March 2023 to November 2026, leaving out those more than 0.3 m off it, they have a mean of 2.6 cm and a standard deviation of 7.1 cm, with the best lag 0 in 5-minute steps up to 6 hours either way. The means of 92 other 10-day stretches of the same station are within 4.7 cm of that tide at the median and 13 cm at the 95th percentile. CMEMS's record and GESLA's copies of REFMAR's and CMEMS's hold the same values at all 237 times each shares with SHOM's, on 10 of the span's 10 days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const [id, ...copies] = e.stations!;
        const rows = await levels(store, id!, "2024-01-09");
        const flagged = rows.filter((o) => o.flag >= Flag.suspect).length;
        if (flagged > rows.length / 2)
          throw new Error(`${flagged} of ${rows.length} ${id} levels on 2024-01-09 are flagged`);
        for (const copy of copies) {
          const off = (await paired(store, id!, copy, "2024-01-09")).filter((d) => d !== 0).length;
          if (off) throw new Error(`${copy} differs from ${id} at ${off} times on 2024-01-09`);
        }
      },
    },
    {
      id: "refmar-dumont-durville-2024-station-fault",
      stations: ["refmar/108"],
      since: "2024-01-16",
      until: "2025-01-08",
      handling: "flagged",
      error:
        "SHOM's raw Dumont d'Urville levels from the evening of 15 January 2024 to early January 2025 hold single values and short blocks that read off the tide, mostly about 1 m high, and some about 1 or 2 m low or several meters off. The times can also be up to about 5 minutes early.",
      response:
        "16 January 2024 to 7 January 2025 is flagged `suspect` whole, keeping SHOM's own flag as `source_flag`, since the wrong values can't all be told from the rest. 15 January stays outside: its validated values run to 22:46, and QC flags the two wrong raw values at 23:20 and 23:40. The values stay as served, on SHOM's times. Validated values from SHOM for the span would be flagged too, so they call for this entry to be looked at again.",
      evidence:
        "The span holds 23,076 values 20 minutes apart, all raw. 2,910 times, on 300 of its 346 days with values, one differs from the value 20 minutes before by more than 0.5 m, where a tide fitted to the station's values since 10 March 2023 moves at most 0.13 m in that time. The same happens 29 times in 17,364 raw values from 10 March 2023 to 14 January 2024, and 153 times in 46,612 from 8 January 2025 to 31 October 2026. 2,773 of the span's values are more than 0.4 m off that tide and the 24-hour median of its residual, and QC had left 413 of them preliminary. LEGOS, which runs the gauge, reports that its January 2024 mission put the cabled pressure gauge back after ice carried it off, that about 10 to 12% of its pressure values then weren't transmitted and were recorded as zero, probably from a pin of the transmission cable (https://www.legos.obs-mip.fr/soa/rosame/rapports/ipev-taaf-mission-terrain/Bilan_Kerebel_Nivmer24_DDU_R2_2024v4.pdf and https://www.legos.obs-mip.fr/soa/rosame/rapports/nivmer-terre-adelie/Kerebel_Brachet_Nivmer24_DDU_R2_2024v6.pdf), and that its January 2025 mission replaced the gauge on 7 January 2025 and found the station's clock 5 minutes 15 seconds slow on 1 January 2025, estimated it hadn't been set since 8 January 2024 because its GPS was in the wrong connector, and saw it set daily again once reconnected (https://www.legos.obs-mip.fr/soa/rosame/rapports/nivmer-terre-adelie/guillot_calzas_nivmer25_DDU_R2_2025v2.pdf). The store's other records of the gauge (CMEMS's, UHSLC's and GESLA's) end on or before 15 January 2024, so none holds these values.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const id = e.stations![0]!;
        const onset = (await levels(store, id, "2024-01-15")).filter(
          (o) => o.time >= Date.parse("2024-01-15T23:20Z") && o.flag >= Flag.suspect,
        );
        if (onset.length !== 2)
          throw new Error(
            `${onset.length} of ${id}'s two values from 23:20 on 15 January are flagged`,
          );
        // The entry is about SHOM's raw values, so validated ones in the span call for another look.
        const validated = (await levels(store, id, e.since!, e.until!)).filter(
          (o) => o.source_flag === Flag.good,
        ).length;
        if (validated) throw new Error(`${validated} of ${id}'s values in the span are validated`);
        const rows = await levels(store, id, "2024-03-07");
        const steps = rows.filter((o, i) => i && Math.abs(o.level - rows[i - 1]!.level) > 0.5);
        if (steps.length < 5)
          throw new Error(
            `${steps.length} of ${id}'s values on 2024-03-07 are over 0.5 m from the one before, not 5 or more`,
          );
      },
    },
    {
      id: "refmar-le-havre-tgb-2026-08-dropouts",
      stations: ["refmar/6372"],
      since: "2026-08-03",
      until: "2026-09-06",
      handling: "flagged",
      error:
        "REFMAR's TGB HAROPA LH levels at Le Havre drop toward 0 m on their zero, as low as −0.06 m, for hours at a time on most days from 12:30 on 3 August to 17:20 on 5 September 2026, while the tide there runs from about 1 to 8 m.",
      response:
        "3 August to 5 September 2026 is flagged `suspect` whole, keeping the source's own flag as `source_flag`, since the drops come on nearly every day of it. The wrong values are SHOM's raw ones; once its validated values for the span replace them, this entry can be retired.",
      evidence:
        "Compared with VIGIE HAROPA LH (`refmar/6366`), 1 km away on the same zero (ZI), which agrees with this gauge to a median of 0.085 m in June 2026. Over the span, 2,511 of 4,401 values are more than 0.3 m off it, reading −0.06 to 4.18 m, all of them SHOM's raw values, stored as preliminary. From 6 to 13 September none is more than 0.3 m off.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await dropouts(store, e.stations![0]!, "2026-08-20");
      },
    },
    {
      id: "refmar-le-havre-tgb-2026-09-dropouts",
      stations: ["refmar/6372"],
      since: "2026-09-14",
      until: "2026-09-18",
      from: "2026-09-14T20:30Z",
      to: "2026-09-17T01:41Z",
      handling: "flagged",
      error:
        "REFMAR's TGB HAROPA LH levels at Le Havre drop toward 0 m on their zero again from 20:30 on 14 September to 01:40 on 17 September 2026.",
      response:
        "From 20:30 UTC on 14 September to before 01:41 UTC on 17 September 2026 is flagged `suspect`, keeping the source's own flag as `source_flag`. The wrong values are SHOM's raw ones; once its validated values for the span replace them, this entry can be retired.",
      evidence:
        "Compared with VIGIE HAROPA LH (`refmar/6366`), 1 km away on the same zero (ZI), which agrees with this gauge to a median of 0.085 m in June 2026. From 14 to 17 September, 311 of 572 values are more than 0.3 m off it, all of them SHOM's raw values, stored as preliminary. After 01:40 on 17 September the two agree again. Read from the store in December 2026: before 20:30 UTC on 14 September and from 01:41 on 17 September the gauge is within 0.22 m of VIGIE HAROPA LH, and inside those times on the two days every shared value is more than 0.3 m off.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await dropouts(store, e.stations![0]!, "2026-09-15");
      },
    },
    {
      id: "refmar-port-2000-2023-2025-dropouts",
      stations: ["refmar/6367"],
      days: [
        ["2023-08-06", "2023-08-26"],
        ["2023-09-17", "2023-09-20"],
        ["2023-10-29", "2023-10-30"],
        ["2023-11-01", "2023-11-04"],
        ["2023-11-10", "2023-11-11"],
        ["2023-11-20", "2023-11-21"],
        ["2023-11-26", "2023-11-29"],
        ["2023-12-03", "2023-12-04"],
        ["2023-12-05", "2023-12-07"],
        ["2023-12-09", "2023-12-11"],
        ["2023-12-21", "2023-12-23"],
        ["2023-12-30", "2024-01-13"],
        ["2025-02-04", "2025-02-05"],
      ],
      handling: "flagged",
      error:
        "REFMAR's PORT2000 HAROPA LH levels at Le Havre lose the tide again and again from August 2023 to 12 January 2024, and on 4 February 2025: they sit near −3.0 m on its zero, or near 0 m, for hours to days, through whole tides.",
      response:
        "Each day with such a dropout is flagged `suspect` whole, keeping the source's own flag as `source_flag`.",
      evidence:
        "Compared with Le Havre (`refmar/4`) at the same times, 5,261 of the 7,482 values on these days are more than 1 m off, 3,818 of them under −2.9 m, and QC had left 1,356 of the 5,261 unflagged. On the 15,143 values from 6 August 2023 to 12 January 2024 outside these days, none is more than 1 m off and all but 14 are within 0.3 m (median 0.06 m). Vigie (`refmar/6366`), 2 km away, follows Le Havre through them. Over the whole record from July 2019, it is more than 1 m off both Le Havre and, where Vigie has a value, Vigie at 13 values on 9 other days, at most 3 a day, 11 of them flagged by QC. The other two are single values, 0.38 m at 22:50 on 21 June 2022 against Le Havre's 2.80 m, and 10.51 m at 08:30 on 12 June 2025 against 6.87 m; their days aren't flagged, since an erratum marks whole days. CMEMS's record of the gauge (`cmems/EXSH0165`) holds nothing on these days.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const day of ["2023-08-12", "2024-01-05"]) {
          const d = median(await paired(store, e.stations![0]!, "refmar/4", day));
          if (d > -5)
            throw new Error(
              `PORT2000 HAROPA LH less Le Havre is ${d.toFixed(2)} m on ${day}, not under −5 m`,
            );
        }
      },
    },
    {
      id: "refmar-vigie-le-havre-2024-12-readings",
      stations: ["refmar/6366"],
      since: "2024-12-03",
      until: "2024-12-05",
      handling: "flagged",
      error:
        "REFMAR's VIGIE HAROPA LH levels at Le Havre read up to 74 m on its zero from the afternoon of 3 December to the morning of 4 December 2024, rising and falling with the tide at about ten times its height.",
      response:
        "3 and 4 December 2024 are flagged `suspect` whole, keeping the source's own flag as `source_flag`; levels QC marked `bad` stay `bad`.",
      evidence:
        "Compared with Le Havre (`refmar/4`) at the same times, 114 of the 253 values on the two days are more than 0.5 m off, all from 13:50 on 3 December to 08:40 on 4 December, all of them over 10 m, and QC had left 22 of the 114 unflagged. PORT2000 HAROPA LH (`refmar/6367`) is within 1 m of Le Havre at all 230 times they share on these days. CMEMS's record of the gauge (`cmems/EXSH0164`) holds nothing on them.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const max = Math.max(
          ...(await levels(store, e.stations![0]!, e.since!, e.until!)).map((o) => o.level),
        );
        if (max < 20) throw new Error(`VIGIE HAROPA LH reads at most ${max} m, not over 20 m`);
      },
    },
    {
      id: "refmar-hiva-oa-2024-10-low",
      stations: ["refmar/495"],
      since: "2024-10-10",
      until: "2024-10-24",
      handling: "flagged",
      error:
        "REFMAR's Hiva Oa levels from the evening of 10 October to the morning of 23 October 2024, between two gaps, sit about 0.7 m under the days around them, more at the start, with scattered spikes, and jump about in their last hours.",
      response:
        "10 to 23 October 2024 is flagged `suspect` whole, keeping the source's own flag as `source_flag`. The span lies inside the gauge's drift of December 2023 to January 2025 (erratum `uhslc-hiva-oa-2024-zero-drift`).",
      evidence:
        "Less Ua Pou (`refmar/262`) at the same hours, daily medians run from −0.58 to 0.43 m from 10 to 22 October 2024, against 0.90 to 1.02 m from 14 to 18 September, before the gap, and 0.90 to 1.12 m from 11 to 17 November, after it. Neither UHSLC's records nor CMEMS's or GESLA's of the gauge hold anything on these days.",
      check: async (store, e) => {
        // The drift's entry (`uhslc-hiva-oa-2024-zero-drift`) flags the days either side too.
        await flaggedSpan(store, e, e.stations!, { sinceDay: false, untilDay: false });
        await offset(store, e.stations![0]!, "2024-10-13", "2024-11-13", -0.5);
      },
    },
    {
      id: "refmar-le-havre-2024-2026-drops",
      stations: ["refmar/4"],
      days: [
        ["2024-05-17", "2024-05-18"],
        ["2024-06-06", "2024-06-08"],
        ["2026-10-05", "2026-10-07"],
      ],
      handling: "flagged",
      error:
        "REFMAR's Le Havre levels drop by 1.5 to 4.8 m from one value to the next around high water, and come back as suddenly up to a few hours later, on 17 May, 6 and 7 June 2024, and 5 and 6 October 2026. SHOM's validated values of 2024 carry the drops. 21 October 2026 has the same fault (erratum `refmar-le-havre-2026-10-21-drop`).",
      response:
        "Each of those days is flagged `suspect` whole, keeping the source's own flag as `source_flag`.",
      evidence:
        "PORT2000 HAROPA LH (`refmar/6367`) and VIGIE HAROPA LH (`refmar/6366`), within 2 km, were compared with it at the 353,453 times all three share from July 2019 to 2 December 2026. Both are over 1.3 m above it, and within 0.2 m of each other, at 65 times, all on these days and 21 October 2026, and QC had left 15 of the 65 unflagged. Elsewhere it differs from both by more than 1 m only at single values or by up to 1.23 m, all flagged by QC: higher than both on 14 December 2019, 4 February and 5 March 2020 and 21 February 2022 (1.0 to 1.1 m), and lower on 7 October 2026 at 05:00 and 05:10 and on 8 November 2026 at 18:50. CMEMS's record (`cmems/LeHavreTG`) holds 61 hourly values on the three days of 2024, each within 4.1 cm of REFMAR's at the same hour and none in the drops, whose hours it lacks, so it isn't listed, and it holds nothing on 5 and 6 October 2026; GESLA's records (`gesla/le_havre-4-fra-refmar`, `gesla/lehavretg_60minute-leh-fra-cmems`) hold none of the drops.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await drops(store, e.stations![0]!, "2024-05-17", 15);
        // 5 October 2026 holds raw values, which validation may replace.
        await drops(store, e.stations![0]!, "2026-10-05", 6);
      },
    },
    {
      id: "refmar-le-havre-2026-10-21-drop",
      stations: ["refmar/4", "cmems/LeHavreTG"],
      since: "2026-10-21",
      until: "2026-10-22",
      handling: "flagged",
      error:
        "Le Havre's levels, REFMAR's and CMEMS's alike, drop by about 4.5 m around high water on the morning of 21 October 2026 and come back as suddenly two hours later.",
      response:
        "21 October 2026 is flagged `suspect` whole in both, keeping each source's own flag as `source_flag`.",
      evidence:
        "PORT2000 HAROPA LH (`refmar/6367`) and VIGIE HAROPA LH (`refmar/6366`) are over 4.3 m above REFMAR's record at 12 times from 05:00 to 06:50 and within 0.1 m of each other. CMEMS's record (`cmems/LeHavreTG`) holds the same values as REFMAR's at all 12. GESLA's records of the gauge end before the day.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const station of e.stations!) await drops(store, station, e.since!, 9);
      },
    },
    {
      id: "refmar-urt-legal-time",
      stations: ["refmar/6275", "cmems/UrtTG"],
      days: [["1995-06-13", "2007-03-28"]],
      handling: "flagged",
      error:
        "SHOM's Urt levels from the start of the record to 27 March 2007 are labeled in French legal time, an hour ahead of UTC in winter and two in summer.",
      response:
        "13 June 1995 to 27 March 2007 is flagged `suspect`, keeping the source's own flag as `source_flag`. The values stay on SHOM's times.",
      evidence:
        "Hour by hour against Brest (`refmar/3`), at 10-minute lags, Urt runs 110 minutes behind from November to February and 170 from May to September in each year from 1995 to 2006, and 50 minutes in both from 2008. The change comes on 27 March 2007, where the record also goes from 30-minute to 10-minute steps with no values on 28 and 29 March. CMEMS's record (`cmems/UrtTG`) holds 116 values in the span, on 7 days of 2005, and the 96 at times REFMAR holds equal REFMAR's.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await legalTime(store, e.stations![0]!);
      },
    },
    {
      id: "refmar-bayonne-lesseps-legal-time",
      stations: ["refmar/6272"],
      days: [["2004-01-01", "2007-04-24"]],
      handling: "flagged",
      error:
        "SHOM's levels at Bayonne's Quai de Lesseps from January 2004 to 23 April 2007 are labeled in French legal time, an hour ahead of UTC in winter and two in summer.",
      response:
        "1 January 2004 to 23 April 2007 is flagged `suspect`, keeping the source's own flag as `source_flag`. The values stay on SHOM's times.",
      evidence:
        "Hour by hour against Brest (`refmar/3`), at 10-minute lags, the gauge runs 40 minutes behind in winter and 100 to 110 in summer from 2004 to March 2007, and 20 minutes ahead in both from 2008. It is still two hours off on 22 and 23 April 2007, and on UTC from the evening of the 23rd.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await legalTime(store, e.stations![0]!);
      },
    },
    {
      id: "refmar-seine-1985-summer-clock",
      stations: ["refmar/385", "refmar/386", "gesla/balisearouentg_05minute-bal-fra-cmems"],
      days: [["1985-03-31", "1985-10-04"]],
      handling: "flagged",
      error:
        "SHOM's Honfleur and Balise A levels from 31 March 1985 to the start of October run an hour late.",
      response:
        "31 March to 3 October 1985 is flagged `suspect`, keeping the source's own flag as `source_flag`. The values stay on SHOM's times.",
      evidence:
        "Hour by hour against Le Havre (`refmar/4`), at 10-minute lags, Balise A runs 60 minutes behind from 31 March to 30 September 1985 and not at all from 4 October, and Honfleur 70 and 0 to 10; from 1986 on neither changes with the season. The days of 1 to 3 October can't be told apart, since Le Havre holds no values there. GESLA's copy of Balise A (`gesla/balisearouentg_05minute-bal-fra-cmems`) holds 2,265 values in the span, on 98 days, every one equal to REFMAR's at the same time.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const id of e.stations!.slice(0, 2)) {
          const moved =
            (await behind(store, id, "refmar/4", "1985-07-01", "1985-08-01")) -
            (await behind(store, id, "refmar/4", "1985-11-01", "1985-12-01"));
          if (moved < 40)
            throw new Error(`${id} runs ${moved} minutes further behind Le Havre in July 1985`);
        }
      },
    },
    {
      id: "refmar-crozet-1997-2004-clock-and-zero",
      stations: [
        "refmar/173",
        "cmems/IlePossessionCrozetTG",
        "gesla/ilepossessioncrozettg_60minute-ile-fra-cmems",
      ],
      days: [["1997-02-17", "2005-01-01"]],
      handling: "flagged",
      error:
        "SHOM's raw Crozet levels from 17 February 1997 to 2004 read 0.45 to 1.1 m above its validated values of 1995 to February 1997, and those from December 1998 to July 2001 run an hour late.",
      response:
        "17 February 1997 to 31 December 2004 is flagged `suspect`, keeping the source's own flag as `source_flag`. UHSLC's records of the gauge (`uhslc/178a` and `uhslc/178`) hold 1998 to July 2001 on time, on UHSLC's own zero, and aren't flagged.",
      evidence:
        "REFMAR's 1-minute series reads 0.77 m above its validated values at the 384 ten-minute marks they share in February 1997. Yearly medians are 0.36 to 0.40 m in the validated values of 1995 to 1997, 1.13 to 1.15 m in 1998 and 1999, 1.43 m in 2000 and 2001, 0.81 to 0.83 m in 2003 and 2004 and 0.63 to 0.86 m from 2006 to 2011, which the entry leaves as served. M2's phase, fitted to the hourly values on one reference, is 348 to 354° in the validated values, in REFMAR's raw ones of 2003 to 2013 and in UHSLC's of 1997 to 2001, and 20 to 24° in REFMAR's from December 1998 to July 2001, an hour of M2 later. UHSLC's values equal REFMAR's an hour earlier within 2 mm (standard deviation) over that span. Against REFMAR's validated values, UHSLC's read 0.763 to 0.767 m higher at the median in every month from November 1995 to February 1997, and their yearly medians hold at 1.11 to 1.16 m from 1995 to 1999, so that gap is UHSLC's zero. CMEMS's record (`cmems/IlePossessionCrozetTG`) and GESLA's copy of it each hold 12,878 values in the span, on 552 days from December 1998 to July 2001, every one equal to REFMAR's at the same time.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const id = e.stations![0]!;
        // 1 March of 1999 and of 2004 against 1 March 1996's validated values.
        await offset(store, id, "1999-03-01", "1996-03-01", 0.5);
        await offset(store, id, "2004-03-01", "1996-03-01", 0.25);
        for (const [other, since, until] of [
          ["uhslc/178a", "1999-01-01", "1999-06-01"],
          ["uhslc/178", "2000-04-01", "2000-05-01"],
        ] as const) {
          const lag = await behind(store, id, other, since, until);
          if (lag !== 60)
            throw new Error(`${id} runs ${lag} minutes behind ${other} from ${since}`);
        }
      },
    },
  ],
  questions: [
    {
      id: "refmar-socoa-1998-2001-validation",
      stations: ["refmar/95"],
      question:
        "Saint-Jean-de-Luz Socoa's raw values from September 1998 to August 1999 and from February to May 2001 have no validated version. Against Bilbao and Santander the gauge's zero appears to move by up to about 0.4 m in those periods. Is a fault or a change of zero recorded for the gauge then, and can validated values be released for those periods?",
      why: "Corrected or validated values would replace the flagged ones and retire erratum `refmar-socoa-1998-2001-raw-zero`.",
      meanwhile: "The two periods are flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-le-havre-haropa-2023-2025-validation",
      stations: ["refmar/6366", "refmar/6367"],
      question:
        "PORT2000 HAROPA LH's raw values lose the tide on many days from August 2023 to January 2024 and on 4 February 2025, and VIGIE HAROPA LH reads up to 74 m on 3 and 4 December 2024. Are faults of these two gauges recorded for those days, and can validated values be released for them?",
      why: "Validated values would replace the flagged ones and retire errata `refmar-port-2000-2023-2025-dropouts` and `refmar-vigie-le-havre-2024-12-readings`.",
      meanwhile: "The days are flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-hiva-oa-2024-10-validation",
      stations: ["refmar/495"],
      question:
        "Hiva Oa's raw values from 10 to 23 October 2024 sit about 0.7 m under the days around them, with spikes. Is a fault or a change of zero recorded for the gauge then, and can validated or corrected values be released?",
      why: "Corrected values would replace the flagged ones and retire erratum `refmar-hiva-oa-2024-10-low`.",
      meanwhile: "10 to 23 October 2024 is flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-le-havre-2024-2026-drops-cause",
      stations: ["refmar/4"],
      question:
        "Le Havre's levels drop by 1.5 to 4.8 m around high water for an hour or a few on 17 May, 6 and 7 June 2024 and 5, 6 and 21 October 2026, while the HAROPA gauges beside it don't. The validated values of 2024 carry the drops. Is a fault recorded for those days, and will the values be corrected?",
      why: "Corrected values would replace the flagged ones and retire errata `refmar-le-havre-2024-2026-drops` and `refmar-le-havre-2026-10-21-drop`.",
      meanwhile: "The six days are flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-hiva-oa-2024-drift-cause",
      stations: ["refmar/495"],
      question:
        "Against Ua Pou and Papeete, Hiva Oa's levels drift low from December 2023 to January 2025, by about 0.7 m at the end, and return on 1 February 2025. Is a sensor fault or a change of zero recorded for the gauge then, and can corrected values be released?",
      why: "Corrected values would replace the flagged ones and retire erratum `uhslc-hiva-oa-2024-zero-drift`.",
      meanwhile: "1 December 2023 to 31 January 2025 is flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-adour-legal-time",
      stations: ["refmar/6275", "refmar/6272"],
      question:
        "Are the Urt values up to 27 March 2007 and the Quai de Lesseps values up to 23 April 2007 in French legal time rather than UTC?",
      why: "A confirmed clock would let the store move both spans to UTC and clear their flags.",
      meanwhile: "Both spans are flagged suspect on SHOM's times.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-seine-1985-clock",
      stations: ["refmar/385", "refmar/386"],
      question:
        "Do the Honfleur and Balise A values from 31 March to early October 1985 run an hour ahead of UTC, and on which day does that end?",
      why: "A confirmed clock would let the store move the span to UTC and clear its flags.",
      meanwhile: "31 March to 3 October 1985 is flagged suspect on SHOM's times.",
      asked: null,
      answer: null,
    },
    {
      id: "refmar-crozet-1997-2004-zero",
      stations: ["refmar/173"],
      question:
        "What zeros are Crozet's raw values from 1997 on, and do those of December 1998 to July 2001 run an hour ahead of UHSLC's copy because of REFMAR's clock?",
      why: "Known zeros and a confirmed clock would let the store convert the values and clear their flags.",
      meanwhile:
        "17 February 1997 to 31 December 2004 is flagged suspect, and the values from 2006 on are as served.",
      asked: null,
      answer: null,
    },
  ],
  retired: [],
} satisfies ErrataFile;
