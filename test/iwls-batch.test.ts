import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Blocked, fetchText, HttpError, setTransport } from "../src/http.ts";
import { assertBatchCanAdvance, batchPath } from "../src/jobs/batch-status.ts";
import { spawnSync } from "node:child_process";
import { Flag } from "../src/schema.ts";
import { writeObservations } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import {
  batchWeek,
  readingDigest,
  hasGaugeNotice,
  hasLicenceNotice,
  orderedCodes,
  savedBatch,
  stopScan,
  verifyPublished,
} from "../src/sources/iwls/batch.ts";
import { metadata } from "../src/sources/iwls/index.ts";

const terms = metadata.terms!;
const paragraphs = terms
  .split("\n\n")
  .map((part) => `<p>${part}</p>`)
  .join("");

test("uses the last complete UTC week, including both years of a week crossing New Year", () => {
  const { start, end, years } = batchWeek(Date.parse("2027-01-06T19:00:00Z"));
  assert.equal(new Date(start).toISOString(), "2026-12-28T00:00:00.000Z");
  assert.equal(new Date(end).toISOString(), "2027-01-04T00:00:00.000Z");
  assert.deepEqual(years, [2026, 2027]);
});

test("only fingerprints complete hourly chart datum data in the store's precision", () => {
  const start = Date.parse("2026-11-30T00:00:00Z");
  const rows = Array.from({ length: 168 }, (_, i) => ({
    time: start + i * 3_600_000,
    level: 1.23,
  }));
  const digest = readingDigest(rows, start);
  assert.ok(digest);
  assert.equal(
    readingDigest(
      rows.map((row) => ({ ...row, level: Math.fround(row.level) })),
      start,
    ),
    digest,
  );
  assert.equal(readingDigest(rows.slice(1), start), undefined);
  assert.equal(readingDigest([...rows.slice(0, 167), rows[166]!], start), undefined);
  assert.notEqual(
    readingDigest(
      rows.map((row) => ({ ...row, level: 1.231 })),
      start,
    ),
    digest,
  );
});

test("requires every exact notice paragraph directly under the gauge's Water levels heading", () => {
  const heading = '<h2 id="water-levels">Water levels</h2>';
  assert.ok(hasGaugeNotice(heading + paragraphs, terms));
  assert.equal(hasGaugeNotice(heading + "<aside>" + paragraphs + "</aside>", terms), false);
  assert.equal(
    hasGaugeNotice(heading + paragraphs.replace("navigation.", "navigation!"), terms),
    false,
  );
  assert.equal(hasGaugeNotice(paragraphs + heading, terms), false);
  assert.equal(hasGaugeNotice(heading + paragraphs.replaceAll("<p>", "<p hidden>"), terms), false);
});

test("matches the quoted CHS licence notice with the licence holder inserted", () => {
  const official =
    "<blockquote>" +
    paragraphs
      .replace("Open Waters", "[<em>insert User's name or corporate name</em>]")
      .replace("<p>This product", "<p>&quot;This product")
      .replace(/Canada<\/p>$/, "Canada”</p>") +
    "</blockquote>";
  assert.ok(hasLicenceNotice(official, terms));
  assert.equal(hasLicenceNotice(official.replace("His Majesty", "Her Majesty"), terms), false);
});

test("resumes scanning after the last checked code, even when that gauge is gone", () => {
  assert.deepEqual(orderedCodes(["00200", "00001", "00900"], "00300"), ["00900", "00001", "00200"]);
  assert.deepEqual(orderedCodes(["00200", "00001"], "00900"), ["00001", "00200"]);
});

test("refuses a malformed, duplicate, or oversized batch record", () => {
  const station = { code: "07120", epoch: 1, digest: "0".repeat(64) };
  const batch = {
    status: "pending",
    start: Date.parse("2026-11-30T00:00:00Z"),
    stations: [station],
  };
  assert.deepEqual(savedBatch(batch), batch);
  assert.throws(() => assertBatchCanAdvance(savedBatch(batch)), /previous batch is pending/);
  assert.doesNotThrow(() => assertBatchCanAdvance(savedBatch({ ...batch, status: "verified" })));
  assert.throws(() => savedBatch({ ...batch, stations: [station, station] }), /Invalid IWLS batch/);
  assert.throws(
    () =>
      savedBatch({
        ...batch,
        stations: Array.from({ length: 8 }, (_, i) => ({ ...station, code: "0712" + i })),
      }),
    /Invalid IWLS batch/,
  );
});

test("reads back a real Parquet footer and compares every UTC reading", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stillwell-iwls-batch-"));
  const start = Date.parse("2026-11-30T00:00:00Z");
  const rows = Array.from({ length: 168 }, (_, i) => ({
    time: start + i * 3_600_000,
    level: 1.23 + i / 1_000,
    flag: Flag.good,
  }));
  const receipt = { code: "07120", epoch: 1, digest: readingDigest(rows, start)! };
  const batch = { status: "pending" as const, start, stations: [receipt] };
  const path = seriesPath(dir, "levels", "iwls", receipt.code, 2026);
  try {
    await writeObservations(path, rows, "CD");
    setTransport(async (url, request) => {
      if (url.endsWith("/sources/iwls/07120/"))
        return '<h2 id="water-levels">Water levels</h2>' + paragraphs;
      assert.ok(url.endsWith("/iwls/07120/levels/1/2026.parquet"));
      assert.equal(request.base64, true);
      return (await readFile(path)).toString("base64");
    });
    await verifyPublished(batch, terms);
    await assert.rejects(
      verifyPublished({ ...batch, stations: [{ ...receipt, digest: "0".repeat(64) }] }, terms),
      /Parquet readings differ/,
    );
  } finally {
    setTransport(fetchText);
    await rm(dir, { recursive: true, force: true });
  }
});

test("a failing gauge does not abort the scan unless CHS refuses or throttles the client", () => {
  for (const status of [400, 404, 500, 503])
    assert.equal(stopScan(new HttpError("GET CHS returned " + status, "")), false);
  for (const status of [401, 403, 429])
    assert.equal(stopScan(new HttpError("GET CHS returned " + status, "")), true);
  assert.equal(stopScan(new Blocked("rate limited")), true);
});

test("the Monthly planner permits ordinary refetches and refuses a pending batch", async () => {
  const dir = await mkdtemp(join(tmpdir(), "stillwell-iwls-pending-"));
  try {
    const path = batchPath(dir, metadata.id);
    await mkdir(dirname(path), { recursive: true });
    const plan = () =>
      spawnSync(process.execPath, ["scripts/schedule.ts", "refetch", metadata.id], {
        env: { ...process.env, STILLWELL_STORE: dir },
        encoding: "utf8",
      });
    const before = plan();
    assert.equal(before.status, 0, before.stderr);
    assert.match(before.stdout, /--existing-only/);
    await writeFile(path, JSON.stringify({ after: "07120", batch: { status: "verified" } }));
    const verified = plan();
    assert.equal(verified.status, 0, verified.stderr);
    assert.equal(verified.stdout, before.stdout);
    await writeFile(path, JSON.stringify({ after: "07120", batch: { status: "pending" } }));
    const run = plan();
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /previous batch is pending/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
