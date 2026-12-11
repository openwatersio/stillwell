import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkRows } from "../src/checks.ts";
import type { Erratum } from "../src/errata.ts";
import type { DatumReport } from "../src/datums.ts";
import type { LinkReport } from "../src/same-as.ts";
import { Flag, type Epoch, type Observation, type StoredStation } from "../src/schema.ts";
import { writeAnalysis } from "../src/store/analysis.ts";
import {
  dropZeroSteps,
  epochDays,
  readDays,
  readSteps,
  scanSteps,
  type DaysRow,
} from "../src/store/days.ts";
import { writeObservations, writeStationList } from "../src/store/parquet.ts";
import { daysPath, seriesPath, stationListPath, stepsPath } from "../src/store/paths.ts";
import { commitYears, readYears, writeYears } from "../src/store/years.ts";
import {
  DAY_MS,
  datumJumps,
  levelAcrossGap,
  settled,
  zeroSteps,
  type Day,
} from "../src/zero-steps.ts";

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

/** A small, steady wobble, so no two days are alike, as a gauge's are. */
const wobble = (d: number) => 0.03 * Math.sin(d / 3.7) + 0.02 * Math.sin(d / 11);

/** Days from `from` to before `to`, each at `level(d)`, with a mean as well as a median. */
function days(from: string, to: string, level: (d: number) => number): Day[] {
  const out: Day[] = [];
  for (let d = day(from); d < day(to); d++) {
    const v = level(d) + wobble(d);
    out.push({ day: d, median: v, mean: v });
  }
  return out;
}

const iso = (d: number) => new Date(d * DAY_MS).toISOString().slice(0, 10);

