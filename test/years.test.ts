import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  checkFile,
  readRows,
  readYearStats,
  writeObservations,
  writeRecent,
  writeRows,
} from "../src/store/parquet.ts";
import { FILES } from "../src/store/files.ts";
import { recentDayPath, seriesPath, yearsPath } from "../src/store/paths.ts";
import { compactRecent } from "../src/store/recent.ts";
import {
  commitYears,
  dropYears,
  fileKey,
  markYears,
  outOfSpan,
  readYears,
  reconcileYears,
  spanFiles,
  usableShares,
  withMonths,
  writeYears,
} from "../src/store/years.ts";
import { Flag, type StoredStation, type Observation, type Source } from "../src/schema.ts";

const HOUR = 3_600_000;
const T = Date.UTC(2024, 0, 1);

function store(): string {
  return mkdtempSync(join(tmpdir(), "stillwell-years-"));
}

const rows = (n: number, flag: Flag = Flag.good): Observation[] =>
  // Two values an hour, so `hours` is half the values.
  Array.from({ length: n }, (_, i) => ({ time: T + i * 30 * 60_000, level: i / 10, flag }));

/** A source's rows as a reader sees them, without the version and the counts of levels outside the span. */
async function years(root: string): Promise<unknown[]> {
  return (await readRows(yearsPath(root, "test"))).map(
    ({ version: _, path: __, below_span: ___, above_span: ____, ...r }) => r,
  );
}

/** A source's rows as `readYears` gives them. */
async function inventory(root: string) {
  return [...((await readYears(root, "test"))?.values() ?? [])];
}

describe("year stats", () => {
  it("are the same from a write as from a read of the file", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const written = await writeObservations(
      file,
      [...rows(4), { time: T + 3 * HOUR, level: 1, flag: Flag.suspect, source_flag: Flag.good }],
      "NAP",
    );
    assert.deepEqual(written, (await readYearStats([file])).get(file));
    assert.deepEqual([written.hours, written.flags], [3, [4, 0, 0, 1, 0]]);
    // A changed flag changes the version; the same rows written again don't.
    const same = await writeObservations(
      file,
      [...rows(4), { time: T + 3 * HOUR, level: 1, flag: Flag.suspect, source_flag: Flag.good }],
      "NAP",
    );
    const flagged = await writeObservations(file, rows(5), "NAP");
    // A repeated row doesn't cancel out.
    const [first] = rows(1);
    const repeated = await writeObservations(file, [first!, first!, ...rows(4).slice(1)], "NAP");
    assert.notEqual(
      repeated.version,
      (await writeObservations(file, rows(4).slice(1), "NAP")).version,
    );
    assert.equal(same.version, written.version);
    assert.notEqual(flagged.version, written.version);
  });

  it("read a station whose ID holds a glob character alone", async () => {
    const root = store();
    const files = ["a*", "ab"].map((id) => seriesPath(root, "levels", "test", id, 2024));
    await writeObservations(files[0]!, rows(2), "NAP");
    await writeObservations(files[1]!, rows(6), "NAP");
    const stats = await readYearStats(files);
    assert.deepEqual(
      files.map((f) => stats.get(f)?.flags[0]),
      [2, 6],
    );
  });
});

describe("fileKey", () => {
  it("names a file's station, epoch and year", () => {
    assert.deepEqual(fileKey("test", "s3://store/test/a%2Fb/levels/1/2024.parquet"), {
      id: "test/a/b",
      epoch: 1,
      year: 2024,
    });
    assert.equal(fileKey("test", "/x/test/100%/levels/1/2024.parquet"), null);
    assert.deepEqual(fileKey("test", "/x/test/a/levels/2/2024.parquet"), {
      id: "test/a",
      epoch: 2,
      year: 2024,
    });
  });
});

