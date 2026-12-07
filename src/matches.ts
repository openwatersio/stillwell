import { createHash } from "node:crypto";
import { monthlyAgreement, SAME_GAUGE, type Hourly } from "./cross-check.ts";
import {
  measured,
  MIN_READINGS,
  readingLag,
  type MonthLag,
  type MonthSlot,
  type ReadingLag,
  type Readings,
  type SlotLag,
} from "./reading-lag.ts";
import { distanceKm as km, median } from "./stats.ts";
import { Flag, type Station, type StoredStation } from "./schema.ts";
import { comparable, isCopyOf, joinsNoGroup, NEAR_KM } from "./same-as.ts";
import { FILES } from "./store/files.ts";
import {
  isMissing,
  readHourly,
  readRows,
  scanObservationsBetween,
  writeTable,
} from "./store/parquet.ts";
import { matchesPath, seriesPath } from "./store/paths.ts";
import { epochWindow } from "./store/recent.ts";
import { readYears, usableHours } from "./store/years.ts";

/**
 * Pairs of stations compared by their hourly levels, for `linkGauges` to link
 * those that record one gauge (`sameByData`) whatever their names, and to
 * report links whose levels disagree. `compareStations` writes them to
 * `matches.parquet` once a month, and publish reads them.
 */

/** One compared pair, `a` < `b`. */
export interface DataMatch {
  a: string;
  b: string;
  /** The window compared, `[since, until)`, ISO times. */
  since: string;
  until: string;
  /** Months with `monthlyAgreement`'s 15 days of shared hours, in which `a` moves by `MIN_SPREAD_M`. */
  months: number;
  hours: number;
  /** Median of the months' RMS difference once each month's mean difference is removed, in meters. */
  rms_m: number;
  /** Hours to add to `b`'s times that agree best, from −`MAX_LAG_H` to `MAX_LAG_H`; 0 when none beats same-hour. */
  lag_h: number;
  /** `rms_m` at `lag_h`. */
  lag_rms_m: number;
  /**
   * For a pair `shiftedByData` finds, or a `linkedCopy`, its readings compared as they're stamped,
   * month by month (`readingLag` in `src/reading-lag.ts`): the months measured,
   * 0 where it was compared and none could be (`reading_unmeasured` says why).
   * Null or absent where the readings haven't been compared.
   */
  reading_months?: number | null;
  /** Why a compared pair has no month measured (`UNMEASURED`), and null otherwise. */
  reading_unmeasured?: Unmeasured | null;
  /**
   * Of the months measured, those `confirmsMonth` finds a clock offset in, the way most of
   * them find it (`oneDirection`), so `reading_lags` gives one offset.
   */
  reading_confirmed?: number | null;
  /**
   * Of the months measured, those whose readings are equal at the same times (`onTime`). Null
   * where the readings weren't compared, as in a row a build without the column wrote.
   */
  reading_on_time?: number | null;
  /**
   * Each slot of the coarser record's hour, by the minute it stamps there,
   * and its lag in minutes to add to `b`'s times: the lag most of the months
   * that confirm one agree on, and null where none does.
   */
  reading_lags?: SlotLag[] | null;
  /** The station whose minutes `reading_lags` gives, the coarser record, and null with it. */
  reading_slots_of?: string | null;
  /** The median, over the confirming months, of the share of their compared readings equal at their slots' lags. */
  reading_share?: number | null;
  /** The median, over the same months, of the share of the same readings equal at the same times. */
  reading_share_zero?: number | null;
}

/** Farthest apart two stations are compared, unless they're already linked. */
export const MATCH_KM = 10;
/** Months a pair needs before its levels decide anything. */
export const MIN_MONTHS = 6;
/** Meters: linked stations that usually differ by this much are likelier two gauges. */
export const DIFFER_M = 0.03;
/**
 * Meters: the standard deviation a month of `a` needs to count. Two gauges on
 * still water, a pool or a lake, agree within `SAME_GAUGE` without being one;
 * where the water moves 5 cm, 1 cm RMS is a correlation above 0.98.
 */
export const MIN_SPREAD_M = 0.05;
/** Hours either way a copy's clock is searched for an offset. */
export const MAX_LAG_H = 2;
/**
 * The latest overlapping years compared: a median over three years rides out a
 * stretch where a copy's processing differs for a few months.
 */
const MAX_YEARS = 3;
/** Days of usable hours a year needs of each station to be compared: 15, as a month needs (`monthlyAgreement`). */
const YEAR_HOURS = 360;
/** Station-years of hourly values kept in memory, about 70 kB each. */
const CACHE_YEARS = 8000;
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
/** The longest gap an hour's mean is taken across, so a series coarser than 15 minutes has none. */
const MEAN_GAP_MS = 15 * MINUTE_MS;

const enough = (m: DataMatch) => m.months >= MIN_MONTHS;
/** One gauge recorded twice. */
export const sameByData = (m: DataMatch) => enough(m) && m.rms_m < SAME_GAUGE;
/**
 * One record held twice: the same values hour for hour. `rms_m` is rounded to
 * 0.1 mm, and two instruments' readings don't round to zero, even on still
 * water.
 */
export const identicalByData = (m: DataMatch) => enough(m) && m.rms_m === 0;
/** One gauge recorded twice with one clock off by whole hours: a likely erratum, not a link. */
export const shiftedByData = (m: DataMatch) =>
  enough(m) && !sameByData(m) && m.lag_h !== 0 && m.lag_rms_m < SAME_GAUGE;
