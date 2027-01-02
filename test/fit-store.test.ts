import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { type DuckDBConnection, DuckDBInstance } from "@duckdb/node-api";
import { createTidePredictor, fitVersion } from "@slackwater/engine";
import type { Erratum } from "../src/errata.ts";
import { CANDIDATES } from "../src/fit/candidates.ts";
import type { Fit, FittedCandidate } from "../src/fit/fit.ts";
import {
  candidatesDigest,
  constituentsDigest,
  engineVersion,
  FIT_EVIDENCE_VERSION,
  fitStation,
} from "../src/fit/fit.ts";
import { emptyInputs, finalYear, inputsDigest, readSeries } from "../src/fit/series.ts";
import { MAX_GAP_HOURS } from "../src/fit/scores.ts";
import { fitCounts } from "../src/jobs/chain.ts";
import {
  dropFits,
  due,
  fitSource,
  inventoryProblems,
  readConstituents,
  readFits,
  writeFits,
} from "../src/fit/store.ts";
import { Flag, type Source, type SourceMetadata, type StoredStation } from "../src/schema.ts";
import { columnTypes, FILES } from "../src/store/files.ts";
import {
  checkFile,
  readYearStats,
  writeObservations,
  writeRows,
  writeStationBounds,
  writeStationList,
  writeTable,
} from "../src/store/parquet.ts";
import {
  JUDGE,
  pending,
  readAnalysis,
  RULES,
  seaLevelOf,
  writeAnalysis,
  type Analysis,
} from "../src/store/analysis.ts";
import {
  boundsPath,
  constituentsPath,
  fitsPath,
  seriesPath,
  stationListPath,
  stationsPath,
} from "../src/store/paths.ts";
import { markYears, writeYears, type YearRow } from "../src/store/years.ts";
import { totalmem } from "node:os";
import { DUCKDB_MB, fitInWorker, HEAP_MB, WORKER_MB, workerCount } from "../src/fit/workers.ts";
import { FIT_OPTIONS, ROW_CACHE_BYTES } from "../src/fit/window.ts";
import { Busy } from "../src/fit/series.ts";

const NOW = new Date("2026-11-25T00:00:00Z");
const ENGINE = engineVersion();
const HOUR = 3_600_000;

const row = (year: number, version: string, id = "test/a", epoch = 1): YearRow => ({
  id,
  epoch,
  year,
  hours: 8760,
  flags: [8760, 0, 0, 0, 0],
  version,
});
const yearsOf = (rows: YearRow[]) =>
  new Map(rows.map((r) => [`${r.id} ${r.epoch} ${r.year}`, r] as const));
const station = (id: string, fields: Record<string, unknown> = {}) =>
  ({
    id: `test/${id}`,
    source: "test",
    source_id: id,
    epochs: [{ id: 1, since: null, until: null, to_current: 0, state: "open" }],
    ...fields,
  }) as unknown as StoredStation;
const FINALIZES = { id: "test", finalizes: true } as unknown as SourceMetadata;
const erratum = (fields: Partial<Erratum> = {}): Erratum => ({
  id: "test-x",
  source: "test",
  stations: ["test/a"],
  since: null,
  until: null,
  error: "e",
  handling: "kept",
  response: "r",
  evidence: null,
  reported: null,
  report: null,
  ...fields,
});

const fit = (fields: Partial<Fit> = {}): Fit =>
  ({
    id: "test/a",
    fitted: NOW.toISOString(),
    reason: null,
    version: "v",
    engine: ENGINE,
    held_out: 2024,
    evidence_version: FIT_EVIDENCE_VERSION,
    constituents_count: 2,
    constituents_digest: constituentsDigest(rows("v")),
    candidates_count: 2,
    candidates_digest: candidatesDigest(rows("v")),
    inputs: JSON.stringify({ ...emptyInputs(), digest: "d" }),
    ...fields,
  }) as Fit;
const line = (fields: Partial<FittedCandidate> = {}): FittedCandidate => ({
  id: "test/a",
  version: "v",
  fitted: NOW.toISOString(),
  name: "M2",
  rank: 1,
  doodson: [2, 0, 0, 0, 0, 0, 0],
  speed: 28.9841042,
  kept: true,
  inferred: false,
  reason: null,
  conflict: null,
  amplitude_m: 1,
  phase_deg: 0,
  amplitude_ci_m: null,
  phase_ci_deg: null,
  snr: 100,
  yearly_amplitude_sd_m: null,
  yearly_phase_sd_deg: null,
  yearly_se_m: null,
  ...fields,
});
const rows = (version: string) => [
  line({ version }),
  line({ version, name: "S2", rank: 2, speed: 30 }),
];

/** 1,200 stations of 378 candidate rows, as many as a fit has: about 400 MB as objects. */
async function writeMany(dir: string): Promise<DuckDBConnection> {
  const types = columnTypes(FILES.constituents);
  const own: Record<string, string> = {
    id: "'test/' || s",
    version: "repeat('v', 64)",
    fitted: `'${NOW.toISOString()}'`,
    name: "'N' || r",
    rank: "r",
    doodson: "[2, 0, 0, 0, 0, 0, 0]",
    speed: "28.9841042",
    kept: "false",
    inferred: "false",
  };
  const db = await (await DuckDBInstance.create(":memory:")).connect();
  await mkdir(join(dir, "test"), { recursive: true });
  await db.run(
    `COPY (SELECT ${Object.entries(types)
      .map(([name, type]) => `(${own[name] ?? "NULL"})::${type} AS ${name}`)
      .join(
        ", ",
      )} FROM range(1200) a(s), range(1, 379) b(r) ORDER BY id, rank) TO '${constituentsPath(dir, "test")}' (FORMAT parquet)`,
  );
  return db;
}

