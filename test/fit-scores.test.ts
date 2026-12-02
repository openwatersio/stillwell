import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { constituents as catalog, createTidePredictor } from "@slackwater/engine";
import {
  bandRms,
  compareConstants,
  compareCurves,
  compareTurns,
  GAP_SPAN_HOURS,
  conditioning,
  pickTurns,
  rmsOf,
  sawYear,
  scoreHeldOut,
  seasonalSpread,
  symmetricEigen,
  MAX_GAP_HOURS,
  tidalResiduals,
  varianceDifferenceSE,
  yearlyScatter,
  yearlySet,
} from "../src/fit/scores.ts";
import type { Sample } from "../src/types.ts";

const HOUR = 3_600_000;
const START = Date.UTC(2021, 0, 1);

/** `toBeCloseTo`: within 10^-digits / 2 of the expected value. */
function close(actual: number, expected: number, digits = 2) {
  assert.ok(
    Math.abs(actual - expected) < 10 ** -digits / 2,
    `expected ${actual} to be within ${10 ** -digits / 2} of ${expected}`,
  );
}

/** Hourly levels of `constituents` from START, plus `extra(hour)`. */
const series = (
  hours: number,
  constituents: { name: string; amplitude: number; phase: number }[],
  extra = (_h: number) => 0,
): Sample[] => {
  const p = createTidePredictor(constituents, { offset: false, nodeCorrections: "schureman" });
  return Array.from({ length: hours }, (_, h) => ({
    time: START + h * HOUR,
    level: p.getWaterLevelAtTime({ time: new Date(START + h * HOUR) }).level + extra(h),
  }));
};

const TIDE = [
  { name: "M2", amplitude: 1, phase: 40 },
  { name: "S2", amplitude: 0.3, phase: 80 },
  { name: "K1", amplitude: 0.2, phase: 120 },
  { name: "O1", amplitude: 0.15, phase: 200 },
];