/** Two gauges, not one. */
export const differsByData = (m: DataMatch) =>
  enough(m) && m.rms_m >= DIFFER_M && !shiftedByData(m);

/** The share of a month's readings equal at a lag that confirms a clock offset: at least half. */
export const CONFIRM_SHARE = 0.5;
/** How much higher that share must be than the share equal at the same times, which still water raises at any lag. */
export const CONFIRM_MARGIN = 0.2;
/** A share in hundredths of a percent, as `matches.parquet` stores it, so a comparison isn't off by a float's last bit. */
const bp = (share: number) => Math.round(share * 1e4);
/**
 * A month of a pair whose readings confirm a clock offset: it was measured,
 * every slot the coarser record stamps readings in that month has a lag other
 * than zero, all of them the same way (`oneWay`), at which at least
 * `CONFIRM_SHARE` of the slot's own readings with a counterpart there are
 * equal, at least `CONFIRM_SHARE` of the compared readings of all slots are
 * equal at their slot's lag, and the share of the same readings equal at the
 * same times is at least `CONFIRM_MARGIN` lower. The margin is over the
 * slots together, as a slot can have no reading at the same time as the
 * other's, such as a 15-minute relay's :15 against a 6-minute gauge. One
 * record relays the other's readings at other times than it gives them. A lag
 * between two gauges' levels, such as a river's travel time, holds few equal
 * readings.
 */
export const confirmsMonth = (m: MonthLag) =>
  m.share !== null &&
  m.share_zero !== null &&
  oneWay(m.lags.map((l) => l.lag_min)) &&
  m.lags.every(({ share }) => share !== null && bp(share) >= bp(CONFIRM_SHARE)) &&
  bp(m.share) >= bp(CONFIRM_SHARE) &&
  bp(m.share) - bp(m.share_zero) >= bp(CONFIRM_MARGIN);

/**
 * Whether lags are an offset: each other than zero, and all the same way. The
 * way needn't be the hourly lag's, which a relay a fraction of an hour off
 * can give the other way, or as zero.
 */
export const oneWay = (lags: (number | null)[]) =>
  lags.length > 0 &&
  lags.every((l) => l !== null && l !== 0) &&
  new Set(lags.map((l) => Math.sign(l!))).size === 1;
/**
 * Whether a pair's readings move its clock the other way from its hourly
 * levels, as a relay a fraction of an hour off can agree best at a whole
 * hour the other way, so the readings are the ones to go by.
 */
export const againstHours = (m: { lag_h: number | null; reading_lags?: SlotLag[] | null }) =>
  !!m.lag_h &&
  !!m.reading_lags?.length &&
  Math.sign(m.reading_lags[0]!.lag_min) !== Math.sign(m.lag_h);
/** What a draft or a check's detail says where `againstHours` holds. */
export const AGAINST_HOURS =
  "The hourly levels and the readings move it different ways, as a clock a fraction of an hour off can agree best at a whole hour the other way, so the readings say which way it's off.";

/** A shift whose readings confirm it in at least `MIN_MONTHS` months, as many as the levels need to decide anything. */
export const confirmedShift = (m: DataMatch) =>
  shiftedByData(m) && (m.reading_confirmed ?? 0) >= MIN_MONTHS;

/**
 * Whether one of two linked stations copies the other's gauge (`isCopyOf`):
 * its readings are compared at any hourly lag, since a relay can stamp them
 * minutes off the original's, which hourly levels don't show.
 */
export const linkedCopy = (a: StoredStation, b: StoredStation) =>
  a.same_as.includes(b.id) && (isCopyOf(a, b) || isCopyOf(b, a));

/**
 * A measured month whose readings are equal at the same times: in each slot,
 * at least `MIN_READINGS` readings have a counterpart both at the slot's lag
 * and at the same time, at least `CONFIRM_SHARE` of them are equal at the
 * same time, and no fewer than at its lag. On still water most readings are
 * equal at any lag, so a clock an hour off can find nearly as many equal at
 * the same times, but a copy holds its readings equal at its own lag, so a
 * month counts only where no lag finds more. A slot with too few readings at
 * the same time as the other's, as a 15-minute relay's :15 against a
 * 6-minute gauge, shows nothing, so its months don't count, and a pair whose
 * slots never show it, or on water too still to tell the lags apart, may
 * never be decided on time.
 */
export const onTime = (m: MonthLag) =>
  m.share !== null &&
  m.share_zero !== null &&
  m.lags.every(
    ({ paired: p }) =>
      p !== null &&
      p.n >= MIN_READINGS &&
      bp(p.share_zero) >= bp(CONFIRM_SHARE) &&
      bp(p.share) <= bp(p.share_zero),
  );

/**
 * For each station that copies a gauge it's linked to (`isCopyOf`), one that
 * doesn't copy a station the copy copies too, whether it relays the
 * gauge's readings at other times than the gauge gives them, by their pairs
 * in `matches`. True where a pair's readings confirm an offset in
 * `MIN_MONTHS` months. False only where every such pair has a row whose
 * readings were measured in `MIN_MONTHS` months and are equal at the same
 * times in each of them (`onTime`), so no confirmation alone takes a station
 * out. Absent otherwise: a pair with no row, one whose readings weren't
 * compared (`reading_on_time` null, as in a row a build without the column
 * wrote), or one measured too little, confirmed in too few months or with
 * months neither way. A pair's months are those of its whole window, so a
 * relay that stops being offset stays one while its window holds a month it
 * was, and longer where its months can't be found on time (`onTime`). Against another copy of the same gauge, such as a redistributor's
 * record of the gauge a relay copies, a copy shows the relay's clock, not its
 * own, so it isn't judged there. A gauge that copies another station, as a
 * USGS gauge that serves a CRMS station's readings, still gives its own
 * readings its own clock, so its relay is judged against it.
 */
