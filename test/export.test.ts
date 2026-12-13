import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { dailyExports, exportDelay } from "../src/realtime/schedule.ts";
import { readRecent, writeRecent, writeStationList } from "../src/store/parquet.ts";
import { recentDayPath, recentDays, stationListPath } from "../src/store/paths.ts";

const now = Date.parse("2026-01-01T00:05Z");
const week = recentDays(now, 7);

function run(root: string, days: string[], failure = "") {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "./test/fixtures/export-store.ts",
      "server/export.ts",
      failure === "withheld" ? "coops" : "eccc",
      days.join(","),
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        TMPDIR: root,
        STILLWELL_STORE: root,
        STILLWELL_LIVE: "https://live.invalid",
        TEST_EXPORT_FAILURE: failure,
      },
    },
  );
}

it("checks the entire date list before uploading anything", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  for (const day of ["2025-11-31", "2025-12-23", "2026-01-02"]) {
    const out = run(root, ["2026-01-01", day]);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /outside the live window/);
    assert.equal(out.stdout, "");
  }
});

it("doesn't republish a withheld station still present on a live page", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "coops"), []);
  const out = run(root, ["2026-01-01"], "withheld");
  assert.equal(out.status, 0, out.stderr);
  const rows = await readRecent(recentDayPath(root, "coops", "2026-01-01"));
  assert.deepEqual(
    rows.map((r) => r.station),
    ["coops/9447130"],
  );
});

it("exports the later days after a lost page and a failed upload, including a newly empty day", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  const file = (day: string) => recentDayPath(root, "eccc", day);
  const old = (day: string) => ({
    station: "eccc/one",
    epoch: 1,
    time: Date.parse(day),
    level: 1,
    flag: 1 as const,
  });
  for (const day of ["2025-12-26", "2025-12-27", "2025-12-29"])
    await writeRecent(file(day), [[old(day)]]);

  const out = run(root, week, "errors");
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stderr, /2025-12-26.*page lost/);
  assert.match(out.stderr, /2025-12-27.*upload lost/);
  assert.deepEqual(out.stdout.trim().split("\n"), week.slice(2));
  for (const day of week) {
    assert.ok(existsSync(file(day)), day);
    const expected =
      day === "2025-12-29" ? [] : [{ ...old(day), level: day < "2025-12-28" ? 1 : 2 }];
    assert.deepEqual(await readRecent(file(day)), expected, day);
  }
});

it("keeps DuckDB spill inside the exporter's temporary directory", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  const out = run(root, ["2026-01-01"], "spill");
  assert.equal(out.status, 0, out.stderr);
  const spill = /spill=(.+)/.exec(out.stderr)?.[1];
  assert.ok(spill?.startsWith(join(root, "export-")), out.stderr);
  assert.equal(existsSync(spill!), false);
});

it("warns when an upload finishes at the final fold's deadline", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  const slow = run(root, ["2025-12-26"], "slow-clock");
  assert.match(slow.stderr, /2025-12-26.*check the next Compact daily/);
  const out = run(root, ["2025-12-26", "2025-12-27"], "late");
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stderr, /2025-12-26.*check the next Compact daily/);
  assert.doesNotMatch(out.stderr, /2025-12-27.*check the next Compact daily/);
  assert.deepEqual(out.stdout.trim().split("\n"), ["2025-12-26", "2025-12-27"]);
});

it("releases the poll slot after an upload timeout and retries the unfinished days", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  const calls: string[][] = [];
  const write = dailyExports(async (_, days) => {
    calls.push(days);
    const out = run(root, days, calls.length === 1 ? "timeout" : "");
    if (calls.length === 1) {
      assert.equal(out.status, 1, out.stderr);
      assert.match(out.stderr, /2025-12-28.*upload timed out/);
      assert.doesNotMatch(out.stderr, /2025-12-29/);
    } else assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim().split("\n");
  });
  await write("eccc", now);
  await write("eccc", now + 3_600_000);
  assert.deepEqual(calls[1]!.toSorted(), week.slice(2));
});

it("retries just that source's unfinished days after an interruption, alongside today's rewrite", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  await writeStationList(stationListPath(root, "eccc"), []);
  const calls: [string, string[]][] = [];
  const statuses: (number | null)[] = [];
  const write = dailyExports(async (source, days) => {
    calls.push([source, days]);
    if (source === "usgs") return days;
    const out = run(root, days, calls.length === 1 ? "interrupt" : "");
    statuses.push(out.status);
    return out.stdout.trim().split("\n");
  });
  const hour = 3_600_000;
  await write("eccc", now);
  await write("usgs", now);
  await write("eccc", now + hour);
  await write("usgs", now + hour);
  await write("eccc", now + 2 * hour);
  assert.deepEqual(statuses, [2, 0, 0]);
  assert.deepEqual(
    calls.map(([source, days]) => [source, days.toSorted()]),
    [
      ["eccc", week],
      ["usgs", week],
      ["eccc", ["2025-12-27", "2025-12-30", "2025-12-31", "2026-01-01"]],
      ["usgs", ["2026-01-01"]],
      ["eccc", ["2026-01-01"]],
    ],
  );
  for (const day of week.slice(1)) {
    const file = recentDayPath(root, "eccc", day);
    assert.ok(existsSync(file), day);
    assert.deepEqual(
      (await readRecent(file)).map((r) => r.level),
      day === "2025-12-29" ? [] : [2],
    );
  }
});

