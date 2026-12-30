import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { problems, type Migration } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261224-keskkonnaagentuur-first-load.ts";
import { Flag, type Observation } from "../src/schema.ts";
import { checked } from "../src/sources/keskkonnaagentuur/index.ts";
import { writeObservations, writeRows } from "../src/store/parquet.ts";
import { seriesPath, stationsPath } from "../src/store/paths.ts";
import { reconcileYears } from "../src/store/years.ts";

const HOUR = 3_600_000;
const SOURCE = "keskkonnaagentuur";
const CODES = [26045, 26115, 26120, 26128, 26215, 26227, 41801, 41803].concat([
  86031, 86087, 86094, 86100, 86101, 86110, 86120,
]);
const firstOf = (code: number) => (code === 86100 ? 2016 : 2012);
const closed = (code: number, year: number) => code === 86120 && year >= 2015 && year <= 2018;

/** The first `hours` hours of a year, every one by default. */
const year = (
  y: number,
  hours = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / HOUR,
): Observation[] =>
  Array.from({ length: hours }, (_, i) => ({
    time: Date.UTC(y, 0, 1) + (i + 0.5) * HOUR,
    level: 0.2,
    flag: y <= checked.through ? Flag.good : Flag.preliminary,
  }));

let built: string;
let store: string;
const write = (code: number, y: number, rows: Observation[]) =>
  writeObservations(seriesPath(store, "levels", SOURCE, String(code), y), rows, "EH2000");
const publish = (codes = CODES, last = "2026-12-23T21:30:00Z") =>
  writeRows(
    stationsPath(store),
    codes.map((code) => ({
      id: `${SOURCE}/${code}`,
      datum: "EH2000",
      first: `${firstOf(code)}-01-01T00:30:00Z`,
      last,
      missing_years: [],
    })),
    {
      id: "VARCHAR",
      datum: "VARCHAR",
      first: "VARCHAR",
      last: "VARCHAR",
      missing_years: "INTEGER[]",
    },
    "id",
  );
/** Runs the check on `day`, over the files the store has. */
async function verify(day = "2026-12-24"): Promise<void> {
  await reconcileYears(store, SOURCE, { start: true });
  mock.timers.enable({ apis: ["Date"], now: Date.parse(`${day}T12:00:00Z`) });
  try {
    const check = (migration as Migration).steps.find((s) => "check" in s)!;
    await ("verify" in check ? check.verify(store) : undefined);
  } finally {
    mock.timers.reset();
  }
}

describe("20261224-keskkonnaagentuur-first-load", () => {
  before(async () => {
    built = store = await mkdtemp(join(tmpdir(), "keskkonnaagentuur-built-"));
    for (const code of CODES)
      for (let y = firstOf(code); y <= 2026; y++)
        if (!closed(code, y)) await write(code, y, y >= 2023 && y <= 2025 ? year(y) : year(y, 3));
    await publish();
  });
  after(() => rm(built, { recursive: true, force: true }));
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "keskkonnaagentuur-"));
    await cp(built, store, { recursive: true });
  });
  afterEach(() => rm(store, { recursive: true, force: true }));

  it("is a migration a step can run", () => {
    assert.deepEqual(problems(migration as Migration), []);
  });

  it("passes on the whole records, before New Year and after", async () => {
    await verify();
    // The service is a day behind.
    await verify("2027-01-02");
    for (const code of CODES) if (code !== 86031) await write(code, 2027, year(2027, 3));
    await publish(CODES, "2027-01-20T21:30:00Z");
    await verify("2027-01-21");
  });

  it("fails after New Year on a load without the new year", async () => {
    await assert.rejects(verify("2027-01-10"), /ends at 2026-12-23.*before this year/);
    for (const code of CODES) if (code !== 86031) await write(code, 2027, year(2027, 3));
    await publish(CODES, "2027-02-10T21:30:00Z");
    await assert.rejects(verify("2027-02-11"), /86031 has no levels in 2027/);
  });

  it("fails on a station the agency doesn't have, published or stored", async () => {
    await publish([...CODES, 99999]);
    await assert.rejects(verify(), /99999 isn't one of/);
    await publish();
    await write(99999, 2020, year(2020, 3));
    await assert.rejects(verify(), /99999 isn't one of/);
  });

  it("fails on levels in the years Mõntu was closed", async () => {
    await write(86120, 2016, year(2016, 3));
    await assert.rejects(verify(), /86120 has levels in 2016, outside its record/);
  });

  it("fails on a missing station or year", async () => {
    await publish(CODES.slice(1));
    await assert.rejects(verify(), /26045 isn't published/);
    await publish();
    await rm(seriesPath(store, "levels", SOURCE, "86120", 2013));
    await assert.rejects(verify(), /86120 has no levels in 2013/);
  });

  for (const y of [2023, 2024, 2025])
    it(`fails on a short ${y}`, async () => {
      await write(26115, y, year(y, 8700));
      await assert.rejects(verify(), new RegExp(`26115 holds 8700 levels in ${y}`));
    });

  it("passes on a 2025 with the gaps its telemetry has, and no longer ones", async () => {
    await write(26045, 2025, year(2025, 7882));
    await verify();
    await write(26045, 2025, year(2025, 7881));
    await assert.rejects(verify(), /26045 holds 7881 levels in 2025/);
  });

  it("fails on a checked year left preliminary, and a later one called final", async () => {
    await write(
      26045,
      2024,
      year(2024).map((o) => ({ ...o, flag: Flag.preliminary })),
    );
    await assert.rejects(verify(), /2024 level that isn't final/);
    await write(26045, 2024, year(2024));
    await write(
      26045,
      2025,
      year(2025).map((o) => ({ ...o, flag: Flag.good })),
    );
    await assert.rejects(verify(), /2025 level that is final/);
  });
});