export function relaysOffset(stations: Station[], matches: DataMatch[]): Map<string, boolean> {
  const byId = new Map(stations.map((s) => [s.id, s]));
  const rows = new Map(matches.map((m) => [`${m.a} ${m.b}`, m]));
  const linked = (s: Station) => s.same_as.flatMap((id) => byId.get(id) ?? []);
  // Another copy of a station the copy copies too, as GESLA's record of a gauge against its relay.
  const sibling = (copy: Station, o: Station) =>
    linked(o).some((x) => isCopyOf(o, x) && isCopyOf(copy, x));
  const decided = (m: DataMatch | undefined): m is DataMatch =>
    m !== undefined && m.reading_months != null && m.reading_on_time != null;
  const out = new Map<string, boolean>();
  for (const copy of stations) {
    const of = linked(copy)
      .filter((o) => isCopyOf(copy, o) && !sibling(copy, o))
      .map((o) => rows.get(`${copy.id} ${o.id}`) ?? rows.get(`${o.id} ${copy.id}`));
    if (!of.length) continue;
    if (of.some((m) => decided(m) && (m.reading_confirmed ?? 0) >= MIN_MONTHS))
      out.set(copy.id, true);
    else if (
      of.every(
        (m) =>
          decided(m) &&
          (m.reading_months ?? 0) >= MIN_MONTHS &&
          m.reading_on_time === m.reading_months,
      )
    )
      out.set(copy.id, false);
  }
  return out;
}

/** Why a pair whose readings were compared has no month measured, by `reading_unmeasured`. */
export const UNMEASURED = {
  hourly_means: "one record holds hourly means, which equal no reading",
  too_few_readings: `no month has ${MIN_READINGS} readings shared at a lag in every slot of the hour and at the same times`,
} as const;
export type Unmeasured = keyof typeof UNMEASURED;

/**
 * The months of `confirming` whose offset is the way most of them are, a tie
 * going to the negative way, as a tie between a lag and its opposite does
 * within a month. Each month is one way (`oneWay`), but a relay's offset can
 * turn from month to month, and a row's lags are one offset, so a month the
 * other way counts for neither.
 */
export function oneDirection(confirming: MonthLag[]): MonthLag[] {
  const way = (m: MonthLag) => Math.sign(m.lags[0]!.lag_min!);
  const late = confirming.filter((m) => way(m) > 0);
  return late.length > confirming.length - late.length
    ? late
    : confirming.filter((m) => way(m) < 0);
}

/**
 * Each slot in `months`, which confirm an offset the same way, and the lag most of them
 * give it, by slot. A tie goes to the lag nearer zero, and between a lag and
 * its opposite to the negative one, as within a month. A slot is named by the
 * minute the most of its readings are stamped at in the months that give it
 * that lag, so a lag is never given at a minute it wasn't measured at.
 */
function slotLags(months: MonthLag[]): SlotLag[] {
  const bins = new Map<number, MonthSlot[]>();
  for (const { lags } of months)
    for (const l of lags) bins.set(l.bin, [...(bins.get(l.bin) ?? []), l]);
  return [...bins]
    .map(([, slots]) => {
      const lag_min = mostOf(
        slots.map((l) => [l.lag_min!, 1]),
        (x, y) => Math.abs(x) - Math.abs(y) || x - y,
      );
      const at = slots.filter((l) => l.lag_min === lag_min);
      return {
        slot_min: mostOf(
          at.map((l) => [l.slot_min, l.count]),
          (x, y) => x - y,
        ),
        lag_min,
      };
    })
    .sort((x, y) => x.slot_min - y.slot_min);
}

/** The key with the most weight among `pairs` of a key and a weight, `tie` ordering keys of equal weight. */
function mostOf(pairs: [number, number][], tie: (x: number, y: number) => number): number {
  const sums = new Map<number, number>();
  for (const [k, w] of pairs) sums.set(k, (sums.get(k) ?? 0) + w);
  return [...sums].sort((x, y) => y[1] - x[1] || tie(x[0], y[0]))[0]![0];
}

/**
 * The `reading_*` columns of the pair `a`, `b` from its readings
 * compared: the months measured, those equal at the same times, and over
 * those that confirm an offset the way most do (`oneDirection`) each slot's
 * lag most of them agree on, by the coarser record's minutes, and the median
 * shares.
 */
export function readingColumns(result: ReadingLag, pair: { a: string; b: string }) {
  const months = result.months.filter(measured);
  if (!months.length) return unmeasuredColumns("too_few_readings");
  const confirming = oneDirection(months.filter(confirmsMonth));
  const share = (xs: number[]) => (xs.length ? round(median(xs)) : null);
  return {
    reading_months: months.length,
    reading_unmeasured: null,
    reading_confirmed: confirming.length,
    reading_on_time: months.filter(onTime).length,
    reading_lags: confirming.length ? slotLags(confirming) : null,
    reading_slots_of: confirming.length ? pair[result.by] : null,
    reading_share: share(confirming.map((m) => m.share!)),
    reading_share_zero: share(confirming.map((m) => m.share_zero!)),
  };
}

