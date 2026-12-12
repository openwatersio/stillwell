import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { readCampaigns, writeCampaign } from "../src/jobs/backfill-left.ts";
import {
  backfillYear,
  earliestPreliminary,
  type YearReport,
  epochSpans,
  monthCounts,
  orderStations,
  parseShard,
  parseStationList,
  preliminaryRuns,
  readerOf,
  seriesFiles,
  shard,
  yearDone,
  yearWritten,
  yearsToFetch,
} from "../src/backfill.ts";
import {
  listYears,
  readExtremes,
  readJsonArray,
  readObservationFile,
  readObservations,
  readStationBounds,
  readTimeBounds,
  readYearFiles,
  writeExtremes,
  writeJsonArray,
  writeObservations,
  writeStationBounds,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import {
  backfillLeftPath,
  backfilledPath,
  boundsPath,
  emptyYearsPath,
  requalifyLeftPath,
  seriesDir,
  seriesPath,
  stationListPath,
} from "../src/store/paths.ts";
import {
  outOfSpan,
  readYears,
  reconcileYears,
  withMonths,
  writeYears,
} from "../src/store/years.ts";
import { keepsEmptyYears, readEmptyYears, writeEmptyYears } from "../src/empty-years.ts";
import { readBackfilled, writeBackfilled } from "../src/backfilled.ts";
import { Dropped } from "../src/span.ts";
import { withinSpan } from "../src/sources/index.ts";
import {
  Flag,
  type StoredStation,
  type Observation,
  type Source,
  type Station,
} from "../src/schema.ts";

const DAY = 86_400_000;
const Y2024 = new Date(Date.UTC(2024, 0, 1));
const Y2025 = new Date(Date.UTC(2025, 0, 1));
const NOW = Date.UTC(2026, 10, 5);
const DONE = {
  preliminary: 0,
  months: 12,
  last: Date.UTC(2024, 11, 31, 23, 45),
  backfilled: 1,
};

describe("yearDone", () => {
  it("asks again for a year of nothing but fill", () => {
    assert.equal(yearDone({ ...DONE, usable: 0 }, Y2024, Y2025, NOW), false);
    assert.equal(yearDone({ ...DONE, usable: 8000 }, Y2024, Y2025, NOW), true);
  });

  it("skips a past year whose file reaches the year's end with no preliminary values", () => {
    assert.equal(yearDone(DONE, Y2024, Y2025, NOW), true);
  });

  it("fetches a year with no file", () => {
    assert.equal(yearDone(undefined, Y2024, Y2025, NOW), false);
  });

  it("fetches a year whose file holds preliminary values", () => {
    assert.equal(yearDone({ ...DONE, preliminary: 1 }, Y2024, Y2025, NOW), false);
  });

  it("skips preliminary values from before the source's QC start, which it never checks", () => {
    const file = { ...DONE, preliminary: 1 };
    assert.equal(yearDone(file, Y2024, Y2025, NOW, "2025-01-01T00:00:00Z"), true);
    // A year the checks start in may still have values the source will check.
    assert.equal(yearDone(file, Y2024, Y2025, NOW, "2024-07-01T00:00:00Z"), false);
  });

  it("fetches the current year, however complete its file", () => {
    const from = new Date(Date.UTC(2026, 0, 1));
    const to = new Date(Date.UTC(2027, 0, 1));
    assert.equal(yearDone({ ...DONE, last: NOW }, from, to, NOW), false);
  });

  it("fetches a year whose file stops before its last week", () => {
    const last = Y2025.getTime() - 7 * DAY - 1;
    assert.equal(yearDone({ ...DONE, last }, Y2024, Y2025, NOW), false);
    assert.equal(yearDone({ ...DONE, last: last + 1 }, Y2024, Y2025, NOW), true);
  });

  it("fetches a year whose file misses a month, such as one an earlier run wrote only December of", () => {
    assert.equal(yearDone({ ...DONE, months: 11 }, Y2024, Y2025, NOW), false);
    assert.equal(yearDone({ ...DONE, months: 1 }, Y2024, Y2025, NOW), false);
  });

  it("fetches a request for part of a year", () => {
    assert.equal(yearDone(DONE, new Date(Date.UTC(2024, 5, 1)), Y2025, NOW), false);
    assert.equal(yearDone(DONE, Y2024, new Date(Date.UTC(2024, 5, 1)), NOW), false);
  });

  it("counts a year as ended only once the next has begun", () => {
    assert.equal(yearDone(DONE, Y2024, Y2025, Y2025.getTime() - 1), false);
    assert.equal(yearDone(DONE, Y2024, Y2025, Y2025.getTime()), true);
  });
});

describe("yearWritten", () => {
  const written = new Set([2024, 2026]);

  it("skips a whole, ended year that has a file, complete or not", () => {
    assert.equal(yearWritten(written, Y2024, Y2025, NOW), true);
    assert.equal(yearWritten(written, Y2025, new Date(Date.UTC(2026, 0, 1)), NOW), false);
  });

  it("fetches the current year and a request for part of a year, file or not", () => {
    const y2026 = new Date(Date.UTC(2026, 0, 1));
    assert.equal(yearWritten(written, y2026, new Date(Date.UTC(2027, 0, 1)), NOW), false);
    assert.equal(yearWritten(written, new Date(Date.UTC(2024, 5, 1)), Y2025, NOW), false);
  });

  it("from 2026 on, skips a file with every month, or one backfill wrote to", () => {
    const y2026 = new Date(Date.UTC(2026, 0, 1));
    const y2027 = new Date(Date.UTC(2027, 0, 1));
    const later = Date.UTC(2027, 0, 5);
    // Compaction wrote it from the year's last weeks: every value has `received`.
    const compacted = { ...DONE, months: 2, backfilled: 0 };
    assert.equal(yearWritten(written, y2026, y2027, later, compacted), false);
    assert.equal(yearWritten(written, y2026, y2027, later), false);
    // Backfill wrote some of it.
    assert.equal(yearWritten(written, y2026, y2027, later, { ...compacted, backfilled: 5 }), true);
    // Compaction carried it through the year, or backfill over compacted
    // values kept their `received`: every month is there either way.
    assert.equal(yearWritten(written, y2026, y2027, later, { ...DONE, backfilled: 0 }), true);
  });
});

describe("readYearFiles", () => {
  it("reads each year's preliminary count and last time from one directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const t = Date.UTC(2023, 11, 31, 23);
    await writeObservations(
      seriesPath(root, "levels", "usgs", "07010000", 2023),
      [
        { time: t - DAY, level: 1, flag: Flag.good },
        { time: t, level: 1, flag: Flag.good },
      ],
      "GAGE",
    );
    await writeObservations(
      seriesPath(root, "levels", "usgs", "07010000", 2024),
      [
        { time: Date.UTC(2024, 0, 1), level: 1, flag: Flag.preliminary },
        { time: Date.UTC(2024, 0, 2), level: 1, flag: Flag.preliminary },
        { time: Date.UTC(2024, 0, 3), level: 1, flag: Flag.suspect },
      ],
      "GAGE",
    );
    const dir = seriesDir(root, "levels", "usgs", "07010000");
    const files = await readYearFiles(dir, [2022, 2023, 2024]);
    assert.deepEqual([...(await listYears(dir))].sort(), [2023, 2024]);
    assert.deepEqual(
      [...(await readYearFiles(dir, [2024]))].map(([y]) => y),
      [2024],
    );
    assert.deepEqual(
      [...files],
      [
        [2023, { preliminary: 0, months: 1, last: t, backfilled: 2, usable: 2 }],
        [2024, { preliminary: 2, months: 1, last: Date.UTC(2024, 0, 3), backfilled: 3, usable: 3 }],
      ],
    );
  });

  it("counts a provisional value QC flagged, and values ingest received", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    await writeObservations(
      seriesPath(root, "levels", "usgs", "x", 2026),
      [
        { time: Date.UTC(2026, 0, 1), level: 1, flag: Flag.suspect, source_flag: Flag.preliminary },
        { time: Date.UTC(2026, 0, 2), level: 1, flag: Flag.good, source_flag: Flag.good },
        { time: Date.UTC(2026, 0, 3), level: 1, flag: Flag.good, received: Date.UTC(2026, 0, 3) },
      ],
      "GAGE",
    );
    const dir = seriesDir(root, "levels", "usgs", "x");
    const [file] = (await readYearFiles(dir, [2026])).values();
    assert.equal(file!.preliminary, 1);
    assert.equal(file!.backfilled, 2);
  });

  it("lists only the station's own files when its ID holds a glob character", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const write = (id: string, y: number) =>
      writeObservations(
        seriesPath(root, "levels", "usgs", id, y),
        [{ time: Date.UTC(y, 0, 1), level: 1, flag: Flag.good }],
        "GAGE",
      );
    await write("a*", 2023);
    await write("ab", 2024);
    await writeObservations(
      seriesPath(root, "levels", "usgs", "ab", 2023),
      [
        { time: Date.UTC(2023, 0, 1), level: 1, flag: Flag.good },
        { time: Date.UTC(2023, 0, 2), level: 1, flag: Flag.good },
      ],
      "GAGE",
    );
    assert.deepEqual([...(await listYears(seriesDir(root, "levels", "usgs", "a*")))], [2023]);
    // read_parquet globs too: a*'s 2023 is read alone, not with ab's.
    const own = await readYearFiles(seriesDir(root, "levels", "usgs", "a*"), [2023]);
    assert.equal(own.get(2023)!.backfilled, 1);
    // A relative store, which DuckDB lists without its leading `./`.
    const relativeRoot = `./${relative(process.cwd(), root)}`;
    assert.deepEqual(
      [...(await listYears(seriesDir(relativeRoot, "levels", "usgs", "ab")))].sort(),
      [2023, 2024],
    );
  });

  it("reads the current epoch's directory, not epoch 1's", () => {
    assert.equal(seriesDir("store", "levels", "usgs", "x"), "store/usgs/x/levels/1");
    assert.equal(seriesDir("store", "levels", "usgs", "x", 2), "store/usgs/x/levels/2");
    assert.equal(
      seriesPath("store", "levels", "usgs", "x", 2024, 2),
      "store/usgs/x/levels/2/2024.parquet",
    );
  });

  it("reads a station with no files as none", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    assert.equal((await readYearFiles(seriesDir(root, "levels", "usgs", "x"), [2024])).size, 0);
    assert.equal((await listYears(seriesDir(root, "levels", "usgs", "x"))).size, 0);
  });
});

describe("yearsToFetch", () => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
  const dir = seriesDir(root, "levels", "usgs", "07010000");
  const y2023 = new Date(Date.UTC(2023, 0, 1));
  const y2027 = new Date(Date.UTC(2027, 0, 1));
  const year = ([from]: [Date, Date]) => from.getUTCFullYear();
  // A whole 2023, December 2024 alone, and part of 2026 (the current year).
  const monthly = (y: number, months: number[], flag: Flag) =>
    months.map((m) => ({ time: Date.UTC(y, m, 28, 12), level: 1, flag }));

  it("with --skip-written, fetches a 2026 file only compaction wrote", async () => {
    const id = "compacted";
    await writeObservations(
      seriesPath(root, "levels", "usgs", id, 2026),
      [
        {
          time: Date.UTC(2026, 11, 30),
          level: 1,
          flag: Flag.good,
          received: Date.UTC(2026, 11, 30),
        },
      ],
      "GAGE",
    );
    const later = Date.UTC(2027, 0, 5);
    const d = seriesDir(root, "levels", "usgs", id);
    const result = await yearsToFetch(d, new Date(Date.UTC(2026, 0, 1)), y2027, "written", later);
    assert.deepEqual(result.fetch.map(year), [2026]);
  });

  // A 2026 year that a skip passes over goes unrecorded unless its file has every month and
  // values backfill wrote, so these read as missing until a plain run fetches them.
  const skip2026 = async (
    id: string,
    rows: { time: number; level: number; flag: Flag; received?: number }[],
  ) => {
    await writeObservations(seriesPath(root, "levels", "usgs", id, 2026), rows, "GAGE");
    const d = seriesDir(root, "levels", "usgs", id);
    const later = Date.UTC(2027, 5, 1);
    const from = new Date(Date.UTC(2026, 0, 1));
    return Promise.all(
      (["written", "complete"] as const).map((mode) => yearsToFetch(d, from, y2027, mode, later)),
    );
  };
  const compacted = (months: number[]) =>
    monthly(2026, months, Flag.good).map((r) => ({ ...r, received: r.time }));
  const backfilled = (months: number[]) => monthly(2026, months, Flag.good);
  const all12 = [...Array(12).keys()];

  it("reports compaction's year, polled from mid-January, as partial", async () => {
    const [written, complete] = await skip2026("january", compacted(all12));
    assert.deepEqual(written.fetch, []);
    assert.deepEqual([...written.partial], [2026]);
    assert.deepEqual(complete.fetch, []);
    assert.deepEqual([...complete.partial], [2026]);
  });

  it("with --skip-written, reports a station that began mid-2026, backfilled, as partial", async () => {
    const [written] = await skip2026("august", backfilled([7, 8, 9, 10, 11]));
    assert.deepEqual(written.fetch, []);
    assert.deepEqual([...written.partial], [2026]);
  });

  it("with --skip-written, reports compaction's weeks beside a refetch's months as partial", async () => {
    const [written] = await skip2026("refetched", [...backfilled([8, 9]), ...compacted([10, 11])]);
    assert.deepEqual(written.fetch, []);
    assert.deepEqual([...written.partial], [2026]);
  });

  it("takes a skipped 2026 with every month and backfilled values as whole", async () => {
    const [written, complete] = await skip2026("whole", backfilled(all12));
    assert.deepEqual([...written.partial], []);
    assert.deepEqual([...complete.partial], []);
  });

  it("fetches only the years that aren't complete, or with --skip-written, not written", async () => {
    await writeObservations(
      seriesPath(root, "levels", "usgs", "07010000", 2023),
      [...monthly(2023, [...Array(12).keys()], Flag.good)],
      "GAGE",
    );
    await writeObservations(
      seriesPath(root, "levels", "usgs", "07010000", 2024),
      monthly(2024, [11], Flag.good),
      "GAGE",
    );
    await writeObservations(
      seriesPath(root, "levels", "usgs", "07010000", 2026),
      monthly(2026, [0, 1, 2], Flag.preliminary),
      "GAGE",
    );
    const complete = await yearsToFetch(dir, y2023, y2027, "complete", NOW);
    assert.deepEqual(complete.fetch.map(year), [2024, 2025, 2026]);
    assert.equal(complete.skipped, 1);
    const written = await yearsToFetch(dir, y2023, y2027, "written", NOW);
    assert.deepEqual(written.fetch.map(year), [2025, 2026]);
    assert.equal(written.skipped, 2);
    const none = await yearsToFetch(dir, y2023, y2027, "none", NOW);
    assert.deepEqual(none.fetch.map(year), [2023, 2024, 2025, 2026]);
    assert.equal(none.skipped, 0);
  });

  it("throws on an unreadable file, rather than fetch every year again", async () => {
    const bad = seriesDir(root, "levels", "usgs", "broken");
    mkdirSync(bad, { recursive: true });
    writeFileSync(join(bad, "2023.parquet"), "not parquet");
    await assert.rejects(yearsToFetch(bad, y2023, y2027, "complete", NOW));
    // A year not asked about is never opened.
    assert.equal((await yearsToFetch(bad, Y2024, Y2025, "complete", NOW)).fetch.length, 1);
    // A run over the current year alone has nothing to skip, so reads nothing.
    const y2026 = new Date(Date.UTC(2026, 0, 1));
    assert.equal((await yearsToFetch(bad, y2026, y2027, "complete", NOW)).fetch.length, 1);
    // A listing doesn't open the files.
    assert.equal((await yearsToFetch(bad, y2023, y2027, "written", NOW)).skipped, 1);
  });
});

