import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createTidePredictor } from "@slackwater/engine";
import {
  datumsDigest,
  datumsDue,
  datumsVersion,
  readFitDatums,
  DATUM_SPACING_MS,
  reduceDatums,
  Stale,
  APART,
  FROM_LAST_YEAR,
  FROM_LAST_YEAR_M,
  stationFit,
  writeFitDatums,
  type FitDatums,
} from "../src/fit/datums.ts";
import { FILES } from "../src/store/files.ts";
import { fitLats, readSourceFits } from "../src/fit/datum-checks.ts";
import { constantsOf, datumsSource } from "../src/fit/datums-store.ts";
import {
  candidatesDigest,
  constituentsDigest,
  engineVersion,
  type Fit,
  type FittedCandidate,
} from "../src/fit/fit.ts";
import { Busy, emptyInputs, readSeries } from "../src/fit/series.ts";
import { dropFits, readFits, writeFits } from "../src/fit/store.ts";
import { datumsInWorker } from "../src/fit/workers.ts";
import { fitCounts } from "../src/jobs/chain.ts";
import { Flag, type Source, type SourceMetadata, type StoredStation } from "../src/schema.ts";
import type { Erratum } from "../src/errata.ts";
import { readYearStats, writeObservations, writeRows } from "../src/store/parquet.ts";
import { seriesPath, stationsPath } from "../src/store/paths.ts";
import { writeYears, type YearRow } from "../src/store/years.ts";

const NOW = new Date("2026-11-25T00:00:00Z");
const HOUR = 3_600_000;
const MINUTE = 60_000;
const FINALIZES = { id: "test", finalizes: true } as unknown as SourceMetadata;
const CONSTANTS = [
  { name: "M2", amplitude: 1, phase: 30 },
  { name: "K1", amplitude: 0.2, phase: 120 },
];
const EPOCHS = [
  { id: 1, datum: "STND", since: null, until: null, to_current: 0, state: "open" as const },
];
const station = (id: string, epochs: object[] = EPOCHS) =>
  ({
    id: `test/${id}`,
    source: "test",
    source_id: id,
    datum: "STND",
    datums: {},
    epochs,
  }) as unknown as StoredStation;
/** A fit's inputs as `readSeries` records them, epochs and all. */
const inputs = (epochs: object[] = EPOCHS) =>
  JSON.stringify({
    ...emptyInputs(),
    epochs: epochs.map(({ id, since, until, to_current, state }: any) => ({
      id,
      since,
      until,
      to_current,
      state,
    })),
    digest: "d",
  });
const yearsOf = (rows: YearRow[]) =>
  new Map(rows.map((r) => [`${r.id} ${r.epoch} ${r.year}`, r] as const));

const fitOf = (id: string, fields: Partial<Fit> = {}): Fit =>
  ({
    id: `test/${id}`,
    fitted: NOW.toISOString(),
    reason: null,
    version: "v1",
    since: new Date(Date.UTC(2022, 0, 1)).toISOString(),
    until: new Date(Date.UTC(2024, 0, 1)).toISOString(),
    z0_m: 2,
    engine: engineVersion(),
    held_out: 2024,
    inputs: inputs(),
    ...fields,
  }) as Fit;

/**
 * Writes a station's year files of M2 and K1 on a mean of 2 m, every
 * `step` ms, with `flagOf` deciding each value's flag; returns their rows.
 */
async function writeTide(
  store: string,
  id: string,
  years: number[],
  step: number,
  flagOf: (time: number) => Flag = () => Flag.good,
  stamp: (time: number, index: number) => number = (t) => t,
): Promise<YearRow[]> {
  const predictor = createTidePredictor(CONSTANTS, {
    offset: false,
    nodeCorrections: "schureman",
  });
  const rows: YearRow[] = [];
  for (const year of years) {
    const observations = [];
    let i = 0;
    for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += step)
      observations.push({
        time: stamp(t, i++),
        level: 2 + predictor.getWaterLevelAtTime({ time: new Date(t) }).level,
        flag: flagOf(t),
      });
    const path = seriesPath(store, "levels", "test", id, year);
    await writeObservations(path, observations, "STND");
    rows.push({ id: `test/${id}`, epoch: 1, year, ...(await readYearStats([path])).get(path)! });
  }
  return rows;
}

