import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { constituents, createTidePredictor } from "@slackwater/engine";
import { constituentsDigest } from "../src/fit/fit.ts";
import { fitDatumShift, readHarmonicFit, type FitSummary } from "../site/src/lib/harmonic-fit.ts";
import { harmonicCurve, harmonicPredictor } from "../site/src/lib/harmonic-prediction.ts";

const epoch = { id: 1, since: null, until: null, state: "open", to_current: 0 };
const station = { id: "test/one", source: "test", epochs: [epoch] };
const fit: FitSummary = {
  id: station.id,
  version: "one",
  fitted: "2026-01-01T00:00:00.000Z",
  reason: null,
  since: "2006-01-01T00:00:00Z",
  until: "2025-01-01T00:00:00Z",
  z0_m: 3,
  engine: "test",
  node_corrections: "schureman",
  held_out: 2025,
  held_out_rms_m: null,
  variance_explained: null,
  inputs: JSON.stringify({ epochs: [epoch], versions: { "1 2024": "file" } }),
  evidence_version: undefined,
  constituents_count: undefined,
  constituents_digest: undefined,
};
const row = {
  id: station.id,
  version: "one",
  fitted: fit.fitted,
  name: "M2",
  rank: 1,
  kept: true,
  inferred: false,
  amplitude_m: 1,
  phase_deg: 40,
  speed: constituents.M2.speed,
};
const read =
  (f = fit, rows = [row]) =>
  async (path: string) =>
    path.endsWith("/fits.parquet") ? [f] : rows;

describe("station harmonic fit", () => {
  it("uses only kept, version-matched constants and includes inferred rows without requiring new diagnostics", async () => {
    const r = await readHarmonicFit(station, read(fit, [row, { ...row, name: "S2", kept: false }]));
    assert.equal(r.model?.offset, 3);
    assert.deepEqual(
      r.model?.constituents.map((c) => c.name),
      ["M2"],
    );
    const inferred = await readHarmonicFit(
      station,
      read(fit, [{ ...row, inferred: true } as typeof row]),
    );
    assert.equal(inferred.model?.constituents[0].inferred, true);
  });
  it("reads legacy files that lack the new optional identity and evidence columns", async () => {
    const { fitted: _, ...legacyRow } = row;
    const result = await readHarmonicFit(station, async (path) =>
      path.endsWith("/fits.parquet") ? [fit] : [legacyRow],
    );
    assert.ok(result.model);
  });
  it("never downgrades a failed evidence read to legacy validation", async () => {
    let reads = 0;
    const result = await readHarmonicFit(station, async (_path, columns) => {
      reads++;
      if (columns.includes("evidence_version")) throw new Error("evidence read failed");
      return [row];
    });
    assert.equal(result.model, undefined);
    assert.match(result.message!, /evidence read failed/);
    assert.equal(reads, 1);
  });
  it("rereads both files on a version mismatch, but never mixes versions", async () => {
    let calls = 0;
    const r = await readHarmonicFit(station, async (path) => {
      calls++;
      return path.endsWith("/fits.parquet")
        ? [fit]
        : [{ ...row, version: calls < 3 ? "old" : "one" }];
    });
    assert.ok(r.model);
    assert.equal(calls, 4);
    const mismatch = await readHarmonicFit(station, read(fit, [{ ...row, version: "old" }]));
    assert.equal(mismatch.model, undefined);
    assert.match(mismatch.message!, /matching snapshot/);
  });
  it("refuses an incomplete or differently fitted evidence snapshot", async () => {
    const k1 = {
      ...row,
      name: "K1",
      rank: 2,
      amplitude_m: 0.5,
      speed: constituents.K1.speed,
    };
    const f = {
      ...fit,
      evidence_version: 1,
      constituents_count: 2,
      constituents_digest: constituentsDigest([row, k1]),
    };
    assert.ok((await readHarmonicFit(station, read(f, [row, k1]))).model);
    assert.equal((await readHarmonicFit(station, read(f, [row]))).model, undefined);
    assert.equal(
      (await readHarmonicFit(station, read(f, [row, { ...k1, fitted: "2026-01-02T00:00:00Z" }])))
        .model,
      undefined,
    );
  });
  it("distinguishes absent, unfittable and unreadable fits without breaking observations", async () => {
    assert.match((await readHarmonicFit(station, async () => [])).message!, /No harmonic fit/);
    assert.match(
      (await readHarmonicFit(station, read({ ...fit, reason: "too short" }))).message!,
      /too short/,
    );
    assert.match(
      (
        await readHarmonicFit(station, async () => {
          throw Error("HTTP 503");
        })
      ).message!,
      /503/,
    );
  });
  it("refuses invalid constants, corrections, mean levels and duplicate names", async () => {
    for (const rows of [
      [row, row],
      [{ ...row, amplitude_m: NaN }],
      [{ ...row, phase_deg: -1 }],
      [],
    ])
      assert.equal((await readHarmonicFit(station, read(fit, rows))).model, undefined);
    for (const f of [
      { ...fit, node_corrections: "unknown" },
      { ...fit, z0_m: null },
    ])
      assert.equal((await readHarmonicFit(station, read(f))).model, undefined);
  });
  it("retains more than 255 constituents", async () => {
    const rows = [...new Map(Object.values(constituents).map((c) => [c.name, c])).values()]
      .slice(0, 300)
      .map((c) => ({ ...row, name: c.name, speed: c.speed }));
    assert.equal((await readHarmonicFit(station, read(fit, rows))).model?.constituents.length, 300);
  });
});