describe("tidalResiduals", () => {
  it("is zero for the constants that made the series, after the Godin filter", () => {
    const year = series(24 * 120, TIDE, (h) => 0.5 + 0.2 * Math.sin(h / 500));
    const { rms, hours } = rmsOf(tidalResiduals(TIDE, year));
    assert.ok(rms < 2e-3);
    // The filter's 71 hours eat 35 at each end.
    assert.equal(hours, 24 * 120 - 70);
  });

  it("shows an amplitude error as its RMS", () => {
    const year = series(24 * 120, TIDE);
    const wrong = TIDE.map((c) => (c.name === "M2" ? { ...c, amplitude: 0.9 } : c));
    close(rmsOf(tidalResiduals(wrong, year)).rms, 0.1 / Math.SQRT2, 2);
  });

  it("scores a series that lacks one hour in 31, as BODC's does", () => {
    const whole = series(24 * 120, TIDE, (h) => 0.5 + 0.2 * Math.sin(h / 500));
    const wrong = TIDE.map((c) => (c.name === "M2" ? { ...c, amplitude: 0.9 } : c));
    const gappy = whole.filter((_, h) => h % 31 !== 5);
    const scored = tidalResiduals(wrong, gappy);
    // Every hour with a value, less the filter's ends; none of the missing ones.
    const inside = (h: number) => h >= 35 && h < 24 * 120 - 35;
    assert.equal(scored.size, gappy.filter((s) => inside((s.time - START) / HOUR)).length);
    assert.ok(!scored.has(START / HOUR + 36 + 31));
    close(rmsOf(scored).rms, rmsOf(tidalResiduals(wrong, whole)).rms, 3);
  });

  it("scores no hour near gaps denser than the filter reads across", () => {
    const whole = series(24 * 30, TIDE);
    // Four hours present and three missing: every run is short, and they are 4 hours apart.
    assert.equal(
      tidalResiduals(
        TIDE,
        whole.filter((_, h) => h % 7 < 4),
      ).size,
      0,
    );
    // Runs of three, 30 hours apart, are read across.
    const apart = (h: number) => [100, 133, 166].some((from) => h >= from && h < from + 3);
    assert.ok(
      tidalResiduals(
        TIDE,
        whole.filter((_, h) => !apart(h)),
      ).has(START / HOUR + 150),
    );
    // Runs of three with one hour between them are as good as one of eleven.
    const close = (h: number) => [100, 104, 108].some((from) => h >= from && h < from + 3);
    const scored = tidalResiduals(
      TIDE,
      whole.filter((_, h) => !close(h)),
    );
    for (const h of [103, 107, 80, 130]) assert.ok(!scored.has(START / HOUR + h), `hour ${h}`);
    // Hours whose 71 end before the runs, or start after them, are scored.
    assert.ok(scored.has(START / HOUR + 100 - 36));
    assert.ok(scored.has(START / HOUR + 110 + 36));
    assert.equal(GAP_SPAN_HOURS, 33);
  });

  it("refuses an hour exactly where a denser stretch comes within its 71", () => {
    const whole = series(24 * 30, TIDE);
    // Hours 200 to 232 are 33, and four of them are missing.
    const gone = new Set([200, 201, 202, 232]);
    const scored = tidalResiduals(
      TIDE,
      whole.filter((_, h) => !gone.has(h)),
    );
    const has = (h: number) => scored.has(START / HOUR + h);
    // Hour 196's 71 end at 231 and hour 236's start at 201, so neither holds the whole stretch.
    assert.deepEqual([196, 197, 235, 236].map(has), [true, false, false, true]);
    // Runs of three with 29 hours between them put four missing hours in 33.
    const runs = (h: number) => [100, 132].some((from) => h >= from && h < from + 3);
    const near = tidalResiduals(
      TIDE,
      whole.filter((_, h) => !runs(h)),
    );
    assert.ok(!near.has(START / HOUR + 117));
  });

  it("fills a gap along the line between its ends", () => {
    // A ramp has no curvature, so the filter's output equals the ramp wherever its hours are whole
    // or filled along the line, and the residual there is zero.
    const ramp = Array.from({ length: 200 }, (_, h) => ({
      time: START + h * HOUR,
      level: h / 100,
    }));
    const scored = tidalResiduals(
      [],
      ramp.filter((_, h) => h < 100 || h > 102),
    );
    assert.equal(scored.size, 200 - 70 - 3);
    for (const v of scored.values()) assert.ok(Math.abs(v) < 1e-9);
  });

  it(`reads across ${MAX_GAP_HOURS} missing hours and no more`, () => {
    const whole = series(24 * 30, TIDE);
    const without = (from: number, hours: number) =>
      whole.filter((_, h) => h < from || h >= from + hours);
    const full = 24 * 30 - 70;
    assert.equal(tidalResiduals(TIDE, without(300, MAX_GAP_HOURS)).size, full - MAX_GAP_HOURS);
    // A longer gap takes the 35 hours on each side of it too.
    assert.equal(
      tidalResiduals(TIDE, without(300, MAX_GAP_HOURS + 1)).size,
      full - (MAX_GAP_HOURS + 1) - 70,
    );
  });
});

describe("bandRms", () => {
  it("puts a semidiurnal residual in D2 alone", () => {
    const residuals = new Map(
      Array.from({ length: 24 * 365 }, (_, h) => [
        h,
        0.1 * Math.cos((2 * Math.PI * 1.93 * h) / 24),
      ]),
    );
    const bands = bandRms(residuals);
    close(bands.D2, 0.1 / Math.SQRT2, 3);
    assert.ok(bands.D1 < 1e-3);
    assert.ok(bands.D4 < 1e-3);
    assert.ok(bands.D6 < 1e-3);
  });
});

