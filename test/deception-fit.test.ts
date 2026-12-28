import assert from "node:assert/strict";
import { test } from "node:test";
import { holdout, verifyExport } from "../scripts/deception-export.ts";
import { currentSolver } from "../scripts/deception/engine.ts";
import { vector, solve, screen, split } from "../scripts/deception-fit.ts";

test("the offline current fit uses the Slackwater IHO revision", () => {
  assert.deepEqual(currentSolver, {
    package: "@slackwater/engine",
    version: "2.0.0",
    fitVersion: 5,
  });
});

test("current bearings point toward true compass directions, including calm", () => {
  const knot = 185200 / 3600;
  assert.deepEqual(vector(0, knot, 0), { t: 0, e: 0, n: 1 });
  assert.equal(vector(0, knot, 90).e, 1);
  const oblique = vector(0, knot, 225);
  assert.ok(
    Math.abs(oblique.n + Math.SQRT1_2) < 1e-12 && Math.abs(oblique.e + Math.SQRT1_2) < 1e-12,
  );
  assert.equal(Math.hypot(vector(0, 0, 0).e, vector(0, 0, 0).n), 0);
});

function row(time: string, speed = 100) {
  return {
    utc: "2017-05-10 " + time,
    speed_cm_s: speed,
    direction_deg: 100,
    bin: 33,
    echo1: 80,
    echo2: 80,
    echo3: 80,
    echo4: 80,
    corr1: 100,
    corr2: 100,
    corr3: 100,
    corr4: 100,
  };
}
test("short step excludes both neighbors, real gap stays empty", () => {
  const a = ["17:18", "17:24", "17:30", "17:35", "17:41", "17:53", "17:59"].map((x) => row(x));
  const r = screen(a);
  assert.deepEqual(
    r.selected.map((v) => new Date(v.t).toISOString().slice(11, 16)),
    ["17:24", "17:41", "17:53"],
  );
  assert.throws(() => screen([{ ...a[0], direction_deg: null }]), /Incomplete/);
  assert.equal(screen([a[0], { ...a[1], corr1: 0 }, a[2]]).selected.length, 0);
  assert.throws(() => solve(r.selected, "month"), /coverage/);
});
test("quarantines an isolated vector jump without using held-out velocities", () => {
  const v = [row("17:12"), row("17:18", 250), row("17:24")];
  assert.equal(screen(v).selected.length, 0);
  const boundary = ["17:47", "17:53", "17:59"].map((t, i) => ({ ...v[i], utc: "2017-05-25 " + t }));
  assert.equal(screen(boundary).selected.length, 1);
});
test("two-axis fit restores a signed oscillation and constant cross-flow on off-grid timestamps", () => {
  const t0 = Date.UTC(2017, 3, 27, 0, 5);
  const a = Array.from({ length: 29 * 240 }, (_, i) => ({
    t: t0 + i * 360000,
    e: 4 * Math.cos((2 * Math.PI * i) / 124.206),
    n: 0.25,
  }));
  const model = solve(a, "sidebands");
  assert.ok(Math.abs(model.constants.azimuth - 90) < 0.001);
  assert.ok(Math.abs(model.constants.minorMeanFlow + 0.25) < 0.001);
  const grid = model.predict(t0, t0 + 86400000);
  assert.equal(grid.length, 1440);
  for (const axis of [model.constants.constituents, model.constants.minorConstituents]) {
    assert.equal(axis.length, 25);
    assert.deepEqual(
      axis
        .filter(({ name }) => ["P1", "K2", "2MN6", "2MS6"].includes(name))
        .map((c) => c.name)
        .sort(),
      ["2MN6", "2MS6"],
    );
  }
  const trial = grid.filter((_, i) => i % 6 === 0);
  assert.equal(trial.length, 240);
  const mse =
    trial.reduce((sum, v, i) => {
      assert.equal(v.t, a[i].t);
      return sum + (v.e - a[i].e) ** 2 + (v.n - a[i].n) ** 2;
    }, 0) / trial.length;
  assert.ok(Math.sqrt(mse) < 0.03);
});

