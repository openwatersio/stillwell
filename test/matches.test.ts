import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  compare,
  compareStations,
  confirmedShift,
  confirmsMonth,
  CONFIRM_MARGIN,
  CONFIRM_SHARE,
  MIN_MONTHS,
  onTime,
  UNMEASURED,
  readingColumns,
  readingsOf,
  unmeasuredColumns,
  readMatches,
  sameAsHourly,
  readReadings,
  writeMatches,
  hourMeans,
  midHour,
  pairsToCompare,
  relaysOffset,
  tooManyStopped,
  withoutGone,
  type DataMatch,
} from "../src/matches.ts";
import { SAME_GAUGE } from "../src/cross-check.ts";
import { oneWay } from "../src/matches.ts";
import { FILES, type Column } from "../src/store/files.ts";
import {
  EQUAL_M,
  MAX_LAG_MIN,
  MIN_READINGS,
  slotMinutes,
  measured,
  readingLag,
  type MonthLag,
  type ReadingLag,
  type Readings,
} from "../src/reading-lag.ts";
import { linkGauges } from "../src/same-as.ts";
import { Flag, type Epoch, type Observation, type StoredStation } from "../src/schema.ts";
import { writeObservations } from "../src/store/parquet.ts";
import { seriesPath, yearsPath } from "../src/store/paths.ts";
import { writeYears } from "../src/store/years.ts";

const HOUR_MS = 3_600_000;
const START = Date.UTC(2025, 0, 1) / HOUR_MS;

const station = (id: string, fields: Partial<StoredStation> = {}): StoredStation => {
  const [source, source_id] = id.split("/") as [string, string];
  return {
    id,
    source,
    source_id,
    name: id,
    lat: 54,
    lon: 8,
    country_code: null,
    kind: null,
    interval_s: 3600,
    datum: "ZERO",
    datums: {},
    products: ["levels"],
    first: "2025-01-01T00:00:00Z",
    last: "2025-12-31T23:00:00Z",
    license: "CC0-1.0",
    commercial_use: true,
    attribution: "",
    tide_station: null,
    same_as: [],
    status: "active",
    live: false,
    min_interval_s: null,
    source_url: null,
    epochs: [epoch()],
    ...fields,
  };
};

const epoch = (fields: Partial<Epoch> = {}): Epoch => ({
  id: 1,
  datum: "ZERO",
  since: null,
  until: null,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: null,
  state: "open",
  ...fields,
});

/** A 1.5 m semidiurnal tide at hour `h` since 1970. */
const tide = (h: number) => 1.5 * Math.sin((2 * Math.PI * h) / 12.42);

/** `hours` hourly levels of the tide from `START`, `offset` above it and `lag` hours late. */
const hourly = (hours: number, offset = 0, lag = 0) => ({
  start: START,
  levels: Float64Array.from({ length: hours }, (_, i) => tide(START + i - lag) + offset),
});

const match = (a: string, b: string, fields: Partial<DataMatch> = {}): DataMatch => ({
  a,
  b,
  since: "2023-01-01T00:00:00.000Z",
  until: "2026-01-01T00:00:00.000Z",
  months: 24,
  hours: 17000,
  rms_m: 0.002,
  lag_h: 0,
  lag_rms_m: 0.002,
  ...fields,
});

describe("confirmsMonth", () => {
  const month = (fields: Partial<MonthLag> = {}): MonthLag => ({
    month: 0,
    lags: [{ bin: 0, slot_min: 0, count: 1, lag_min: -60, share: 0.9, paired: null }],
    share: 0.9,
    share_zero: 0.3,
    ...fields,
  });
  // Each slot's own share 0.9 where it has a lag, unless given.
  const lags = (...each: [number, number | null, number?][]) =>
    each.map(([slot_min, lag_min, share = 0.9]) => ({
      bin: slot_min,
      slot_min,
      count: 1,
      lag_min,
      share: lag_min === null ? null : share,
      paired: null,
    }));

  it("takes a month mostly equal at a lag, each slot's the same way, well more than at the same times", () => {
    assert.equal(confirmsMonth(month()), true);
    // Either way, whatever the hourly lag: Calhoun City's relay is 15 to 105 minutes early where its hourly
    // levels agree best an hour late, and a relay 15 minutes late agrees best within the hour.
    assert.equal(confirmsMonth(month({ lags: lags([0, 60]) })), true);
    assert.equal(
      confirmsMonth(month({ lags: lags([0, -45], [15, -15], [30, -105], [45, -75]) })),
      true,
    );
    assert.equal(confirmsMonth(month({ lags: lags([0, 15], [30, 45]) })), true);
    // At the bounds, as the shares are stored: 0.70 against 0.50 is 0.2 higher, though floats subtract to less.
    assert.equal(confirmsMonth(month({ share: 0.7, share_zero: 0.5 })), true);
    assert.equal(confirmsMonth(month({ share: 0.5, share_zero: 0.3 })), true);
    // Each slot of the hour at a lag of its own, all the same way.
    assert.equal(confirmsMonth(month({ lags: lags([0, -105], [30, -120]) })), true);
    for (const fields of [
      { share: 0.4999 },
      { share: 0.7, share_zero: 0.5001 },
      { lags: lags([0, 0]) },
      // One slot at no lag, or the other way.
      { lags: lags([0, -105], [30, 0]) },
      { lags: lags([0, -105], [30, 15]) },
      // A slot the coarser record stamps that no lag could be measured in.
      { lags: lags([0, -105], [30, null]) },
      // A slot whose own readings are mostly unequal at its lag, though the slots together are.
      { lags: lags([0, -105, 0.99], [30, -120, 0.4999]) },
      // Not measured: no shares, so no confirmation.
      { share: null, share_zero: null },
      { share_zero: null },
    ])
      assert.equal(confirmsMonth(month(fields)), false, JSON.stringify(fields));
  });
});

