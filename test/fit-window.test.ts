import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createTidePredictor, fit as engineFit } from "@slackwater/engine";
import { CANDIDATES } from "../src/fit/candidates.ts";
import { engineVersion, fitStation, type FitContext } from "../src/fit/fit.ts";
import { LINES } from "../src/fit/names.ts";
import { emptyInputs, readSeries, Unfit } from "../src/fit/series.ts";
import { harmonicSamples } from "../src/fit/scores.ts";
import { FIT_OPTIONS, fitSamples } from "../src/fit/window.ts";
import { Flag, type Observation, type SourceMetadata, type StoredStation } from "../src/schema.ts";
import { readYearStats, writeObservations } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import type { YearRow } from "../src/store/years.ts";

const HOUR = 3_600_000;
const metadata = { id: "test", finalizes: true } as unknown as SourceMetadata;
const station = {
  id: "test/1",
  source: "test",
  source_id: "1",
  datum: "NAVD88",
  epochs: [{ id: 1, datum: "NAVD88", since: null, until: null, to_current: 0, state: "open" }],
} as unknown as StoredStation;

/** A year of hourly good values: four constituents, an annual cycle, a semiannual one that turns over each year, an offset and fixed noise of at most 1 cm. */
function yearOfValues(year: number): Observation[] {
  const predictor = createTidePredictor(
    [
      { name: "M2", amplitude: 1, phase: 30 },
      { name: "S2", amplitude: 0.3, phase: 60 },
      { name: "K1", amplitude: 0.2, phase: 120 },
      { name: "O1", amplitude: 0.15, phase: 200 },
      { name: "Sa", amplitude: 0.1, phase: 250 },
      // Opposite in alternate years, so its mean over the years is small beside their spread.
      { name: "Ssa", amplitude: 0.05, phase: year % 2 ? 40 : 220 },
    ],
    { offset: false, nodeCorrections: "schureman" },
  );
  let state = year;
  const rows: Observation[] = [];
  for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += HOUR) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    rows.push({
      time,
      level:
        predictor.getWaterLevelAtTime({ time: new Date(time) }).level +
        0.4 +
        0.01 * (state / 2 ** 31 - 1),
      flag: Flag.good,
      source_flag: Flag.good,
    });
  }
  return rows;
}