describe("preliminaryRuns", () => {
  const Y2023 = new Date(Date.UTC(2023, 0, 1));
  const Y2026 = new Date(Date.UTC(2026, 0, 1));
  const bounds = (preliminary: string | null, last: string | null = "2025-12-31T00:00:00Z") => ({
    first: "2010-01-01T00:00:00Z",
    last,
    preliminary,
  });

  it("takes each station from its preliminary value's month, or the cutoff, to its last year", () => {
    const { runs, past } = preliminaryRuns(
      [
        ..."abcdef".split("").map((id) => ({ id, products: ["levels" as const], epochs: [] })),
        // Its list dropped levels, so there's nothing to read again.
        { id: "g", products: ["extremes" as const], epochs: [] },
      ],
      new Map([
        ["g", bounds("2024-03-15T06:00:00Z")],
        ["a", bounds("2024-03-15T06:00:00Z", "2024-06-30T00:00:00Z")],
        ["b", bounds(null)],
        ["c", bounds("2021-05-01T00:00:00Z")],
        ["d", bounds("2021-05-01T00:00:00Z", "2021-05-01T00:00:00Z")],
        ["f", bounds("2026-02-01T00:00:00Z", null)],
      ]),
      Y2023,
      Y2026,
    );
    assert.deepEqual(
      runs.map((r) => [r.station.id, r.from.toISOString(), r.to.toISOString()]),
      [
        // Its last value ends the run with its year.
        ["a", "2024-03-01T00:00:00.000Z", "2025-01-01T00:00:00.000Z"],
        // Past the cutoff, but its later values may be preliminary too.
        ["c", "2023-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
      ],
    );
    // d stopped before the cutoff, so it's listed and not fetched; f starts after the end.
    assert.deepEqual(past, [
      { id: "c", preliminary: "2021-05-01T00:00:00Z" },
      { id: "d", preliminary: "2021-05-01T00:00:00Z" },
    ]);
  });
});

describe("preliminaryRuns with skipUnscreened", () => {
  const levels = (id: string, epochs: StoredStation["epochs"] = []) => ({
    id,
    products: ["levels" as const],
    epochs,
  });
  const row = (first: string, screened: boolean | null) => ({
    first,
    last: "2025-12-31T00:00:00Z",
    preliminary: "2025-03-01T00:00:00Z",
    screened,
  });
  const bounds = new Map([
    ["never", row("2023-01-01T00:00:00Z", false)],
    ["young", row("2025-06-01T00:00:00Z", false)],
    ["unknown", row("2023-01-01T00:00:00Z", null)],
    ["screens", row("2023-01-01T00:00:00Z", true)],
    ["renewed", row("2023-01-01T00:00:00Z", false)],
  ]);
  const stations = [
    ...["never", "young", "unknown", "screens"].map((id) => levels(id)),
    // Its current epoch began under a year ago, whatever came before.
    levels("renewed", [
      { ...coopsStation("x", "active").epochs[0]!, since: "2025-06-01T00:00:00Z" },
    ]),
  ];
  const Y2023 = new Date(Date.UTC(2023, 0, 1));
  const Y2026 = new Date(Date.UTC(2026, 0, 1));

  it("leaves out a station with a year of record and no value the source screened", () => {
    const { runs, unscreened } = preliminaryRuns(stations, bounds, Y2023, Y2026, true);
    assert.deepEqual(
      runs.map((r) => r.station.id),
      ["young", "unknown", "screens", "renewed"],
    );
    assert.deepEqual(unscreened, ["never"]);
  });

  it("takes it like any other without the option", () => {
    const { runs, unscreened } = preliminaryRuns(stations, bounds, Y2023, Y2026);
    assert.equal(runs.length, 5);
    assert.deepEqual(unscreened, []);
  });
});

describe("earliestPreliminary", () => {
  it("reads the earliest value the source sent as preliminary across a station's files", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const write = (year: number, rows: Parameters<typeof writeObservations>[1]) =>
      writeObservations(seriesPath(root, "levels", "usgs", "x", year), rows, "GAGE");
    const dir = seriesDir(root, "levels", "usgs", "x");
    assert.deepEqual(await earliestPreliminary(dir), { preliminary: null, screened: false });
    // Without a source flag, a suspect one may be QC's alone, so it isn't the source's screening.
    await write(2021, [{ time: Date.UTC(2021, 5, 1), level: 1, flag: Flag.suspect }]);
    assert.deepEqual(await earliestPreliminary(dir), { preliminary: null, screened: false });
    await write(2022, [{ time: Date.UTC(2022, 5, 1), level: 1, flag: Flag.good }]);
    // A good value is one the source screened.
    assert.deepEqual(await earliestPreliminary(dir), { preliminary: null, screened: true });
    await write(2025, [{ time: Date.UTC(2025, 1, 1), level: 1, flag: Flag.preliminary }]);
    // QC raised it to suspect, but the source hasn't approved it.
    await write(2024, [
      { time: Date.UTC(2024, 6, 1), level: 1, flag: Flag.suspect, source_flag: Flag.preliminary },
    ]);
    assert.equal((await earliestPreliminary(dir)).preliminary, Date.UTC(2024, 6, 1));
    // Only inside the epoch's window, as compaction counts them.
    assert.deepEqual(
      await earliestPreliminary(dir, [Date.UTC(2025, 0, 1), Infinity]),
      // The 2022 file's good value is outside it.
      { preliminary: Date.UTC(2025, 1, 1), screened: false },
    );
    // Only the files from `fromYear` on: 2022's good value isn't among them.
    assert.deepEqual(await earliestPreliminary(dir, [-Infinity, Infinity], 2025), {
      preliminary: Date.UTC(2025, 1, 1),
      screened: false,
    });
  });
});

describe("parseStationList", () => {
  it("reads a plain list, bare or with the source, skipping comments and other sources", () => {
    const text = "# TICON first\n07010000\nusgs/02198820  # Abercorn\n\ncoops/8761724\n07010000\n";
    assert.deepEqual(parseStationList(text, "usgs", false), ["usgs/07010000", "usgs/02198820"]);
  });

  it("reads the originator_id column of a CSV, quoted fields and all", () => {
    const text = [
      "ticon_id,name,originator_source,originator_id,note",
      'a,"Name, with comma",usgs,usgs/02198820,""',
      "b,B,rws,rws/a12,",
      "c,C,usgs,,unmatched",
      'd,D,usgs,usgs/01410600,"a ""quoted"" note"',
    ].join("\n");
    assert.deepEqual(parseStationList(text, "usgs", true), ["usgs/02198820", "usgs/01410600"]);
  });

  it("keeps an empty first field, so the columns after it stay in place", () => {
    const text = "ticon_id,name,originator_id\n,Name,usgs/02198820\n,,usgs/01410600";
    assert.deepEqual(parseStationList(text, "usgs", true), ["usgs/02198820", "usgs/01410600"]);
  });

  it("refuses a CSV with no station column", () => {
    assert.throws(() => parseStationList("a,b\n1,2", "usgs", true), /column/);
  });
});

const stations = ["usgs/05", "usgs/01", "usgs/04", "usgs/02", "usgs/03"].map(
  (id) => ({ id }) as Station,
);
const ids = (list: Station[]) => list.map((s) => s.id);

describe("orderStations", () => {
  it("puts the named stations first, in the file's order, then the rest in theirs", () => {
    assert.deepEqual(ids(orderStations(stations, ["usgs/03", "usgs/09", "usgs/05"])), [
      "usgs/03",
      "usgs/05",
      "usgs/01",
      "usgs/04",
      "usgs/02",
    ]);
  });
});

describe("shard", () => {
  it("puts every station in exactly one shard, and spreads them out", () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: `usgs/${i}` }) as Station);
    const parts = [1, 2, 3, 4].map((i) => ids(shard(many, i, 4)));
    assert.deepEqual(parts.flat().sort(), ids(many).sort());
    for (const part of parts) assert.ok(part.length > 400 && part.length < 600, `${part.length}`);
  });

  it("gives a station the same shard however the list is ordered or changes", () => {
    const before = new Set(ids(shard(stations, 2, 3)));
    const grown = [{ id: "usgs/00" } as Station, ...orderStations(stations, ["usgs/04"])];
    const after = ids(shard(grown, 2, 3)).filter((id) => id !== "usgs/00");
    assert.deepEqual(new Set(after), before);
  });

  it("parses INDEX/COUNT and refuses a shard out of range", () => {
    assert.deepEqual(parseShard("2/8"), [2, 8]);
    assert.throws(() => parseShard("2-8"), /INDEX\/COUNT/);
    assert.throws(() => shard(stations, 0, 3), /Not a shard/);
    assert.throws(() => shard(stations, 4, 3), /Not a shard/);
  });
});

/** A CO-OPS station with only levels, in one open epoch. */
function coopsStation(id: string, status: "active" | "inactive"): StoredStation {
  return {
    id: `coops/${id}`,
    source: "coops",
    source_id: id,
    datum: "STND",
    products: ["levels"],
    status,
    live: false,
    interval_s: 360,
    kind: "coastal",
    commercial_use: true,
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
  } as StoredStation;
}

/** `ingest.ts backfill coops …` against `store`, through the verifying CO-OPS fixture. */
function backfillCoops(
  store: string,
  args: string[],
  env: Record<string, string> = {},
  preload: string[] = [],
) {
  return spawnSync(
    process.execPath,
    [
      "--import",
      "./test/fixtures/coops-verified.ts",
      ...preload.flatMap((path) => ["--import", path]),
      "scripts/ingest.ts",
      "backfill",
      "coops",
      ...args,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        STILLWELL_STORE: store,
        STILLWELL_CACHE: join(store, "..", "cache"),
        ...env,
      },
    },
  );
}

