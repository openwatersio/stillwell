import assert from "node:assert/strict";
import { test } from "node:test";
import { createTidePredictor, selectConstituents } from "@slackwater/engine";
import { CANDIDATES } from "../src/fit/candidates.ts";
import { measureComparison, rank, renderComparison } from "../src/fit/comparison-report.ts";
import { catalogList, named, spansOf, type GaugeComparison } from "../src/fit/comparison.ts";
import { CUTS, T_TIDE, type GaugeCuts } from "../src/fit/cuts.ts";
import {
  constantIn,
  fitList,
  type Basis,
  type Lab,
  type LabLine,
  type Model,
} from "../src/fit/lab.ts";
import { accumulate, coefficientsOf, columnsOf, emptyNormal } from "../src/fit/normal.ts";
import { COMPOUNDS } from "../src/fit/residual-spectrum.ts";
import { comparable } from "../src/fit/window.ts";
import { measureRules, paired, renderRules, RMS, TIME } from "../src/fit/rules-report.ts";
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

test("a score a results file kept as null is missing, not zero", () => {
  const score = (rms: number, time: number): YearScore => ({
    year: 2020,
    hours: 8000,
    rms,
    species: [0, rms, 0, 0, 0, 0, 0, 0],
    time_rms_min: time,
    height_rms_m: rms,
    turns: 700,
  });
  // No predicted turn matched in the arm's second year, which JSON writes as null.
  const kept = JSON.parse(
    JSON.stringify({
      a: [score(0.05, 10), score(0.05, NaN)],
      b: [score(0.06, 12), score(0.06, 12)],
    }),
  ) as { a: YearScore[]; b: YearScore[] };
  assert.equal(kept.a[1]!.time_rms_min, null);
  assert.ok(Math.abs(paired([kept], TIME)! + 2) < 1e-9);
  assert.ok(Math.abs(paired([kept], RMS)! + 10) < 1e-9);
  assert.equal(paired([{ a: [null], b: [score(0.06, 12)] }], RMS), null);
});

test("a line with one dependent column goes whole, and the rest are solved again", () => {
  const lines = [line("M2", 28.9841042), line("S2", 30), line("twin", 28.9841042)];
  const { basis, normal, residualOf, hours } = made(lines, 24 * 60, [1, 0.4, 0], 0.01);
  const fit = fitList(basis, normal, hours, [0, 1, 2], residualOf, { together: () => true });
  assert.deepEqual(fit.lines, [0, 1]);
  assert.equal(fit.listed[2]!.reason, "dependent");
  assert.deepEqual(fit.solution.columns, [0, 1, 2, 3, 4]);
  assert.deepEqual(fit.solution.dependent, []);
});