/** The `reading_*` columns of a pair whose readings were compared and couldn't be measured, for `why`. */
export const unmeasuredColumns = (why: Unmeasured) => ({
  reading_months: 0,
  reading_unmeasured: why,
  reading_confirmed: null,
  reading_on_time: null,
  reading_lags: null,
  reading_slots_of: null,
  reading_share: null,
  reading_share_zero: null,
});

/** A row's `reading_*` columns, null where it has none. */
export const readingsOf = (m: DataMatch) => ({
  reading_months: m.reading_months ?? null,
  reading_unmeasured: m.reading_unmeasured ?? null,
  reading_confirmed: m.reading_confirmed ?? null,
  reading_on_time: m.reading_on_time ?? null,
  reading_lags: m.reading_lags ?? null,
  reading_slots_of: m.reading_slots_of ?? null,
  reading_share: m.reading_share ?? null,
  reading_share_zero: m.reading_share_zero ?? null,
});

/**
 * `reading_lags` in words, as minutes to add to `b`'s times: one lag where
 * every slot shares it, such as "-60 min", or each slot's by the minute `of`,
 * the coarser record, stamps it at, such as "-105 min for x/a's readings at
 * :00 and -120 min for those at :30".
 */
export function lagsText(lags: SlotLag[], of: string): string {
  if (new Set(lags.map((l) => l.lag_min)).size === 1) return `${lags[0]!.lag_min} min`;
  const each = lags.map(
    ({ slot_min, lag_min }, i) =>
      `${lag_min} min for ${i ? "those" : `${of}'s readings`} at :${String(slot_min).padStart(2, "0")}`,
  );
  return `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
}

const hasLevels = (s: StoredStation) =>
  s.products.includes("levels") && s.first !== null && s.last !== null;

/**
 * Last month's rows of `links.parquet` or `matches.parquet`,
 * less those naming a station left out by decision: one withheld (`shown` is
 * false), or one in `stations` that joins no group (`joinsNoGroup`), such as a
 * GESLA record `isDropped` finds. Neither run reads such a station again, so
 * nothing else takes its rows away. A station listed without levels for any
 * other reason, or missing from `stations`, as a list that can't be read
 * leaves it, keeps its rows.
 */
export function withoutGone<T extends { a: string; b: string }>(
  rows: T[],
  stations: StoredStation[],
  shown: (id: string) => boolean,
): T[] {
  const gone = new Set(stations.filter(joinsNoGroup).map((s) => s.id));
  const kept = (id: string) => shown(id) && !gone.has(id);
  return rows.filter((r) => kept(r.a) && kept(r.b));
}

/**
 * The pairs to compare, `a` < `b`, nearest first: every pair within `MATCH_KM` that
 * `linkGauges` could join by data (`comparable`); every pair of one source within
 * `NEAR_KM`, which it joins only where the source holds one record twice
 * (`identicalByData`); every linked pair, at any distance, so links whose levels
 * disagree are found; and every `declared` pair, each an ID names more than
 * `ID_KM` apart, which only their levels can vouch for. Each with records
 * that overlap.
 */
export function pairsToCompare(
  stations: StoredStation[],
  radius = MATCH_KM,
  declared: [string, string][] = [],
): [StoredStation, StoredStation][] {
  const located = stations
    .filter((s) => hasLevels(s) && Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .sort((a, b) => a.lat - b.lat);
  const overlap = (a: StoredStation, b: StoredStation) =>
    Date.parse(a.first!) < Date.parse(b.last!) && Date.parse(b.first!) < Date.parse(a.last!);
  const pairs = new Map<string, [StoredStation, StoredStation]>();
  const add = (a: StoredStation, b: StoredStation) => {
    const [x, y] = a.id < b.id ? [a, b] : [b, a];
    if (a.id !== b.id && overlap(a, b)) pairs.set(`${x.id} ${y.id}`, [x, y]);
  };
  const window = radius / 111;
  for (let i = 0; i < located.length; i++) {
    const a = located[i]!;
    for (let j = i + 1; j < located.length && located[j]!.lat - a.lat <= window; j++) {
      const b = located[j]!;
      const d = km(a, b);
      if (d <= radius && (comparable(a, b) || (a.source === b.source && d <= NEAR_KM))) add(a, b);
    }
  }
  const byId = new Map(stations.filter(hasLevels).map((s) => [s.id, s]));
  for (const a of byId.values())
    for (const id of a.same_as) {
      const b = byId.get(id);
      if (b) add(a, b);
    }
  for (const [x, y] of declared) {
    const [a, b] = [byId.get(x), byId.get(y)];
    if (a && b) add(a, b);
  }
  // Neighbors in turn, so the station-years they share are still cached.
  return [...pairs.values()].sort(([a], [b]) => a.lat - b.lat || a.lon - b.lon);
}

/**
 * A series' mean over each UTC hour, by hour since 1970, from its values in
 * time order: the trapezoid mean from the value nearest the hour to the value
 * nearest the next, each within a minute of it, with no gap over `MEAN_GAP_MS`
 * between them.
 */
export function hourMeans(times: number[], levels: number[]): Map<number, number> {
  /** The index of the value nearest each hour. */
  const ends = new Map<number, number>();
  const off = (i: number, hour: number) => Math.abs(times[i]! - hour * HOUR_MS);
  for (let i = 0; i < times.length; i++) {
    const hour = Math.round(times[i]! / HOUR_MS);
    const best = ends.get(hour);
    if (off(i, hour) <= MINUTE_MS && (best === undefined || off(i, hour) < off(best, hour)))
      ends.set(hour, i);
  }
  const out = new Map<number, number>();
  for (const [hour, from] of ends) {
    const to = ends.get(hour + 1);
    if (to === undefined) continue;
    let [area, i] = [0, from + 1];
    for (; i <= to && times[i]! - times[i - 1]! <= MEAN_GAP_MS; i++)
      area += ((levels[i]! + levels[i - 1]!) / 2) * (times[i]! - times[i - 1]!);
    if (i > to) out.set(hour, area / (times[to]! - times[from]!));
  }
  return out;
}

/** The values stamped within a minute of half past, by the hour since 1970 they're in the middle of. */
export function midHour(times: number[], levels: number[]): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < times.length; i++) {
    const hour = Math.floor(times[i]! / HOUR_MS);
    if (Math.abs(times[i]! - (hour + 0.5) * HOUR_MS) <= MINUTE_MS) out.set(hour, levels[i]!);
  }
  return out;
}

/**
 * A year file's good or preliminary levels from `since` to before `until`, its
 * epoch's span, as `read` takes them by hour, for a pair with hourly means; null
 * when the file is missing, empty when it holds no such value.
 */
async function readByHour(
  path: string,
  year: number,
  [since, until]: [number, number],
  read: typeof hourMeans,
): Promise<Map<number, number> | null> {
  const [times, levels]: [number[], number[]] = [[], []];
  const count = await scanObservationsBetween(
    path,
    Date.UTC(year, 0, 1),
    Date.UTC(year + 1, 0, 1),
    (time, level, flag) => {
      const usable = flag === Flag.good || flag === Flag.preliminary;
      if (usable && time >= since && time < until && Number.isFinite(level)) {
        times.push(time);
        levels.push(level);
      }
    },
  );
  // A written year file always has values, so none read is a missing one.
  return count ? read(times, levels) : null;
}

/**
 * Two series' agreement month by month at each lag from −`MAX_LAG_H` to
 * `MAX_LAG_H` hours, or null under `MIN_MONTHS` same-hour months. A lag
 * other than 0 is kept only where it beats same-hour by half, so noise
 * doesn't pick one.
 */
export function compare(
  a: Hourly,
  b: Hourly,
): Pick<DataMatch, "months" | "hours" | "rms_m" | "lag_h" | "lag_rms_m"> | null {
  const at = (lag: number) =>
    monthlyAgreement(a, { start: b.start + lag, levels: b.levels }).filter(
      (m) => m.spread >= MIN_SPREAD_M,
    );
  const same = at(0);
  if (same.length < MIN_MONTHS) return null;
  const rms_m = round(median(same.map((m) => m.rms)));
  let [lag_h, lag_rms_m] = [0, rms_m];
  for (let lag = -MAX_LAG_H; lag <= MAX_LAG_H; lag++) {
    const months = lag === 0 ? [] : at(lag);
    if (months.length < MIN_MONTHS) continue;
    const rms = round(median(months.map((m) => m.rms)));
    if (rms < lag_rms_m && rms < rms_m / 2) [lag_h, lag_rms_m] = [lag, rms];
  }
  const hours = same.reduce((sum, m) => sum + m.hours, 0);
  return { months: same.length, hours, rms_m, lag_h, lag_rms_m };
}

/**
 * The years of both stations' records in which both have `YEAR_HOURS`, latest first, by
 * `hours` (`<id> <year>` to the hours counted in its files, every epoch together).
 */
export function yearsToCompare(
  a: StoredStation,
  b: StoredStation,
  hours: Map<string, number>,
): number[] {
  const has = (s: StoredStation, y: number) => (hours.get(`${s.id} ${y}`) ?? 0) >= YEAR_HOURS;
  const years = [];
  const from = Math.max(Date.parse(a.first!), Date.parse(b.first!));
  const to = Math.min(Date.parse(a.last!), Date.parse(b.last!));
  for (let y = new Date(to).getUTCFullYear(); y >= new Date(from).getUTCFullYear(); y--)
    if (has(a, y) && has(b, y)) years.push(y);
  return years;
}

/**
 * Whether too many pairs stopped agreeing in one run to be gauges: at least 20,
 * and more than 5% of those that agreed. Many at once is likelier a source's
 * change, such as values flagged or stamped off the hour.
 */
export function tooManyStopped(stopped: number, agreed: number): boolean {
  return stopped >= 20 && stopped > agreed * 0.05;
}

/**
 * Compares every pair `pairsToCompare` finds, `concurrency` at a time, over
 * the latest `MAX_YEARS` years in which both stations have `YEAR_HOURS` of
 * good or preliminary values, giving up after `MAX_YEARS` years read that
 * don't. Series are compared by their values on the hour, or, where
 * `meansOf` says one holds hourly means stamped mid-hour, by those and the
 * other's mean over each hour (`hourMeans`). A `previous` row the run doesn't replace
 * is kept unless its pair's levels were read and no longer compare (under
 * `MIN_MONTHS` usable months), or its stations are listed but no longer a
 * pair: a missing list, bounds, inventory or level file, an inventory with
 * no year in common or short of the last year the row compared, a rewrite in progress (marked in the inventory) or a
 * failed read (`failed`) takes no row away.
 */
export async function compareStations(
  store: string,
  stations: StoredStation[],
  concurrency: number,
  previous: DataMatch[] = [],
  meansOf: (station: StoredStation) => boolean = () => false,
  declared: [string, string][] = [],
  readings: typeof readReadings = readReadings,
): Promise<{ rows: DataMatch[]; failed: number; pairs: number }> {
  const pairs = pairsToCompare(stations, MATCH_KM, declared);
  // Hours of any flag, and the most of them that can be good or preliminary (`usableHours`).
  const [hours, usable] = [new Map<string, number>(), new Map<string, number>()];
  const epochs = new Map<string, number[]>();
  const marked = new Set<string>();
  const epochsOf = new Map(stations.map((s) => [s.id, s.epochs]));
  /** Sources with an inventory. */
  const listed = new Set<string>();
  /** Sources whose inventory couldn't be read: their pairs keep last month's rows, as failed reads. */
  const unread = new Set<string>();
  for (const source of new Set(pairs.flatMap(([a, b]) => [a.source, b.source]))) {
    let rows: Awaited<ReturnType<typeof readYears>>;
    try {
      rows = await readYears(store, source);
    } catch (e) {
      console.error(`${store}: ${source}'s inventory: ${(e as Error).message}`);
      unread.add(source);
      continue;
    }
    if (rows) listed.add(source);
    for (const r of rows?.values() ?? [])
      if (r.year === null) marked.add(r.id);
      // Hours in a held epoch, or one the list doesn't have, aren't read, so they choose no year.
      else if (r.hours && epochWindow(epochsOf.get(r.id) ?? [], r.epoch ?? 1)) {
        const key = `${r.id} ${r.year}`;
        hours.set(key, (hours.get(key) ?? 0) + r.hours);
        usable.set(key, (usable.get(key) ?? 0) + usableHours(r));
        epochs.set(key, [...(epochs.get(key) ?? []), r.epoch ?? 1]);
      }
  }
  const cache = new Map<string, Promise<Float64Array | null>>();
  const yearStart = (y: number) => Date.UTC(y, 0, 1) / HOUR_MS;
  /**
   * A station-year's hourly levels from its first hour, NaN where missing,
   * every listed epoch's file together within the epoch's span; null when a
   * file the inventory lists is gone.
   */
  const year = (s: StoredStation, y: number, means: boolean) => {
    const how = !means ? "hour" : meansOf(s) ? "mid" : "mean";
    const key = `${s.id} ${y} ${how}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = (async () => {
        const out = new Float64Array(yearStart(y + 1) - yearStart(y)).fill(NaN);
        for (const epoch of epochs.get(`${s.id} ${y}`) ?? []) {
          const window = epochWindow(s.epochs, epoch);
          if (!window) continue;
          const path = seriesPath(store, "levels", s.source, s.source_id, y, epoch);
          let hourly: Map<number, number> | null;
          try {
            hourly =
              how === "hour"
                ? await readHourly(path)
                : await readByHour(path, y, window, how === "mid" ? midHour : hourMeans);
          } catch (error) {
            // The inventory can lag a rewrite that removed the file.
            if (isMissing(error)) return null;
            throw error;
          }
          if (!hourly) return null;
          const [from, to] = [
            Math.max(yearStart(y), window[0] / HOUR_MS),
            Math.min(yearStart(y + 1), window[1] / HOUR_MS),
          ];
          for (const [h, v] of hourly) if (h >= from && h < to) out[h - yearStart(y)] = v;
        }
        return out;
      })();
      // A failed read isn't kept, so the next pair tries again.
      hit.catch(() => cache.delete(key));
      cache.set(key, hit);
      if (cache.size > CACHE_YEARS) cache.delete(cache.keys().next().value!);
    }
    return hit;
  };
  /** A station's levels over `years`, or null when a file is gone. */
  const series = async (
    s: StoredStation,
    years: number[],
    means: boolean,
  ): Promise<Hourly | null> => {
    const start = yearStart(Math.min(...years));
    const levels = new Float64Array(yearStart(Math.max(...years) + 1) - start).fill(NaN);
    for (const y of years) {
      const values = await year(s, y, means);
      if (!values) return null;
      levels.set(values, yearStart(y) - start);
    }
    return { start, levels };
  };

  /**
   * The latest `MAX_YEARS` of `years` in which both have `YEAR_HOURS` of values to compare,
   * latest first, or null when a file is gone. The inventory counts values, so only these
   * show how many hours are usable. It gives up after `MAX_YEARS` years without enough, so
   * a series the counts overstate, such as one stamped off the hour, isn't read whole.
   */
  const comparedYears = async (a: StoredStation, b: StoredStation, years: number[]) => {
    const enoughIn = (levels: Float64Array) =>
      levels.reduce((n, v) => n + (Number.isNaN(v) ? 0 : 1), 0) >= YEAR_HOURS;
    const out: number[] = [];
    let short = 0;
    for (const y of years) {
      const means = meansOf(a) || meansOf(b);
      const [x, z] = [await year(a, y, means), await year(b, y, means)];
      if (!x || !z) return null;
      if (enoughIn(x) && enoughIn(z)) out.push(y);
      else short++;
      if (out.length === MAX_YEARS || short === MAX_YEARS) break;
    }
    return out;
  };

  const before = new Map(previous.map((r) => [`${r.a} ${r.b}`, r]));
  const yearsOf = (r: DataMatch) => {
    const out = [];
    for (let y = new Date(r.since).getUTCFullYear(); y < new Date(r.until).getUTCFullYear(); y++)
      out.push(y);
    return out;
  };
  const fresh = new Map<string, DataMatch>();
  const keep = new Set<string>();
  let [next, failed, done] = [0, 0, 0];
  const worker = async () => {
    while (next < pairs.length) {
      const [a, b] = pairs[next++]!;
      const key = `${a.id} ${b.id}`;
      if (++done % 1000 === 0) console.error(`compared ${done} of ${pairs.length} pairs`);
      if (unread.has(a.source) || unread.has(b.source)) {
        keep.add(key);
        failed++;
        continue;
      }
      if (marked.has(a.id) || marked.has(b.id)) {
        keep.add(key);
        continue;
      }
      if (!listed.has(a.source) || !listed.has(b.source)) {
        keep.add(key);
        continue;
      }
      // By hours of any flag, so a year since flagged is not one the inventory lost.
      const held = yearsToCompare(a, b, hours);
      // Records that overlap with no year in common, or a year last month's window had gone
      // from within this one's: an inventory short of rows.
      const last = before.get(key);
      const from = Math.min(...held.slice(0, MAX_YEARS));
      const lost = last && yearsOf(last).some((y) => y >= from && !held.includes(y));
      // The window's last year was compared, so one gone from the inventories keeps the row even
      // when it's older than `from`, unless a later year compares.
      const newest = last && yearsOf(last).at(-1)!;
      const gone = newest !== undefined && !held.includes(newest);
      if (!held.length || lost) {
        keep.add(key);
        continue;
      }
      try {
        let candidates = yearsToCompare(a, b, usable);
        // Where no year can have enough, the latest are still read, so the row goes on their values.
        if (!candidates.length) candidates = held.slice(0, MAX_YEARS);
        const years = await comparedYears(a, b, candidates);
        if (years && gone && !years.some((y) => y > newest!)) {
          keep.add(key);
          continue;
        }
        // No year has enough: read, and nothing left to compare.
        if (years && !years.length) continue;
        const means = meansOf(a) || meansOf(b);
        const [x, y] = years
          ? [await series(a, years, means), await series(b, years, means)]
          : [null, null];
        if (!years || !x || !y) {
          keep.add(key);
          continue;
        }
        const m = compare(x, y);
        if (!m) {
          if (gone) keep.add(key);
          continue;
        }
        const [since, until] = [
          Date.UTC(Math.min(...years), 0, 1),
          Date.UTC(Math.max(...years) + 1, 0, 1),
        ];
        const row: DataMatch = {
          a: a.id,
          b: b.id,
          since: new Date(since).toISOString(),
          until: new Date(until).toISOString(),
          ...m,
        };
        // A shift by whole hours, or a copy's clock, is tested on the readings as they're stamped, over the same years.
        if (!shiftedByData(row) && !linkedCopy(a, b)) fresh.set(key, row);
        // Hourly means aren't readings: they equal no reading within the tolerance at any lag.
        else if (means) fresh.set(key, { ...row, ...unmeasuredColumns("hourly_means") });
        else {
          const files = (s: StoredStation) =>
            years.flatMap((year) =>
              (epochs.get(`${s.id} ${year}`) ?? []).map((epoch) => ({ year, epoch })),
            );
          // Where a year or epoch begins or ends, as an hour's value comes from one file only.
          const bounds = (s: StoredStation) =>
            files(s).flatMap(({ year, epoch }) => [
              Date.UTC(year, 0, 1),
              Date.UTC(year + 1, 0, 1),
              ...(epochWindow(s.epochs, epoch) ?? []),
            ]);
          const [ra, rb] = [await readings(store, a, files(a)), await readings(store, b, files(b))];
          if (ra && rb && sameAsHourly(ra, x, bounds(a)) && sameAsHourly(rb, y, bounds(b)))
            fresh.set(key, { ...row, ...readingColumns(readingLag(ra, rb), row) });
          else {
            // A file gone or rewritten since the hourly read: last month's readings stand where they
            // judged the same shift, and otherwise the shift's readings wait for the next run.
            console.error(
              `${key}: a level file changed after the hourly read, so the readings weren't compared`,
            );
            fresh.set(key, last?.lag_h === row.lag_h ? { ...row, ...readingsOf(last) } : row);
          }
        }
      } catch (error) {
        console.error(`${key}: ${String(error)}`);
        keep.add(key);
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  // A station missing from the lists, or its bounds, takes no row away.
  const ids = new Set(stations.filter(hasLevels).map((s) => s.id));
  const kept = previous.filter(
    (r) =>
      !fresh.has(`${r.a} ${r.b}`) && (keep.has(`${r.a} ${r.b}`) || !ids.has(r.a) || !ids.has(r.b)),
  );
  const rows = [...fresh.values(), ...kept];
  return {
    rows: rows.sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b)),
    failed,
    pairs: pairs.length,
  };
}