describe("zero steps", () => {
  it("find a step across a gap", () => {
    // As at usgs/11336685: about 6.2 m to 2014, nothing from 2015 to late 2023, then about 5.1 m.
    const series = [
      ...days("2010-01-01", "2014-10-01", () => 6.2),
      ...days("2023-10-05", "2025-01-01", () => 5.12),
    ];
    const found = levelAcrossGap(series);
    assert.equal(found.length, 1);
    assert.equal(iso(found[0]!.day), "2023-10-05");
    assert.equal(iso(found[0]!.before), "2014-09-30");
    assert.ok(Math.abs(found[0]!.step_m - -1.08) < 0.03, String(found[0]!.step_m));
    // A few days on the new level and another short gap, as there, find the step once, after
    // the run too short to be a side.
    const again = [
      ...days("2010-01-01", "2014-10-01", () => 6.2),
      ...days("2023-10-05", "2023-10-09", () => 5.12),
      ...days("2023-10-13", "2025-01-01", () => 5.12),
    ];
    assert.deepEqual(
      levelAcrossGap(again).map((s) => [iso(s.before), iso(s.day)]),
      [["2014-09-30", "2023-10-13"]],
    );
    // Each side is read up to the next gap only: a step two gaps on is found at its own gap.
    const later = [
      ...days("2020-01-01", "2020-03-01", () => 1),
      ...days("2020-03-10", "2020-03-20", () => 1),
      ...days("2020-04-01", "2020-06-01", () => 2),
    ];
    assert.deepEqual(
      levelAcrossGap(later).map((s) => iso(s.day)),
      ["2020-04-01"],
    );
    // The rule's own case: a short gap, three days, crossed by a step.
    const short = [
      ...days("2020-01-01", "2020-03-01", () => 1),
      ...days("2020-03-04", "2020-05-01", () => 1.7),
    ];
    assert.deepEqual(
      levelAcrossGap(short).map((s) => [iso(s.day), s.rule]),
      [["2020-03-04", "level_across_gap"]],
    );
  });

  it("find a step with no gap", () => {
    // As at usgs/08017118: a river gauge whose level sits about 0.8 m higher from 2021.
    const series = days("2019-01-01", "2023-01-01", (d) => (d < day("2021-01-01") ? 2 : 2.8));
    assert.deepEqual(levelAcrossGap(series), []);
    const found = zeroSteps(series, false);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.rule, "datum_jump");
    assert.equal(iso(found[0]!.day), "2021-01-01");
    assert.ok(Math.abs(found[0]!.step_m - 0.8) < 0.03, String(found[0]!.step_m));
    assert.equal(found[0]!.threshold_m, 0.75);
    // A tidal station's threshold is 0.5 m, so a 0.6 m step there is found and at a river it isn't.
    const smaller = days("2019-01-01", "2023-01-01", (d) => (d < day("2021-01-01") ? 2 : 2.6));
    assert.equal(zeroSteps(smaller, true).length, 1);
    assert.equal(zeroSteps(smaller, false).length, 0);
  });

  it("find a segment off its zero, at both its ends", () => {
    const series = days("2019-01-01", "2022-01-01", (d) =>
      d >= day("2020-03-01") && d < day("2020-07-01") ? 1.9 : 1,
    );
    assert.deepEqual(
      datumJumps(series, 0.5).map((s) => [iso(s.day), Math.round(s.step_m * 10) / 10]),
      [
        ["2020-03-01", 0.9],
        ["2020-07-01", -0.9],
      ],
    );
  });

  it("stay quiet on a river flood", () => {
    // A 3 m flood that rises over five days and recedes over weeks, every year, as a river's does.
    const flood = (d: number) => {
      const t = (((d - day("2019-04-01")) % 365) + 365) % 365;
      if (t < 5) return 0.6 * t;
      return 3 * Math.exp(-(t - 5) / 7);
    };
    const series = days("2018-01-01", "2023-01-01", (d) => 1 + flood(d));
    assert.deepEqual(zeroSteps(series, false), []);
    // The gauge out for a week at the crest, so the flood straddles a gap.
    const out = series.filter((d) => d.day < day("2020-04-04") || d.day >= day("2020-04-11"));
    assert.deepEqual(zeroSteps(out, false), []);
  });

  it("stay quiet on a storm surge", () => {
    // A tidal gauge whose daily mean rises 1.5 m for two days, and another storm that knocks it out for four
    // days and leaves three days of surge behind.
    const surge = (d: number) =>
      d >= day("2021-10-10") && d < day("2021-10-12")
        ? 1.5
        : d >= day("2022-02-05") && d < day("2022-02-08")
          ? 1.2
          : 0;
    const series = days("2020-01-01", "2023-01-01", (d) => 0.1 + surge(d)).filter(
      (d) => d.day < day("2022-02-01") || d.day >= day("2022-02-05"),
    );
    assert.deepEqual(zeroSteps(series, true), []);
  });

  it("read only days whose values span 12 hours for datum jumps", () => {
    // A step only on days with a few values, which have no mean, isn't a datum jump.
    const series = days("2019-01-01", "2022-01-01", (d) => (d < day("2020-06-01") ? 1 : 2)).map(
      (d) => (d.day >= day("2020-06-01") ? { ...d, mean: null } : d),
    );
    assert.deepEqual(datumJumps(series, 0.5), []);
  });
});

const EPOCHS: Epoch[] = [
  {
    id: 1,
    datum: "NAVD88",
    since: null,
    until: "2018-06-01T00:00:00Z",
    seen: null,
    reference: null,
    reference_since: null,
    datums: {},
    to_current: null,
    state: "closed",
  },
  {
    id: 2,
    datum: "NAVD88",
    since: "2018-06-01T00:00:00Z",
    until: null,
    seen: null,
    reference: null,
    reference_since: null,
    datums: {},
    to_current: null,
    state: "open",
  },
];

const erratum = (e: Partial<Erratum>): Erratum => ({
  id: "test-fault",
  source: "test",
  stations: ["test/a"],
  since: "2020-01-01",
  until: "2020-03-01",
  error: "",
  handling: "flagged",
  response: "",
  evidence: null,
  reported: null,
  report: null,
  ...e,
});