describe("the source's years", () => {
  it("give each station's share of values not flagged suspect or bad", async () => {
    const root = store();
    assert.deepEqual(usableShares(await inventory(root)), new Map());
    await writeObservations(
      seriesPath(root, "levels", "test", "a", 2023),
      [...rows(1), ...rows(1, Flag.interpolated), ...rows(1, Flag.preliminary)].map((o, i) => ({
        ...o,
        time: T + i * HOUR,
      })),
      "NAP",
    );
    await writeObservations(
      seriesPath(root, "levels", "test", "a", 2024),
      rows(1, Flag.suspect),
      "NAP",
    );
    await writeObservations(
      seriesPath(root, "levels", "test", "b", 2024),
      rows(2, Flag.bad),
      "NAP",
    );
    await reconcileYears(root, "test", { start: true });
    assert.deepEqual(
      usableShares(await inventory(root)),
      new Map([
        ["test/a", 0.75],
        ["test/b", 0],
      ]),
    );
    // A station being written has no share until its rows are current.
    await markYears(root, "test", ["test/b"]);
    assert.deepEqual(usableShares(await inventory(root)), new Map([["test/a", 0.75]]));
  });

  it("are built by a rebuild, and left alone by other runs until then", async () => {
    const root = store();
    await writeObservations(seriesPath(root, "levels", "test", "a", 2023), rows(2), "NAP");
    await writeObservations(seriesPath(root, "levels", "test", "a", 2024, 2), rows(4), "MSL");
    assert.equal(await reconcileYears(root, "test"), null);
    assert.deepEqual(await markYears(root, "test", ["test/a"]), []);
    await commitYears(root, "test", ["test/a"], new Map());
    assert.deepEqual(await readRows(yearsPath(root, "test")), []);

    assert.equal((await reconcileYears(root, "test", { start: true }))?.read, 2);
    assert.deepEqual(await years(root), [
      {
        id: "test/a",
        epoch: 1,
        year: 2023,
        hours: 1,
        good: 2,
        interpolated: 0,
        preliminary: 0,
        suspect: 0,
        bad: 0,
      },
      {
        id: "test/a",
        epoch: 2,
        year: 2024,
        hours: 2,
        good: 4,
        interpolated: 0,
        preliminary: 0,
        suspect: 0,
        bad: 0,
      },
    ]);
    // Each row names its file's path, which a reader builds no other way.
    assert.deepEqual(
      (await readRows(yearsPath(root, "test"))).map((r) => r.path),
      ["test/a/levels/1/2023.parquet", "test/a/levels/2/2024.parquet"],
    );
    // Nothing changed, so nothing is read again, unless asked to.
    assert.equal((await reconcileYears(root, "test"))?.read, 0);
    assert.equal((await reconcileYears(root, "test", { rebuild: true }))?.read, 2);
    // A listing that finds nothing isn't taken for a store emptied.
    rmSync(join(root, "test", "a"), { recursive: true });
    await assert.rejects(reconcileYears(root, "test"), /no test files listed/);
  });

  it("keep the inventory when a transient read failure interrupts a rebuild", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const stats = await writeObservations(file, rows(2), "NAP");
    const row = {
      id: "test/a",
      epoch: 1,
      year: 2024,
      ...stats,
      ...withMonths(undefined, new Map([[0, [1, 2]]])),
    };
    await writeYears(root, "test", [row]);
    await assert.rejects(
      reconcileYears(root, "test", {
        rebuild: true,
        time: async (step, work) => {
          if (step === "reconcile: read years") throw new Error("timed out");
          return work();
        },
      }),
      /timed out/,
    );
    assert.deepEqual(await inventory(root), [row]);
  });

  it("mark a station while a run writes it, and a later run reads what a stopped one left", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const a2023 = seriesPath(root, "levels", "test", "a", 2023);
    const b2023 = seriesPath(root, "levels", "test", "b", 2023);
    await commitYears(
      root,
      "test",
      [],
      new Map([[b2023, await writeObservations(b2023, rows(2), "NAP")]]),
    );

    await markYears(root, "test", ["test/a"]);
    const none = {
      hours: null,
      good: null,
      interpolated: null,
      preliminary: null,
      suspect: null,
      bad: null,
    };
    const zeros = { interpolated: 0, preliminary: 0, suspect: 0, bad: 0 };
    assert.deepEqual(
      (await readRows(yearsPath(root, "test"))).map((r) => r.path),
      [null, "test/b/levels/1/2023.parquet"],
    );
    assert.deepEqual(await years(root), [
      { id: "test/a", epoch: null, year: null, ...none },
      { id: "test/b", epoch: 1, year: 2023, hours: 1, good: 2, ...zeros },
    ]);
    // The run stops after writing a's file, before setting its row. A later
    // run writes a's 2024 and leaves the stopped run's mark for the reconcile.
    await writeObservations(a2023, rows(4), "NAP");
    const a2024 = seriesPath(root, "levels", "test", "a", 2024);
    const later = await markYears(root, "test", ["test/a"]);
    assert.deepEqual(later, []);
    await commitYears(
      root,
      "test",
      later,
      new Map([[a2024, await writeObservations(a2024, rows(1), "NAP")]]),
    );
    rmSync(b2023);
    assert.equal((await reconcileYears(root, "test"))?.read, 2);
    assert.deepEqual(
      (await years(root)).map((r) => [(r as { year: number }).year, (r as { good: number }).good]),
      [
        [2023, 4],
        [2024, 1],
      ],
    );
    rmSync(a2024);
    await reconcileYears(root, "test");
    assert.deepEqual(
      (await years(root)).map((r) => (r as { id: string }).id),
      ["test/a"],
    );

    const stats = await writeObservations(a2023, rows(6), "NAP");
    const marked = await markYears(root, "test", ["test/a"]);
    assert.deepEqual(marked, ["test/a"]);
    await commitYears(root, "test", marked, new Map([[a2023, stats]]));
    const [row] = await readRows(yearsPath(root, "test"));
    assert.deepEqual([row!.epoch, row!.good, row!.version], [1, 6, stats.version]);

    assert.deepEqual(await dropYears(root, "test", (id) => id === "test/a"), ["test/a"]);
    assert.deepEqual(await readRows(yearsPath(root, "test")), []);
  });

  it("leave out a station `keep` refuses, and read again the ones in `reread`", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const a = seriesPath(root, "levels", "test", "a", 2023);
    await writeObservations(seriesPath(root, "levels", "test", "w", 2023), rows(2), "NAP");
    await commitYears(root, "test", [], new Map([[a, await writeObservations(a, rows(2), "NAP")]]));
    await reconcileYears(root, "test", { keep: (id) => id !== "test/w" });
    assert.deepEqual(
      (await years(root)).map((r) => (r as { id: string }).id),
      ["test/a"],
    );
    // Rewritten without its row set, as when a batch can't be marked.
    await writeObservations(a, rows(3), "NAP");
    assert.equal(
      (await reconcileYears(root, "test", { keep: (id) => id !== "test/w", reread: ["test/a"] }))
        ?.read,
      1,
    );
    const [row] = await readRows(yearsPath(root, "test"));
    assert.equal(row!.good, 3);
  });

  it("read at most `limit` files, and resume from the marks left", async () => {
    const root = store();
    await writeYears(root, "test", []);
    for (const year of [2020, 2021, 2022])
      await writeObservations(seriesPath(root, "levels", "test", "a", year), rows(2), "NAP");
    assert.equal((await reconcileYears(root, "test", { limit: 2 }))?.read, 2);
    const left = (await years(root)).map((r) => (r as { year: number | null }).year);
    // The station isn't finished, so it stays marked.
    assert.deepEqual(left.toSorted(), [2020, 2021, null].toSorted());
    assert.equal((await reconcileYears(root, "test"))?.read, 3);
    assert.deepEqual(
      (await years(root)).map((r) => (r as { year: number }).year),
      [2020, 2021, 2022],
    );
  });

  it("finish a station's files before another's, whatever the listing's order", async () => {
    const root = store();
    await writeYears(root, "test", []);
    await writeObservations(seriesPath(root, "levels", "test", "a", 2020), rows(1), "NAP");
    await writeObservations(seriesPath(root, "levels", "test", "a", 2021, 2), rows(1), "NAP");
    await writeObservations(seriesPath(root, "levels", "test", "b", 2020), rows(1), "NAP");
    await reconcileYears(root, "test", { limit: 2 });
    assert.deepEqual(
      (await years(root)).map((r) => [
        (r as { id: string }).id,
        (r as { year: number | null }).year,
      ]),
      [
        ["test/a", 2020],
        ["test/a", 2021],
        ["test/b", null],
      ],
    );
  });

  it("give a file with no rows a row of zeros, as its write does", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const file = seriesPath(root, "levels", "test", "a", 2020);
    const written = await writeObservations(file, [], "NAP");
    await reconcileYears(root, "test");
    const [row] = await readRows(yearsPath(root, "test"));
    assert.deepEqual([row!.hours, row!.good, row!.version], [0, 0, written.version]);
  });

  it("read a store named by a relative path", async () => {
    const root = store();
    const cwd = process.cwd();
    process.chdir(root);
    try {
      await writeObservations(seriesPath("data", "levels", "test", "a", 2020), rows(2), "NAP");
      assert.deepEqual(await reconcileYears("data", "test", { start: true }), {
        read: 1,
        failed: [],
      });
    } finally {
      process.chdir(cwd);
    }
  });

  it("go on past a file that can't be read, keeping its station marked", async () => {
    const root = store();
    await writeYears(root, "test", []);
    await writeObservations(seriesPath(root, "levels", "test", "a", 2020), rows(2), "NAP");
    const bad = seriesPath(root, "levels", "test", "b", 2020);
    await writeObservations(bad, rows(2), "NAP");
    writeFileSync(bad, "not parquet");
    assert.deepEqual(await reconcileYears(root, "test"), { read: 1, failed: [bad] });
    assert.deepEqual(
      (await years(root)).map((r) => [(r as { id: string }).id, (r as { year: number }).year]),
      [
        ["test/a", 2020],
        ["test/b", null],
      ],
    );
  });

  it("finishes a marked file within a one-file budget when the listing normalizes its path", async () => {
    const root = store() + "/";
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const stats = await writeObservations(file, rows(2), "NAP");
    await reconcileYears(root, "test", { start: true });
    await markYears(root, "test", ["test/a"]);
    assert.deepEqual(await reconcileYears(root, "test", { limit: 1 }), { read: 1, failed: [] });
    assert.deepEqual(await inventory(root), [{ id: "test/a", epoch: 1, year: 2024, ...stats }]);
  });

  it("reread a marked file omitted by a partial listing without losing its fetch counts", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const counts = withMonths(undefined, new Map([[0, [3, 1]]]));
    const row = { id: "test/a", epoch: 1, year: 2024, ...counts };
    const before = await writeObservations(file, rows(2), "NAP");
    await writeYears(root, "test", [{ ...row, ...before }]);
    await markYears(root, "test", ["test/a"]);
    const after = await writeObservations(file, rows(4), "NAP");
    await writeObservations(seriesPath(root, "levels", "test", "b", 2024), rows(2), "NAP");
    const phases: string[] = [];
    await reconcileYears(root, "test", {
      time: async (step, work) => {
        phases.push(step);
        const result = await work();
        if (step === "reconcile: list files" && Array.isArray(result))
          result.splice(result.indexOf(file), 1);
        return result;
      },
    });
    assert.deepEqual((await readYears(root, "test"))?.get("test/a 1 2024"), { ...row, ...after });
    assert.ok(phases.includes("reconcile: check missing"));
    assert.equal((await readYears(root, "test"))?.has("test/a null null"), false);
  });

  it("preserve a marked file's fetch counts when the first reread fails", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const counts = withMonths(undefined, new Map([[0, [3, 1]]]));
    const row = { id: "test/a", epoch: 1, year: 2024, ...counts };
    const before = await writeObservations(file, rows(2), "NAP");
    await writeYears(root, "test", [{ ...row, ...before }]);
    await markYears(root, "test", ["test/a"]);
    writeFileSync(file, "not parquet");
    assert.deepEqual(await reconcileYears(root, "test"), { read: 0, failed: [file] });
    assert.ok((await inventory(root)).some((r) => r.id === row.id && r.year === null));
    const after = await writeObservations(file, rows(4, Flag.suspect), "NAP");
    assert.deepEqual(await reconcileYears(root, "test"), { read: 1, failed: [] });
    assert.deepEqual(await inventory(root), [{ ...row, ...after }]);
  });

  it("count UTC hours before 1970 as after it", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 1969);
    // 22:30 and 22:59:59 share an hour, and 23:00 is the next; truncating toward 1970 would join all three.
    const end = Date.UTC(1970, 0, 1);
    const times = [-1.5 * HOUR, -HOUR - 1000, -HOUR].map((t) => end + t);
    const stats = await writeObservations(
      file,
      times.map((time) => ({ time, level: 0, flag: Flag.good })),
      "NAP",
    );
    assert.equal(stats.hours, 2);
  });

  it("follow the files compaction folds", async () => {
    const root = store();
    // Marked by a run that stopped partway, so the reconcile reads its file again.
    await writeYears(root, "test", [{ id: "test/a", epoch: null, year: null }]);
    const a = {
      id: "test/a",
      source: "test",
      source_id: "a",
      datum: "NAP",
      products: ["levels"],
      status: "active",
      live: true,
      epochs: [{ id: 1, datum: "NAP", since: null, until: null, state: "open" }],
    } as unknown as StoredStation;
    const start = Date.UTC(2026, 10, 4);
    await writeRecent(recentDayPath(root, "test", "2026-11-04"), [
      [{ time: start + HOUR, level: 1, flag: Flag.good, station: a.id, epoch: 1 }],
    ]);
    const summary = await compactRecent({
      source: { metadata: { id: "test" } } as Source,
      stations: [a],
      storeFor: () => root,
      start,
      end: start + 24 * HOUR,
    });
    assert.deepEqual(summary.failed, []);
    assert.deepEqual(
      Object.keys(summary.seconds!).filter((p) => p.startsWith("reconcile")),
      [
        "reconcile: read years",
        "reconcile: list files",
        "reconcile: read files",
        "reconcile: write years",
      ],
    );
    const stats = (await readYearStats([seriesPath(root, "levels", "test", "a", 2026)]))
      .values()
      .next().value!;
    const [row] = await readRows(yearsPath(root, "test"));
    assert.deepEqual([row!.year, row!.hours, row!.version], [2026, 1, stats.version]);
  });
});

