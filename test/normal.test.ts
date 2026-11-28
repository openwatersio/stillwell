import assert from "node:assert/strict";
import { test } from "node:test";
import { createTidePredictor, fit as engineFit } from "@slackwater/engine";
import { godin, noiseLevels, speciesRms } from "../src/fit/lab.ts";
import {
  accumulate,
  addNormals,
  coefficientsOf,
  columnsOf,
  constantOf,
  emptyNormal,
  nearestBand,
  ratioOf,
  residualSquares,
  solve,
  withFixed,
} from "../src/fit/normal.ts";
import { tidalResiduals } from "../src/fit/scores.ts";

const HOUR_MS = 3_600_000;

/** Columns of `lines` cosines and sines at the given speeds, in degrees per hour, over `hours`. */
function columns(speeds: number[], hours: number): Float64Array {
  const out = new Float64Array(hours * 2 * speeds.length);
  for (let t = 0; t < hours; t++)
    speeds.forEach((speed, l) => {
      const angle = (speed * t * Math.PI) / 180;
      out[t * 2 * speeds.length + 2 * l] = Math.cos(angle);
      out[t * 2 * speeds.length + 2 * l + 1] = Math.sin(angle);
    });
  return out;
}

/** A small generator, so a test's noise is the same every run. */
function noise(seed: number): () => number {
  let s = seed;
  const uniform = () => ((s = (s * 1664525 + 1013904223) >>> 0), (s + 0.5) / 2 ** 32);
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

test("a solve gives back the coefficients a series was made from, whatever blocks it is cut into", () => {
  const speeds = [28.9841042, 30, 15.0410686];
  const hours = 24 * 200;
  const x = columns(speeds, hours);
  const truth = [1.5, 0.8, -0.3, 0.2, 0.1, 0.05, -0.02];
  const y = Float64Array.from({ length: hours }, (_, t) =>
    truth.reduce((s, c, i) => s + c * (i === 0 ? 1 : x[t * 6 + i - 1]!), 0),
  );
  y[17] = NaN;
  const whole = emptyNormal(7);
  accumulate(whole, x, y);
  const parts = [0, 1, 2].map((p) => {
    const block = emptyNormal(7);
    accumulate(block, x, y, (p * hours) / 3, ((p + 1) * hours) / 3);
    return block;
  });
  const summed = addNormals(parts, 7);
  assert.equal(whole.n, hours - 1);
  assert.equal(summed.n, whole.n);
  for (const normal of [whole, summed]) {
    const solution = solve(normal, [0, 1, 2, 3, 4, 5, 6]);
    solution.beta.forEach((b, i) => assert.ok(Math.abs(b - truth[i]!) < 1e-9, `coefficient ${i}`));
    // Σy² less the fitted part, which leaves the rounding of sums of some thousands.
    assert.ok(solution.rss < 1e-9);
    assert.deepEqual(solution.dependent, []);
    assert.ok(solution.condition < 1.2);
  }
  const { amplitude, phase } = constantOf(0.8, -0.3);
  const [cos, sin] = coefficientsOf(amplitude, phase);
  assert.ok(Math.abs(cos - 0.8) < 1e-12 && Math.abs(sin + 0.3) < 1e-12);
  assert.deepEqual(columnsOf(2), [5, 6]);
});

test("a column the hours can't tell from the ones before it is left out", () => {
  const hours = 24 * 30;
  const x = columns([28.9841042, 28.9841042, 30], hours);
  const y = Float64Array.from({ length: hours }, (_, t) => 2 * x[t * 6]! + x[t * 6 + 4]!);
  const normal = emptyNormal(7);
  accumulate(normal, x, y);
  const solution = solve(normal, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(solution.dependent, [3, 4]);
  assert.deepEqual(solution.columns, [0, 1, 2, 5, 6]);
  assert.ok(Math.abs(solution.beta[1]! - 2) < 1e-9);
});

test("two lines closer than the record resolves give a large condition number", () => {
  const hours = 24 * 30;
  const near = emptyNormal(5);
  accumulate(near, columns([28.9841042, 28.99], hours), new Float64Array(hours));
  const far = emptyNormal(5);
  accumulate(far, columns([28.9841042, 30], hours), new Float64Array(hours));
  assert.ok(solve(near, [0, 1, 2, 3, 4]).condition > 1e3);
  assert.ok(solve(far, [0, 1, 2, 3, 4]).condition < 2);
});

test("the residual's squares over other hours, and a part held fixed, match the series", () => {
  const speeds = [28.9841042, 29.5284789];
  const hours = 24 * 120;
  const x = columns(speeds, hours);
  const random = noise(7);
  const y = Float64Array.from(
    { length: hours },
    (_, t) => 0.3 + x[t * 4]! + 0.2 * x[t * 4 + 3]! + 0.05 * random(),
  );
  const first = emptyNormal(5);
  accumulate(first, x, y, 0, hours / 2);
  const second = emptyNormal(5);
  accumulate(second, x, y, hours / 2, hours);
  const solution = solve(first, [0, 1, 2, 3, 4]);
  let direct = 0;
  for (let t = hours / 2; t < hours; t++) {
    let p = solution.beta[0]!;
    for (let c = 1; c < 5; c++) p += solution.beta[c]! * x[t * 4 + c - 1]!;
    direct += (y[t]! - p) ** 2;
  }
  const { squares, n } = residualSquares(second, solution);
  assert.equal(n, hours / 2);
  assert.ok(Math.abs(squares - direct) < 1e-8 * direct);

  // Holding the second line at its true size leaves the first line and the constant to fit.
  const fixed = new Map([
    [3, 0],
    [4, 0.2],
  ]);
  const held = solve(withFixed(first, fixed), [0, 1, 2]);
  assert.ok(Math.abs(held.beta[1]! - 1) < 0.01);
  assert.ok(Math.abs(held.rss - solution.rss) < 0.05 * solution.rss);
});

test("the covariance is the inverse, and a null line's ratio averages 2", () => {
  const speeds = [28.9841042, 30, 13.9430356, 57.9682085];
  const hours = 24 * 60;
  const x = columns(speeds, hours);
  const random = noise(3);
  let sum = 0;
  const runs = 200;
  for (let run = 0; run < runs; run++) {
    const y = Float64Array.from({ length: hours }, (_, t) => x[t * 8]! + random());
    const normal = emptyNormal(9);
    accumulate(normal, x, y);
    const solution = solve(normal, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    if (run === 0) {
      // Orthogonal columns of mean square one half: (XᵀX)⁻¹ is 2/n on the diagonal.
      assert.ok(Math.abs(solution.covariance(3, 3) - 2 / hours) < 0.02 / hours);
      assert.ok(Math.abs(solution.covariance(3, 4)) < 0.02 / hours);
      assert.ok(ratioOf(solution, 1, 1) > 100);
    }
    sum += ratioOf(solution, 3, 1);
  }
  assert.ok(Math.abs(sum / runs - 2) < 0.4, `mean ratio ${sum / runs}`);
});

test("white noise has a level near one in every band, and a band is picked as the engine picks it", () => {
  const random = noise(11);
  const residual = Float32Array.from({ length: 24 * 365 }, () => random());
  for (const level of noiseLevels(residual, [28.9841042])) assert.ok(level > 0.7 && level < 1.3);
  assert.equal(nearestBand(28.9841042 / 360), 2);
  assert.equal(nearestBand(0.0410686 / 360), 0);
  assert.equal(nearestBand(57.9682085 / 360), 4);
});

test("the Godin filter here is the one the scores use, and species sum to the variance", () => {
  const random = noise(5);
  const hours = 24 * 40;
  const start = Date.UTC(2020, 0, 1);
  const levels = Float32Array.from(
    { length: hours },
    (_, t) => Math.cos((28.9841042 * t * Math.PI) / 180) + 0.3 * Math.sin(t / 200) + 0.1 * random(),
  );
  levels[300] = NaN;
  const samples = [...levels].flatMap((level, t) =>
    Number.isFinite(level) ? [{ time: start + t * HOUR_MS, level }] : [],
  );
  const expected = tidalResiduals([], samples);
  const fast = godin(levels);
  let compared = 0;
  fast.forEach((x, t) => {
    const other = expected.get(start / HOUR_MS + t);
    assert.equal(Number.isFinite(x), other !== undefined, `hour ${t}`);
    if (other !== undefined) {
      assert.ok(Math.abs(x - other) < 1e-5);
      compared++;
    }
  });
  assert.ok(compared > hours - 300);
  const species = speciesRms(fast);
  // The semidiurnal band holds the line of amplitude one: an RMS of √½.
  assert.ok(Math.abs(species[1]! - Math.SQRT1_2) < 0.03);
  assert.ok(species[3]! < 0.05);
});

test("a fit from the engine's own columns is the engine's plain fit", () => {
  const names = ["M2", "S2", "N2", "K1", "O1", "L2", "MLN2S2"];
  const start = Date.UTC(2015, 0, 1);
  const hours = 24 * 400;
  const options = { offset: false, nodeCorrections: "schureman" } as const;
  const span = {
    start: new Date(start),
    end: new Date(start + hours * HOUR_MS),
    timeFidelity: 3600,
  };
  const x = new Float64Array(hours * 2 * names.length);
  names.forEach((name, l) => {
    for (const [k, phase] of [0, 90].entries()) {
      const points = createTidePredictor(
        [{ name, amplitude: 1, phase }],
        options,
      ).getTimelinePrediction(span);
      for (let t = 0; t < hours; t++) x[t * 2 * names.length + 2 * l + k] = points[t]!.level;
    }
  });
  const random = noise(23);
  const truth = [1.2, 0.4, 0.25, 0.3, 0.2, 0.05, 0.03];
  const lags = [10, 50, 350, 120, 100, 30, 200];
  const y = Float64Array.from({ length: hours }, (_, t) => {
    let level = 2 + 0.02 * random();
    names.forEach((_, l) => {
      const [c, s] = coefficientsOf(truth[l]!, lags[l]!);
      level += c * x[t * 2 * names.length + 2 * l]! + s * x[t * 2 * names.length + 2 * l + 1]!;
    });
    return level;
  });
  const normal = emptyNormal(1 + 2 * names.length);
  accumulate(normal, x, y);
  const solution = solve(
    normal,
    Array.from({ length: 1 + 2 * names.length }, (_, i) => i),
  );
  const engine = engineFit(
    [...y].map((value, t) => ({ time: new Date(start + t * HOUR_MS), value })),
    names,
    { nodeCorrections: "schureman" },
  );
  assert.ok(Math.abs(engine.offset - solution.beta[0]!) < 1e-6);
  engine.constituents.forEach((c, l) => {
    const ours = constantOf(solution.beta[1 + 2 * l]!, solution.beta[2 + 2 * l]!);
    assert.ok(Math.abs(c.amplitude - ours.amplitude) < 2e-5, `${c.name} amplitude`);
    const lag = Math.abs(((c.phase - ours.phase + 540) % 360) - 180);
    assert.ok(lag * ours.amplitude * (Math.PI / 180) < 2e-5, `${c.name} phase`);
  });
});

test("a line's ratio is the engine's, over coloured noise with a gap", () => {
  const names = ["M2", "S2", "N2", "K1", "O1", "M4"];
  const speeds = [28.9841042, 30, 28.4397295, 15.0410686, 13.9430356, 57.9682085];
  const start = Date.UTC(2015, 0, 1);
  const hours = 24 * 200;
  const options = { offset: false, nodeCorrections: "schureman" } as const;
  const span = {
    start: new Date(start),
    end: new Date(start + hours * HOUR_MS),
    timeFidelity: 3600,
  };
  const width = 2 * names.length;
  const x = new Float64Array(hours * width);
  names.forEach((name, l) => {
    for (const [k, phase] of [0, 90].entries()) {
      const points = createTidePredictor(
        [{ name, amplitude: 1, phase }],
        options,
      ).getTimelinePrediction(span);
      for (let t = 0; t < hours; t++) x[t * width + 2 * l + k] = points[t]!.level;
    }
  });
  const random = noise(31);
  const truth = [1.2, 0.4, 0.25, 0.3, 0.2, 0.01];
  let red = 0;
  const y = Float64Array.from({ length: hours }, (_, t) => {
    red = 0.9 * red + 0.05 * random();
    // The gap starts the series late and takes a stretch from the middle.
    if (t < 30 || (t > 2000 && t < 2400)) return NaN;
    let level = 2 + red;
    names.forEach((_, l) => {
      const [c, s] = coefficientsOf(truth[l]!, 40 * l);
      level += c * x[t * width + 2 * l]! + s * x[t * width + 2 * l + 1]!;
    });
    return level;
  });
  const normal = emptyNormal(1 + width);
  accumulate(normal, x, y);
  const solution = solve(
    normal,
    Array.from({ length: 1 + width }, (_, i) => i),
  );
  const residual = Float32Array.from(y, (level, t) => {
    let model = solution.beta[0]!;
    for (let c = 0; c < width; c++) model += solution.beta[1 + c]! * x[t * width + c]!;
    return level - model;
  });
  const levels = noiseLevels(residual, speeds);
  const engine = engineFit(
    [...y].flatMap((value, t) =>
      Number.isFinite(value) ? [{ time: new Date(start + t * HOUR_MS), value }] : [],
    ),
    names,
    { nodeCorrections: "schureman", confidence: true },
  );
  // Red noise stands well above white in the long-period band and below it higher up.
  assert.ok(levels[0]! > 3 && levels[4]! < 0.5);
  engine.constituents.forEach((c, l) => {
    const ours = ratioOf(solution, 1 + 2 * l, levels[nearestBand(speeds[l]! / 360)]!);
    assert.ok(Math.abs(ours / c.snr! - 1) < 1e-3, `${c.name}: ${ours} against ${c.snr}`);
  });
});