describe("what settles a zero step", () => {
  const station = { id: "test/a", source: "test", epochs: EPOCHS };
  // A gap step of one day unless `before` says otherwise.
  const gap = (iso: string, before?: string) => ({
    rule: "level_across_gap" as const,
    day: day(iso),
    before: before ? day(before) : day(iso) - 1,
  });
  const jump = (iso: string) => ({
    rule: "datum_jump" as const,
    day: day(iso),
    before: day(iso) - 1,
  });

  it("is an erratum for the station that starts or ends near the step", () => {
    const e = erratum({});
    assert.deepEqual(settled(gap("2020-01-15"), station, [e]), { erratum: "test-fault" });
    // Within 60 days of an end for a gap, 30 for a jump.
    assert.deepEqual(settled(gap("2020-04-29"), station, [e]), { erratum: "test-fault" });
    assert.equal(settled(gap("2020-05-02"), station, [e]), null);
    assert.equal(settled(jump("2020-04-29"), station, [e]), null);
    assert.deepEqual(settled(jump("2019-12-03"), station, [e]), { erratum: "test-fault" });
    // A gap is near an end at either side of it, and not in its middle.
    assert.ok(
      settled(gap("2021-03-01", "2014-09-30"), station, [erratum({ since: "2014-11-01" })]),
    );
    assert.ok(
      settled(gap("2021-03-01", "2014-09-30"), station, [erratum({ since: "2021-02-01" })]),
    );
    assert.equal(
      settled(gap("2021-03-01", "2014-09-30"), station, [erratum({ since: "2018-06-01" })]),
      null,
    );
    // Each run of an erratum's days has ends of its own.
    assert.ok(
      settled(gap("2021-05-01"), station, [erratum({ days: [["2021-04-01", "2021-04-05"]] })]),
    );
    // A step deep inside a long span isn't the move it records.
    assert.equal(
      settled(gap("2020-01-01"), station, [erratum({ since: "2018-01-01", until: "2022-01-01" })]),
      null,
    );
    // An open end is none, and one open at both ends settles nothing.
    assert.equal(settled(gap("2030-01-01"), station, [erratum({ until: null })]), null);
    assert.equal(
      settled(gap("2020-01-15"), station, [erratum({ since: null, until: null })]),
      null,
    );
    // Every station of a source, another station, or stations a rule gives settles nothing.
    assert.equal(settled(gap("2020-01-15"), station, [erratum({ stations: null })]), null);
    assert.equal(
      settled(gap("2020-01-15"), station, [
        erratum({ rule: { where: "every fill value", test: () => true } as Erratum["rule"] }),
      ]),
      null,
    );
    assert.equal(settled(gap("2020-01-15"), station, [erratum({ stations: ["test/b"] })]), null);
    // A copy's erratum that lists the station settles it.
    assert.ok(settled(gap("2020-01-15"), station, [erratum({ source: "other" })]));
  });

  it("is a datum epoch that starts or ends near the step", () => {
    assert.deepEqual(settled(gap("2018-07-15"), station, []), { epoch: 1 });
    assert.equal(settled(jump("2018-07-15"), station, []), null);
    assert.equal(settled(gap("2019-07-15"), station, []), null);
    // A held or rejected epoch settles nothing.
    const held = { ...station, epochs: EPOCHS.map((e) => ({ ...e, state: "held" as const })) };
    assert.equal(settled(gap("2018-07-15"), held, []), null);
  });
});

const LINKS: LinkReport = {
  pairs: {},
  dropped: [],
  skipped: [],
  wide: [],
  disagree: [],
  shifted: [],
} as unknown as LinkReport;
const DATUMS: DatumReport = {
  joined: 0,
  fromTide: 0,
  computed: 0,
  far: [],
  disagree: [],
  above: [],
} as unknown as DatumReport;

