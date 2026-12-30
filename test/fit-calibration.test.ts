import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { constituents, createTidePredictor, type ConstituentDefinition } from "@slackwater/engine";
import { CANDIDATES, SHALLOW } from "../src/fit/candidates.ts";
import { Flag, type StoredStation } from "../src/schema.ts";
import { readYearStats, writeObservations } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import type { YearRow } from "../src/store/years.ts";
import { NODE_CORRECTIONS } from "../src/fit/scores.ts";
import { HARMONIC_DEFINITIONS } from "../src/sources/coops/index.ts";
import {
  candidateOf,
  difference,
  fittedFor,
  lineIn,
  median,
  analysisYears,
  checkCopy,
  MISNAMED,
  noaaConstants,
  phaseDifference,
  scatterOf,
  vectorAverage,
} from "../src/fit/calibration.ts";

const ROUNDING = { amplitude: 0.0005, phase: 0.05 };
const near = (a: number, b: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} is not ${b}`);

describe("candidateOf", () => {
  it("finds a candidate by its own name or a listed spelling, and by nothing else", () => {
    assert.equal(candidateOf("M2")?.name, "M2");
    assert.equal(candidateOf("LAM2")?.name, "lambda2");
    assert.equal(candidateOf("RHO")?.name, "rho1");
    assert.equal(candidateOf("SSA")?.name, "Ssa");
    assert.equal(candidateOf("m2"), undefined);
    assert.equal(candidateOf("CHI1")?.name, "chi1");
    assert.equal(candidateOf("SIGMA1")?.name, "sigma1");
    // NOAA's 4MSL12 isn't the line the catalog gives that name, and MP1 is on tau1's.
    assert.equal(candidateOf("4MSL12"), undefined);
    assert.equal(candidateOf("MP1")?.name, "MP1");
    assert.equal(candidateOf("no such name"), undefined);
  });

  it("gives no candidate a spelling the catalog reads as another constituent", () => {
    for (const c of [...CANDIDATES, ...SHALLOW])
      for (const spelling of c.spellings ?? []) {
        const entry = constituents[spelling];
        if (entry) assert.equal(entry.name, c.name, `${spelling} of ${c.name}`);
        assert.ok(!MISNAMED.includes(spelling), `${spelling} is misnamed in the catalog`);
      }
  });

  it("keeps the shallow-water compounds off every line and name the candidates have", () => {
    const line = (c: { doodson: number[] }) => c.doodson.slice(0, 6).join();
    const lines = new Set(CANDIDATES.map(line));
    const names = new Set(CANDIDATES.flatMap((c) => [c.name, ...(c.spellings ?? [])]));
    for (const c of SHALLOW) {
      assert.ok(!lines.has(line(c)), `${c.name} is on a candidate's line`);
      assert.ok(!names.has(c.name), `${c.name} is a candidate's name`);
      const entry = constituents[c.name];
      assert.equal(entry?.name, c.name);
      assert.ok(Math.abs(entry!.speed - c.speed) < 1e-6, c.name);
      // Speed alone doesn't tell two lines half a cycle apart, as 4MSL12 and 6MSN12 are.
      if (entry!.coefficients) assert.deepEqual(c.doodson, entry!.coefficients, c.name);
    }
    assert.equal(new Set(SHALLOW.map(line)).size, SHALLOW.length);
  });

  it("has 37 candidates from NOAA's standard list", () => {
    assert.equal(CANDIDATES.filter((c) => c.from.includes("noaa")).length, 37);
  });
});

describe("fittedFor", () => {
  const fitted = [
    { name: "M2", amplitude: 1, phase: 10 },
    { name: "NO1", amplitude: 0.01, phase: 20 },
  ];
  const verdicts = [
    { name: "M2", kept: true, reason: null, conflict: null },
    { name: "NO1", kept: true, reason: null, conflict: null },
    { name: "M1", kept: false, reason: "correlation", conflict: "NO1" },
    { name: "S2", kept: false, reason: "rayleigh", conflict: "M2" },
    { name: "K2", kept: false, reason: "correlation", conflict: "M2" },
    { name: "M4", kept: false, reason: "snr", conflict: null },
  ];

  it("gives the constituent under the agency's name", () => {
    assert.deepEqual(fittedFor("M2", fitted, verdicts), { fitted: fitted[0], sameLine: null });
  });

  it("gives the same line under the name selection kept it by", () => {
    assert.deepEqual(fittedFor("M1", fitted, verdicts), { fitted: fitted[1], sameLine: "NO1" });
  });

  it("gives the line under the name the naming rules fit it by", () => {
    const held = [...fitted, { name: "2MN2", amplitude: 0.03, phase: 40 }];
    const named = [...verdicts, { name: "L2", kept: false, reason: "named", conflict: "2MN2" }];
    assert.deepEqual(fittedFor("L2", held, named), { fitted: held[2], sameLine: "2MN2" });
  });

  it("gives no constituent for one dropped for another line, and says why", () => {
    assert.deepEqual(fittedFor("S2", fitted, verdicts), { reason: "rayleigh (M2)" });
    assert.deepEqual(fittedFor("K2", fitted, verdicts), { reason: "correlation (M2)" });
    assert.deepEqual(fittedFor("M4", fitted, verdicts), { reason: "snr" });
    assert.deepEqual(fittedFor("no such name", fitted, verdicts), { reason: "not a candidate" });
  });
});