test("the comparison's report judges the steadiness filter only on decoys a yearly fit holds", () => {
  const score = (rms: number): YearScore => ({
    year: 2021,
    hours: 8000,
    rms,
    species: [0, rms, rms, 0, 0, 0, 0, 0],
    time_rms_min: 10,
    height_rms_m: rms,
    turns: 700,
  });
  const span = (id: string, catalog: number): GaugeComparison => ({
    id,
    spans: [
      {
        from: 24,
        to: 62,
        scored: 2021,
        hours: 160000,
        arms: [
          { arm: "79", kept: [1, 2, 3], condition: 1.1, scores: [score(0.1)], left: null },
          {
            arm: "catalog, 7.7",
            kept: [1, 2, 3, 4],
            condition: 1.2,
            scores: [score(catalog)],
            left: { lines3: 0.007, lines: 9, beside_none: 8 },
          },
        ],
        decoys: [
          { name: "decoy M2 +5h", ratio: 9, steady: true },
          { name: "decoy M2 −5h", ratio: 9, steady: false },
          { name: "decoy M2 +5N", ratio: 20, steady: null },
          { name: "decoy S2 +5h", ratio: 1, steady: true },
        ],
      },
    ],
  });
  const basis = {
    digest: "0123456789abcdef",
    engine: "1.0.0",
    node_corrections: "schureman",
    lines: [],
  } as unknown as Basis;
  const info = ["a/1", "b/2"].map((id) => ({
    id,
    name: id,
    source: "a",
    final_year: 2025,
    years: [1990, 2025] as [number, number],
  }));
  const credits = {
    sources: {
      a: {
        name: "Agency",
        attribution: "Agency of A",
        license: "CC BY 4.0",
        license_url: "https://example.org/by",
      },
    },
    gauges: { "b/2": "Port of B" },
  };
  const report = measureComparison(
    basis,
    info,
    new Set(["a/1"]),
    [span("a/1", 0.08), span("b/2", 0.1001)],
    [],
    credits,
  );
  const table = report.tables.find((t) => t.years === 19)!;
  assert.deepEqual(table.decoys, {
    fitted: 8,
    over: [0.75, 0.75, 0.25],
    steady: 0.5,
    judged: 4,
    unjudged: 2,
  });
  const row = table.arms.find((a) => a.arm === "catalog, 7.7")!;
  assert.ok(Math.abs(row.gain!.mean + 20) < 1e-9);
  assert.ok(Math.abs(row.rest!.mean - 0.1) < 1e-9);
  assert.deepEqual(row.left.gain, [7, 8]);
  assert.equal(table.trigger, null);
  const text = renderComparison(report);
  assert.match(
    text,
    /a yearly fit holds 4, of which the steadiness filter keeps 50%; the other 2 can't be judged/,
  );
  assert.match(text, /\*\*Agency\*\* \(`a`\): Agency of A\. \[CC BY 4\.0\]/);
  assert.match(text, /`b\/2`: Port of B\./);
  assert.ok(!/NaN|undefined/.test(text));
});

test("the long list takes the candidates first and leaves out the other forms of lines they carry", () => {
  const names = [
    ...CANDIDATES.map((c) => c.name),
    ...COMPOUNDS,
    "2MN2",
    "NKM2",
    "2MK2",
    "O2",
    "NLK2",
    "M1A",
    "M1B",
    "3M2S2",
    "MnuS2",
    "Mnu4",
    "3MN4",
    "2MSN4",
    "3MNS6",
    "4MS6",
    "2Mnu6",
    "4MN6",
    "3MSN6",
    "3Mnu8",
    "KQ1x",
  ];
  const unique = [...new Set(names)];
  const lines = unique.map((name, i): LabLine => ({
    name,
    speed: 10 + i * 0.5,
    kind: "catalog",
    doodson: null,
    compound: name === "KQ1x" || name === "O2",
    members:
      name === "KQ1x"
        ? [
            ["K2", 1],
            ["Q1", -1],
          ]
        : name === "ML4"
          ? [
              ["M2", 1],
              ["L2", 1],
            ]
          : [],
    same: [],
  }));
  const fake = {
    basis: { lines },
    line: (name: string) => {
      const i = unique.indexOf(name);
      if (i < 0) throw new Error(`no ${name}`);
      return i;
    },
  } as unknown as Lab;
  const list = catalogList(fake).map((i) => unique[i]!);
  assert.deepEqual(
    list.slice(0, CANDIDATES.length),
    CANDIDATES.map((c) => c.name),
  );
  for (const out of ["M1A", "M1B", "O2", "NLK2"]) assert.ok(!list.includes(out), out);
  assert.ok(list.includes("L2") && list.includes("NO1") && list.includes("KQ1x"));
  const context = {
    lab: fake,
    id: "a/1",
    m2: { amplitude: 1, phase: 100 },
    n2: { amplitude: 0.2, phase: 80 },
  };
  const long = named({ ...context, span: { from: 0, to: 38, scored: 2009 } }, catalogList(fake));
  const longNames = long.candidates.map((i) => unique[i]!);
  for (const out of ["L2", "NO1", "ML4"]) assert.ok(!longNames.includes(out), out);
  for (const name of ["2MN2", "NKM2", "2N2", "2MK2", "M1", "3MN4"])
    assert.ok(longNames.includes(name), name);
  assert.equal(new Set(long.candidates).size, long.candidates.length);
  assert.equal(long.options?.fixed, undefined);
  // A window too short to separate the pairs holds L2 and 2N2 fixed and fits the compounds.
  const short = named({ ...context, span: { from: 0, to: 2, scored: 1991 } }, catalogList(fake));
  const shortNames = short.candidates.map((i) => unique[i]!);
  // NKM2 stays a candidate as a catalog line, for the Rayleigh test to leave out beside 2MN2.
  assert.ok(!shortNames.includes("2N2") && shortNames.includes("2MK2"));
  assert.ok(shortNames.indexOf("2MN2") < shortNames.indexOf("NKM2"));
  assert.equal(short.options!.fixed!.size, 4);
});