describe("zero steps in checks.parquet", () => {
  it("have a row each, and a source whose steps couldn't be read or weren't all scanned has one", () => {
    const { rows } = checkRows(
      LINKS,
      DATUMS,
      new Set(["usgs"]),
      () => false,
      undefined,
      undefined,
      {
        found: [
          {
            station: "usgs/11336685",
            epoch: 1,
            rule: "level_across_gap",
            since: "2023-10-05T00:00:00.000Z",
            before: "2014-09-30T00:00:00.000Z",
            step_m: -1.08,
            threshold_m: 0.5,
          },
        ],
        unread: new Map([["usgs", ["usgs/a", "usgs/b"]]]),
        unscanned: new Map([["usgs", ["usgs/c"]]]),
      },
    );
    assert.deepEqual(
      rows.map((r) => [r.finding, r.station, r.epoch, r.since, r.step_m, r.threshold_m, r.detail]),
      [
        [
          "level_across_gap",
          "usgs/11336685",
          1,
          "2023-10-05T00:00:00.000Z",
          -1.08,
          0.5,
          "usgs/11336685's level moves −1.08 m in epoch 1 across 3,291 days with no run of 5 days of values QC passes, from 2014-09-30 to 2023-10-05: the median of up to 30 days after against up to 30 before, more than 0.5 m.",
        ],
        [
          "steps_unread",
          "usgs/a",
          null,
          null,
          null,
          null,
          "usgs's zero steps are missing or couldn't be read, so none of its 2 stations has a `level_across_gap` or `datum_jump` row.",
        ],
        [
          "steps_unscanned",
          "usgs/c",
          null,
          null,
          null,
          null,
          "usgs's last zero-step scan didn't reach 1 of its stations, they have an epoch listed or written since it, or they wait for their new epochs' files: the rows of the first, if any, are from the scan before, a waiting station has none until its files are written, and a new epoch none until the next scan.",
        ],
      ],
    );
  });
});