describe("difference", () => {
  it("is the fit's minus the agency's, with the phase wrapped", () => {
    const d = difference(
      { name: "M2", amplitude: 1.01, phase: 1, amplitudeInterval: 0.02, phaseInterval: 4 },
      { name: "M2", amplitude: 1, phase: 359 },
      ROUNDING,
    );
    near(d.amplitude, 0.01);
    near(d.relative!, 0.01);
    near(d.phase!, 2);
    near(d.vector, Math.hypot(1.01 * Math.cos(Math.PI / 90) - 1, 1.01 * Math.sin(Math.PI / 90)));
    near(d.ratio!, 2 / Math.hypot(4, 0.05));
  });

  it("is outside where either difference passes its interval", () => {
    const ours = {
      name: "K1",
      amplitude: 0.1,
      phase: 50,
      amplitudeInterval: 0.001,
      phaseInterval: 1,
    };
    assert.ok(difference(ours, { name: "K1", amplitude: 0.1, phase: 52 }, ROUNDING).ratio! > 1);
    assert.ok(difference(ours, { name: "K1", amplitude: 0.103, phase: 50 }, ROUNDING).ratio! > 1);
    assert.ok(
      difference(ours, { name: "K1", amplitude: 0.1005, phase: 50.5 }, ROUNDING).ratio! < 1,
    );
  });

  it("widens the interval by the agency's rounding", () => {
    const d = difference(
      { name: "M8", amplitude: 0.0004, phase: 10, amplitudeInterval: 0.0001, phaseInterval: 5 },
      { name: "M8", amplitude: 0, phase: 0 },
      ROUNDING,
    );
    assert.equal(d.phase, null);
    assert.equal(d.relative, null);
    near(d.vector, 0.0004);
    near(d.ratio!, 0.0004 / Math.hypot(0.0001, 0.0005));
  });

  it("has no ratio without the fit's intervals", () => {
    const d = difference(
      { name: "M2", amplitude: 1, phase: 0 },
      { name: "M2", amplitude: 1, phase: 0 },
      ROUNDING,
    );
    assert.equal(d.ratio, null);
  });
});

describe("phaseDifference", () => {
  it("wraps to ±180", () => {
    assert.equal(phaseDifference(350, 10), -20);
    assert.equal(phaseDifference(10, 350), 20);
    assert.equal(phaseDifference(180, 0), -180);
  });
});

describe("NOAA's definitions", () => {
  const at = (definitions: ConstituentDefinition[] | undefined, name: string) => {
    const predictor = createTidePredictor([{ name, amplitude: 1, phase: 0 }], {
      offset: false,
      nodeCorrections: NODE_CORRECTIONS,
      ...(definitions ? { definitions } : {}),
    });
    return [2006, 2011, 2015, 2020, 2024].map(
      (y) => predictor.getWaterLevelAtTime({ time: new Date(Date.UTC(y, 4, 17, 5)) }).level,
    );
  };

  it("give SIGMA1 the curve of the compound 2O1 − P1, under either of the catalog's names for the line", () => {
    // The compound's argument and correction come from its members alone, so it shares nothing with the definition.
    const compound: ConstituentDefinition[] = [
      {
        name: "TWO_O1_LESS_P1",
        speed: 12.9271398,
        coefficients: null,
        members: [
          ["O1", 2],
          ["P1", -1],
        ],
      },
    ];
    const expected = at(compound, "TWO_O1_LESS_P1");
    for (const name of ["SIGMA1", "sigma1"])
      at(HARMONIC_DEFINITIONS, name).forEach((level, i) =>
        assert.ok(Math.abs(level - expected[i]!) < 1e-6, `${name} in year ${i}`),
      );
    // The catalog's own sigma1 takes O1's correction once, which is another curve.
    const catalog = at(undefined, "sigma1");
    assert.ok(catalog.some((level, i) => Math.abs(level - expected[i]!) > 0.01));
  });

  it("each name a line the fits compare", () => {
    for (const d of HARMONIC_DEFINITIONS) assert.ok(candidateOf(d.name), d.name);
  });
});