describe("readingColumns", () => {
  const pair = { a: "x/a", b: "y/a" };
  const of = (months: MonthLag[], by: "a" | "b" = "a"): ReadingLag => ({ by, months });
  const m = (
    month: number,
    lag_min: number | null,
    share: number | null,
    share_zero: number | null,
  ) => ({
    month,
    // One slot, the month's shares its own.
    lags: [
      {
        bin: 0,
        slot_min: 0,
        count: 1,
        lag_min,
        share,
        paired: share === null ? null : { n: MIN_READINGS, share, share_zero: share_zero! },
      },
    ],
    share,
    share_zero,
  });

  it("says the readings were compared and none could be measured, and why", () => {
    const none = {
      reading_months: 0,
      reading_unmeasured: "too_few_readings",
      reading_confirmed: null,
      reading_on_time: null,
      reading_lags: null,
      reading_slots_of: null,
      reading_share: null,
      reading_share_zero: null,
    };
    assert.deepEqual(readingColumns(of([]), pair), none);
    // A month with a slot no lag could be measured in counts as none.
    assert.deepEqual(readingColumns(of([m(0, null, null, null)]), pair), none);
    assert.deepEqual(unmeasuredColumns("hourly_means"), {
      ...none,
      reading_unmeasured: "hourly_means",
    });
  });

  it("counts the months measured and those that confirm, and takes the medians over those alone", () => {
    // A month at no lag, one that only matches the most at the same times, and one not measured, don't count; two
    // are equal at the same times.
    const months = [
      m(0, -60, 0.9, 0.9),
      m(1, -60, 0.49, 0.1),
      m(2, 0, 0.9, 0.1),
      m(3, -60, 0.9, 0.2),
      m(4, -45, 0.8, 0.3),
      m(5, 0, 0.95, 0.95),
      m(6, null, null, null),
    ];
    assert.deepEqual(readingColumns(of(months), pair), {
      reading_months: 6,
      reading_unmeasured: null,
      reading_confirmed: 2,
      reading_on_time: 2,
      // -60 and -45 a month each: the one nearer 0.
      reading_lags: [{ slot_min: 0, lag_min: -45 }],
      reading_slots_of: "x/a",
      reading_share: 0.85,
      reading_share_zero: 0.25,
    });
    // The coarser record names whose minutes the slots are.
    assert.equal(readingColumns(of(months, "b"), pair).reading_slots_of, "y/a");
    assert.deepEqual(readingColumns(of([m(0, -60, 0.4, 0.1)]), pair), {
      reading_months: 1,
      reading_unmeasured: null,
      reading_confirmed: 0,
      reading_on_time: 0,
      reading_lags: null,
      reading_slots_of: null,
      reading_share: null,
      reading_share_zero: null,
    });
  });

  it("gives each slot of the hour the lag most confirming months give it", () => {
    const two = (month: number, at0: number, at30: number) => ({
      month,
      lags: [
        { bin: 0, slot_min: 0, count: 1, lag_min: at0, share: 0.95, paired: null },
        { bin: 30, slot_min: 30, count: 1, lag_min: at30, share: 0.95, paired: null },
      ],
      share: 0.95,
      share_zero: 0.3,
    });
    const months = [two(0, -105, -120), two(1, -105, -120), two(2, -90, -120), two(3, -105, -105)];
    assert.deepEqual(readingColumns(of(months), pair).reading_lags, [
      { slot_min: 0, lag_min: -105 },
      { slot_min: 30, lag_min: -120 },
    ]);
  });

  it("takes the lags of the months confirming the way most do, so a row's lags are one offset", () => {
    const two = (month: number, at0: number, at30: number) => ({
      month,
      lags: [
        { bin: 0, slot_min: 0, count: 1, lag_min: at0, share: 0.95, paired: null },
        { bin: 30, slot_min: 30, count: 1, lag_min: at30, share: 0.95, paired: null },
      ],
      share: 0.95,
      share_zero: 0.3,
    });
    // Three months early, three late: each slot's lag by itself would be -15 at :00 and +15 at :30.
    const months = [
      two(0, -15, -90),
      two(1, -15, -90),
      two(2, -15, -90),
      two(3, 90, 15),
      two(4, 90, 15),
      two(5, 90, 15),
    ];
    const tied = readingColumns(of(months), pair);
    assert.deepEqual(tied.reading_lags, [
      { slot_min: 0, lag_min: -15 },
      { slot_min: 30, lag_min: -90 },
    ]);
    assert.equal(tied.reading_confirmed, 3);
    // A fourth month late turns it, and the early months count for neither.
    const late = readingColumns(of([...months, two(6, 90, 15)]), pair);
    assert.deepEqual(late.reading_lags, [
      { slot_min: 0, lag_min: 90 },
      { slot_min: 30, lag_min: 15 },
    ]);
    assert.equal(late.reading_confirmed, 4);
    assert.ok(oneWay(late.reading_lags!.map((l) => l.lag_min)));
  });

  it("counts the months whose readings are equal at the same times", () => {
    const months = [
      m(0, 0, 0.9, 0.9),
      m(1, -15, 0.9, 0.9),
      m(2, -60, 0.9, 0.3),
      m(3, -60, 0.6, 0.45),
      m(4, 0, 0.4, 0.4),
      m(5, -60, 0.95, 0.55),
      // Still water, an hour off: nearly every reading is equal at the same times too, but more at the lag.
      m(6, -60, 0.98, 0.97),
    ];
    // On time: the first two, whose lag finds no more equal than the same times, not the last two, though most
    // of their readings are equal at the same times.
    assert.equal(readingColumns(of(months), pair).reading_on_time, 2);
    assert.deepEqual(
      months.map((x) => onTime(x)),
      [true, true, false, false, false, false, false],
    );
  });

  it("counts a month on time only where each slot's own readings are", () => {
    const slot = (bin: number, lag_min: number, share: number, share_zero: number) => ({
      bin,
      slot_min: bin,
      count: 1,
      lag_min,
      share,
      paired: { n: MIN_READINGS, share, share_zero },
    });
    const lags = [slot(0, 0, 1, 1), slot(15, 0, 1, 1), slot(30, 0, 1, 1), slot(45, -60, 0.8, 0.1)];
    // :45 is an hour off: 0.95 equal at the slots' lags against 0.775 at the same times, pooled.
    assert.equal(onTime({ month: 0, lags, share: 0.95, share_zero: 0.775 }), false);
    const at = lags.map((s) => (s.bin === 45 ? slot(45, 0, 0.9, 0.9) : s));
    assert.equal(onTime({ month: 0, lags: at, share: 0.975, share_zero: 0.975 }), true);
    // A slot with no reading at the same time as the other's shows nothing.
    const none = at.map((s) => (s.bin === 45 ? { ...s, paired: null } : s));
    assert.equal(onTime({ month: 0, lags: none, share: 1, share_zero: 1 }), false);
    // Nor do too few: one reading is always equal to itself, at any lag.
    for (const n of [1, MIN_READINGS - 1]) {
      const few = at.map((s) =>
        s.bin === 45 ? { ...s, paired: { n, share: 1, share_zero: 1 } } : s,
      );
      assert.equal(onTime({ month: 0, lags: few, share: 1, share_zero: 1 }), false, String(n));
    }
  });

  it("names each slot by the minute most of its readings are stamped at in the months that give its lag", () => {
    const at = (month: number, slot_min: number, count: number, lag_min: number) => ({
      month,
      lags: [{ bin: 0, slot_min, count, lag_min, share: 0.95, paired: null }],
      share: 0.95,
      share_zero: 0.3,
    });
    // Two months on the hour at -60, and one with more readings at :45 at -63: the slot's lag is -60, measured on the hour.
    const months = [at(0, 0, 744, -60), at(1, 0, 672, -60), at(2, 45, 1500, -63)];
    assert.deepEqual(readingColumns(of(months), pair).reading_lags, [
      { slot_min: 0, lag_min: -60 },
    ]);
    // Among the months at -60, the minute with the most readings.
    const more = [...months, at(3, 45, 744, -60), at(4, 45, 720, -60)];
    assert.deepEqual(readingColumns(of(more), pair).reading_lags, [{ slot_min: 45, lag_min: -60 }]);
  });

  it("confirms a shift in as many months as the levels need to decide anything", () => {
    const shifted = { rms_m: 0.03, lag_h: -1, lag_rms_m: 0.004 };
    const confirmed = (n: number) =>
      readingColumns(
        of(Array.from({ length: 12 }, (_, i) => m(i, -60, i < n ? 0.9 : 0.3, 0.2))),
        pair,
      );
    assert.equal(
      confirmedShift(match("x/a", "y/a", { ...shifted, ...confirmed(MIN_MONTHS) })),
      true,
    );
    assert.equal(
      confirmedShift(match("x/a", "y/a", { ...shifted, ...confirmed(MIN_MONTHS - 1) })),
      false,
    );
    // Not compared, and a pair the hourly levels don't find shifted.
    assert.equal(confirmedShift(match("x/a", "y/a", shifted)), false);
    assert.equal(confirmedShift(match("x/a", "y/a", confirmed(12))), false);
  });
});

