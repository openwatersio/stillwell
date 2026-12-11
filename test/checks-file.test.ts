import { findingId } from "../src/checks-history.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkRows, describeRefusals, refusalSummary, type CheckRow } from "../src/checks.ts";
import { CHART_ABOVE_M } from "../src/datums.ts";
import {
  MATCHES_DIGEST,
  matchesDigest,
  readingsOf,
  readMatches,
  shiftedByData,
  unmeasuredColumns,
  writeMatches,
  type DataMatch,
} from "../src/matches.ts";
import type { FitDatumGap } from "../src/fit/datum-checks.ts";
import migration from "../src/migrations/20261206-checks-file.ts";
import fitMigration from "../src/migrations/20261206-fit-datum-findings.ts";
import readingLags, {
  checkProblems,
  KNOWN,
  readingProblems,
  uncompared,
} from "../src/migrations/20261207-reading-lags.ts";
import relayClocks, {
  excuseChanged,
  LISTED,
  lost,
  unjudged,
} from "../src/migrations/20261207-relay-clock-offsets.ts";
import { MatchesChangedError, StoreReadError } from "../src/errata.ts";
import type { LinkReport } from "../src/same-as.ts";
import {
  checkFile,
  writeChecks,
  writeObservations,
  writeRows,
  writeStationList,
} from "../src/store/parquet.ts";
import { FILES, columnTypes } from "../src/store/files.ts";
import {
  checksPath,
  matchesPath,
  seriesPath,
  stationListPath,
  stationsPath,
} from "../src/store/paths.ts";
import { Flag, type StoredStation } from "../src/schema.ts";

let store: string;
beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "checks-file-"));
});
afterEach(() => rm(store, { recursive: true, force: true }));

const match = (a: string, b: string, fields: Partial<DataMatch> = {}): DataMatch => ({
  a,
  b,
  since: "2023-01-01T00:00:00Z",
  until: "2026-01-01T00:00:00Z",
  months: 24,
  hours: 17000,
  rms_m: 0.002,
  lag_h: 0,
  lag_rms_m: 0.002,
  ...fields,
});

// Linked a and b whose levels differ, and c and d, not linked, that agree only an hour apart.
const DIFFER = match("test/a", "test/b", { rms_m: 0.08, lag_rms_m: 0.08 });
const SHIFTED = match("test/c", "test/d", { rms_m: 0.12, lag_h: 1, lag_rms_m: 0.003 });

const NO_LINKS: LinkReport = {
  pairs: {},
  dropped: [],
  skipped: [],
  wide: [],
  disagree: [],
  shifted: [],
  far: [],
};
const NO_DATUMS = {
  joined: 0,
  fromFit: 0,
  computed: 0,
  far: [],
  unused: {},
  apart: [],
  offLevels: [],
  above: [],
};
const REPORT: LinkReport = {
  ...NO_LINKS,
  dropped: [{ from: "test/a", to: "test/gone", reason: "no such station" }],
  disagree: [{ ...DIFFER, how: "data" }],
  shifted: [{ ...SHIFTED, how: null }],
};

const writeStore = async (rows: CheckRow[]) => {
  await writeRows(
    stationsPath(store),
    [
      ...["a", "b", "c", "d"].map((code) => ({
        id: `test/${code}`,
        source: "test",
        source_id: code,
        same_as: code === "a" ? ["test/b"] : code === "b" ? ["test/a"] : [],
      })),
      { id: "coops/1", source: "coops", source_id: "1", same_as: [] },
    ],
    { id: "VARCHAR", source: "VARCHAR", source_id: "VARCHAR", same_as: "VARCHAR[]" },
    "id",
  );
  await writeChecks(checksPath(store), rows);
};
const rows = (links: LinkReport, held = new Set(["test"])) =>
  checkRows(links, NO_DATUMS, held).rows;
const verify = async () => {
  const check = migration.steps.find((s) => "check" in s)!;
  await ("verify" in check ? check.verify?.(store) : undefined);
};

