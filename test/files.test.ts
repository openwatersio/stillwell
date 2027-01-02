import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { writeDays, writeSteps, type StepRow } from "../src/store/days.ts";
import { HANDLING, published } from "../src/errata.ts";
import { writeLinks } from "../src/links.ts";
import { writeMatches } from "../src/matches.ts";
import { checkRows } from "../src/checks.ts";
import { track } from "../src/checks-history.ts";
import { sourceEntry } from "../src/refresh.ts";
import { Flag, type StoredStation } from "../src/schema.ts";
import { meters, SPAN_M, SPAN_TEXT } from "../src/span.ts";
import { errata, sources } from "../src/sources/index.ts";
import { JUDGE, readAnalysis, writeAnalysis } from "../src/store/analysis.ts";
import {
  ERRATA_SCHEMA,
  FILES,
  SOURCES_SCHEMA,
  SPAN_WORDS,
  columnTypes,
  dataPackage,
  jsonProblems,
  type FileName,
} from "../src/store/files.ts";
import {
  checkFile,
  writeExtremes,
  writeRows,
  writeJson,
  writeJsonArray,
  writeObservations,
  writeChecks,
  writeChecksHistory,
  writeOffsets,
  writeRecent,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import { writeYears } from "../src/store/years.ts";
import type { Fit, FittedCandidate } from "../src/fit/fit.ts";
import type { ReferenceScore } from "../src/fit/references.ts";
import { readConstituents, readFits, readReferences, writeFits } from "../src/fit/store.ts";
import type { FitDatums } from "../src/fit/datums.ts";
import { readFitDatums, writeFitDatums } from "../src/fit/datums.ts";
import { analysisPath } from "../src/store/paths.ts";

// Every field set, so a field added to the type must be added here, where the test below checks that the definition has it.
const STATION: Required<StoredStation> = {
  id: "test/a",
  source: "test",
  source_id: "a",
  name: "A",
  lat: 52,
  lon: 4,
  country_code: "NL",
  kind: "coastal",
  interval_s: 600,
  datum: "NAP",
  datums: { MSL: -0.1 },
  datums_source: { MSL: "source" },
  datums_epoch: { MSL: { start: "2001-01-01", end: "2019-12-31" } },
  datums_attribution: [],
  chart_datum: "LAT",
  official_chart_datum_offset_m: null,
  frame: "source",
  products: ["levels"],
  first: "2001-01-01T00:00:00Z",
  last: "2026-11-01T00:00:00Z",
  missing_years: [2003],
  license: "CC0-1.0",
  commercial_use: true,
  attribution: "Test",
  tide_station: null,
  same_as: [],
  preferred: "test/a",
  errata: [],
  status: "active",
  live: true,
  min_interval_s: null,
  source_qc_start: "2019-07-01T00:00:00Z",
  source_qc_start_inferred: false,
  tidal: true,
  tide_m: 0.8,
  source_url: null,
  epochs: [
    {
      id: 1,
      datum: "NAP",
      since: null,
      until: null,
      seen: "2026-11-01T00:00:00Z",
      reference: null,
      reference_since: null,
      datums: { MSL: -0.1 },
      to_current: 0,
      state: "open",
    },
  ],
};

const HOUR = 3_600_000;
const T = Date.UTC(2026, 0, 1);

const STEP: StepRow = {
  station: "test/a",
  epoch: 1,
  rule: "level_across_gap",
  since: "2023-10-05T00:00:00.000Z",
  before: "2014-09-30T00:00:00.000Z",
  step_m: -1.08,
  threshold_m: 0.5,
};

const FIT: Fit = {
  id: "test/a",
  fitted: "2026-11-25T00:00:00.000Z",
  reason: null,
  version: "0123456789abcdef",
  since: "2005-01-01T00:00:00.000Z",
  until: "2024-01-01T00:00:00.000Z",
  hours: 160000,
  evidence_version: 1,
  calendar_hours: 166536,
  coverage_fraction: 160000 / 166536,
  months_observed: 228,
  longest_run_hours: 5000,
  largest_gap_hours: 48,
  condition_number: 2.1,
  max_pair_correlation: 0.12,
  max_pair_correlation_between: ["M2", "S2"],
  observations_per_parameter: 160000 / 101,
  fitted_score_hours: 159930,
  fitted_variance_explained: 0.95,
  observed_tidal_sd_m: 0.7,
  largest_amplitude_m: 1.02,
  largest_amplitude_constituent: "M2",
  constituents_count: 1,
  constituents_digest: "a".repeat(64),
  candidates_count: 1,
  candidates_digest: "b".repeat(64),
  z0_m: 5.02,
  rms_m: 0.1,
  fitted_rms_m: 0.04,
  residual_lines: 3,
  residual_lines_rms_m: 0.004,
  years: 19,
  node_corrections: "iho",
  engine: "@slackwater/engine@1.0.0",
  held_out: 2024,
  held_out_hours: 8700,
  held_out_rms_m: 0.05,
  held_out_ratio: 1.25,
  variance_explained: 0.9,
  d1_rms_m: 0.01,
  d2_rms_m: 0.02,
  d4_rms_m: 0.003,
  d6_rms_m: 0.001,
  turns: 1400,
  turns_missed: 3,
  turn_time_mean_min: -1.5,
  turn_time_rms_min: 9,
  turn_height_mean_m: 0.001,
  turn_height_rms_m: 0.06,
  mean_range_m: 2.1,
  settled_before: null,
  source_qc_start: "2020-01-01T00:00:00.000Z",
  inputs: JSON.stringify({ versions: { "1 2024": "v" }, epochs: [], errata: {} }),
};
const CANDIDATE: FittedCandidate = {
  id: "test/a",
  version: "0123456789abcdef",
  fitted: "2026-11-25T00:00:00.000Z",
  name: "M2",
  rank: 35,
  doodson: [2, 0, 0, 0, 0, 0, 0],
  speed: 28.9841042,
  kept: true,
  inferred: false,
  reason: null,
  conflict: null,
  amplitude_m: 1.02,
  phase_deg: 31.5,
  amplitude_ci_m: 0.002,
  phase_ci_deg: 0.1,
  snr: 250000,
  yearly_amplitude_sd_m: 0.004,
  yearly_phase_sd_deg: 0.2,
  yearly_se_m: null,
};

const REFERENCE: ReferenceScore = {
  id: "test/a",
  version: "0123456789abcdef",
  fitted: "2026-11-25T00:00:00.000Z",
  reference: "ticon/a-1-xxx-test",
  reference_source: "TICON-4",
  reference_license: "CC-BY-4.0",
  reference_commercial_use: true,
  reference_attribution: "Slackwater database",
  release: "@slackwater/database@1.0.0",
  digest: "fedcba9876543210",
  link: "levels",
  linked: "gesla/a-1-xxx-test",
  node_corrections: "iho",
  node_corrections_assumed: false,
  seen: null,
  constituents: 50,
  unpredicted: 0,
  scored: "2026-11-25T00:00:00.000Z",
  held_out: 2025,
  held_out_hours: 8689,
  held_out_rms_m: 0.06,
  variance_difference_se_m2: 0.00001,
  d1_rms_m: 0.01,
  d2_rms_m: 0.02,
  d4_rms_m: 0.003,
  d6_rms_m: 0.001,
  turns: 1400,
  turns_missed: 10,
  turn_time_mean_min: -1.5,
  turn_time_rms_min: 20,
  turn_height_mean_m: 0.001,
  turn_height_rms_m: 0.05,
};

const DATUMS: FitDatums = {
  id: "test/a",
  version: "0123456789abcdef",
  fitted: "2026-11-25T00:00:00.000Z",
  reduced: "2026-11-25T01:00:00.000Z",
  reason: null,
  datum: "STND",
  epoch: 1,
  since: "2018-01-01T00:00:00.000Z",
  until: "2026-01-01T00:00:00.000Z",
  months: 96,
  observed_hours: 70000,
  inferred_hours: 128,
  observed: { MHHW: 4.336, MHW: 4.193, MSL: 2.798, MLW: 1.336, MLLW: 1.224, MTL: 2.765 },
  predicted_since: "2007-01-01T00:00:00.000Z",
  predicted_until: "2026-01-01T00:00:00.000Z",
  predicted: { HAT: 4.963, MSL: 2.762, LAT: 0.483 },
  has_predicted_datums: true,
  predicted_msl_minus_observed_msl_m: 2.762 - 2.798,
  ignored: ["MA2"],
  package: "@slackwater/datums@0.1.0-beta.0",
  digest: "780821be9bbecc96",
};

const MATCH = {
  a: "test/b",
  b: "test/c",
  since: "2023-01-01T00:00:00Z",
  until: "2026-01-01T00:00:00Z",
  months: 36,
  hours: 26000,
  rms_m: 0.05,
  lag_h: 0,
  lag_rms_m: 0.05,
};

describe("published file definitions", () => {
  // files.ts imports nothing, so its text of the span is checked against the constant here.
  it("give the span as SPAN_M has it", () => {
    assert.deepEqual(SPAN_WORDS, {
      below: `${meters(SPAN_M[0])} m`,
      above: `${meters(SPAN_M[1])} m`,
      span: SPAN_TEXT,
    });
  });

  const NOW = "2026-12-08T00:00:00.000Z";
  // Two findings, for the history: one with numbers and a credit to keep.
  const FOUND = checkRows(
    {
      pairs: {},
      dropped: [],
      skipped: [{ a: "test/a", b: "test/c", how: "near", reason: "would join two test stations" }],
      wide: [],
      disagree: [{ ...MATCH, how: "id" }],
      shifted: [],
      far: [],
    },
    { joined: 0, fromFit: 0, unused: {}, apart: [], computed: 0, far: [], above: [] },
    new Set(["test"]),
  ).rows;

  let store: string;
  before(async () => {
    store = await mkdtemp(join(tmpdir(), "files-"));
  });
  after(() => rm(store, { recursive: true }));

  const writers: Record<FileName, (path: string) => Promise<unknown>> = {
    stations: (path) => writeStations(path, [STATION, { ...STATION, id: "test/0" }]),
    lists: (path) => writeStationList(path, [STATION]),
    offsets: (path) =>
      writeOffsets(path, [
        { station: "test/b", epoch: 1, datum: "MSL", offset_m: 0.1 },
        { station: "test/a", epoch: 2, datum: "LAT", offset_m: 1 },
        { station: "test/a", epoch: 1, datum: "MSL", offset_m: 0.1 },
      ]),
    links: () =>
      writeLinks(store, [
        {
          a: "test/b",
          b: "test/c",
          a_epoch: 1,
          b_epoch: 1,
          since: "2025-01-01T00:00:00Z",
          until: "2026-01-01T00:00:00Z",
          hours: 8000,
          offset_m: 0.2,
          spread_m: 0.004,
        },
      ]),
    matches: () =>
      writeMatches(store, [
        {
          a: "test/b",
          b: "test/c",
          since: "2023-01-01T00:00:00Z",
          until: "2026-01-01T00:00:00Z",
          months: 36,
          hours: 26000,
          rms_m: 0.002,
          lag_h: 0,
          lag_rms_m: 0.002,
        },
      ]),
    // Every finding, given out of order, with nulls in the sort's columns.
    checks: (path) =>
      writeChecks(
        path,
        track(
          checkRows(
            {
              pairs: {},
              dropped: [
                { from: "test/b", to: "test/c", reason: "12 km apart", km: 12.3 },
                { from: "test/a", to: "test/a", reason: "PREFER names no such station" },
              ],
              skipped: [
                { a: "test/a", b: "test/b", how: "near", reason: "would join two test stations" },
              ],
              wide: [["test/a", "test/d"]],
              disagree: [{ ...MATCH, how: "group" }],
              shifted: [{ ...MATCH, lag_h: 1, lag_rms_m: 0.004, how: null }],
              far: [],
            },
            {
              joined: 0,
              fromFit: 0,
              unused: {},
              apart: [],
              computed: 0,
              far: [{ station: "test/a", record: "ticon/a", km: NaN }],
              above: [
                {
                  station: "test/b",
                  datum: "SKN",
                  above_m: 0.97,
                  offset_m: -3,
                  lat_m: -2.03,
                  rms_m: 0.1,
                  source: "computed",
                },
              ],
            },
            new Set(["test"]),
            () => false,
            {
              gaps: [
                {
                  station: "test/a",
                  datum: "LAT",
                  offset_m: -1.5,
                  fit_offset_m: -1.2,
                  offset_source: "computed",
                  held_out_rms_m: 0.05,
                },
                {
                  station: "test/a",
                  datum: "MSL",
                  offset_m: -1,
                  fit_offset_m: -1.3,
                  offset_source: "source",
                  held_out_rms_m: null,
                },
              ],
            },
            undefined,
            {
              found: [{ ...STEP, step_m: 0.81, rule: "datum_jump", threshold_m: 0.75 }, STEP],
              unread: new Map([["test", ["test/a", "test/b"]]]),
              unscanned: new Map([["test", ["test/b"]]]),
            },
          ).rows,
          { rows: [], past: [] },
          NOW,
        ).rows,
      ),
    // A cleared finding, and one whose check hasn't run since.
    "checks-history": (path) =>
      writeChecksHistory(
        path,
        // Both cleared at a second publish, one of them a finding it couldn't look for.
        track([], track(FOUND, { rows: [], past: [] }, "2026-11-01T00:00:00.000Z"), NOW, {
          unchecked: (r) => r.finding === "link_skipped",
        }).past,
      ),
    inventory: () =>
      writeYears(store, "test", [
        { id: "test/a", epoch: 1, year: 2025, hours: 10, flags: [1, 2, 3, 4, 5], version: "x" },
        { id: "test/b", epoch: null, year: null },
        { id: "test/a", epoch: 1, year: 2024, hours: 10, flags: [1, 2, 3, 4, 5], version: "y" },
      ]),
    days: () =>
      writeDays(store, "test", [
        {
          id: "test/a",
          epoch: 1,
          year: 2025,
          version: "x",
          days: [20089, 20090],
          median: [1.25, 1.5],
          mean: [1.2, null],
        },
        { id: "test/a", epoch: 1, year: 2024, version: "y", days: [], median: [], mean: [] },
      ]),
    steps: () => writeSteps(store, "test", [{ ...STEP, epoch: 2 }, STEP]),
    analysis: () =>
      writeAnalysis(store, "test", [
        {
          id: "test/a",
          analyzed: "2026-11-01T00:00:00Z",
          rules: "r",
          judge: "j",
          tidal: null,
          tide_m: null,
          days: null,
          drains: null,
          step_s: null,
          level_m: null,
          sea_level: null,
          requalified: null,
        },
      ]),
    fits: () => writeFits(store, "test", [FIT], [CANDIDATE]),
    constituents: () => writeFits(store, "test", [FIT], [CANDIDATE]),
    references: () => writeFits(store, "test", [FIT], [CANDIDATE], [REFERENCE]),
    "fit-datums": () =>
      writeFitDatums(store, "test", [
        DATUMS,
        {
          ...DATUMS,
          id: "test/b",
          reason: "too short",
          since: null,
          until: null,
          months: null,
          observed_hours: null,
          inferred_hours: null,
          observed: null,
          ignored: [],
        },
      ]),
    recent: (path) =>
      writeRecent(path, [
        [
          { station: "test/b", epoch: 1, time: T, level: 1, flag: Flag.good, received: T },
          { station: "test/a", epoch: 2, time: T + HOUR, level: 1, flag: Flag.suspect },
          { station: "test/a", epoch: 2, time: T, level: 1, flag: Flag.good, source_flag: 0 },
        ],
      ]),
    levels: (path) =>
      writeObservations(
        path,
        [
          { time: T + HOUR, level: 1.5, flag: Flag.good, source_flag: Flag.good, received: T },
          { time: T, level: 1, flag: Flag.preliminary },
        ],
        "NAP",
      ),
    extremes: (path) =>
      writeExtremes(
        path,
        [
          { time: T + HOUR, level: 1, type: "high", flag: Flag.good },
          { time: T, level: -1, type: "low", flag: Flag.good },
        ],
        "NAP",
      ),
    predictions: (path) =>
      writeObservations(path, [{ time: T, level: 1, flag: Flag.preliminary }], "SKN"),
    "predicted-extremes": (path) =>
      writeExtremes(
        path,
        [{ time: T, level: 1, type: "high", flag: Flag.good, transit: 100, event: 1 }],
        "SKN",
      ),
  };

  for (const [name, write] of Object.entries(writers) as [FileName, typeof writers.levels][]) {
    it(`writes ${FILES[name].path} as its definition says`, async () => {
      const path = join(
        store,
        FILES[name].path
          .replace("<source>", "test")
          .replace(/\[.*?\]/, "")
          .replace(/<(\w+)>/g, "$1"),
      );
      await write(path);
      assert.deepEqual(await checkFile(path, FILES[name]), []);
    });
  }

  it("defines a column for every station field", () => {
    assert.deepEqual(Object.keys(STATION).sort(), FILES.stations.columns.map((c) => c.name).sort());
  });

  it("finds a file that differs", async () => {
    const path = join(store, "differs.parquet");
    await writeObservations(path, [{ time: T, level: 1, flag: Flag.good }], "NAP");
    const { levels: obs, extremes } = FILES;
    assert.deepEqual(await checkFile(path, extremes), [
      "no column type",
      "unexpected columns source_flag, received",
    ]);
    assert.deepEqual(
      await checkFile(path, {
        ...obs,
        columns: obs.columns.map((c) => (c.name === "level_m" ? { ...c, type: "DOUBLE" } : c)),
      }),
      ["level_m is FLOAT, not DOUBLE"],
    );
    assert.deepEqual(
      await checkFile(path, {
        ...obs,
        columns: obs.columns.map((c) => (c.name === "received" ? { ...c, nullable: false } : c)),
      }),
      ["1 nulls in received"],
    );
    await writeOffsets(path, [
      { station: "b", epoch: 1, datum: "MSL", offset_m: 0 },
      { station: "a", epoch: 1, datum: "MSL", offset_m: 0 },
    ]);
    assert.deepEqual(await checkFile(path, { ...FILES.offsets, sort: ["offset_m", "datum"] }), []);
    assert.deepEqual(await checkFile(path, { ...FILES.offsets, sort: ["station DESC"] }), [
      "2 rows out of order",
    ]);
  });

  it("publishes sources.json for every source as its schema says", async () => {
    const path = join(store, "sources.json");
    await writeJsonArray(
      path,
      // Every other source with its backfill known, so both forms are checked.
      Object.values(sources).map((s, i) =>
        sourceEntry(
          s.metadata,
          [{ status: "active", commercial_use: true, missing_years: [2003] }],
          i % 2 ? 1990 : undefined,
        ),
      ),
    );
    const published = JSON.parse(await readFile(path, "utf8"));
    assert.deepEqual(jsonProblems(SOURCES_SCHEMA, published), []);
    // What a window rests on is published beside it, and null where there is none.
    const entry = (id: string) => published.find((s: { id: string }) => s.id === id);
    assert.equal(entry("iwls").prominent_notice, true);
    assert.equal(entry("rws").prominent_notice, false);
    assert.deepEqual(
      ["gesla", "cdec", "coops"].map((id) => [
        entry(id).settles_after_months,
        entry(id).settles_basis,
      ]),
      [
        [0, "stated"],
        [1, "decided"],
        [null, null],
      ],
    );
    assert.deepEqual(
      jsonProblems(SOURCES_SCHEMA, [{ ...published[0], settles_basis: "guessed" }]),
      [`$[0].settles_basis: "guessed" isn't one of stated, measured, decided, null`],
    );
    // A source needs a mailbox or a form.
    for (const contact of [{}, { email: null, url: null }])
      assert.deepEqual(jsonProblems(SOURCES_SCHEMA, [{ ...published[0], contact }]), [
        "$[0].contact: fits none of its 2 forms",
      ]);
  });

  it("publishes errata.json for every erratum as its schema says", async () => {
    const path = join(store, "errata.json");
    await writeJsonArray(path, published(errata));
    assert.deepEqual(jsonProblems(ERRATA_SCHEMA, JSON.parse(await readFile(path, "utf8"))), []);
    assert.deepEqual(
      jsonProblems(ERRATA_SCHEMA, [{ ...published(errata)[0], handling: "x", extra: 1 }]),
      [
        `$[0].handling: "x" isn't one of corrected, flagged, dropped, refused, avoided, kept`,
        "$[0]: unexpected extra",
      ],
    );
    for (const day of ["2019-02-31", "2026-13-01", "2026-11-31"])
      assert.deepEqual(jsonProblems(ERRATA_SCHEMA, [{ ...published(errata)[0], since: day }]), [
        `$[0].since: ${day} isn't a date`,
      ]);
  });

  it("reads a fit, its candidates and its records' scores back as written", async () => {
    await writeFits(store, "test", [FIT], [CANDIDATE], [REFERENCE]);
    assert.deepEqual([...(await readFits(store, "test")).values()], [FIT]);
    assert.deepEqual(await readConstituents(store, "test"), [CANDIDATE]);
    assert.deepEqual(await readReferences(store, "test"), [REFERENCE]);
  });

  it("accepts retained legacy rows in a partially upgraded fit file", async () => {
    const legacy = {
      ...FIT,
      id: "test/legacy",
      evidence_version: undefined,
      constituents_count: undefined,
      constituents_digest: undefined,
      candidates_count: undefined,
      candidates_digest: undefined,
    };
    const oldCandidate = { ...CANDIDATE, id: legacy.id, fitted: null };
    await writeFits(store, "mixed", [FIT, legacy], [CANDIDATE, oldCandidate], []);
    assert.deepEqual(await checkFile(join(store, "mixed/fits.parquet"), FILES.fits), []);
    assert.deepEqual(
      await checkFile(join(store, "mixed/constituents.parquet"), FILES.constituents),
      [],
    );

    await writeFits(store, "invalid", [{ ...legacy, evidence_version: 1 }], [oldCandidate], []);
    assert.deepEqual(await checkFile(join(store, "invalid/fits.parquet"), FILES.fits), [
      "1 invalid fit evidence rows",
    ]);

    const withoutDigests = Object.fromEntries(
      Object.entries(columnTypes(FILES.fits)).filter(
        ([name]) =>
          ![
            "constituents_count",
            "constituents_digest",
            "candidates_count",
            "candidates_digest",
          ].includes(name),
      ),
    );
    const oldPath = join(store, "legacy-fits.parquet");
    await writeRows(oldPath, [legacy], withoutDigests, FILES.fits.sort.join(", "));
    assert.deepEqual(await checkFile(oldPath, FILES.fits), []);
    const incompletePath = join(store, "incomplete-fits.parquet");
    await writeRows(
      incompletePath,
      [{ ...legacy, evidence_version: 1 }],
      withoutDigests,
      FILES.fits.sort.join(", "),
    );
    assert.deepEqual(await checkFile(incompletePath, FILES.fits), ["1 invalid fit evidence rows"]);
  });

  it("writes more candidate rows than it sends DuckDB at a time", async () => {
    // A source's rows are written in parts of 50,000, since joined they can pass a string's length.
    const rows = Array.from({ length: 100_001 }, (_, i) => ({
      ...CANDIDATE,
      id: `test/${String(Math.floor(i / 400)).padStart(4, "0")}`,
      rank: (i % 400) + 1,
    }));
    await writeFits(store, "test", [FIT], rows, []);
    const back = await readConstituents(store, "test");
    assert.equal(back.length, rows.length);
    assert.deepEqual(back.at(-1), rows.at(-1));
    assert.deepEqual(back[50_000], rows[50_000]);
  });

  it("reads a fit's datums back as written", async () => {
    const none = {
      ...DATUMS,
      id: "test/b",
      reason: "too short",
      since: null,
      until: null,
      months: null,
      observed_hours: null,
      inferred_hours: null,
      observed: null,
      predicted_msl_minus_observed_msl_m: null,
      ignored: [],
    };
    await writeFitDatums(store, "test", [none, DATUMS]);
    assert.deepEqual([...(await readFitDatums(store, "test")).values()], [DATUMS, none]);
  });

  it("lists every handling an erratum can have", () => {
    assert.deepEqual(ERRATA_SCHEMA.items!.properties!.handling!.enum, [...HANDLING]);
  });

  it("passes an analysis file written before `judge`, `step_s` or `sea_level` was kept", async () => {
    const path = join(store, "old-analysis.parquet");
    const { judge: _, step_s: __, sea_level: ___, ...columns } = columnTypes(FILES.analysis);
    await writeRows(
      path,
      [{ id: "test/a", analyzed: "2026-01-01T00:00:00Z", rules: "r" }],
      columns,
      "id",
    );
    assert.deepEqual(await checkFile(path, FILES.analysis), []);
  });

  it("passes a matches.parquet or checks.parquet written before the readings were compared", async () => {
    for (const name of ["matches", "checks"] as const) {
      const path = join(store, `old-${name}.parquet`);
      const columns = Object.fromEntries(
        Object.entries(columnTypes(FILES[name])).filter(([c]) => !c.startsWith("reading_")),
      );
      await writeRows(path, [], columns, FILES[name].sort.join(", "));
      assert.deepEqual(await checkFile(path, FILES[name]), [], name);
    }
  });

  it("reads an analysis file an older build rewrote without `step_s` as judged under no `JUDGE`", async () => {
    const { step_s: _, sea_level: __, ...columns } = columnTypes(FILES.analysis);
    await writeRows(
      analysisPath(store, "older"),
      [{ id: "older/a", analyzed: "2026-01-01T00:00:00Z", rules: "r", judge: JUDGE }],
      columns,
      "id",
    );
    const row = (await readAnalysis(store, "older")).get("older/a")!;
    assert.deepEqual([row.judge, row.step_s, row.sea_level], [null, null, null]);
  });

  it("refuses to check a local path that would glob other files", async () => {
    await assert.rejects(
      checkFile(join(store, "test/a*/levels/1/2026.parquet"), FILES.levels),
      /glob/,
    );
  });

  it("writes datapackage.json as it is", async () => {
    const path = join(store, "datapackage.json");
    await writeJson(path, dataPackage());
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), dataPackage());
  });
});