describe("readingLag", () => {
  const MIN = 60_000;
  const t0 = Date.UTC(2025, 0, 1);
  /** Readings every `step` minutes for `days`, from `start` minutes past `t0`, of `f` at each time. */
  const series = (days: number, step: number, f: (t: number) => number, start = 0): Readings => {
    const times = Float64Array.from(
      { length: (days * 1440) / step },
      (_, i) => t0 + (start + i * step) * MIN,
    );
    return { times, levels: times.map((t) => Math.round(f(t) * 1000) / 1000) };
  };
  /** `r` with only the readings `keep` takes. */
  const only = (r: Readings, keep: (t: number) => boolean): Readings => {
    const at = Array.from(r.times.keys()).filter((i) => keep(r.times[i]!));
    return {
      times: Float64Array.from(at, (i) => r.times[i]!),
      levels: Float64Array.from(at, (i) => r.levels[i]!),
    };
  };
  const minute = (t: number) => new Date(t).getUTCMinutes();
  const river = (t: number) =>
    3 + Math.sin(t / (9 * 3600_000)) + 0.4 * Math.sin(t / (31 * 3600_000));
  const lags = (...each: [number, number | null][]) =>
    each.map(([slot_min, lag_min]) => ({ slot_min, lag_min }));
  /** A month's slots and their lags, without their shares. */
  const slots = (x: MonthLag) => x.lags.map(({ slot_min, lag_min }) => ({ slot_min, lag_min }));

  it("finds a relay's readings stamped an hour late, month by month", () => {
    const gauge = series(90, 15, river);
    // The relay gives each reading an hour after the gauge does, a meter lower.
    const relay = series(90, 15, (t) => river(t - 60 * MIN) - 1);
    const { by, months } = readingLag(relay, gauge);
    assert.equal(by, "a");
    assert.deepEqual(
      months.map((x) => x.month),
      [2025 * 12, 2025 * 12 + 1, 2025 * 12 + 2],
    );
    for (const x of months) {
      // A 15-minute relay: each quarter hour a slot, all an hour late.
      assert.deepEqual(slots(x), lags([0, 60], [15, 60], [30, 60], [45, 60]));
      assert.equal(x.share, 1);
      assert.ok(x.share_zero! < 0.2);
    }
    assert.ok(readingLag(gauge, relay).months.every((x) => x.lags.every((l) => l.lag_min === -60)));
  });

  it("tries the lags that move the coarser record's readings onto the minutes the other stamps", () => {
    const gauge = series(60, 5, river);
    const relay = series(60, 15, (t) => river(t + 25 * MIN));
    assert.ok(
      readingLag(relay, gauge)
        .months.filter(measured)
        .every((x) => x.lags.every((l) => l.lag_min === -25)),
    );
    // A 15-minute relay of a 6-minute gauge, an hour late at :00 and :30 and 63 minutes at :15 and :45:
    // 63 isn't a multiple of either step, but moves :15 and :45 onto :12 and :42, which the gauge stamps.
    const six = series(62, 6, river);
    const copy = series(62, 15, (t) => river(t - (minute(t) % 30 ? 63 : 60) * MIN));
    const { by, months: all } = readingLag(copy, six);
    const months = all.filter(measured);
    assert.equal(months.length, 2);
    assert.equal(by, "a");
    for (const x of months) {
      assert.deepEqual(slots(x), lags([0, 60], [15, 63], [30, 60], [45, 63]));
      assert.equal(x.share, 1);
      assert.equal(confirmsMonth(x), true);
    }
  });

  it("takes the next lag where the sample's best shares too few readings", () => {
    const at = (i: number) => t0 + i * 5 * MIN;
    const level = (i: number) => Math.round(river(at(i)) * 1000) / 1000;
    // A gauge that reads for two hours in every four, so its lag is chosen on a sample.
    const held = Array.from({ length: (31 * 1440) / 5 }, (_, i) => i).filter(
      (i) => Math.floor(i / 24) % 2 === 0,
    );
    const gauge: Readings = {
      times: Float64Array.from(held, at),
      levels: Float64Array.from(held, level),
    };
    const rows: [number, number][] = [];
    // 150 readings an hour early: all equal on the sample, too few over the month.
    for (const i of held.filter((i) => i % 2 === 0).slice(0, 150))
      rows.push([at(i - 12), level(i) - 1]);
    // The rest an hour late, a quarter of them wrong.
    for (const i of held.filter((i) => i >= 2000))
      rows.push([at(i + 12), level(i) - 1 + (i % 4 ? 0 : 0.5)]);
    const relay: Readings = {
      times: Float64Array.from(rows, (r) => r[0]),
      levels: Float64Array.from(rows, (r) => r[1]),
    };
    const { months } = readingLag(gauge, relay);
    assert.equal(months.length, 1);
    assert.deepEqual(slots(months[0]!), lags([0, -60]));
    assert.equal(months[0]!.share, 0.75);
  });

  it("passes over every lag that shares too few readings", () => {
    const gauge = only(series(31, 1, river), (t) => ((t - t0) / MIN) % 7 === 0);
    // Three runs of 150 readings, one, two and three minutes early, all equal. The rest are three minutes late, a
    // quarter of them wrong. The gauge reads every seventh minute, so no run has a counterpart at another's lag.
    const rows = Array.from(gauge.times, (t, i) => {
      const early = Math.floor(i / 150) + 1;
      const level = gauge.levels[i]!;
      return early <= 3 ? [t - early * MIN, level] : [t + 3 * MIN, level + (i % 4 ? 0 : 0.5)];
    });
    const relay: Readings = {
      times: Float64Array.from(rows, (r) => r[0]!),
      levels: Float64Array.from(rows, (r) => r[1]!),
    };
    const [x] = readingLag(gauge, relay).months;
    assert.deepEqual(slots(x!), lags([0, -3]));
  });

  it("chooses a 1-minute record's lag on a sample, and measures it on every reading", () => {
    const gauge = series(31, 1, river);
    const relay = series(31, 1, (t) => river(t - 7 * MIN));
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([0, 7]));
    assert.equal(x!.share, 1);
  });

  /** Two sines of whole steps, for readings that are equal only at their own lag. */
  const wave = (i: number) => Math.sin(i / 31) + 0.4 * Math.sin(i / 117);
  const at = (t: number, step = 1) => (t - t0) / (step * MIN);

  it("finds a 1-minute relay's lag where the gauge's gaps recur at the sample's step", () => {
    const gauge = series(31, 1, (t) => wave(at(t)));
    const relay = series(31, 1, (t) => wave(at(t) - 7));
    // The sample takes one of each 23 readings. At seven minutes, the relay's readings with no counterpart
    // are none, the first of each 23, the first and the twelfth, or the first 12. The counts are of the
    // minutes from the eighth on whose own reading and the one seven before the gauge both holds.
    const gaps: [number, number[]][] = [
      [44_633, []],
      [40_752, [0]],
      [36_871, [0, 11]],
      [7_764, Array.from({ length: 12 }, (_, i) => i)],
    ];
    for (const [n, missing] of gaps) {
      const held = only(gauge, (t) => !missing.includes((at(t) + 7) % 23));
      const [x] = readingLag(relay, held).months;
      assert.deepEqual(slots(x!), lags([0, 7]), `missing ${missing}`);
      assert.equal(x!.share, 1);
      assert.equal(x!.lags[0]!.paired!.n, n);
      assert.equal(confirmsMonth(x!), true);
    }
  });

  it("keeps a lag whose readings the sample counts short", () => {
    const relay = series(31, 1, (t) => wave(at(t) - 7));
    // 207 readings, of which the sample takes 8 and so counts 184.
    const gauge = only(
      series(31, 1, (t) => wave(at(t))),
      (t) => at(t) >= 31 && at(t) < 238,
    );
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([0, 7]));
    assert.equal(x!.lags[0]!.paired!.n, 200);
    assert.equal(confirmsMonth(x!), true);
  });

  it("compares the sample's best lags on every reading", () => {
    const gauge = series(31, 5, (t) => wave(at(t, 5)));
    // Just over half of each day's readings an hour late and the rest two, which the sample finds more of.
    const relay = series(31, 5, (t) => {
      const i = at(t, 5);
      return wave(i - ((i + 12) % 288 < 145 ? 12 : 24));
    });
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([0, 60]));
    assert.equal(confirmsMonth(x!), true);
  });

  // A relay every half hour that keeps the gauge's :30 and :45 readings and stamps them :30 and :00,
  // two hours early: 120 minutes off at :30 and 105 at :00.
  const twoSlots = (t: number) => river(t + (minute(t) ? 120 : 105) * MIN);

  it("gives an hourly relay one slot, measured over the readings with both counterparts", () => {
    const { by, months } = readingLag(
      series(90, 60, (t) => river(t - 60 * MIN)),
      series(90, 15, river),
    );
    assert.equal(by, "a");
    // The first reading has no counterpart an hour before, so January compares 743.
    assert.deepEqual(months, [
      {
        month: 2025 * 12,
        lags: [
          {
            bin: 0,
            ...lags([0, 60])[0]!,
            count: 31 * 24,
            share: 1,
            paired: { n: 743, share: 1, share_zero: 7 / 743 },
          },
        ],
        share: 1,
        share_zero: 7 / 743,
      },
      {
        month: 2025 * 12 + 1,
        lags: [
          {
            bin: 0,
            ...lags([0, 60])[0]!,
            count: 28 * 24,
            share: 1,
            paired: { n: 672, share: 1, share_zero: 11 / 672 },
          },
        ],
        share: 1,
        share_zero: 11 / 672,
      },
      {
        month: 2025 * 12 + 2,
        lags: [
          {
            bin: 0,
            ...lags([0, 60])[0]!,
            count: 31 * 24,
            share: 1,
            paired: { n: 744, share: 1, share_zero: 7 / 744 },
          },
        ],
        share: 1,
        share_zero: 7 / 744,
      },
    ]);
  });

  it("gives each slot of a relay's hour a lag of its own", () => {
    const gauge = series(31, 15, river);
    const relay = series(31, 30, twoSlots);
    const {
      by,
      months: [x],
    } = readingLag(relay, gauge);
    assert.equal(by, "a");
    assert.deepEqual(slots(x!), lags([0, -105], [30, -120]));
    assert.equal(x!.share, 1);
    assert.ok(x!.share_zero! < 0.2);
    assert.equal(confirmsMonth(x!), true);
  });

  it("gives a relay that is `b` its slots by its own minutes, whatever the lags", () => {
    const gauge = series(31, 15, river);
    const {
      by,
      months: [x],
    } = readingLag(gauge, series(31, 30, twoSlots));
    assert.equal(by, "b");
    assert.deepEqual(slots(x!), lags([0, 105], [30, 120]));
    assert.equal(x!.share, 1);
    assert.equal(confirmsMonth(x!), true);
    // 105 minutes early at :00 and 135 at :30 move both onto the gauge's :45, and stay two slots.
    const far = series(31, 30, (t) => river(t + (minute(t) ? 135 : 105) * MIN));
    assert.deepEqual(slots(readingLag(gauge, far).months[0]!), lags([0, 105], [30, 135]));
  });

  it("slots by the coarser record whichever it is, so the order of the two changes nothing", () => {
    const gauge = series(31, 15, river);
    // An hourly relay an hour late: the coarser record, so the hour is one slot.
    const relay = series(31, 60, (t) => river(t - 60 * MIN));
    const ab = readingLag(gauge, relay);
    assert.equal(ab.by, "b");
    assert.deepEqual(slots(ab.months[0]!), lags([0, -60]));
    assert.equal(ab.months[0]!.share, 1);
    assert.equal(confirmsMonth(ab.months[0]!), true);
    const ba = readingLag(relay, gauge);
    assert.equal(ba.by, "a");
    assert.deepEqual(slots(ba.months[0]!), lags([0, 60]));
    assert.equal(ba.months[0]!.share, ab.months[0]!.share);
  });

  it("names a slot by the minute the coarser record stamps in it", () => {
    const gauge = series(31, 15, river);
    // A relay at :15 and :45, an hour late.
    const relay = series(31, 30, (t) => river(t - 60 * MIN), 15);
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([15, 60], [45, 60]));
  });

  it("doesn't measure a month with a slot the coarser record stamps that no lag shares enough readings in", () => {
    const gauge = series(59, 15, river);
    // A relay an hour late whose quarter-past readings stop after three days: 72, under 200.
    const relay = only(
      series(59, 15, (t) => river(t - 60 * MIN)),
      (t) => minute(t) !== 15 || t < t0 + 3 * 86_400_000,
    );
    const [jan, feb] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(jan!), lags([0, 60], [15, null], [30, 60], [45, 60]));
    assert.equal(measured(jan!), false);
    assert.equal(confirmsMonth(jan!), false);
    // In February it stamps no reading at a quarter past, so every slot it stamps is measured.
    assert.deepEqual(slots(feb!), lags([0, 60], [30, 60], [45, 60]));
    assert.equal(feb!.share, 1);
    assert.equal(confirmsMonth(feb!), true);
  });

  it("takes both shares over the same readings, those with a counterpart at their slot's lag and at the same time", () => {
    // Still water from day 10 to day 20, and a gauge that misses its readings at half past then.
    const still = (t: number) => t >= t0 + 10 * 86_400_000 && t < t0 + 20 * 86_400_000;
    const level = (t: number) => (still(t) ? 3 : river(t));
    const gauge = only(series(31, 15, level), (t) => !(still(t) && minute(t) === 30));
    // A relay half an hour late: its readings at :00 then have a counterpart at the same time, on still
    // water and so equal, but none at their lag.
    const relay = series(31, 15, (t) => level(t - 30 * MIN));
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([0, 30], [15, 30], [30, 30], [45, 30]));
    const at = new Map(Array.from(gauge.times, (t, i) => [t, gauge.levels[i]!]));
    const both = Array.from(relay.times.keys()).filter(
      (i) => at.has(relay.times[i]!) && at.has(relay.times[i]! - 30 * MIN),
    );
    const d = both.map((i) => relay.levels[i]! - at.get(relay.times[i]!)!).sort((p, q) => p - q);
    const mid = d[d.length >> 1]!;
    assert.equal(x!.share, 1);
    assert.equal(x!.share_zero, d.filter((v) => Math.abs(v - mid) <= 0.002).length / both.length);
  });

  it("doesn't confirm a month with a slot whose own readings are mostly unequal at its lag", () => {
    // A 15-minute relay of a 6-minute gauge, an hour late at :00 and :30, and at :15 and :45 63 minutes
    // late with noise, so few equal. The gauge stamps no reading at :15 or :45, so those slots add nothing to the shares
    // over the readings compared, which are all equal.
    const six = series(62, 6, river);
    const other = (t: number) => river(t - 63 * MIN) + 0.005 * Math.sin(t / 700_000);
    const copy = series(62, 15, (t) => (minute(t) % 30 ? other(t) : river(t - 60 * MIN)));
    const months = readingLag(copy, six).months.filter(measured);
    assert.ok(months.length);
    for (const x of months) {
      assert.equal(x.share, 1);
      assert.ok(
        x.lags.every((l) => l.lag_min! > 0),
        JSON.stringify(x.lags),
      );
      assert.ok(
        x.lags.some((l) => l.share! < 0.5),
        JSON.stringify(x.lags),
      );
      assert.equal(confirmsMonth(x), false);
    }
    // A 1-minute gauge: every slot is compared, and three of four equal outweigh one that isn't.
    const gauge = series(31, 1, river);
    const relay = series(31, 15, (t) =>
      minute(t) === 45 ? river(t - 60 * MIN) + 0.02 * Math.sin(t / 500_000) : river(t - 60 * MIN),
    );
    const [x] = readingLag(relay, gauge).months;
    assert.ok(x!.share! >= 0.5 && x!.share! - x!.share_zero! >= 0.2, JSON.stringify(x));
    assert.ok(
      x!.lags.every((l) => l.lag_min! > 0),
      JSON.stringify(x!.lags),
    );
    assert.ok(x!.lags.find((l) => l.slot_min === 45)!.share! < 0.5, JSON.stringify(x!.lags));
    assert.equal(confirmsMonth(x!), false);
  });

  it("tries the lags for the minutes a month's readings are stamped at, and names the slot by the most common", () => {
    // An hourly relay of a 6-minute gauge stamped on the hour in January, an hour late, and at :45 after,
    // 63 minutes late. Most of its readings are at :45, but January's lag of 60 moves :45 onto no minute
    // the gauge stamps, so January's are tried at :00, and its slot is named by them.
    const gauge = series(90, 6, river);
    const jan = series(31, 60, (t) => river(t - 60 * MIN));
    const later = series(59, 60, (t) => river(t - 63 * MIN), 31 * 1440 + 45);
    const relay: Readings = {
      times: Float64Array.from([...jan.times, ...later.times]),
      levels: Float64Array.from([...jan.levels, ...later.levels]),
    };
    const result = readingLag(relay, gauge);
    const [first, ...rest] = result.months;
    assert.deepEqual(slots(first!), lags([0, 60]));
    assert.ok(measured(first!));
    assert.equal(confirmsMonth(first!), true);
    // After January each reading has its lag, but no counterpart at the same time to measure it against.
    for (const x of rest) {
      assert.deepEqual(slots(x), lags([45, 63]));
      assert.equal(measured(x), false);
    }
    // January alone confirms, so the slot is given at the minute it was measured at.
    assert.deepEqual(readingColumns(result, { a: "x/r", b: "y/g" }).reading_lags, [
      { slot_min: 0, lag_min: 60 },
    ]);
  });

  it("finds few equal readings between gauges a river's travel time apart", () => {
    const up = series(90, 15, river);
    // Downstream an hour later, damped, with its own small wiggle.
    const down = series(90, 15, (t) => 0.8 * river(t - 60 * MIN) + 0.01 * Math.sin(t / 700_000));
    for (const x of readingLag(down, up).months) assert.ok(!confirmsMonth(x), String(x.share));
  });

  it("doesn't measure a month without enough readings, or without readings at the same times", () => {
    assert.equal(
      readingLag(series(1, 15, river), series(1, 15, river)).months.some(measured),
      false,
    );
    assert.deepEqual(
      readingLag({ times: new Float64Array(), levels: new Float64Array() }, series(30, 15, river))
        .months,
      [],
    );
    // A gauge read on the hour and a quarter past, and a relay stamping its hourly readings at the half
    // hour, half an hour late: nothing shared at the same times.
    const gauge = only(series(31, 15, river), (t) => minute(t) < 30);
    const relay = series(31, 60, (t) => river(t - 30 * MIN), 30);
    const [x] = readingLag(relay, gauge).months;
    assert.deepEqual(slots(x!), lags([30, 30]));
    assert.equal(x!.share_zero, null);
    assert.equal(confirmsMonth(x!), false);
  });
});