describe("tidalResiduals, off the hour", () => {
  it("puts a value in the hour nearest it", () => {
    // Values five minutes before each hour, as an hour's value can be where none is on it.
    const p = createTidePredictor(TIDE, { offset: false, nodeCorrections: "schureman" });
    const early = Array.from({ length: 24 * 10 }, (_, h) => {
      const time = START + h * HOUR - 5 * 60_000;
      return { time, level: p.getWaterLevelAtTime({ time: new Date(time) }).level };
    });
    const residuals = tidalResiduals(TIDE, early);
    assert.ok(residuals.size > 0);
    const hours = [...residuals.keys()];
    assert.equal(Math.min(...hours), START / HOUR + 35);
    assert.ok(rmsOf(residuals).rms < 1e-9);
  });

  it("scores a record stamped off the hour as it scores one on it", () => {
    const p = createTidePredictor(TIDE, { offset: false, nodeCorrections: "schureman" });
    const noise = (h: number) => 0.03 * Math.sin(h * 0.7);
    const shifted = (minutes: number) =>
      Array.from({ length: 24 * 60 }, (_, h) => {
        const time = START + h * HOUR + minutes * 60_000;
        return { time, level: p.getWaterLevelAtTime({ time: new Date(time) }).level + noise(h) };
      });
    const [on, off] = [0, 5].map((m) => rmsOf(tidalResiduals(TIDE, shifted(m))));
    assert.equal(off.hours, on.hours);
    close(off.rms, on.rms, 9);
  });
});

describe("pickTurns", () => {
  it("finds the same turns in values off the hour, each at its own time", () => {
    const p = createTidePredictor(TIDE, { offset: false, nodeCorrections: "schureman" });
    // Every third value six minutes late, and the rest five past the hour.
    const ragged = Array.from({ length: 24 * 30 }, (_, h) => {
      const time = START + h * HOUR + (h % 3 ? 5 : 11) * 60_000;
      return { time, level: p.getWaterLevelAtTime({ time: new Date(time) }).level };
    });
    const [even, uneven] = [pickTurns(series(24 * 30, TIDE), 0.1), pickTurns(ragged, 0.1)];
    const scores = compareTurns(even.slice(1, -1), uneven);
    assert.equal(scores.unmatched, 0);
    assert.ok(scores.timeRms < 2, `turn times differ by ${scores.timeRms} minutes`);
    assert.ok(scores.heightRms < 0.005);
  });

  const at = (clock: string, level: number) => ({
    time: Date.parse(`2021-01-01T${clock}:00Z`),
    level,
  });

  it("draws no turn across a missing hour, however close its neighbors' values", () => {
    // Values for hours 0, 2 and 3: the middle one is 62 minutes after the first.
    assert.deepEqual(pickTurns([at("00:29", 0), at("01:31", 2), at("03:00", 0)], 0.1), []);
  });

  it("keeps values for consecutive hours in one run, however far apart they sit", () => {
    // Values for hours 0, 1 and 2: the last is 118 minutes after the middle one.
    const turns = pickTurns([at("00:00", 0), at("00:31", 2), at("02:29", 0)], 0.1);
    assert.equal(turns.length, 1);
    assert.ok(turns[0]!.high);
  });

  it("takes the sample as the turn where a neighbor is too close to draw a parabola through", () => {
    // A centimeter's rise over two minutes, then a fall: the parabola through them would peak well above both.
    const turns = pickTurns([at("00:29", 1), at("00:31", 1.01), at("01:31", 0.5)], 0.1);
    assert.deepEqual(turns, [{ time: at("00:31", 0).time, level: 1.01, high: true }]);
  });

  it("finds the engine's high and low waters to the minute", () => {
    const turns = pickTurns(series(24 * 30, TIDE), 0.1);
    const engine = createTidePredictor(TIDE, { offset: false, nodeCorrections: "schureman" })
      .getExtremesPrediction({
        start: new Date(START + HOUR),
        end: new Date(START + 24 * 29 * HOUR),
      })
      .map((e) => ({ time: +e.time, level: e.level, high: e.high }));
    assert.ok(turns.every((t, i) => i === 0 || t.high !== turns[i - 1]!.high));
    const scores = compareTurns(engine, turns);
    assert.equal(scores.unmatched, 0);
    assert.ok(scores.timeRms < 2);
    assert.ok(scores.heightRms < 0.005);
  });

  it("ignores a wiggle smaller than the gauge's least range", () => {
    const wiggle = (h: number) => 0.02 * Math.cos((2 * Math.PI * h) / 3);
    const clean = pickTurns(series(24 * 10, [TIDE[0]!]), 0.1);
    const noisy = pickTurns(series(24 * 10, [TIDE[0]!], wiggle), 0.1);
    assert.equal(noisy.length, clean.length);
  });

  it("picks each run of hours on its own", () => {
    const s = series(24 * 10, [TIDE[0]!]).filter((_, h) => h < 100 || h >= 106);
    const turns = pickTurns(s, 0.1);
    assert.ok(turns.every((t) => t.time < START + 100 * HOUR || t.time > START + 106 * HOUR));
  });
});

