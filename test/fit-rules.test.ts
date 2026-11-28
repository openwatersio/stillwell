import assert from "node:assert/strict";
import { test } from "node:test";
import { CUTS, T_TIDE } from "../src/fit/cuts.ts";
import { constantIn, fitList, type Basis, type LabLine, type Model } from "../src/fit/lab.ts";
import { accumulate, coefficientsOf, columnsOf, emptyNormal } from "../src/fit/normal.ts";
import { ARMS, inferred, L2_PARENTS, windowsOf } from "../src/fit/rules.ts";

function noise(seed: number): () => number {
  let s = seed;
  const uniform = () => ((s = (s * 1664525 + 1013904223) >>> 0), (s + 0.5) / 2 ** 32);
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

const line = (name: string, speed: number): LabLine => ({
  name,
  speed,
  kind: "catalog",
  doodson: null,
  compound: false,
  members: [],
  same: [],
});

/** A basis of plain cosines and sines, a series made from some of its lines, and what `fitList` needs of them. */
function made(lines: LabLine[], hours: number, amplitudes: number[], sigma: number, seed = 1) {
  const basis = { lines } as Basis;
  const per = 2 * lines.length;
  const x = new Float64Array(hours * per);
  for (let t = 0; t < hours; t++)
    lines.forEach(({ speed }, l) => {
      x[t * per + 2 * l] = Math.cos((speed * t * Math.PI) / 180);
      x[t * per + 2 * l + 1] = Math.sin((speed * t * Math.PI) / 180);
    });
  const random = noise(seed);
  const y = Float64Array.from({ length: hours }, (_, t) =>
    amplitudes.reduce((s, a, l) => s + a * x[t * per + 2 * l]!, 1 + sigma * random()),
  );
  const normal = emptyNormal(1 + per);
  accumulate(normal, x, y);
  const residualOf = (model: Model) =>
    Float32Array.from({ length: hours }, (_, t) => {
      let p = 0;
      model.columns.forEach((c, i) => (p += model.beta[i]! * (c === 0 ? 1 : x[t * per + c - 1]!)));
      return y[t]! - p;
    });
  return { basis, normal, residualOf, hours };
}

test("a candidate the window doesn't separate from one before it is left out, unless the pair is fitted together", () => {
  const lines = [line("M2", 28.9841042), line("near", 28.99), line("S2", 30)];
  const { basis, normal, residualOf, hours } = made(lines, 24 * 30, [1, 0, 0.4], 0.05);
  const plain = fitList(basis, normal, hours, [0, 1, 2], residualOf);
  assert.deepEqual(plain.lines, [0, 2]);
  assert.deepEqual(plain.listed[1], { line: 1, kept: false, reason: "rayleigh", conflict: 0 });
  assert.ok(plain.condition < 2);
  const together = fitList(basis, normal, hours, [0, 1, 2], residualOf, {
    minRatio: 0,
    together: (a, b) => a + b === 1,
  });
  assert.deepEqual(together.lines, [0, 1, 2]);
  assert.ok(together.condition > 1e3);
});

test("a line with nothing in it fails the cut, and one held as always stays", () => {
  const lines = [
    line("M2", 28.9841042),
    line("S2", 30),
    line("K1", 15.0410686),
    line("M4", 57.9682085),
  ];
  const { basis, normal, residualOf, hours } = made(lines, 24 * 90, [1, 0.4, 0, 0], 0.1, 4);
  const fit = fitList(basis, normal, hours, [0, 1, 2, 3], residualOf, { minRatio: 12 });
  assert.deepEqual(fit.lines, [0, 1]);
  assert.equal(fit.listed[2]!.reason, "ratio");
  assert.ok(fit.ratios.get(0)! > 1000);
  const kept = fitList(basis, normal, hours, [0, 1, 2, 3], residualOf, {
    minRatio: 12,
    always: new Set([2]),
  });
  assert.deepEqual(kept.lines, [0, 1, 2]);
  const none = fitList(basis, normal, hours, [0, 1, 2, 3], residualOf, { minRatio: 0 });
  assert.deepEqual(none.lines, [0, 1, 2, 3]);
});

test("dropping weakest first keeps a line that two neighbors fitted with it had hidden", () => {
  // Three lines a third of a cycle apart over the record: fitted together their variances are
  // large, so all fail at once, while one of them alone carries the signal clearly.
  const lines = [line("a", 28.9), line("b", 28.9 + 0.166), line("c", 28.9 + 0.332)];
  const hours = 24 * 30;
  let found = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { basis, normal, residualOf } = made(lines, hours, [0.0, 0.03, 0.0], 0.1, seed);
    const options = { minRatio: 8, rayleigh: 0.3 };
    const once = fitList(basis, normal, hours, [0, 1, 2], residualOf, options);
    const stepped = fitList(basis, normal, hours, [0, 1, 2], residualOf, {
      ...options,
      stepwise: true,
    });
    assert.ok(stepped.lines.length >= once.lines.length);
    if (stepped.lines.length > once.lines.length) found++;
  }
  assert.ok(found > 0);
});