describe("fitSamples", () => {
  it("is the fit fitStation publishes: the same constants, intervals and verdicts in its rows", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-fit-window-"));
    const years = new Map<string, YearRow>();
    for (const year of [2021, 2022, 2023, 2024]) {
      const file = seriesPath(root, "levels", "test", "1", year);
      await writeObservations(file, yearOfValues(year), "NAVD88");
      const stats = (await readYearStats([file])).get(file)!;
      years.set(`test/1 1 ${year}`, { id: "test/1", epoch: 1, year, ...stats });
    }
    const context: FitContext = {
      store: root,
      metadata,
      years,
      errata: [],
      now: new Date(Date.UTC(2026, 10, 25)),
      finalYear: 2024,
      engine: engineVersion(),
    };
    const { fit, constituents: rows } = await fitStation(station, context);
    assert.equal(fit.reason, null);

    const samples = await readSeries(
      station,
      { start: Date.parse(fit.since!), end: Date.parse(fit.until!) },
      "final",
      { ...context, inputs: emptyInputs() },
    );
    const window = fitSamples(samples);
    const direct = engineFit(
      harmonicSamples(samples),
      window.fitted.filter((c) => !window.inferred.includes(c.name)).map((c) => c.name),
      { ...FIT_OPTIONS, confidence: true, dropDependent: true },
    );
    assert.equal(window.hours, fit.hours);
    assert.equal(window.z0, fit.z0_m);
    assert.equal(window.rms, fit.rms_m);
    // Sa's or Ssa's average, where dropped, is in the mean level: next to nothing over whole years.
    assert.ok(Math.abs(window.z0 - direct.offset) < 1e-4);
    assert.equal(window.rms, direct.rms);
    assert.equal(window.conditionNumber, direct.conditionNumber);
    assert.deepEqual(window.maxCoefficientCorrelation, direct.maxCoefficientCorrelation);
    assert.deepEqual(
      window.fitted.filter((c) => !window.inferred.includes(c.name)),
      direct.constituents,
    );
    assert.deepEqual(
      window.constituents.map((c) => [
        c.name,
        c.amplitude,
        c.phase,
        c.amplitudeInterval,
        c.phaseInterval,
        c.snr,
      ]),
      rows
        .filter((r) => r.kept)
        .sort(
          (a, b) =>
            window.constituents.findIndex((c) => c.name === a.name) -
            window.constituents.findIndex((c) => c.name === b.name),
        )
        .map((r) => [r.name, r.amplitude_m, r.phase_deg, r.amplitude_ci_m, r.phase_ci_deg, r.snr]),
    );
    assert.ok(window.constituents.some((c) => c.name === "Sa"));
    // The series puts candidates through every way of not being kept, so the two are compared on each.
    for (const reason of ["snr", "rayleigh", "seasonal"])
      assert.ok(
        window.verdicts.some((v) => v.reason === reason),
        `a candidate dropped for ${reason}`,
      );
    assert.deepEqual(
      window.verdicts.map(({ name, kept, reason, conflict }) => ({ name, kept, reason, conflict })),
      rows.map((r) => ({ name: r.name, kept: r.kept, reason: r.reason, conflict: r.conflict })),
    );
  });

  it("starts from the candidates it is given, with a verdict for each in their order", () => {
    const samples = [2021, 2022].flatMap((year) =>
      yearOfValues(year).map(({ time, level }) => ({ time, level })),
    );
    const list = CANDIDATES.filter((c) => ["M2", "K1", "Sa", "M4"].includes(c.name));
    const window = fitSamples(samples, { list });
    assert.deepEqual(
      window.verdicts.map((v) => v.name),
      list.map((c) => c.name),
    );
    assert.ok(window.constituents.every((c) => list.some((x) => x.name === c.name)));
    assert.ok(window.constituents.some((c) => c.name === "M2"));
  });

  it("uses the actual sparse sampling to drop a correlated comparison without rejecting the fit", () => {
    const predictor = createTidePredictor(
      [
        { name: "M2", amplitude: 0.02, phase: 30 },
        // Both lines carry signal, so SNR does not settle the choice before
        // the correlation bound tests whether the samples separate them.
        { name: "MA2", amplitude: 0.00001, phase: 80 },
      ],
      {
        offset: false,
        nodeCorrections: "schureman",
      },
    );
    // The first month of each of 15 years gives a long calendar span but never
    // observes enough of MA2's one-cycle-a-year beat with M2 to separate it.
    const samples = Array.from({ length: 15 }, (_, i) => 2005 + i).flatMap((year) =>
      Array.from({ length: 31 * 24 }, (_, hour) => {
        const time = Date.UTC(year, 0, 1) + hour * HOUR;
        return {
          time,
          level: predictor.getWaterLevelAtTime({ time: new Date(time) }).level,
        };
      }),
    );
    const list = CANDIDATES.filter((c) => ["M2", "MA2"].includes(c.name));
    const result = fitSamples(samples, { list, minSnr: 2 });
    const m2 = result.constituents.find((c) => c.name === "M2")!;
    assert.ok(Math.abs(m2.amplitude - 0.02) < 1e-4);
    assert.deepEqual(
      result.verdicts.find((v) => v.name === "MA2"),
      { name: "MA2", kept: false, reason: "correlation", conflict: "M2", snr: null },
    );
    // Januaries can't separate Sa from Ssa either, so M2 is fitted again without
    // them, and what the fit reports is that solve's.
    assert.deepEqual(
      result.constituents.map((c) => c.name),
      ["M2"],
    );
    assert.equal(result.maxCoefficientCorrelation, null);
    assert.equal(result.parameters, 3);
    assert.ok(result.conditionNumber < 2);
  });

  it("gives the record's own mean level where it keeps neither Sa nor Ssa", () => {
    const predictor = createTidePredictor([{ name: "M2", amplitude: 0.5, phase: 30 }], {
      offset: false,
      nodeCorrections: "schureman",
    });
    // Januaries 2 m up, each a few centimeters off by the weather: with no
    // other month, Sa, Ssa and the mean level trade against each other.
    const samples = Array.from({ length: 15 }, (_, i) => 2005 + i).flatMap((year, i) =>
      Array.from({ length: 31 * 24 }, (_, hour) => {
        const time = Date.UTC(year, 0, 1) + hour * HOUR;
        const weather = 0.05 * Math.sin(i * 2.4) + 0.1 * Math.sin(hour / 90 + i * 1.7);
        const tide = predictor.getWaterLevelAtTime({ time: new Date(time) }).level;
        return { time, level: 2 + tide + weather };
      }),
    );
    const list = CANDIDATES.filter((c) => c.name === "M2");
    const result = fitSamples(samples, { list });
    assert.deepEqual(
      result.constituents.map((c) => c.name),
      ["M2"],
    );
    const mean = samples.reduce((sum, s) => sum + s.level, 0) / samples.length;
    assert.ok(Math.abs(result.z0 - mean) < 0.02, `z0 ${result.z0}, the record's mean ${mean}`);
  });

  it("fits a slow line at its own height where it drops the Sa and Ssa beside it", () => {
    // Two months of each year, with 10 cm of Sta and a small wiggle that recurs
    // each year. With Sa and Ssa in the fit, meters high and canceling, Sta
    // comes out at a millimeter.
    const samples = Array.from({ length: 15 }, (_, i) => 2005 + i).flatMap((year, i) =>
      Array.from({ length: 59 * 24 }, (_, hour) => {
        const time = Date.UTC(year, 0, 1) + hour * HOUR;
        const sta = 0.1 * Math.cos((2 * Math.PI * 3 * (time - Date.UTC(2005, 0, 1))) / HOUR / 8766);
        const wiggle = 0.02 * Math.cos((2 * Math.PI * 2 * hour) / (59 * 24));
        const weather = 0.03 * Math.sin(hour / 90 + i * 1.7);
        return { time, level: 2 + sta + wiggle + weather };
      }),
    );
    const list = [
      ...CANDIDATES.filter((c) => c.name === "M2"),
      ...LINES.filter((c) => c.name === "Sta"),
    ];
    const result = fitSamples(samples, { list });
    const kept = new Map(result.constituents.map((c) => [c.name, c.amplitude]));
    assert.ok(!kept.has("Sa") && !kept.has("Ssa"));
    assert.ok(Math.abs(kept.get("Sta")! - 0.1) < 0.02, `Sta ${kept.get("Sta")}`);
  });

  it("keeps a valid sparse, microtidal fit instead of rejecting it for coverage", () => {
    const predictor = createTidePredictor(
      [
        { name: "M2", amplitude: 0.02, phase: 30 },
        { name: "K1", amplitude: 0.01, phase: 120 },
      ],
      { offset: false, nodeCorrections: "schureman" },
    );
    // Two different months rotate through the year. Coverage is sparse, but
    // the actual sample times separate and recover the offered constituents.
    const samples = Array.from({ length: 10 }, (_, i) => 2010 + i).flatMap((year, i) =>
      [i % 6, (i % 6) + 6].flatMap((month) =>
        Array.from({ length: 20 * 24 }, (_, hour) => {
          const time = Date.UTC(year, month, 1) + hour * HOUR;
          return {
            time,
            level: predictor.getWaterLevelAtTime({ time: new Date(time) }).level,
          };
        }),
      ),
    );
    const list = CANDIDATES.filter((c) => ["M2", "K1", "MA2"].includes(c.name));
    const result = fitSamples(samples, { list, minSnr: 2 });
    assert.ok(result.constituents.some((c) => c.name === "M2"));
    assert.ok(result.constituents.some((c) => c.name === "K1"));
  });

  it("refuses a record under half a year", () => {
    const samples = yearOfValues(2021)
      .slice(0, 100 * 24)
      .map(({ time, level }) => ({ time, level }));
    assert.throws(() => fitSamples(samples), Unfit);
  });
});
