import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  compare,
  compareStations,
  confirmedShift,
  confirmsMonth,
  MIN_MONTHS,
  readingColumns,
  readMatches,
  readReadings,
  writeMatches,
  hourMeans,
  midHour,
  pairsToCompare,
  tooManyStopped,
  withoutGone,
  type DataMatch,
} from "../src/matches.ts";
import { readingLag, type MonthLag, type Readings } from "../src/reading-lag.ts";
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
    lags: [{ slot_min: 0, lag_min: -60 }],
    share: 0.9,
    share_zero: 0.3,
    ...fields,
  });
  const lags = (...each: [number, number][]) =>
    each.map(([slot_min, lag_min]) => ({ slot_min, lag_min }));

  it("takes a month mostly equal at a lag the same way as the hourly one, well more than at the same times", () => {
    assert.equal(confirmsMonth(month(), -1), true);
    // At the bounds, as the shares are stored: 0.70 against 0.50 is 0.2 higher, though floats subtract to less.
    assert.equal(confirmsMonth(month({ share: 0.7, share_zero: 0.5 }), -1), true);
    assert.equal(confirmsMonth(month({ share: 0.5, share_zero: 0.3 }), -1), true);
    // Each slot of the hour at a lag of its own, all the same way.
    assert.equal(confirmsMonth(month({ lags: lags([0, -105], [30, -120]) }), -1), true);
    for (const fields of [
      { share: 0.4999 },
      { share: 0.7, share_zero: 0.5001 },
      { lags: lags([0, 0]) },
      // The other way from the hourly lag.
      { lags: lags([0, 60]) },
      // One slot at no lag, or the other way.
      { lags: lags([0, -105], [30, 0]) },
      { lags: lags([0, -105], [30, 15]) },
      // Not measured at the same times: no baseline, so no confirmation.
      { share_zero: null },
    ])
      assert.equal(confirmsMonth(month(fields), -1), false, JSON.stringify(fields));
  });
});