describe("compare", () => {
  it("finds one gauge in two datums", () => {
    const m = compare(hourly(8760), hourly(8760, 4.9))!;
    assert.equal(m.months, 12);
    assert.equal(m.rms_m, 0);
    assert.equal(m.lag_h, 0);
  });

  it("finds a copy whose clock is an hour off", () => {
    const m = compare(hourly(8760), hourly(8760, 0, 1))!;
    assert.ok(m.rms_m > 0.5);
    // b's stamps run an hour late, so an hour comes off them.
    assert.equal(m.lag_h, -1);
    assert.equal(m.lag_rms_m, 0);
  });

  it("needs six months", () => {
    assert.equal(compare(hourly(24 * 150), hourly(24 * 150)), null);
  });

  it("counts no month of still water", () => {
    // Two gauges on a pool, a few millimeters of noise apart.
    const still = (seed: number) => ({
      start: START,
      levels: Float64Array.from({ length: 8760 }, (_, i) => 0.02 * Math.sin(i * seed)),
    });
    assert.equal(compare(still(0.7), still(1.3)), null);
  });
});

describe("pairsToCompare", () => {
  const km = (n: number) => n / 111.195;
  it("takes nearby pairs that levels could link, and every linked pair", () => {
    const pairs = pairsToCompare([
      station("a/1"),
      station("b/1", { lat: 54 + km(5) }),
      // Too far, unless linked.
      station("b/2", { lat: 54 + km(20) }),
      station("c/1", { lat: 54 - km(30), same_as: ["a/1"] }),
      // Separate instruments, unless linked.
      station("coops/1", { lat: 56 }),
      station("usgs/1", { lat: 56 }),
      station("coops/2", { lat: 57, same_as: ["usgs/2"] }),
      station("usgs/2", { lat: 57 }),
      // Two of an assembled source's records.
      station("gesla/x", { lat: 58 }),
      station("gesla/y", { lat: 58 }),
      // Records that never overlap.
      station("d/1", { lat: 59, last: "2000-01-01T00:00:00Z" }),
      station("e/1", { lat: 59 }),
      // Two of one source at one spot, which may be one record listed twice; not its neighbors.
      station("f/1", { lat: 60 }),
      station("f/2", { lat: 60 + km(0.05) }),
      station("f/3", { lat: 60 + km(0.5) }),
    ]);
    assert.deepEqual(pairs.map(([a, b]) => `${a.id} ${b.id}`).sort(), [
      "a/1 b/1",
      "a/1 c/1",
      "coops/2 usgs/2",
      "f/1 f/2",
      "gesla/x gesla/y",
    ]);
  });

  it("takes a pair an ID names, however far apart", () => {
    const list = [station("a/1"), station("b/1", { lat: 10 }), station("b/2", { lat: 20 })];
    const ids = (declared: [string, string][]) =>
      pairsToCompare(list, 10, declared).map(([a, b]) => `${a.id} ${b.id}`);
    assert.deepEqual(ids([]), []);
    // A station no list has is left out.
    assert.deepEqual(
      ids([
        ["b/1", "a/1"],
        ["a/1", "gone/1"],
      ]),
      ["a/1 b/1"],
    );
  });
});