describe("backfill script", () => {
  it("refuses a date that would roll over into the next month", () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    for (const invalid of ["2019-02-31", "2019-02-31T00:00Z", "2019-2-31"]) {
      const run = backfillCoops(store, ["all", invalid, "2019-03-04", "--budget", "10"]);
      assert.ok(run.stderr.includes(`Not a date: ${invalid}`), run.stderr);
    }
  });

  it("walks a station named twice, by either form of its ID, once", async () => {
    // Each in its own store, since a run's responses are cached beside it.
    const fetches = async (ids: string) => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await writeStationList(stationListPath(store, "coops"), [coopsStation("2000", "active")]);
      return backfillCoops(store, [ids, "2020", "2021"]).stderr.match(/^fetch /gm)?.length;
    };
    assert.equal(await fetches("2000,coops/2000"), await fetches("2000"));
  });

  it("lowers each batch's values before fetching, so a killed run leaves them early", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const ids = [...Array(102).keys()].map((i) => String(2000 + i));
    await writeStationList(
      stationListPath(store, "coops"),
      ids.map((id) => coopsStation(id, "active")),
    );
    const path = boundsPath(store, "coops");
    // Relative to now: lowering goes no earlier than the cutoff, three years back.
    const year = new Date().getUTCFullYear();
    const late = `${year}-02-01T00:00:00Z`;
    const fetchFrom = `${year - 2}-12-01`;
    await writeStationBounds(
      path,
      ids.map((id) => ({
        id: `coops/${id}`,
        first: late,
        last: late,
        // The last one's is already earlier than its fetch, so it isn't raised.
        preliminary: id === "2101" ? `${year - 6}-01-01T00:00:00Z` : late,
      })),
    );
    // One request each; the process dies at the second batch's first station.
    const run = backfillCoops(store, ["all", fetchFrom, `${year - 1}`, "--concurrency", "1"], {
      EXIT_AFTER: "101",
    });
    assert.equal(run.status, 9, run.stderr);
    const after = [...(await readStationBounds(path)).values()].map((b) => b.preliminary);
    // The first batch was read again and has none; the killed one says where its fetch began.
    assert.equal(after.filter((p) => p === null).length, 100);
    assert.deepEqual(
      after.filter((p) => p !== null),
      [`${fetchFrom}T00:00:00Z`, `${year - 6}-01-01T00:00:00Z`],
    );
  });

  it("with --skip-unscreened, skips a station whose source never screened its values", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      coopsStation("8", "inactive"),
      coopsStation("9", "inactive"),
    ]);
    const path = boundsPath(store, "coops");
    await writeStationBounds(
      path,
      ["8", "9"].map((id) => ({
        id: `coops/${id}`,
        first: "2023-01-01T00:00:00Z",
        last: "2024-12-31T00:00:00Z",
        preliminary: "2024-12-01T00:00:00Z",
        screened: id === "8" ? false : null,
      })),
    );
    assert.equal(backfillCoops(store, ["all", "2024", "2025", "--skip-unscreened"]).status, 1);
    const run = backfillCoops(store, ["preliminary", "2023", "2025", "--skip-unscreened"]);
    assert.equal(run.status, 0, run.stderr);
    const asked = new Set([...run.stderr.matchAll(/^fetch .*station=(\w+)/gm)].map((m) => m[1]));
    assert.deepEqual([...asked], ["9"]);
    assert.match(
      run.stdout,
      /skipped 1 stations with a year of record and no value the source screened/,
    );
    // The fetch's verified values are screened, so 9 is known to be now.
    assert.equal((await readStationBounds(path)).get("coops/9")?.screened, true);
  });

  it("limits an existing-only refetch to stations already in the observations inventory", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      coopsStation("1", "active"),
      coopsStation("2", "active"),
    ]);
    await writeYears(store, "coops", [{ id: "coops/1", epoch: 1, year: 2023 }]);
    const run = backfillCoops(store, ["all", "2024", "2025", "--refetch", "--existing-only"]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /backfilling 1 stations/);
    assert.deepEqual(
      [...new Set([...run.stderr.matchAll(/station=(\w+)/g)].map((m) => m[1]))],
      ["1"],
    );
  });

  it("takes one shard of the stations with preliminary values", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const stations = ["11", "12", "13", "14", "15", "16"].map((id) => coopsStation(id, "inactive"));
    await writeStationList(stationListPath(store, "coops"), stations);
    await writeStationBounds(
      boundsPath(store, "coops"),
      stations.map((s) => ({
        id: s.id,
        first: "2024-12-01T00:00:00Z",
        last: "2024-12-01T00:00:00Z",
        preliminary: "2024-12-01T00:00:00Z",
      })),
    );
    const run = backfillCoops(store, ["preliminary", "2023", "2025", "--shard", "1/2"]);
    assert.equal(run.status, 0, run.stderr);
    const asked = [
      ...new Set([...run.stderr.matchAll(/^fetch .*station=(\w+)/gm)].map((m) => m[1])),
    ];
    assert.deepEqual(
      asked.sort(),
      shard(stations, 1, 2)
        .map((s) => s.source_id)
        .sort(),
    );
    assert.ok(asked.length > 0 && asked.length < stations.length);
  });

  it("lowers no earlier than the cutoff, and not for a fetch that ends before it", async () => {
    const year = new Date().getUTCFullYear();
    const late = `${year}-02-01T00:00:00Z`;
    const killed = async (from: string, to: string) => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await writeStationList(stationListPath(store, "coops"), [coopsStation("7", "active")]);
      const path = boundsPath(store, "coops");
      await writeStationBounds(path, [
        { id: "coops/7", first: late, last: late, preliminary: late },
      ]);
      const run = backfillCoops(store, ["all", from, to], { EXIT_AFTER: "1" });
      assert.equal(run.status, 9, run.stderr);
      return (await readStationBounds(path)).get("coops/7")?.preliminary;
    };
    assert.equal(await killed(`${year - 6}`, `${year - 1}`), `${year - 3}-01-01T00:00:00Z`);
    assert.equal(await killed(`${year - 8}`, `${year - 6}`), late);
  });

  it("gives a lowered station its value back when it had no year to fetch", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("7", "active")]);
    const good = (time: number) => ({ time, level: 2, flag: Flag.good });
    await writeObservations(
      seriesPath(store, "levels", "coops", "7", 2024),
      [...Array(12).keys()]
        .map((m) => good(Date.UTC(2024, m, 1)))
        .concat(good(Date.UTC(2024, 11, 31))),
      "STND",
    );
    const path = boundsPath(store, "coops");
    const late = "2026-02-01T00:00:00Z";
    await writeStationBounds(path, [{ id: "coops/7", first: late, last: late, preliminary: late }]);
    const run = backfillCoops(store, ["all", "2024", "2025"]);
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stderr, /^fetch /m);
    assert.equal((await readStationBounds(path)).get("coops/7")?.preliminary, late);
  });

  it("keeps a record for a source whose empty answer is sure, or that skips empty years anyway", () => {
    assert.deepEqual(
      [{}, { empty_means_none: true }, { skip_empty: true }, { empty_means_none: false }].map(
        keepsEmptyYears,
      ),
      [false, true, true, false],
    );
  });

  it("with --skip-written, keeps no empty year outside the record a source states", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("9", "active")]);
    const run = backfillCoops(
      store,
      ["9", "2020", "2024", "--skip-written", "--concurrency", "1"],
      { EMPTY_YEARS: "2020,2021,2022,2023" },
      ["./test/fixtures/coops-span.ts"],
    );
    assert.equal(run.status, 0, run.stderr);
    const record = await readEmptyYears(store, "coops", Date.now());
    assert.deepEqual([...record.keys()], ["coops/9 levels 1 2021", "coops/9 levels 1 2022"]);
  });

  it("retracts a previous empty year when a refetch returns unusable levels", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const first = backfillCoops(store, ["2", "2022", "2025", "--skip-written"], {
      EMPTY_YEARS: "2022,2023,2024",
    });
    assert.equal(first.status, 0, first.stderr);
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 3);
    const saved = readFileSync(emptyYearsPath(store, "coops"));
    await writeYears(store, "coops", [{ id: "coops/2", epoch: 1, year: 2023 }]);
    await writeCampaign(store, "coops", [], "other", ["coops/2", "coops/3"]);
    const retry = backfillCoops(store, ["2", "2023", "2024", "--refetch"], {
      OVERSIZED_LEVELS: "1",
      STILLWELL_CACHE: join(store, "..", "retry"),
    });
    assert.equal(retry.status, 1, retry.stderr);
    assert.deepEqual((await readBackfilled(store, "coops")).get("coops/2")?.get(1), [
      [2022, 2023],
      [2024, 2025],
    ]);
    assert.deepEqual(
      [...(await readEmptyYears(store, "coops", Date.now())).keys()],
      ["coops/2 levels 1 2022", "coops/2 levels 1 2024"],
    );
    assert.equal((await readYears(store, "coops"))?.size, 0);
    assert.deepEqual((await readCampaigns(store, "coops"))[0]?.done, ["coops/3"]);
    writeFileSync(emptyYearsPath(store, "coops"), saved);
    const next = backfillCoops(store, ["2", "2023", "2024", "--skip-written"], {
      STILLWELL_CACHE: join(store, "..", "fresh"),
    });
    assert.match(next.stderr, /^fetch .*begin_date=2023/m);
    assert.equal(next.status, 0, next.stderr);
  });

  for (const suffix of ["", " v2"])
    it(`rechecks legacy empty answers on upgrade from a ${suffix.trim() || "main"} campaign`, async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
      const key = "2023-01-01T00:00:00.000Z 2024-01-01T00:00:00.000Z  written active";
      await writeCampaign(store, "coops", [], key + suffix, ["coops/2"]);
      await writeBackfilled(store, "coops", new Map([["coops/2", new Map([[1, [[2022, 2025]]]])]]));
      await writeJsonArray(emptyYearsPath(store, "coops"), [
        { key: "coops/2 levels 1 2023", seen: new Date().toISOString() },
      ]);
      const run = backfillCoops(
        store,
        ["all", "2023", "2024", "--skip-written", "--budget", "60", "--resume"],
        { OVERSIZED_LEVELS: "1" },
      );
      assert.match(run.stderr, /^fetch .*begin_date=2023/m);
      assert.equal(run.status, 1, run.stderr);
      const coverage = await readBackfilled(store, "coops");
      assert.deepEqual(coverage.get("coops/2")?.get(1), [
        [2022, 2023],
        [2024, 2025],
      ]);
      assert.ok(coverage.invalidated?.has("coops/2 levels 1 2023"));
      assert.ok((await readCampaigns(store, "coops")).every((c) => !c.done.includes("coops/2")));
    });

  it("retries a campaign reopen that failed while the retraction was saved", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const key = "2023-01-01T00:00:00.000Z 2024-01-01T00:00:00.000Z  written active v3";
    await writeCampaign(store, "coops", [], key, ["coops/2"]);
    const path = backfillLeftPath(store, "coops");
    const campaign = readFileSync(path);
    writeFileSync(path, "bad JSON");
    const rejected = backfillCoops(store, ["2", "2023", "2024", "--refetch"], {
      OVERSIZED_LEVELS: "1",
      STILLWELL_CACHE: join(store, "..", "rejected"),
    });
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /reopening stations/);
    const record = await readBackfilled(store, "coops");
    const saved = record.invalidated!.get("coops/2 levels 1 2023")!;
    assert.equal(saved.reopen, true);
    const ordinary = backfillCoops(store, ["2", "2024", "2025", "--refetch"]);
    assert.equal(ordinary.status, 0, ordinary.stderr);
    assert.match(ordinary.stderr, /^fetch .*begin_date=2024/m);
    assert.equal(
      (await readBackfilled(store, "coops")).invalidated?.get("coops/2 levels 1 2023")?.reopen,
      true,
    );
    writeFileSync(path, campaign);
    writeFileSync(backfilledPath(store, "coops"), "bad JSON");
    const fresh = backfillCoops(store, ["all", "2023", "2024", "--budget", "60"]);
    assert.equal(fresh.status, 1);
    assert.doesNotMatch(fresh.stderr, /^fetch /m);
    assert.deepEqual(readFileSync(path), campaign);
    const blocked = backfillCoops(store, [
      "all",
      "2023",
      "2024",
      "--skip-written",
      "--budget",
      "60",
      "--resume",
    ]);
    assert.equal(blocked.status, 1);
    assert.deepEqual(readFileSync(path), campaign);
    saved.at = Date.now() - 31 * 86400000;
    await writeBackfilled(store, "coops", record);
    const run = backfillCoops(store, [
      "all",
      "2023",
      "2024",
      "--skip-written",
      "--budget",
      "60",
      "--resume",
    ]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /^fetch .*begin_date=2023/m);
    assert.deepEqual(await readCampaigns(store, "coops"), []);
    assert.equal((await readBackfilled(store, "coops")).invalidated, undefined);
  });

  it("reuses an empty checkpoint saved before the batch completed", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const now = Date.now();
    await writeEmptyYears(
      store,
      "coops",
      new Map([["coops/2 levels 1 2023", new Date(now).toISOString()]]),
      now,
    );
    const run = backfillCoops(store, [
      "all",
      "2023",
      "2024",
      "--skip-written",
      "--budget",
      "60",
      "--resume",
    ]);
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stderr, /^fetch /m);
    assert.deepEqual((await readBackfilled(store, "coops")).get("coops/2")?.get(1), [[2023, 2024]]);
  });

  it("withdraws an empty answer even when a neighbor stops QC", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const first = backfillCoops(store, ["2", "2023", "2024", "--skip-written"], {
      EMPTY_YEARS: "2023",
    });
    assert.equal(first.status, 0, first.stderr);
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 1);
    const neighbor = seriesPath(store, "levels", "coops", "2", 2024);
    mkdirSync(dirname(neighbor), { recursive: true });
    writeFileSync(neighbor, "not parquet");
    const run = backfillCoops(store, ["2", "2023", "2024", "--refetch"], {
      STILLWELL_CACHE: join(store, "..", "new"),
    });
    assert.equal(run.status, 1, run.stderr);
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 0);
    assert.equal((await readBackfilled(store, "coops")).size, 0);
  });

  it("leaves rejected partial years due for a budgeted retry", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const run = backfillCoops(store, ["all", "2023-07-01", "2023-08-01", "--budget", "60"], {
      OVERSIZED_LEVELS: "1",
    });
    assert.deepEqual(
      (await readCampaigns(store, "coops")).map((c) => c.done),
      [[]],
      run.stdout + run.stderr,
    );
    assert.equal(run.status, 1, run.stderr);
    const retry = backfillCoops(
      store,
      ["all", "2023-07-01", "2023-08-01", "--budget", "60", "--resume"],
      { STILLWELL_CACHE: join(store, "..", "retry") },
    );
    assert.equal(retry.status, 0, retry.stderr);
    assert.match(retry.stderr, /^fetch .*begin_date=2023/m);
    assert.deepEqual(await readCampaigns(store, "coops"), []);
  });

  it("never caches rejected high and low waters as empty", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      { ...coopsStation("2", "active"), products: ["extremes"] },
    ]);
    const run = backfillCoops(store, ["2", "2023", "2024", "--skip-written"], {
      OVERSIZED_LEVELS: "1",
    });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /no storable extremes/);
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 0);
  });

  it("checks an existing file when only nonnumeric readings arrived", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    await writeObservations(
      seriesPath(store, "levels", "coops", "2", 2023),
      [{ time: Date.UTC(2023, 6, 1), level: 1, flag: Flag.good }],
      "STND",
    );
    const run = backfillCoops(store, ["2", "2023", "2024", "--refetch"], {
      NONNUMERIC_LEVELS: "1",
    });
    assert.match(run.stdout, /left out/);
    assert.equal(run.status, 0, run.stderr);
  });

  it("retries a full year of unrepresentable readings without recording an empty year", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("2", "active")]);
    const args = ["2", "2023", "2024", "--skip-written"];
    const first = backfillCoops(store, args, { OVERSIZED_LEVELS: "1" });
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 0, first.stdout);
    assert.equal((await readBackfilled(store, "coops")).size, 0);
    assert.equal(first.status, 1, first.stderr);
    assert.match(first.stderr, /no storable/i);
    // The response cache still has the oversized readings. A retry on a
    // fresh runner must reach the service instead of skipping a saved year.
    const second = backfillCoops(store, args, { STILLWELL_CACHE: join(store, "..", "retry") });
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stderr, /^fetch .*begin_date=2023/m);
    assert.equal((await readBackfilled(store, "coops")).size, 1);
  });

  it("with --skip-written, skips a year it found empty, for 30 days", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("9", "active")]);
    const asked = (run: { stderr: string }, year: number) =>
      new RegExp(`^fetch .*begin_date=${year}`, "m").test(run.stderr);
    const args = ["9", "2020", "2023", "--concurrency", "1"];
    const first = backfillCoops(store, [...args, "--skip-written"], { EMPTY_YEARS: "2021" });
    assert.equal(first.status, 0, first.stderr);
    assert.ok(asked(first, 2021));
    const record = await readEmptyYears(store, "coops", Date.now());
    assert.deepEqual([...record.keys()], ["coops/9 levels 1 2021"]);

    // The next run skips it, and the years it wrote.
    const second = backfillCoops(store, [...args, "--skip-written"], { EMPTY_YEARS: "2021" });
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stderr, /^fetch /m);
    assert.match(second.stdout, /coops: skipped 1 years found empty in the last 30 days/);

    assert.match(first.stdout, /coops: recorded 1 years with no file that came back empty/);

    // A record it can't read is neither used nor written over.
    const broken = emptyYearsPath(store, "coops");
    const saved = readFileSync(broken, "utf8");
    writeFileSync(broken, "not json");
    const unreadable = backfillCoops(store, [...args, "--skip-written"], { EMPTY_YEARS: "2021" });
    assert.equal(unreadable.status, 0, unreadable.stderr);
    assert.match(unreadable.stderr, /asking for every year, recording none/);
    assert.ok(asked(unreadable, 2021));
    assert.equal(readFileSync(broken, "utf8"), "not json");
    writeFileSync(broken, saved);

    // A plain backfill asks again.
    const plain = backfillCoops(store, args, { EMPTY_YEARS: "2021" });
    assert.equal(plain.status, 0, plain.stderr);
    assert.ok(asked(plain, 2021));

    // Past 30 days, an entry is dropped and the year is asked for again.
    const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
    await writeEmptyYears(
      store,
      "coops",
      new Map([["coops/9 levels 1 2021", old]]),
      Date.now() - 31 * 86_400_000,
    );
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 0);
    const later = backfillCoops(store, [...args, "--skip-written"]);
    assert.equal(later.status, 0, later.stderr);
    assert.ok(asked(later, 2021));
    assert.equal((await readEmptyYears(store, "coops", Date.now())).size, 0);
  });

  it("records the years each station's levels came back for, less a failed year", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      coopsStation("9", "active"),
      coopsStation("10", "active"),
    ]);
    // Epoch 1's ranges, by station.
    const record = async () =>
      [...(await readBackfilled(store, "coops"))].map(([id, epochs]) => [id, epochs.get(1)]);
    // An empty year is recorded; publish judges whether it's sure.
    const first = backfillCoops(store, ["9", "2020", "2023"], { EMPTY_YEARS: "2021" });
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(await record(), [["coops/9", [[2020, 2023]]]]);
    // A failed year is left out, and a station with no year left gets no entry.
    const second = backfillCoops(store, ["9,10", "2023", "2025"], { FAIL_YEARS: "2023" });
    assert.equal(second.status, 1);
    assert.deepEqual(await record(), [
      ["coops/10", [[2024, 2025]]],
      [
        "coops/9",
        [
          [2020, 2023],
          [2024, 2025],
        ],
      ],
    ]);
    const third = backfillCoops(store, ["10", "2023", "2024"], { FAIL_YEARS: "2023" });
    assert.equal(third.status, 1);
    assert.deepEqual((await record())[0], ["coops/10", [[2024, 2025]]]);
    const fourth = backfillCoops(store, ["all", "2023", "2025"]);
    assert.equal(fourth.status, 0, fourth.stderr);
    assert.deepEqual(await record(), [
      ["coops/10", [[2023, 2025]]],
      ["coops/9", [[2020, 2025]]],
    ]);
  });

  it("doesn't record a year from 2026 on whose file an empty answer can't vouch for", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      { ...coopsStation("9", "active"), live: true },
    ]);
    // Compaction's November values, then a fetch of the whole year that comes back empty.
    const nov = Date.UTC(2026, 10, 1);
    await writeObservations(
      seriesPath(store, "levels", "coops", "9", 2026),
      [{ time: nov, level: 1, flag: Flag.good, received: nov }],
      "STND",
    );
    const run = backfillCoops(store, ["9", "2026", "2027"], { EMPTY_YEARS: "2026" });
    assert.equal(run.status, 0, run.stderr);
    assert.equal((await readBackfilled(store, "coops")).get("coops/9"), undefined);
    const missed = backfillCoops(store, ["9", "2026", "2027"], { EMPTY_YEARS: "2026" }, [
      "./test/fixtures/omit-listed-year.ts",
    ]);
    assert.equal(missed.status, 0, missed.stderr);
    assert.equal((await readBackfilled(store, "coops")).get("coops/9"), undefined);
  });

  it("doesn't cache an empty answer when the listing missed the stored year", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("9", "active")]);
    await writeObservations(
      seriesPath(store, "levels", "coops", "9", 2021),
      [{ time: Date.UTC(2021, 10, 1), level: 1, flag: Flag.good }],
      "STND",
    );
    const run = backfillCoops(
      store,
      ["9", "2021", "2022", "--skip-written"],
      { EMPTY_YEARS: "2021" },
      ["./test/fixtures/omit-listed-year.ts"],
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal((await readEmptyYears(store, "coops", Date.UTC(2027, 0, 2))).size, 0);
  });

  it("refetches every station with preliminary values, active or not, and reads them again", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    const station = (id: string, status: "active" | "inactive", since: string | null = null) =>
      ({
        id: `coops/${id}`,
        source: "coops",
        source_id: id,
        datum: "STND",
        products: ["levels"],
        status,
        live: false,
        interval_s: 360,
        kind: "coastal",
        commercial_use: true,
        epochs: [
          {
            id: 1,
            datum: "STND",
            since,
            until: null,
            seen: null,
            reference: null,
            reference_since: null,
            datums: {},
            to_current: 0,
            state: "open",
          },
        ],
      }) as StoredStation;
    await writeStationList(stationListPath(store, "coops"), [
      station("1", "inactive"),
      station("2", "active"),
      station("3", "inactive"),
      station("4", "inactive"),
      station("5", "inactive", "2024-06-01T00:00:00Z"),
      // Held for a datum change, so skipped, and not listed.
      {
        ...station("6", "inactive"),
        epochs: [
          ...station("6", "inactive").epochs,
          { ...station("6", "inactive").epochs[0]!, id: 2, state: "held" },
        ],
      } as StoredStation,
    ]);
    // Station 5's epoch starts after a preliminary row its directory holds, which compaction doesn't count.
    await writeObservations(
      seriesPath(store, "levels", "coops", "5", 2024),
      [
        { time: Date.UTC(2024, 1, 1), level: 2, flag: Flag.preliminary },
        { time: Date.UTC(2024, 7, 1), level: 2, flag: Flag.preliminary },
      ],
      "STND",
    );
    // Station 4's years from the cutoff on are complete and final. Its 2021 is
    // still preliminary, but before the years the refetch and compaction look in.
    const good = (time: number) => ({ time, level: 2, flag: Flag.good });
    await writeObservations(
      seriesPath(store, "levels", "coops", "4", 2021),
      [{ time: Date.UTC(2021, 4, 1), level: 2, flag: Flag.preliminary }],
      "STND",
    );
    for (const year of [2023, 2024, 2025])
      await writeObservations(
        seriesPath(store, "levels", "coops", "4", year),
        [...Array(12).keys()]
          .map((m) => good(Date.UTC(year, m, 1)))
          .concat(good(Date.UTC(year, 11, 31))),
        "STND",
      );
    const file = seriesPath(store, "levels", "coops", "1", 2024);
    await writeObservations(
      file,
      [{ time: Date.UTC(2024, 2, 15), level: 2, flag: Flag.preliminary }],
      "STND",
    );
    const path = boundsPath(store, "coops");
    await writeStationBounds(path, [
      {
        id: "coops/1",
        first: "2024-03-15T00:00:00Z",
        last: "2024-03-15T00:00:00Z",
        preliminary: "2024-03-15T00:00:00Z",
      },
      {
        id: "coops/2",
        first: "2020-01-01T00:00:00Z",
        last: "2026-11-01T00:00:00Z",
        preliminary: null,
      },
      {
        id: "coops/3",
        first: "2019-05-01T00:00:00Z",
        last: "2019-05-01T00:00:00Z",
        preliminary: "2019-05-01T00:00:00Z",
      },
      {
        id: "coops/4",
        first: "2021-01-01T00:00:00Z",
        last: "2025-12-31T00:00:00Z",
        preliminary: "2021-05-01T00:00:00Z",
      },
      {
        id: "coops/6",
        first: "2019-05-01T00:00:00Z",
        last: "2019-05-01T00:00:00Z",
        preliminary: "2019-05-01T00:00:00Z",
      },
      {
        id: "coops/5",
        first: "2024-06-01T00:00:00Z",
        last: "2024-08-01T00:00:00Z",
        preliminary: "2024-08-01T00:00:00Z",
      },
    ]);
    const summary = join(root, "summary.md");
    const backfill = (...flags: string[]) =>
      spawnSync(
        process.execPath,
        [
          "--import",
          "./test/fixtures/coops-verified.ts",
          "scripts/ingest.ts",
          "backfill",
          "coops",
          "preliminary",
          "2023",
          "2026",
          "--concurrency",
          "1",
          ...flags,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            STILLWELL_STORE: store,
            STILLWELL_CACHE: join(root, "cache"),
            GITHUB_STEP_SUMMARY: summary,
          },
        },
      );
    const run = backfill();
    assert.equal(run.status, 0, run.stderr);
    // Only the inactive stations with a preliminary value since the cutoff are fetched.
    const asked = new Set([...run.stderr.matchAll(/^fetch .*station=(\w+)/gm)].map((m) => m[1]));
    assert.deepEqual([...asked], ["1", "5"]);
    // From its preliminary value's month to the end of its last year.
    const months = [...run.stderr.matchAll(/station=1&.*begin_date=(\d{6})/g)].map((m) => m[1]);
    assert.deepEqual([months[0], months.at(-1)], ["202403", "202412"]);
    assert.ok(
      (await readObservations(file)).every((r) => r.source_flag === Flag.good),
      "the verified values replace the preliminary one",
    );
    // Read again from its files, it has none left; the others keep theirs.
    const after = await readStationBounds(path);
    assert.deepEqual(after.get("coops/1"), {
      first: "2024-03-15T00:00:00Z",
      last: "2024-03-15T00:00:00Z",
      preliminary: null,
      screened: true,
    });
    // Its files end before the cutoff, so it's listed once and its value cleared.
    assert.equal(after.get("coops/3")?.preliminary, null);
    // With nothing left to fetch, its files are still read again, from the cutoff on.
    assert.equal(after.get("coops/4")?.preliminary, null);
    assert.equal(after.get("coops/5")?.preliminary, null);
    assert.equal(after.get("coops/2")?.last, "2026-11-01T00:00:00Z");
    // The one past the cutoff is listed on the run's page.
    assert.match(readFileSync(summary, "utf8"), /coops\/3 since 2019-05-01T00:00:00Z/);
    assert.doesNotMatch(readFileSync(summary, "utf8"), /coops\/6/);

    // Skipping every written year would skip the preliminary ones.
    const skipping = backfill("--skip-written");
    assert.equal(skipping.status, 1);
    assert.match(skipping.stderr, /--skip-written and `preliminary` contradict each other/);

    // Bounds an older build wrote, without the column, would pick nothing; it says so instead.
    await writeStations(path, [
      { id: "coops/1", first: null, last: null } as unknown as StoredStation,
    ]);
    const old = backfill();
    assert.equal(old.status, 1);
    assert.match(old.stderr, /predate preliminary values; run `compact coops --rebuild-bounds`/);
  });

  it("keeps the preliminary values it read every 100 stations, though the run is killed", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    const ids = [...Array(101).keys()].map((i) => String(1000 + i));
    await writeStationList(
      stationListPath(store, "coops"),
      ids.map(
        (id) =>
          ({
            id: `coops/${id}`,
            source: "coops",
            source_id: id,
            datum: "STND",
            products: ["levels"],
            status: "inactive",
            live: false,
            interval_s: 360,
            kind: "coastal",
            commercial_use: true,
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
          }) as StoredStation,
      ),
    );
    const path = boundsPath(store, "coops");
    // One month each to fetch, December 2024, which the fetch verifies.
    await writeStationBounds(
      path,
      ids.map((id) => ({
        id: `coops/${id}`,
        first: "2024-12-01T00:00:00Z",
        last: "2024-12-01T00:00:00Z",
        preliminary: "2024-12-01T00:00:00Z",
      })),
    );
    const run = spawnSync(
      process.execPath,
      [
        "--import",
        "./test/fixtures/coops-verified.ts",
        "scripts/ingest.ts",
        "backfill",
        "coops",
        "preliminary",
        "2023",
        "2026",
        "--concurrency",
        "1",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          STILLWELL_STORE: store,
          STILLWELL_CACHE: join(root, "cache"),
          EXIT_AFTER: "101",
        },
      },
    );
    assert.equal(run.status, 9, run.stderr);
    const after = [...(await readStationBounds(path)).values()].map((b) => b.preliminary);
    assert.equal(after.filter((p) => p === null).length, 100);
  });

  it("keeps the latest fetch counts on an existing year after a reported write error", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("1", "active")]);
    const file = seriesPath(store, "levels", "coops", "1", 2023);
    const stats = await writeObservations(
      file,
      [{ time: Date.UTC(2023, 0, 1), level: 0, flag: Flag.good }],
      "STND",
    );
    for (const [fixture, message, copied] of [
      ["fail-year-copy", /failed before year COPY/, false],
      ["fail-year-stats", /failed after year COPY/, true],
    ] as const) {
      await writeYears(store, "coops", [{ id: "coops/1", epoch: 1, year: 2023, ...stats }]);
      const run = backfillCoops(store, ["1", "2023", "2024"], { FILL_YEARS: "2023" }, [
        `./test/fixtures/${fixture}.ts`,
      ]);
      assert.equal(run.status, 1, run.stderr);
      assert.match(run.stderr, message);
      const pending = (await readYears(store, "coops"))!;
      assert.ok(pending.has("coops/1 null null"));
      assert.equal(pending.get("coops/1 1 2023")?.version, stats.version);
      await reconcileYears(store, "coops");
      const row = (await readYears(store, "coops"))!.get("coops/1 1 2023")!;
      assert.equal(row.version !== stats.version, copied);
      assert.deepEqual(row.below_span, Array(12).fill(1));
    }
  });

  it("keeps an unlisted year's counts when a neighbor read prevents QC", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("1", "active")]);
    await writeYears(store, "coops", []);
    const path = (y: number) => seriesPath(store, "levels", "coops", "1", y);
    const stored = [{ time: Date.UTC(2023, 0, 1), level: 0, flag: Flag.good }];
    await writeObservations(path(2023), stored, "STND");
    writeFileSync(path(2024), "not parquet");
    const run = backfillCoops(store, ["1", "2023", "2024"], { FILL_YEARS: "2023" });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /2024\.parquet/);
    assert.deepEqual(await readObservations(path(2023)), stored);
    assert.equal((await readBackfilled(store, "coops")).size, 0);
    const pending = (await readYears(store, "coops"))!;
    assert.ok(pending.has("coops/1 null null"));
    assert.deepEqual(pending.get("coops/1 1 2023")?.below_span, Array(12).fill(1));
  });

  it("keeps counts of oversized levels on an unlisted file without inventing an absent one", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(
      stationListPath(store, "coops"),
      ["1", "2"].map((id) => coopsStation(id, "active")),
    );
    await writeYears(store, "coops", [{ id: "coops/1", epoch: null, year: null }]);
    const file = seriesPath(store, "levels", "coops", "1", 2023);
    const stats = await writeObservations(
      file,
      [{ time: Date.UTC(2023, 6, 1), level: 1, flag: Flag.good }],
      "STND",
    );
    const run = backfillCoops(store, ["1,2", "2023-07-01", "2023-08-01", "--refetch"], {
      OVERSIZED_LEVELS: "1",
    });
    assert.equal(run.status, 0, run.stderr);
    const pending = (await readYears(store, "coops"))!;
    assert.ok(pending.has("coops/1 null null"));
    assert.equal(pending.get("coops/1 1 2023")?.above_span?.[6], 1);
    assert.ok(!pending.has("coops/2 1 2023"));
    await reconcileYears(store, "coops");
    const years = (await readYears(store, "coops"))!;
    assert.deepEqual([...years.keys()], ["coops/1 1 2023"]);
    assert.equal(years.get("coops/1 1 2023")?.version, stats.version);
    assert.deepEqual(outOfSpan([...years.values()]).get("coops/1"), {
      below: 0,
      above: 1,
      years: [2023],
    });
  });

  it("keeps only the station mark when a new year's COPY fails before writing", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("1", "active")]);
    await writeYears(store, "coops", []);
    const run = backfillCoops(store, ["1", "2023", "2024"], { FILL_YEARS: "2023" }, [
      "./test/fixtures/fail-year-copy.ts",
    ]);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /failed before year COPY/);
    assert.match(run.stderr, /--refetch/);
    assert.deepEqual([...(await readYears(store, "coops"))!.keys()], ["coops/1 null null"]);
    assert.deepEqual(await reconcileYears(store, "coops"), { read: 0, failed: [] });
    assert.equal((await readYears(store, "coops"))!.size, 0);
  });

  it("recovers the counts when the first COPY lands but its acknowledgment is lost", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("1", "active")]);
    await writeYears(store, "coops", []);
    const run = backfillCoops(
      store,
      ["1", "2023", "2025", "--concurrency", "1"],
      { FILL_YEARS: "2023", LOSE_COPY_ACK: "1" },
      ["./test/fixtures/fail-year-copy.ts"],
    );
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /lost year COPY acknowledgment/);
    const pending = (await readYears(store, "coops"))!;
    assert.ok(pending.has("coops/1 null null"));
    assert.ok(pending.get("coops/1 1 2024")?.version, "the second COPY succeeds");
    assert.deepEqual(pending.get("coops/1 1 2023")?.below_span, Array(12).fill(1));
    assert.equal(pending.get("coops/1 1 2023")?.version, undefined);
    await reconcileYears(store, "coops");
    const fixed = (await readYears(store, "coops"))!;
    assert.ok(!fixed.has("coops/1 null null"));
    assert.deepEqual(fixed.get("coops/1 1 2023")?.below_span, Array(12).fill(1));
  });

  it("keeps a new year's fetch counts under its station mark when statistics fail after COPY", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const stations = ["1", "2"].map((id) => coopsStation(id, "active"));
    await writeStationList(stationListPath(store, "coops"), stations);
    await writeYears(store, "coops", []);
    const run = backfillCoops(
      store,
      ["all", "2023", "2025", "--concurrency", "1"],
      { FILL_YEARS: "2023" },
      ["./test/fixtures/fail-year-stats.ts"],
    );
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /coops\/1 levels 2023: failed after year COPY/);
    assert.ok((await readObservations(seriesPath(store, "levels", "coops", "1", 2023))).length);
    const pending = (await readYears(store, "coops"))!;
    assert.deepEqual(
      [...pending.keys()],
      ["coops/1 1 2023", "coops/1 1 2024", "coops/1 null null", "coops/2 1 2023", "coops/2 1 2024"],
    );
    const row = {
      id: "coops/1",
      epoch: 1,
      year: 2023,
      below_span: Array(12).fill(1),
      above_span: Array(12).fill(0),
    };
    assert.deepEqual(pending.get("coops/1 1 2023"), row);
    // An interrupted reconciliation must carry forward a row that has no version yet.
    await reconcileYears(store, "coops", { limit: 0 });
    assert.deepEqual((await readYears(store, "coops"))!.get("coops/1 1 2023"), row);
    assert.deepEqual(await reconcileYears(store, "coops"), { read: 2, failed: [] });
    const recovered = (await readYears(store, "coops"))!;
    assert.ok(!recovered.has("coops/1 null null"));
    assert.ok(recovered.get("coops/1 1 2023")?.version);
    assert.deepEqual(outOfSpan([...recovered.values()]).get("coops/1"), {
      below: 12,
      above: 0,
      years: [2023],
    });
  });

  it("keeps the levels outside the span each fetch sent, by month, on the year's row, and a refetch replaces them", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    await writeStationList(stationListPath(store, "coops"), [coopsStation("1", "active")]);
    // With an inventory, which backfill keeps only where the source has one.
    await writeYears(store, "coops", []);
    const backfill = (...flags: string[]) =>
      spawnSync(
        process.execPath,
        [
          "--import",
          "./test/fixtures/coops-verified.ts",
          "scripts/ingest.ts",
          "backfill",
          "coops",
          "1",
          "2024",
          "2025",
          "--concurrency",
          "1",
          ...flags,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            STILLWELL_STORE: store,
            STILLWELL_CACHE: join(root, "cache"),
            FILL_YEARS: "2024",
          },
        },
      );
    const counts = async () =>
      [...((await readYears(store, "coops"))?.values() ?? [])].map((r) => [
        r.year,
        r.below_span,
        r.above_span,
      ]);
    const run = backfill();
    assert.equal(run.status, 0, run.stderr);
    // One fill value in each month's request, none of them in the file.
    const monthly = Array.from({ length: 12 }, () => 1);
    const none = Array.from({ length: 12 }, () => 0);
    assert.deepEqual(await counts(), [[2024, monthly, none]]);
    assert.ok(
      (await readObservations(seriesPath(store, "levels", "coops", "1", 2024))).every(
        (r) => r.level > -500,
      ),
    );
    // The same answer fetched again is the same count, not twice it, though the file is unchanged.
    assert.equal(backfill("--refetch").status, 0);
    assert.deepEqual(await counts(), [[2024, monthly, none]]);

    // A stopped writer can leave a complete file with no inventory row.
    await writeYears(store, "coops", []);
    assert.equal(backfill("--refetch").status, 0);
    const pending = (await readYears(store, "coops"))!;
    assert.deepEqual(pending.get("coops/1 1 2024")?.below_span, monthly);
    assert.ok(pending.has("coops/1 null null"));
    await reconcileYears(store, "coops");
    assert.deepEqual(await counts(), [[2024, monthly, none]]);
  });

  it("backfills the stations stations.parquet lists an erratum at, and refuses another source's erratum", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    await writeStationList(stationListPath(store, "coops"), [
      coopsStation("1", "active"),
      coopsStation("2", "inactive"),
      coopsStation("3", "active"),
    ]);
    await writeYears(store, "coops", []);
    const id = "coops-gps-buoy-9414796";
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    await db.run(
      `COPY (SELECT * FROM (VALUES ('coops/1', ['other']), ('coops/2', ['${id}']), ('coops/3', [])) t(id, errata)) TO '${join(store, "stations.parquet")}' (FORMAT parquet)`,
    );
    const backfill = (stations: string) =>
      spawnSync(
        process.execPath,
        [
          "--import",
          "./test/fixtures/coops-verified.ts",
          "scripts/ingest.ts",
          "backfill",
          "coops",
          stations,
          "2024",
          "2025",
          "--concurrency",
          "1",
        ],
        {
          encoding: "utf8",
          env: { ...process.env, STILLWELL_STORE: store, STILLWELL_CACHE: join(root, "cache") },
        },
      );
    const run = backfill(`erratum:${id}`);
    assert.equal(run.status, 0, run.stderr);
    // The inactive station the erratum is published at, and no other.
    assert.match(run.stdout, /backfilling 1 stations/);
    assert.deepEqual(
      [...((await readYears(store, "coops"))?.values() ?? [])].map((r) => r.id),
      ["coops/2"],
    );
    // An erratum listed at none of them, as one is once the agency has fixed it, has nothing to fetch.
    const none = backfill("erratum:coops-inventory-omits-preliminary-before-1997");
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /backfilling 0 stations/);
    const other = backfill("erratum:usace-fill-values");
    assert.equal(other.status, 1);
    assert.match(other.stderr, /usace-fill-values isn't an erratum of coops's/);
    // A store that publishes no errata, never published or from before the column, fetches nothing and says so.
    await db.run(
      `COPY (SELECT * FROM (VALUES ('coops/1'), ('coops/2')) t(id)) TO '${join(store, "stations.parquet")}' (FORMAT parquet)`,
    );
    const columnless = backfill(`erratum:${id}`);
    assert.equal(columnless.status, 0, columnless.stderr);
    assert.match(columnless.stdout, /lists no station's errata, so nothing is fetched/);
    assert.match(columnless.stdout, /backfilling 0 stations/);
    rmSync(join(store, "stations.parquet"));
    const unpublished = backfill(`erratum:${id}`);
    assert.equal(unpublished.status, 0, unpublished.stderr);
    assert.match(
      unpublished.stdout,
      /is missing or lists no station's errata, so nothing is fetched/,
    );
    assert.match(unpublished.stdout, /backfilling 0 stations/);
  });

  it("stops, and fails the run, once CO-OPS blocks it", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    const stations = ["1", "2", "3", "4", "5"].map(
      (id) =>
        ({
          id: `coops/${id}`,
          source: "coops",
          source_id: id,
          datum: "STND",
          products: ["levels"],
          status: "active",
          live: false,
          interval_s: 360,
          kind: "coastal",
          commercial_use: true,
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
        }) as StoredStation,
    );
    await writeStationList(stationListPath(store, "coops"), stations);
    // Every station but 5 has a known value, later than the run's fetches.
    const late = "2026-02-01T00:00:00Z";
    await writeStationBounds(
      boundsPath(store, "coops"),
      ["1", "2", "3", "4"].map((id) => ({
        id: `coops/${id}`,
        first: late,
        last: late,
        preliminary: late,
      })),
    );
    const run = spawnSync(
      process.execPath,
      [
        "--import",
        "./test/fixtures/coops-blocked.ts",
        "scripts/ingest.ts",
        "backfill",
        "coops",
        "all",
        "2024",
        "2025",
        "--concurrency",
        "1",
      ],
      {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: store, STILLWELL_CACHE: join(root, "cache") },
      },
    );
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /^coops: stopped: /m);
    // A failed year prints when it fails, not only in the summary a killed run never reaches.
    assert.match(run.stderr, /^failed: coops\/1 levels 2024: /m);
    // Three holds in a row stop the run before the last stations send anything.
    const asked = [...run.stderr.matchAll(/^fetch .*station=(\w+)/gm)].map((m) => m[1]);
    assert.ok(asked.length > 0, run.stderr);
    assert.ok(!asked.includes("4") && !asked.includes("5"), `asked ${asked}`);
    // A station the run never reached gets its value back; one with no row gets none.
    const after = await readStationBounds(boundsPath(store, "coops"));
    assert.equal(after.get("coops/4")?.preliminary, late);
    assert.equal(after.has("coops/5"), false);
  });
});