describe("lineIn", () => {
  const times = Array.from({ length: 24 * 200 }, (_, h) => Date.UTC(2015, 0, 1) + h * 3_600_000);
  const curve = (constants: { name: string; amplitude: number; phase: number }[], own = true) => {
    const predictor = createTidePredictor(constants, {
      offset: false,
      nodeCorrections: NODE_CORRECTIONS,
      ...(own ? { definitions: HARMONIC_DEFINITIONS } : {}),
    });
    return times.map((t) => predictor.getWaterLevelAtTime({ time: new Date(t) }).level);
  };
  const unit = (phase: number, own: boolean) =>
    curve([{ name: "sigma1", amplitude: 1, phase }], own);
  // A curve made with NOAA's SIGMA1, on a datum 1.5 m off, with its other constituents taken out.
  const line = { name: "sigma1", amplitude: 0.047, phase: 24.4 };
  const rest = [{ name: "M2", amplitude: 3.5, phase: 100 }];
  const baseCurve = curve(rest);
  const left = curve([...rest, line]).map((level, i) => level + 1.5 - baseCurve[i]!);

  it("gives a line's constant back under the definition the curve was made with, and another under another", () => {
    const own = lineIn(left, unit(0, true), unit(90, true))!;
    near(own.amplitude, 0.047, 1e-6);
    near(own.phase, 24.4, 1e-3);
    const other = lineIn(left, unit(0, false), unit(90, false))!;
    assert.ok(Math.abs(other.amplitude - 0.047) > 0.003);
  });

  it("is nothing where the two unit curves are one", () => {
    assert.equal(lineIn(left, unit(0, true), unit(0, true)), null);
  });
});

describe("scatterOf", () => {
  it("is nothing for years that agree, and needs two", () => {
    const same = scatterOf([
      { amplitude: 0.04, phase: 30 },
      { amplitude: 0.04, phase: 30 },
    ])!;
    assert.ok(Math.abs(same.amplitude - 0.04) < 1e-12 && Math.abs(same.phase - 30) < 1e-9);
    assert.ok(same.amplitude_sd < 1e-12 && same.phase_sd < 1e-9 && same.vector_sd < 1e-12);
    assert.equal(scatterOf([{ amplitude: 0.04, phase: 30 }]), null);
    assert.equal(scatterOf([]), null);
  });

  it("measures amplitude and phase about the vector average, across 0°", () => {
    const s = scatterOf([
      { amplitude: 0.03, phase: 350 },
      { amplitude: 0.05, phase: 10 },
    ])!;
    assert.ok(Math.abs(s.amplitude_sd - 0.02 / Math.SQRT2) < 1e-12);
    // Each year is about 10° from an average near 2.5°, not 170° from one near 180°.
    assert.ok(s.phase < 5 && s.phase_sd > 9 && s.phase_sd < 15);
    assert.ok(s.vector_sd > 0.01 && s.vector_sd < 0.02);
  });
});

describe("vectorAverage", () => {
  it("averages constants as vectors", () => {
    const average = vectorAverage([
      { amplitude: 1, phase: 350 },
      { amplitude: 1, phase: 10 },
    ])!;
    near(average.amplitude, Math.cos(Math.PI / 18));
    near(Math.min(average.phase, 360 - average.phase), 0, 1e-9);
    assert.equal(vectorAverage([]), null);
  });
});

describe("median", () => {
  it("is the middle value, or the mean of the middle two", () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 2, 3]), 2.5);
    assert.equal(median([]), null);
  });
});