describe("checkRows", () => {
  it("leaves out a finding that names a station of a source the store doesn't hold, and counts it", () => {
    const links: LinkReport = {
      ...NO_LINKS,
      dropped: [
        { from: "test/a", to: "secret/x", reason: "no such station" },
        { from: "test/a", to: "test/gone", reason: "no such station" },
      ],
      wide: [["secret/y", "test/b"]],
    };
    const out = checkRows(links, NO_DATUMS, new Set(["test"]));
    assert.deepEqual(
      out.rows.map((r) => [r.finding, r.station, r.other, r.stations]),
      [["link_dropped", "test/a", "test/gone", null]],
    );
    assert.deepEqual([out.otherSource, out.withheld], [2, 0]);
    assert.equal(rows(links, new Set(["test", "secret"])).length, 3);
  });

  it("leaves out a finding that names a withheld station, in any column, and counts it", () => {
    const links: LinkReport = {
      ...NO_LINKS,
      dropped: [
        { from: "test/a", to: "test/held", reason: "no such station" },
        { from: "test/held", to: "test/held", reason: "PREFER names no such station" },
        { from: "test/a", to: "test/gone", reason: "no such station" },
      ],
      wide: [["test/b", "test/held"]],
    };
    const out = checkRows(links, NO_DATUMS, new Set(["test"]), (id) => id === "test/held");
    assert.deepEqual(
      out.rows.map((r) => [r.station, r.other]),
      [["test/a", "test/gone"]],
    );
    assert.deepEqual([out.otherSource, out.withheld], [0, 3]);
    assert.ok(out.rows.every((r) => !r.detail.includes("test/held")));
  });

  it("carries the reports' numbers in typed columns", () => {
    const {
      rows: [far, above],
    } = checkRows(
      NO_LINKS,
      {
        ...NO_DATUMS,
        far: [{ station: "test/a", record: "ticon/a", km: NaN }],
        above: [
          {
            station: "test/b",
            datum: "SKN",
            above_m: 0.9732,
            offset_m: -3.02,
            lat_m: -2.0468,
            rms_m: 0.15,
            source: "computed",
          },
        ],
      },
      new Set(["test"]),
    );
    assert.deepEqual(
      [
        above!.finding,
        above!.station,
        above!.datum,
        above!.offset_m,
        above!.fit_offset_m,
        above!.rms_m,
        above!.above_m,
        above!.offset_source,
        above!.detail,
      ],
      [
        "chart_datum_above_lat",
        "test/b",
        "SKN",
        -3.02,
        -2.0468,
        0.15,
        0.9732,
        "computed",
        "test/b's SKN stands 0.9732 m above the LAT of its own fit, more than 0.46 m, so it isn't named its chart datum.",
      ],
    );
    assert.deepEqual([far!.finding, far!.record, far!.km], ["datum_join_far", "ticon/a", null]);
    assert.match(far!.detail, /has no position/);
  });

  it("describes the chart datums publish didn't name, for its log and step summary", () => {
    const above = {
      station: "test/b",
      datum: "SKN",
      above_m: 0.9732,
      offset_m: -3.02,
      lat_m: -2.0468,
      rms_m: 0.15,
      source: "computed" as const,
    };
    const { rows } = checkRows(NO_LINKS, { ...NO_DATUMS, above: [above] }, new Set(["test"]));
    assert.deepEqual(describeRefusals(rows), [
      "1 fixed chart datums stand more than 0.46 m above the LAT of their station's own fit, and aren't named its chart datum (`chart_datum_above_lat` in checks.parquet):",
      "  test/b's SKN stands 0.9732 m above the LAT of its own fit, more than 0.46 m, so it isn't named its chart datum.",
    ]);
    assert.equal(describeRefusals([]).length, 1);
    assert.equal(
      refusalSummary(rows),
      [
        describeRefusals(rows)[0],
        "```",
        "  test/b's SKN stands 0.9732 m above the LAT of its own fit, more than 0.46 m, so it isn't named its chart datum.",
        "```",
        "",
        "",
      ].join("\n"),
    );
    // A blank line after it, so the next block of the summary starts a paragraph of its own.
    assert.equal(refusalSummary([]), `${describeRefusals([])[0]}\n\n`);
  });
});

const NO_FITS = { gaps: [], unread: [] };