describe("the steps scan", () => {
  const STATION = {
    id: "test/a",
    source: "test",
    source_id: "a",
    name: "A",
    lat: 52,
    lon: 4,
    country_code: "US",
    kind: "river",
    interval_s: 3600,
    datum: "NAVD88",
    datums: {},
    status: "active",
    products: ["levels"],
    license: "CC0-1.0",
    commercial_use: true,
    attribution: "Test",
    epochs: [{ ...EPOCHS[1]!, since: null }],
  } as unknown as StoredStation;

  /** A year of hourly values at `level`, from `from` (a day of the year) on. */
  const year = (y: number, level: number, from = 0): Observation[] =>
    Array.from({ length: (365 - from) * 24 }, (_, i) => ({
      time: Date.UTC(y, 0, 1 + from) + i * 3_600_000,
      level: level + 0.01 * Math.sin(i / 5),
      flag: Flag.good,
    }));

  it("reads only the year files that changed, and finds a step across years", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-steps-"));
    try {
      await writeStationList(stationListPath(root, "test"), [STATION]);
      await writeAnalysis(root, "test", []);
      await writeYears(root, "test", []);
      const write = async (y: number, rows: Observation[]) => {
        const file = seriesPath(root, "levels", "test", "a", y, 2);
        await commitYears(
          root,
          "test",
          [],
          new Map([[file, await writeObservations(file, rows, "NAVD88")]]),
        );
      };
      await write(2019, year(2019, 2));
      await write(2020, year(2020, 2));
      // The zero moved over New Year: 0.8 m higher from 2021, with no gap.
      await write(2021, year(2021, 2.8));
      const first = await scanSteps(root, "test");
      assert.equal(first.read, 3);
      assert.deepEqual(first.pending, []);
      assert.deepEqual(
        (await readSteps(root, "test"))!.map((s) => [
          s.station,
          s.epoch,
          s.rule,
          s.since?.slice(0, 10),
        ]),
        [
          ["test/a", 2, "datum_jump", "2021-01-01"],
          ["test/a", 2, "scanned", undefined],
        ],
      );
      // Nothing changed, so nothing is read again.
      assert.equal((await scanSteps(root, "test")).read, 0);
      // A suspect value doesn't count, and a rewritten file is read again.
      await write(2021, [
        ...year(2021, 2.8),
        { time: Date.UTC(2021, 11, 31, 23, 30), level: 50, flag: Flag.suspect },
      ]);
      const again = await scanSteps(root, "test");
      assert.equal(again.read, 1);
      const days = await readDays(root, "test");
      assert.equal(days.size, 3);
      const last = [...days.values()].find((r: DaysRow) => r.year === 2021)!;
      assert.ok(Math.abs(last.median.at(-1)! - 2.8) < 0.02);
      assert.equal(epochDays([...days.values()], [-Infinity, Infinity]).length, 365 * 3);
      // With no time to read a changed file, the station isn't scanned, keeps its steps, and
      // says so.
      await write(2020, year(2020, 2, 10));
      const none = await scanSteps(root, "test", { budget: 0 });
      assert.deepEqual([none.read, none.left, none.pending], [0, 1, ["test/a"]]);
      assert.deepEqual(
        (await readSteps(root, "test"))!.map((s) => [s.station, s.rule]),
        [
          ["test/a", "datum_jump"],
          ["test/a", "unscanned"],
        ],
      );
      // Withholding the station drops its days and steps.
      assert.deepEqual(await dropZeroSteps(root, "test", (id) => id === "test/a"), ["test/a"]);
      assert.equal((await readDays(root, "test")).size, 0);
      assert.deepEqual(await readSteps(root, "test"), []);
      // A file that can't be read is emptied, so withholding goes on, and the next scan reads
      // the days again.
      writeFileSync(stepsPath(root, "test"), "not parquet");
      writeFileSync(daysPath(root, "test"), "not parquet");
      assert.deepEqual(await dropZeroSteps(root, "test", (id) => id === "test/a"), []);
      assert.deepEqual(await readSteps(root, "test"), []);
      assert.equal((await readDays(root, "test")).size, 0);
      // Any other error, as a read that times out, fails, and leaves the file as it is.
      rmSync(stepsPath(root, "test"));
      mkdirSync(stepsPath(root, "test"));
      await assert.rejects(dropZeroSteps(root, "test", () => false));
      assert.ok(statSync(stepsPath(root, "test")).isDirectory());
      rmSync(stepsPath(root, "test"), { recursive: true });
      // A station a scan isn't to keep is left out.
      await scanSteps(root, "test", { keep: (id) => id !== "test/a" });
      assert.equal((await readDays(root, "test")).size, 0);
      assert.deepEqual(await readSteps(root, "test"), []);
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  it("reads a rejected epoch's days where the epoch that took them back has none, and copes with an inventory out of date", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-steps-"));
    try {
      const rejected = { ...EPOCHS[1]!, id: 3, since: "2020-06-01T00:00:00Z", state: "rejected" };
      await writeStationList(stationListPath(root, "test"), [
        { ...STATION, epochs: [...STATION.epochs, rejected] } as StoredStation,
      ]);
      await writeAnalysis(root, "test", []);
      await writeYears(root, "test", []);
      const write = async (y: number, epoch: number, rows: Observation[]) => {
        const file = seriesPath(root, "levels", "test", "a", y, epoch);
        await commitYears(
          root,
          "test",
          [],
          new Map([[file, await writeObservations(file, rows, "NAVD88")]]),
        );
      };
      await write(2019, 2, year(2019, 2));
      // Epoch 2 has 2020 to May; the rejected epoch's file has the rest, which readers serve.
      await write(2020, 2, year(2020, 2).slice(0, 150 * 24));
      await write(2020, 3, year(2020, 2, 150));
      await write(2021, 2, year(2021, 2.8));
      const scan = await scanSteps(root, "test");
      assert.deepEqual(
        scan.steps.map((s) => [s.epoch, s.rule, s.since?.slice(0, 10)]),
        [
          [2, "datum_jump", "2021-01-01"],
          [2, "scanned", undefined],
        ],
      );
      // Scanned at the river threshold, with no analysis to say whether it's tidal.
      assert.deepEqual(scan.untidal, ["test/a"]);
      // An inventory row whose version isn't its file's: read once, kept at the row's, and named.
      const rows = [...(await readYears(root, "test"))!.values()];
      await writeYears(
        root,
        "test",
        rows.map((r) => (r.year === 2019 ? { ...r, version: "stale" } : r)),
      );
      const stale = await scanSteps(root, "test");
      assert.equal(stale.read, 1);
      assert.equal(stale.mismatched.length, 1);
      assert.match(stale.mismatched[0]!, /2019\.parquet$/);
      assert.deepEqual(stale.pending, []);
      assert.equal((await scanSteps(root, "test")).read, 0);
      // A row with no version can't be told current, so the station isn't scanned.
      await writeYears(root, "test", [
        ...rows,
        { id: "test/a", epoch: 2, year: 2018 } as (typeof rows)[number],
      ]);
      assert.deepEqual((await scanSteps(root, "test")).pending, ["test/a"]);
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});