describe("noaaConstants", () => {
  // prettier-ignore
  const NAMES = ["M2","S2","N2","K1","M4","O1","M6","MK3","S4","MN4","NU2","S6","MU2","2N2","OO1","LAM2","S1","M1","J1","MM","SSA","SA","MSF","MF","RHO","Q1","T2","R2","2Q1","P1","2SM2","M3","L2","2MK3","K2","M8","MS4"];
  const answer = (
    names = NAMES,
    comments: (i: number) => string = () => "5 years, 2014-2018.",
  ) => ({
    units: "meters",
    HarmonicConstituents: names.map((name, i) => ({
      name,
      amplitude: 0.001 * i,
      phase_GMT: i,
      comments: comments(i),
    })),
  });

  it("reads NOAA's 37 as amplitudes in meters and Greenwich lags, with the comment", () => {
    const { comment, constants } = noaaConstants("coops/1", answer());
    assert.equal(comment, "5 years, 2014-2018.");
    assert.equal(constants.length, 37);
    assert.deepEqual(constants[1], { name: "S2", amplitude: 0.001, phase: 1 });
  });

  it("refuses an answer that isn't a whole set in meters", () => {
    assert.throws(() => noaaConstants("coops/1", { ...answer(), units: "feet" }), /meters/);
    assert.throws(() => noaaConstants("coops/1", { units: "meters" }), /meters/);
    assert.throws(() => noaaConstants("coops/1", answer(NAMES.slice(1))), /lack M2/);
    assert.throws(() => noaaConstants("coops/1", answer([...NAMES, "M2"])), /twice/);
    assert.throws(() => noaaConstants("coops/1", answer([...NAMES, "RHO1"])), /twice/);
    assert.throws(
      () =>
        noaaConstants(
          "coops/1",
          answer(NAMES, (i) => (i ? "a" : "b")),
        ),
      /different comments/,
    );
    const broken = answer();
    broken.HarmonicConstituents[3]!.amplitude = NaN;
    assert.throws(() => noaaConstants("coops/1", broken), /isn't a number/);
    const negative = answer();
    negative.HarmonicConstituents[3]!.amplitude = -1;
    assert.throws(() => noaaConstants("coops/1", negative), /under zero/);
    const turned = answer();
    turned.HarmonicConstituents[3]!.phase_GMT = 999;
    assert.throws(() => noaaConstants("coops/1", turned), /outside 0 to 360/);
    // NOAA publishes a phase of 360.0.
    const full = answer();
    full.HarmonicConstituents[3]!.phase_GMT = 360;
    assert.equal(noaaConstants("coops/1", full).constants[3]!.phase, 360);
  });
});

describe("analysisYears", () => {
  it("reads the years of the comment's first sentence", () => {
    assert.deepEqual(
      analysisYears(
        "Vector Average of 5 years, 2014-2018.  Sa, Mm, and Mf from 17 years (1998-2018).",
      ),
      [2014, 2015, 2016, 2017, 2018],
    );
    assert.deepEqual(
      analysisYears(
        "Vector Averaged of 5 years (2016-2019, 2022).  MM, MF from 18 year average (2000-2022)",
      ),
      [2016, 2017, 2018, 2019, 2022],
    );
    assert.deepEqual(
      analysisYears(
        "5-year (2012-2016) Vector Averaged.  Mm, Msf, Mf from average of 20 years (1996-2016).",
      ),
      [2012, 2013, 2014, 2015, 2016],
    );
    assert.deepEqual(
      analysisYears("Vector Averaged (5-years).  Sa and SSa from 20-year analysis"),
      [],
    );
  });
});

describe("checkCopy", () => {
  const station = {
    id: "test/1",
    source: "test",
    source_id: "1",
    epochs: [{ id: 1 }, { id: 2 }],
  } as unknown as StoredStation;

  async function copy() {
    const root = mkdtempSync(join(tmpdir(), "stillwell-calibration-"));
    const years = new Map<string, YearRow>();
    for (const [epoch, year] of [
      [1, 2020],
      [2, 2021],
    ] as const) {
      const file = seriesPath(root, "levels", "test", "1", year, epoch);
      const rows = [0, 1, 2].map((h) => ({
        time: Date.UTC(year, 0, 1, h),
        level: h * 0.1,
        flag: Flag.good,
        source_flag: Flag.good,
      }));
      await writeObservations(file, rows, "NAVD88");
      const stats = (await readYearStats([file])).get(file)!;
      years.set(`test/1 ${epoch} ${year}`, { id: "test/1", epoch, year, ...stats });
    }
    return { root, years };
  }

  it("passes a copy whose inventory describes each file, in every epoch", async () => {
    const { root, years } = await copy();
    await checkCopy(root, station, years);
    // A row for a year the copy doesn't hold is the reader's to refuse.
    years.set("test/1 1 2019", { ...years.get("test/1 1 2020")!, year: 2019 });
    await checkCopy(root, station, years);
  });

  it("refuses a file with no row, and one whose row has another version", async () => {
    const { root, years } = await copy();
    const row = years.get("test/1 2 2021")!;
    years.delete("test/1 2 2021");
    await assert.rejects(checkCopy(root, station, years), /doesn't describe its files for 2021/);
    years.set("test/1 2 2021", { ...row, version: "another" });
    await assert.rejects(checkCopy(root, station, years), /2021/);
  });
});