describe("linkGauges with levels", () => {
  const near = (id: string, fields: Partial<StoredStation> = {}) =>
    station(id, { first: null, last: null, ...fields });

  it("links a pair whose levels agree, whatever their names", () => {
    const { stations, report } = linkGauges(
      [near("a/1", { name: "Harbor" }), near("b/1", { name: "Pier 7", lat: 54.04 })],
      new Date(),
      new Map(),
      [match("a/1", "b/1")],
    );
    assert.deepEqual(stations[0]!.same_as, ["b/1"]);
    assert.deepEqual(report.pairs, { "a~b": { data: 1 } });
  });

  it("links the copy that agrees best, not the nearest", () => {
    // CMEMS's copy of a barrier's outer gauge, which the inner one tracks while the barrier is open.
    const { stations } = linkGauges(
      [
        near("cmems/x"),
        near("pegelonline/ap", { lat: 54.004 }),
        near("pegelonline/bp", { lat: 54.002 }),
      ],
      new Date(),
      new Map(),
      [
        match("cmems/x", "pegelonline/ap", { rms_m: 0 }),
        match("cmems/x", "pegelonline/bp", { rms_m: 0.008 }),
      ],
    );
    assert.deepEqual(stations[0]!.same_as, ["pegelonline/ap"]);
  });

  it("links the same values on water that measures non-tidal, since no two gauges read them", () => {
    const { stations } = linkGauges(
      [near("cmems/copy", { tidal: false }), near("rws/lock", { tidal: false, lat: 54.04 })],
      new Date(),
      new Map(),
      [match("cmems/copy", "rws/lock", { rms_m: 0, lag_rms_m: 0 })],
    );
    assert.deepEqual(stations[0]!.same_as, ["rws/lock"]);
  });

  it("never links two gauges on water that measures non-tidal", () => {
    const { stations } = linkGauges(
      [near("usace/pool", { tidal: false }), near("usgs/dam", { tidal: false, lat: 54.04 })],
      new Date(),
      new Map(),
      [match("usace/pool", "usgs/dam")],
    );
    assert.equal(stations[0]!.same_as.length, 0);
  });

  it("never links a pair more than MATCH_KM apart, as one that moved away is", () => {
    const { stations } = linkGauges(
      [near("a/1"), near("b/1", { lat: 54.2 })],
      new Date(),
      new Map(),
      [match("a/1", "b/1")],
    );
    assert.equal(stations[0]!.same_as.length, 0);
  });

  it("never links separate instruments, or a pair with too few months", () => {
    const { stations } = linkGauges(
      [near("coops/1"), near("usgs/1"), near("c/1", { lat: 55 }), near("d/1", { lat: 55 })],
      new Date(),
      new Map(),
      [match("coops/1", "usgs/1"), match("c/1", "d/1", { months: 5 })],
    );
    assert.ok(stations.every((s) => s.same_as.length === 0));
  });

  it("reports a link whose levels disagree, and a copy an hour off", () => {
    const { stations, report } = linkGauges(
      [
        near("a/1", { same_as: ["b/1"] }),
        near("b/1"),
        near("c/1", { lat: 55 }),
        near("d/1", { lat: 55 }),
      ],
      new Date(),
      new Map(),
      [
        match("a/1", "b/1", { rms_m: 0.08, lag_rms_m: 0.08 }),
        match("c/1", "d/1", { rms_m: 0.6, lag_h: -1, lag_rms_m: 0.001 }),
      ],
    );
    assert.deepEqual(stations[0]!.same_as, ["b/1"]);
    assert.deepEqual(
      report.disagree.map((d) => [d.a, d.b, d.how]),
      [["a/1", "b/1", "id"]],
    );
    assert.deepEqual(
      report.shifted.map((d) => [d.a, d.b, d.lag_h]),
      [["c/1", "d/1", -1]],
    );
    assert.equal(stations[2]!.same_as.length, 0);
  });
});

describe("hourMeans", () => {
  const MIN = 60_000;
  const at = (minutes: number[]) => minutes.map((m) => START * HOUR_MS + m * MIN);

  it("takes each hour's mean from the value on the hour to the value on the next", () => {
    // A ramp of 1 per minute, so each hour's mean is its middle.
    const minutes = Array.from({ length: 13 }, (_, i) => i * 10);
    assert.deepEqual(
      [...hourMeans(at(minutes), minutes)],
      [
        [START, 30],
        [START + 1, 90],
      ],
    );
  });

  it("ends each hour on the value nearest it, not the first within a minute", () => {
    // A ramp of 1 per minute, every minute, so :59 and :01 are within a minute of the hour too.
    const minutes = Array.from({ length: 181 }, (_, i) => i);
    assert.deepEqual([...hourMeans(at(minutes), minutes).values()], [30, 90, 150]);
  });

  it("takes none across a gap over 15 minutes, or without both ends", () => {
    const gap = [0, 10, 20, 40, 50, 60, 75, 90, 105, 120, 130, 140, 150, 160, 170];
    assert.deepEqual(
      [...hourMeans(at(gap), gap)].map(([h]) => h),
      [START + 1],
    );
    assert.deepEqual([...hourMeans(at([0, 60, 120]), [1, 2, 3])], []);
  });

  it("keeps mid-hour values by the hour they're in the middle of", () => {
    assert.deepEqual(
      [...midHour(at([0, 30, 60, 90.5, 135]), [1, 2, 3, 4, 5])],
      [
        [START, 2],
        [START + 1, 4],
      ],
    );
  });
});

describe("sameAsHourly", () => {
  const year = Date.UTC(2026, 0, 1);
  const h = year / 3_600_000;
  // Half a minute either side of the new year, each from its own year's file. The hourly read takes the
  // hour from the new year's file, whose reading is the later one.
  const readings: Readings = {
    times: Float64Array.from([year - 30_000, year + 30_000, year + 3_600_000]),
    levels: Float64Array.from([1, 2, 3]),
  };

  it("compares each hour's nearest reading with the hourly level", () => {
    assert.equal(sameAsHourly(readings, { start: h + 1, levels: Float64Array.from([3]) }), true);
    assert.equal(sameAsHourly(readings, { start: h + 1, levels: Float64Array.from([3.1]) }), false);
  });

  it("skips an hour within a minute of where a year or epoch begins or ends, which the hourly read takes from one file", () => {
    const hourly = { start: h, levels: Float64Array.from([2, 3]) };
    assert.equal(sameAsHourly(readings, hourly), false);
    assert.equal(sameAsHourly(readings, hourly, [year]), true);
    // The hour after is still compared.
    assert.equal(
      sameAsHourly(readings, { ...hourly, levels: Float64Array.from([2, 3.1]) }, [year]),
      false,
    );
  });
});