describe("readingColumns", () => {
  it("is null throughout where no month could be measured", () => {
    assert.deepEqual(Object.values(readingColumns([], -1)), [null, null, null, null, null]);
  });

  const m = (month: number, lag_min: number, share: number, share_zero: number | null) => ({
    month,
    lags: [{ slot_min: 0, lag_min }],
    share,
    share_zero,
  });

  it("counts the months that confirm, and takes the medians over those alone", () => {
    // A month at the other lag, and one that only matches the most at the same times, don't count.
    const months = [
      m(0, -60, 0.9, 0.8),
      m(1, -60, 0.49, 0.1),
      m(2, 60, 0.9, 0.1),
      m(3, -60, 0.9, 0.2),
      m(4, -45, 0.8, 0.3),
      m(5, 0, 0.95, 0.95),
    ];
    assert.deepEqual(readingColumns(months, -1), {
      reading_months: 6,
      reading_confirmed: 2,
      // -60 and -45 a month each: the one nearer 0.
      reading_lags: [{ slot_min: 0, lag_min: -45 }],
      reading_share: 0.85,
      reading_share_zero: 0.25,
    });
    assert.deepEqual(readingColumns([m(0, -60, 0.4, 0.1)], -1), {
      reading_months: 1,
      reading_confirmed: 0,
      reading_lags: null,
      reading_share: null,
      reading_share_zero: null,
    });
  });

  it("gives each slot of the hour the lag most confirming months give it", () => {
    const two = (month: number, at0: number, at30: number) => ({
      month,
      lags: [
        { slot_min: 0, lag_min: at0 },
        { slot_min: 30, lag_min: at30 },
      ],
      share: 0.95,
      share_zero: 0.3,
    });
    const months = [two(0, -105, -120), two(1, -105, -120), two(2, -90, -120), two(3, -105, -105)];
    assert.deepEqual(readingColumns(months, -2).reading_lags, [
      { slot_min: 0, lag_min: -105 },
      { slot_min: 30, lag_min: -120 },
    ]);
  });

  it("confirms a shift in as many months as the levels need to decide anything", () => {
    const shifted = { rms_m: 0.03, lag_h: -1, lag_rms_m: 0.004 };
    const confirmed = (n: number) =>
      readingColumns(
        Array.from({ length: 12 }, (_, i) => m(i, -60, i < n ? 0.9 : 0.3, 0.2)),
        -1,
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
  /** Readings every `step` minutes for `days`, of `f` at each time. */
  const series = (days: number, step: number, f: (t: number) => number): Readings => {
    const times = Float64Array.from(
      { length: (days * 1440) / step },
      (_, i) => t0 + i * step * MIN,
    );
    return { times, levels: times.map((t) => Math.round(f(t) * 1000) / 1000) };
  };
  const river = (t: number) =>
    3 + Math.sin(t / (9 * 3600_000)) + 0.4 * Math.sin(t / (31 * 3600_000));

  it("finds a relay's readings stamped an hour late, month by month", () => {
    const gauge = series(90, 15, river);
    // The relay gives each reading an hour after the gauge does, a meter lower.
    const relay = series(90, 15, (t) => river(t - 60 * MIN) - 1);
    const months = readingLag(relay, gauge);
    assert.equal(months.length, 3);
    assert.deepEqual(
      months.map((x) => x.month),
      [2025 * 12, 2025 * 12 + 1, 2025 * 12 + 2],
    );
    for (const x of months) {
      // A 15-minute relay: each quarter hour a slot, all an hour late.
      assert.deepEqual(
        x.lags,
        [0, 15, 30, 45].map((slot_min) => ({ slot_min, lag_min: 60 })),
      );
      assert.equal(x.share, 1);
      assert.ok(x.share_zero! < 0.2);
    }
    assert.ok(readingLag(gauge, relay).every((x) => x.lags.every((l) => l.lag_min === -60)));
  });

  it("tries lags in steps of the finer record's", () => {
    const gauge = series(60, 5, river);
    const relay = series(60, 15, (t) => river(t + 25 * MIN));
    assert.ok(readingLag(relay, gauge).every((x) => x.lags.every((l) => l.lag_min === -25)));
  });

  it("takes the next lag where the sample's best shares too few readings", () => {
    const at = (i: number) => t0 + i * 5 * MIN;
    const level = (i: number) => Math.round(river(at(i)) * 1000) / 1000;
    // A gauge that reads for two hours in every four, so its lag is chosen on every second reading.
    const held = Array.from({ length: (31 * 1440) / 5 }, (_, i) => i).filter(
      (i) => Math.floor(i / 24) % 2 === 0,
    );
    const gauge: Readings = {
      times: Float64Array.from(held, at),
      levels: Float64Array.from(held, level),
    };
    const rows: [number, number][] = [];
    // 150 readings an hour early, each on the sample: all equal there, too few over the month.
    for (const i of held.filter((i) => i % 2 === 0).slice(0, 150))
      rows.push([at(i - 12), level(i) - 1]);
    // The rest an hour late, a quarter of them wrong, and half of those on the sample.
    for (const i of held.filter((i) => i >= 2000))
      rows.push([at(i + 12), level(i) - 1 + (i % 4 ? 0 : 0.5)]);
    const relay: Readings = {
      times: Float64Array.from(rows, (r) => r[0]),
      levels: Float64Array.from(rows, (r) => r[1]),
    };
    const months = readingLag(gauge, relay);
    assert.equal(months.length, 1);
    assert.deepEqual(months[0]!.lags, [{ slot_min: 0, lag_min: -60 }]);
    assert.equal(months[0]!.share, 0.75);
  });

  it("chooses a 1-minute record's lag on a sample, and measures it on every reading", () => {
    const gauge = series(31, 1, river);
    const relay = series(31, 1, (t) => river(t - 7 * MIN));
    const [x] = readingLag(relay, gauge);
    assert.deepEqual(x!.lags, [{ slot_min: 0, lag_min: 7 }]);
    assert.equal(x!.share, 1);
  });

  // A relay every half hour that keeps the gauge's :30 and :45 readings and stamps them :30 and :00,
  // two hours early: 120 minutes off at :30 and 105 at :00.
  const twoSlots = (t: number) => river(t + (new Date(t).getUTCMinutes() ? 120 : 105) * MIN);

  it("gives an hourly relay one slot, measured as one lag for the month", () => {
    // The shares one lag for the whole month gives these records.
    const months = readingLag(
      series(90, 60, (t) => river(t - 60 * MIN)),
      series(90, 15, river),
    );
    assert.deepEqual(months, [
      { month: 2025 * 12, lags: [{ slot_min: 0, lag_min: 60 }], share: 1, share_zero: 7 / 744 },
      {
        month: 2025 * 12 + 1,
        lags: [{ slot_min: 0, lag_min: 60 }],
        share: 1,
        share_zero: 11 / 672,
      },
      { month: 2025 * 12 + 2, lags: [{ slot_min: 0, lag_min: 60 }], share: 1, share_zero: 7 / 744 },
    ]);
  });

  it("gives each slot of a relay's hour a lag of its own", () => {
    const gauge = series(31, 15, river);
    const relay = series(31, 30, twoSlots);
    const [x] = readingLag(relay, gauge);
    assert.deepEqual(x!.lags, [
      { slot_min: 0, lag_min: -105 },
      { slot_min: 30, lag_min: -120 },
    ]);
    assert.equal(x!.share, 1);
    assert.ok(x!.share_zero! < 0.2);
    assert.equal(confirmsMonth(x!, -2), true);
  });

  it("gives a relay that is `b` its slots by the minutes of `a`'s readings they equal", () => {
    const gauge = series(31, 15, river);
    const relay = series(31, 30, twoSlots);
    const [x] = readingLag(gauge, relay);
    assert.deepEqual(x!.lags, [
      { slot_min: 30, lag_min: 120 },
      { slot_min: 45, lag_min: 105 },
    ]);
    assert.equal(x!.share, 1);
    assert.equal(confirmsMonth(x!, 2), true);
  });

  it("leaves out a slot without enough readings shared at any lag", () => {
    const gauge = series(31, 15, river);
    const every = series(31, 15, (t) => river(t - 60 * MIN));
    // A relay an hour late whose quarter-past readings stop after three days: 72, under 200.
    const keep = every.times
      .map((t, i) => i)
      .filter((i) => i % 4 !== 1 || every.times[i]! < t0 + 3 * 86_400_000);
    const relay = {
      times: Float64Array.from(keep, (i) => every.times[i]!),
      levels: Float64Array.from(keep, (i) => every.levels[i]!),
    };
    const [x] = readingLag(relay, gauge);
    assert.deepEqual(
      x!.lags,
      [0, 30, 45].map((slot_min) => ({ slot_min, lag_min: 60 })),
    );
    assert.equal(x!.share, 1);
  });

  it("finds few equal readings between gauges a river's travel time apart", () => {
    const up = series(90, 15, river);
    // Downstream an hour later, damped, with its own small wiggle.
    const down = series(90, 15, (t) => 0.8 * river(t - 60 * MIN) + 0.01 * Math.sin(t / 700_000));
    for (const x of readingLag(down, up)) assert.ok(x.share < 0.5, String(x.share));
  });

  it("leaves out a month without enough readings at a lag, and leaves the same times unmeasured without them there", () => {
    assert.deepEqual(readingLag(series(1, 15, river), series(1, 15, river)), []);
    assert.deepEqual(
      readingLag({ times: new Float64Array(), levels: new Float64Array() }, series(30, 15, river)),
      [],
    );
    // A gauge read on the hour and a quarter past, and a relay stamping its hourly readings at the half
    // hour, half an hour late: nothing shared at the same times.
    const every15 = series(31, 15, river);
    const keep = every15.times.map((_, i) => i).filter((i) => i % 4 < 2);
    const gauge = {
      times: Float64Array.from(keep, (i) => every15.times[i]!),
      levels: Float64Array.from(keep, (i) => every15.levels[i]!),
    };
    const relay = series(31, 60, river);
    relay.times.forEach((t, i) => (relay.times[i] = t + 30 * MIN));
    const [x] = readingLag(relay, gauge);
    assert.deepEqual(x!.lags, [{ slot_min: 0, lag_min: 30 }]);
    assert.equal(x!.share_zero, null);
    assert.equal(confirmsMonth(x!, 1), false);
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

  it("compares the readings of a pair level only at a whole-hour offset, and keeps them on a failed read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "matches-"));
    try {
      const [a, b] = pair();
      await store(dir, [[a, 0]]);
      // b gives a's readings an hour later.
      const rows: Observation[] = Array.from({ length: 8760 }, (_, i) => ({
        time: (START + i) * HOUR_MS,
        level: tide(START + i - 1),
        flag: Flag.good,
      }));
      await writeObservations(seriesPath(dir, "levels", "b", "1", 2025), rows, "ZERO");
      await writeYears(dir, "b", [{ id: "b/1", epoch: 1, year: 2025, hours: 8760, version: "v" }]);
      const { rows: fresh } = await compareStations(dir, [a, b], 2);
      assert.equal(fresh[0]!.lag_h, -1);
      assert.equal(fresh[0]!.reading_months, 12);
      assert.equal(fresh[0]!.reading_confirmed, 12);
      assert.deepEqual(fresh[0]!.reading_lags, [{ slot_min: 0, lag_min: -60 }]);
      // As matches.parquet holds them.
      await writeMatches(dir, fresh);
      assert.deepEqual((await readMatches(dir))[0]!.reading_lags, fresh[0]!.reading_lags);
      assert.equal(fresh[0]!.reading_share, 1);
      assert.equal(confirmedShift(fresh[0]!), true);
      // A file gone between the hourly read and the readings' leaves the shift, not compared.
      const lost = await compareStations(dir, [a, b], 2, fresh, undefined, [], async () => null);
      assert.equal(lost.rows[0]!.lag_h, -1);
      assert.equal(lost.rows[0]!.reading_months ?? null, null);
      assert.equal(lost.failed, 0);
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
