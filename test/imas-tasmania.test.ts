import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { errata, sourceOf } from "../src/sources/index.ts";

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