/**
 * A station's good and preliminary readings in its year files, as stamped,
 * each within its epoch's span; null when a file holds no value at all, as a
 * missing one reads (`scanObservationsBetween`): the inventory lists only
 * files with values, so it's gone since.
 */
export async function readReadings(
  store: string,
  s: StoredStation,
  files: { year: number; epoch: number }[],
): Promise<Readings | null> {
  const [times, levels]: number[][] = [[], []];
  for (const { year, epoch } of files) {
    const window = epochWindow(s.epochs, epoch);
    if (!window) continue;
    // The whole year is read, so a file with values outside the span isn't taken for a missing one.
    const read = await scanObservationsBetween(
      seriesPath(store, "levels", s.source, s.source_id, year, epoch),
      Date.UTC(year, 0, 1),
      Date.UTC(year + 1, 0, 1),
      (time, level, flag) => {
        if (
          time >= window[0] &&
          time < window[1] &&
          (flag === Flag.good || flag === Flag.preliminary) &&
          Number.isFinite(level)
        ) {
          times.push(time);
          levels.push(level);
        }
      },
    );
    if (!read) return null;
  }
  // Each file is in time order, and epochs don't overlap, but the files can come in any order.
  if (!times.some((t, i) => i && t < times[i - 1]!))
    return { times: Float64Array.from(times), levels: Float64Array.from(levels) };
  const order = times.map((_, i) => i).sort((i, j) => times[i]! - times[j]!);
  return {
    times: Float64Array.from(order, (i) => times[i]!),
    levels: Float64Array.from(order, (i) => levels[i]!),
  };
}