describe("compareTurns", () => {
  it("measures a constant lag", () => {
    const observed = pickTurns(series(24 * 30, TIDE), 0.1);
    const late = observed.map((t) => ({ ...t, time: t.time + 10 * 60_000 }));
    const scores = compareTurns(observed, late);
    assert.equal(scores.matched, observed.length);
    close(scores.timeMean, 10, 6);
    close(scores.timeRms, 10, 6);
    assert.equal(scores.heightRms, 0);
  });
});

describe("held-out scoring", () => {
  it("scores every set with the same code, and calls a clear loser worse", () => {
    const year = series(24 * 365, TIDE, (h) => 0.03 * Math.sin(h * 0.7));
    const scores = scoreHeldOut(year, TIDE, {
      exact: { constituents: TIDE, seen: false },
      worse: {
        constituents: TIDE.map((c) => (c.name === "M2" ? { ...c, phase: c.phase + 3 } : c)),
        seen: true,
      },
    });
    const { exact, worse } = scores.others;
    assert.equal(typeof exact!.se, "number");
    assert.ok(Math.abs(exact!.rms - scores.fit.rms) <= 2 * exact!.se!);
    assert.equal(typeof worse!.se, "number");
    assert.ok(worse!.rms - scores.fit.rms > 2 * worse!.se!);
    assert.equal(worse!.seen, true);
    assert.ok(scores.fit.turns.matched > 1300);
  });

  it("can't measure the error of a year too short for two 30-day blocks", () => {
    const a = new Map([[0, 1]]);
    assert.equal(varianceDifferenceSE(a, a), null);
  });

  it("knows whether a record's analysis saw the year", () => {
    const year = [new Date("2024-01-01"), new Date("2025-01-01")] as const;
    assert.equal(sawYear({ start: "2006-01-01", end: "2020-12-31" }, ...year), false);
    assert.equal(sawYear({ start: "1915-01-01", end: "2024-03-01" }, ...year), true);
    assert.equal(sawYear(undefined, ...year), true);
    assert.equal(sawYear({ start: "unknown", end: "2024-03-01" }, ...year), true);
  });
});

describe("conditioning", () => {
  it("decomposes a symmetric matrix", () => {
    const { values } = symmetricEigen([
      [2, 1],
      [1, 2],
    ]);
    values.sort();
    close(values[0]!, 1, 12);
    close(values[1]!, 3, 12);
  });

  it("finds K1 and P1 inseparable in a month and separable in a year", () => {
    const names = ["M2", "K1", "P1"];
    const month = series(24 * 30, []);
    const year = series(24 * 365, []);
    const short = conditioning(month, names);
    const long = conditioning(year, names);
    assert.deepEqual(short.maxCorrelation!.between.sort(), ["K1", "P1"]);
    assert.ok(short.maxCorrelation!.value > 0.5);
    assert.ok(short.conditionNumber! > long.conditionNumber!);
    assert.ok(long.maxCorrelation!.value < 0.05);
  });

  it("calls a design matrix with a repeated constituent singular", () => {
    assert.deepEqual(conditioning(series(24 * 30, []), ["M2", "M2"]), {
      conditionNumber: null,
      maxCorrelation: null,
    });
  });

  it("fits each year without the whole record's weights", () => {
    const years = series(24 * 365 * 2, TIDE);
    const weights = years.map(() => 1);
    assert.equal(yearlyScatter(years, ["M2", "S2", "K1", "O1"], { weights }).years, 2);
  });
});