describe("a budgeted backfill", () => {
  const coops = (id: string) =>
    ({
      id: `coops/${id}`,
      source: "coops",
      source_id: id,
      datum: "STND",
      products: ["levels"],
      status: "active",
      live: false,
      interval_s: 360,
      kind: "coastal",
      commercial_use: true,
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
    }) as StoredStation;

  it("records the stations it walked, and with --resume walks only the rest", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
    const store = join(root, "store");
    await writeStationList(stationListPath(store, "coops"), ["1", "2", "3"].map(coops));
    const backfill = (extra: string[], env: Record<string, string> = {}) => {
      const outputs = join(root, `outputs-${Math.random()}`);
      writeFileSync(outputs, "");
      const run = spawnSync(
        process.execPath,
        [
          "--import",
          "./test/fixtures/coops-verified.ts",
          "scripts/ingest.ts",
          "backfill",
          "coops",
          "all",
          "2024",
          "2025",
          "--concurrency",
          "1",
          ...extra,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            STILLWELL_STORE: store,
            STILLWELL_CACHE: join(root, "cache"),
            GITHUB_OUTPUT: outputs,
            ...env,
          },
        },
      );
      return { ...run, outputs: readFileSync(outputs, "utf8") };
    };
    const key = "2024-01-01T00:00:00.000Z 2025-01-01T00:00:00.000Z  complete active v3";

    // 0 walks none, and starts the record.
    const none = backfill(["--budget", "0"]);
    assert.equal(none.status, 0, none.stderr);
    assert.doesNotMatch(none.stderr, /^fetch /m);
    assert.match(none.outputs, /^left=3\ndone=0\nwaiting=0$/m);
    assert.deepEqual(await readCampaigns(store, "coops"), [{ key, done: [] }]);

    // A station that fails stays due, so its chain doesn't end without it.
    const failing = backfill(["--budget", "60"], { FAIL_YEARS: "2024" });
    assert.equal(failing.status, 1);
    assert.match(failing.outputs, /^left=3\ndone=0\nwaiting=0$/m);
    assert.deepEqual(await readCampaigns(store, "coops"), [{ key, done: [] }]);

    // --resume leaves out the stations walked, and takes one listed since.
    await writeCampaign(store, "coops", [], key, ["coops/1"]);
    await writeStationList(stationListPath(store, "coops"), ["1", "2", "3", "4"].map(coops));
    const rest = backfill(["--budget", "60", "--resume"]);
    assert.equal(rest.status, 0, rest.stderr);
    assert.match(rest.stdout, /^coops: resuming, 1 stations already walked$/m);
    assert.match(rest.stdout, /^coops: backfilling 3 stations$/m);
    assert.match(rest.outputs, /^left=0\ndone=3\nwaiting=0$/m);
    // Done, so the record goes.
    assert.deepEqual(await readCampaigns(store, "coops"), []);

    // Without --resume, a run starts over, whatever an earlier one with these arguments walked;
    // another range's record stays.
    await writeCampaign(store, "coops", [], key, ["coops/1", "coops/2"]);
    await writeCampaign(store, "coops", await readCampaigns(store, "coops"), "another", [
      "coops/1",
    ]);
    const again = backfill(["--budget", "60"]);
    assert.match(again.stdout, /^coops: backfilling 4 stations$/m);
    assert.match(again.outputs, /^left=0\ndone=4\nwaiting=0$/m);
    assert.deepEqual(await readCampaigns(store, "coops"), [{ key: "another", done: ["coops/1"] }]);

    // Without a budget nothing is recorded or counted.
    const plain = backfill([]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(plain.outputs, "");
  });

  it("budgets only `all`, and resumes only with a budget", () => {
    const run = spawnSync(
      process.execPath,
      ["scripts/ingest.ts", "backfill", "coops", "8454000", "2024", "2025", "--budget", "60"],
      {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: mkdtempSync(join(tmpdir(), "s-")) },
      },
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /--budget resumes `all`/);
    const resume = spawnSync(
      process.execPath,
      ["scripts/ingest.ts", "backfill", "coops", "all", "2024", "2025", "--resume"],
      {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: mkdtempSync(join(tmpdir(), "s-")) },
      },
    );
    assert.equal(resume.status, 1);
    assert.match(resume.stderr, /--resume goes with --budget/);
    const run2 = (...args: string[]) =>
      spawnSync(process.execPath, ["scripts/ingest.ts", ...args], {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: mkdtempSync(join(tmpdir(), "s-")) },
      });
    const refetch = run2("backfill", "coops", "all", "2024", "2025", "--budget", "60", "--refetch");
    assert.equal(refetch.status, 1);
    assert.match(refetch.stderr, /--refetch and --budget contradict each other/);
    const fit = run2("fit", "coops", "--resume");
    assert.equal(fit.status, 1);
    assert.match(fit.stderr, /--resume goes with backfill/);
  });
});