describe("stationFit", () => {
  const tidal = (id: string, fields: object = {}) =>
    ({ ...station(id), tidal: true, kind: "coastal", ...fields }) as StoredStation;
  const row = (id: string, fields: Partial<FitDatums> = {}): FitDatums => ({
    id: `test/${id}`,
    version: "v1",
    fitted: NOW.toISOString(),
    reduced: NOW.toISOString(),
    reason: null,
    datum: "STND",
    epoch: 1,
    since: "2023-01-01T00:00:00.000Z",
    until: "2025-01-01T00:00:00.000Z",
    months: 24,
    observed_hours: 17_000,
    inferred_hours: 0,
    observed: { MSL: 2, MHHW: 3, MLLW: 1 },
    predicted_since: "2007-01-01T00:00:00.000Z",
    predicted_until: "2026-01-01T00:00:00.000Z",
    predicted: { MSL: 2.01, MLLW: 1.02, LAT: 0.7, HAT: 3.4 },
    ignored: [],
    package: "@slackwater/datums@0.1.0",
    digest: "d",
    ...fields,
  });

  it("gives the observed datums with the ones only a prediction defines, as one set", () => {
    const fit = stationFit(tidal("a"), fitOf("a"), row("a"));
    assert.equal(fit.constants, true);
    assert.equal(fit.unused, null);
    assert.deepEqual(fit.set!.heights, { MSL: 2, MHHW: 3, MLLW: 1, LAT: 0.69, HAT: 3.39 });
  });

  it("never fills a datum the levels define from the prediction", () => {
    // No lower low waters were designated, so the reduction has no MLLW; the synthesis has one.
    const { set } = stationFit(tidal("a"), fitOf("a"), row("a", { observed: { MSL: 2, MHW: 3 } }));
    assert.deepEqual(set!.heights, { MSL: 2, MHW: 3, LAT: 0.69, HAT: 3.39 });
  });

  it("sets the predicted datums on the observed mean level, and dates the whole set by the observed window", () => {
    // The prediction's mean level is 2.01 and its LAT 0.7: 1.31 below, so 0.69 on the observed 2.
    const { set } = stationFit(tidal("a"), fitOf("a"), row("a"));
    assert.equal(set!.heights.LAT, 0.69);
    assert.deepEqual(set!.periods.MSL, { start: "2023-01-01", end: "2024-12-31" });
    // Not the 19 years it was predicted over, nor the fit's window.
    assert.deepEqual(set!.periods.LAT, { start: "2023-01-01", end: "2024-12-31" });
  });

  it("gives no set whose datums are out of order, as where a river's flow makes the lows", () => {
    const flow = row("a", { observed: { MSL: 2, MHHW: 3, MLLW: 0.5 } });
    assert.deepEqual(stationFit(tidal("a"), fitOf("a"), flow), {
      constants: true,
      set: null,
      unused: "its datums are out of order",
    });
  });

  it("gives no set where the reduction has no observed datums", () => {
    const fit = stationFit(
      tidal("a"),
      fitOf("a"),
      row("a", { reason: "no whole year of complete months", observed: null }),
    );
    assert.deepEqual(fit, { constants: true, set: null, unused: "no observed datums" });
    assert.equal(
      stationFit(tidal("a"), fitOf("a"), undefined).unused,
      "no datums reduced from its fit",
    );
    // A fit with no constants has no datums to wait for.
    assert.equal(stationFit(tidal("a"), fitOf("a", { version: null }), undefined).unused, null);
  });

  it("gives a river or a lake no set, though its series has highs, lows and a mean", () => {
    for (const kind of ["river", "lake", "estuary", null]) {
      const fit = stationFit(tidal("a", { tidal: false, kind }), fitOf("a"), row("a"));
      assert.equal(fit.set, null);
      assert.equal(fit.unused, "neither tidal nor on the coast");
    }
    // A tidal river has one, and so has a coast whose tide is too small to count.
    assert.ok(stationFit(tidal("a", { kind: "river" }), fitOf("a"), row("a")).set);
    assert.ok(stationFit(tidal("a", { tidal: false }), fitOf("a"), row("a")).set);
    assert.equal(
      stationFit(tidal("a", { tidal: null, kind: null }), fitOf("a"), row("a")).set,
      null,
    );
  });

  it("gives no set that stands over half a meter from the source's own datums", () => {
    const mine = stationFit(tidal("a"), fitOf("a"), row("a")).set!.heights;
    // The source's offsets are the opposite of heights. One 0.4 m from the fit's is another epoch's.
    const near = tidal("a", { datums: { MSL: -(mine.MSL! - 0.4), NAVD88: -9 } });
    assert.ok(stationFit(near, fitOf("a"), row("a")).set);
    const far = tidal("a", { datums: { MSL: -(mine.MSL! - 0.6) } });
    assert.equal(stationFit(far, fitOf("a"), row("a")).set, null);
    assert.equal(stationFit(far, fitOf("a"), row("a")).unused, APART);
  });

  it("gives no set whose mean sea level stands over the limit from the station's last year of levels", () => {
    const mean = stationFit(tidal("a"), fitOf("a"), row("a")).set!.heights.MSL!;
    // The gauge's zero moved after the years the set was reduced over, with no datum epoch.
    const stepped = stationFit(tidal("a"), fitOf("a"), row("a"), mean - 1.08);
    assert.equal(stepped.set, null);
    assert.equal(stepped.unused, FROM_LAST_YEAR);
    assert.match(FROM_LAST_YEAR, new RegExp(`over ${FROM_LAST_YEAR_M} m from`));
    // The limit exactly is kept, either way, and a tenth of a millimeter more is not.
    for (const sign of [1, -1]) {
      assert.ok(stationFit(tidal("a"), fitOf("a"), row("a"), mean + sign * FROM_LAST_YEAR_M).set);
      assert.equal(
        stationFit(tidal("a"), fitOf("a"), row("a"), mean + sign * (FROM_LAST_YEAR_M + 1e-4)).set,
        null,
      );
    }
    // The analysis column's description states the limit.
    assert.match(
      FILES.analysis.columns.find((c) => c.name === "level_m")!.description,
      new RegExp(`more than ${FROM_LAST_YEAR_M} m from`),
    );
    // A station whose last year isn't measured keeps its set.
    assert.ok(stationFit(tidal("a"), fitOf("a"), row("a"), null).set);
  });

  it("gives no set where the fit's mean level and the observed one stand over half a meter apart", () => {
    // A gauge's zero moved between the two windows with no datum epoch.
    const stepped = row("a", { predicted: { MSL: 5.6, LAT: 4.3 } });
    assert.equal(
      stationFit(tidal("a"), fitOf("a"), stepped).unused,
      "its mean level moved between the years its fit read and its observed datums",
    );
    // Half a meter exactly is kept, and a tenth of a millimeter more is not.
    const at = row("a", { predicted: { MSL: 2.5, LAT: 1.2 } });
    assert.ok(stationFit(tidal("a"), fitOf("a"), at).set);
    const over = row("a", { predicted: { MSL: 2.5001, LAT: 1.2 } });
    assert.equal(stationFit(tidal("a"), fitOf("a"), over).set, null);
    // Without a prediction, the fit's own mean level is the one compared.
    const bare = row("a", { predicted: null });
    assert.ok(stationFit(tidal("a"), fitOf("a"), bare).set);
    assert.equal(stationFit(tidal("a"), fitOf("a", { z0_m: 5.6 }), bare).set, null);
  });

  it("gives no set from a row of another fit than the station has now", () => {
    const unused = "reduced from another fit than the station has now";
    assert.equal(stationFit(tidal("a"), fitOf("a", { version: "v2" }), row("a")).unused, unused);
    const later = fitOf("a", { fitted: "2026-12-01T00:00:00.000Z" });
    assert.equal(stationFit(tidal("a"), later, row("a")).unused, unused);
    // A fit that lost its constants leaves its old row behind.
    const none = stationFit(tidal("a"), fitOf("a", { version: null }), row("a"));
    assert.deepEqual(none, { constants: false, set: null, unused });
    assert.equal(stationFit(tidal("a"), undefined, row("a")).set, null);
  });

  it("gives no set, and no constants, once the station's epochs have changed", () => {
    const unused = "reduced before the station's epochs changed";
    const split = [
      { ...EPOCHS[0]!, until: "2026-06-01T00:00:00.000Z", to_current: 0.1, state: "closed" },
      { ...EPOCHS[0]!, id: 2, since: "2026-06-01T00:00:00.000Z" },
    ];
    const moved = { ...tidal("a"), epochs: split } as unknown as StoredStation;
    assert.deepEqual(stationFit(moved, fitOf("a"), row("a")), {
      constants: false,
      set: null,
      unused,
    });
    // A row of the current epoch's ID is still no use where the fit read other epochs.
    assert.equal(stationFit(moved, fitOf("a"), row("a", { epoch: 2 })).unused, unused);
    // Nor is one in another datum, or from an epoch that is no longer the open one.
    assert.equal(stationFit(tidal("a"), fitOf("a"), row("a", { datum: "NAVD88" })).unused, unused);
    assert.equal(stationFit(tidal("a"), fitOf("a"), row("a", { epoch: 2 })).unused, unused);
    assert.ok(stationFit(moved, fitOf("a", { inputs: inputs(split) }), row("a", { epoch: 2 })).set);
  });
});