describe("yearly fits", () => {
  it("keep one fixed set a year separates", () => {
    assert.deepEqual(yearlySet(["M2", "S2", "K1", "N2", "T2", "S1", "P1"]), [
      "M2",
      "S2",
      "K1",
      "N2",
      "P1",
    ]);
    assert.notEqual(catalog["T2"], undefined);
  });

  it("show no scatter in a stationary tide", () => {
    const years = series(24 * 365 * 3, TIDE);
    const scatter = yearlyScatter(years, ["M2", "S2", "K1", "O1"]);
    assert.equal(scatter.years, 3);
    assert.ok(scatter.constituents["M2"]!.amplitude < 1e-4);
    assert.ok(scatter.constituents["K1"]!.phase < 0.05);
  });
});

describe("agency comparison", () => {
  it("gives differences and the ratio to our interval", () => {
    const diff = compareConstants(
      [
        {
          name: "M2",
          amplitude: 1.002,
          phase: 1,
          amplitudeInterval: 0.001,
          phaseInterval: 1,
        },
      ],
      [{ name: "M2", amplitude: 1, phase: 359 }],
    );
    assert.equal(diff.length, 1);
    const { amplitude, ratio, ...rest } = diff[0]!;
    assert.deepEqual(rest, {
      name: "M2",
      phase: 2,
      amplitudeInterval: 0.001,
      phaseInterval: 1,
    });
    close(amplitude, 0.002, 12);
    close(ratio!, 2, 9);
  });

  it("compares curves on another datum by shape", () => {
    const a = [1, 2, 3].map((x, i) => ({ time: i, level: x }));
    const b = [1, 2, 3].map((x, i) => ({ time: i, level: x + 5 }));
    assert.deepEqual(compareCurves(a, b), { n: 3, rms: 0, max: 0 });
  });
});

describe("seasonalSpread", () => {
  it("gives the yearly vectors' mean and the standard error of one component", () => {
    // Three years of Sa at 0.10 m, phases 80°, 90° and 100°.
    const spread = seasonalSpread([
      { amplitude: 0.1, phase: 80 },
      { amplitude: 0.1, phase: 90 },
      { amplitude: 0.1, phase: 100 },
    ])!;
    close(spread.phase, 90, 6);
    // The mean of three unit vectors 10° apart is cos 10°·(1 + 2)/3 shorter.
    const mean = (0.1 * (1 + 2 * Math.cos(Math.PI / 18))) / 3;
    close(spread.amplitude, mean, 9);
    const ss =
      2 * (0.1 * Math.sin(Math.PI / 18)) ** 2 +
      2 * (0.1 * Math.cos(Math.PI / 18) - mean) ** 2 +
      (0.1 - mean) ** 2;
    close(spread.scatter, Math.sqrt(ss / 4), 12);
    close(spread.se, spread.scatter / Math.sqrt(3), 12);
  });

  it("needs two years", () => {
    assert.equal(seasonalSpread([{ amplitude: 0.1, phase: 0 }]), undefined);
  });

  it("a cycle whose phase wanders from year to year has a small mean and a large error", () => {
    const spread = seasonalSpread([0, 90, 180, 270].map((phase) => ({ amplitude: 0.1, phase })))!;
    assert.ok(spread.amplitude < 1e-12);
    assert.ok(spread.amplitude < 2 * spread.se);
  });
});