describe("epochSpans", () => {
  const epochs = [
    { ...base(1), since: null, until: "2005-01-01T00:00:00Z", state: "closed" as const },
    { ...base(2), since: "2005-01-01T00:00:00Z", until: null, state: "open" as const },
  ];
  const range = [new Date("1990-01-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z")] as const;
  const spans = (archive?: "current" | "previous") =>
    epochSpans(epochs, ...range, archive).map((s) => [
      s.epoch.id,
      s.from.toISOString().slice(0, 4),
      s.to.toISOString().slice(0, 4),
    ]);

  it("writes the current epoch from its start", () => {
    assert.deepEqual(spans(), [[2, "2005", "2026"]]);
  });

  it("writes closed epochs too where the source serves them in their own reference", () => {
    assert.deepEqual(spans("previous"), [
      [1, "1990", "2005"],
      [2, "2005", "2026"],
    ]);
  });

  it("writes a closed epoch a split ended, whatever the source's archive", () => {
    const ids = (starts: string[]) =>
      epochSpans(epochs, ...range, "current", new Set(starts)).map((s) => s.epoch.id);
    assert.deepEqual(ids(["2005-01-01T00:00:00Z"]), [1, 2]);
    // One the source closed is on today's zero in its archive, so it isn't written.
    assert.deepEqual(ids(["2010-01-01T00:00:00Z"]), [2]);
    // A decision ending it earlier leaves the next epoch's start, which marks the split.
    const ended = [{ ...epochs[0]!, until: "2004-06-01T00:00:00Z" }, epochs[1]!];
    assert.deepEqual(
      epochSpans(ended, ...range, "current", new Set(["2005-01-01T00:00:00Z"])).map(
        (s) => s.epoch.id,
      ),
      [1, 2],
    );
  });

  it("never writes a current epoch before the reference it names, split or not", () => {
    const unsplit = [
      { ...base(1), since: null, until: null, state: "open" as const },
      { ...base(2), datum: "MSL", since: null, until: null, state: "rejected" as const },
    ];
    unsplit[0]!.reference_since = "2005-01-01T00:00:00Z";
    assert.deepEqual(
      epochSpans(unsplit, ...range, "previous").map((s) => [s.epoch.id, s.from.toISOString()]),
      [[1, "2005-01-01T00:00:00.000Z"]],
    );
  });

  it("keeps a closed epoch out of the current one's span", () => {
    const recorded = [
      { ...base(1), since: null, until: "2015-01-01T00:00:00Z", state: "closed" as const },
      { ...base(2), since: null, until: null, state: "open" as const },
    ];
    recorded[1]!.reference_since = "2005-01-01T00:00:00Z";
    assert.deepEqual(
      epochSpans(recorded, ...range, "previous").map((s) => [
        s.epoch.id,
        s.from.toISOString().slice(0, 4),
        s.to.toISOString().slice(0, 4),
      ]),
      [
        [1, "1990", "2005"],
        [2, "2005", "2026"],
      ],
    );
  });

  it("leaves out a closed epoch under another label, which the source no longer serves", () => {
    const moved = [
      {
        ...base(1),
        datum: "MSL",
        since: null,
        until: "2010-01-01T00:00:00Z",
        state: "closed" as const,
      },
      { ...base(2), since: "2010-01-01T00:00:00Z", until: null, state: "open" as const },
    ];
    assert.deepEqual(
      epochSpans(moved, ...range, "previous").map((s) => s.epoch.id),
      [2],
    );
  });
});