test("lines held as always aren't tested by Rayleigh, and under two years aren't predicted with", () => {
  const lines = [line("Sa", 0.0410686), line("Ssa", 0.0821373), line("M2", 28.9841042)];
  // A common year is a few hours short of a cycle between Sa and Ssa.
  const { basis, normal, residualOf, hours } = made(lines, 24 * 365, [0.1, 0.05, 1], 0.05);
  const tested = fitList(basis, normal, hours - 1, [0, 1, 2], residualOf, { minRatio: 0 });
  assert.deepEqual(tested.listed[1], { line: 1, kept: false, reason: "rayleigh", conflict: 0 });
  const held = fitList(basis, normal, hours - 1, [0, 1, 2], residualOf, {
    always: new Set([0, 1]),
  });
  assert.deepEqual([...held.lines].sort(), [0, 1, 2]);
  assert.ok(held.listed.every((l) => l.kept));
  // Under two years a held line is fitted and left out of the model, as the store leaves Sa and Ssa.
  assert.ok(held.solution.beta.slice(1, 5).some((b) => Math.abs(b) > 0.01));
  assert.ok(constantIn(held.model, 0).amplitude === 0 && constantIn(held.model, 1).amplitude === 0);
  assert.ok(constantIn(held.model, 2).amplitude > 0.9);
  const long = made(lines, 24 * 365 * 2, [0.1, 0.05, 1], 0.05);
  const two = fitList(long.basis, long.normal, long.hours - 1, [0, 1, 2], long.residualOf, {
    always: new Set([0, 1]),
  });
  assert.ok(Math.abs(constantIn(two.model, 0).amplitude - 0.1) < 0.01);
  // A line with no comparison of its own is still tested against a held one.
  const beside = [line("Sa", 0.0410686), line("near", 0.05), line("M2", 28.9841042)];
  const other = made(beside, 24 * 365, [0.1, 0.05, 1], 0.05);
  const fit = fitList(other.basis, other.normal, other.hours - 1, [0, 1, 2], other.residualOf, {
    minRatio: 0,
    always: new Set([0]),
  });
  assert.deepEqual(fit.listed[1], { line: 1, kept: false, reason: "rayleigh", conflict: 0 });
});