it("a day that kills the exporter cannot keep later days waiting on every retry", async () => {
  const calls: string[][] = [];
  const log: string[] = [];
  const write = dailyExports(
    async (_, days) => {
      calls.push(days);
      if (calls.length === 1) return null; // No list yet.
      if (calls.length === 2) throw new Error("could not start");
      // The oldest day kills the child before it can report the upload.
      return days.slice(0, days.indexOf(week[1]!));
    },
    (line) => log.push(line),
  );
  for (let n = 0; n < 5; n++) await write("eccc", now + n * 3_600_000);
  assert.match(log.join("\n"), /eccc.*could not start/);
  assert.deepEqual(calls.slice(0, 2), [week, week.slice(1)]);
  assert.deepEqual(calls.at(-1)!.toSorted(), ["2025-12-27", "2026-01-01"]);
});

it("catches up only the 00:05 round, from 00:05 inclusive until 00:40 exclusive", () => {
  const minute = 60_000;
  const midnight = Date.parse("2026-01-01T00:00Z");
  const start = midnight + minute;
  assert.equal(exportDelay(start, now - 1), 1);
  assert.equal(exportDelay(start, now), 0);
  assert.equal(exportDelay(now, now), 60 * minute);
  assert.equal(exportDelay(start, midnight + 40 * minute - 1), 0);
  assert.equal(exportDelay(start, midnight + 40 * minute), 25 * minute);
  assert.equal(exportDelay(start, midnight + 70 * minute), 55 * minute);
});

it("retries the sixth day at 00:05 after an earlier restart export failed", async () => {
  const calls: string[][] = [];
  const log: string[] = [];
  const write = dailyExports(
    async (_, days) => {
      calls.push(days);
      return calls.length === 1 ? days.slice(1) : days;
    },
    (line) => log.push(line),
  );
  await write("eccc", Date.parse("2026-01-01T00:01Z"));
  await write("eccc", now);
  await write("eccc", Date.parse("2026-01-01T00:40Z"));
  assert.deepEqual(calls, [week, [week[0], "2026-01-01"], ["2026-01-01"]]);
  assert.deepEqual(log, []);
});

it("catches an exact hourly export tick and skips a known missing list after the deadline", async () => {
  assert.equal(exportDelay(now, now + 3_600_000), 0);
  const log: string[] = [];
  const write = dailyExports(
    async () => null,
    (message) => log.push(message),
  );
  await write("cco", now, "final");
  await write("cco", Date.parse("2026-01-01T00:41Z"), "final");
  assert.deepEqual(log, []);
});

it("includes the expiring day if a list appears between phases", async () => {
  const calls: string[][] = [];
  const write = dailyExports(async (_, days) => {
    calls.push(days);
    return calls.length === 1 ? null : days;
  });
  await write("cco", now, "final");
  await write("cco", now, "regular");
  assert.deepEqual(calls, [[week[0]], week]);
});

it("retries every source's expiring day before rewriting today", async () => {
  const calls: string[] = [];
  const write = dailyExports(async (source, days) => {
    calls.push(source + " " + days.join(","));
    return days;
  });
  await write("cco", now);
  calls.length = 0;
  for (const phase of ["final", "regular"] as const)
    for (const id of ["cco", "ea"]) await write(id, now, phase);
  assert.deepEqual(calls, ["ea " + week[0], "cco " + week.at(-1), "ea " + week.slice(1).join(",")]);
});

it("warns at completion when an early export fails after the last fold", async () => {
  const log: string[] = [];
  const write = dailyExports(
    async () => [],
    (line) => log.push(line),
    () => Date.parse("2026-01-01T00:41Z"),
  );
  await write("ea", Date.parse("2026-01-01T00:01Z"));
  assert.match(log.join("\n"), /ea.*2025-12-26.*missed.*manual/);
});

it("stops retrying before the last scheduled fold and reports the missing day", async () => {
  const calls: string[][] = [];
  const log: string[] = [];
  const write = dailyExports(
    async (_, days) => {
      calls.push(days);
      return days.filter((day) => day !== "2025-12-26" && day !== "2025-12-27");
    },
    (line) => log.push(line),
  );
  await write("eccc", now);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /eccc.*2025-12-26.*pending.*00:40/);
  await write("eccc", now + 3_600_000);
  await write("eccc", now + 86_400_000);
  await write("eccc", now + 86_400_000 + 3_600_000);
  assert.deepEqual(
    calls.map((days) => days.toSorted()),
    [week, ["2025-12-27", "2026-01-01"], recentDays(now + 86_400_000, 7), ["2026-01-02"]],
  );
  const missed = log.filter((line) => line.includes("missed"));
  assert.match(missed.join("\n"), /eccc.*2025-12-26.*manual/);
  assert.match(missed.join("\n"), /eccc.*2025-12-27.*manual/);
  assert.equal(missed.length, 2);
  const restarted = dailyExports(async (_, days) => {
    calls.push(days);
    return days;
  });
  await restarted("eccc", Date.parse("2026-01-01T00:40Z"));
  assert.deepEqual(calls.at(-1), week.slice(1));
});
