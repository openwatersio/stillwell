import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadMigrations } from "../src/jobs/migrations.ts";
import { Flag } from "../src/schema.ts";
import {
  COVERAGE_MIGRATION,
  verifyWaterofficeCoverage,
} from "../src/sources/eccc-wateroffice/coverage.ts";
import { HANDOFF, WATEROFFICE_DATUMS } from "../src/sources/eccc-wateroffice/index.ts";
import {
  readObservationFile,
  writeObservations,
  writeRecent,
  writeRows,
} from "../src/store/parquet.ts";
import { recentDayPath, seriesPath, stationsPath } from "../src/store/paths.ts";

const STEP = 300_000;
const START = Date.parse("2026-12-06T00:00:00Z");

test("Wateroffice coverage rejects a two-day shortfall even above 90 percent", () => {
  const from = Date.UTC(2025, 7, 1);
  const until = Date.UTC(2025, 8, 1);
  const twoDays = 2 * 86_400_000;
  const rows = Array.from({ length: (until - from - twoDays) / STEP }, (_, i) => ({
    time: from + i * STEP,
  }));
  assert.throws(() => verifyWaterofficeCoverage("02ED003", from, until, rows), /02ED003.*2025-08/);
});

test("Wateroffice read-back accepts a revised stage and catches overlap in the previous daily file", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2028-06-05T00:00:00Z"));
  const store = await mkdtemp(join(tmpdir(), "stillwell-wateroffice-check-"));
  t.after(() => rm(store, { recursive: true, force: true }));
  const gauges = [
    { id: "02ED003", level: 5.768 },
    { id: "02HA013", level: 172.208 },
    { id: "05TF004", level: 258.149 },
  ];
  const stations = gauges.flatMap(({ id }) => {
    const datum = WATEROFFICE_DATUMS.get(id)!;
    return [
      {
        id: `eccc-wateroffice/${id}`,
        datum,
        license: "ECCC-Wateroffice",
        commercial_use: false,
        attribution: "Environment Canada (Wateroffice); Data Source: ECCC",
        first: new Date(START).toISOString(),
        last: new Date(HANDOFF - STEP).toISOString(),
        same_as: [`eccc/${id}`],
        missing_years: [],
      },
      {
        id: `eccc/${id}`,
        datum,
        license: "ECCC-Data-Server-End-Use",
        commercial_use: true,
        attribution: "Data Source: ECCC",
        first: null,
        last: null,
        same_as: [`eccc-wateroffice/${id}`],
        missing_years: [],
      },
    ];
  });
  await writeRows(
    stationsPath(store),
    stations,
    {
      id: "VARCHAR",
      datum: "VARCHAR",
      license: "VARCHAR",
      commercial_use: "BOOLEAN",
      attribution: "VARCHAR",
      first: "TIMESTAMPTZ",
      last: "TIMESTAMPTZ",
      same_as: "VARCHAR[]",
      missing_years: "INTEGER[]",
    },
    "id",
  );
  for (const { id, level } of gauges) {
    const rows = Array.from({ length: (HANDOFF - START) / STEP }, (_, i) => ({
      time: START + i * STEP,
      level: level + 0.01,
      flag: Flag.suspect,
      source_flag: Flag.suspect,
    }));
    await writeObservations(
      seriesPath(store, "levels", "eccc-wateroffice", id, 2026),
      rows,
      WATEROFFICE_DATUMS.get(id)!,
    );
  }

  const live = gauges.map(({ id, level }) => ({
    station: `eccc/${id}`,
    epoch: 1,
    time: HANDOFF,
    level,
    flag: Flag.preliminary,
  }));
  await writeRecent(
    recentDayPath(store, "eccc", "2026-12-07"),
    (async function* () {
      yield live;
    })(),
  );
  const migration = (await loadMigrations()).find(([id]) => id === COVERAGE_MIGRATION)?.[1];
  assert.ok(migration);
  const preflight = migration.steps[1];
  const readback = migration.steps.at(-1);
  assert.ok(preflight && "check" in preflight && readback && "check" in readback);
  await preflight.verify(store);
  await readback.verify(store);

  await writeRecent(
    recentDayPath(store, "eccc", "2026-12-06"),
    (async function* () {
      yield [{ ...live[0]!, time: Date.parse("2026-12-06T23:55:00Z") }];
    })(),
  );
  const overlap = /Datamart handoff is missing or differs for 02ED003/;
  await assert.rejects(preflight.verify(store), overlap);
  await assert.rejects(readback.verify(store), overlap);
  await rm(recentDayPath(store, "eccc", "2026-12-06"));

  const baxter = seriesPath(store, "levels", "eccc-wateroffice", "02ED003", 2026);
  const { rows, datums } = await readObservationFile(baxter);
  rows[0]!.source_flag = undefined;
  await writeObservations(baxter, rows, datums[0]!);
  await assert.rejects(
    readback.verify(store),
    /Wateroffice datum, handoff or source quality is incorrect for 02ED003/,
  );
});
