import {
  dayAfter,
  flaggedSpan,
  type Erratum,
  type ErrataFile,
  type StoreReader,
} from "../../errata.ts";
import { Flag } from "../../schema.ts";
import { distanceKm, median } from "../../stats.ts";

/** Every level each station holds in the span, all of them flagged. */
async function allFlagged(store: StoreReader, e: Erratum, station: string) {
  const rows = await store.levels(station, e.since!, e.until!);
  if (!rows.length) throw new Error(`the store holds no ${station} levels in the span`);
  const not = rows.filter((o) => o.flag < Flag.suspect).length;
  if (not) throw new Error(`${not} of ${station}'s levels in the span aren't flagged suspect`);
  return rows;
}

/** At least one value in twenty of each record's span is exactly 0.00 m. */
async function pettenZeros(store: StoreReader, e: Erratum): Promise<void> {
  for (const station of e.stations!) {
    const rows = await store.levels(station, e.since!, e.until!);
    const zeros = rows.filter((o) => o.level === 0).length;
    if (!rows.length || zeros < rows.length / 20)
      throw new Error(`${zeros} of ${station}'s ${rows.length} values in the span are 0.00 m`);
  }
}

/** A span held at zero: flagged throughout, with the zeros still there. */
async function heldAtZero(store: StoreReader, e: Erratum): Promise<void> {
  await flaggedSpan(store, e);
  for (const station of e.stations!) await allFlagged(store, e, station);
  await pettenZeros(store, e);
}

const MINUTE = 60_000;

/** Throws unless at least `least` of `station`'s values from `since` to before `until` stand over `meters` m from `petten.zuid`'s. */
async function farFromZuid(
  store: StoreReader,
  station: string,
  [since, until]: [string, string],
  meters: number,
  least: number,
): Promise<void> {
  const [rows, zuid] = await Promise.all([
    store.levels(station, since, until),
    store.levels("rws/petten.zuid", since, until),
  ]);
  const far = rows.filter((o) => {
    const level = levelAt(zuid, o.time);
    return level !== null && Math.abs(o.level - level) > meters;
  }).length;
  if (far < least)
    throw new Error(
      `${far} of ${station}'s ${rows.length} values from ${since} to ${until} stand over ${meters} m from petten.zuid, not ${least}`,
    );
}

/** A faulty run: every value of each record flagged, and `least` of them still over `meters` m from `petten.zuid`. */
const faultyRun =
  (meters: number, least: number) =>
  async (store: StoreReader, e: Erratum): Promise<void> => {
    for (const station of e.stations!) {
      await allFlagged(store, e, station);
      await farFromZuid(store, station, [e.since!, e.until!], meters, least);
    }
  };

/**
 * A low-water floor: flagged on its days, with at least `least` values on them still over 50 cm
 * above `petten.zuid` while that is below −0.5 m NAP.
 */
const lowWaterFloor =
  (least: number) =>
  async (store: StoreReader, e: Erratum): Promise<void> => {
    await flaggedSpan(store, e);
    const days = e.days!.map(([a, b]) => [Date.parse(a), Date.parse(b)] as const);
    for (const station of e.stations!) {
      const [rows, zuid] = await Promise.all([
        store.levels(station, e.since!, e.until!),
        store.levels("rws/petten.zuid", e.since!, e.until!),
      ]);
      const above = rows.filter((o) => {
        if (!days.some(([a, b]) => o.time >= a && o.time < b)) return false;
        const level = levelAt(zuid, o.time);
        return level !== null && level < -0.5 && o.level - level > 0.5;
      }).length;
      if (above < least)
        throw new Error(
          `${above} of ${station}'s values on the days stand over 50 cm above a low petten.zuid, not ${least}`,
        );
    }
  };

/** The median of `station`'s levels less `reference`'s, from `since` to before `until`. */
async function offsetFrom(
  store: StoreReader,
  station: string,
  reference: string,
  [since, until]: [string, string],
): Promise<number> {
  const [rows, other] = await Promise.all([
    store.levels(station, since, until),
    store.levels(reference, since, until),
  ]);
  const gaps = rows.flatMap((o) => {
    const level = levelAt(other, o.time);
    return level === null ? [] : [o.level - level];
  });
  if (gaps.length < 100) throw new Error(`${station} and ${reference} share too few levels`);
  return median(gaps);
}

/** Petten meetraai 03's stray days: flagged, and each day still holding its odd values. */
async function strayDays(store: StoreReader, e: Erratum): Promise<void> {
  await flaggedSpan(store, e);
  for (const station of e.stations!) {
    await farFromZuid(store, station, ["1999-02-17", "1999-02-18"], 0.5, 20);
    await farFromZuid(store, station, ["2001-03-05", "2001-03-06"], 1, 5);
    await farFromZuid(store, station, ["2009-02-21", "2009-02-23"], 1, 10);
    await farFromZuid(store, station, ["2013-03-21", "2013-03-22"], 1.5, 1);
  }
}

/** The median of `station`'s levels from `since` to before `until`. */
async function medianOf(store: StoreReader, station: string, since: string, until: string) {
  const rows = await store.levels(station, since, until);
  if (!rows.length) throw new Error(`the store holds no ${station} levels from ${since}`);
  return median(rows.map((o) => o.level));
}

/**
 * A record that switches between waters under one code: flagged throughout, with the medians of
 * two of each station's years still at least `meters` m apart.
 */
const twoWaters =
  (years: Record<string, [number, number]>, meters: number) =>
  async (store: StoreReader, e: Erratum): Promise<void> => {
    for (const station of e.stations!) {
      await allFlagged(store, e, station);
      const [a, b] = await Promise.all(
        years[station]!.map((y) => medianOf(store, station, `${y}-01-01`, `${y + 1}-01-01`)),
      );
      if (!(Math.abs(a! - b!) > meters))
        throw new Error(
          `${station}'s medians in ${years[station]!.join(" and ")} are ${a} and ${b} m, not ${meters} m apart`,
        );
    }
  };

const TWO_WATERS_RESPONSE =
  "The record is flagged `suspect` over the span, keeping RWS's own flag as `source_flag`: the series carry the same metadata, so nothing says which water is the location's.";

/** `reference`'s level at `time`, along a line between its values at most 20 minutes apart. */
function levelAt(reference: { time: number; level: number }[], time: number): number | null {
  let [lo, hi] = [0, reference.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (reference[mid]!.time <= time) lo = mid + 1;
    else hi = mid;
  }
  const [a, b] = [reference[lo - 1], reference[lo]];
  if (!a) return null;
  if (a.time === time) return a.level;
  if (!b || b.time - a.time > 20 * MINUTE) return null;
  return a.level + ((b.level - a.level) * (time - a.time)) / (b.time - a.time);
}

/**
 * How many minutes `station`'s stamps run late against `reference`'s from `since` to before
 * `until`: the lag at which the two differ least, their mean difference removed. It reads every
 * value, flagged ones too, and `offset` is the mean difference in meters at that lag.
 */
async function minutesLate(
  store: StoreReader,
  station: string,
  reference: string,
  since: string,
  until: string,
): Promise<{ minutes: number; offset: number }> {
  const [rows, other] = await Promise.all([
    store.levels(station, since, until),
    store.levels(reference, dayAfter(since, -1), dayAfter(until, 1)),
  ]);
  let best: { minutes: number; offset: number; spread: number } | null = null;
  for (let minutes = -150; minutes <= 150; minutes++) {
    const gaps = rows.flatMap((o) => {
      const level = levelAt(other, o.time - minutes * MINUTE);
      return level === null ? [] : [o.level - level];
    });
    if (gaps.length < 100) continue;
    const offset = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const spread = gaps.reduce((a, b) => a + (b - offset) ** 2, 0) / gaps.length;
    if (!best || spread < best.spread) best = { minutes, offset, spread };
  }
  if (!best)
    throw new Error(`${station} and ${reference} share too few levels from ${since} to ${until}`);
  return best;
}

/** Throws unless `station` runs between `least` and `most` minutes late against `reference`. */
async function runsLate(
  store: StoreReader,
  station: string,
  reference: string,
  [since, until]: [string, string],
  [least, most]: [number, number],
): Promise<void> {
  const { minutes } = await minutesLate(store, station, reference, since, until);
  if (minutes < least || minutes > most)
    throw new Error(
      `${station} runs ${minutes} minutes late against ${reference} from ${since} to ${until}, not ${least} to ${most}`,
    );
}

/** The share of `station`'s values over 0.3 m above `petten.zuid`'s while that is below −0.5 m NAP. */
async function aboveAtLowWater(
  store: StoreReader,
  station: string,
  since: string,
  until: string,
): Promise<number> {
  const [rows, zuid] = await Promise.all([
    store.levels(station, since, until),
    store.levels("rws/petten.zuid", since, until),
  ]);
  const low = rows.flatMap((o) => {
    const level = levelAt(zuid, o.time);
    return level !== null && level < -0.5 ? [o.level - level > 0.3] : [];
  });
  if (low.length < 100) throw new Error(`too few low waters to judge ${station} from ${since}`);
  return low.filter(Boolean).length / low.length;
}