describe("out_of_span", () => {
  const spans = new Map([
    ["test/a", { below: 1200, above: 1, years: [2004, 2005, 2009] }],
    ["test/b", { below: 0, above: 1, years: [2026] }],
    ["test/held", { below: 3, above: 0, years: [2020] }],
    ["secret/x", { below: 3, above: 0, years: [2020] }],
  ]);

  it("names each station whose source sent levels outside the span, with the counts in typed columns", () => {
    const out = checkRows(
      NO_LINKS,
      NO_DATUMS,
      new Set(["test"]),
      (id) => id === "test/held",
      NO_FITS,
      { spans, unread: new Map() },
    );
    assert.deepEqual(
      out.rows.map((r) => [r.finding, r.station, r.count, r.below, r.above, r.years, r.detail]),
      [
        [
          "out_of_span",
          "test/a",
          1201,
          1200,
          1,
          [2004, 2005, 2009],
          "test/a's source sent 1,201 levels outside −500 to 9,000 m in 3 years from 2004 to 2009, 1,200 below and 1 above.",
        ],
        [
          "out_of_span",
          "test/b",
          1,
          0,
          1,
          [2026],
          "test/b's source sent 1 level outside −500 to 9,000 m in 2026, 0 below and 1 above.",
        ],
      ],
    );
    // Another store's station and a withheld one are left out, and counted.
    assert.deepEqual([out.otherSource, out.withheld], [1, 1]);
    // The other findings' columns stay empty.
    assert.deepEqual(
      [
        out.rows[0]!.other,
        out.rows[0]!.km,
        out.rows[0]!.months,
        out.rows[0]!.reading_months,
        out.rows[0]!.reading_lags,
        out.rows[0]!.above_m,
      ],
      [null, null, null, null, null, null],
    );
  });

  it("writes rows the file's definition and the migration's check accept", async () => {
    await writeStore(
      checkRows(NO_LINKS, NO_DATUMS, new Set(["test"]), () => false, NO_FITS, {
        spans,
        unread: new Map(),
      }).rows.filter((r) => r.station !== "test/held"),
    );
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
    await verify();
  });
});

describe("inventory_unread", () => {
  it("names each source whose inventory couldn't be read, with its listed stations", async () => {
    const out = checkRows(NO_LINKS, NO_DATUMS, new Set(["test"]), () => false, NO_FITS, {
      spans: new Map(),
      unread: new Map([["test", ["test/a", "test/b"]]]),
    });
    assert.deepEqual(
      out.rows.map((r) => [r.finding, r.station, r.stations, r.count, r.detail]),
      [
        [
          "inventory_unread",
          "test/a",
          ["test/a", "test/b"],
          null,
          "test's inventory is missing or couldn't be read, so its 2 stations' levels outside −500 to 9,000 m weren't counted.",
        ],
      ],
    );
    await writeStore(out.rows);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });
});

describe("levels_shifted", () => {
  const months = (confirmed: number) => ({
    reading_months: 30,
    reading_confirmed: confirmed,
    reading_lags: confirmed
      ? [
          { slot_min: 0, lag_min: 45 },
          { slot_min: 30, lag_min: 60 },
        ]
      : null,
    reading_slots_of: confirmed ? "test/c" : null,
    reading_share: confirmed ? 0.9 : null,
    reading_share_zero: confirmed ? 0.25 : null,
  });
  const shifted = (fields: Partial<DataMatch>) =>
    rows({ ...NO_LINKS, shifted: [{ ...SHIFTED, how: null, ...fields }] })[0]!;

  it("says whether the readings confirm a clock offset, don't, or weren't compared", () => {
    const confirmed = shifted(months(24));
    assert.deepEqual(
      [
        confirmed.reading_months,
        confirmed.reading_confirmed,
        confirmed.reading_lags,
        confirmed.reading_share,
        confirmed.reading_share_zero,
      ],
      [30, 24, months(24).reading_lags, 0.9, 0.25],
    );
    assert.match(
      confirmed.detail,
      /Their readings confirm a clock offset: in 24 of the 30 months measured, most of those compared are equal with test\/d's times moved 45 min for test\/c's readings at :00 and 60 min for those at :30, 90% equal against 25% at the same times\.$/,
    );
    assert.match(
      shifted({
        ...months(24),
        reading_lags: [0, 15, 30, 45].map((slot_min) => ({ slot_min, lag_min: 60 })),
      }).detail,
      /equal with test\/d's times moved 60 min, 90% equal/,
    );
    assert.match(
      shifted(months(5)).detail,
      /Their readings don't confirm a clock offset: 5 of the 30 months measured do, under the 6 needed\.$/,
    );
    const unread = shifted({});
    assert.match(unread.detail, /Their readings haven't been compared yet\.$/);
    assert.equal(unread.reading_months, null);
    // Measured, with no month that confirms, isn't the same as not compared.
    assert.equal(shifted(months(0)).reading_months, 30);
  });

  it("tells a pair compared with nothing measurable from one not compared yet, and says why", () => {
    const means = shifted({ ...unmeasuredColumns("hourly_means") });
    assert.deepEqual([means.reading_months, means.reading_unmeasured], [0, "hourly_means"]);
    assert.match(
      means.detail,
      /Their readings were compared and couldn't be measured: one record holds hourly means, which equal no reading\.$/,
    );
    assert.match(
      shifted(unmeasuredColumns("too_few_readings")).detail,
      /couldn't be measured: no month has 200 readings shared at a lag in every slot of the hour and at the same times\.$/,
    );
  });

  it("writes the reading columns as the file's definition says", async () => {
    await writeChecks(checksPath(store), [
      shifted(months(24)),
      shifted({}),
      shifted(unmeasuredColumns("hourly_means")),
    ]);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });
});

describe("checks.parquet", () => {
  it("states the chart datum limit the rule applies, for the surface and the fit's RMS", () => {
    const finding = FILES.checks.columns.find((c) => c.name === "finding")!.description;
    assert.ok(finding.includes(`more than ${CHART_ABOVE_M} m above the LAT`));
    assert.ok(finding.includes(`held-out RMS is no more than ${CHART_ABOVE_M} m`));
    const rms = FILES.checks.columns.find((c) => c.name === "rms_m")!.description;
    assert.ok(rms.includes(`no more than ${CHART_ABOVE_M} m`));
  });

  it("restates no other limit than the rule's, in the files' definitions and the datums guide", async () => {
    // Every limit stated beside a chart datum or the LAT it's tested against.
    const guide = await readFile(
      new URL("../site/src/content/docs/docs/guides/datums.mdx", import.meta.url),
      "utf8",
    );
    const texts = [
      ...Object.values(FILES).flatMap((f) => f.columns.map((c) => c.description)),
      guide,
    ];
    const stated = texts.flatMap((t) =>
      [
        ...t.matchAll(
          /(\d+(?:\.\d+)?) m (?:above the LAT|or less above)|no more than (\d+(?:\.\d+)?) m\b/g,
        ),
      ].map((m) => m[1] ?? m[2]),
    );
    assert.ok(stated.length >= 4, String(stated.length));
    assert.deepEqual([...new Set(stated)], [String(CHART_ABOVE_M)]);
  });

  it("sorts rows that differ only in their detail by it", async () => {
    // LINKS and UNLINKS both naming a missing station give two rows alike but for the reason.
    const tied = rows({
      ...NO_LINKS,
      dropped: [
        { from: "test/a", to: "test/gone", reason: "LINKS names no such station" },
        { from: "test/a", to: "test/gone", reason: "UNLINKS names no such station" },
      ],
    });
    // Written in the other order, the file isn't sorted as its definition says.
    await writeRows(
      checksPath(store),
      tied.map((r) => ({ ...r, finding_id: findingId(r) })),
      columnTypes(FILES.checks),
      "finding, detail DESC",
    );
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), ["2 rows out of order"]);
  });
});