describe("levels outside the span", () => {
  const a = {
    id: "test/a",
    source: "test",
    source_id: "a",
    datum: "NAP",
    products: ["levels"],
    status: "active",
    live: true,
    epochs: [{ id: 1, datum: "NAP", since: null, until: null, state: "open" }],
  } as unknown as StoredStation;
  const start = Date.UTC(2026, 10, 4);
  const blank = (months: Record<number, number | null>) =>
    Array.from({ length: 12 }, (_, m) => (m in months ? months[m]! : null));
  const counts = async (root: string) => {
    const [row] = await inventory(root);
    return [row!.below_span, row!.above_span];
  };

  it("go on a fetched file's row, stay through rewrites from stored rows, and are replaced by a refetch", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const file = seriesPath(root, "levels", "test", "a", 2026);
    const stats = await writeObservations(file, rows(4), "NAP");
    // A fetch of January and February, with three levels below the span and one above in January.
    await commitYears(
      root,
      "test",
      [],
      new Map([[file, stats]]),
      new Map([
        [
          file,
          new Map<number, [number, number] | null>([
            [0, [3, 1]],
            [1, [0, 0]],
          ]),
        ],
      ]),
    );
    assert.deepEqual(await counts(root), [blank({ 0: 3, 1: 0 }), blank({ 0: 1, 1: 0 })]);

    // Requalify's commit: the file rewritten from its stored rows, which hold none of them.
    await commitYears(
      root,
      "test",
      [],
      new Map([[file, await writeObservations(file, rows(5), "NAP")]]),
    );
    assert.deepEqual(await counts(root), [blank({ 0: 3, 1: 0 }), blank({ 0: 1, 1: 0 })]);

    // Compaction folds a day in, and its reconcile reads again a station a stopped run left marked.
    await markYears(root, "test", ["test/a"]);
    await writeRecent(recentDayPath(root, "test", "2026-11-04"), [
      [{ time: start + HOUR, level: 1, flag: Flag.good, station: a.id, epoch: 1 }],
    ]);
    const summary = await compactRecent({
      source: { metadata: { id: "test" } } as Source,
      stations: [a],
      storeFor: () => root,
      start,
      end: start + 24 * HOUR,
    });
    assert.deepEqual(summary.failed, []);
    assert.equal((await inventory(root))[0]!.flags![0], 6);
    assert.deepEqual(await counts(root), [blank({ 0: 3, 1: 0 }), blank({ 0: 1, 1: 0 })]);
    // As does a rebuild.
    await reconcileYears(root, "test", { rebuild: true });
    assert.deepEqual(await counts(root), [blank({ 0: 3, 1: 0 }), blank({ 0: 1, 1: 0 })]);

    // A refetch of January replaces its counts rather than adding to them, and blanks
    // February, which it reached only part of; the file needn't change for that.
    await commitYears(
      root,
      "test",
      [],
      new Map(),
      new Map([
        [
          file,
          new Map<number, [number, number] | null>([
            [0, [2, 0]],
            [1, null],
          ]),
        ],
      ]),
    );
    assert.deepEqual(await counts(root), [blank({ 0: 2 }), blank({ 0: 0 })]);
    assert.deepEqual(
      outOfSpan(await inventory(root)),
      new Map([["test/a", { below: 2, above: 0, years: [2026] }]]),
    );
    assert.deepEqual(await checkFile(yearsPath(root, "test"), FILES.inventory), []);
  });

  it("keep the mark on a pending file and take later counts before its first version", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const file = seriesPath(root, "levels", "test", "a", 2024);
    const stats = await writeObservations(file, rows(2), "NAP");
    const marked = await markYears(root, "test", ["test/a"]);
    await commitYears(
      root,
      "test",
      marked,
      new Map([[file, null]]),
      new Map([[file, new Map([[0, [2, 1]]])]]),
    );
    await commitYears(root, "test", [], new Map(), new Map([[file, new Map([[0, [1, 0]]])]]));
    assert.ok((await readYears(root, "test"))!.has("test/a null null"));
    await reconcileYears(root, "test");
    assert.deepEqual(await inventory(root), [
      {
        id: "test/a",
        epoch: 1,
        year: 2024,
        ...stats,
        below_span: blank({ 0: 1 }),
        above_span: blank({ 0: 0 }),
      },
    ]);
  });

  it("are none for a file no fetch has counted, and zero for one counted with none", async () => {
    const root = store();
    await writeYears(root, "test", []);
    const [counted, uncounted] = ["a", "b"].map((id) =>
      seriesPath(root, "levels", "test", id, 2026),
    );
    await commitYears(
      root,
      "test",
      [],
      new Map([
        [counted!, await writeObservations(counted!, rows(2), "NAP")],
        [uncounted!, await writeObservations(uncounted!, rows(2), "NAP")],
      ]),
      new Map([[counted!, new Map<number, [number, number] | null>([[3, [0, 0]]])]]),
    );
    const [a, b] = await inventory(root);
    assert.deepEqual([a!.below_span, a!.above_span], [blank({ 3: 0 }), blank({ 3: 0 })]);
    assert.deepEqual([b!.below_span, b!.above_span], [undefined, undefined]);
    assert.deepEqual(
      (await readRows(yearsPath(root, "test"))).map((r) => r.below_span === null),
      [false, true],
    );
    // A fetched year with no file has no row to count on.
    const none = seriesPath(root, "levels", "test", "c", 2026);
    await commitYears(root, "test", [], new Map(), new Map([[none, new Map([[0, [5, 0]]])]]));
    assert.equal((await inventory(root)).length, 2);
    assert.deepEqual(outOfSpan(await inventory(root)), new Map());
  });

  it("are none in an inventory written before they were kept, which still matches its definition", async () => {
    const root = store();
    const file = seriesPath(root, "levels", "test", "a", 2026);
    const stats = await writeObservations(file, rows(2), "NAP");
    const old = FILES.inventory.columns.filter(
      (c) => !["below_span", "above_span"].includes(c.name),
    );
    await writeRows(
      yearsPath(root, "test"),
      [
        {
          id: "test/a",
          epoch: 1,
          year: 2026,
          path: "test/a/levels/1/2026.parquet",
          hours: stats.hours,
          good: 2,
          interpolated: 0,
          preliminary: 0,
          suspect: 0,
          bad: 0,
          version: stats.version,
        },
      ],
      Object.fromEntries(old.map((c) => [c.name, c.type])),
      "id",
    );
    assert.deepEqual(await checkFile(yearsPath(root, "test"), FILES.inventory), []);
    const [row] = await inventory(root);
    assert.deepEqual(
      [row!.below_span, row!.above_span, row!.version],
      [undefined, undefined, stats.version],
    );
    // The next write adds the columns, still not counted.
    await commitYears(root, "test", [], new Map([[file, stats]]));
    assert.deepEqual(
      (await readRows(yearsPath(root, "test"))).map((r) => [r.below_span, r.above_span]),
      [[null, null]],
    );
    // And a fetch counts it.
    await commitYears(root, "test", [], new Map(), new Map([[file, new Map([[0, [0, 4]]])]]));
    assert.deepEqual(
      outOfSpan(await inventory(root)),
      new Map([["test/a", { below: 0, above: 4, years: [2026] }]]),
    );
  });

  it("add up over a station's epochs and years, leaving out marks and counted months of none", () => {
    const row = (
      id: string,
      epoch: number | null,
      year: number | null,
      below: (number | null)[] | null,
      above: (number | null)[] | null,
    ) => ({
      id,
      epoch,
      year,
      below_span: below,
      above_span: above,
    });
    assert.deepEqual(
      outOfSpan([
        row("test/a", null, null, null, null),
        row("test/a", 1, 2009, blank({ 0: 5, 1: null }), blank({ 0: 1 })),
        row("test/a", 2, 2004, blank({ 11: 2 }), blank({})),
        row("test/a", 2, 2005, blank({ 0: 0 }), blank({ 0: 0 })),
        row("test/b", 1, 2010, null, null),
        row("test/c", 1, 2010, blank({ 0: 0 }), blank({ 0: 0 })),
      ]),
      new Map([["test/a", { below: 7, above: 1, years: [2004, 2009] }]]),
    );
    // Only the months that reach into each file's epoch, and none of a file without one.
    const split = Date.UTC(2009, 5, 15);
    assert.deepEqual(
      outOfSpan(
        [
          row("test/a", 1, 2009, blank({ 0: 5, 5: 2, 6: 9 }), blank({ 11: 1 })),
          row("test/a", 2, 2009, blank({ 5: 1, 6: 3 }), blank({})),
          row("test/a", 3, 2010, blank({ 0: 4 }), blank({})),
        ],
        (_, epoch) => (epoch === 1 ? [-Infinity, split] : epoch === 2 ? [split, Infinity] : null),
      ),
      new Map([["test/a", { below: 11, above: 0, years: [2009] }]]),
    );
    assert.deepEqual(withMonths(undefined, new Map([[2, [1, 0]]])), {
      below_span: blank({ 2: 1 }),
      above_span: blank({ 2: 0 }),
    });
  });

  it("are given with each station's files, their epochs' windows and rejections, and none for one being written", () => {
    const row = (id: string, epoch: number | null, year: number | null, counted = true) => ({
      id,
      epoch,
      year,
      ...(counted ? { below_span: blank({ 0: 0 }), above_span: blank({ 0: 0 }) } : {}),
    });
    const files = spanFiles(
      [
        row("test/a", 1, 2009),
        // An epoch with no window, such as a held one, counts nowhere for now.
        row("test/a", 2, 2009),
        // A rejected epoch's file keeps its own span.
        row("test/a", 3, 2009),
        row("test/b", 1, 2010, false),
        // Marked as being written, so its rows may be out of date.
        row("test/c", 1, 2010),
        row("test/c", null, null),
        // Not one of the stations asked for.
        row("test/gone", 1, 2010),
      ],
      ["test/a", "test/b", "test/c", "test/d"],
      (id, epoch) => ({
        window: epoch === 2 ? null : id === "test/a" ? [0, 1] : [-Infinity, Infinity],
        rejected: epoch === 3,
      }),
    );
    assert.deepEqual(
      files,
      new Map([
        [
          "test/a",
          [
            {
              year: 2009,
              window: [0, 1],
              rejected: false,
              below_span: blank({ 0: 0 }),
              above_span: blank({ 0: 0 }),
            },
            {
              year: 2009,
              window: null,
              rejected: false,
              below_span: blank({ 0: 0 }),
              above_span: blank({ 0: 0 }),
            },
            {
              year: 2009,
              window: [0, 1],
              rejected: true,
              below_span: blank({ 0: 0 }),
              above_span: blank({ 0: 0 }),
            },
          ],
        ],
        [
          "test/b",
          [
            {
              year: 2010,
              window: [-Infinity, Infinity],
              rejected: false,
              below_span: null,
              above_span: null,
            },
          ],
        ],
        ["test/d", []],
      ]),
    );
  });
});