describe("reduceDatums", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-datums-"));
  after(() => rmSync(store, { recursive: true, force: true }));
  let years: Map<string, YearRow>;
  // A day of 2023-06 the source interpolated, which the reduction can't read.
  const filled = (t: number) =>
    t >= Date.UTC(2023, 5, 10) && t < Date.UTC(2023, 5, 11) ? Flag.interpolated : Flag.good;
  before(async () => {
    years = yearsOf([
      ...(await writeTide(store, "a", [2022, 2023, 2024], HOUR)),
      ...(await writeTide(store, "b", [2022, 2023, 2024], HOUR, filled)),
      ...(await writeTide(store, "c", [2024], HOUR, (t) =>
        t < Date.UTC(2024, 6, 1) ? Flag.good : Flag.bad,
      )),
    ]);
  });
  const context = () => ({ store, metadata: FINALIZES, years, errata: [], now: NOW });

  it("reduces the observed datums over the latest whole years, and predicts HAT and LAT on z0", async () => {
    const row = await reduceDatums(station("a"), fitOf("a"), CONSTANTS, context());
    assert.equal(row.reason, null);
    assert.equal(row.since, "2022-01-01T00:00:00.000Z");
    assert.equal(row.until, "2025-01-01T00:00:00.000Z");
    assert.equal(row.months, 36);
    assert.equal(row.inferred_hours, 0);
    assert.equal(row.datum, "STND");
    assert.equal(row.epoch, 1);
    const o = row.observed!;
    assert.ok(Math.abs(o.MSL! - 2) < 0.005, `MSL ${o.MSL}`);
    assert.ok(o.MHHW! > o.MHW! && o.MHW! > o.MSL! && o.MSL! > o.MLW! && o.MLW! > o.MLLW!);
    const p = row.predicted!;
    assert.equal(row.predicted_since, "2007-01-01T00:00:00.000Z");
    assert.equal(row.predicted_until, "2026-01-01T00:00:00.000Z");
    assert.equal(p.MSL, 2);
    // The highest and lowest tide of M2 and K1 together, with their nodal modulation.
    assert.ok(p.HAT! > 3.15 && p.HAT! < 3.3, `HAT ${p.HAT}`);
    assert.ok(p.LAT! < 0.85 && p.LAT! > 0.7, `LAT ${p.LAT}`);
    assert.equal(row.version, "v1");
    assert.equal(row.package, datumsVersion());
    assert.equal(row.digest, datumsDigest(datumsVersion()));
  });

  it("never reads an interpolated value, so a day of them is a gap the package doesn't fill", async () => {
    const row = await reduceDatums(station("b"), fitOf("b"), CONSTANTS, context());
    // June 2023 is incomplete, so the run is cut there, and the latest whole year after it wins.
    assert.equal(row.since, "2024-01-01T00:00:00.000Z");
    assert.equal(row.until, "2025-01-01T00:00:00.000Z");
    assert.equal(row.months, 12);
  });

  it("gives a reason and no observed datums where no whole year is complete", async () => {
    const fit = fitOf("c", { since: new Date(Date.UTC(2024, 0, 1)).toISOString(), held_out: 2024 });
    const row = await reduceDatums(station("c"), fit, CONSTANTS, context());
    assert.match(row.reason!, /no whole year of complete months/);
    assert.equal(row.observed, null);
    assert.equal(row.since, null);
    assert.ok(row.predicted!.LAT! < 1);
  });

  it("names the open epoch, not a later held or rejected one", async () => {
    const epochs = [
      ...EPOCHS,
      {
        id: 2,
        datum: "NAVD88",
        since: "2026-01-01T00:00:00Z",
        until: null,
        to_current: null,
        state: "held",
      },
      {
        id: 3,
        datum: "XX",
        since: "2026-02-01T00:00:00Z",
        until: null,
        to_current: 0,
        state: "rejected",
      },
    ];
    const row = await reduceDatums(
      station("a", epochs),
      fitOf("a", { inputs: inputs(epochs) }),
      CONSTANTS,
      context(),
    );
    assert.equal(row.epoch, 1);
    assert.equal(row.datum, "STND");
  });

  it("waits for a fit where the station's epochs changed after it", async () => {
    const epochs = [{ ...EPOCHS[0]!, to_current: 1.2 }];
    await assert.rejects(
      reduceDatums(station("a", epochs), fitOf("a"), CONSTANTS, context()),
      Stale,
    );
  });

  it("predicts no datums from constants with no daily or faster tide", async () => {
    const row = await reduceDatums(
      station("a"),
      fitOf("a"),
      [{ name: "Sa", amplitude: 0.1, phase: 10 }],
      context(),
    );
    assert.equal(row.predicted, null);
    assert.equal(row.predicted_since, null);
    assert.ok(row.observed);
  });

  it("reduces on a worker thread as on the main thread", async () => {
    const [here, there] = await Promise.all([
      reduceDatums(station("a"), fitOf("a"), CONSTANTS, context()),
      datumsInWorker(station("a"), fitOf("a"), CONSTANTS, context()),
    ]);
    assert.deepEqual({ ...there, reduced: "" }, { ...here, reduced: "" });
  });

  it("waits while the station's year files are being written", async () => {
    const busy = new Map([
      ...years,
      ["test/a null null", { id: "test/a", epoch: null, year: null }],
    ]);
    await assert.rejects(
      reduceDatums(station("a"), fitOf("a"), CONSTANTS, { ...context(), years: busy }),
      Busy,
    );
  });
});