describe("20261206-checks-file", () => {
  it("passes when the file holds listed stations, a dropped link to a station no list has, and a linked pair that differs", async () => {
    await writeStore(rows(REPORT));
    await verify();
  });

  it("reads no matches.parquet, so a newer comparison can't fail it", async () => {
    await writeStore(rows(REPORT));
    await writeMatches(store, [match("test/a", "test/b"), match("test/c", "test/d")]);
    await verify();
  });

  it("passes an empty file, which a store with no findings among its own stations has", async () => {
    await writeStore([]);
    await verify();
  });

  it("fails on a row twice, a station not listed, of another source or withheld, or a differing pair not linked", async () => {
    const [dropped] = rows(REPORT);
    await writeStore([...rows(REPORT), dropped!]);
    await assert.rejects(verify, /a link_dropped row is there twice/);
    await writeStore(
      rows({ ...REPORT, skipped: [{ a: "test/a", b: "test/z", how: "near", reason: "x" }] }),
    );
    await assert.rejects(verify, /link_skipped names test\/z, which stations.parquet lacks/);
    await writeStore(rows({ ...REPORT, shifted: [{ ...SHIFTED, b: "test/z", how: null }] }));
    await assert.rejects(verify, /levels_shifted names test\/z, which stations.parquet lacks/);
    // A link to a restricted source's station, which this store doesn't hold.
    await writeStore(
      rows(
        { ...REPORT, dropped: [{ from: "test/a", to: "secret/x", reason: "no such station" }] },
        new Set(["test", "secret"]),
      ),
    );
    await assert.rejects(
      verify,
      /link_dropped names secret\/x, of a source this store doesn't hold/,
    );
    // CO-OPS withholds its GPS buoy.
    await writeStore(
      rows(
        {
          ...REPORT,
          dropped: [{ from: "coops/1", to: "coops/9414796", reason: "no such station" }],
        },
        new Set(["test", "coops"]),
      ),
    );
    await assert.rejects(verify, /link_dropped names coops\/9414796, which is withheld/);
    await writeStore(
      rows({ ...REPORT, disagree: [{ ...match("test/a", "test/c"), how: "group" }] }),
    );
    await assert.rejects(verify, /levels_differ names test\/a and test\/c, which aren't linked/);
  });
});

describe("20261206-fit-datum-findings", () => {
  const verifyFits = async () => {
    const check = fitMigration.steps.find((s) => "check" in s)!;
    await ("verify" in check ? check.verify?.(store) : undefined);
  };
  const gap = (fields: Partial<FitDatumGap> = {}): FitDatumGap => ({
    station: "test/a",
    datum: "LAT",
    offset_m: -1.5,
    fit_offset_m: -1.2,
    offset_source: "slackwater-database",
    held_out_rms_m: 0.05,
    ...fields,
  });
  // As publish writes them: checks.parquet, then stations.parquet.
  const writeFitStore = async (
    gaps: FitDatumGap[],
    { tidal = true, extra = (_rows: CheckRow[]): CheckRow[] => [] } = {},
  ) => {
    const { rows } = checkRows(NO_LINKS, NO_DATUMS, new Set(["test"]), () => false, { gaps });
    await writeChecks(checksPath(store), [...rows, ...extra(rows)]);
    await writeRows(
      stationsPath(store),
      [
        {
          id: "test/a",
          source: "test",
          tidal,
          datums: { LAT: -1.5, MSL: -2.3 },
          datums_source: { LAT: "slackwater-database", MSL: "computed" },
        },
      ],
      {
        id: "VARCHAR",
        source: "VARCHAR",
        tidal: "BOOLEAN",
        datums: "MAP(VARCHAR, DOUBLE)",
        datums_source: "MAP(VARCHAR, VARCHAR)",
      },
      "id",
    );
  };

  it("passes rows that stand on the station's datums, and an empty file, as a source not fitted gives", async () => {
    await writeFitStore([
      gap(),
      // A large tidal residual doesn't gate MSL.
      gap({ datum: "MSL", offset_m: -2.3, offset_source: "computed", held_out_rms_m: 0.5 }),
    ]);
    await verifyFits();
    await writeFitStore([]);
    await verifyFits();
  });

  it("reads no fit files, so a newer fit can't fail it", async () => {
    await writeFitStore([gap()]);
    await mkdir(join(store, "test"), { recursive: true });
    await writeFile(join(store, "test", "fits.parquet"), "not parquet");
    await writeFile(join(store, "test", "datums.parquet"), "not parquet");
    await verifyFits();
  });

  it("fails where publish couldn't read a source's fits", async () => {
    // A row as an earlier publish wrote one: no publish writes the finding now.
    await writeFitStore([gap()], {
      extra: ([row]) => [
        {
          ...row!,
          finding: "fits_unread" as never,
          datum: null,
          stations: ["test/a"],
          detail: "test's fits couldn't be read.",
        },
      ],
    });
    await assert.rejects(verifyFits, /publish couldn't read the fits of 1 sources: test's fits/);
  });

  it("fails on a row twice, another offset or origin than the station's, a gap the rule doesn't count, or a station that isn't tidal", async () => {
    await writeFitStore([gap(), gap()]);
    await assert.rejects(verifyFits, /test\/a LAT has two rows/);
    await writeFitStore([gap({ offset_m: -1.6 })]);
    await assert.rejects(verifyFits, /offset_m is -1.6, datums has -1.5/);
    await writeFitStore([gap({ offset_source: "computed" })]);
    await assert.rejects(verifyFits, /offset_source is computed/);
    await writeFitStore([gap({ fit_offset_m: -1.4 })]);
    await assert.rejects(verifyFits, /don't differ by the rule/);
    await writeFitStore([gap({ held_out_rms_m: 0.4 })]);
    await assert.rejects(verifyFits, /don't differ by the rule/);
    // The gap equals the RMS at the precision both are stored at.
    await writeFitStore([gap({ fit_offset_m: -1.25, held_out_rms_m: 0.25 })]);
    await assert.rejects(verifyFits, /don't differ by the rule/);
    await writeFitStore([gap({ station: "test/z" })]);
    await assert.rejects(verifyFits, /test\/z LAT: stations.parquet lacks the station/);
    await writeFitStore([gap()], { tidal: false });
    await assert.rejects(verifyFits, /the station isn't tidal/);
  });
});

describe("20261207-reading-lags", () => {
  const held = new Set(["test", "usace", "usgs"]);
  const known = match(KNOWN.a, KNOWN.b, {
    rms_m: 0.12,
    lag_h: -1,
    lag_rms_m: 0.003,
    reading_months: 30,
    reading_unmeasured: null,
    reading_confirmed: 24,
    reading_lags: [{ slot_min: 0, lag_min: KNOWN.lag_min }],
    reading_slots_of: KNOWN.a,
    reading_share: 0.9,
    reading_share_zero: 0.3,
  });
  const means = { ...SHIFTED, ...unmeasuredColumns("hourly_means") };
  const good = [known, means, DIFFER];
  const published = (matches: DataMatch[]) =>
    rows(
      { ...NO_LINKS, shifted: matches.filter(shiftedByData).map((m) => ({ ...m, how: null })) },
      held,
    );
  const verifyReadings = async () => {
    const check = readingLags.steps.find((s) => "check" in s)!;
    await ("verify" in check ? check.verify?.(store) : undefined);
  };
  const writeBoth = async (matches: DataMatch[], checks: CheckRow[], matchesFirst = true) => {
    await writeMatches(store, matches);
    await writeChecks(checksPath(store), checks);
    const [older, newer] = [new Date("2026-12-01"), new Date("2026-12-02")];
    await utimes(matchesPath(store), older, matchesFirst ? older : newer);
    await utimes(checksPath(store), older, matchesFirst ? newer : older);
  };

  it("passes compared, confirmed and unmeasured shifted pairs, a pair that isn't shifted, and their checks rows", async () => {
    assert.deepEqual(readingProblems(good), []);
    assert.deepEqual(checkProblems(published(good), good), []);
    await writeBoth(good, published(good));
    await verifyReadings();
  });

  it("fails on each malformed or missing value in matches.parquet", () => {
    const without = (m: DataMatch, fields: Partial<DataMatch>) =>
      readingProblems(good.map((g) => (g === m ? { ...m, ...fields } : g)));
    const cases: [DataMatch, Partial<DataMatch>, RegExp][] = [
      // A pair that isn't shifted, as a linked copy, is judged as any other.
      [DIFFER, { reading_months: 3 }, /test\/a test\/b confirms null of 3 months/],
      // Not compared: every reading column null.
      [
        DIFFER,
        { reading_confirmed: 8 },
        /test\/a test\/b has reading columns with no months measured/,
      ],
      [DIFFER, { reading_on_time: 0 }, /has reading columns with no months measured/],
      [
        DIFFER,
        { reading_unmeasured: "too_few_readings" },
        /has reading columns with no months measured/,
      ],
      [
        DIFFER,
        { reading_lags: [{ slot_min: 0, lag_min: -60 }] },
        /has reading columns with no months/,
      ],
      // Counts are whole numbers from 0, though they add up.
      [
        known,
        { reading_on_time: -1 },
        /counts 30 months, 24 confirming and -1 on time, not whole numbers/,
      ],
      [known, { reading_confirmed: -2 }, /-2 confirming .* not whole numbers/],
      [known, { reading_months: 30.5 }, /counts 30.5 months/],
      [means, { reading_unmeasured: null }, /has 0 months measured and reason null/],
      [means, { reading_unmeasured: "bogus" as never }, /reason bogus/],
      [means, { reading_confirmed: 0 }, /confirms 0 of 0 months/],
      [known, { reading_confirmed: 31 }, /confirms 31 of 30 months/],
      [known, { reading_confirmed: null }, /confirms null of 30 months/],
      [known, { reading_share: null }, /has lags, minutes or shares only in part/],
      [known, { reading_slots_of: "test/z" }, /gives slots of test\/z/],
      [known, { reading_share_zero: 1.5 }, /has a share of 1.5/],
      [
        known,
        {
          reading_lags: [
            { slot_min: 0, lag_min: -60 },
            { slot_min: 30, lag_min: 60 },
          ],
        },
        /lags -60, 60, not one offset/,
      ],
      [known, { reading_lags: [{ slot_min: 0, lag_min: 0 }] }, /lags 0, not one offset/],
      [known, { reading_on_time: 7 }, /on time in 7 and confirms 24 of 30 months/],
      [means, { reading_on_time: 0 }, /on time in 0 and confirms 0 of 0 months/],
      [known, { reading_lags: [{ slot_min: 0, lag_min: -240 }] }, /a slot :0 at -240 min/],
      [known, { reading_lags: [{ slot_min: 60, lag_min: -60 }] }, /a slot :60 at -60 min/],
      [
        known,
        {
          reading_lags: [
            { slot_min: 30, lag_min: -60 },
            { slot_min: 0, lag_min: -60 },
          ],
        },
        /a slot :0 at -60 min/,
      ],
      [known, { reading_confirmed: 5 }, /usace\/MVK.Tendal confirms 5 months/],
      [known, { reading_lags: [{ slot_min: 0, lag_min: -45 }] }, /not 6 at -60 min/],
    ];
    for (const [m, fields, problem] of cases) assert.match(without(m, fields).join("\n"), problem);
    assert.match(
      readingProblems([means, DIFFER]).join("\n"),
      /usace\/MVK.Tendal and usgs\/07369500 weren't compared/,
    );
  });

  it("lists a shifted pair whose readings weren't compared, without failing on it", () => {
    const kept = good.map((g) => (g === means ? { ...means, ...readingsOf({} as DataMatch) } : g));
    assert.deepEqual(readingProblems(kept), []);
    assert.deepEqual(uncompared(kept), ["test/c test/d"]);
    assert.deepEqual(uncompared(good), []);
  });

  it("fails where checks.parquet doesn't carry matches.parquet's values, both ways", () => {
    const checks = published(good);
    const at = checks.findIndex((r) => r.station === KNOWN.a);
    const changed = checks.map((r, i) => (i === at ? { ...r, reading_share: 0.8 } : r));
    assert.match(
      checkProblems(changed, good).join("\n"),
      /levels_shifted usace\/MVK.Tendal usgs\/07369500 has reading_share 0.8, not 0.9/,
    );
    const other = rows({ ...NO_LINKS, disagree: [{ ...DIFFER, how: "group" }] }, held);
    assert.match(
      checkProblems([...checks, { ...other[0]!, reading_months: 3 }], good).join("\n"),
      /levels_differ test\/a test\/b has reading_months 3, not null/,
    );
    assert.match(
      checkProblems(checks, [known, DIFFER]).join("\n"),
      /levels_shifted test\/c test\/d isn't in matches.parquet/,
    );
    assert.match(
      checkProblems(published([means]), good).join("\n"),
      /no confirmed levels_shifted row for usace\/MVK.Tendal/,
    );
  });

  it("waits for the next publish where matches.parquet was written after checks.parquet", async () => {
    const stale = published([means]);
    await writeBoth(good, stale, false);
    await verifyReadings();
    await writeBoth(good, stale);
    await assert.rejects(verifyReadings, /problems in checks.parquet/);
    await writeBoth([means, DIFFER], published(good), false);
    await assert.rejects(verifyReadings, /problems in matches.parquet/);
  });
});

describe("20261207-relay-clock-offsets", () => {
  const ID = "usace-relay-clock-offsets";
  const gauge = (id: string) => (id === KNOWN.a ? KNOWN.b : id.replace("usace/", "usgs/"));
  const listing = (ids: string[], at: string[] = ids) =>
    ids.flatMap((id) => [
      { id, source: "usace", errata: at.includes(id) ? [ID] : [], same_as: [gauge(id)] },
      { id: gauge(id), source: "usgs", errata: [], same_as: [id] },
    ]);
  const verify = async () => {
    const check = relayClocks.steps.find((s) => "check" in s)!;
    await ("verify" in check ? check.verify?.(store) : undefined);
  };
  /** A relay's pair, its readings confirmed on another clock in `confirmed` months. */
  const pair = (id: string, confirmed = 24) =>
    match(id, gauge(id), {
      reading_months: 30,
      reading_unmeasured: null,
      reading_confirmed: confirmed,
      reading_on_time: 0,
      reading_lags: confirmed ? [{ slot_min: 0, lag_min: KNOWN.lag_min }] : null,
      reading_slots_of: confirmed ? id : null,
      reading_share: confirmed ? 0.9 : null,
      reading_share_zero: confirmed ? 0.3 : null,
    });
  /** stations.parquet, naming the pairs in matches.parquet as read where `published`, as publish does. */
  const write = async (rows: Record<string, unknown>[], published = true) =>
    writeRows(
      stationsPath(store),
      rows,
      { id: "VARCHAR", source: "VARCHAR", errata: "VARCHAR[]", same_as: "VARCHAR[]" },
      "id",
      published ? { [MATCHES_DIGEST]: matchesDigest(await readMatches(store)) } : {},
    );

  it("names each relay of the hand list stations.parquet doesn't list the erratum at, or matches.parquet doesn't find", () => {
    assert.deepEqual(lost(listing(LISTED)), []);
    const [first, ...rest] = LISTED;
    assert.deepEqual(lost(listing(LISTED, rest)), [first]);
    assert.deepEqual(lost(listing(rest)), [first]);
    assert.deepEqual(unjudged(new Map(LISTED.map((id) => [id, true] as const))), []);
    assert.deepEqual(unjudged(new Map(rest.map((id) => [id, true] as const))), [first]);
    assert.deepEqual(unjudged(new Map(LISTED.map((id) => [id, id !== first] as const))), [first]);
  });

  it("fails on malformed reading columns, a relay of the hand list not listed or not found, then the erratum's check", async () => {
    await writeMatches(store, [{ ...pair(KNOWN.a), reading_lags: [{ slot_min: 0, lag_min: 0 }] }]);
    await write(listing(LISTED));
    await assert.rejects(verify, /problems in matches.parquet/);
    await writeMatches(
      store,
      LISTED.map((id) => pair(id)),
    );
    await write(listing(LISTED, LISTED.slice(1)));
    await assert.rejects(verify, new RegExp(`doesn't list ${ID} at ${LISTED[0]}`));
    // A relay this run left undecided, as one whose pair was kept from a build without `reading_on_time`.
    await writeMatches(store, [...LISTED.slice(1).map((id) => pair(id)), pair(LISTED[0]!, 3)]);
    await write(listing(LISTED));
    await assert.rejects(verify, new RegExp(`doesn't find ${LISTED[0]} on another clock`));
    // Then the erratum's own check, which reads Tendal's levels from the lists this store doesn't have.
    await writeMatches(
      store,
      LISTED.map((id) => pair(id)),
    );
    await write(listing(LISTED));
    await assert.rejects(verify, /the store doesn't list usace\/MVK.Tendal/);
    // Where matches.parquet isn't the one publish read, Tendal is still checked, and the hand list from it as it is.
    await write(listing(LISTED), false);
    await assert.rejects(verify, /the store doesn't list usace\/MVK.Tendal/);
    await writeMatches(store, [...LISTED.slice(1).map((id) => pair(id)), pair(LISTED[0]!, 3)]);
    await assert.rejects(verify, new RegExp(`doesn't find ${LISTED[0]} on another clock`));
    // A list of Tendal's that can't be read fails the step, so it runs again.
    await writeMatches(
      store,
      LISTED.map((id) => pair(id)),
    );
    await mkdir(dirname(stationListPath(store, "usace")), { recursive: true });
    await writeFile(stationListPath(store, "usace"), "not parquet");
    await assert.rejects(verify, StoreReadError);
  });

  it("excuses only a matches.parquet written since publish", () => {
    excuseChanged(new MatchesChangedError("matches.parquet changed"));
    assert.throws(() => excuseChanged(new StoreReadError("503")), StoreReadError);
    assert.throws(() => excuseChanged(new Error("wrong")), /wrong/);
  });

  it("passes on Tendal's levels where matches.parquet changed since publish, which leaves the members unjudged", async () => {
    const list = (id: string) =>
      ({
        id,
        source: id.slice(0, id.indexOf("/")),
        source_id: id.slice(id.indexOf("/") + 1),
        datum: "STND",
        products: ["levels"],
        status: "active",
        live: false,
        interval_s: 3600,
        kind: "river",
        commercial_use: true,
        epochs: [],
      }) as unknown as StoredStation;
    // Tendal's value at each hour is USGS's an hour later.
    const HOUR = 3_600_000;
    const level = (t: number) => ((t / HOUR) % 24) * 0.1;
    const hours = (from: string, to: string) =>
      Array.from(
        { length: (Date.parse(to) - Date.parse(from)) / HOUR },
        (_, i) => Date.parse(from) + i * HOUR,
      );
    for (const [id, observations] of [
      [
        KNOWN.a,
        hours("2026-10-01T00:00Z", "2026-11-01T00:00Z").map((t) => ({
          time: t,
          level: level(t),
          flag: Flag.good,
        })),
      ],
      [
        KNOWN.b,
        hours("2026-10-01T00:00Z", "2026-11-02T00:00Z").map((t) => ({
          time: t,
          level: level(t - HOUR),
          flag: Flag.good,
        })),
      ],
    ] as const) {
      const station = list(id);
      await writeStationList(stationListPath(store, station.source), [station]);
      await writeObservations(
        seriesPath(store, "levels", station.source, station.source_id, 2026, 1),
        [...observations],
        "STND",
      );
    }
    await writeMatches(
      store,
      LISTED.map((id) => pair(id)),
    );
    // Written with no digest, as by a publish before matches.parquet changed.
    await writeRows(
      stationsPath(store),
      listing(LISTED).map((r) => ({ ...r, preferred: r.id === KNOWN.a ? KNOWN.b : null })),
      {
        id: "VARCHAR",
        source: "VARCHAR",
        errata: "VARCHAR[]",
        same_as: "VARCHAR[]",
        preferred: "VARCHAR",
      },
      "id",
    );
    await verify();
  });
});