describe("a fit is due", () => {
  it("when the station has none", () => {
    assert.equal(due(undefined, "d"), true);
  });

  it("when the engine's fit version changes, and not when only the release that fitted it differs", () => {
    const a = station("a");
    const context = {
      metadata: FINALIZES,
      years: yearsOf([row(2023, "a"), row(2024, "b")]),
      errata: [] as Erratum[],
      now: NOW,
      finalYear: 2024,
    };
    // Fitted under this release, whose package and fit version the row and digest record.
    const fitted = fit({
      engine: "@slackwater/engine@1.0.0",
      inputs: JSON.stringify({ ...emptyInputs(), digest: inputsDigest(a, context) }),
    });
    // The next release, with another package version and the same fit version.
    assert.equal(due(fitted, inputsDigest(a, context), rows("v")), false);
    // A release that raises the fit version.
    const raised = inputsDigest(a, { ...context, engineFit: fitVersion + 1 });
    assert.equal(due(fitted, raised, rows("v")), true);
  });

  it("not while what it depends on is as it was", () => {
    assert.equal(due(fit(), "d", rows("v")), false);
  });

  it("when what it depends on has changed", () => {
    assert.equal(due(fit(), "d2", rows("v")), true);
  });

  it("when its candidate rows are missing or another fit's, as a run stopped between the files leaves them", () => {
    assert.equal(due(fit(), "d", []), true);
    assert.equal(due(fit(), "d", rows("older")), true);
    assert.equal(due(fit({ reason: "too short", version: null }), "d", rows("v")), true);
  });

  it("when the exact constituent inventory is partial or belongs to another fitted snapshot", () => {
    const candidate = line();
    const current = fit({
      constituents_count: 1,
      constituents_digest: constituentsDigest([candidate]),
      candidates_count: 1,
      candidates_digest: candidatesDigest([candidate]),
    });
    assert.equal(due(current, "d", [candidate]), false);
    assert.equal(due(current, "d", []), true);
    assert.equal(due(current, "d", [{ ...candidate, fitted: "2026-11-24T00:00:00Z" }]), true);
    assert.equal(due(current, "d", [{ ...candidate, amplitude_m: 2 }]), true);
  });

  it("when an older release rewrote its row without the evidence", () => {
    const stripped = {
      evidence_version: undefined,
      constituents_count: undefined,
      constituents_digest: undefined,
      candidates_count: undefined,
      candidates_digest: undefined,
    };
    assert.equal(due(fit(stripped), "d", rows("v")), true);
    assert.equal(due(fit({ ...stripped, evidence_version: 1 }), "d", rows("v")), true);
    const none = { reason: "too short", version: null };
    assert.equal(due(fit(none), "d", []), false);
    assert.equal(due(fit({ ...stripped, ...none }), "d", []), true);
  });

  it("and the check of a published store finds rows its fits don't name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-inventory-"));
    try {
      await writeFits(dir, "test", [fit()], rows("v"));
      assert.deepEqual(await inventoryProblems(dir, "test"), []);
      await writeFits(dir, "test", [fit()], rows("v").slice(0, 1));
      assert.deepEqual(await inventoryProblems(dir, "test"), [
        "test/a: rows that aren't the ones its fit names",
      ]);
      await writeFits(
        dir,
        "test",
        [fit({ version: null, reason: "too short" })],
        [...rows("v"), line({ id: "test/b" })],
      );
      assert.deepEqual(await inventoryProblems(dir, "test"), [
        "test/a: 2 rows of a fit without constants",
        "test/b: rows of a station without a fit",
      ]);
      const legacy = fit({ evidence_version: undefined, constituents_digest: undefined });
      await writeFits(dir, "test", [legacy], rows("v").slice(0, 1));
      assert.deepEqual(await inventoryProblems(dir, "test"), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("and the check refuses a file that doesn't keep each station's rows together", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-inventory-"));
    try {
      await writeFits(dir, "test", [fit()], []);
      const both = [...rows("v"), ...rows("v").map((r) => ({ ...r, id: "test/b" }))];
      const types = columnTypes(FILES.constituents);
      await writeRows(constituentsPath(dir, "test"), both, types, "rank, id");
      await assert.rejects(inventoryProblems(dir, "test"), /the rows of test\/a aren't together/);
      // The store's connection still reads the sources after it.
      assert.equal((await readConstituents(dir, "test")).length, 4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("uses the documented cross-language kept-inventory digest", () => {
    const candidate = {
      id: "x/a",
      version: "v",
      fitted: "2026-01-01T00:00:00.000Z",
      name: "M2",
      rank: 1,
      doodson: [2, 0, 0, 0, 0, 0, 0],
      speed: 28.9841042,
      kept: true,
      inferred: false,
      reason: null,
      conflict: null,
      amplitude_m: 1,
      phase_deg: -0,
      amplitude_ci_m: null,
      phase_ci_deg: null,
      snr: null,
      yearly_amplitude_sd_m: null,
      yearly_phase_sd_deg: null,
      yearly_se_m: null,
    } satisfies FittedCandidate;
    assert.equal(
      constituentsDigest([candidate]),
      "976850ac48c80c4eb1d5b1aee82ef53a33897c532a15a6b33a2c5516463b9395",
    );
  });

  it("when the inputs it recorded can't be read", () => {
    assert.equal(due(fit({ inputs: "not json" }), "d", rows("v")), true);
  });

  it("not for a station without constants until something changes", () => {
    const none = fit({ reason: "too short", version: null });
    assert.equal(due(none, "d", []), false);
    assert.equal(due(none, "d2", []), true);
  });
});

describe("inputsDigest", () => {
  const a = station("a");
  const base = {
    metadata: FINALIZES,
    years: yearsOf([row(2023, "a"), row(2024, "b")]),
    errata: [] as Erratum[],
    now: NOW,
    finalYear: 2024,
  };
  const digest = inputsDigest(a, base);

  it("changes with a year file's version, a file added within the final year, and the final year", () => {
    assert.notEqual(
      inputsDigest(a, { ...base, years: yearsOf([row(2023, "a2"), row(2024, "b")]) }),
      digest,
    );
    // A year backfilled inside the window, which no earlier read named.
    assert.notEqual(
      inputsDigest(a, {
        ...base,
        years: yearsOf([row(2012, "z"), row(2023, "a"), row(2024, "b")]),
      }),
      digest,
    );
    // 2025's file comes into the fit's reach.
    const later = yearsOf([row(2023, "a"), row(2024, "b"), row(2025, "c")]);
    assert.notEqual(inputsDigest(a, { ...base, years: later, finalYear: 2025 }), digest);
  });

  it("is the same when the final year moves past the station's last file", () => {
    assert.equal(inputsDigest(a, { ...base, finalYear: 2025 }), digest);
    assert.equal(inputsDigest(a, { ...base, finalYear: 2030 }), digest);
    // And differs from a source with no final year at all.
    assert.notEqual(inputsDigest(a, { ...base, finalYear: null }), digest);
  });

  it("changes with a candidate's Rayleigh comparison", () => {
    const s1 = CANDIDATES.find((c) => c.name === "S1")!;
    const comparison = s1.comparison;
    try {
      s1.comparison = undefined;
      assert.notEqual(inputsDigest(a, base), digest);
    } finally {
      s1.comparison = comparison;
    }
    assert.equal(inputsDigest(a, base), digest);
  });

  it("covers a gauge's files however long ago it closed", () => {
    const closed = { ...base, years: yearsOf([row(1974, "a"), row(1975, "b")]) };
    assert.notEqual(
      inputsDigest(a, { ...closed, years: yearsOf([row(1974, "a2"), row(1975, "b")]) }),
      inputsDigest(a, closed),
    );
  });

  it("is the same for another station's file, and for a year after the final one that has preliminary values", () => {
    const preliminary = { ...row(2025, "c"), flags: [8000, 0, 760, 0, 0] };
    const more = yearsOf([row(2023, "a"), row(2024, "b"), preliminary, row(2024, "x", "test/b")]);
    assert.equal(inputsDigest(a, { ...base, years: more }), digest);
  });

  it("covers a year after the source's final one in which the station has no preliminary values", () => {
    const rows = [row(2023, "a"), row(2024, "b"), row(2025, "c")];
    const own = inputsDigest(a, { ...base, years: yearsOf(rows) });
    assert.notEqual(own, digest);
    // As it would be were 2025 the source's final year, and it changes with that file.
    assert.equal(inputsDigest(a, { ...base, years: yearsOf(rows), finalYear: 2025 }), own);
    assert.notEqual(
      inputsDigest(a, { ...base, years: yearsOf([...rows.slice(0, 2), row(2025, "c2")]) }),
      own,
    );
    // A year between the source's and the station's own that can't be held out can once the source's reaches it.
    const pending = { ...row(2024, "b"), flags: [8000, 0, 760, 0, 0] };
    const between = { ...base, years: yearsOf([row(2023, "a"), pending, row(2025, "c")]) };
    assert.notEqual(
      inputsDigest(a, { ...between, finalYear: 2023 }),
      inputsDigest(a, { ...between, finalYear: 2024 }),
    );
    // The current year's file is never final, and a source that never finalizes has one year for every gauge.
    const current = yearsOf([row(2023, "a"), row(2024, "b"), row(2026, "d")]);
    assert.equal(inputsDigest(a, { ...base, years: current }), digest);
    const settles = { ...FINALIZES, finalizes: false, settles_after_months: 12 };
    assert.equal(
      inputsDigest(a, { ...base, metadata: settles, years: yearsOf(rows) }),
      inputsDigest(a, { ...base, metadata: settles }),
    );
  });

  it("changes with an erratum that names the station, and with its handling", () => {
    const kept = inputsDigest(a, { ...base, errata: [erratum()] });
    assert.notEqual(kept, digest);
    assert.notEqual(inputsDigest(a, { ...base, errata: [erratum({ handling: "flagged" })] }), kept);
    assert.equal(inputsDigest(a, { ...base, errata: [erratum({ stations: ["test/b"] })] }), digest);
  });

  it("changes with an epoch's conversion, where the source's checks start, and its rule for final values", () => {
    const moved = station("a", {
      epochs: [{ id: 1, since: null, until: null, to_current: 0.1, state: "open" }],
    });
    assert.notEqual(inputsDigest(moved, base), digest);
    assert.notEqual(
      inputsDigest(station("a", { source_qc_start: "2020-01-01T00:00:00Z" }), base),
      digest,
    );
    const settles = { id: "test", finalizes: false, settles_after_months: 12 } as SourceMetadata;
    assert.notEqual(
      inputsDigest(a, { ...base, metadata: settles }),
      inputsDigest(a, { ...base, metadata: { ...settles, settles_after_months: 24 } }),
    );
  });
});

describe("finalYear", () => {
  it("takes a year of preliminary values that ended by a station's source_qc_start as final", () => {
    const preliminary = (year: number): YearRow => ({
      ...row(year, "v"),
      flags: [0, 0, 8760, 0, 0],
    });
    const years = yearsOf([preliminary(2024), preliminary(2025)]);
    assert.throws(() => finalYear(FINALIZES, years, NOW), /no year of final values/);
    const qcStarts = new Map([["test/a", Date.UTC(2026, 0, 1)]]);
    assert.equal(finalYear(FINALIZES, years, NOW, qcStarts), 2025);
    assert.equal(
      finalYear(FINALIZES, years, NOW, new Map([["test/a", Date.UTC(2025, 0, 1)]])),
      2024,
    );
  });
});

describe("readSeries", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-fit-missing-"));
  after(() => rmSync(store, { recursive: true, force: true }));

  it("refuses a year the inventory counts whose file is missing, so no fit records it as read", async () => {
    await assert.rejects(
      readSeries(
        station("a"),
        { start: Date.UTC(2024, 0, 1), end: Date.UTC(2025, 0, 1) },
        "final",
        {
          store,
          metadata: FINALIZES,
          years: yearsOf([row(2024, "b")]),
          errata: [],
          now: NOW,
          inputs: emptyInputs(),
        },
      ),
      /in the inventory and missing from the store/,
    );
  });
});

describe("a source-wide erratum", () => {
  it("is recorded only by a read of a year the station has a file for", async () => {
    const errata = [erratum({ stations: null, since: "2022-04-01" })];
    const read = async (years: ReturnType<typeof yearsOf>) => {
      const inputs = emptyInputs();
      // No file is opened: the year read has no row in the inventory.
      await readSeries(
        station("a"),
        { start: Date.UTC(2023, 0, 1), end: Date.UTC(2024, 0, 1) },
        "final",
        { store: "nowhere", metadata: FINALIZES, errata, now: NOW, years, inputs },
      );
      return Object.keys(inputs.errata);
    };
    // The record ended in 2010; the erratum names every station from 2022 on.
    assert.deepEqual(await read(yearsOf([row(2010, "a")])), []);
  });
});

describe("fitStation", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-fit-held-"));
  after(() => rmSync(store, { recursive: true, force: true }));
  const predictor = createTidePredictor(
    [
      { name: "M2", amplitude: 1, phase: 30 },
      { name: "K1", amplitude: 0.2, phase: 120 },
    ],
    { offset: false, nodeCorrections: "schureman" },
  );
  // A fixed sequence, so SNR is finite and every run fits the same values.
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  const write = async (year: number, keep: (hour: number) => boolean = () => true) => {
    const observations = [];
    for (let t = Date.UTC(year, 0, 1), h = 0; t < Date.UTC(year + 1, 0, 1); t += HOUR, h++)
      if (keep(h))
        observations.push({
          time: t,
          level: predictor.getWaterLevelAtTime({ time: new Date(t) }).level + noise(),
          flag: Flag.good,
        });
    const path = seriesPath(store, "levels", "test", "a", year);
    await writeObservations(path, observations, "NAVD88");
    return { id: "test/a", epoch: 1, year, ...(await readYearStats([path])).get(path)! };
  };

  it("scores on an earlier year when the latest has half its hours and none that can be scored", async () => {
    // Four hours in every eight are half the year's values, and the four missing between them
    // are more than the filter reads across, so it never has its 71 hours.
    const absent = MAX_GAP_HOURS + 1;
    const years = yearsOf([
      await write(2022),
      await write(2023),
      await write(2024, (h) => h % (2 * absent) < absent),
    ]);
    const { fit: result } = await fitStation(station("a"), {
      store,
      metadata: FINALIZES,
      years,
      errata: [],
      now: NOW,
      finalYear: 2024,
      engine: ENGINE,
    });
    assert.equal(result.reason, null);
    assert.equal(result.held_out, 2023);
    // The mean level a prediction is added to: the series has none, so it is near zero.
    assert.ok(Math.abs(result.z0_m!) < 0.01);
    assert.ok(result.held_out_hours! > 8000);
    for (const value of [result.held_out_rms_m, result.d2_rms_m, result.turn_time_rms_min])
      assert.ok(Number.isFinite(value));
  });
});

describe("a worker thread with files to read", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-fit-worker-"));
  after(() => rmSync(store, { recursive: true, force: true }));

  it("reads a station's files and fits it as the main thread does", async () => {
    const predictor = createTidePredictor(
      [
        { name: "M2", amplitude: 1, phase: 30 },
        { name: "K1", amplitude: 0.2, phase: 120 },
      ],
      { offset: false, nodeCorrections: "schureman" },
    );
    const rows: YearRow[] = [];
    for (const year of [2022, 2023, 2024]) {
      const observations = [];
      for (let t = Date.UTC(year, 0, 1), i = 0; t < Date.UTC(year + 1, 0, 1); t += HOUR, i++)
        observations.push({
          time: t,
          // A fixed ripple, so the fit has noise to measure.
          level:
            2 +
            predictor.getWaterLevelAtTime({ time: new Date(t) }).level +
            ((i * 7919) % 13) / 1000,
          flag: Flag.good,
        });
      const path = seriesPath(store, "levels", "test", "a", year);
      await writeObservations(path, observations, "NAVD88");
      rows.push({ id: "test/a", epoch: 1, year, ...(await readYearStats([path])).get(path)! });
    }
    const context = {
      store,
      metadata: FINALIZES,
      years: yearsOf(rows),
      errata: [],
      now: NOW,
      finalYear: 2024,
      engine: ENGINE,
    };
    const [here, there] = await Promise.all([
      fitStation(station("a"), context),
      fitInWorker(station("a"), context),
    ]);
    assert.equal(there.fit.reason, null);
    assert.equal(there.fit.held_out, 2024);
    assert.ok(Math.abs(there.fit.z0_m! - 2.006) < 0.01);
    assert.ok(there.constituents.find((c) => c.name === "M2")!.kept);
    assert.deepEqual(there, here);
  });
});

describe("a worker thread", () => {
  const context = {
    store: "nowhere",
    metadata: FINALIZES,
    // A check is a function, which a message to a worker can't carry.
    errata: [{ ...erratum(), check: async () => {} }],
    now: NOW,
    finalYear: 2024,
    engine: ENGINE,
  };

  it("fits a station as the main thread would", async () => {
    const years = yearsOf([row(2024, "b", "test/other")]);
    const [here, there] = await Promise.all([
      fitStation(station("a"), { ...context, years }),
      fitInWorker(station("a"), { ...context, years }),
    ]);
    assert.equal(there.fit.reason, "no year files");
    assert.deepEqual(there, here);
  });

  it("says a station's year files are being written, as the main thread would", async () => {
    const years = new Map([
      ["test/a null null", { id: "test/a", epoch: null, year: null }],
      ["test/a 1 2024", row(2024, "b")],
    ]);
    await assert.rejects(fitInWorker(station("a"), { ...context, years }), Busy);
  });

  it("stays free after a task that can't be sent", async () => {
    const years = yearsOf([row(2024, "b", "test/other")]);
    // A function can't cross to a worker.
    const unsendable = station("a", { name: () => "x" });
    await assert.rejects(fitInWorker(unsendable, { ...context, years }), /could not be cloned/);
    const after = await fitInWorker(station("a"), { ...context, years });
    assert.equal(after.fit.reason, "no year files");
  });

  it("fits no more stations at once than the machine has cores", () => {
    assert.equal(workerCount(1), 1);
    assert.equal(workerCount(0), 1);
    assert.ok(workerCount(10_000) < 10_000);
  });

  it("gives each worker memory for its heap, the rows a fit keeps outside it, and DuckDB", () => {
    assert.equal(WORKER_MB, HEAP_MB + ROW_CACHE_BYTES / 2 ** 20 + DUCKDB_MB);
    assert.ok(workerCount(10_000) <= Math.max(1, Math.floor(totalmem() / 2 ** 20 / WORKER_MB)));
    // The fits keep that many rows: the robust fit, each year's fits and selection.
    assert.equal(FIT_OPTIONS.rowCacheBytes, ROW_CACHE_BYTES);
  });
});

describe("fitSource", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-fit-store-"));
  after(() => rmSync(store, { recursive: true, force: true }));
  // It never finalizes and states no revision window, so none of its values count as final.
  const source = { metadata: { id: "test", finalizes: false } } as unknown as Source;
  const finalizing = { metadata: FINALIZES } as unknown as Source;
  const options = { now: NOW, errata: [] };

  it("refuses a source with no inventory", async () => {
    await assert.rejects(fitSource(store, source, [station("a")], options), /no inventory/);
  });

  it("can continue after the first saved batch, without repeating its fits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-checkpoint-"));
    try {
      await writeYears(dir, "test", [row(2024, "b", "test/other")]);
      const stations = Array.from({ length: 27 }, (_, i) => station(String(i)));
      const seen: string[] = [];
      const run = {
        ...options,
        fit: async (...args: Parameters<typeof fitStation>) => {
          seen.push(args[0].id);
          return fitStation(...args);
        },
      };
      // These real fits have no year files. Saving the reason finishes the fit.
      await assert.rejects(
        fitSource(dir, finalizing, stations, {
          ...run,
          checkpoint: async (progress) => {
            assert.equal((await readFits(dir, "test")).size, 25);
            assert.deepEqual(fitCounts(progress), { left: 2, done: 25, waiting: 0 });
            throw new Error("stopped after saving");
          },
        }),
        /stopped after saving/,
      );
      assert.equal(seen.length, 25);
      const next = await fitSource(dir, finalizing, stations, run);
      assert.deepEqual([next.current, next.none.length, next.left], [25, 2, 0]);
      assert.deepEqual(
        seen,
        stations.map((s) => s.id),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("changes the rows of the stations it fits and carries the others over, through every save", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-rows-"));
    try {
      await writeYears(dir, "test", [row(2024, "b")]);
      const path = constituentsPath(dir, "test");
      // U+FFFD sorts after U+1F30A by UTF-16 code unit, as JavaScript compares, and before it by byte.
      const kept = ["0", "150", "149", "zz", "\u{1F30A}", "\uFFFD"].map((id) => station(id));
      const fitted = Array.from({ length: 30 }, (_, i) => station(String(100 + i)));
      const held = [...kept, fitted[0]!, fitted[1]!, station("gone")];
      // As a build from before `fitted` and `inferred` wrote them.
      const old = held.flatMap(({ id }) =>
        rows("old").map(({ fitted: _f, inferred: _i, ...r }) => ({ ...r, id })),
      );
      const { fitted: _f, inferred: _i, ...columns } = columnTypes(FILES.constituents);
      await writeRows(path, old, columns, "id, rank");
      const saved: number[] = [];
      const report = await fitSource(dir, finalizing, [...kept, ...fitted], {
        ...options,
        only: fitted.map((s) => s.id),
        fit: async ({ id }) => {
          // One whose fit throws keeps its rows, and one that loses its constants loses them.
          if (id === "test/100") throw new Error("no");
          const none = id === "test/101";
          return {
            fit: fit({ id, ...(none ? { reason: "x", version: null } : {}) }),
            constituents: none ? [] : rows("new").map((r) => ({ ...r, id })),
            references: [],
          };
        },
        checkpoint: async () => void saved.push((await readConstituents(dir, "test")).length),
      });
      assert.deepEqual(
        [report.fitted.length, report.none.length, report.failed.length],
        [28, 1, 1],
      );
      // 7 stations keep the rows they had, and 23 then 28 have new ones.
      assert.deepEqual(saved, [60, 70]);
      assert.deepEqual(await checkFile(path, FILES.constituents), []);
      const back = Map.groupBy(await readConstituents(dir, "test"), (r) => r.id);
      for (const id of [...kept.map((s) => s.id), "test/100"])
        assert.deepEqual(
          back.get(id),
          rows("old").map((r) => ({ ...r, id, fitted: null })),
        );
      for (const { id } of fitted.slice(2))
        assert.deepEqual(
          back.get(id),
          rows("new").map((r) => ({ ...r, id })),
        );
      assert.equal(back.has("test/101") || back.has("test/gone"), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fits a source whose candidate rows are more than the heap holds", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-heap-"));
    try {
      await writeYears(dir, "test", [row(2024, "b")]);
      const db = await writeMany(dir);
      const path = constituentsPath(dir, "test");
      const before = join(dir, "before.parquet");
      copyFileSync(path, before);
      // Three stations, in three of the files the rows are kept in meanwhile, then their datums.
      const only = ["test/7", "test/500", "test/1100"];
      const script = `
        import { fitSource } from "./src/fit/store.ts";
        import { datumsSource } from "./src/fit/datums-store.ts";
        import { DUCKDB_MB } from "./src/fit/workers.ts";
        import { limitDuckDb } from "./src/store/parquet.ts";
        limitDuckDb({ memory_limit: DUCKDB_MB + "MB" });
        const dir = ${JSON.stringify(dir)};
        const source = { metadata: { id: "test", finalizes: true } };
        const epochs = [{ id: 1, since: null, until: null, to_current: 0, state: "open" }];
        const stations = Array.from({ length: 1200 }, (_, i) => ({ id: "test/" + i, source: "test", source_id: String(i), epochs }));
        const options = { now: new Date("2026-11-25T00:00:00Z"), errata: [], only: ${JSON.stringify(only)} };
        const fit = async ({ id }) => ({
          fit: { ...${JSON.stringify(fit())}, id, evidence_version: null, inputs: JSON.stringify({ epochs }) },
          constituents: ${JSON.stringify(rows("v"))}.map((r) => ({ ...r, id })),
          references: [],
        });
        await fitSource(dir, source, stations, { ...options, fit });
        const reduced = {};
        const reduce = async ({ id }, _, constants) => {
          reduced[id] = constants.map((c) => c.name);
          throw new Error("none");
        };
        await datumsSource(dir, source, stations, { ...options, reduce });
        console.log(JSON.stringify(reduced));
      `;
      const run = spawnSync(
        process.execPath,
        ["--max-old-space-size=200", "--input-type=module-typescript", "-e", script],
        { encoding: "utf8" },
      );
      assert.equal(run.status, 0, run.stderr.slice(-2000));
      assert.deepEqual(
        JSON.parse(run.stdout),
        Object.fromEntries(only.map((id) => [id, ["M2", "S2"]])),
      );
      // In order, with the three stations' new rows and the other 1,197 stations' as they were.
      assert.deepEqual(await checkFile(path, FILES.constituents), []);
      const these = `id IN (${only.map((id) => `'${id}'`).join(", ")})`;
      const [found] = (
        await db.runAndReadAll(
          `SELECT (SELECT string_agg(id || ' ' || name, ', ' ORDER BY id, rank) FROM '${path}' WHERE ${these}) AS changed, (SELECT count(*)::INTEGER FROM '${path}') AS rows, (SELECT count(*)::INTEGER FROM (SELECT * FROM '${before}' WHERE NOT ${these} EXCEPT ALL SELECT * FROM '${path}')) AS lost`,
        )
      ).getRowObjects();
      assert.deepEqual(found, {
        changed: "test/1100 M2, test/1100 S2, test/500 M2, test/500 S2, test/7 M2, test/7 S2",
        rows: 1197 * 378 + 6,
        lost: 0,
      });
      db.closeSync();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("starts no station after its time, the largest tides first, and says how many it left", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-budget-"));
    await writeYears(dir, "test", [row(2024, "b")]);
    const finalizes = { metadata: FINALIZES } as unknown as Source;
    const stations = [
      station("small", { tide_m: 0.01 }),
      station("unmeasured"),
      station("large", { tide_m: 1.5 }),
      station("middle", { tide_m: 0.4 }),
    ];
    const started: string[] = [];
    let now = 0;
    const report = await fitSource(dir, finalizes, stations, {
      ...options,
      until: 1,
      clock: () => now,
      concurrency: 1,
      // Each fit takes one tick, so the time runs out after the second starts.
      fit: async (s) => {
        started.push(s.id);
        now += 1;
        return {
          fit: { ...fit({ id: s.id, reason: "x", version: null }) } as Fit,
          constituents: [],
          references: [],
        };
      },
    });
    assert.deepEqual(started, ["test/large", "test/middle"]);
    assert.equal(report.left, 2);
    assert.deepEqual([...(await readFits(dir, "test")).keys()], ["test/large", "test/middle"]);
    // A run whose time has passed starts none and writes nothing: the two it left and the two the
    // stand-in gave no real digest are all still due.
    const none = await fitSource(dir, finalizes, stations, {
      ...options,
      until: -1,
      clock: () => 0,
      fit: async () => assert.fail("no station starts after the time"),
    });
    assert.equal(none.left, 4);
    assert.deepEqual([...(await readFits(dir, "test")).keys()], ["test/large", "test/middle"]);
    // It still takes out the rows of a station that left the list.
    await fitSource(
      dir,
      finalizes,
      stations.filter((s) => s.id !== "test/large"),
      { ...options, until: -1, clock: () => 0 },
    );
    assert.deepEqual([...(await readFits(dir, "test")).keys()], ["test/middle"]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("gives a fit a rule's stations from the list, reading stations.parquet only for a rule of the source", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-rule-"));
    await writeYears(dir, "test", [row(2024, "b")]);
    const finalizes = { metadata: FINALIZES } as unknown as Source;
    const rule = erratum({
      id: "test-rule",
      stations: [],
      rule: {
        where: "every marked station",
        test: (s) => (s.marked === undefined ? null : s.marked === true),
      },
    });
    const seen = new Map<string, string[] | null | undefined>();
    const fitting = {
      ...options,
      all: true,
      concurrency: 1,
      fit: (async (s, context) => {
        seen.set(s.id, context.errata.find((e) => e.id === "test-rule")?.stations);
        return {
          fit: { ...fit({ id: s.id, reason: "x", version: null }) } as Fit,
          constituents: [],
          references: [],
        };
      }) as typeof fitStation,
    };
    // A published file that can't be read stops only a source with a rule.
    writeFileSync(stationsPath(dir), "not Parquet");
    await fitSource(dir, finalizes, [station("a")], {
      ...fitting,
      errata: [{ ...rule, id: "other-rule", source: "other" }],
    });
    await assert.rejects(fitSource(dir, finalizes, [station("a")], { ...fitting, errata: [rule] }));
    // b's list doesn't say, so it keeps what was published; c's list says it isn't one.
    await writeRows(
      stationsPath(dir),
      [
        { id: "test/b", errata: ["test-rule"] },
        { id: "test/c", errata: ["test-rule"] },
      ],
      { id: "VARCHAR", errata: "VARCHAR[]" },
      "id",
    );
    await fitSource(
      dir,
      finalizes,
      [station("a", { marked: true }), station("b"), station("c", { marked: false })],
      { ...fitting, errata: [rule] },
    );
    assert.deepEqual(seen.get("test/a"), ["test/a", "test/b"]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses an empty list, which would take every station's rows with it", async () => {
    await writeYears(store, "test", [row(2024, "b")]);
    await assert.rejects(fitSource(store, source, [], options), /lists no stations/);
  });

  it("gives every station of a source with no revision window that reason, and no constants", async () => {
    await writeYears(store, "test", [row(2024, "b")]);
    const report = await fitSource(store, source, [station("a"), station("b")], options);
    assert.deepEqual(report.fitted, []);
    assert.deepEqual(
      report.none.map((n) => n.id),
      ["test/a", "test/b"],
    );
    const fits = await readFits(store, "test");
    assert.deepEqual([...fits.keys()], ["test/a", "test/b"]);
    for (const f of fits.values()) {
      assert.match(f.reason!, /states no revision window/);
      assert.equal(f.version, null);
      assert.equal(f.engine, ENGINE);
    }
    assert.deepEqual(await readConstituents(store, "test"), []);
  });

  it("doesn't try a station without constants again until something it depends on changes", async () => {
    const again = await fitSource(store, source, [station("a"), station("b")], options);
    assert.deepEqual([again.none.length, again.current], [0, 2]);
    await writeYears(store, "test", [row(2024, "b2")]);
    const changed = await fitSource(store, source, [station("a"), station("b")], options);
    assert.deepEqual(
      changed.none.map((n) => n.id),
      ["test/a"],
    );
  });

  it("fits none of the stations for an empty selection, as an empty shard is", async () => {
    const report = await fitSource(store, source, [station("a"), station("b")], {
      ...options,
      all: true,
      only: [],
    });
    assert.deepEqual([report.none.length, report.fitted.length, report.current], [0, 0, 0]);
  });

  it("drops the rows of a station that left the list, and fits only the stations named", async () => {
    const report = await fitSource(store, source, [station("b"), station("c")], {
      ...options,
      only: ["test/c"],
    });
    assert.deepEqual(
      report.none.map((n) => n.id),
      ["test/c"],
    );
    assert.deepEqual([...(await readFits(store, "test")).keys()], ["test/b", "test/c"]);
  });

  const constants = (id: string): [Fit, FittedCandidate] => [
    { ...fit({ id }), since: null, until: null } as Fit,
    {
      id,
      version: "v",
      name: "M2",
      rank: 1,
      doodson: [2, 0, 0, 0, 0, 0, 0],
      speed: 28.9841042,
      kept: true,
    } as FittedCandidate,
  ];

  it("leaves a station whose year files are being written as it was", async () => {
    // A source whose final year comes from its settle rule, which a station being written can't move.
    const settles = {
      metadata: { id: "test", finalizes: false, settles_after_months: 12 },
    } as unknown as Source;
    const [f, c] = constants("test/a");
    await writeFits(store, "test", [f], [c]);
    await writeYears(store, "test", [{ id: "test/a", epoch: null, year: null }]);
    const report = await fitSource(store, settles, [station("a"), station("b")], {
      ...options,
      all: true,
    });
    assert.deepEqual(report.waiting, ["test/a"]);
    assert.deepEqual(
      report.none.map((n) => n.id),
      ["test/b"],
    );
    assert.equal((await readFits(store, "test")).get("test/a")!.version, "v");
    assert.deepEqual(
      (await readConstituents(store, "test")).map((r) => r.id),
      ["test/a"],
    );
  });

  it("writes nothing while a source's final year can't be told for stations being written", async () => {
    const [f, c] = constants("test/a");
    await writeFits(store, "test", [f], [c]);
    // One station being written is enough, even with a year every other station has final.
    await writeYears(store, "test", [
      { id: "test/a", epoch: null, year: null },
      row(2024, "b", "test/b"),
    ]);
    const lines: string[] = [];
    const report = await fitSource(store, finalizing, [station("a"), station("b")], {
      ...options,
      all: true,
      log: (line) => lines.push(line),
      fit: async () => assert.fail("no station is fitted while the final year can't be told"),
    });
    // The run waits and doesn't fail, so a write in progress doesn't fail the job that follows it.
    assert.deepEqual(report.waiting, ["test/a", "test/b"]);
    assert.deepEqual(report.failed, []);
    assert.match(lines[0]!, /1 stations' year files are being written/);
    assert.equal((await readFits(store, "test")).get("test/a")!.version, "v");
    assert.equal((await readConstituents(store, "test")).length, 1);
  });

  it("stops, writing nothing, where a source that finalizes has constants and no final year", async () => {
    const [f, c] = constants("test/a");
    await writeFits(store, "test", [f], [c]);
    // Every value preliminary, as an inventory rebuilt wrong might say.
    await writeYears(store, "test", [{ ...row(2024, "b"), flags: [0, 0, 8760, 0, 0] }]);
    await assert.rejects(
      fitSource(store, finalizing, [station("a")], { ...options, all: true }),
      /have constants; check its inventory/,
    );
    assert.equal((await readFits(store, "test")).get("test/a")!.version, "v");
    assert.equal((await readConstituents(store, "test")).length, 1);
  });

  it("stops, writing nothing, where a source that never finalizes has constants and no revision window", async () => {
    // As a build from before the source declared its window would find it.
    const [f, c] = constants("test/a");
    await writeFits(store, "test", [f], [c]);
    await writeYears(store, "test", [row(2024, "b")]);
    await assert.rejects(
      fitSource(store, source, [station("a")], { ...options, all: true }),
      /have constants; check its `settles_after_months`/,
    );
    assert.equal((await readFits(store, "test")).get("test/a")!.version, "v");
    assert.equal((await readConstituents(store, "test")).length, 1);
  });

  it("keeps a station's constants where the inventory lacks a file its fit read and the store holds", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-fit-short-"));
    // The fit read 2023 and 2024, and the store still holds both files.
    for (const year of [2023, 2024])
      await writeObservations(
        seriesPath(dir, "levels", "test", "a", year),
        [{ time: Date.UTC(year, 0, 1), level: 1, flag: Flag.good }],
        "NAVD88",
      );
    const [fa, ca] = constants("test/a");
    const read = {
      ...fa,
      inputs: JSON.stringify({
        ...emptyInputs(),
        digest: "d",
        versions: { "1 2023": "a", "1 2024": "b" },
      }),
    };
    const stub = async (s: StoredStation) => ({
      fit: { ...fit({ id: s.id, reason: "x", version: null }) } as Fit,
      constituents: [],
      references: [],
    });
    // An inventory from a short listing: 2024's row is gone, with the file still there.
    await writeFits(dir, "test", [read], [ca]);
    await writeYears(dir, "test", [row(2023, "a")]);
    const short = await fitSource(dir, finalizing, [station("a")], { ...options, fit: stub });
    assert.match(
      short.failed[0]!,
      /test\/a: the inventory lacks 1 year files .* 1 2024 among them; run `ingest inventory test`/,
    );
    assert.equal((await readFits(dir, "test")).get("test/a")!.version, "v");
    assert.equal((await readConstituents(dir, "test")).length, 1);
    // The file really gone, as after delete-years: the station is fitted again.
    rmSync(seriesPath(dir, "levels", "test", "a", 2024));
    const gone = await fitSource(dir, finalizing, [station("a")], { ...options, fit: stub });
    assert.deepEqual(gone.failed, []);
    assert.equal((await readFits(dir, "test")).get("test/a")!.reason, "x");
    rmSync(dir, { recursive: true, force: true });
  });

  it("takes stations' rows out of both files", async () => {
    const [fa, ca] = constants("test/a");
    const [fb, cb] = constants("test/b");
    await writeFits(store, "test", [fa, fb], [ca, cb]);
    assert.deepEqual(await dropFits(store, "test", (id) => id === "test/a"), ["test/a"]);
    assert.deepEqual([...(await readFits(store, "test")).keys()], ["test/b"]);
    assert.deepEqual(
      (await readConstituents(store, "test")).map((r) => r.id),
      ["test/b"],
    );
    assert.deepEqual(await dropFits(store, "test", (id) => id === "test/a"), []);
  });

  it("checks and drops the rows of a source that has more than the heap holds", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-drop-heap-"));
    try {
      const db = await writeMany(dir);
      const path = constituentsPath(dir, "test");
      const before = join(dir, "before.parquet");
      copyFileSync(path, before);
      const many = (id: string) =>
        Array.from({ length: 378 }, (_, i) => ({
          ...line({ id, version: "v".repeat(64), name: `N${i + 1}`, rank: i + 1 }),
          ...{ kept: false, amplitude_m: null, phase_deg: null, snr: null },
        }));
      const named = (id: string) =>
        fit({
          id,
          version: "v".repeat(64),
          constituents_count: 0,
          constituents_digest: constituentsDigest(many(id)),
          candidates_count: 378,
          candidates_digest: candidatesDigest(many(id)),
        });
      // The fits of the first 20 stations in the file's order name their rows, and DuckDB gives
      // rows 2,048 at a time, so some of these stations' come in two parts.
      const ids = Array.from({ length: 1200 }, (_, i) => `test/${i}`).sort();
      const matching = ids.slice(0, 20);
      const fits = [
        fit({ id: "test/none" }),
        { ...named("test/7"), candidates_digest: "x" },
        fit({ id: "test/500", version: null, reason: "x" }),
        ...matching.map(named),
      ];
      const fitted = new Set(fits.map((f) => f.id));
      // `writeFits` would replace the candidate rows too.
      await writeTable(fitsPath(dir, "test"), fits, FILES.fits);
      const gone = ["test/0", "test/500", "test/999", "test/none"];
      const script = `
        import { dropFits, inventoryProblems } from "./src/fit/store.ts";
        const dir = ${JSON.stringify(dir)};
        const gone = ${JSON.stringify(gone)};
        const problems = await inventoryProblems(dir, "test");
        const dropped = await dropFits(dir, "test", (id) => gone.includes(id));
        console.log(JSON.stringify({ problems, dropped }));
      `;
      const run = spawnSync(
        process.execPath,
        ["--max-old-space-size=200", "--input-type=module-typescript", "-e", script],
        { encoding: "utf8" },
      );
      assert.equal(run.status, 0, run.stderr.slice(-2000));
      const { problems, dropped } = JSON.parse(run.stdout);
      assert.deepEqual(problems, [
        "test/500: 378 rows of a fit without constants",
        "test/7: rows that aren't the ones its fit names",
        "test/none: rows that aren't the ones its fit names",
        ...ids
          .filter((id) => !fitted.has(id))
          .map((id) => `${id}: rows of a station without a fit`),
      ]);
      assert.deepEqual(dropped, gone);
      assert.deepEqual(
        [...(await readFits(dir, "test")).keys()],
        [...fitted].filter((id) => !gone.includes(id)).sort(),
      );
      // In order, and every other station's rows as they were.
      assert.deepEqual(await checkFile(path, FILES.constituents), []);
      const kept = `SELECT * FROM '${before}' WHERE id NOT IN (${gone.map((id) => `'${id}'`).join(", ")})`;
      const [found] = (
        await db.runAndReadAll(
          `SELECT (SELECT count(*)::INTEGER FROM '${path}') AS rows, (SELECT count(*)::INTEGER FROM (${kept} EXCEPT ALL SELECT * FROM '${path}')) AS lost`,
        )
      ).getRowObjects();
      assert.deepEqual(found, { rows: 1197 * 378, lost: 0 });
      db.closeSync();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("ingest fit", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-fit-cli-"));
  after(() => rmSync(store, { recursive: true, force: true }));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/ingest.ts", "fit", ...args], {
      encoding: "utf8",
      env: { ...process.env, STILLWELL_STORE: store },
    });

  it("fits nothing at a source whose adapter reads no levels", () => {
    const bsh = run("bsh");
    assert.equal(bsh.status, 0);
    assert.match(bsh.stdout, /fit bsh: its adapter reads no levels/);
  });

  it("gives the thread that writes the files as much DuckDB memory as a worker", async () => {
    await writeFits(store, "smhi", [fit({ id: "smhi/1" }) as Fit], []);
    const smhi = spawnSync(
      process.execPath,
      [
        "--import",
        "./test/fixtures/duckdb-options.ts",
        "scripts/ingest.ts",
        "fit",
        "smhi",
        "--only-fitted",
        "--budget",
        "0",
      ],
      { encoding: "utf8", env: { ...process.env, STILLWELL_STORE: store } },
    );
    assert.deepEqual(smhi.stderr.match(/duckdb memory_limit .*/g), [
      `duckdb memory_limit ${DUCKDB_MB}MB`,
    ]);
  });

  it("starts no fits with --only-fitted where the source's file holds no constants", async () => {
    // Rows that say why each station has none, as a source with no revision window gets.
    await writeFits(
      store,
      "smhi",
      [{ ...fit({ id: "smhi/1", reason: "x", version: null }) } as Fit],
      [],
    );
    const smhi = run("smhi", "--only-fitted", "--budget", "0");
    assert.equal(smhi.status, 0);
    assert.match(smhi.stdout, /no station has constants yet, and --only-fitted starts none/);
    rmSync(join(store, "fits"), { recursive: true, force: true });
    rmSync(join(store, "constituents"), { recursive: true, force: true });
  });

  it("starts no fits with --only-fitted at a source that has none, and counts none left for a chain", () => {
    const output = join(store, "github-output");
    writeFileSync(output, "");
    const smhi = spawnSync(
      process.execPath,
      ["scripts/ingest.ts", "fit", "smhi", "--only-fitted", "--budget", "0"],
      { encoding: "utf8", env: { ...process.env, STILLWELL_STORE: store, GITHUB_OUTPUT: output } },
    );
    assert.equal(smhi.status, 0);
    // No `left`, so Monthly starts no Ingest runs for a source whose first fit is still to be run by hand.
    assert.equal(readFileSync(output, "utf8"), "");
    assert.match(
      smhi.stdout,
      /fit smhi: no station has constants yet, and --only-fitted starts none/,
    );
  });

  it("writes what a budgeted run left and finished, for the workflows that start the next run", async () => {
    const seeded = join(mkdtempSync(join(tmpdir(), "stillwell-fit-counts-")), "store");
    after(() => rmSync(join(seeded, ".."), { recursive: true, force: true }));
    const output = join(seeded, "..", "github-output");
    const listed = (id: string) =>
      ({
        id: `kartverket/${id}`,
        source: "kartverket",
        source_id: id,
        datum: "STND",
        products: ["levels"],
        status: "active",
        live: false,
        interval_s: 3600,
        kind: "coastal",
        commercial_use: true,
        lat: 60,
        lon: 5,
        epochs: [
          {
            id: 1,
            datum: "STND",
            since: null,
            until: null,
            seen: null,
            reference: null,
            reference_since: null,
            datums: {},
            to_current: 0,
            state: "open",
          },
        ],
      }) as unknown as StoredStation;
    await writeStationList(stationListPath(seeded, "kartverket"), [listed("a"), listed("b")]);
    await writeYears(seeded, "kartverket", [
      row(2020, "v", "kartverket/a"),
      row(2020, "v", "kartverket/b"),
    ]);
    for (const id of ["a", "b"])
      await writeObservations(
        seriesPath(seeded, "levels", "kartverket", id, 2020),
        Array.from({ length: 48 }, (_, i) => ({
          time: Date.UTC(2020, 0, 1) + i * 3_600_000,
          level: Math.sin(i / 2),
          flag: Flag.good,
        })),
        "STND",
      );
    // The published list, which a fit links reference records by.
    await writeRows(
      stationsPath(seeded),
      [{ id: "kartverket/a", lat: 60, lon: 5, same_as: [] }],
      { id: "VARCHAR", lat: "DOUBLE", lon: "DOUBLE", same_as: "VARCHAR[]" },
      "id",
    );
    const counts = (...args: string[]) => {
      writeFileSync(output, "");
      const run = spawnSync(process.execPath, ["scripts/ingest.ts", ...args], {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: seeded, GITHUB_OUTPUT: output },
      });
      assert.equal(run.status, 0, run.stderr);
      return readFileSync(output, "utf8");
    };
    // Both stations are due, and a budget of 0 starts neither.
    assert.equal(counts("fit", "kartverket", "--budget", "0"), "left=2\ndone=0\nwaiting=0\n");

    // Two stations with a verdict whose years aren't requalified under it yet.
    await writeAnalysis(
      seeded,
      "kartverket",
      ["a", "b"].map((id): Analysis => ({
        id: `kartverket/${id}`,
        analyzed: new Date().toISOString(),
        rules: RULES,
        judge: JUDGE,
        tidal: true,
        tide_m: 1,
        days: 2,
        drains: 0,
        step_s: 3600,
        level_m: null,
        sea_level: seaLevelOf(listed(id)),
        requalified: null,
      })),
    );
    assert.equal(counts("analyze", "kartverket", "--requalify"), "left=0\ndone=2\nwaiting=0\n");
    assert.deepEqual(pending(await readAnalysis(seeded, "kartverket")), []);
    // With none pending, a run leaves and finishes none, and one without --requalify counts nothing.
    assert.equal(counts("analyze", "kartverket", "--requalify"), "left=0\ndone=0\nwaiting=0\n");
    assert.equal(counts("analyze", "kartverket"), "");

    // Both stations due for judging, under another `JUDGE`, with their years requalified.
    const last = new Date(Date.UTC(2020, 0, 2, 23)).toISOString();
    await writeStationBounds(
      boundsPath(seeded, "kartverket"),
      ["a", "b"].map((id) => ({ id: `kartverket/${id}`, first: "2020-01-01T00:00:00Z", last })),
    );
    const due = async () => {
      const rows = [...(await readAnalysis(seeded, "kartverket")).values()];
      await writeAnalysis(
        seeded,
        "kartverket",
        rows.map((a) => ({ ...a, judge: "earlier", tidal: null, requalified: a.analyzed })),
      );
    };
    const judges = async () =>
      [...(await readAnalysis(seeded, "kartverket")).values()].map((a) => a.judge);
    // A budget with --requalify covers the judging: a budget of 0 starts neither station, and
    // both reach the outputs as left.
    await due();
    assert.equal(
      counts("analyze", "kartverket", "--requalify", "--budget", "0"),
      "left=2\ndone=0\nwaiting=0\n",
    );
    assert.deepEqual(await judges(), ["earlier", "earlier"]);
    // Not with --all, which judges every station whatever the budget, nor without --requalify,
    // nor with no budget given.
    for (const args of [
      ["--all", "--requalify", "--budget", "0"],
      ["--budget", "0"],
      ["--requalify"],
    ]) {
      await due();
      counts("analyze", "kartverket", ...args);
      assert.deepEqual(await judges(), [JUDGE, JUDGE], args.join(" "));
    }
    // A station whose year files are being written is set aside, and counted as waiting, not left.
    assert.deepEqual(await markYears(seeded, "kartverket", ["kartverket/a"]), ["kartverket/a"]);
    assert.equal(counts("fit", "kartverket", "--budget", "0"), "left=1\ndone=0\nwaiting=1\n");
    // Reading the year files again, as a chain's next run does, clears the mark a stopped run left.
    assert.equal(counts("inventory", "kartverket"), "");
    assert.equal(counts("fit", "kartverket", "--budget", "0"), "left=2\ndone=0\nwaiting=0\n");

    // An unwritable summary fails the CLI but lets it report the saved
    // fit batch and then the actual remaining work after checking datums.
    writeFileSync(output, "");
    const stopped = spawnSync(process.execPath, ["scripts/ingest.ts", "fit", "kartverket"], {
      encoding: "utf8",
      env: {
        ...process.env,
        STILLWELL_STORE: seeded,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: seeded,
      },
    });
    assert.notEqual(stopped.status, 0);
    assert.match(stopped.stderr, /EISDIR/);
    assert.equal(readFileSync(output, "utf8"), "left=0\ndone=2\nwaiting=0\n".repeat(2));
    assert.equal(counts("fit", "kartverket"), "left=0\ndone=0\nwaiting=0\n");
  });

  it("refuses a budget that isn't minutes", () => {
    // By its own message: an empty store would refuse the run for want of a station list anyway.
    for (const budget of ["1.5", "9".repeat(309), "soon", "1e3"])
      assert.match(
        run("smhi", "--budget", budget).stderr,
        /--budget must be a whole number of minutes/,
      );
  });
});