describe("readSeries with a spacing", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-datums-spacing-"));
  after(() => rmSync(store, { recursive: true, force: true }));

  it("thins a finer series to every 5 minutes and leaves a coarser one whole", async () => {
    const years = yearsOf([
      ...(await writeTide(store, "fine", [2024], MINUTE)),
      ...(await writeTide(store, "six", [2024], 6 * MINUTE)),
      // Every 5 minutes, with every other stamp a second early.
      ...(await writeTide(
        store,
        "jitter",
        [2024],
        5 * MINUTE,
        undefined,
        (t, i) => t - (i % 2) * 1000,
      )),
    ]);
    const read = (id: string) =>
      readSeries(
        station(id),
        { start: Date.UTC(2024, 0, 1), end: Date.UTC(2024, 0, 2) },
        "measured",
        { store, metadata: FINALIZES, years, errata: [], now: NOW, inputs: emptyInputs() },
        DATUM_SPACING_MS,
      );
    const fine = await read("fine");
    assert.equal(fine.length, 288);
    assert.ok(fine.every((s, i) => i === 0 || s.time - fine[i - 1]!.time === 5 * MINUTE));
    assert.equal((await read("six")).length, 240);
    assert.equal((await read("jitter")).length, 288);
  });
});

describe("datumsDue", () => {
  const pkg = "@slackwater/datums@1";
  const row = (fields: Partial<FitDatums> = {}) =>
    ({
      version: "v1",
      fitted: NOW.toISOString(),
      digest: datumsDigest(pkg),
      ...fields,
    }) as FitDatums;

  it("is due without a row, or with one from another fit or package", () => {
    assert.ok(datumsDue(fitOf("a"), undefined, pkg));
    assert.ok(datumsDue(fitOf("a"), row({ version: "v0" }), pkg));
    assert.ok(datumsDue(fitOf("a"), row({ fitted: "2026-01-01T00:00:00.000Z" }), pkg));
    assert.ok(datumsDue(fitOf("a"), row(), "@slackwater/datums@2"));
  });

  it("isn't due with a current row, or for a fit without constants", () => {
    assert.ok(!datumsDue(fitOf("a"), row(), pkg));
    assert.ok(!datumsDue(fitOf("a", { version: null }), undefined, pkg));
  });
});