test("the candidates a list fit keeps are the ones the engine's selection keeps", () => {
  const candidates = CANDIDATES.filter((c) => c.name !== "Sa" && c.name !== "Ssa");
  const lines = candidates.map((c) => line(c.name, c.speed));
  const index = new Map(candidates.map((c, l) => [c.name, l]));
  const start = Date.UTC(2015, 0, 1);
  const hours = 24 * 200;
  const options = { offset: false, nodeCorrections: "schureman" } as const;
  const span = {
    start: new Date(start),
    end: new Date(start + hours * 3_600_000),
    timeFidelity: 3600,
  };
  const per = 2 * lines.length;
  const x = new Float64Array(hours * per);
  candidates.forEach(({ name }, l) => {
    for (const [k, phase] of [0, 90].entries()) {
      const points = createTidePredictor(
        [{ name, amplitude: 1, phase }],
        options,
      ).getTimelinePrediction(span);
      for (let t = 0; t < hours; t++) x[t * per + 2 * l + k] = points[t]!.level;
    }
  });
  const random = noise(5);
  // Every third candidate has a tide in it, smaller down the list.
  const y = Float64Array.from({ length: hours }, (_, t) => {
    let level = 1 + 0.03 * random();
    for (let l = 0; l < lines.length; l += 3) level += (0.5 / (1 + l)) * x[t * per + 2 * l]!;
    return level;
  });
  const normal = emptyNormal(1 + per);
  accumulate(normal, x, y);
  const residualOf = (model: Model) =>
    Float32Array.from({ length: hours }, (_, t) => {
      let p = 0;
      model.columns.forEach((c, i) => (p += model.beta[i]! * (c === 0 ? 1 : x[t * per + c - 1]!)));
      return y[t]! - p;
    });
  const times = Array.from({ length: hours }, (_, t) => start + t * 3_600_000);
  const { selection } = selectConstituents(
    times.map((time, t) => ({ time: new Date(time), value: y[t]! })),
    { candidates: comparable(candidates, times), nodeCorrections: "schureman" },
  );
  const ours = fitList(
    { lines } as Basis,
    normal,
    hours - 1,
    lines.map((_, l) => l),
    residualOf,
    {
      comparison: (l) => {
        const name = candidates[l]!.comparison;
        return name === undefined ? undefined : index.get(name);
      },
    },
  );
  const kept = selection.filter((s) => s.kept).map((s) => s.name);
  assert.ok(kept.length > 20 && kept.length < candidates.length - 10);
  assert.ok(
    selection.some((s) => s.reason === "rayleigh") && selection.some((s) => s.reason === "snr"),
  );
  assert.deepEqual(ours.lines.map((l) => lines[l]!.name).sort(), [...kept].sort());
  for (const s of selection) {
    const listed = ours.listed[index.get(s.name)!]!;
    assert.equal(listed.kept, s.kept, s.name);
    if (s.reason === "rayleigh") assert.equal(lines[listed.conflict!]!.name, s.conflict, s.name);
  }
});

test("the decision rule takes the shortest list it can't tell from the best", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const arm = (name: string, kept: number, values: number[]) => ({
    arm: name,
    kept,
    by_id: new Map(ids.map((id, i) => [id, values[i]!] as const)),
  });
  const { ranking, choice } = rank([
    arm("79", 70, [0, 0, 0, 0, 0, 0]),
    arm("138", 120, [-5, -4, -6, -5, -4, -6]),
    // Better than the 138 by a steady 2 mm: a real difference.
    arm("long, no cut", 320, [-7, -6, -8, -7, -6, -8]),
    // The same to within its scatter, with fewer lines.
    arm("long, 7.7", 200, [-7.02, -5.97, -8.01, -6.99, -6.02, -7.98]),
    // Scored at a part of the gauges, so not ranked.
    { arm: "partial", kept: 10, by_id: new Map([["a", -50]]) },
  ]);
  assert.deepEqual(
    ranking.map((r) => [r.arm, r.tied]),
    [
      ["long, no cut", true],
      ["long, 7.7", true],
      ["138", false],
      ["79", false],
    ],
  );
  assert.equal(choice, "long, 7.7");
  const row = ranking.find((r) => r.arm === "138")!;
  assert.ok(Math.abs(row.from_best - 2) < 1e-9 && row.from_best_se < 1e-9);
  assert.ok(Math.abs(row.se - Math.sqrt(0.8 / 6)) < 1e-9);
  assert.deepEqual(rank([]), { ranking: [], choice: null });
});