describe("fit datum", () => {
  it("accepts the original epochs and a known zero change after the analysis window", () => {
    assert.equal(fitDatumShift(fit, station), 0);
    assert.equal(
      fitDatumShift(fit, {
        ...station,
        epochs: [
          { ...epoch, until: "2026-01-01", state: "closed", to_current: -2 },
          { ...epoch, id: 2, since: "2026-01-01" },
        ],
      }),
      -2,
    );
  });
  it("rejects changed analysis boundaries, held epochs and missing conversions", () => {
    for (const e of [
      { ...epoch, until: "2024-01-01" },
      { ...epoch, state: "held" },
      { ...epoch, to_current: null },
    ])
      assert.throws(() => fitDatumShift(fit, { ...station, epochs: [e] }));
    assert.throws(() => fitDatumShift({ ...fit, inputs: "{}" }, station));
  });
  it("rejects inconsistent shifts between contributing epochs", () => {
    const earlier = { ...epoch, id: 2, to_current: 1 };
    const f = {
      ...fit,
      inputs: JSON.stringify({
        epochs: [epoch, earlier],
        versions: { "1 2023": "a", "2 2024": "b" },
      }),
    };
    assert.throws(() =>
      fitDatumShift(f, { ...station, epochs: [epoch, { ...earlier, to_current: 2 }] }),
    );
  });
});

describe("browser harmonic prediction", () => {
  it("agrees with the pipeline predictor at exact UTC times and adds the fitted zero once", async () => {
    const { model } = await readHarmonicFit(station, read());
    const predict = harmonicPredictor(model!);
    const reference = createTidePredictor(model!.constituents, {
      offset: false,
      nodeCorrections: "schureman",
    });
    for (const date of ["2024-02-29T12:34:56Z", "2025-12-31T23:59:59Z", "2026-01-01T00:00:00Z"]) {
      const time = new Date(date);
      assert.ok(
        Math.abs(predict(time) - reference.getWaterLevelAtTime({ time }).level - 3) < 1e-12,
      );
    }
  });
  it("refuses unsupported names and speeds rather than silently dropping a line", async () => {
    const { model } = await readHarmonicFit(station, read());
    for (const c of [
      { ...model!.constituents[0], name: "unknown" },
      { ...model!.constituents[0], speed: 123 },
    ])
      assert.throws(() => harmonicPredictor({ ...model!, constituents: [c] }));
  });
  it("uses an exclusive UTC end, cancels superseded work and bounds long curves", async () => {
    const start = new Date("2025-12-31T23:50Z"),
      end = new Date("2026-01-01T00:10Z");
    const points = await harmonicCurve(
      () => 1,
      start,
      end,
      () => true,
    );
    assert.deepEqual(
      points.map((p) => p.time.toISOString()),
      ["2025-12-31T23:50:00.000Z", "2026-01-01T00:00:00.000Z"],
    );
    assert.deepEqual(
      await harmonicCurve(
        () => 1,
        start,
        end,
        () => false,
      ),
      [],
    );
    await assert.rejects(
      harmonicCurve(
        () => 1,
        start,
        new Date(+start + 367 * 86400e3),
        () => true,
      ),
      /one year/,
    );
  });
});
