import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { sourceOf } from "../src/sources/index.ts";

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
        fixture.replace("1/01/2021 09:54", "31/02/2021 09:54"),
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