/**
 * Whether `r`, a station's readings, give the levels `hourly` read from the
 * same files earlier at every hour both hold, each hour's the reading nearest
 * it within a minute, as `readHourly` takes it. A file rewritten between the
 * two reads, such as by a backfill, doesn't, while one that only gained or
 * lost readings at hours the other lacks still does. An hour within a minute
 * of one of `bounds`, where a year or an epoch's span begins or ends, isn't
 * compared: the hourly read takes its value from the file of the hour's year
 * and epoch, which can hold a reading the readings take from the other file.
 */
export function sameAsHourly(r: Readings, hourly: Hourly, bounds: number[] = []): boolean {
  const across = new Set(
    bounds.flatMap((t) => {
      const h = Math.round(t / HOUR_MS);
      return Math.abs(t - h * HOUR_MS) <= MINUTE_MS ? [h] : [];
    }),
  );
  const nearest = new Map<number, [number, number]>();
  for (let i = 0; i < r.times.length; i++) {
    const t = r.times[i]!;
    const h = Math.floor((t + HOUR_MS / 2) / HOUR_MS);
    const off = Math.abs(t - h * HOUR_MS);
    // In time order, so the first of two as near is the earlier, as `readHourly` takes it.
    if (off <= MINUTE_MS && !(off >= (nearest.get(h)?.[0] ?? Infinity)))
      nearest.set(h, [off, r.levels[i]!]);
  }
  for (const [h, [, level]] of nearest) {
    if (across.has(h)) continue;
    const v = hourly.levels[h - hourly.start];
    // Readings come rounded to 0.1 mm, hourly levels as stored.
    if (v !== undefined && !Number.isNaN(v) && Math.round(v * 10_000) / 10_000 !== level)
      return false;
  }
  return true;
}