test("a fixed part is taken out before the fit and is in the model after it", () => {
  const lines = [line("M2", 28.9841042), line("L2", 29.5284789), line("2MN2", 29.5284789)];
  const { basis, normal, residualOf, hours } = made(lines, 24 * 60, [1, 0.05, 0], 0.01);
  const [c, s] = columnsOf(1);
  const [x, y] = coefficientsOf(0.03, 0);
  const fit = fitList(basis, normal, hours, [0, 2], residualOf, {
    fixed: new Map([
      [c, x],
      [s, y],
    ]),
  });
  // The series holds 0.05 on that speed; 0.03 is held as L2, so the other name takes 0.02.
  assert.ok(Math.abs(constantIn(fit.model, 2).amplitude - 0.02) < 0.002);
  assert.ok(Math.abs(constantIn(fit.model, 1).amplitude - 0.03) < 1e-12);
  assert.ok(Math.abs(constantIn(fit.model, 0).amplitude - 1) < 0.002);
});

test("the inferred L2 and 2N2 are Schureman's where the response is flat, and follow its slope", () => {
  const m2 = { amplitude: 1, phase: 100 };
  const flat = { amplitude: 0.088 / 0.4543, phase: 100 };
  const l2 = inferred("L2", m2, flat);
  assert.ok(Math.abs(l2.amplitude - 0.0126 / 0.4543) < 1e-9);
  assert.ok(Math.abs(l2.phase - 100) < 1e-9);
  const n2 = inferred("2N2", m2, flat);
  assert.ok(Math.abs(n2.amplitude - 0.0117 / 0.4543) < 1e-9);
  // N2 lagging M2 by 20° less puts L2 about 20° past M2 and 2N2 about 40° short of it.
  const tilted = { amplitude: flat.amplitude, phase: 80 };
  assert.ok(Math.abs(inferred("L2", m2, tilted).phase - 120) < 4);
  assert.ok(Math.abs(inferred("2N2", m2, tilted).phase - 60) < 8);
});

test("windows of each length end five years before the last year, back to the record's start", () => {
  const windows = windowsOf(1990, 2025);
  assert.deepEqual(
    windows.filter((w) => w.years === 19),
    [{ years: 19, end: 2021 }],
  );
  const five = windows.filter((w) => w.years === 5).map((w) => w.end);
  assert.deepEqual(five, [2021, 2018, 2015, 2012, 2009, 2006, 2003, 2000, 1997]);
  assert.ok(windows.every((w) => w.end - w.years >= 1990 && w.end + 4 <= 2025));
  assert.deepEqual(
    windowsOf(2010, 2024).filter((w) => w.years === 19),
    [],
  );
});

test("the arms and cuts are named once each, and every compound swapped has L2 in its name", () => {
  assert.equal(new Set(ARMS.map((a) => a.name)).size, ARMS.length);
  assert.equal(new Set(CUTS.map((c) => c.name)).size, CUTS.length);
  assert.ok(Math.abs(T_TIDE - 7.683) < 0.001);
  for (const name of Object.keys(L2_PARENTS)) assert.match(name, /L/);
});