function base(id: number): {
  id: number;
  datum: string;
  seen: null;
  reference: null;
  reference_since: string | null;
  datums: Record<string, number>;
  to_current: null;
} {
  return {
    id,
    datum: "NAP",
    seen: null,
    reference: null,
    reference_since: null,
    datums: {},
    to_current: null,
  };
}

describe("backfillYear", () => {
  const HOUR = 3_600_000;
  const station = coopsStation("8000001", "active");
  const epoch = station.epochs[0]!;
  const dirOf = (store: string) => seriesDir(store, "levels", "coops", "8000001");
  // Hourly values around a reservoir's 1897.5 m, where the file's FLOAT keeps
  // steps of 0.12 mm, and a spike. A year ends on four hours at 1897.5003,
  // which reads back as 1897.5002, and starts on four at 1897.5002, so the
  // next year's start is a six-hour flatline only against the year as read
  // back from its file.
  const source = (shift: number) =>
    ({
      metadata: { id: "coops" },
      observations: async (_: Station, from: Date, to: Date) => {
        const rows: Observation[] = [];
        for (let t = from.getTime(); t < to.getTime(); t += HOUR) {
          const [h, left] = [(t - from.getTime()) / HOUR, (to.getTime() - t) / HOUR];
          const level =
            h < 4
              ? 1897.5002
              : left <= 4
                ? 1897.5003
                : 1897.5002 +
                  0.3 * Math.sin(((Math.min(h, left) - 4) / 12.42) * 2 * Math.PI) +
                  shift;
          const flag = new Date(t).getUTCMonth() === 11 ? Flag.preliminary : Flag.good;
          rows.push({ time: t, level: h === 30 ? level + 9 : level, flag });
        }
        return rows;
      },
    }) as unknown as Source;
  const years = [2000, 2001, 2002, 2003, 2004];
  const walk = async (
    store: string,
    shift: number,
    files: (dir: string) => Promise<ReturnType<typeof seriesFiles<Observation>>>,
  ) => {
    for (const year of years)
      await backfillYear(
        source(shift),
        station,
        "levels",
        new Date(Date.UTC(year, 0, 1)),
        new Date(Date.UTC(year + 1, 0, 1)),
        epoch,
        await files(dirOf(store)),
        new Map(),
      );
  };
  // Years either side the walk doesn't fetch, and one in it, already hold values.
  const seed = async (store: string) => {
    for (const year of [1999, 2002, 2005]) {
      const start = Date.UTC(year, 0, 1);
      const rows = [...Array(48).keys()].map((h) => ({
        time: start + h * HOUR,
        level: 0.987654321 + h / 1000,
        flag: Flag.preliminary,
        source_flag: Flag.preliminary,
        received: start + h * HOUR + 123,
      }));
      await writeObservations(seriesPath(store, "levels", "coops", "8000001", year), rows, "STND");
    }
  };
  const bytes = (store: string) =>
    Object.fromEntries(
      readdirSync(dirOf(store))
        .sort()
        .map((f) => [f, readFileSync(join(dirOf(store), f)).toString("base64")]),
    );

  it("writes the same files whether it reads each year once or every time", async () => {
    const [cached, uncached] = [0, 1].map(() =>
      join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store"),
    );
    await seed(cached!);
    await seed(uncached!);
    // A new history, then a revised one over the files it wrote.
    for (const shift of [0, 0.01]) {
      // Even an empty listing mustn't drop the adjacent years from QC.
      const walkFiles = seriesFiles(dirOf(cached!), readObservationFile);
      await walk(cached!, shift, async () => walkFiles);
      // As before the cache: every read made again, every year.
      await walk(uncached!, shift, async (dir) => seriesFiles(dir, readObservationFile));
      assert.deepEqual(bytes(cached!), bytes(uncached!));
    }
    // The flags QC set lean on the neighbors, so the comparison means something.
    const start = (
      await readObservations(seriesPath(cached!, "levels", "coops", "8000001", 2001))
    ).slice(0, 5);
    assert.deepEqual(
      start.map((r) => r.flag),
      [Flag.suspect, Flag.suspect, Flag.suspect, Flag.suspect, Flag.good],
    );
  });

  it("reads each target once, including a year missing from the listing", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await seed(store);
    const reads: string[] = [];
    const counting = (path: string) => {
      reads.push(relative(dirOf(store), path));
      return readObservationFile(path);
    };
    const files = seriesFiles(dirOf(store), counting);
    await walk(store, 0, async () => files);
    // Five targets and two neighbors. An unlisted neighbor becomes a target on the next step.
    assert.deepEqual(
      reads.sort(),
      [1999, ...years, 2005].map((y) => `${y}.parquet`),
    );
    reads.length = 0;
    const again = seriesFiles(dirOf(store), counting);
    await walk(store, 0.01, async () => again);
    assert.deepEqual(
      reads.sort(),
      [1999, ...years, 2005].map((y) => `${y}.parquet`),
    );
  });

  describe("when the listing omits the target year", () => {
    const january = { time: +Y2024, level: 1, flag: Flag.good };
    const july = { ...january, time: Date.UTC(2024, 6, 1), level: 2 };
    const december = { ...january, time: Date.UTC(2024, 11, 1), level: 3 };
    const fill = (dir: string) =>
      backfillYear(
        { ...source(0), keepsStored: true, observations: async () => [december] },
        station,
        "levels",
        new Date(december.time),
        Y2025,
        epoch,
        seriesFiles(dir, readObservationFile),
        new Map(),
      );

    it("creates a genuinely absent file even if a glob matches another station", async () => {
      const store = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const dir = join(store, "a*");
      await writeObservations(join(store, "ab", "2024.parquet"), [january], "MLLW");
      assert.equal(await fill(dir), 1);
      assert.deepEqual(
        (await readObservations(join(dir, "2024.parquet"))).map((r) => r.time),
        [december.time],
      );
    });

    it("keeps earlier levels", async () => {
      const dir = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const path = join(dir, "2024.parquet");
      await writeObservations(path, [january, july], "STND");
      assert.equal(await fill(dir), 3);
      assert.deepEqual(
        (await readObservations(path)).map((r) => r.time),
        [january.time, july.time, december.time],
      );
    });

    it("refuses a different datum and leaves the file intact", async () => {
      const dir = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const path = join(dir, "2024.parquet");
      await writeObservations(path, [january], "MLLW");
      await assert.rejects(fill(dir), /holds MLLW, not STND/);
      assert.deepEqual(await readObservationFile(path), { rows: [january], datums: ["MLLW"] });
    });

    it("does not overwrite an unreadable file", async () => {
      const dir = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const path = join(dir, "2024.parquet");
      writeFileSync(path, "truncated");
      await assert.rejects(fill(dir), /parquet/i);
      assert.equal(readFileSync(path, "utf8"), "truncated");
    });

    it("refuses a glob that matches another file and misses the target itself", async () => {
      const store = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const dir = join(store, "a[bc]");
      const path = join(dir, "2024.parquet");
      await writeObservations(path, [january], "STND");
      await writeObservations(join(store, "ab", "2024.parquet"), [july], "STND");
      const before = readFileSync(path);
      await assert.rejects(fill(dir), /no exact match/);
      assert.deepEqual(readFileSync(path), before);
    });

    it("merges only the station's own extremes when its ID has a glob character", async () => {
      const store = mkdtempSync(join(tmpdir(), "stillwell-backfill-"));
      const own = coopsStation("a*", "active");
      const dir = seriesDir(store, "extremes", "coops", own.source_id);
      const path = join(dir, "2024.parquet");
      const low = { ...january, type: "low" as const };
      const high = { ...december, type: "high" as const };
      await writeExtremes(path, [low], "STND");
      await writeExtremes(
        seriesPath(store, "extremes", "coops", "ab", 2024),
        [{ ...low, time: july.time }],
        "MLLW",
      );
      await backfillYear(
        { ...source(0), extremes: async () => [high] },
        { ...own, products: ["extremes"] },
        "extremes",
        new Date(december.time),
        Y2025,
        epoch,
        seriesFiles(dir, readerOf("extremes")),
        new Map(),
      );
      assert.deepEqual(await readExtremes(path), [low, high]);
    });
  });

  it("reads a year again after its read fails", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await seed(store);
    const reads: string[] = [];
    let failing = true;
    const flaky = (path: string) => {
      reads.push(relative(dirOf(store), path));
      if (failing && path.endsWith("2002.parquet")) {
        failing = false;
        return Promise.reject(new Error("timed out"));
      }
      return readObservationFile(path);
    };
    const files = seriesFiles(dirOf(store), flaky);
    // 2001's read of its neighbor 2002 fails, so 2001 fails; 2002 reads it again.
    await assert.rejects(
      walk(store, 0, async () => files),
      /timed out/,
    );
    await walk(store, 0, async () => files);
    assert.deepEqual(reads.filter((r) => r === "2002.parquet").length, 2);
  });

  it("reads a year again after its write fails", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    await seed(store);
    let reads = 0;
    const counting = async (path: string) => {
      const file = await readObservationFile(path);
      // Create the directory after the read so only the write fails.
      if (path.endsWith("2004.parquet") && ++reads === 1) mkdirSync(path);
      return file;
    };
    const files = seriesFiles(dirOf(store), counting);
    await assert.rejects(walk(store, 0, async () => files));
    rmSync(join(dirOf(store), "2004.parquet"), { recursive: true });
    await files.get(2004);
    assert.equal(reads, 2);
  });

  it("keeps every stored value of a keepsStored source, such as a day it fetched nothing for", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const [from, to] = [Date.UTC(2000, 6, 1), Date.UTC(2000, 7, 1)];
    const missing = Date.UTC(2000, 6, 25);
    const hours = (level: number, skip?: number) =>
      [...Array((to - from) / HOUR).keys()]
        .map((h) => from + h * HOUR)
        .filter((t) => Math.floor(t / 86_400_000) * 86_400_000 !== skip)
        .map((time) => ({
          time,
          level: level + 0.3 * Math.sin(((time - from) / HOUR / 12.42) * 2 * Math.PI),
          flag: Flag.preliminary,
        }));
    const path = seriesPath(store, "levels", "coops", "8000001", 2000);
    await writeObservations(path, hours(1), "STND");
    const partial = {
      metadata: { id: "coops" },
      keepsStored: true,
      observations: async () => hours(2, missing),
    } as unknown as Source;
    await backfillYear(
      partial,
      station,
      "levels",
      new Date(from),
      new Date(to),
      epoch,
      seriesFiles(dirOf(store), readObservationFile),
      new Map(),
    );
    const rows = await readObservations(path);
    assert.equal(rows.length, (to - from) / HOUR);
    const onMissing = rows.filter((r) => r.time >= missing && r.time < missing + 86_400_000);
    assert.equal(onMissing.length, 24);
    assert.ok(onMissing.every((r) => r.level < 1.5));
    assert.ok(rows.filter((r) => r.time < missing).every((r) => r.level > 1.5));
  });

  it("drops stored levels outside the span, even where a keepsStored source fetches nothing", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const [from, to] = [Date.UTC(2000, 6, 1), Date.UTC(2000, 7, 1)];
    const hours = [...Array((to - from) / HOUR).keys()].map((h) => ({
      time: from + h * HOUR,
      level: 1 + 0.3 * Math.sin((h / 12.42) * 2 * Math.PI),
      flag: Flag.good,
    }));
    const path = seriesPath(store, "levels", "coops", "8000001", 2000);
    // AWG's fill, at an hour the fetch below doesn't bring again.
    const fill = { time: from + 5 * HOUR, level: 999999.06, flag: Flag.bad };
    await writeObservations(
      path,
      hours.map((r, i) => (i === 5 ? fill : r)),
      "STND",
    );
    const keeping = {
      metadata: { id: "coops" },
      keepsStored: true,
      observations: async () => hours.filter((_, i) => i !== 5),
    } as unknown as Source;
    await backfillYear(
      keeping,
      station,
      "levels",
      new Date(from),
      new Date(to),
      epoch,
      seriesFiles(dirOf(store), readObservationFile),
      new Map(),
    );
    const rows = await readObservations(path);
    assert.equal(rows.length, hours.length - 1);
    assert.ok(!rows.some((r) => r.time === fill.time));
  });

  describe("levels outside the span", () => {
    const [from, to] = [Date.UTC(2000, 6, 1), Date.UTC(2000, 7, 1)];
    const hours = [...Array((to - from) / HOUR).keys()].map((h) => ({
      time: from + h * HOUR,
      level: 1 + 0.3 * Math.sin((h / 12.42) * 2 * Math.PI),
      flag: Flag.good,
    }));
    const serving = (rows: Observation[]) =>
      withinSpan({
        metadata: { id: "coops" },
        observations: async () => rows,
      } as unknown as Source);
    const run = async (store: string, rows: Observation[], report: YearReport) =>
      backfillYear(
        serving(rows),
        station,
        "levels",
        new Date(from),
        new Date(to),
        epoch,
        seriesFiles(dirOf(store), readObservationFile),
        new Map(),
        report,
      );
    const fresh = (): YearReport => ({ dropped: new Dropped(), allOutOfSpan: false });
    const path = (store: string) => seriesPath(store, "levels", "coops", "8000001", 2000);

    it("counts the levels a fetch leaves out and why, beside the rows it writes", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const report = fresh();
      const sent = hours.map((r, i) => (i % 100 === 7 ? { ...r, level: -9999 } : r));
      await run(store, sent, report);
      assert.equal(report.dropped.count, sent.filter((r) => r.level === -9999).length);
      assert.deepEqual([report.dropped.below, report.dropped.above], [report.dropped.count, 0]);
      assert.equal(report.allOutOfSpan, false);
      assert.match(
        report.dropped.describe(),
        /levels outside −500 to 9,000 m \(\d+ below; −9,999 ×\d+\)/,
      );
      assert.equal(
        (await readObservations(path(store))).length,
        hours.length - report.dropped.count,
      );
    });

    it("writes a year of nothing but fill as rows flagged bad, not as an empty year", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const report = fresh();
      const fill = hours.map((r) => ({ ...r, level: -9999 }));
      assert.equal(await run(store, fill, report), hours.length);
      assert.equal(report.allOutOfSpan, true);
      assert.equal(report.dropped.count, hours.length);
      const rows = await readObservations(path(store));
      assert.equal(rows.length, hours.length);
      assert.ok(rows.every((r) => r.level === -9999 && r.flag === Flag.bad));
      // The year has a file, so `--skip-written` and `missing_years` see it as written.
      assert.ok((await listYears(dirOf(store))).has(2000));
      // Run again over the file it wrote: nothing changes, and the stored fill isn't counted twice.
      const again = fresh();
      assert.equal(await run(store, fill, again), undefined);
      assert.equal(again.dropped.count, hours.length);
      assert.equal(again.allOutOfSpan, false);
    });

    it("keeps the source's own flag on the rows it writes as bad, and no row for text that isn't a level", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const fill = hours.map((r) => ({ ...r, level: 999999.06, flag: Flag.good }));
      await run(store, fill, fresh());
      const rows = await readObservations(path(store));
      assert.ok(rows.every((r) => r.flag === Flag.bad && r.source_flag === Flag.good));
      // A second run over the file it wrote finds nothing to change, though 999,999.06 doesn't fit a FLOAT.
      assert.equal(await run(store, fill, fresh()), undefined);

      const other = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const report = fresh();
      assert.equal(
        await run(
          other,
          hours.map((r) => ({ ...r, level: Number.NaN })),
          report,
        ),
        "empty",
      );
      assert.equal(report.dropped.nan, hours.length);
      assert.ok(!(await listYears(dirOf(other))).has(2000));
    });

    it("bounds a station by its levels, not by a year of fill", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await run(
        store,
        hours.map((r) => ({ ...r, level: -9999 })),
        fresh(),
      );
      const file = path(store);
      assert.equal((await readTimeBounds([{ file, window: [-Infinity, Infinity] }])).size, 0);
      assert.equal((await readYearFiles(dirOf(store), [2000])).get(2000)!.usable, 0);
    });

    it("counts the fetch's levels outside the span by month, on either side, and none of a fetch of nothing", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const report = fresh();
      const sent = hours.map((r, i) =>
        i % 100 === 7
          ? { ...r, level: -9999 }
          : i === 50
            ? { ...r, level: 1e40 }
            : i === 51
              ? { ...r, level: Number.NaN }
              : r,
      );
      await run(store, sent, report);
      // July, the month fetched; not a number is on neither side.
      assert.deepEqual(
        report.months,
        new Map([[6, [sent.filter((r) => r.level === -9999).length, 1]]]),
      );
      // A year of fill is counted as it's written.
      const fill = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const all = fresh();
      await run(
        fill,
        hours.map((r) => ({ ...r, level: -9999 })),
        all,
      );
      assert.deepEqual(all.months, new Map([[6, [hours.length, 0]]]));
      // As is a fetch of fill into a file whose levels stay.
      const kept = fresh();
      assert.equal(
        await run(
          store,
          hours.map((r) => ({ ...r, level: 99999 })),
          kept,
        ),
        "empty",
      );
      assert.deepEqual(kept.months, new Map([[6, [0, hours.length]]]));
      const empty = fresh();
      await run(store, [], empty);
      assert.equal(empty.months, undefined);
    });

    it("still calls a fetch of nothing empty", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      const report = fresh();
      assert.equal(await run(store, [], report), "empty");
      assert.equal(report.dropped.count, 0);
    });

    it("keeps the levels a file holds when the source now sends only fill", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await writeObservations(path(store), hours, "STND");
      const report = fresh();
      assert.equal(
        await run(
          store,
          hours.map((r) => ({ ...r, level: 999999.06 })),
          report,
        ),
        "empty",
      );
      assert.equal(report.dropped.count, hours.length);
      assert.equal((await readObservations(path(store))).length, hours.length);
    });

    it("replaces a year of fill with the levels the source then sends, counting the fill it drops", async () => {
      const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
      await run(
        store,
        hours.map((r) => ({ ...r, level: -9999 })),
        fresh(),
      );
      const report = fresh();
      await run(store, hours, report);
      assert.equal(report.allOutOfSpan, false);
      assert.equal(report.dropped.count, hours.length);
      const rows = await readObservations(path(store));
      assert.ok(rows.every((r) => r.level > -2));
    });
  });

  it("reads each target's extremes once, for their datum and rows", async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-backfill-")), "store");
    const dir = seriesDir(store, "extremes", "coops", "8000001");
    let reads = 0;
    const read = readerOf("extremes");
    const files = seriesFiles(dir, (path: string) => (reads++, read(path)));
    const extremes = {
      metadata: { id: "coops" },
      extremes: async (_: Station, from: Date) => [
        { time: from.getTime(), level: 1.5, type: "high", flag: Flag.good },
      ],
    } as unknown as Source;
    for (const year of [2000, 2001])
      await backfillYear(
        extremes,
        { ...station, products: ["extremes"] },
        "extremes",
        new Date(Date.UTC(year, 0, 1)),
        new Date(Date.UTC(year + 1, 0, 1)),
        epoch,
        files,
        new Map(),
      );
    assert.equal(reads, 2);
  });
});