export function writeMatches(store: string, rows: DataMatch[]): Promise<void> {
  return writeTable(matchesPath(store), rows, FILES.matches);
}

/**
 * A digest of the pairs as `readMatches` gives them, which publish records in
 * `stations.parquet` (`MATCHES_DIGEST`) so a check can tell whether the
 * `matches.parquet` it reads is the one publish read: the `matches` job
 * writes it in a lane of its own, so it can change between them.
 */
export const matchesDigest = (matches: DataMatch[]) =>
  createHash("sha256").update(JSON.stringify(matches)).digest("hex");

/** The key-value metadata of `stations.parquet` that holds `matchesDigest` of the pairs its publish read. */
export const MATCHES_DIGEST = "matches_sha256";

/** The compared pairs, none before the first comparison. */
export async function readMatches(store: string): Promise<DataMatch[]> {
  return (await readRows(matchesPath(store))).map(matchOf);
}

/** A row of `matches.parquet` as DuckDB gives it. */
export function matchOf(r: Record<string, unknown>): DataMatch {
  return {
    a: String(r.a),
    b: String(r.b),
    since: iso(r.since),
    until: iso(r.until),
    months: Number(r.months),
    hours: Number(r.hours),
    rms_m: Number(r.rms_m),
    lag_h: Number(r.lag_h),
    lag_rms_m: Number(r.lag_rms_m),
    // Absent from a file written before the readings were compared.
    reading_months: orNull(r.reading_months),
    reading_unmeasured:
      r.reading_unmeasured == null ? null : (String(r.reading_unmeasured) as Unmeasured),
    reading_confirmed: orNull(r.reading_confirmed),
    reading_on_time: orNull(r.reading_on_time),
    reading_lags: slotLagsOf(r.reading_lags),
    reading_slots_of: r.reading_slots_of == null ? null : String(r.reading_slots_of),
    reading_share: orNull(r.reading_share),
    reading_share_zero: orNull(r.reading_share_zero),
  };
}

const orNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));

/** A `STRUCT(slot_min, lag_min)[]` as DuckDB returns it, a list with `items` of structs with `entries`. */
const slotLagsOf = (value: unknown): SlotLag[] | null => {
  if (value === null || value === undefined) return null;
  const items = Array.isArray(value) ? value : (value as { items: unknown[] }).items;
  return items.map((item) => {
    const s = ((item as { entries?: object }).entries ?? item) as Record<string, unknown>;
    return { slot_min: Number(s.slot_min), lag_min: Number(s.lag_min) };
  });
};

/** A TIMESTAMPTZ as DuckDB returns it, in ISO form. */
const iso = (value: unknown) =>
  new Date(Number((value as { micros: bigint }).micros / 1000n)).toISOString();

/** To 0.1 mm, without -0; NaN stays NaN, so it never reads as agreeing. */
const round = (x: number) => Math.round(x * 1e4) / 1e4 + 0;