describe("datumsSource", () => {
  const store = mkdtempSync(join(tmpdir(), "stillwell-datums-source-"));
  after(() => rmSync(store, { recursive: true, force: true }));
  const source = { metadata: FINALIZES } as unknown as Source;
  const candidate = (id: string, version: string, name: string, kept = true): FittedCandidate => ({
    id,
    version,
    name,
    rank: 1,
    doodson: [2, 0, 0, 0, 0, 0],
    speed: 28.98,
    kept,
    inferred: false,
    reason: kept ? null : "snr",
    conflict: null,
    amplitude_m: 1,
    phase_deg: 10,
    amplitude_ci_m: null,
    phase_ci_deg: null,
    snr: null,
    yearly_amplitude_sd_m: null,
    yearly_phase_sd_deg: null,
    yearly_se_m: null,
  });
  const stored = (id: string, fields: Partial<FitDatums> = {}): FitDatums => ({
    id,
    version: "v1",
    fitted: NOW.toISOString(),
    reduced: NOW.toISOString(),
    reason: null,
    datum: "STND",
    epoch: 1,
    since: null,
    until: null,
    months: null,
    observed_hours: null,
    inferred_hours: null,
    observed: null,
    predicted_since: "2007-01-01T00:00:00.000Z",
    predicted_until: "2026-01-01T00:00:00.000Z",
    predicted: { LAT: 0 },
    has_predicted_datums: true,
    predicted_msl_minus_observed_msl_m: null,
    ignored: [],
    package: datumsVersion(),
    digest: datumsDigest(datumsVersion()),
    ...fields,
  });

  it("reduces due stations from their fits' constants, keeps rows until a reduction replaces them, and drops those without constants", async () => {
    await writeYears(store, "test", [
      { id: "test/a", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
    ]);
    await writeFits(
      store,
      "test",
      [
        fitOf("a"),
        fitOf("b", { version: "v2" }),
        fitOf("c", { held_out_rms_m: 0.1 }),
        fitOf("d", { version: null }),
      ],
      [
        candidate("test/a", "v1", "M2"),
        candidate("test/b", "v2", "M2"),
        candidate("test/b", "v2", "S2", false),
        candidate("test/c", "v1", "M2"),
      ],
    );
    // a is current; b's and c's rows are from an earlier fit; d has no constants; e has left the list.
    await writeFitDatums(store, "test", [
      stored("test/a"),
      stored("test/b"),
      stored("test/c", { version: "v0" }),
      stored("test/d"),
      stored("test/e"),
    ]);
    const calls: { id: string; constants: unknown }[] = [];
    const report = await datumsSource(
      store,
      source,
      ["a", "b", "c", "d"].map((id) => station(id)),
      {
        now: NOW,
        errata: [],
        reduce: async (s, fit, constants) => {
          calls.push({ id: s.id, constants });
          if (s.id === "test/c") throw new Error("boom");
          return stored(s.id, { version: fit.version!, digest: "new", reason: "short" });
        },
      },
    );
    assert.deepEqual(calls, [
      { id: "test/b", constants: [{ name: "M2", amplitude: 1, phase: 10 }] },
      { id: "test/c", constants: [{ name: "M2", amplitude: 1, phase: 10 }] },
    ]);
    assert.deepEqual(report.reduced, ["test/b"]);
    assert.deepEqual(report.none, [{ id: "test/b", reason: "short" }]);
    assert.equal(report.current, 1);
    assert.match(report.failed[0]!, /^test\/c: boom/);
    const rows = await readFitDatums(store, "test");
    assert.deepEqual([...rows.keys()], ["test/a", "test/b", "test/c"]);
    assert.equal(rows.get("test/b")!.version, "v2");
    // c's refit failed to reduce, so it keeps the earlier fit's row, and its LAT, until one succeeds.
    assert.equal(rows.get("test/c")!.version, "v0");
    const tidal = { ...station("c"), tidal: true } as StoredStation;
    assert.deepEqual(
      fitLats([tidal], new Map([["test", await readSourceFits(store, "test")]])).get("test/c"),
      { lat_m: 0, rms_m: 0.1 },
    );
    // Rewritten for the next case, which reads these rows.
    await writeFitDatums(store, "test", [rows.get("test/a")!, rows.get("test/b")!]);
  });

  it("refuses a mismatched versioned constituent inventory and permits a legacy one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-datums-inventory-"));
    try {
      await writeYears(dir, "test", [
        { id: "test/a", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
      ]);
      const expected = candidate("test/a", "v1", "M2");
      const changed = { ...expected, amplitude_m: 2 };
      const versioned = fitOf("a", {
        evidence_version: 1,
        constituents_count: 1,
        constituents_digest: constituentsDigest([expected]),
        candidates_count: 1,
        candidates_digest: candidatesDigest([expected]),
      });
      let called = false;
      await writeFits(dir, "test", [versioned], [changed]);
      const rejected = await datumsSource(dir, source, [station("a")], {
        now: NOW,
        errata: [],
        all: true,
        reduce: async () => {
          called = true;
          return stored("test/a");
        },
      });
      assert.equal(called, false);
      assert.deepEqual(rejected.failed, [
        "test/a: its constituent inventory does not match its fit",
      ]);

      // A row that says it has the evidence and lacks it is no legacy one.
      await writeFits(dir, "test", [fitOf("a", { evidence_version: 1 })], [expected]);
      const unnamed = await datumsSource(dir, source, [station("a")], {
        now: NOW,
        errata: [],
        all: true,
        reduce: async () => {
          called = true;
          return stored("test/a");
        },
      });
      assert.equal(called, false);
      assert.equal(unnamed.failed.length, 1);

      await writeFits(
        dir,
        "test",
        [
          fitOf("a", {
            evidence_version: undefined,
            constituents_count: undefined,
            constituents_digest: undefined,
            candidates_count: undefined,
            candidates_digest: undefined,
          }),
        ],
        [{ ...changed, fitted: null }],
      );
      const accepted = await datumsSource(dir, source, [station("a")], {
        now: NOW,
        errata: [],
        all: true,
        reduce: async () => {
          called = true;
          return stored("test/a");
        },
      });
      assert.equal(called, true);
      assert.deepEqual(accepted.failed, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reduces with a rule's stations taken from the list", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-datums-rule-"));
    await writeYears(dir, "test", [
      { id: "test/a", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
    ]);
    await writeFits(dir, "test", [fitOf("a")], [candidate("test/a", "v1", "M2")]);
    // b's list doesn't say, so it keeps what was published.
    await writeRows(
      stationsPath(dir),
      [{ id: "test/b", errata: ["test-rule"] }],
      { id: "VARCHAR", errata: "VARCHAR[]" },
      "id",
    );
    const rule = {
      id: "test-rule",
      source: "test",
      stations: [],
      since: null,
      until: null,
      error: "e",
      handling: "kept",
      response: "r",
      evidence: null,
      reported: null,
      report: null,
      rule: {
        where: "every marked station",
        test: (s: Record<string, unknown>) => (s.marked === undefined ? null : s.marked === true),
      },
    } satisfies Erratum;
    let given: string[] | null | undefined;
    await datumsSource(
      dir,
      source,
      [{ ...station("a"), marked: true } as StoredStation, station("b")],
      {
        now: NOW,
        errata: [rule],
        reduce: async (s, fit, _constants, context) => {
          given = context.errata.find((e) => e.id === "test-rule")?.stations;
          return stored(s.id, { version: fit.version! });
        },
      },
    );
    assert.deepEqual(given, ["test/a", "test/b"]);
    rmSync(dir, { recursive: true, force: true });
  });

  it("goes with its station when the station is withheld", async () => {
    assert.deepEqual(await dropFits(store, "test", (id) => id === "test/b"), ["test/b"]);
    assert.deepEqual([...(await readFitDatums(store, "test")).keys()], ["test/a"]);
    assert.deepEqual([...(await readFits(store, "test")).keys()].sort(), [
      "test/a",
      "test/c",
      "test/d",
    ]);
  });

  it("keeps a stale fit's row and reduces nothing for it", async () => {
    const moved = [{ ...EPOCHS[0]!, to_current: 1.2 }];
    let called = false;
    const report = await datumsSource(store, source, [station("a", moved)], {
      now: NOW,
      errata: [],
      all: true,
      reduce: async () => {
        called = true;
        throw new Error("not called");
      },
    });
    assert.equal(called, false);
    assert.deepEqual(report.stale, ["test/a"]);
    assert.deepEqual(report.failed, []);
    assert.deepEqual([...(await readFitDatums(store, "test")).keys()], ["test/a"]);
  });

  it("reports a saved batch when only datums are due, then resumes with just the remaining reductions", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-datums-checkpoint-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const ids = Array.from({ length: 27 }, (_, i) => String(i));
    const stations = ids.map((id) => station(id));
    await writeYears(dir, "test", [
      { id: "test/0", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
    ]);
    await writeFits(
      dir,
      "test",
      ids.map((id) => fitOf(id)),
      stations.map((s) => candidate(s.id, "v1", "M2")),
    );
    const fit = { fitted: [], none: [], rescored: [], waiting: [], failed: [], left: 0 };
    const seen: string[] = [];
    const run = {
      now: NOW,
      errata: [],
      reduce: async (s: StoredStation) => {
        seen.push(s.id);
        return stored(s.id);
      },
    };
    await assert.rejects(
      datumsSource(dir, source, stations, {
        ...run,
        checkpoint: async (planned) => {
          assert.deepEqual(fitCounts({ ...fit, rescored: ["test/0"] }, planned), {
            left: 27,
            done: 1,
            waiting: 0,
          });
          throw new Error("stopped before reducing");
        },
      }),
      /stopped before reducing/,
    );
    assert.deepEqual(seen, []);
    await assert.rejects(
      datumsSource(dir, source, stations, {
        ...run,
        checkpoint: async (saved) => {
          if (!saved.reduced.length) return;
          assert.equal((await readFitDatums(dir, "test")).size, 25);
          assert.deepEqual(fitCounts(fit, saved), { left: 2, done: 25, waiting: 0 });
          throw new Error("stopped after saving");
        },
      }),
      /stopped after saving/,
    );
    assert.equal(seen.length, 25);
    const next = await datumsSource(dir, source, stations, run);
    assert.equal(next.current, 25);
    assert.deepEqual(fitCounts(fit, next), { left: 0, done: 2, waiting: 0 });
    assert.deepEqual(
      seen,
      stations.map((s) => s.id),
    );
  });

  it("reduces the run's own fits first and past its deadline, then the others without a row", async () => {
    const other = mkdtempSync(join(tmpdir(), "stillwell-datums-order-"));
    try {
      await writeYears(other, "test", [
        { id: "test/a", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
      ]);
      const ids = ["a", "b", "c", "d"];
      await writeFits(
        other,
        "test",
        ids.map((id) => fitOf(id)),
        ids.map((id) => candidate(`test/${id}`, "v1", "M2")),
      );
      // a has a current row; b and c have none; d has none and was fitted by this run.
      const seed = () => writeFitDatums(other, "test", [stored("test/a")]);
      const run = async (options: { until?: number; clock?: () => number }) => {
        await seed();
        const order: string[] = [];
        const report = await datumsSource(
          other,
          source,
          ids.map((id) => station(id)),
          {
            now: NOW,
            errata: [],
            all: true,
            fitted: ["test/d"],
            ...options,
            reduce: async (s) => {
              order.push(s.id);
              return stored(s.id);
            },
          },
        );
        return { order, report, rows: [...(await readFitDatums(other, "test")).keys()] };
      };
      const whole = await run({});
      assert.deepEqual(whole.order, ["test/d", "test/b", "test/c", "test/a"]);
      assert.equal(whole.report.left, 0);
      // Past the deadline from the start: d alone, and the rest stay due.
      const late = await run({ until: 1000, clock: () => 1001 });
      assert.deepEqual(late.order, ["test/d"]);
      assert.equal(late.report.left, 3);
      assert.deepEqual(late.rows, ["test/a", "test/d"]);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("starts nothing past its deadline, leaves the due stations with their rows, and still drops a left station's", async () => {
    const other = mkdtempSync(join(tmpdir(), "stillwell-datums-until-"));
    try {
      await writeYears(other, "test", [
        { id: "test/a", epoch: 1, year: 2024, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
      ]);
      await writeFits(
        other,
        "test",
        [fitOf("a"), fitOf("b"), fitOf("c")],
        ["a", "b", "c"].map((id) => candidate(`test/${id}`, "v1", "M2")),
      );
      // a is current; b, with an earlier fit's row, and c are due; e has left the list.
      await writeFitDatums(other, "test", [
        stored("test/a"),
        stored("test/b", { version: "v0" }),
        stored("test/e"),
      ]);
      let called = false;
      const report = await datumsSource(
        other,
        source,
        ["a", "b", "c"].map((id) => station(id)),
        {
          now: NOW,
          errata: [],
          until: 1000,
          clock: () => 1001,
          reduce: async () => {
            called = true;
            throw new Error("not called");
          },
        },
      );
      assert.equal(called, false);
      assert.equal(report.left, 2);
      assert.equal(report.current, 1);
      assert.deepEqual(report.reduced, []);
      assert.deepEqual([...(await readFitDatums(other, "test")).keys()], ["test/a", "test/b"]);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("refuses an empty list, which would take every row", async () => {
    await assert.rejects(
      datumsSource(store, source, [], { now: NOW, errata: [] }),
      /lists no stations/,
    );
  });

  it("writes and reads back a row without predicted datums", async () => {
    const other = mkdtempSync(join(tmpdir(), "stillwell-datums-null-"));
    try {
      const row = stored("test/a", {
        predicted: null,
        predicted_since: null,
        predicted_until: null,
        has_predicted_datums: false,
      });
      await writeFitDatums(other, "test", [row]);
      assert.deepEqual([...(await readFitDatums(other, "test")).values()], [row]);

      // A file an older release wrote has the datums and not the columns that sum them up.
      const older = stored("test/a", {
        predicted: { LAT: 0, MSL: 2 },
        observed: { MSL: 1.25 },
        has_predicted_datums: undefined,
        predicted_msl_minus_observed_msl_m: undefined,
      });
      await writeFitDatums(other, "test", [older]);
      const read = (await readFitDatums(other, "test")).get("test/a")!;
      assert.equal(read.has_predicted_datums, true);
      assert.equal(read.predicted_msl_minus_observed_msl_m, 0.75);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("takes a fit's kept constants of its own version only", () => {
    assert.deepEqual(
      constantsOf(
        [candidate("x", "v1", "M2"), candidate("x", "v0", "S2"), candidate("x", "v1", "K1", false)],
        "v1",
      ),
      [{ name: "M2", amplitude: 1, phase: 10 }],
    );
  });
});