describe("monthCounts", () => {
  const year = 2026;
  const at = (month: number, day = 1) => Date.UTC(year, month, day);
  const everything: [number, number] = [-Infinity, Infinity];
  const rows = [
    { time: at(0, 5), level: -9999 },
    { time: at(0, 6), level: 1e6 },
    { time: at(2, 20), level: -9999 },
    { time: at(5, 2), level: -9999 },
    // Outside the fetch's range, as a source that answers more than it's asked for may send.
    { time: Date.UTC(2025, 11, 31), level: -9999 },
  ];
  // A level kept on the 10th of every month.
  const kept = Array.from({ length: 12 }, (_, m) => at(m, 10));
  const whole = Date.UTC(year + 1, 0, 1);
  const later = Date.UTC(2027, 5, 1);

  it("counts each month a whole year's fetch reaches, on each side", () => {
    const months = monthCounts(rows, kept, year, at(0), whole, later, everything);
    assert.equal(months.size, 12);
    assert.deepEqual(months.get(0), [1, 1]);
    assert.deepEqual(months.get(2), [1, 0]);
    assert.deepEqual(months.get(5), [1, 0]);
    assert.deepEqual(months.get(11), [0, 0]);
  });

  it("leaves alone a month the fetch got no level in", () => {
    // Kept levels in January and March only; June's comes from the fill alone.
    const months = monthCounts(rows, [at(0, 10), at(2, 10)], year, at(0), whole, later, everything);
    assert.deepEqual([...months.keys()], [0, 2, 5]);
    assert.deepEqual(monthCounts([], [], year, at(0), whole, later, everything), new Map());
  });

  it("counts a time sent twice once", () => {
    const twice = [...rows, { time: at(0, 5), level: -9999 }, { time: at(0, 5), level: -9999 }];
    assert.deepEqual(
      monthCounts(twice, kept, year, at(0), whole, later, everything).get(0),
      [1, 1],
    );
  });

  it("leaves alone the months a fetch from a month's start doesn't reach", () => {
    // The monthly refetch from the earliest preliminary value's month, March.
    const months = monthCounts(rows, kept, year, at(2), whole, Date.UTC(2027, 0, 5), everything);
    assert.deepEqual([...months.keys()], [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    assert.deepEqual(months.get(2), [1, 0]);
  });

  it("blanks a month it reaches only part of", () => {
    const months = monthCounts(
      rows,
      kept,
      year,
      at(2, 5),
      at(5, 15),
      Date.UTC(2027, 0, 5),
      everything,
    );
    assert.deepEqual(
      [...months],
      [
        [2, null],
        [3, [0, 0]],
        [4, [0, 0]],
        [5, null],
      ],
    );
  });

  it("counts the present month whole so far, and leaves the months after it", () => {
    const months = monthCounts(rows, kept, year, at(0), whole, at(5, 15), everything);
    assert.deepEqual([...months.keys()], [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(months.get(5), [1, 0]);
  });

  it("leaves the present month uncounted where it has found none so far", () => {
    // May is over and counts none; June has run to the 15th with nothing outside the span.
    const months = monthCounts(rows, kept, year, at(4), whole, at(6, 15), everything);
    assert.deepEqual(months.get(4), [0, 0]);
    assert.deepEqual(months.get(5), [1, 0]);
    assert.equal(months.get(6), null);
    // A whole-month fetch after it ends counts it, over the null.
    const after = monthCounts(rows, kept, year, at(6), at(7), at(7, 2), everything);
    assert.deepEqual(after.get(6), [0, 0]);
    assert.deepEqual(withMonths(withMonths(undefined, months), after).below_span?.[6], 0);
    // An epoch that ended earlier in the present month has its part of it whole.
    const ended = monthCounts(rows, kept, year, at(6), whole, at(6, 15), [-Infinity, at(6, 12)]);
    assert.deepEqual(ended.get(6), [0, 0]);
  });

  it("counts nothing after the present, though the fetch's range runs on", () => {
    // A level stamped in the future, such as a forecast a source sends with its record.
    const ahead = [...rows, { time: at(5, 20), level: -9999 }, { time: at(6, 2), level: -9999 }];
    const months = monthCounts(
      ahead,
      [...kept, at(6, 3)],
      year,
      at(0),
      whole,
      at(5, 15),
      everything,
    );
    assert.deepEqual(months.get(5), [1, 0]);
    assert.equal(months.has(6), false);
  });

  it("counts a month an epoch starts in whole from the epoch's start", () => {
    const months = monthCounts(rows, kept, year, at(2, 15), whole, Date.UTC(2027, 0, 5), [
      at(2, 15),
      Infinity,
    ]);
    assert.deepEqual(months.get(2), [1, 0]);
    // The months before the epoch hold none of its levels.
    assert.deepEqual(months.get(0), null);
    assert.deepEqual(months.get(1), null);
    // The epoch before, cut off at the same instant.
    const before = monthCounts(rows, kept, year, at(0), at(2, 15), Date.UTC(2027, 0, 5), [
      -Infinity,
      at(2, 15),
    ]);
    assert.deepEqual(
      [...before],
      [
        [0, [1, 1]],
        [1, [0, 0]],
        [2, [0, 0]],
        ...Array.from({ length: 9 }, (_, i) => [i + 3, null]),
      ],
    );
  });
});

describe("requalify script", () => {
  const run = (store: string, args: string[]) =>
    spawnSync(process.execPath, ["scripts/ingest.ts", "requalify", "coops", ...args], {
      encoding: "utf8",
      env: { ...process.env, STILLWELL_STORE: store },
    });

  const seed = async () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-requalify-")), "store");
    await writeStationList(stationListPath(store, "coops"), [
      coopsStation("2000", "active"),
      coopsStation("2001", "active"),
      coopsStation("2002", "inactive"),
    ]);
    // 2002 has no year in range, so isn't taken; 2001's 2024 is in range only
    // because the last run left it from 2024.
    await writeYears(store, "coops", [
      { id: "coops/2000", epoch: 1, year: 2026 },
      { id: "coops/2001", epoch: 1, year: 2024 },
      { id: "coops/2002", epoch: 1, year: 2010 },
    ]);
    const left = requalifyLeftPath(store, "coops");
    await writeJsonArray(left, [{ id: "coops/2001", start: 2024, end: 2025 }]);
    return { store, left };
  };

  it("keeps a requalification worker's station marked when a write throws after COPY", async () => {
    const { store } = await seed();
    const path = seriesPath(store, "levels", "coops", "2001", 2024);
    await writeObservations(
      path,
      [{ time: Date.UTC(2024, 0, 1), level: 1, flag: Flag.good }],
      "STND",
    );
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "./test/fixtures/fail-year-stats.ts",
        "scripts/ingest.ts",
        "requalify",
        "coops",
        "2001",
        "2024",
        "2025",
      ],
      { encoding: "utf8", env: { ...process.env, STILLWELL_STORE: store } },
    );
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout + result.stderr, /failed after year COPY/);
    assert.equal((await readObservations(path))[0]!.source_flag, Flag.good);
    assert.ok((await readYears(store, "coops"))!.has("coops/2001 null null"));
  });

  it("takes the stations with a year in range, the last budgeted run's left first", async () => {
    const { store, left } = await seed();
    // Without source_flag, so a requalify of the year fills it in.
    const saved = seriesPath(store, "levels", "coops", "2001", 2024);
    await writeObservations(
      saved,
      [{ time: Date.UTC(2024, 0, 1), level: 1, flag: Flag.good }],
      "STND",
    );
    const { status, stdout, stderr } = run(store, ["all", "2026", "2027", "--budget", "5"]);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^\| 2 \|/m);
    // 2001 over the year it was saved with, outside the run's.
    assert.ok((await readObservations(saved)).every((r) => r.source_flag === Flag.good));
    // Done within the budget, so none is left for the next.
    assert.deepEqual(await readJsonArray(left), []);
  });

  it("keeps a saved station the inventory has no row in range for", async () => {
    const { store, left } = await seed();
    await writeJsonArray(left, [{ id: "coops/2002", start: 2024, end: 2025 }]);
    const { status, stderr } = run(store, ["all", "2026", "2027", "--budget", "0"]);
    assert.equal(status, 0, stderr);
    assert.deepEqual(await readJsonArray(left), [
      { id: "coops/2002", start: 2024, end: 2027 },
      { id: "coops/2000", start: 2026, end: 2027 },
    ]);
  });

  it("saves every station it doesn't start, each from its own first year", async () => {
    const { store, left } = await seed();
    const { status, stdout, stderr } = run(store, ["all", "2026", "2027", "--budget", "0"]);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /2 stations not started, for the next run/);
    assert.deepEqual(await readJsonArray(left), [
      // Each over its own years and the run's.
      { id: "coops/2001", start: 2024, end: 2027 },
      { id: "coops/2000", start: 2026, end: 2027 },
    ]);
  });

  it("fails a station whose neighboring year can't be read, and exits", async () => {
    const { store } = await seed();
    const path = (year: number) => seriesPath(store, "levels", "coops", "2000", year);
    // Big enough that the other two reads are still running when the unreadable one fails.
    const year = (y: number) =>
      Array.from({ length: 100_000 }, (_, i) => ({
        time: Date.UTC(y, 0, 1) + i * 60_000,
        level: Math.sin(i / 100),
        flag: Flag.good,
      }));
    await writeObservations(path(2025), year(2025), "STND");
    await writeObservations(path(2026), year(2026), "STND");
    writeFileSync(path(2027), "not parquet");
    const { status, stdout, stderr } = run(store, ["coops/2000", "2026", "2027"]);
    assert.equal(status, 1, stderr);
    assert.match(stdout, /coops\/2000: /);
    // The neighboring year failed before any write, so no file needs a reread.
    assert.equal((await readYears(store, "coops"))!.has("coops/2000 null null"), false);
  });

  it("takes every listed station without a budget", async () => {
    const { store } = await seed();
    const { status, stdout, stderr } = run(store, ["all", "2026", "2027"]);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^\| 3 \|/m);
  });

  it("resumes only a whole, unsharded run, with a budget it can read", () => {
    const store = join(mkdtempSync(join(tmpdir(), "stillwell-requalify-")), "store");
    assert.match(run(store, ["all", "2026", "2027", "--budget="]).stderr, /--budget must be/);
    assert.match(run(store, ["2000", "2026", "2027", "--budget", "5"]).stderr, /--budget resumes/);
    assert.match(
      run(store, ["all", "2026", "2027", "--budget", "5", "--shard", "1/2"]).stderr,
      /--budget resumes/,
    );
  });
});