test("monthly experiment exposes the unresolved S2/L2 pair and uses no inferred P1", () => {
  const series = Array.from({ length: 29 * 240 }, (_, i) => ({
    t: Date.UTC(2017, 3, 27) + i * 360000,
    e: 4 * Math.cos((2 * Math.PI * i) / 124.206),
    n: 0.25,
  }));
  const fit = solve(series, "month");
  assert.equal(fit.constants.constituents.length, 23);
  assert.ok(!fit.constants.constituents.some((x) => x.name === "P1"));
  for (const warnings of fit.resolutionWarnings)
    assert.deepEqual(
      warnings.map((w) => w.constituents.sort()),
      [["L2", "S2"]],
    );
});

test("a changed comparison model fails read-back", async (t) => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "pilot-export-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = new Map([["month-fit.json", "expected"]]);
  await writeFile(join(root, "month-fit.json"), "expected");
  await verifyExport(root, files);
  const { rename, symlink, unlink } = await import("node:fs/promises");
  const path = join(root, "month-fit.json");
  const extra = join(root, "extra");
  await writeFile(extra, "unexpected");
  await assert.rejects(verifyExport(root, files), /Unexpected comparison/);
  await unlink(extra);
  await rename(path, extra);
  await symlink(extra, path);
  await assert.rejects(verifyExport(root, files), /Unexpected comparison/);
  await unlink(path);
  await rename(extra, path);
  await writeFile(join(root, "month-fit.json"), "changed");
  await assert.rejects(verifyExport(root, files), /Changed comparison file/);
  const manifest = (version: string) => JSON.stringify({ solver: { version } });
  await writeFile(join(root, "manifest.json"), manifest("old"));
  files.set("manifest.json", manifest("current"));
  await assert.rejects(verifyExport(root, files), /Engine version/);
});

test("holdout refits ignore withheld velocities and keep off-grid timestamps", () => {
  const count = 29 * 240;
  const points = Array.from({ length: count + 7 }, (_, i) => ({
    t: split + (i - count) * 360000,
    e: 3 * Math.cos((2 * Math.PI * i) / 124.206),
    n: 0.25,
  })).filter((_, i) => i !== count + 3);
  const initial = holdout(points);
  const changed = holdout(points.map((v) => (v.t >= split ? { ...v, n: 2 } : v)));
  assert.deepEqual(initial.models, changed.models);
  assert.equal(initial.trainingSha256, changed.trainingSha256);
  assert.notEqual(initial.testSha256, changed.testSha256);
  const retrained = holdout(points.map((v, i) => (i === 0 ? { ...v, e: 0 } : v)));
  assert.equal(initial.testSha256, retrained.testSha256);
  assert.notEqual(initial.trainingSha256, retrained.trainingSha256);
  assert.notEqual(initial.models[0].refitSha256, initial.models[1].refitSha256);
  for (const [i, m] of initial.models.entries()) {
    assert.match(m.refitSha256, /^[a-f0-9]{64}$/);
    assert.notEqual(m.refitSha256, retrained.models[i].refitSha256);
  }
  assert.equal(initial.test.length, 6);
  assert.equal(initial.test[0].t, split);
  assert.equal(initial.test[3].t, split + 4 * 360000);
  assert.equal(initial.trainingLast, split - 360000);
  for (const m of initial.models) {
    assert.equal(m.vectors.length, 6);
    assert.equal(m.scheduled.length, 7);
    assert.deepEqual(
      m.scheduled.filter((_, i) => i !== 3),
      m.vectors,
    );
  }
  assert.throws(() => holdout(points.slice(0, count)), /Missing held-out/);
});

test("profile screens reject mixed depths and the pilot stays on bin 33", () => {
  const rows = ["17:18", "17:24", "17:30"].map((t) => ({ ...row(t), bin: 32 }));

  assert.throws(() => screen(rows), /Incomplete bin 33/);
});

test("verification uses the physical directory through a symlink followed by a parent segment", async (t) => {
  const { mkdtemp, rm, symlink, mkdir, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "pilot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "other", "child"), { recursive: true });
  await symlink(join(root, "other", "child"), join(root, "alias"));
  for (const part of ["", "other"]) {
    await mkdir(join(root, part, "models"));
    await writeFile(join(root, part, "models", "model"), part);
  }
  await assert.rejects(
    verifyExport(root + "/alias/../models", new Map([["model", ""]])),
    /Changed comparison file/,
  );
});

test("a symlinked CLI never reports success without checking its arguments", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtemp, rm, symlink } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "pilot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const command = join(root, "verify.ts");
  await symlink(new URL("../scripts/deception-export.ts", import.meta.url), command);
  const result = spawnSync(process.execPath, [command, "--verify"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Expected observation directory/);
});
