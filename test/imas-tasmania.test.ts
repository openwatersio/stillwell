import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { errata, sourceOf } from "../src/sources/index.ts";
import { readObservations } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import { readYears } from "../src/store/years.ts";

const fixture = readFileSync(
  new URL("fixtures/imas-tasmania-old-beach.csv", import.meta.url),
  "utf8",
);

test("IMAS archives observed AHD-TAS83 levels at a fixed UTC+10 offset", async () => {
  const { metadata } = sourceOf("imas-tasmania");
  const { listStation, parseLevels } = await import("../src/sources/imas-tasmania/index.ts");
  const station = listStation("DE_OLDBEACH", fixture);
  assert.equal(station.name, "Old Beach");
  assert.deepEqual(station.reference, { id: "SPM9369", since: null });
  assert.equal(station.datum, "AHD-TAS83");
  assert.equal(station.status, "inactive");
  assert.equal(station.commercial_use, false);
  const stHelens = listStation("GB_STHELENS", fixture.replace("SPM9369", ""));
  assert.equal(stHelens.reference?.id, "SPM9340 RM4");
  assert.equal(metadata.license.redistribution, true);
  assert.match(metadata.attribution, /10\.25959\/GEFX-FV62/);
  const levels = parseLevels(fixture, new Date("2020-12-31T23:54Z"), new Date("2021-01-01T00:06Z"));
  assert.deepEqual(
    levels.map(({ time, level }) => [new Date(time).toISOString(), level]),
    [
      ["2020-12-31T23:54:00.000Z", 0.209],
      ["2021-01-01T00:00:00.000Z", 0.2],
    ],
  );
  assert.equal(
    parseLevels(
      fixture.replace("0.209,NaN,NaN", "NaN,8.5,9.5"),
      new Date("2020-12-31T23:54Z"),
      new Date("2021-01-01Z"),
    ).length,
    0,
  );
  assert.throws(
    () =>
      parseLevels(
        fixture.replace("1/01/2021 09:54,0.209", "31/02/2021 09:54,0.209"),
        new Date(0),
        new Date("2022-01-01Z"),
      ),
    /timestamp/i,
  );
});

