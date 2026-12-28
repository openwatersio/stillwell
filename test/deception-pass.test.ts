import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, mkdir, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkRights,
  validRequest,
  writePilot,
  readBack,
  checkedMinute,
  temporaryRoot,
  checkDirectory,
  inWindow,
  observation,
  samplingEvidence,
  verifySampling,
  run,
} from "../scripts/deception-pass.ts";
import { fetchText, setTransport } from "../src/http.ts";

// First detailed response, PUG1701 bin 33 on April 20 (NOAA NOS CO-OPS).
const sample = {
  t: "2017-04-20 18:12",
  s: "50.2",
  d: "162",
  b: "33",
  echo1: "49",
  echo2: "49",
  echo3: "51",
  echo4: "51",
  corr1: "45",
  corr2: "25",
  corr3: "35",
  corr4: "33",
};

test("preserves the measured vector and beam diagnostics together", () => {
  assert.deepEqual(observation(sample), {
    utc: sample.t,
    speed_cm_s: 50.2,
    direction_deg: 162,
    bin: 33,
    echo1: 49,
    echo2: 49,
    echo3: 51,
    echo4: 51,
    corr1: 45,
    corr2: 25,
    corr3: 35,
    corr4: 33,
  });
  assert.equal(observation({ ...sample, s: "0" }).speed_cm_s, 0);
  for (const change of [{ b: "34" }, { s: "" }, { d: " " }, { corr2: "NaN" }])
    assert.throws(() => observation({ ...sample, ...change }), /incomplete/);
});

test("uses inclusive observed bounds without snapping timestamps", () => {
  assert.deepEqual(
    ["2017-04-26 17:12", "2017-04-26 17:18", "2017-05-27 17:59", "2017-05-27 18:05"].map(inWindow),
    [false, true, true, false],
  );
});

test("refuses overlapping local stores including symlinks", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pilot-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const alias = root + "/alias";
  await symlink(root, alias);
  for (const store of [root, alias, tmpdir(), join(root, "restricted")])
    assert.throws(() => checkDirectory(root, [store]), /overlaps/);
  checkDirectory(root, [root + "-other", "s3://public"]);
});

test("changed deployment metadata stops acquisition before requesting observations", async (t) => {
  t.after(() => setTransport(fetchText));
  setTransport(async (url) => {
    assert.match(url, /PUG1701\/deployments.json$/);
    return '{"deployments":[]}';
  });
  await assert.rejects(run(), /Recheck PUG1701 deployments/);
});

test("requires the reviewed CO-OPS grant", () => {
  const license = {
    id: "US-Government-Works",
    name: "U.S. Government work",
    url: "https://tidesandcurrents.noaa.gov/disclaimers.html",
    commercial_use: true,
    redistribution: true,
  };
  checkRights(license);
  assert.throws(() => checkRights(license, Buffer.from('{"permission":[]}')), /Recheck CO-OPS/);
  for (const change of [
    { id: "other" },
    { redistribution: false },
    { commercial_use: false },
    { url: "other" },
  ])
    assert.throws(() => checkRights({ ...license, ...change }), /Recheck CO-OPS/);
});

test("survey averages retain published clock changes independently of QC", () => {
  const rows = [
    "2017-04-20 18:12",
    "2017-05-10 17:18",
    "2017-05-10 17:30",
    "2017-05-10 17:35",
    "2017-05-10 17:41",
    "2017-06-01 00:00",
  ].map((utc) => ({ utc }));
  const data = samplingEvidence(rows);
  assert.equal(data.surveyDesign.averagingSeconds, 360);
  assert.equal(data.surveyDesign.timestampReference, "center");
  assert.equal(data.verifiedPingCount, null);
  assert.equal(data.verifiedClockCorrectionSeconds, null);
  assert.deepEqual(data.publishedGridsInStableInterval, [
    { firstUtc: "2017-05-10 17:18", lastUtc: "2017-05-10 17:30", offsetSeconds: 0, rows: 2 },
    { firstUtc: "2017-05-10 17:35", lastUtc: "2017-05-10 17:41", offsetSeconds: 300, rows: 2 },
  ]);
  assert.deepEqual(verifySampling(1, undefined, rows), data);
  assert.deepEqual(verifySampling(2, JSON.parse(JSON.stringify(data)), rows), data);
  assert.throws(() => verifySampling(1, data, rows));
  assert.throws(() => verifySampling(2, undefined, rows));
  assert.throws(() => verifySampling(2, { ...data, verifiedPingCount: 360 }, rows));
  assert.throws(() => verifySampling(2, data, rows.slice(2)));
  assert.throws(() => samplingEvidence([...rows].reverse()));
  assert.throws(() => samplingEvidence([]));
});

test("rejects dates that roll into another month and malformed minute labels", () => {
  assert.equal(checkedMinute("2017-04-30 23:59"), Date.UTC(2017, 3, 30, 23, 59));
  for (const stamp of [
    "2017-04-31 12:00",
    "2017-05-10 24:00",
    "2017-05-10 17:3",
    "2017-05-10 17:35Z",
  ])
    assert.throws(() => checkedMinute(stamp), /Invalid PUG1701 clock/);
});

test("refuses a temporary root inside a level store but allows disjoint siblings", async () => {
  await assert.rejects(temporaryRoot([tmpdir()]), /overlaps/);
  await temporaryRoot([join(tmpdir(), "level-store")]);
});

test("checks the request fingerprint and exact retrieval time format", () => {
  const request = {
    url: "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents&station=PUG1701&begin_date=20170420&end_date=20170519&bin=33&expand=detailed&units=metric&time_zone=gmt&format=json&application=Stillwell",
    count: 6656,
    jsonSha256: "f670bfd041f5ff7c253b5eaf1ca1122313963207a404b1e9db02c44699e9be72",
    retrieved: "2026-12-27T00:00:00.000Z",
  };
  assert.ok(validRequest(0, request));
  for (const change of [
    { jsonSha256: "0".repeat(64) },
    { retrieved: "2019-02-31T12:00:00.000Z" },
    { retrieved: "2019-01-01" },
    { count: 0 },
  ])
    assert.equal(validRequest(0, { ...request, ...change }), false);
});

test("rejects impossible dates, fractional integer fields and overflow before storage", () => {
  for (const change of [
    { t: "2017-04-31 12:00" },
    { d: "361" },
    { d: "1.5" },
    { s: "9".repeat(310) },
    { corr2: "1.5" },
    { echo4: "2147483648" },
  ])
    assert.throws(() => observation({ ...sample, ...change }));
});

test("removes failed pilot writes without touching sibling directories", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pilot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "sibling"));
  await assert.rejects(
    writePilot(root, "trial-", async (directory) => {
      await writeFile(join(directory, "first"), "ok");
      throw Error("write failed");
    }),
    /write failed/,
  );
  assert.deepEqual(await readdir(root), ["sibling"]);
});

test("refuses special archive paths and oversized files before parsing", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "pilot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const header = join(root, "manifest.json");
  await symlink(root, header);
  await assert.rejects(readBack(root), /local to the pilot/);
  await rm(header);
  await writeFile(header, Buffer.alloc(8 * 1024 * 1024 + 1));
  await assert.rejects(readBack(root), /local to the pilot/);
});