export default {
  errata: [
    {
      id: "rws-ameland-westgat-twice",
      stations: ["rws/ameland.westgat", "rws/amelandwestgat"],
      handling: "kept",
      error:
        "RWS lists the Ameland Westgat gauge twice, as `ameland.westgat` and `amelandwestgat`, a few meters apart.",
      response: "Both are kept as served, and linked in `same_as` as one gauge.",
      evidence: "RWS's catalog lists both codes at 53.4916° N, 5.9412° E.",
      reported: "2026-11-08",
      report:
        "Submitted through Rijkswaterstaat's web contact form on 2026-11-08. It asks whether the two codes are two sensors or a duplicate, since their levels differ by about 33 cm. Answered on 2026-11-25: Rijkswaterstaat says `ameland.westgat` is retired, the data now comes in under the other code (its reply spells it `amelanderwestgat`, probably a typo for `amelandwestgat`), and it is the same gauge, so joining the series is correct. The database fix is still to come. Text in [#62](https://github.com/openwatersio/stillwell/issues/62).",
      check: async (store, e) => {
        const [a, b] = await Promise.all(e.stations!.map((id) => store.station(id)));
        if (!a || !b) throw new Error("the store doesn't list both Ameland Westgat codes");
        if (distanceKm(a, b) > 0.05)
          throw new Error("the two Ameland Westgat codes are more than 50 m apart");
        if (!a.same_as.includes(b.id) || !b.same_as.includes(a.id))
          throw new Error("the two Ameland Westgat codes aren't linked in same_as");
      },
    },
    {
      id: "rws-kralendijk-2026-level",
      stations: ["rws/kralendijk.plazabeachterminal"],
      since: "2026-10-27",
      handling: "kept",
      error:
        "RWS's Kralendijk Plazabeach Terminal levels from 27 October 2026 on sit about 0.75 m above January and February 2026's, with no change of datum marked.",
      response:
        "The record splits into datum epochs on 27 October 2026, and the store keeps the values as served. No gauge nearby measures the offset, so the epoch before has none and stays out of the combined series, readable on its own zero, until RWS answers.",
      evidence:
        "Found by running GESLA's datum-jump rule (`datumJumps` in `src/sources/gesla`) over every record the store lists as coastal; the store holds no other record of the gauge or gauge nearby to compare, so this rests on the record's own medians. Monthly medians are −0.62 m in January and February 2026 and +0.12 to +0.15 m in October and November, with no values between. No other gauge in the store lies within 150 km.",
      check: async (store, e) => {
        const [id, since] = [e.stations![0]!, e.since!];
        const station = await store.station(id);
        const before = station?.epochs.find((epoch) => epoch.until?.startsWith(since));
        if (!before || before.to_current !== null)
          throw new Error(
            `Kralendijk has no epoch ending on ${since} without an offset to the current one`,
          );
        const level = async (since: string, until: string) => {
          const rows = await store.levels(id, since, until);
          if (!rows.length)
            throw new Error(`the store holds no Kralendijk levels from ${since} to ${until}`);
          return median(rows.map((o) => o.level));
        };
        const rise =
          (await level("2026-11-01", "2026-11-08")) - (await level("2026-02-01", "2026-02-08"));
        if (rise < 0.5)
          throw new Error(
            `Kralendijk's November 2026 sits ${(rise * 100).toFixed(0)} cm above February's, not about 75`,
          );
      },
    },
    {
      id: "rws-petten-meetraai3-2012-zero",
      stations: ["rws/petten.meetraai3", "gesla/petten_meetraai_03-pet-nld-rws"],
      since: "2012-10-17",
      until: "2012-12-14",
      handling: "flagged",
      error:
        "From 17 October to 13 December 2012, RWS's Petten meetraai 03 series doesn't give the sea level. From 17 to 21 October it scatters up to 1 m from the sea beside it, with 0.00 m NAP among the values. From 22 October to 16 November it holds exactly 0.00 m NAP over and over, a fill value, and on 16 November stays near zero until mid-afternoon. From 17 November into the early hours of 13 December it swings about twice as far as the levels at IJmuiden Buitenhaven. GESLA's copy of the series carries the same values, and holds none from 17 November until 13 December.",
      response:
        "17 October to 13 December 2012 is flagged `suspect`, keeping each record's own flag as `source_flag`. The span ends with the whole of 13 December, though the series follows the tide from about 06:00 UTC that day, where GESLA's values start again.",
      evidence:
        "From 17 to 21 October, 640 of the five days' 664 values are `good` as RWS flags them, they hold 0.00 m 70 times, 9 to 19 a day, and each day some stand 0.78 to 1.06 m from `rws/petten.zuid`; `petten.meetraai6` follows it over the same days except at low water. GESLA's copy holds the same 664 values. Found from the station's analysis: the held values counted as drains and judged it not tidal. Counted in the store's levels files for `rws/petten.meetraai3`, which hold 10-minute values with gaps. 22 October to 16 November: 639 of 2,203 values are 0.00 m, and 21 UTC days hold 15 or more, where from 2005 to 2011 0.00 m appears 96 to 148 times a year as the tide passes through it, never more than 6 times a day. On 16 November, until about 15:45 UTC, the levels stay within 0.2 m of zero. 17 November to 12 December: 2,294 values run from −1.89 to 2.14 m NAP, and their standard deviation is 1.14 m against 0.59 m at IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) over the same days, against 0.65 m and 0.64 m from 14 to 31 December. Hourly means still follow IJmuiden's in time, with a daily regression slope of 1.45 to 2.4 on the days from 17 November to 12 December, against 0.9 from January to 21 October 2012. GESLA's copy (`gesla/petten_meetraai_03-pet-nld-rws`) holds 2,159 values from 22 October to 16 November, each as RWS has it, 639 of them 0.00 m, none from 17 November to 12 December, and 99 values on 13 December from 06:15 UTC. From 14 December 2012 to 7 March 2013, 10 March to 13 April and 4 to 15 May, outside the flagged spans, hourly means in both records correlate with IJmuiden's at 0.76 to 0.92 with a regression slope of 0.75 to 0.93, against 0.91 and 0.9 from January to 21 October 2012, the weakest being 4 to 15 May. Day by day there, the correlation is at least 0.58 and the slope 0.58 to 1.09, against at least 0.59 and 0.28 to 1.35 in January to 21 October 2012. No day holds more than 5 values of 0.00 m. In RWS's record there, hourly levels minus IJmuiden's average −0.04 to −0.01 m, against −0.02 m before the span, and 10-minute values correlate best 40 to 50 minutes apart, at 0.95 to 0.97, against 40 minutes and 0.96.",
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const station of e.stations!) await allFlagged(store, e, station);
        await pettenZeros(store, { ...e, until: "2012-11-17" });
        const spread = (levels: { level: number }[]) => {
          const mean = levels.reduce((a, b) => a + b.level, 0) / levels.length;
          return Math.sqrt(levels.reduce((a, b) => a + (b.level - mean) ** 2, 0) / levels.length);
        };
        const [petten, ijmuiden] = await Promise.all(
          [e.stations![0]!, "rws/ijmuiden.buitenhaven"].map((id) =>
            store.levels(id, "2012-11-17", "2012-12-13"),
          ),
        );
        if (petten!.length < 1000 || ijmuiden!.length < 1000)
          throw new Error(`too few levels to compare: ${petten!.length} and ${ijmuiden!.length}`);
        const ratio = spread(petten!) / spread(ijmuiden!);
        // Written so an empty or constant control, which gives NaN or Infinity, fails.
        if (!(ratio >= 1.5 && ratio < 3))
          throw new Error(
            `Petten's levels spread ${ratio.toFixed(2)} times as far as IJmuiden's, not about 1.9`,
          );
      },
    },
    {
      id: "rws-petten-meetraai3-2013-march-zero",
      stations: ["rws/petten.meetraai3", "gesla/petten_meetraai_03-pet-nld-rws"],
      since: "2013-03-08",
      until: "2013-03-10",
      handling: "flagged",
      error:
        "On 8 and 9 March 2013, RWS's Petten meetraai 03 series holds exactly 0.00 m NAP far more often than the tide passes through it, a fill value rather than the sea. GESLA's copy of the series carries the same values.",
      response:
        "8 and 9 March 2013 are flagged `suspect`, keeping each record's own flag as `source_flag`.",
      evidence:
        "Counted in the store's levels files: 33 of the two days' 273 values are 0.00 m, 18 on 8 March and 15 on 9 March. From 2005 to 2011, 0.00 m never appears more than 6 times a day. GESLA's copy holds the same 273 values.",
      check: heldAtZero,
    },
    {
      id: "rws-petten-meetraai3-2013-april-zero",
      stations: ["rws/petten.meetraai3", "gesla/petten_meetraai_03-pet-nld-rws"],
      since: "2013-04-14",
      until: "2013-05-04",
      handling: "flagged",
      error:
        "From 14 April to 3 May 2013, RWS's Petten meetraai 03 series holds exactly 0.00 m NAP over and over, in runs of up to hours, a fill value rather than the sea. GESLA's copy of the series carries the same values.",
      response:
        "14 April to 3 May 2013 is flagged `suspect`, keeping each record's own flag as `source_flag`. The zeros come and go among gaps and sound tide, so the whole span is flagged.",
      evidence:
        "Counted in the store's levels files: 380 of the span's 1,163 values are 0.00 m, and 10 UTC days hold 15 or more. The longest unbroken run is 32 values (5 hours 20 minutes), on 15 and 16 April. 14 April holds 8, more than any day from 2005 to 2011. GESLA's copy holds 896 values on 13 of the span's days, each as RWS has it, 379 of them 0.00 m.",
      check: async (store, e) => {
        // 13 April is flagged too, as erratum `rws-petten-zuid-2013-clock`.
        await flaggedSpan(store, e, e.stations!, { sinceDay: false });
        for (const station of e.stations!) await allFlagged(store, e, station);
        await pettenZeros(store, e);
      },
    },
    {
      id: "rws-hourly-means-weirs",
      stations: [
        "rws/dehaandrik.beneden",
        "rws/dehaandrik.boven",
        "rws/hardenberg.beneden",
        "rws/hardenberg.boven",
        "rws/junne.beneden",
        "rws/junne.boven",
        "rws/marienberg.beneden",
        "rws/marienberg.boven",
        "rws/vechterweerd.boven",
        "rws/vilsteren.beneden",
        "rws/vilsteren.boven",
      ],
      since: "1999-12-31",
      until: "2005-01-01",
      handling: "kept",
      error:
        "From midnight on 1 January 2000 (local time) to 2004, RWS serves these weirs' levels only as hourly means (`WaardeBewerkingsMethode` `GEMH`), on the hour, from the float gauge that gave readings (`NVT`) in 1999. RWS doesn't say whether a mean is stamped at the start, middle or end of its hour.",
      response:
        "The means are stored as levels at the times RWS stamps them, flagged as the source flags them (`preliminary`), until the sampling metadata of [#527](https://github.com/openwatersio/stillwell/issues/527) says which values are means and where they are stamped.",
      evidence:
        "Read from RWS's answers for all 11 stations and all 6 years (66 station-years): every year from 2000 to 2004 is one `GEMH` series of 3,150 to 8,785 values from the float gauge (`other:Vlotterniveaumeter`), stamped on the hour, with source flag `Ongecontroleerd`, and 1999 holds that gauge's hourly readings (8,452 to 8,759 values) up to 31 December 23:00, then two `GEMH` values. The series continues across the change of label at midnight on 1 January 2000 at dehaandrik.boven (911, 911 cm at the last two readings, 912, 912 cm at the first two means); at the other 10 only the counts were read. In all 55 station-years of means, the hourly change of level has a median of 1 to 2 cm, a 90th percentile of 1 to 6 cm and a 99th percentile of 2 to 17 cm, so for most hours a mean stamped half an hour from where a reading would be differs from it by about 1 cm or less, and by up to about half of the 99th percentile in the steepest 1% of hours. The documentation we found doesn't say where a mean is stamped. The refetch of the whole record, 1800 to 2027, failed on a `GEMH` series only at these 11 stations and only in these years, so no other station or year holds one.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Hourly values on the hour, read on two days of each year of the span; a station that has a gap on all of them fails.
        for (const station of e.stations!) {
          let read = 0;
          for (const day of ["2000", "2001", "2002", "2003", "2004"].flatMap((y) => [
            `${y}-03-15`,
            `${y}-09-15`,
          ])) {
            const rows = await store.levels(station, day, dayAfter(day, 1));
            read += rows.length;
            const off = rows.filter((o) => o.time % 3_600_000 !== 0);
            if (off.length)
              throw new Error(`${station} holds ${off.length} values off the hour on ${day}`);
            if (rows.length > 24)
              throw new Error(`${station} holds ${rows.length} values on ${day}, more than hourly`);
          }
          if (!read) throw new Error(`${station} holds no hourly mean on any day read`);
        }
      },
    },
    {
      id: "rws-eemshaven-waddenzee-2016-offset",
      stations: ["rws/eemshaven.waddenzee", "gesla/eemshaven_waddenzee-eem-nld-rws"],
      since: "2016-04-07",
      until: "2016-05-12",
      handling: "flagged",
      error:
        "RWS's Eemshaven Waddenzee levels sit 15 to 20 cm higher than usual against Delfzijl from 7 April to 11 May 2016. GESLA's copy of the RWS record carries the same values.",
      response:
        "7 April to 11 May 2016 is flagged `suspect`, keeping each record's own flag as `source_flag`.",
      evidence:
        "Found by the cross-station checks in `scripts/cross-check.ts` ([#121](https://github.com/openwatersio/stillwell/pull/121)), in GESLA's copy (`gesla/eemshaven_waddenzee-eem-nld-rws`): a step of +18 cm against three of three neighboring gauges on 8 April 2016 and back on 20 May. Daily means against GESLA's Delfzijl (`gesla/delfzijl-del-nld-rws`) are about −9 cm through March and from mid-May, +1 cm on 7 April, and +7 to +12 cm on most days from 14 April to 11 May, falling to −3 cm on 12 May. The step check compares 30-day medians, so its dates are a few days off; the span follows the daily means. RWS's own record (`rws/eemshaven.waddenzee`) holds the same values at all 5,040 times the two share, on all 35 days of the span, so the offset is RWS's.",
      check: (store, e) => flaggedSpan(store, e),
    },
    {
      id: "rws-local-plane-nap",
      stations: [
        "rws/malden.maaswaalkanaal.inlaatteersesluispolder",
        "rws/nijmegen.maaswaalkanaal.inlaatlandsweijer",
        "rws/ramspolkering.ketelmeer",
        "rws/shertogenbosch.poeldonk.zuidwillemsvaart",
      ],
      since: "2015-01-01",
      until: "2025-10-28",
      handling: "kept",
      error:
        'Before 28 October 2025, RWS serves these gauges\' levels only against a local reference plane (`Hoedanigheid` `PLAATSLR`, "relative to a local reference plane"), not against NAP, though from that day to 26 November it serves the same values under both.',
      response:
        "The plane's levels are read as NAP, with the source's flags. The records start in 2015 at Poeldonk, in 2022 on the Maas-Waal canal and in 2023 at Ramspol.",
      evidence:
        "Every value the two datums share from 28 October to 26 November 2025, 3,885 to 4,261 a gauge, is equal. Monthly medians of daily median differences from a NAP gauge on the same water, over each plane record: Poeldonk against `rws/rosmalen.hintham.boven` 0 to 4 cm (114 months from April 2016) and against `rws/schijndel.sluis.beneden` 0 to 3 cm (2015 and 2016); Maas-Waal at Malden and Landsweijer against `rws/mook` −3 to 1 cm (36 months), with 17 and 18 days more than 10 cm from the median, none with Mook in its usual range: all but one with Mook at 8.36 to 9.29 m NAP, above its 90th percentile of 8.02 m over the span, mostly in January and February 2024 and January 2025, and 2 September 2023 with Mook at 7.15 m, below its 1st percentile of 7.84 m; Ramspol against `rws/kampen.keteldiep` −4 to 3 cm and `rws/ramspolbrug.ramsdiep` 1 to 4 cm (27 and 28 months). Ten other gauges with the same two series aren't read: Poeldonk Aa falls 32 cm against both neighbors in November 2021; Werkendam Steurgat, Steenenmuur and Vogelenzang step by 10 to 50 cm against the other Werkendam gauges; nothing holds the other five Werkendam gauges closer than about 10 cm; and the Maas-Waal canal at Weurt rises from 2 to 10 cm above Landsweijer and Malden from September 2024 to 8 January 2025, then from 9 to 13 January 2025 reads about 1.5 m below them for four days, and returns about level with them.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // A day of the plane's record and a day of NAP's own, on either side of where NAP starts.
        for (const station of e.stations!)
          for (const day of [dayAfter(e.until!, -2), dayAfter(e.until!, 2)]) {
            const rows = await store.levels(station, day, dayAfter(day, 1));
            if (!rows.length) throw new Error(`the store holds no ${station} levels on ${day}`);
          }
      },
    },
    {
      id: "rws-petten-transects-2000",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "rws/petten.meetraai18",
        "gesla/petten_meetraai_03-pet-nld-rws",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
        "gesla/petten_meetraai_18-pet-nld-rws",
      ],
      since: "2000-10-13",
      until: "2001-01-10",
      handling: "flagged",
      error:
        "From 13 October 2000 to 9 January 2001, RWS's Petten transect series are stamped about an hour early. Until 13 December their levels also stand 1 to 16 m above the sea's.",
      response:
        "13 October 2000 to 9 January 2001 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Each day's lag against `rws/petten.zuid`, 25 to 500 m away, is the one at which the two differ least. From 18 October to 13 December it is 49 to 64 minutes early on the days that fit well, 55 to 57 from 17 November, and `petten.meetraai3`'s 5-day windows from 16 October run 44 to 71 minutes early against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`) too. At the best lag, `petten.meetraai3` stands 6.0 m above `petten.zuid` to 13 December; `meetraai6`, `meetraai16`, `meetraai17` and `meetraai18` stand 1 to 16 m above it from November, changing in steps. The series have no values from 14 to 31 December. From 1 to 9 January 2001, `meetraai3` and `meetraai6` match its levels within 3 cm at 53 to 55 minutes early. They have none from 10 January into February, and match `petten.zuid` on time and level after that. `petten.meetraai7` and `meetraai8` carry the same faults (erratum `rws-petten-foreshore`). GESLA's copies of `meetraai 06`, `16`, `17` and `18` hold RWS's values at every time they share in the span (4,465, 2,491, 941 and 1,766). Its `meetraai 03` has the same stamps, with about 6 m taken off from October to December and RWS's values in January 2001.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Read whole, since not every series reports on a span's first, middle and last days.
        for (const station of e.stations!) await allFlagged(store, e, station);
        await runsLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          ["2001-01-01", "2001-01-10"],
          [-58, -50],
        );
        const { minutes, offset } = await minutesLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          "2000-11-17",
          "2000-12-01",
        );
        if (minutes < -60 || minutes > -50)
          throw new Error(`meetraai3 runs ${minutes} minutes late in November 2000, not about -56`);
        if (offset < 5)
          throw new Error(`meetraai3 stands ${offset.toFixed(1)} m above petten.zuid, not about 6`);
      },
    },
    {
      id: "rws-petten-transects-2001-clock",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "gesla/petten_meetraai_03-pet-nld-rws",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
      ],
      since: "2001-10-24",
      until: "2002-02-26",
      handling: "flagged",
      error:
        "From 24 October 2001 to 25 February 2002, RWS's Petten transect series are stamped late, by a clock that drifts from about 10 to about 16 minutes.",
      response:
        "24 October 2001 to 25 February 2002 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Each day's lag against `rws/petten.zuid`: about 9 minutes from 20 September 2001, 10 to 11 from 24 October, 11 to 12 in December, 12 to 14 in mid-January 2002, 13 to 17 to 25 February, and 0 from 1 March. Over the same months the series run 7 to 22 minutes late against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`), and `petten.zuid` holds its usual lag. RWS's series from both instrument types at `petten.meetraai3` (`MeetApparaat` 10042 and 10081) carry the same lag on 15 December 2001 and 10 February 2002. The days before 24 October, under 10 minutes, stay unflagged. `petten.meetraai18` has no values in the span, and `meetraai67` reports only from October 2011. GESLA's copies of the four hold RWS's values at every time they share in the span, about 12,000 each.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        for (const station of e.stations!.filter((id) => id.startsWith("rws/")))
          await runsLate(store, station, "rws/petten.zuid", ["2002-02-12", "2002-02-23"], [11, 18]);
      },
    },
    {
      id: "rws-petten-meetraai3-2002-september-clock",
      stations: ["rws/petten.meetraai3", "gesla/petten_meetraai_03-pet-nld-rws"],
      since: "2002-09-14",
      until: "2002-10-02",
      handling: "flagged",
      error:
        "From 14 September to 1 October 2002, RWS's Petten meetraai 03 series is stamped 10 to 11 minutes late, before the other transect series are.",
      response:
        "14 September to 1 October 2002 is flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "The series resumes on 14 September. Each day's lag against `rws/petten.zuid` is 10 to 11 minutes from 15 September to 1 October, while `petten.meetraai6`, `meetraai16` and `meetraai17` stay within 6 minutes until 2 October (erratum `rws-petten-transects-2002-october-clock`). Beyond their usual lags against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`) over those days, `petten.meetraai3` runs 21 and 16 minutes late, `meetraai6`, `16` and `17` 8 to 13, and `petten.zuid` 10 and 5. GESLA's copy holds the same values at all 1,854 times the two share in September.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // 2 October is flagged too, as erratum `rws-petten-transects-2002-october-clock`.
        await flaggedSpan(store, e, e.stations!, { untilDay: false });
        await runsLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          ["2002-09-15", "2002-10-02"],
          [10, 12],
        );
      },
    },
    {
      id: "rws-petten-transects-2002-september-lag",
      stations: [
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
      ],
      since: "2002-09-14",
      until: "2002-10-02",
      handling: "kept",
      error:
        "From 14 September to 1 October 2002, RWS's Petten meetraai 06, 16 and 17 series run about 8 to 13 minutes late against the gauges at IJmuiden and Den Helder, and 1 to 3 against Petten zuid, which runs late itself.",
      response:
        "The values are kept as served: only the far gauges put them near 10 minutes late, and their half-month windows spread about 4 minutes either side.",
      evidence:
        "Beyond their usual lags over 15 September to 1 October, against IJmuiden Buitenhaven and Den Helder Marsdiep: 13 and 9 minutes at `meetraai6`, 12 and 8 at `16`, 13 and 8 at `17`. Against `rws/petten.zuid` they read 1 to 3 minutes late (errata `rws-petten-zuid-small-lags` and `rws-petten-meetraai3-2002-september-clock`). GESLA's copies hold the same values at every time they share on these days.",
      reported: null,
      report: null,
      check: (store) =>
        runsLate(
          store,
          "rws/petten.meetraai6",
          "rws/ijmuiden.buitenhaven",
          ["2002-09-15", "2002-10-02"],
          [49, 58],
        ),
    },
    {
      id: "rws-petten-transects-2002-october-clock",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "gesla/petten_meetraai_03-pet-nld-rws",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
      ],
      since: "2002-10-02",
      until: "2002-11-01",
      handling: "flagged",
      error:
        "From 2 to 31 October 2002, RWS's Petten transect series are stamped 10 to 12 minutes late.",
      response:
        "2 to 31 October 2002 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Apart from `petten.meetraai3` (erratum `rws-petten-meetraai3-2002-september-clock`), each day's lag against `rws/petten.zuid` rises from 0 in mid-September to 10 minutes on 2 October, holds 10 to 12 to 31 October, and is 0 again from 2 November. Against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`) the series run late by more than 7 minutes over the same weeks, while `petten.zuid` stays within 1 minute of its usual lag in October. `petten.meetraai18` reads about 8 minutes late, under the limit, and isn't flagged. GESLA's copies of the four hold RWS's values at every time they share in the span, 2,201 to 4,297 each.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Meetraai 03 and its copy are flagged from 14 September too, as erratum `rws-petten-meetraai3-2002-september-clock`.
        const [three, others] = [true, false].map((x) =>
          e.stations!.filter((id) => /meetraai_?0?3(?!\d)/.test(id) === x),
        );
        await flaggedSpan(store, e, others);
        await flaggedSpan(store, e, three, { sinceDay: false });
        for (const station of e.stations!.filter((id) => id.startsWith("rws/")))
          await runsLate(store, station, "rws/petten.zuid", ["2002-10-10", "2002-10-24"], [9, 14]);
      },
    },
    {
      id: "rws-petten-transects-2002-november-clock",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "rws/petten.meetraai18",
        "gesla/petten_meetraai_03-pet-nld-rws",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
        "gesla/petten_meetraai_18-pet-nld-rws",
      ],
      since: "2002-11-12",
      until: "2002-11-19",
      handling: "flagged",
      error:
        "From 12 to 18 November 2002, RWS's Petten transect series are stamped late, about an hour on most of those days.",
      response:
        "12 to 18 November 2002 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Each day's lag against `rws/petten.zuid` is about 35 minutes on 12 November, 59 to 63 from 13 to 17 and about 52 on 18 November, between lags of 0. `petten.meetraai18` reads 49 minutes late over the week. On 14 November every series RWS serves at `petten.meetraai6` is shifted. GESLA's copies of the five hold RWS's values at every time they share in the span, 170 to 988 each.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await runsLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          ["2002-11-13", "2002-11-18"],
          [55, 65],
        );
      },
    },
    {
      id: "rws-petten-zuid-2010-may-clock",
      stations: [
        "rws/petten.zuid",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
      ],
      since: "2010-05-08",
      until: "2010-05-10",
      handling: "flagged",
      error:
        "RWS's Petten zuid series is stamped about 20 minutes late on 8 May 2010 and about 14 on 9 May.",
      response:
        "8 and 9 May 2010 are flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Each day's lag of the transect series against `petten.zuid` jumps from about 7 minutes early on 7 May to about 20 on 8 May and 14 on 9 May, in `petten.meetraai3`, `meetraai6`, `meetraai17` and `meetraai18` alike, and is about 9 on 10 May. The lateness is `petten.zuid`'s (erratum `rws-petten-zuid-2010-spring-clock`). GESLA's two RWS copies of `petten.zuid` hold the same values at all 288 times of the two days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await runsLate(
          store,
          "rws/petten.zuid",
          "rws/petten.meetraai6",
          ["2010-05-08", "2010-05-09"],
          [15, 25],
        );
        await runsLate(
          store,
          "rws/petten.zuid",
          "rws/petten.meetraai6",
          ["2010-05-09", "2010-05-10"],
          [10, 18],
        );
      },
    },
    {
      id: "rws-petten-zuid-2011-lag",
      stations: [
        "rws/petten.zuid",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
      ],
      since: "2011-06-24",
      until: "2011-09-02",
      handling: "flagged",
      error:
        "From late June to 1 September 2011, RWS's Petten zuid series runs late, by about 10 minutes at first and more than an hour in late August, and its tide's range shrinks.",
      response:
        "24 June to 1 September 2011 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The lag and range are back to usual from 2 September.",
      evidence:
        "The transect series don't report that summer, so the comparison is with IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`). In 3-day windows the lag beyond usual against IJmuiden is 11 to 24 minutes from 24 June, 40 to 50 from 17 August and 80 to 100 from 23 August, and Den Helder agrees from 30 June in most windows. Over half months the share of IJmuiden's range that `petten.zuid` follows falls from its usual 0.98 to 0.87 for August, and on 25 August the day's levels span 0.6 m, from −0.10 to 0.50 m NAP. In 2-day windows the lag against IJmuiden is 64 and 56 minutes from 29 August to 1 September, and 39 to 54 from 2 September to 19 October, with daily ranges of 1.5 to 2.3 m. The same windows in the autumns of 2009, 2010 and 2012 run from 35 to 54 minutes. RWS itself flags most values from 2 September to late September `suspect`. GESLA's two RWS copies of `petten.zuid` hold the same values at all 10,080 times of the span.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const lag = async (since: string, until: string) =>
          (await minutesLate(store, "rws/petten.zuid", "rws/ijmuiden.buitenhaven", since, until))
            .minutes;
        const usual = await lag("2011-10-01", "2011-10-15");
        const rise = (await lag("2011-08-14", "2011-08-28")) - usual;
        if (rise < 15)
          throw new Error(
            `petten.zuid's August 2011 lag is ${rise} minutes beyond October's, not over 15`,
          );
        const after = (await lag("2011-09-02", "2011-09-16")) - usual;
        if (Math.abs(after) > 5)
          throw new Error(`petten.zuid's lag from 2 September is ${after} minutes from October's`);
        // The day's range against IJmuiden's: shrunk on 25 August, back by 10 September.
        const range = async (day: string) => {
          const [zuid, ijmuiden] = await Promise.all(
            ["rws/petten.zuid", "rws/ijmuiden.buitenhaven"].map(async (id) => {
              const levels = (await store.levels(id, day, dayAfter(day, 1))).map((o) => o.level);
              if (levels.length < 100) throw new Error(`too few levels of ${id} on ${day}`);
              return Math.max(...levels) - Math.min(...levels);
            }),
          );
          return zuid! / ijmuiden!;
        };
        const [shrunk, back] = [await range("2011-08-25"), await range("2011-09-10")];
        if (!(shrunk < 0.6 && back > 0.8))
          throw new Error(
            `petten.zuid's range is ${shrunk.toFixed(2)} of IJmuiden's on 25 August and ${back.toFixed(2)} on 10 September`,
          );
      },
    },
    {
      id: "rws-petten-zuid-2013-clock",
      stations: [
        "rws/petten.zuid",
        "rws/petten.meetraai3",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
        "gesla/petten_meetraai_03-pet-nld-rws",
      ],
      since: "2013-03-25",
      until: "2013-04-14",
      handling: "flagged",
      error:
        "From 25 March to 13 April 2013, RWS's Petten zuid and meetraai 03 series are stamped 10 to 18 minutes late.",
      response:
        "25 March to 13 April 2013 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Each day's lag against `petten.meetraai6`, `meetraai16`, `meetraai17`, `meetraai18` and `meetraai67` grows from about 6 minutes on 21 March to 10 to 18 from 25 March to 13 April, while `petten.meetraai3` stays within a minute of `petten.zuid`. Against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`) and Den Helder Marsdiep (`rws/denhelder.marsdiep`), `petten.zuid` runs 8 to 13 minutes late in the half months from mid-March to mid-April. On 5 April, RWS's series at `petten.meetraai3` from `MeetApparaat` 10042 matches `petten.zuid`'s time and its 10081 series is 15 minutes ahead of it, with both of `meetraai6`'s. GESLA's two RWS copies of `petten.zuid` hold the same values at all 2,880 times of the span, and its `meetraai 03` at all 2,496.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Meetraai 03 and its copy are flagged from 14 April too, as erratum `rws-petten-meetraai3-2013-april-zero`.
        const [three, zuid] = [true, false].map((x) =>
          e.stations!.filter((id) => /meetraai_?0?3/.test(id) === x),
        );
        await flaggedSpan(store, e, zuid);
        await flaggedSpan(store, e, three, { untilDay: false });
        for (const station of ["rws/petten.zuid", "rws/petten.meetraai3"])
          await runsLate(
            store,
            station,
            "rws/petten.meetraai6",
            ["2013-04-01", "2013-04-11"],
            [10, 18],
          );
      },
    },
    {
      id: "rws-petten-zuid-2010-spring-clock",
      stations: [
        "rws/petten.zuid",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
      ],
      since: "2010-04-07",
      until: "2010-05-16",
      handling: "kept",
      error:
        "From about 7 April to mid-May 2010, RWS's Petten zuid series is stamped 5 to 9 minutes late, and more on 8 and 9 May (erratum `rws-petten-zuid-2010-may-clock`). The transect series beside it are on time.",
      response:
        "The values are kept as served, since the lag stays under 10 minutes apart from those two days.",
      evidence:
        "From 7 April to 6 May, `petten.meetraai3`, `meetraai6`, `meetraai7`, `meetraai17` and `meetraai18` read 6 to 7 minutes ahead of `petten.zuid`. Against IJmuiden Buitenhaven (`rws/ijmuiden.buitenhaven`), `petten.zuid`'s April lag is 47.5 minutes against a usual 43, while `petten.meetraai3`'s is 42.1, as usual, and Den Helder Marsdiep (`rws/denhelder.marsdiep`) agrees, so the lag is `petten.zuid`'s. On 20 April RWS serves three series at `petten.meetraai3`: `MeetApparaat` 10042 matches `petten.zuid`'s time, and 10081 and 10245 are 6 and 7 minutes ahead of it. The store holds 10081's there. GESLA's two RWS copies hold `petten.zuid`'s record.",
      reported: null,
      report: null,
      check: (store) =>
        runsLate(
          store,
          "rws/petten.zuid",
          "rws/petten.meetraai6",
          ["2010-04-12", "2010-05-01"],
          [4, 10],
        ),
    },
    {
      id: "rws-petten-foreshore",
      stations: [
        "rws/petten.meetraai7",
        "rws/petten.meetraai8",
        "gesla/petten_meetraai_07-pet-nld-rws",
        "gesla/petten_meetraai_08-pet-nld-rws",
      ],
      since: "1997-01-01",
      until: "2013-05-16",
      handling: "flagged",
      error:
        "RWS's Petten meetraai 07 and 08 series don't give the sea level through the tide. At low water they stop falling and hold well above the sea at the gauges beside them, as a sensor on the foreshore that the water leaves would.",
      response:
        "Both records are flagged `suspect` throughout, keeping RWS's own flag as `source_flag`. A reader of a sea level can't tell which of their values are one.",
      evidence:
        "Compared with `rws/petten.zuid` while it is below −0.5 m NAP: `petten.meetraai7` reads more than 0.3 m above it in 10 to 100% of those values in each year from 2001 to 2012, and `meetraai8` in about 100% from 2001 to 2004. In 2010 `meetraai7` goes no lower than −0.99 m NAP, with its commonest values at −0.66 to −0.71 m, while `petten.zuid` falls to −1.37 m. Over all heights, `meetraai7` is more than 0.3 m above in 4 to 52% of each year's values from 2001 to 2012. Both series also carry the transect series' clock faults and its autumn 2000 level fault (erratum `rws-petten-transects-2000`). The few values from before 2001 are flagged with the rest. GESLA's `meetraai 07` and `08` hold RWS's values at every time they share from 2000 to 2004, 54,798 and 55,394.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Read whole, since not every series reports on a span's first, middle and last days.
        for (const station of e.stations!) await allFlagged(store, e, station);
        for (const [station, year] of [
          ["rws/petten.meetraai7", 2005],
          ["rws/petten.meetraai8", 2003],
        ] as const) {
          const share = await aboveAtLowWater(store, station, `${year}-01-01`, `${year + 1}-01-01`);
          if (share < 0.5)
            throw new Error(
              `${station} stands above petten.zuid in ${(share * 100).toFixed(0)}% of ${year}'s low water`,
            );
        }
      },
    },
    {
      id: "rws-zuidwillemsvaart-sluis11-three-waters",
      stations: ["rws/zuidwillemsvaart.sluis11"],
      since: "1987-12-31",
      until: "2014-05-02",
      handling: "flagged",
      error:
        "RWS serves up to three water levels at once under the code `zuidwillemsvaart.sluis11`, about 28.6, 25.1 and 22.6 m NAP, and the record switches between them, mostly by the year.",
      response: TWO_WATERS_RESPONSE,
      evidence:
        "RWS's answer for 1 to 8 March 1999 holds three series with the same metadata (`MeetApparaat` 10042), with medians of 28.64, 25.10 and 22.58 m. The 28.6 m series runs to 2002 and the others to 2014. The store's record mostly follows 28.6 m in 1991, 1993 to 1995 and 2002, 22.6 m in 1996, 1997, 2003, 2007, 2009 and 2010, and 25.1 m in the other years.",
      reported: null,
      report: null,
      check: twoWaters({ "rws/zuidwillemsvaart.sluis11": [2005, 2007] }, 2),
    },
    {
      id: "rws-sluis15-zuidwillemsvaart-two-waters",
      stations: ["rws/sluis15.zuidwillemsvaart"],
      since: "1998-05-28",
      until: "2014-11-20",
      handling: "flagged",
      error:
        "RWS serves two water levels at once under the code `sluis15.zuidwillemsvaart`, about 33.6 and 31.8 m NAP, and the record switches between them by the year.",
      response: TWO_WATERS_RESPONSE,
      evidence:
        "RWS's answer for 1 to 8 March 2006 holds two series with the same metadata, with medians of 33.65 and 31.71 m, and the two share 137,550 times. The store's record follows 31.8 m in 2002, 2006 and 2012 and 33.6 m in the other years.",
      reported: null,
      report: null,
      check: twoWaters({ "rws/sluis15.zuidwillemsvaart": [2005, 2006] }, 1),
    },
    {
      id: "rws-wilhelminakanaal-two-waters",
      stations: ["rws/wilhelminakanaal.sluisiii", "rws/wilhelminakanaal.sluisiv"],
      since: "2003-06-30",
      until: "2014-05-02",
      handling: "flagged",
      error:
        "From 2003 to 2014, RWS serves two water levels at once under each of the codes `wilhelminakanaal.sluisiii`, about 7.7 and 12.6 m NAP, and `wilhelminakanaal.sluisiv`, about 15.0 and 12.6 m, and each record switches between them by the year.",
      response: TWO_WATERS_RESPONSE,
      evidence:
        "RWS's answers for 1 to 8 March 2008 hold two series with the same metadata at each, with medians of 7.75 and 12.61 m at sluis III and 14.99 and 12.60 m at sluis IV; each pair shares over 94,000 times. The 12.6 m water is the one between the two locks. The store's record follows 12.6 m at sluis III in 2005, 2006, 2012 and 2013, and at sluis IV in 2006, 2010, 2011, 2013 and 2014.",
      reported: null,
      report: null,
      check: twoWaters(
        {
          "rws/wilhelminakanaal.sluisiii": [2004, 2005],
          "rws/wilhelminakanaal.sluisiv": [2005, 2006],
        },
        2,
      ),
    },
    {
      id: "rws-wilhelminakanaal-sluisi-other-water",
      stations: ["rws/wilhelminakanaal.sluisi"],
      since: null,
      until: null,
      days: [
        ["2003-08-06", "2003-08-08"],
        ["2003-08-10", "2003-08-12"],
        ["2005-12-13", "2005-12-14"],
        ["2006-05-11", "2006-05-12"],
        ["2006-12-03", "2006-12-05"],
        ["2007-04-09", "2007-04-11"],
        ["2009-11-02", "2009-11-04"],
        ["2009-11-09", "2009-11-17"],
      ],
      handling: "flagged",
      error:
        "Where `wilhelminakanaal.sluisi`'s level of about 5.2 m NAP has gaps from 2003 to 2009, its record takes values of about 0.5 m from a second series under the same code.",
      response: "The days are flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "RWS serves a pressure sensor's series (`MeetApparaat` 155) beside the 10042 gauge's from 2003 to 2010, with medians of 0.53 and 5.18 m over 54,745 shared times. The 10042 gauge's level is the one the record holds before 2003 and after 2010. On these days the store holds 228 values below 3 m, and none from 2010 on.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        const rows = await store.levels(e.stations![0]!, e.since!, e.until!);
        const low = rows.filter((o) => o.level < 3);
        if (low.length < 200 || low.some((o) => o.flag < Flag.suspect))
          throw new Error(
            `sluis I holds ${low.length} values below 3 m, not 200 or more, all flagged`,
          );
      },
    },
    {
      id: "rws-westervoort-geul-2013-ijssel",
      stations: ["rws/westervoort.hondsbroekschepleij.geul"],
      since: "2013-06-12",
      until: "2014-01-01",
      handling: "flagged",
      error:
        "From June to December 2013, the record of `westervoort.hondsbroekschepleij.geul` follows the IJssel's level, as served under the same code, in place of the side channel's.",
      response: "The span is flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "RWS serves two series with the same metadata under the code from June to December 2013: one holds about 10.42 m NAP, as the record does from January 2014, and one follows the river, from 7.02 to 10.66 m with a median of 8.2 m, as `westervoort.hondsbroekschepleij.ijssel` does. The two part on 12 June as the river falls. The store's record follows the river.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await allFlagged(store, e, id);
        const during = await medianOf(store, id, e.since!, e.until!);
        const after = await medianOf(store, id, "2014-01-01", "2014-02-01");
        if (!(after - during > 1.5))
          throw new Error(
            `the geul's median is ${during} m in 2013 and ${after} m in January 2014`,
          );
      },
    },
    {
      id: "rws-eisdenmazenhove-2026-swap",
      stations: ["rws/eisdenmazenhove.maas", "rws/eisdenmazenhove.maesbempdergreend"],
      since: "2026-07-25",
      until: "2026-09-12",
      handling: "flagged",
      error:
        "From 25 July to 11 September 2026, RWS serves `eisdenmazenhove.maas` and `eisdenmazenhove.maesbempdergreend` each with the other's levels.",
      response:
        "Both records are flagged `suspect` over the span, whose first and last days also hold some levels from before and after the swap, keeping RWS's own flag as `source_flag`.",
      evidence:
        "Before and after, `eisdenmazenhove.maas` follows the Meuse, about 27 m NAP and restless, and `maesbempdergreend` holds a still water at about 29.0 to 29.1 m. Between, RWS's answers give `maas` two identical series of 6,861 values with a median of 28.98 m, on the line `maesbempdergreend` was on, and give `maesbempdergreend` the river, with a median of 27.06 m.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) await allFlagged(store, e, station);
        const [maas, greend] = await Promise.all(
          e.stations!.map((id) => medianOf(store, id, "2026-07-26", "2026-09-11")),
        );
        if (!(maas! > 28.8 && greend! < 27.5))
          throw new Error(`the Meuse reads ${maas} m and the Greend ${greend} m, not swapped`);
      },
    },
    {
      id: "rws-eemdijk-flow-meter",
      stations: ["rws/eemdijk"],
      since: "2021-01-17",
      until: "2024-09-30",
      handling: "corrected",
      error:
        "From January 2021 to September 2024, RWS serves a flow meter's values as water levels under `eemdijk`, beside the float gauge's.",
      response:
        "A flow meter's series ranks after every water level gauge's, and its values are flagged `suspect`, so the record reads the float gauge wherever it has a value. The times only the flow meter has keep its values.",
      evidence:
        "From January 2021 to September 2024, 90% of the float gauge's (`MeetApparaat` 10042) values lie between −0.62 and 0.14 m NAP, and 1 of its 176,358 below −1.5 or above 1.0 m. The flow meter's series (10086) holds 0.09 m at all 48,374 times of 2021 and then swings by meters, with 39,051 of its 176,844 values below −1.5 or above 1.0 m. The two share 176,182 times, and 662 have the flow meter's value alone.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const rows = await store.levels(e.stations![0]!, e.since!, e.until!);
        const kept = rows.filter((o) => o.flag < Flag.suspect).map((o) => o.level);
        const out = kept.filter((level) => Math.abs(level) > 1.5).length;
        if (kept.length < 160_000 || out > 20 || !(median(kept) < 0))
          throw new Error(
            `Eemdijk holds ${kept.length} unflagged of ${rows.length} levels, ${out} beyond 1.5 m, median ${median(kept)} m: not the float gauge's`,
          );
      },
    },
    {
      id: "rws-maastricht-sintpieter-float-high",
      stations: ["rws/maastricht.sintpieter"],
      since: "2016-01-01",
      until: "2020-12-15",
      handling: "flagged",
      error:
        "From 1 January 2016 to 14 December 2020, the float gauge's levels RWS serves for Maastricht Sint Pieter read about 11 cm high.",
      response:
        "1 January 2016 to 14 December 2020 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The levels are kept as served: the record reads the float gauge (`MeetApparaat` 10042), and the radar gauge (10244) where the float has none.",
      evidence:
        "The daily median of the float gauge less the radar gauge is 0 cm to 31 December 2015, 11 to 12 cm from 1 January 2016 to 14 December 2020, and 0 cm again from 15 December. Against `rws/maastricht.borgharen.julianakanaal`, on the same reach, the float gauge's yearly median difference is 12 to 13 cm from 2016 to 2020, and 1 to 5 cm in 2012 to 2015 and 2021 to 2023, where the radar gauge's is 1 to 3 cm in every year from 2016 to 2023. `rws/smeermaas.zuidwillemsvaart` shows the same step. The store holds the float gauge's value at all 529,320 times it has one.",
      reported: null,
      report: null,
      check: async (store, e) => {
        const id = e.stations![0]!;
        await allFlagged(store, e, id);
        const reference = "rws/maastricht.borgharen.julianakanaal";
        const during = await offsetFrom(store, id, reference, ["2018-01-01", "2019-01-01"]);
        const after = await offsetFrom(store, id, reference, ["2021-01-01", "2022-01-01"]);
        if (!(during - after > 0.07))
          throw new Error(
            `Sint Pieter stands ${during} m above Borgharen in 2018 and ${after} m in 2021`,
          );
      },
    },
    {
      id: "rws-tennesseehaven-hour-early",
      stations: ["rws/tennesseehaven", "gesla/tennesseehaven-ten-nld-rws"],
      since: "2005-12-31",
      until: "2022-12-31",
      handling: "flagged",
      error:
        "From the record's start at the end of 2005 to 30 December 2022, RWS's Tennesseehaven levels are stamped an hour early.",
      response:
        "31 December 2005 to 30 December 2022, whose last hour is on time, is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "In every year from 2006 to 2022 the values differ least from `rws/europahaven`, 4 km off, at a lag of 60 minutes, with a spread of 1.5 to 2.5 cm against 39 to 41 cm at none, and in 2023 and 2024 at none. Against `rws/hoekvanholland` they differ least at 60 minutes in every year from 2007 to 2022 too. RWS serves an hourly series (`MeetApparaat` 10244) beside the 10-minute one (10297) from 2010 to 2013 that fits Europahaven at no lag and the 10-minute one at 60 minutes. The change is at 23:00 UTC on 30 December 2022: the values to 22:50 match Europahaven's of an hour later, and those from 23:00 its values at the same time. GESLA's copy holds the same values at all the times they share from 2005 to 2022.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) {
          await allFlagged(store, e, station);
          await runsLate(
            store,
            station,
            "rws/europahaven",
            ["2011-05-01", "2011-06-01"],
            [-70, -50],
          );
        }
      },
    },
    {
      id: "rws-borndiep-three-series",
      stations: ["rws/borndiep", "gesla/borndiep-bor-nld-rws"],
      since: "2007-11-28",
      until: "2008-05-06",
      handling: "flagged",
      error:
        "RWS serves two or three separate level series at once under the code `borndiep`, with nothing to tell them apart, and their tides run up to an hour from each other. Read as one record, they jump by more than a meter between stamps.",
      response:
        "The whole record is flagged `suspect`, keeping RWS's own flag as `source_flag`: the store holds the series merged by time, and nothing says which of them, if any, is the gauge at the listed position.",
      evidence:
        "RWS's answer for 1 December 2007 holds three series of 144 values each, stamped at 1, 5 and 9 minutes past each 10, and its answer for 10 March 2008 two, at 6 and 8, all with the same metadata (`MeetApparaat` 10005, commissioned by `RIKZSBW`). Each stamp pattern keeps its own lag against Ameland Nes (`rws/ameland.nes`) month after month: about 13, 35 and 70 minutes ahead of it, so they differ among themselves by about 20 to 60 minutes. On 28 November 2007 values 2 minutes apart read −1.29 and −0.13 m NAP. GESLA's copy holds the same values at all 48,515 times they share over 150 of the span's days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) await allFlagged(store, e, station);
        const rows = await store.levels("rws/borndiep", "2007-12-01", "2007-12-02");
        const offsets = [...new Set(rows.map((o) => (o.time / MINUTE) % 10))].sort().join();
        if (offsets !== "1,5,9")
          throw new Error(
            `Borndiep's 1 December 2007 is stamped ${offsets} past each 10, not 1,5,9`,
          );
      },
    },
    {
      id: "rws-petten-meetraai6-1998-levels",
      stations: ["rws/petten.meetraai6", "gesla/petten_meetraai_06-pet-nld-rws"],
      since: "1998-01-04",
      until: "1998-01-20",
      handling: "flagged",
      error:
        "On 4, 5 and 19 January 1998, RWS's Petten meetraai 06 levels stand 1.1 to 1.7 m above the sea at the gauge beside it.",
      response:
        "4 to 19 January 1998 is flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "The series holds 7, 18 and 36 values on the three days and none between. Their median difference from `rws/petten.zuid` is 1.70, 1.35 and 1.10 m, where it is within 0.3 m on its other days from 1996 to 1999. GESLA's copy holds the same values at all 61 times.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) await allFlagged(store, e, station);
        const [rows, zuid] = await Promise.all([
          store.levels("rws/petten.meetraai6", e.since!, e.until!),
          store.levels("rws/petten.zuid", e.since!, e.until!),
        ]);
        const gaps = rows.flatMap((o) => {
          const level = levelAt(zuid, o.time);
          return level === null ? [] : [o.level - level];
        });
        if (!(median(gaps) > 0.9))
          throw new Error(
            `meetraai6 stands ${median(gaps).toFixed(2)} m above petten.zuid, not over 0.9`,
          );
      },
    },
    {
      id: "rws-petten-meetraai18-1999-value",
      stations: ["rws/petten.meetraai18", "gesla/petten_meetraai_18-pet-nld-rws"],
      since: "1999-11-05",
      until: "1999-11-06",
      handling: "flagged",
      error:
        "RWS's Petten meetraai 18 series holds one value on 5 November 1999, 8.99 m NAP, far above the sea.",
      response: "5 November 1999 is flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "It stands 9.4 m above `rws/petten.zuid` at that time, and is the series' only value before 2000. GESLA's copy holds it too.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) {
          const rows = await allFlagged(store, e, station);
          if (!rows.some((o) => o.level > 8.9))
            throw new Error(`${station} no longer holds the 8.99 m value`);
        }
      },
    },
    {
      id: "rws-petten-meetraai3-1998-clock",
      stations: ["rws/petten.meetraai3"],
      since: "1998-10-24",
      until: "1998-10-25",
      handling: "flagged",
      error: "On 24 October 1998, RWS's Petten meetraai 03 series is stamped about an hour late.",
      response: "24 October 1998 is flagged `suspect`, keeping RWS's own flag as `source_flag`.",
      evidence:
        "Its 138 values fit `rws/petten.zuid` at a lag of 59 minutes, with 2 cm RMS. `petten.meetraai7` reads 60 minutes late that day too (erratum `rws-petten-foreshore`). GESLA's `meetraai 03` has other values that day.",
      reported: null,
      report: null,
      check: async (store, e) => {
        await flaggedSpan(store, e);
        await runsLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          ["1998-10-24", "1998-10-25"],
          [55, 65],
        );
      },
    },
    {
      id: "rws-petten-meetraai16-2002-march-levels",
      stations: ["rws/petten.meetraai16", "gesla/petten_meetraai_16-pet-nld-rws"],
      since: "2002-03-09",
      until: "2002-03-20",
      handling: "flagged",
      error:
        "From the evening of 9 March to 19 March 2002, RWS's Petten meetraai 16 series doesn't give the sea level. It jumps to about 7 m NAP, holds 7.09 to 7.14 m for hours while the tide moves, and on 16 March runs up to 1.4 m from the sea beside it. QC's rules left 49 values above 6 m `good`.",
      response:
        "9 to 19 March 2002 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`, 25 to 500 m away. From 20:15 UTC on 9 March the series leaves it, reaching 7.07 m at 22:55. From 23:15 on 15 March to 10:55 on 16 March its values stand −1.40 to 1.09 m from it, and from 17 March to its last value of the run, at 08:35 on 19 March, they hold near 7.1 m. `petten.meetraai3`, `meetraai6` and `meetraai17` follow the sea over those days. The series next reports on 28 March, back on it. GESLA's copy holds the same values at all 265 times from 9 to 19 March, on all 6 days that have values.",
      reported: null,
      report: null,
      check: faultyRun(0.5, 100),
    },
    {
      id: "rws-petten-meetraai17-2009-spring-levels",
      stations: ["rws/petten.meetraai17", "gesla/petten_meetraai_17-pet-nld-rws"],
      since: "2009-03-21",
      until: "2009-05-01",
      handling: "flagged",
      error:
        "From 21 March to 30 April 2009, RWS's Petten meetraai 17 series scatters between −9.6 and 8.9 m NAP and doesn't give the sea level. QC's rules left 254 values above 4 m `good`.",
      response:
        "21 March to 30 April 2009 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "The series follows `rws/petten.zuid` within 10 cm until the evening of 21 March. Of its 1,190 values from 23 March on, 21 lie within 20 cm of it. `petten.meetraai3`, `meetraai6` and `meetraai16` follow the sea over the same weeks. The series has no values from May to 29 September, and follows the sea again from October. GESLA's copy holds the same values at all 1,385 times, on all 36 days that have values.",
      reported: null,
      report: null,
      check: faultyRun(1, 500),
    },
    {
      id: "rws-petten-meetraai18-2009-spring-levels",
      stations: ["rws/petten.meetraai18", "gesla/petten_meetraai_18-pet-nld-rws"],
      since: "2009-03-10",
      until: "2009-05-01",
      handling: "flagged",
      error:
        "From 10 March to 30 April 2009, RWS's Petten meetraai 18 series climbs away from the sea, jumps to as much as 6.25 m NAP on 15 to 17 March, and from 15 April reads about 10 m below it.",
      response:
        "10 March to 30 April 2009 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`. The daily median difference is within 8 cm to 9 March, then 13, 14, 16, 22 and 23 cm on 10 to 14 March, with the largest differences growing to 42 cm, then over 2 m on 16 and 17 March. The values from 15 to 30 April, which QC's rules already mark, stand 4 to 12 m below. The series has no values from May to 29 September. The day the climb starts is the first with a median over 10 cm, so it isn't sharp. GESLA's copy holds the same values at all 1,327 times, on all 19 days that have values.",
      reported: null,
      report: null,
      check: faultyRun(1, 400),
    },
    {
      id: "rws-petten-meetraai18-2003-may-levels",
      stations: ["rws/petten.meetraai18", "gesla/petten_meetraai_18-pet-nld-rws"],
      since: "2003-05-03",
      until: "2003-05-16",
      handling: "flagged",
      error:
        "From 3 to 15 May 2003, RWS's Petten meetraai 18 series climbs steadily away from the sea, by 15 May standing about 1.7 m above it.",
      response:
        "3 to 15 May 2003 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Daily median differences from `rws/petten.zuid` are within 2 cm in late April, 7 cm on 2 May, then 14 cm on 3 May and rising every day to 1.67 m on 15 May, the series' last value for weeks. All 1,711 values from 3 to 15 May were `good`. The day the climb starts is the first with a median over 10 cm, so it isn't sharp. GESLA's copy holds the same values at all 1,711 times, on all 13 days.",
      reported: null,
      report: null,
      check: faultyRun(1, 400),
    },
    {
      id: "rws-petten-meetraai16-2012-levels",
      stations: ["rws/petten.meetraai16", "gesla/petten_meetraai_16-pet-nld-rws"],
      since: "2012-02-18",
      until: "2012-05-01",
      handling: "flagged",
      error:
        "On 18 February 2012, RWS's Petten meetraai 16 series jumps about 3 m above the sea, to 3.68 m NAP, and sinks back over weeks, then runs above and below the sea until its values stop at the end of April.",
      response:
        "18 February to 30 April 2012 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`, which `petten.meetraai3` and `meetraai17` follow within 4 cm in 99% of the span. The jump starts at about 08:30 UTC on 18 February. Daily median differences are 2.4 m on 19 February, 42 cm on 1 March, −2 cm on 10 March, 26 cm on 14 March, −13 cm on 30 March and −30 cm on 27 April. The series has no values from May to October, and follows the sea again in November. GESLA's copy holds the same values at all 10,489 times, on all 73 days that have values.",
      reported: null,
      report: null,
      check: faultyRun(1, 500),
    },
    {
      id: "rws-petten-meetraai3-stray-days",
      stations: ["rws/petten.meetraai3"],
      days: [
        ["1999-02-16", "1999-02-18"],
        ["2001-03-05", "2001-03-06"],
        ["2009-02-21", "2009-02-23"],
        ["2013-03-21", "2013-03-22"],
      ],
      handling: "flagged",
      error:
        "On a few days RWS's Petten meetraai 03 series holds values, `good` by its flags and QC's, that the sea at the gauge beside it rules out: a flattened tide on 17 February 1999, 3.6 m NAP on 5 March 2001, −2.3 m on 21 and 22 February 2009 and −2.5 m on 21 March 2013.",
      response:
        "16 and 17 February 1999, 5 March 2001, 21 and 22 February 2009 and 21 March 2013 are flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`. From 23:05 UTC on 16 February 1999 to 22:55 on 17 February the series stays between 0.57 and 0.99 m while the sea runs from −0.29 to 1.83 m. On 5 March 2001, 21 values are above 1.8 m among values that follow the sea, 2 of them still `good`. On 21 and 22 February 2009, 39 values are over 50 cm from the sea, 37 of them `good`. At 05:25 on 21 March 2013 one value is 1.8 m below the sea. Whole days are flagged, since an entry's spans are days. GESLA's `meetraai 03` holds the same values wherever the two share a time on these days, and none of the odd ones: it has no values on 17 February 1999.",
      reported: null,
      report: null,
      check: strayDays,
    },
    {
      id: "rws-petten-meetraai3-2012-january-levels",
      stations: ["rws/petten.meetraai3", "gesla/petten_meetraai_03-pet-nld-rws"],
      since: "2012-01-17",
      until: "2012-01-18",
      handling: "flagged",
      error:
        "On 17 January 2012, RWS's Petten meetraai 03 series returns from a gap at 5.74 m NAP and takes over an hour to fall to the sea's level.",
      response:
        "17 January 2012 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "The series reads 5.74 m at 09:15 UTC, 4.51 m at 09:45, 1.43 m at 10:25 and 0.31 m at 10:35. `rws/petten.zuid` has no values until 10:45, where the two agree, and `petten.meetraai6`, `meetraai16` and `meetraai17` read below 1 m. GESLA's copy holds the same values at all 84 times of the day.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) {
          const rows = await allFlagged(store, e, station);
          if (!rows.some((o) => o.level > 5.5))
            throw new Error(`${station} no longer holds 5.74 m on 17 January 2012`);
        }
      },
    },
    {
      id: "rws-petten-meetraai6-1995-held",
      stations: ["rws/petten.meetraai6"],
      since: "1994-12-31",
      until: "1995-01-02",
      handling: "flagged",
      error:
        "On 31 December 1994 and 1 January 1995, RWS's Petten meetraai 06 series stops falling at about 1.57 m NAP while the sea goes on down, for hours at a time, up to 1.7 m above it.",
      response:
        "31 December 1994 and 1 January 1995 are flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`: 75 of the series' 140 values on the two days stand over 50 cm above it, all `good`, as around 09:00 UTC on 1 January, when the series reads 1.58 m and the sea 0.36 to 0.48 m. `petten.meetraai3` follows the sea. GESLA's `meetraai 06` holds other values then, which follow the sea.",
      reported: null,
      report: null,
      check: faultyRun(0.5, 50),
    },
    {
      id: "rws-petten-meetraai18-2005-value",
      stations: ["rws/petten.meetraai18", "gesla/petten_meetraai_18-pet-nld-rws"],
      since: "2005-04-04",
      until: "2005-04-05",
      handling: "flagged",
      error:
        "RWS's Petten meetraai 18 series holds one value on 4 April 2005, 1.97 m NAP, 1.7 m above the sea.",
      response:
        "4 April 2005 is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "At 15:25 UTC `rws/petten.zuid`, beside it, reads 0.26 m. It is the series' only value that day. GESLA's copy holds it too.",
      reported: null,
      report: null,
      check: faultyRun(1.5, 1),
    },
    {
      id: "rws-nieuwegein-doorslag-flow-meter",
      stations: ["rws/nieuwegein.doorslag"],
      since: "2021-05-11",
      until: "2024-09-30",
      handling: "flagged",
      error:
        "From 11 May 2021 to 29 September 2024, the only NAP levels RWS serves for Nieuwegein Doorslag come from a flow meter (`MeetApparaat` 10086, `Debietmeter - type FLOW2000`) and swing between about −4.2 and 4.1 m NAP, on water the float gauge there holds within centimeters of 0.58 m. The float gauge's values for those years are served only against a local reference plane (`Hoedanigheid` `PLAATSLR`).",
      response:
        "11 May 2021 to 29 September 2024 is flagged `suspect`. A stored value keeps RWS's own flag as `source_flag`, and one fetched from the flow meter has `suspect` there too, since the adapter maps the instrument to it. The float gauge's local-plane values aren't read.",
      evidence:
        "All 175,875 values the store holds in the span equal the flow meter's, 171,512 of them `good`, and the float gauge has no NAP value among them. The float gauge's `PLAATSLR` series has medians of 0.58 to 0.59 m in 2021 to 2024, with 98% of values between 0.50 and 0.70 m. At the 144,186 times the two share, they differ by a median of 77 cm. The float gauge's NAP series reads about the same as its local-plane series on either side of the span, with a median of 0.58 m in 2020 and 0.59 m in 2026, but the two never share a time.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) {
          const rows = await allFlagged(store, e, station);
          const far = rows.filter((o) => Math.abs(o.level - 0.58) > 0.5).length;
          if (far < rows.length / 3)
            throw new Error(
              `${far} of ${station}'s ${rows.length} values in the span are over 50 cm from 0.58 m`,
            );
        }
      },
    },
    {
      id: "rws-petten-meetraai6-low-water-floor",
      stations: ["rws/petten.meetraai6"],
      days: [
        ["2001-02-28", "2001-03-01"],
        ["2001-03-06", "2001-03-08"],
        ["2002-05-13", "2002-05-15"],
        ["2003-05-03", "2003-05-09"],
        ["2003-10-13", "2003-10-16"],
        ["2003-11-07", "2003-11-09"],
        ["2003-12-06", "2003-12-08"],
        ["2003-12-31", "2004-01-03"],
        ["2004-02-19", "2004-02-21"],
        ["2004-03-09", "2004-03-10"],
        ["2004-03-11", "2004-03-12"],
        ["2005-01-03", "2005-01-04"],
        ["2005-01-14", "2005-01-16"],
        ["2005-01-26", "2005-01-27"],
        ["2005-02-07", "2005-02-09"],
        ["2005-02-15", "2005-02-17"],
        ["2005-02-22", "2005-02-24"],
        ["2005-02-25", "2005-02-26"],
        ["2005-02-28", "2005-03-01"],
        ["2005-03-09", "2005-03-11"],
        ["2005-09-22", "2005-09-23"],
        ["2005-10-04", "2005-10-06"],
        ["2005-10-10", "2005-10-11"],
        ["2005-10-16", "2005-10-20"],
        ["2005-10-30", "2005-10-31"],
        ["2005-12-13", "2005-12-14"],
        ["2006-01-02", "2006-01-07"],
        ["2006-01-12", "2006-01-15"],
        ["2006-01-22", "2006-01-24"],
        ["2006-01-28", "2006-01-31"],
        ["2006-02-02", "2006-02-03"],
        ["2006-02-04", "2006-02-05"],
        ["2006-02-13", "2006-02-14"],
        ["2006-02-24", "2006-02-26"],
        ["2006-03-07", "2006-03-08"],
        ["2006-03-12", "2006-03-19"],
        ["2006-04-24", "2006-04-25"],
        ["2006-04-27", "2006-04-28"],
        ["2006-12-25", "2006-12-26"],
        ["2007-03-23", "2007-03-24"],
        ["2007-03-26", "2007-03-27"],
        ["2007-04-18", "2007-04-19"],
        ["2007-04-21", "2007-04-22"],
        ["2007-04-30", "2007-05-01"],
        ["2008-12-12", "2008-12-14"],
        ["2009-01-15", "2009-01-17"],
        ["2009-01-30", "2009-02-01"],
        ["2009-02-02", "2009-02-03"],
        ["2009-12-01", "2009-12-02"],
        ["2010-01-11", "2010-01-12"],
        ["2010-01-22", "2010-01-23"],
        ["2010-09-30", "2010-10-01"],
        ["2010-11-08", "2010-11-09"],
        ["2011-02-18", "2011-02-19"],
        ["2011-02-20", "2011-02-21"],
        ["2011-02-22", "2011-02-23"],
        ["2011-03-03", "2011-03-04"],
        ["2011-03-20", "2011-03-22"],
        ["2011-04-18", "2011-04-20"],
        ["2011-11-24", "2011-11-26"],
        ["2011-11-28", "2011-11-29"],
        ["2011-12-01", "2011-12-02"],
        ["2011-12-25", "2011-12-26"],
        ["2011-12-28", "2011-12-29"],
        ["2012-01-28", "2012-01-30"],
        ["2012-01-31", "2012-02-03"],
        ["2012-02-04", "2012-02-05"],
        ["2012-02-07", "2012-02-12"],
        ["2012-03-06", "2012-03-07"],
        ["2012-03-12", "2012-03-14"],
        ["2012-12-20", "2012-12-21"],
        ["2012-12-28", "2012-12-29"],
      ],
      handling: "flagged",
      error:
        "At some low waters from 2001 to 2012, RWS's Petten meetraai 06 series stops falling, or holds a level, while the sea at the gauge beside it goes on down, standing up to 1.6 m above it.",
      response:
        "Each day from 2001 to 2012 with a `good` value more than 50 cm above `rws/petten.zuid` while that is below −0.5 m NAP, outside other entries' spans, is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`, 25 to 500 m away: 125 days, in 72 runs, hold 1,409 such values. The days hold 16,049 `good` values, about 5% of the record's 307,742, most of them sound, since an entry's spans are days. Smaller differences at low water, as where the series stops near −0.9 m on a tide that goes lower, stay unflagged. GESLA's `meetraai 06` holds none of these values: it differs at all 140 of those times that the two share.",
      reported: null,
      report: null,
      check: lowWaterFloor(1300),
    },
    {
      id: "rws-petten-meetraai67-low-water-floor",
      stations: ["rws/petten.meetraai67"],
      days: [
        ["2011-10-14", "2011-10-16"],
        ["2011-10-24", "2011-10-26"],
        ["2012-01-28", "2012-01-30"],
        ["2012-01-31", "2012-02-01"],
        ["2012-04-05", "2012-04-06"],
      ],
      handling: "flagged",
      error:
        "At some low waters in 2011 and 2012, RWS's Petten meetraai 67 series holds a level while the sea at the gauge beside it goes on down, standing up to 1.4 m above it.",
      response:
        "Each day with a `good` value more than 50 cm above `rws/petten.zuid` while that is below −0.5 m NAP is flagged `suspect`, keeping RWS's own flag as `source_flag`. The times and levels are kept as served.",
      evidence:
        "Compared with `rws/petten.zuid`: 8 days, in 5 runs, hold 37 such values, among 907 `good` values on those days, most of them sound, since an entry's spans are days. GESLA's `meetraai 67` holds the same values at all 887 times of those days that the two share, and none of the 37.",
      reported: null,
      report: null,
      check: lowWaterFloor(30),
    },
    {
      id: "rws-2009-not-water-levels",
      stations: [
        "rws/alblasserdam",
        "rws/delden.sluis.schuif1",
        "rws/haringvlietbrug.1",
        "gesla/alblasserdam-alb-nld-rws",
        "gesla/haringvlietbrug_1-har-nld-rws",
      ],
      since: "2009-06-21",
      until: "2009-07-08",
      handling: "flagged",
      error:
        "From 21 June to 7 July 2009, the only series RWS serves as water level at Alblasserdam, Delden sluis schuif 1 and Haringvlietbrug 1 are a flow meter's (`MeetApparaat` 10086), a status contact's (10246) and a turbidity meter's (10068). Alblasserdam's swing between −12.1 and 12.7 m NAP, Delden's hold 1.00 m and Haringvlietbrug's run from 0.41 to 4.36 m. These are each record's only values.",
      response:
        "21 June to 7 July 2009 is flagged `suspect`. A stored value keeps RWS's own flag as `source_flag`, and one fetched from these instruments has `suspect` there too, since the adapter maps them to it.",
      evidence:
        "RWS names each series' instrument in its metadata: `Debietmeter - type FLOW2000`, `statuscontact` and `Troebelheidsmeter - Endress & Hauser type CUM151-R01`. All 2,200, 2,190 and 2,103 values the store holds equal them; 2,198 of Alblasserdam's and 2,090 of Haringvlietbrug's were `good`, and 1,834 of Alblasserdam's are beyond 4 m. GESLA's `alblasserdam` and `haringvlietbrug_1` hold the same values at all 2,200 and 2,103 times.",
      reported: null,
      report: null,
      check: async (store, e) => {
        for (const station of e.stations!) await allFlagged(store, e, station);
        const rows = await store.levels("rws/alblasserdam", e.since!, e.until!);
        if (!rows.some((o) => o.level > 10))
          throw new Error("Alblasserdam no longer holds a level above 10 m");
      },
    },
    {
      id: "rws-petten-transects-small-lags",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai16",
        "rws/petten.meetraai17",
        "gesla/petten_meetraai_03-pet-nld-rws",
        "gesla/petten_meetraai_06-pet-nld-rws",
        "gesla/petten_meetraai_16-pet-nld-rws",
        "gesla/petten_meetraai_17-pet-nld-rws",
      ],
      since: "2001-09-20",
      until: "2001-10-24",
      handling: "kept",
      error:
        "From 20 September to 23 October 2001, RWS's Petten transect series are stamped about 7 to 10 minutes late.",
      response:
        "The values are kept as served, since the lag is under the 10 minutes from which the store flags a Petten series (RWS README).",
      evidence:
        "Each day's lag against `rws/petten.zuid`, as in erratum `rws-petten-transects-2001-clock`. Every day stays under 10 minutes at `petten.meetraai3` (at most 9.9) and `meetraai6` (8.7); `meetraai17` reads 11 on 12 and 13 October alone. GESLA's copies hold the same values at every time they share on these days.",
      reported: null,
      report: null,
      check: async (store) => {
        for (const station of [
          "rws/petten.meetraai3",
          "rws/petten.meetraai6",
          "rws/petten.meetraai17",
        ])
          await runsLate(store, station, "rws/petten.zuid", ["2001-09-25", "2001-10-05"], [6, 10]);
      },
    },
    {
      id: "rws-petten-meetraai18-2002-october-lag",
      stations: ["rws/petten.meetraai18", "gesla/petten_meetraai_18-pet-nld-rws"],
      since: "2002-10-02",
      until: "2002-11-01",
      handling: "kept",
      error: "RWS's Petten meetraai 18 series is stamped about 8 minutes late in October 2002.",
      response:
        "The values are kept as served, since the lag is under the 10 minutes from which the store flags a Petten series (RWS README).",
      evidence:
        "Its lag against `rws/petten.zuid` over the month, while the other transect series run 10 to 12 minutes late (erratum `rws-petten-transects-2002-october-clock`). GESLA's copy holds the same values at all 3,539 times the two share from 23 September to 31 October, the entry's month among them.",
      reported: null,
      report: null,
      check: (store) =>
        runsLate(
          store,
          "rws/petten.meetraai18",
          "rws/petten.zuid",
          ["2002-10-02", "2002-11-01"],
          [6, 10],
        ),
    },
    {
      id: "rws-petten-zuid-2013-march-lag",
      stations: [
        "rws/petten.zuid",
        "rws/petten.meetraai3",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
        "gesla/petten_meetraai_03-pet-nld-rws",
      ],
      since: "2013-03-21",
      until: "2013-03-25",
      handling: "kept",
      error:
        "From 21 to 24 March 2013, RWS's Petten zuid and meetraai 03 series are stamped 6 to 9 minutes late against the other transect series.",
      response:
        "The values are kept as served, since the lag is under the 10 minutes from which the store flags a Petten series (RWS README).",
      evidence:
        "Each day's lag, as in erratum `rws-petten-zuid-2013-clock`. GESLA's copies hold the same values at every time they share on these days.",
      reported: null,
      report: null,
      check: async (store) => {
        for (const station of ["rws/petten.zuid", "rws/petten.meetraai3"])
          await runsLate(
            store,
            station,
            "rws/petten.meetraai16",
            ["2013-03-22", "2013-03-25"],
            [5, 10],
          );
      },
    },
    {
      id: "rws-petten-zuid-small-lags",
      stations: [
        "rws/petten.zuid",
        "gesla/petten_zuid-pet-nld-rws",
        "gesla/petten_zuid-pettzd-nld-rws_hist",
      ],
      days: [
        ["1987-12-27", "1988-04-19"],
        ["1989-08-21", "1989-11-28"],
        ["1990-09-12", "1990-10-06"],
        ["1990-12-17", "1991-01-19"],
        ["1996-03-29", "1996-05-04"],
        ["2000-04-22", "2000-06-24"],
        ["2002-04-24", "2002-06-26"],
        ["2002-09-06", "2002-10-02"],
      ],
      handling: "kept",
      error:
        "At times RWS's Petten zuid series runs 4 to about 11 minutes from its usual lag against the gauges at IJmuiden and Den Helder, early up to 1991 and late from 1996. Which clock or what water moved isn't certain.",
      response:
        "The values are kept as served. IJmuiden and Den Helder, 30 and 20 km off, have half-month windows that spread about 4 minutes either side, no run stays clearly past 10 minutes, and no series close by settles which clock moved.",
      evidence:
        "Half-month windows every 3 days from 1987 to 2013 against `rws/ijmuiden.buitenhaven` and `rws/denhelder.marsdiep`, where both put `petten.zuid` more than 3.5 minutes from its usual lag of 43 and −48 minutes in the same direction. The windows' spread is about 4 minutes either side, so a single window's value is no better than that. The furthest window both gauges agree on is about 11 minutes, in 2002. The transect series report in two of the runs: from 24 April to 25 June 2002 `meetraai6`, `16` and `17` read 4 to 5 minutes ahead of `petten.zuid` and `meetraai3` 4 behind it, and from 6 September to 1 October they read within 2 minutes of it, `meetraai3` apart. GESLA's two RWS copies hold the same values at every time they share on the runs' days.",
      reported: null,
      report: null,
      check: async (store, e) => {
        // Usual is 43 minutes, as in August 2000; the runs up to 1991 are early and the later ones late.
        const usual: [string, string] = ["2000-08-01", "2000-08-15"];
        await runsLate(store, "rws/petten.zuid", "rws/ijmuiden.buitenhaven", usual, [41, 45]);
        for (const [since, until] of e.days!)
          await runsLate(
            store,
            "rws/petten.zuid",
            "rws/ijmuiden.buitenhaven",
            [since, until],
            since < "1992" ? [33, 39] : [47, 54],
          );
      },
    },
    {
      id: "rws-petten-series-disagree",
      stations: ["rws/petten.meetraai3", "rws/petten.meetraai6"],
      since: "2010-04-07",
      until: "2013-05-16",
      handling: "kept",
      error:
        "RWS serves two or three series, from different instruments, at some Petten transect points, and their stamps run up to 15 minutes apart at times.",
      response:
        "The adapter keeps one value at each time, from the series it ranks first for the request, so a point's record can pass from one instrument to another.",
      evidence:
        "On 20 April 2010, `petten.meetraai3`'s `MeetApparaat` 10042 series keeps `petten.zuid`'s time while its 10081 and 10245 series are 6 and 7 minutes ahead of it, 5 cm apart in level at midnight, and the store holds 10081's. On 5 April 2013 its 10081 series is 15 minutes ahead of 10042. GESLA's `meetraai 03` holds other values than the store's in April 2010, so the entry leaves GESLA out.",
      reported: null,
      report: null,
      check: (store) =>
        runsLate(
          store,
          "rws/petten.meetraai3",
          "rws/petten.zuid",
          ["2010-04-12", "2010-05-01"],
          [-10, -4],
        ),
    },
  ],
  questions: [
    {
      id: "rws-several-waters-one-code",
      stations: [
        "rws/zuidwillemsvaart.sluis11",
        "rws/sluis15.zuidwillemsvaart",
        "rws/wilhelminakanaal.sluisi",
        "rws/wilhelminakanaal.sluisiii",
        "rws/wilhelminakanaal.sluisiv",
        "rws/westervoort.hondsbroekschepleij.geul",
        "rws/eisdenmazenhove.maas",
        "rws/eisdenmazenhove.maesbempdergreend",
      ],
      question:
        "Where a location code holds two or three series with the same metadata that stand meters apart, as at the locks of the Zuid-Willemsvaart and Wilhelminakanaal, which series is the location's, and what are the others? Are the levels of the two Eisden-Mazenhove locations from 25 July to 11 September 2026 swapped?",
      why: "Knowing each series' water would let the store read one throughout and clear the flags.",
      meanwhile: "The affected spans are flagged `suspect`.",
      asked: null,
      answer: null,
    },
    {
      id: "rws-sintpieter-tennesseehaven",
      stations: ["rws/maastricht.sintpieter", "rws/tennesseehaven"],
      question:
        "Did the float gauge at Maastricht Sint Pieter (`MeetApparaat` 10042) read about 11 cm high from 1 January 2016 to 14 December 2020, as the radar gauge (10244) and neighboring gauges suggest, and are Tennesseehaven's 10-minute levels (10297) from 2006 to 2022 stamped an hour early? Can either be corrected?",
      why: "A confirmation would let the store read corrected values and clear the flags.",
      meanwhile:
        "Both spans are flagged `suspect` (errata `rws-maastricht-sintpieter-float-high` and `rws-tennesseehaven-hour-early`).",
      asked: null,
      answer: null,
    },
    {
      id: "rws-local-reference-plane",
      stations: [
        "rws/malden.maaswaalkanaal.inlaatteersesluispolder",
        "rws/nijmegen.maaswaalkanaal.inlaatlandsweijer",
        "rws/nijmegen.maaswaalkanaal.inlaatweurt",
        "rws/nieuwegein.doorslag",
        "rws/ramspolkering.ketelmeer",
        "rws/shertogenbosch.poeldonk.aa",
        "rws/shertogenbosch.poeldonk.zuidwillemsvaart",
        "rws/werkendam.binnenkievitswaard",
        "rws/werkendam.happenhennip",
        "rws/werkendam.kleinezalm",
        "rws/werkendam.kooike",
        "rws/werkendam.middelstekievitswaard",
        "rws/werkendam.steenenmuur",
        "rws/werkendam.steurgat",
        "rws/werkendam.vogelenzang",
      ],
      question:
        "Up to 26 November 2025 these gauges' levels were served against the local reference plane (PLAATSLR), and from 28 October 2025 also against NAP, with the same values. Was the local plane equal to NAP for the whole of each PLAATSLR record? If not, what offset applied at which gauge, and from when to when? At Nieuwegein Doorslag, from May 2021 to September 2024 the NAP series is a flow meter's and the float gauge is served only against the local plane: is the local plane equal to NAP there, and can the float gauge's values be served against NAP? Harderwijk IJsselmeer (`harderwijk.ijsselmeer`), Laar (`laar`) and the Marker Wadden measuring post (`markerwadden.meetpaal`) have only local-plane series: what is each plane's height against NAP?",
      why: "The answer confirms the NAP reading of four gauges' older levels, and says whether the other local-plane records can be read as NAP, or with which offsets.",
      meanwhile:
        "The store reads the older levels as NAP at the four gauges where a neighboring NAP gauge agrees, and leaves the other local-plane records unread.",
      asked: null,
      answer: null,
    },
    {
      id: "rws-borndiep-instruments",
      stations: ["rws/borndiep"],
      question:
        "What are the two or three level series served together under `borndiep` from November 2007 to May 2008? Which instrument and position is each, and is any of them at the listed position?",
      why: "With a position and an identity for each series, the store could keep each apart and flag only what is wrong.",
      meanwhile: "The whole record is flagged `suspect` (erratum `rws-borndiep-three-series`).",
      asked: null,
      answer: null,
    },
    {
      id: "rws-petten-transect-sensors",
      stations: [
        "rws/petten.meetraai3",
        "rws/petten.meetraai6",
        "rws/petten.meetraai7",
        "rws/petten.meetraai8",
      ],
      question:
        "At what height does each Petten meetraai sensor stand, and over which dates, and what do its `MeetApparaat` codes 10042, 10081 and 10245 measure? Which of them gives the water level where a point has more than one series?",
      why: "Heights would say which values of meetraai 07 and 08 are sea level, and the instruments which series the store should read where RWS serves several.",
      meanwhile:
        "Meetraai 07 and 08 are flagged `suspect` throughout, and at each time the store reads one of a point's series.",
      asked: null,
      answer: null,
    },
  ],
  retired: [],
} satisfies ErrataFile;