describe("compareStations", () => {
  /** A store holding a year of hourly tide for each station, `offset` above it. */
  const store = async (dir: string, pairs: [StoredStation, number][]) => {
    for (const [s, offset] of pairs) {
      const rows: Observation[] = Array.from({ length: 8760 }, (_, i) => ({
        time: (START + i) * HOUR_MS,
        level: tide(START + i) + offset,
        flag: Flag.good,
      }));
      await writeObservations(seriesPath(dir, "levels", s.source, s.source_id, 2025), rows, "ZERO");
      await writeYears(dir, s.source, [
        { id: s.id, epoch: 1, year: 2025, hours: 8760, version: "v" },
      ]);
    }
  };
  const pair = () => [station("a/1"), station("b/1", { lat: 54.03 })] as const;

  it("compares two series in a store", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [
        [a, 0],
        [b, 4.9],
      ]);
      const { rows, failed } = await compareStations(dir, [a, b], 2);
      assert.equal(failed, 0);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.months, 12);
      assert.equal(rows[0]!.rms_m, 0);
      assert.equal(rows[0]!.since, "2025-01-01T00:00:00.000Z");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  /** A store where `b` gives `a`'s hourly readings an hour later. */
  const lateStore = async (dir: string) => {
    const [a, b] = pair();
    await store(dir, [[a, 0]]);
    const rows: Observation[] = Array.from({ length: 8760 }, (_, i) => ({
      time: (START + i) * HOUR_MS,
      level: tide(START + i - 1),
      flag: Flag.good,
    }));
    await writeObservations(seriesPath(dir, "levels", "b", "1", 2025), rows, "ZERO");
    await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
    return [a, b] as const;
  };

  it("compares the readings of a pair whose files differ either side of an epoch's bound", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      // Readings 30 seconds before each hour, `b` an hour late, its epoch 2 from mid-year. Each of `b`s
      // files holds the whole year, and epoch 2's differs half a minute before its span: the hourly read
      // takes that hour from it, and the readings take that reading from epoch 1's file.
      const mid = Date.UTC(2025, 6, 1);
      const a = station("a/1");
      const b = station("b/1", {
        lat: 54.03,
        epochs: [
          epoch({ id: 1, until: new Date(mid).toISOString() }),
          epoch({ id: 2, since: new Date(mid).toISOString() }),
        ],
      });
      const rows = (lag: number, off = (_: number) => 0): Observation[] =>
        Array.from({ length: 8760 }, (_, i) => {
          const time = (START + i) * HOUR_MS - 30_000;
          return { time, level: tide(START + i - lag) + off(time), flag: Flag.good };
        });
      await writeObservations(seriesPath(dir, "levels", "a", "1", 2025), rows(0), "ZERO");
      await writeYears(dir, "a", [{ id: "a/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025, 1), rows(1), "ZERO");
      await writeObservations(
        seriesPath(dir, "levels", "b", "1", 2025, 2),
        rows(1, (t) => (t === mid - 30_000 ? 0.5 : 0)),
        "ZERO",
      );
      await writeYears(dir, "b", [
        { id: "b/1", epoch: 1, year: 2025, hours: 4344, version: "v" },
        { id: "b/1", epoch: 2, year: 2025, hours: 4416, version: "v" },
      ]);
      const { rows: fresh } = await compareStations(dir, [a, b], 2);
      assert.equal(fresh[0]!.lag_h, -1);
      assert.equal(fresh[0]!.reading_months, 12);
      assert.deepEqual(fresh[0]!.reading_lags, [{ slot_min: 59, lag_min: -60 }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compares the readings of a pair level only at a whole-hour offset", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = await lateStore(dir);
      const { rows: fresh } = await compareStations(dir, [a, b], 2);
      assert.equal(fresh[0]!.lag_h, -1);
      assert.deepEqual(readingsOf(fresh[0]!), {
        reading_months: 12,
        reading_unmeasured: null,
        reading_confirmed: 12,
        reading_on_time: 0,
        reading_lags: [{ slot_min: 0, lag_min: -60 }],
        // Both hourly, so the slots are a's.
        reading_slots_of: "a/1",
        reading_share: 1,
        reading_share_zero: readingsOf(fresh[0]!).reading_share_zero,
      });
      assert.equal(confirmedShift(fresh[0]!), true);
      // As matches.parquet holds them.
      await writeMatches(dir, fresh);
      assert.deepEqual(await readMatches(dir), fresh);
      // Hourly means aren't compared as readings: nothing reads them.
      let read = 0;
      await compareStations(
        dir,
        [a, b],
        2,
        [],
        () => true,
        [],
        async () => (read++, null),
      );
      assert.equal(read, 0);
      // A pair level at its own times isn't read again.
      await store(dir, [[b, 0]]);
      const { rows: same } = await compareStations(dir, [a, b], 2);
      assert.equal(same[0]!.reading_months ?? null, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compares the readings of a linked pair of which one copies the other, at any hourly lag", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      // A district series relaying a USGS gauge's 15-minute readings 15 minutes late: level within the hour,
      // so the hourly levels find no shift.
      const relay = station("usace/1", { interval_s: 900, same_as: ["usgs/1"] });
      const gauge = station("usgs/1", { lat: 54.03, interval_s: 900, same_as: ["usace/1"] });
      const quarters = (late: number): Observation[] =>
        Array.from({ length: 8760 * 4 }, (_, i) => ({
          time: START * HOUR_MS + i * 900_000,
          level: tide(START + (i - late) / 4),
          flag: Flag.good,
        }));
      for (const [s, late] of [
        [relay, 1],
        [gauge, 0],
      ] as const) {
        await writeObservations(
          seriesPath(dir, "levels", s.source, s.source_id, 2025),
          quarters(late),
          "ZERO",
        );
        await writeYears(dir, s.source, [
          { id: s.id, epoch: 1, year: 2025, hours: 8760, version: "v" },
        ]);
      }
      const [linked] = (await compareStations(dir, [relay, gauge], 2)).rows;
      assert.equal(linked!.lag_h, 0);
      assert.equal(linked!.reading_confirmed, 12);
      assert.deepEqual(
        linked!.reading_lags,
        [0, 15, 30, 45].map((slot_min) => ({ slot_min, lag_min: 15 })),
      );
      // Not linked, or linked with neither a copy of the other: the readings aren't compared.
      const unlinked = [
        { ...relay, same_as: [] },
        { ...gauge, same_as: [] },
      ];
      const twins = [
        { ...relay, id: "a/1", source: "a", source_id: "1", same_as: ["b/1"] },
        { ...gauge, id: "b/1", source: "b", source_id: "1", same_as: ["a/1"] },
      ];
      assert.equal((await compareStations(dir, unlinked, 2)).rows[0]!.reading_months ?? null, null);
      await writeObservations(seriesPath(dir, "levels", "a", "1", 2025), quarters(1), "ZERO");
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025), quarters(0), "ZERO");
      await writeYears(dir, "a", [{ id: "a/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      assert.equal((await compareStations(dir, twins, 2)).rows[0]!.reading_months ?? null, null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's readings when a file is gone or rewritten between the two reads, where the shift is the same", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = await lateStore(dir);
      const { rows: fresh } = await compareStations(dir, [a, b], 2);
      // A file gone: no readings.
      const lost = await compareStations(dir, [a, b], 2, fresh, undefined, [], async () => null);
      assert.deepEqual(lost.rows, fresh);
      assert.equal(lost.failed, 0);
      // b rewritten an hour earlier, as a backfill that corrects its clock would: its readings no longer give
      // the hourly levels read before them, and compared they'd find no shift.
      const corrected: typeof readReadings = async (store, s, files) => {
        const r = await readReadings(store, s, files);
        return r && s.id === "b/1" ? { ...r, times: r.times.map((t) => t - HOUR_MS) } : r;
      };
      const rewritten = await compareStations(dir, [a, b], 2, fresh, undefined, [], corrected);
      assert.deepEqual(rewritten.rows, fresh);
      // Last month's readings for another shift, or none: they wait for the next run.
      const other = fresh.map((m) => ({ ...m, lag_h: -2 }));
      for (const previous of [other, []]) {
        const waits = await compareStations(
          dir,
          [a, b],
          2,
          previous,
          undefined,
          [],
          async () => null,
        );
        assert.equal(waits.rows[0]!.lag_h, -1);
        assert.equal(waits.rows[0]!.reading_months ?? null, null);
      }
      // b's file is gone: last month's row stays as it was.
      await rm(seriesPath(dir, "levels", "b", "1", 2025));
      const kept = await compareStations(dir, [a, b], 2, fresh);
      assert.deepEqual(kept.rows, fresh);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads a station's readings within each epoch's span, and none where a file is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      // Epoch 1 to mid-year, epoch 2 after; each file also holds values outside its span.
      const mid = Date.UTC(2025, 6, 1);
      const s = station("b/1", {
        epochs: [
          epoch({ id: 1, until: new Date(mid).toISOString() }),
          epoch({ id: 2, since: new Date(mid).toISOString() }),
        ],
      });
      const rows = (level: number) =>
        Array.from({ length: 8760 }, (_, i) => ({
          time: (START + i) * HOUR_MS,
          level,
          flag: i % 100 ? Flag.good : Flag.bad,
        }));
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025, 1), rows(1), "ZERO");
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025, 2), rows(2), "ZERO");
      // Epoch 2's file first, as the inventory can list them.
      const files = [
        { year: 2025, epoch: 2 },
        { year: 2025, epoch: 1 },
      ];
      const got = (await readReadings(dir, s, files))!;
      assert.ok(got.times.every((t, i) => !i || t > got.times[i - 1]!));
      assert.ok(got.times.every((t, i) => got.levels[i] === (t < mid ? 1 : 2)));
      // Bad values are left out.
      assert.equal(got.times.length, 8760 - 88);
      // A file gone since the inventory listed it: no readings, so last month's row stays.
      await rm(seriesPath(dir, "levels", "b", "1", 2025, 2));
      assert.equal(await readReadings(dir, s, files), null);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compares hourly means stamped mid-hour with another series' hourly means", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = [station("a/1"), station("b/1", { lat: 54.03, interval_s: 600 })];
      // `b` every 10 minutes, and `a` the mean of each of `b`'s hours, 4.9 m higher.
      const level = (t: number) => tide(t / HOUR_MS);
      const fine = Array.from({ length: 8760 * 6 }, (_, i) => START * HOUR_MS + i * 600_000);
      const means = Array.from({ length: 8760 }, (_, h) => {
        const v = Array.from({ length: 7 }, (_, i) => level((START + h) * HOUR_MS + i * 600_000));
        const mean = v.reduce((s, x, i) => s + (i % 6 ? x : x / 2), 0) / 6;
        return { time: (START + h + 0.5) * HOUR_MS, level: mean + 4.9, flag: Flag.good };
      });
      for (const [s, rows] of [
        [a, means],
        [b, fine.map((time) => ({ time, level: level(time), flag: Flag.preliminary }))],
      ] as const) {
        await writeObservations(
          seriesPath(dir, "levels", s.source, s.source_id, 2025),
          rows,
          "ZERO",
        );
        await writeYears(dir, s.source, [
          { id: s.id, epoch: 1, year: 2025, hours: 8760, version: "v" },
        ]);
      }
      // Read on the hour, the means aren't compared at all.
      assert.deepEqual((await compareStations(dir, [a, b], 2)).rows, []);
      const { rows, failed } = await compareStations(dir, [a, b], 2, [], (s) => s.id === "a/1");
      assert.equal(failed, 0);
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.rms_m, 0);
      assert.equal(rows[0]!.lag_h, 0);
      assert.equal(rows[0]!.months, 12);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("says a pair whose hourly means agree only at an hour's shift can't have its readings measured", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = [station("a/1"), station("b/1", { lat: 54.03 })];
      // `b` every 10 minutes, and `a` the mean of each of `b`s hours, stamped an hour late.
      const level = (t: number) => tide(t / HOUR_MS);
      const fine = Array.from({ length: 8760 * 6 }, (_, i) => START * HOUR_MS + i * 600_000);
      const means = Array.from({ length: 8760 }, (_, h) => {
        const v = Array.from({ length: 7 }, (_, i) =>
          level((START + h - 1) * HOUR_MS + i * 600_000),
        );
        const mean = v.reduce((s, x, i) => s + (i % 6 ? x : x / 2), 0) / 6;
        return { time: (START + h + 0.5) * HOUR_MS, level: mean, flag: Flag.good };
      });
      for (const [s, rows] of [
        [a, means],
        [b, fine.map((time) => ({ time, level: level(time), flag: Flag.good }))],
      ] as const) {
        await writeObservations(
          seriesPath(dir, "levels", s.source, s.source_id, 2025),
          rows,
          "ZERO",
        );
        await writeYears(dir, s.source, [
          { id: s.id, epoch: 1, year: 2025, hours: 8760, version: "v" },
        ]);
      }
      let read = 0;
      const { rows } = await compareStations(
        dir,
        [a, b],
        2,
        [],
        (s) => s.id === "a/1",
        [],
        async () => (read++, null),
      );
      assert.equal(rows[0]!.lag_h, 1);
      assert.equal(read, 0);
      assert.deepEqual(readingsOf(rows[0]!), {
        ...readingsOf({} as DataMatch),
        reading_months: 0,
        reading_unmeasured: "hourly_means",
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("takes no hourly mean from a value outside the epoch", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const until = "2025-07-01T00:00:00Z";
      const a = station("a/1");
      const b = station("b/1", {
        lat: 54.03,
        epochs: [epoch({ until, state: "closed" })],
      });
      const times = Array.from({ length: 8760 * 4 }, (_, i) => START * HOUR_MS + i * 900_000);
      const means = Array.from({ length: 8760 }, (_, h) => ({
        time: (START + h + 0.5) * HOUR_MS,
        level: tide(START + h + 0.5),
        flag: Flag.good,
      }));
      // Values left in the epoch's file from its end on, 10 m off.
      const fine = times.map((time) => ({
        time,
        level: tide(time / HOUR_MS) + (time < Date.parse(until) ? 0 : 10),
        flag: Flag.good,
      }));
      for (const [s, rows] of [
        [a, means],
        [b, fine],
      ] as const) {
        await writeObservations(
          seriesPath(dir, "levels", s.source, s.source_id, 2025),
          rows,
          "ZERO",
        );
        await writeYears(dir, s.source, [
          { id: s.id, epoch: 1, year: 2025, hours: 8760, version: "v" },
        ]);
      }
      const { rows } = await compareStations(dir, [a, b], 2, [], (s) => s.id === "a/1");
      // January to June, less the last hour, whose closing value is outside the epoch.
      assert.equal(rows[0]!.months, 6);
      assert.equal(rows[0]!.hours, 181 * 24 - 1);
      assert.ok(rows[0]!.rms_m < 0.05, `${rows[0]!.rms_m}`);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads an epoch's file only within the epoch", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      // Epoch 1 closed on 1 May, though its file holds the whole year.
      const a = station("a/1", {
        epochs: [epoch({ until: "2025-05-01T00:00:00Z", state: "closed" })],
      });
      const b = station("b/1", { lat: 54.03 });
      await store(dir, [
        [a, 0],
        [b, 0],
      ]);
      assert.deepEqual((await compareStations(dir, [a, b], 2)).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row when a file or inventory is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      const previous = [match("a/1", "b/1")];
      // b's inventory lists a file the store doesn't hold.
      await store(dir, [[a, 0]]);
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      assert.deepEqual((await compareStations(dir, [a, b], 2, previous)).rows, previous);
      // c has no inventory at all.
      const c = station("c/1", { lat: 54.03 });
      const kept = [match("a/1", "c/1")];
      assert.deepEqual((await compareStations(dir, [a, c], 2, kept)).rows, kept);
      // A station missing from the lists keeps its row too.
      assert.deepEqual((await compareStations(dir, [a], 2, kept)).rows, kept);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row, as a failed read, when an inventory can't be read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [
        [a, 0],
        [b, 0],
      ]);
      await writeFile(yearsPath(dir, "b"), "not parquet");
      const previous = [match("a/1", "b/1")];
      const { rows, failed } = await compareStations(dir, [a, b], 2, previous);
      assert.deepEqual(rows, previous);
      assert.equal(failed, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row when the inventory shares no year with the record", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [
        [a, 0],
        [b, 0],
      ]);
      // A short listing left b's inventory with 2024 only.
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2024, hours: 8760, version: "v" }]);
      const previous = [match("a/1", "b/1")];
      assert.deepEqual((await compareStations(dir, [a, b], 2, previous)).rows, previous);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row when a year it compared has gone from the inventory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [
        [a, 0],
        [b, 0],
      ]);
      // Last month compared 2025 and 2026; the inventories now hold 2025 only.
      const previous = [
        match("a/1", "b/1", {
          since: "2025-01-01T00:00:00.000Z",
          until: "2027-01-01T00:00:00.000Z",
        }),
      ];
      assert.deepEqual((await compareStations(dir, [a, b], 2, previous)).rows, previous);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("passes over years since flagged to ones with values to compare", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair().map((s) => ({ ...s, first: "2021-01-01T00:00:00Z" }));
      // 2025 alone is usable. 2026 to 2028 are flagged: wholly by their counts, or, in 2026,
      // all but 100 hours of six-minute values, which only reading them shows.
      const long = { ...a!, last: "2028-12-31T00:00:00Z" };
      const other = { ...b!, last: "2028-12-31T00:00:00Z" };
      for (const s of [long, other]) {
        const files = [];
        for (const year of [2025, 2026, 2027, 2028]) {
          const from = Date.UTC(year, 0, 1);
          const six = year === 2026 && s.id === "b/1";
          const rows: Observation[] = Array.from({ length: six ? 87600 : 8760 }, (_, i) => {
            const time = from + i * (six ? 360_000 : HOUR_MS);
            const usable = year === 2025 || s.id === "a/1" || (six && i < 1000);
            return { time, level: tide(time / HOUR_MS), flag: usable ? Flag.good : Flag.suspect };
          });
          await writeObservations(
            seriesPath(dir, "levels", s.source, s.source_id, year),
            rows,
            "ZERO",
          );
          const good = rows.filter((r) => r.flag === Flag.good).length;
          const flags = [good, 0, 0, rows.length - good, 0];
          files.push({ id: s.id, epoch: 1, year, hours: 8760, flags, version: "v" });
        }
        await writeYears(dir, s.source, files);
      }
      // Last month compared the years before they were flagged.
      const previous = match("a/1", "b/1", {
        since: "2026-01-01T00:00:00.000Z",
        until: "2029-01-01T00:00:00.000Z",
      });
      const [row] = (await compareStations(dir, [long, other], 1, [previous])).rows;
      assert.equal(row!.since, "2025-01-01T00:00:00.000Z");
      assert.equal(row!.until, "2026-01-01T00:00:00.000Z");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  /** A year of hourly tide for each station, all flagged `suspect`, and the inventories' rows for them. */
  const suspect = async (dir: string, stations: StoredStation[], years: number[]) => {
    for (const s of stations) {
      for (const year of years) {
        const from = Date.UTC(year, 0, 1);
        const rows: Observation[] = Array.from({ length: 8760 }, (_, i) => ({
          time: from + i * HOUR_MS,
          level: tide(from / HOUR_MS + i),
          flag: Flag.suspect,
        }));
        const path = seriesPath(dir, "levels", s.source, s.source_id, year);
        await writeObservations(path, rows, "ZERO");
      }
      await writeYears(
        dir,
        s.source,
        years.map((year) => ({
          id: s.id,
          epoch: 1,
          year,
          hours: 8760,
          flags: [0, 0, 0, 8760, 0],
          version: "v",
        })),
      );
    }
  };

  it("keeps last month's row when its years are gone and the later ones are flagged", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair().map((s) => ({
        ...s,
        first: "2020-01-01T00:00:00Z",
        last: "2028-12-31T00:00:00Z",
      }));
      // The inventory lost 2022, which last month compared; the three it holds since are all flagged.
      await suspect(dir, [a!, b!], [2026, 2027, 2028]);
      const previous = [
        match("a/1", "b/1", {
          since: "2022-01-01T00:00:00.000Z",
          until: "2023-01-01T00:00:00.000Z",
        }),
      ];
      assert.deepEqual((await compareStations(dir, [a!, b!], 1, previous)).rows, previous);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("drops last month's row when the counts leave no year to compare", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await suspect(dir, [a, b], [2025]);
      assert.deepEqual((await compareStations(dir, [a, b], 1, [match("a/1", "b/1")])).rows, []);
      // The row goes on the values, so with a file gone it stays.
      await rm(seriesPath(dir, "levels", "b", "1", 2025));
      const previous = [match("a/1", "b/1")];
      assert.deepEqual((await compareStations(dir, [a, b], 1, previous)).rows, previous);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("compares later years again once one the row compared is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair().map((s) => ({ ...s, first: "2020-01-01T00:00:00Z" }));
      await store(dir, [
        [a!, 0],
        [b!, 0],
      ]);
      // Last month compared 2022, which the inventories no longer hold; 2025 compares now.
      const previous = match("a/1", "b/1", {
        since: "2022-01-01T00:00:00.000Z",
        until: "2023-01-01T00:00:00.000Z",
      });
      const [row] = (await compareStations(dir, [a!, b!], 1, [previous])).rows;
      assert.equal(row!.since, "2025-01-01T00:00:00.000Z");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps a row whose last year is gone when the later years are too few to compare", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair().map((s) => ({ ...s, first: "2020-01-01T00:00:00Z" }));
      // Four months of 2025: enough hours to try, under MIN_MONTHS.
      for (const s of [a!, b!]) {
        const rows: Observation[] = Array.from({ length: 2880 }, (_, i) => ({
          time: (START + i) * HOUR_MS,
          level: tide(START + i),
          flag: Flag.good,
        }));
        const path = seriesPath(dir, "levels", s.source, s.source_id, 2025);
        await writeObservations(path, rows, "ZERO");
        await writeYears(dir, s.source, [
          { id: s.id, epoch: 1, year: 2025, hours: 2880, version: "v" },
        ]);
      }
      const previous = [
        match("a/1", "b/1", {
          since: "2022-01-01T00:00:00.000Z",
          until: "2023-01-01T00:00:00.000Z",
        }),
      ];
      assert.deepEqual((await compareStations(dir, [a!, b!], 1, previous)).rows, previous);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("gives up after three years read that are short of usable hours", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair().map((s) => ({
        ...s,
        first: "2022-01-01T00:00:00Z",
        last: "2025-12-31T00:00:00Z",
      }));
      for (const s of [a!, b!]) {
        // 2022 is good; the three years since hold values ten minutes off the hour, past the minute allowed.
        for (const year of [2022, 2023, 2024, 2025]) {
          const from = Date.UTC(year, 0, 1) + (year === 2022 ? 0 : 600_000);
          const rows: Observation[] = Array.from({ length: 8000 }, (_, i) => ({
            time: from + i * HOUR_MS,
            level: tide(from / HOUR_MS + i),
            flag: Flag.good,
          }));
          const path = seriesPath(dir, "levels", s.source, s.source_id, year);
          await writeObservations(path, rows, "ZERO");
        }
        await writeYears(
          dir,
          s.source,
          [2022, 2023, 2024, 2025].map((year) => ({
            id: s.id,
            epoch: 1,
            year,
            hours: 8000,
            version: "v",
          })),
        );
      }
      assert.deepEqual((await compareStations(dir, [a!, b!], 1)).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reads only values within a minute of the hour", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [[a, 0]]);
      // b's readings are ten minutes past each hour, so none counts, and its row goes.
      const rows: Observation[] = Array.from({ length: 8760 }, (_, i) => ({
        time: (START + i) * HOUR_MS + 600_000,
        level: tide(START + i),
        flag: Flag.good,
      }));
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025), rows, "ZERO");
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      assert.deepEqual((await compareStations(dir, [a, b], 2, [match("a/1", "b/1")])).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("drops last month's row when the levels were read and no longer compare", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [[a, 0]]);
      // Four months of b's levels, under MIN_MONTHS.
      const rows: Observation[] = Array.from({ length: 2880 }, (_, i) => ({
        time: (START + i) * HOUR_MS,
        level: tide(START + i),
        flag: Flag.good,
      }));
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025), rows, "ZERO");
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 2880, version: "v" }]);
      assert.deepEqual((await compareStations(dir, [a, b], 2, [match("a/1", "b/1")])).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("tooManyStopped", () => {
  it("stops a run where at least 20, and more than 5%, stop agreeing", () => {
    assert.equal(tooManyStopped(20, 100), true);
    assert.equal(tooManyStopped(21, 410), true);
    assert.equal(tooManyStopped(19, 100), false);
    assert.equal(tooManyStopped(20, 400), false);
  });
});

describe("withoutGone", () => {
  // GESLA lists a record isDropped finds as inactive, with no products.
  const crms = station("crms/CRMS0153-H01");
  const copy = station("gesla/crms0153-crms0153-usa-crms", { products: [], status: "inactive" });
  const all = () => true;

  it("takes out a dropped record's rows, which compareStations keeps", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const previous = [match(crms.id, copy.id)];
      // Its pair is never compared again, so the run alone keeps last month's row.
      assert.deepEqual((await compareStations(dir, [crms, copy], 1, previous)).rows, previous);
      assert.deepEqual(withoutGone(previous, [crms, copy], all), []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("takes out a withheld station's rows", () => {
    const b = station("b/1");
    assert.deepEqual(
      withoutGone([match(crms.id, "b/1")], [crms, b], (id) => id !== "b/1"),
      [],
    );
  });

  it("keeps rows of a station no list holds, one with no bounds, or one listed without levels", () => {
    const unbounded = station("b/1", { first: null, last: null });
    // REFMAR lists a gauge SHOM hides with no products, and it keeps its values.
    const hidden = station("refmar/3", { products: [] });
    const rows = [match(crms.id, "b/1"), match(crms.id, "c/1"), match(crms.id, "refmar/3")];
    assert.deepEqual(withoutGone(rows, [crms, unbounded, hidden], all), rows);
  });
});

describe("the readings' thresholds", () => {
  const column = (name: string): Column => FILES.matches.columns.find((c) => c.name === name)!;
  const docs = readFileSync("docs/stations.md", "utf8")
    .split("\n")
    .find((line) => line.startsWith("4. **Levels that agree.**"))!;
  // The steps that give an hour more than one slot.
  const steps = Array.from({ length: 59 }, (_, i) => i + 1).filter((m) => slotMinutes(m) === m);
  const slotted = `${steps.slice(0, -1).join(", ")} or ${steps.at(-1)}`;
  const stated = [
    `within ${SAME_GAUGE * 100} cm`,
    `${slotted} minutes`,
    `up to ${MAX_LAG_MIN / 60} hours`,
    `within ${EQUAL_M * 1000} mm`,
    `at least ${CONFIRM_SHARE} of`,
    `at least ${CONFIRM_MARGIN} lower`,
    `${MIN_MONTHS} such months`,
  ];

  it("are the ones the file definition states", () => {
    const text = ["reading_months", "reading_confirmed"]
      .map((c) => column(c).description)
      .join(" ");
    for (const s of stated) assert.ok(text.includes(s), s);
    assert.match(
      column("reading_months").description,
      new RegExp(`it needs ${MIN_READINGS} counterparts`),
    );
    assert.match(
      column("reading_unmeasured").description,
      new RegExp(`${MIN_READINGS} readings shared`),
    );
    assert.match(
      column("reading_unmeasured").description,
      new RegExp(
        Object.keys(UNMEASURED)
          .map((k) => "`" + k + "`")
          .join(".*"),
      ),
    );
  });

  it("are the ones docs/stations.md states", () => {
    for (const s of stated) assert.ok(docs.includes(s), s);
    assert.match(docs, new RegExp(`${MIN_READINGS} of them have a counterpart`));
  });

  it("declares each slot's fields, as other lists of structs do", () => {
    const lags = column("reading_lags");
    assert.deepEqual(
      lags.fields!.map((f) => f.name),
      ["slot_min", "lag_min"],
    );
    assert.equal(
      lags.type,
      `STRUCT(${lags.fields!.map((f) => `${f.name} ${f.type}`).join(", ")})[]`,
    );
  });
});

describe("relaysOffset", () => {
  // A district series and the USGS gauge it relays, linked, and a USGS gauge nearby that isn't.
  const relay = station("usace/MVK.R", { same_as: ["usgs/1"] });
  const gauge = station("usgs/1", { same_as: ["usace/MVK.R"] });
  const other = station("usgs/2");
  const stations = [relay, gauge, other];
  const read = (months: number, confirmed: number, onTime = 0) => ({
    reading_months: months,
    reading_confirmed: confirmed,
    reading_on_time: onTime,
  });
  const of = (...rows: DataMatch[]) => Object.fromEntries(relaysOffset(stations, rows));

  it("finds a relay on another clock where its readings confirm an offset in enough months", () => {
    // Clarksdale's readings are an hour off for most of its window, then equal at the same times: the window
    // still holds the offset months, whose values the store keeps, so it stays one.
    assert.deepEqual(of(match(relay.id, gauge.id, read(35, 20, 15))), { [relay.id]: true });
    assert.deepEqual(of(match(relay.id, gauge.id, read(35, MIN_MONTHS))), { [relay.id]: true });
    // Only the copy: the gauge it relays keeps its own clock.
    assert.equal(
      relaysOffset(stations, [match(relay.id, gauge.id, read(35, 20))]).has(gauge.id),
      false,
    );
  });

  it("finds one isn't only where every month measured, at least enough, holds the readings equal at the same times", () => {
    assert.deepEqual(of(match(relay.id, gauge.id, read(MIN_MONTHS, 0, MIN_MONTHS))), {
      [relay.id]: false,
    });
    // Undecided: no month confirms but one isn't on time, as a relay partly offset, more than 3 hours off
    // or equal on too few readings is; a confirming month too few; too few measured; none measured; not
    // compared; or a row written before `reading_on_time`, whose months may be judged by another rule.
    for (const fields of [
      read(35, 0, 34),
      read(35, 0, 0),
      read(35, 1, 34),
      read(35, MIN_MONTHS - 1),
      read(MIN_MONTHS - 1, 0, MIN_MONTHS - 1),
      { reading_months: 0, reading_unmeasured: "too_few_readings" as const },
      {},
      { reading_months: 35, reading_confirmed: 20 },
      { reading_months: 35, reading_confirmed: 0 },
      // A row not compared, whatever else it holds.
      { reading_confirmed: 20, reading_on_time: 0 },
      { reading_months: null, reading_confirmed: 0, reading_on_time: 35 },
    ])
      assert.deepEqual(of(match(relay.id, gauge.id, fields)), {}, JSON.stringify(fields));
    // Nor where the pair has no row.
    assert.deepEqual(of(), {});
  });

  it("needs every linked gauge's pair on time to find one isn't, and one that confirms to find one is", () => {
    const third = station("usgs/3", { same_as: [relay.id] });
    const both = [{ ...relay, same_as: [gauge.id, third.id] }, gauge, third];
    const pairs = (...rows: DataMatch[]) => Object.fromEntries(relaysOffset(both, rows));
    const [a, b] = [
      (f: Partial<DataMatch>) => match(relay.id, gauge.id, f),
      (f: Partial<DataMatch>) => match(relay.id, third.id, f),
    ];
    assert.deepEqual(pairs(a(read(12, 0, 12)), b(read(12, 8))), { [relay.id]: true });
    assert.deepEqual(pairs(a(read(12, 0, 12)), b(read(12, 2))), {});
    assert.deepEqual(pairs(a(read(12, 0, 12)), b(read(12, 0, 12))), { [relay.id]: false });
    // A pair with no row decides nothing, as one too short to compare.
    assert.deepEqual(pairs(a(read(12, 0, 12))), {});
  });

  it("judges only a copy's pairs with an original it's linked to", () => {
    // Unlinked, as two USGS gauges near each other, or two originators linked.
    assert.deepEqual(of(match(relay.id, other.id, read(35, 20))), {});
    const twin = station("usgs/4", { same_as: ["usgs/2"] });
    assert.deepEqual(
      Object.fromEntries(
        relaysOffset(
          [{ ...other, same_as: ["usgs/4"] }, twin],
          [match("usgs/2", "usgs/4", read(35, 20))],
        ),
      ),
      {},
    );
    // GESLA's record of the gauge is a copy of it, and against the relay it shows the relay's clock, not its own.
    const record = station("gesla/r", { same_as: [relay.id, gauge.id] });
    const group = [
      { ...relay, same_as: [gauge.id, record.id] },
      { ...gauge, same_as: [relay.id, record.id] },
      record,
    ];
    assert.deepEqual(
      Object.fromEntries(
        relaysOffset(group, [
          match(record.id, relay.id, read(35, 20)),
          match(record.id, gauge.id, read(35, 0, 35)),
          match(relay.id, gauge.id, read(35, 20)),
        ]),
      ),
      { [relay.id]: true, [record.id]: false },
    );
    // A USGS gauge that serves a CRMS station's readings still gives its own on its clock, so its relay is judged.
    const crms = station("crms/1", { same_as: [relay.id, gauge.id] });
    const served = [
      { ...relay, same_as: [gauge.id, crms.id] },
      { ...gauge, same_as: [relay.id, crms.id] },
      crms,
    ];
    assert.deepEqual(
      Object.fromEntries(relaysOffset(served, [match(relay.id, gauge.id, read(35, 20))])),
      { [relay.id]: true },
    );
  });
});