test("the first backfill and its retry cover the selected stations and UTC years", async (t) => {
  const id = "imas-tasmania";
  const expected = (station: string) => [
    [
      `${id}/${station}`,
      2020,
      [["2020-12-31T23:54:00.000Z", station === "SYNTHETIC" ? 0.309 : 0.209]],
    ],
    [
      `${id}/${station}`,
      2021,
      [
        ["2021-01-01T00:00:00.000Z", station === "SYNTHETIC" ? 0.3 : 0.2],
        ["2021-01-01T00:06:00.000Z", station === "SYNTHETIC" ? 0.292 : 0.192],
      ],
    ],
  ];
  for (const mixed of [false, true]) {
    const root = mkdtempSync(join(tmpdir(), "stillwell-imas-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const store = join(root, "store");
    const summary = join(root, "summary.md");
    const run = (...args: string[]) =>
      execFileSync(
        process.execPath,
        ["--import", "./test/fixtures/imas-tasmania-archive.ts", "scripts/ingest.ts", ...args],
        {
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            HOME: root,
            TEST_MIXED: mixed ? "1" : "",
            STILLWELL_STORE: store,
            STILLWELL_CACHE: join(root, "cache"),
            GITHUB_ACTIONS: "true",
            GITHUB_STEP_SUMMARY: summary,
          },
        },
      );
    const load = (...flags: string[]) => run("backfill", id, "all", "2020", "2023", ...flags);
    const readings = async () => {
      const years = await readYears(store, id);
      assert.ok(years);
      const rows = [];
      for (const { id: station, year, epoch } of years.values()) {
        assert.ok(year !== null);
        assert.equal(epoch, 1);
        const path = seriesPath(store, "levels", id, station.split("/")[1]!, year);
        const levels = await readObservations(path);
        rows.push([
          station,
          year,
          levels.map(({ time, level }) => [new Date(time).toISOString(), level]),
        ]);
      }
      return rows.sort();
    };

    run("stations", id, "--no-publish");
    const active = mixed ? expected("SYNTHETIC") : [];
    const first = load();
    assert.deepEqual(await readings(), active);
    assert.match(first, mixed ? /1 active, 1 inactive/ : /0 active, 1 inactive/);
    assert.equal(first.includes("::warning"), !mixed);
    assert.match(readFileSync(summary, "utf8"), /--with-inactive/);
    if (!mixed)
      assert.doesNotMatch(load("--existing-only", "--refetch"), /::warning|--with-inactive/);

    const beach = expected("DE_OLDBEACH");
    const all = [...beach, ...active];
    assert.doesNotMatch(load("--with-inactive", "--shard", "1/2"), /::warning/);
    assert.deepEqual(await readings(), active);
    // Old Beach belongs to the second shard. Resume with only its first year stored.
    run("backfill", id, "all", "2020", "2021", "--with-inactive", "--shard", "2/2");
    assert.deepEqual(await readings(), [beach[0], ...active]);
    assert.doesNotMatch(load("--with-inactive", "--shard", "2/2"), /::warning/);
    assert.deepEqual(await readings(), all);
    load("--with-inactive");
    assert.deepEqual(await readings(), all);
  }
});

test("IMAS rejects whitespace and nondecimal observed levels", async () => {
  const { parseLevels } = await import("../src/sources/imas-tasmania/index.ts");
  for (const level of [" ", "0x10"]) {
    assert.throws(
      () =>
        parseLevels(
          fixture.replace("0.209,NaN,NaN", `${level},NaN,NaN`),
          new Date(0),
          new Date("2022-01-01Z"),
        ),
      /invalid IMAS observed level/i,
    );
  }
});

test("IMAS refuses invalid positions and archives with a broken observation grid", async () => {
  const { listStation, parseLevels } = await import("../src/sources/imas-tasmania/index.ts");
  assert.throws(
    () => listStation("DE_OLDBEACH", fixture.replace("-42.77744444", " ")),
    /metadata/i,
  );
  for (const time of ["09:54", "10:12"]) {
    const broken = fixture.replace("10:00,0.2", `${time},0.2`);
    assert.throws(() => listStation("DE_OLDBEACH", broken), /six-minute/i);
    assert.throws(() => parseLevels(broken, new Date(0), new Date("2022-01-01Z")), /six-minute/i);
  }
  assert.throws(
    () => listStation("DE_OLDBEACH", fixture.replace("End,1/01/2021 10:06", "End,1/01/2021 10:12")),
    /record span/i,
  );
  assert.throws(
    () =>
      listStation("DE_OLDBEACH", fixture.replace("Start,1/01/2021 09:54", "Start,1/01/2021 09:48")),
    /record span/i,
  );
});

test("IMAS retries transport errors and rejects a replacement ZIP once per process", async (t) => {
  let calls = 0;
  setTransport(async () => {
    calls++;
    if (calls === 1) throw new Error("transport failed");
    return Buffer.from("replacement ZIP").toString("base64");
  });
  t.after(() => setTransport(fetchText));
  const source = sourceOf("imas-tasmania");
  await assert.rejects(source.stations(), /transport failed/);
  await assert.rejects(source.stations(), /SHA-256/);
  await assert.rejects(source.stations(), /SHA-256/);
  assert.equal(calls, 2);
});

test("the Macquarie Heads erratum check requires the full disputed peak interval", async () => {
  const erratum = errata.find((entry) => entry.id === "imas-tasmania-macquarie-heads-peak")!;
  assert.ok(erratum.check);
  const from = Date.parse(erratum.from!);
  const levels = Array.from({ length: 33 }, (_, i) => ({
    time: from + i * 360_000,
    level: 0.4,
    flag: Flag.suspect,
    source_flag: Flag.good,
    epoch: 0,
  }));
  const store = {
    async levels(s: string, since: string, until: string) {
      return levels.filter(({ time }) => time >= Date.parse(since) && time < Date.parse(until));
    },
    async station() {
      return null;
    },
    async rows() {
      return [];
    },
    async list() {
      return null;
    },
    async written() {
      return null;
    },
    async relaysOffset() {
      return { rows: [], offsets: new Map<string, boolean>() };
    },
    async spanFiles() {
      return null;
    },
  };
  await assert.rejects(erratum.check(store, erratum), /peak/i);
  levels.at(-1)!.level = 1.287;
  await erratum.check(store, erratum);
  levels.splice(1, 1);
  await assert.rejects(erratum.check(store, erratum), /peak/i);
  levels.splice(1, 0, { ...levels[0]! });
  await assert.rejects(erratum.check(store, erratum), /peak/i);
});
