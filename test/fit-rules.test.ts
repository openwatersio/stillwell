import assert from "node:assert/strict";
import { test } from "node:test";
import { spansOf } from "../src/fit/comparison.ts";
import { CUTS, T_TIDE, type GaugeCuts } from "../src/fit/cuts.ts";
import { constantIn, fitList, type Basis, type LabLine, type Model } from "../src/fit/lab.ts";
import { accumulate, coefficientsOf, columnsOf, emptyNormal } from "../src/fit/normal.ts";
import { measureRules, renderRules } from "../src/fit/rules-report.ts";
import {
  ARMS,
  inferred,
  L2_PARENTS,
  windowsOf,
  type ArmResult,
  type GaugeRules,
  type YearScore,
} from "../src/fit/rules.ts";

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

test("the report pairs each arm with the baseline on the same years and counts each gauge once", () => {
  const score = (year: number, rms: number): YearScore => ({
    year,
    hours: 8000,
    rms,
    species: [0, rms / 2, 0, 0, 0, 0, 0, 0],
    time_rms_min: 10,
    height_rms_m: rms,
    turns: 700,
  });
  const arm = (
    name: string,
    rms: (number | null)[],
    constants: ArmResult["constants"] = {},
  ): ArmResult => ({
    arm: name,
    base: "79",
    kept: 60,
    condition: 1.2,
    window_rms: 0.05,
    constants,
    scores: rms.map((r, i) => (r === null ? null : score(2020 + i, r))),
  });
  const gauge = (id: string, baseline: number, better: number): GaugeRules => ({
    id,
    windows: [19, 5, 5, 5].map((years, i) => ({
      years,
      end: 2020 - 3 * i,
      hours: 1000,
      arms: [
        arm("L2", [baseline, baseline, null, baseline, baseline], { L2: [0.02, 100 + i, 50] }),
        // A year the baseline lacks is not counted for the arm either.
        arm(
          "2MN2",
          [baseline - better, baseline - better, 0.5, baseline - better, baseline - better],
          {
            "2MN2": [0.02 + 0.001 * i, 100, 50],
          },
        ),
      ],
    })),
    sidelines: [
      {
        group: "L2",
        main: 0.1,
        lines: [
          {
            line: "free L2 +2p",
            observed: [-0.03, 0],
            ratio: 9,
            named: { L2: [-0.25, 0], "2MN2": [0, 0] },
          },
        ],
      },
    ],
  });
  const cuts: GaugeCuts[] = ["a/1", "b/2"].map((id) => ({
    id,
    windows: [
      {
        years: 19,
        end: 2020,
        hours: 1000,
        cuts: ["2", "12"].map((cut) => ({
          cut,
          base: "79" as const,
          kept: cut === "2" ? 70 : 60,
          unseparated: 2,
          dropped: cut === "2" ? 7 : 17,
          condition: 1.1,
          scores: [score(2020, cut === "2" ? 0.05 : 0.0501), null, null, null, null],
        })),
        decoys: {
          "79": [
            {
              name: "decoy M2 +5h",
              kind: "between" as const,
              ratio: 3,
              se: 0.0002,
              survives: [true, false] as [boolean, boolean],
            },
            {
              name: "decoy M2 −5h",
              kind: "between" as const,
              ratio: 1,
              se: 0.0002,
              survives: [false, false] as [boolean, boolean],
            },
          ],
          "138": [],
        },
      },
    ],
  }));
  const lines = [
    {
      name: "L2",
      speed: 29.5284789,
      kind: "catalog",
      doodson: [2, 1, 0, -1, 0, 0],
      compound: false,
      members: [],
      same: [],
    },
    {
      name: "2MN2",
      speed: 29.5284789,
      kind: "catalog",
      doodson: [2, 1, 0, -1, 0, 0],
      compound: true,
      members: [],
      same: [],
    },
    {
      name: "NKM2",
      speed: 29.5377626,
      kind: "catalog",
      doodson: [2, 1, 0, 1, 0, 0],
      compound: true,
      members: [],
      same: [],
    },
    {
      name: "decoy M2 +5h",
      speed: 29.19,
      kind: "decoy",
      doodson: [2, 0, 5, 0, 0, 0],
      compound: false,
      members: [],
      same: [],
    },
  ] as LabLine[];
  const basis = {
    digest: "0123456789abcdef",
    engine: "1.0.0",
    node_corrections: "schureman",
    first: 1990,
    last: 2025,
    lines,
  } as Basis;
  const info = ["a/1", "b/2"].map((id) => ({
    id,
    name: id,
    source: "a",
    final_year: 2024,
    years: [1990, 2024] as [number, number],
  }));
  const report = measureRules(
    basis,
    info,
    new Set(["a/1"]),
    [gauge("a/1", 0.1, 0.004), gauge("b/2", 0.02, -0.0002)],
    cuts,
  );
  const table = report.names.find((t) => t.years === 5 && t.base === "79")!;
  const row = table.arms.find((a) => a.arm === "2MN2")!;
  assert.equal(table.windows, 6);
  assert.equal(row.gain!.gauges, 1);
  assert.ok(Math.abs(row.gain!.mean + 4) < 1e-9);
  assert.equal(row.gain!.better, 1);
  assert.ok(Math.abs(row.rest!.mean - 0.2) < 1e-9);
  assert.equal(row.rest!.worse, 0);
  assert.equal(row.by_gap[2], null);
  assert.ok(Math.abs(row.semidiurnal! + 0.95) < 1e-9);
  assert.equal(report.sidelines[0]!.nearest, "2MN2");
  assert.deepEqual(report.same_frequency, [{ speed: 29.5284789, names: ["L2*", "2MN2"] }]);
  assert.deepEqual(report.perigee_pairs, [
    { speed: 29.5284789, lower: ["L2*", "2MN2"], upper: ["NKM2"] },
  ]);
  const cut = report.cuts[0]!;
  assert.ok(Math.abs(cut.cuts.find((c) => c.cut === "12")!.all!.mean - 0.1) < 1e-9);
  assert.deepEqual(cut.decoys[0]!.over, [0.5, 0, 0, 0]);
  assert.deepEqual(cut.decoys[0]!.survive, [0.5, 0]);
  // A line's steadiness needs three windows; the amplitude here grows a millimeter a window.
  const steady = report.steadiness.find((s) => s.years === 5 && s.line === "2MN2")!;
  assert.equal(steady.gauges, 2);
  assert.ok(steady.amplitude_cv > 0.03 && steady.amplitude_cv < 0.05);
  const text = renderRules(report);
  assert.match(text, /\| 2MN2 \| −4\.00 \| −4\.00 \|/);
  assert.match(text, /## Catalog lines two turns of the perigee apart/);
  assert.ok(!/NaN|undefined/.test(text));
});

test("windows of half a year to 19 years end five years before the last year", () => {
  const spans = spansOf(1990, 2025);
  assert.ok(spans.every((s) => s.from >= 0 && s.scored + 4 <= 2025));
  assert.deepEqual(
    spans
      .filter((s) => s.to - s.from === 38)
      .map((s) => [1990 + s.from / 2, 1990 + s.to / 2, s.scored]),
    [
      [2002, 2021, 2021],
      [1997, 2016, 2016],
      [1992, 2011, 2011],
    ],
  );
  // A half-year window that ends in July is scored from the next January.
  const half = spans.filter((s) => s.to - s.from === 1);
  assert.ok(half.some((s) => s.to % 2 === 1 && s.scored === 1990 + (s.to + 1) / 2));
  assert.ok(half.some((s) => s.to % 2 === 0 && s.scored === 1990 + s.to / 2));
});
