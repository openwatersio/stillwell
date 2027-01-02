import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { backfillYear, seriesFiles } from "../src/backfill.ts";
import {
  Blocked,
  fetchText,
  PastDeadline,
  setDeadline,
  setTransport,
  sleep,
  within,
  HttpError,
} from "../src/http.ts";
import { compactDaily } from "../src/store/daily.ts";
import { formatSummary } from "../src/store/recent.ts";
import {
  accepts,
  asStored,
  decide,
  dropHeld,
  InvalidRecord,
  heldDigest,
  heldKey,
  heldTimes,
  holdsAround,
  readExplained,
  readHeld,
  runsOf,
  type HeldKind,
  type HeldRow,
} from "../src/store/explain.ts";
import {
  readObservationFile,
  readObservations,
  writeObservations,
  writeRecent,
  type StationObservation,
} from "../src/store/parquet.ts";
import {
  explainedPath,
  heldPath,
  recentDayPath,
  seriesDir,
  seriesPath,
} from "../src/store/paths.ts";
import {
  Flag,
  type Epoch,
  type Observation,
  type Source,
  type StoredStation,
} from "../src/schema.ts";
import { verify } from "../src/verify.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

afterEach(() => {
  setTransport(fetchText);
  setDeadline(Infinity);
});

const at = (time: number, level: number, flag: Flag = Flag.preliminary): Observation => ({
  time,
  level,
  flag,
});

const row = (time: number, kind: HeldKind, exported: number, year?: number): HeldRow => ({
  time,
  kind,
  export: { level: exported, flag: Flag.preliminary },
  ...(year !== undefined && { year: { level: year, flag: Flag.preliminary } }),
});

function epoch(id: number, extra: Partial<Epoch> = {}): Epoch {
  return {
    id,
    datum: "NAP",
    since: null,
    until: null,
    seen: null,
    reference: null,
    reference_since: null,
    datums: {},
    to_current: 0,
    state: "open",
    ...extra,
  };
}

function station(id: string, extra: Partial<StoredStation> = {}): StoredStation {
  return {
    epochs: [epoch(1)],
    id: `test/${id}`,
    source: "test",
    source_id: id,
    datum: "NAP",
    products: ["levels"],
    status: "active",
    live: true,
    interval_s: 3600,
    kind: "coastal",
    commercial_use: true,
    ...extra,
  } as StoredStation;
}

/** A source that serves each station's readings within the span asked, and records each ask. */
function source(
  answers: Record<string, Observation[] | Error>,
  extra: Partial<Source> = {},
): Source & { asked: [string, string, string][] } {
  const asked: [string, string, string][] = [];
  return {
    asked,
    metadata: { id: "test" } as Source["metadata"],
    stations: async () => [],
    observations: async (s, from, to) => {
      asked.push([s.id, from.toISOString(), to.toISOString()]);
      const answer = answers[s.id] ?? [];
      if (answer instanceof Error) throw answer;
      return answer.filter((r) => r.time >= from.getTime() && r.time < to.getTime());
    },
    ...extra,
  };
}

const store = () => mkdtempSync(join(tmpdir(), "stillwell-explain-"));

async function writeDays(root: string, rows: StationObservation[]): Promise<void> {
  const days = Map.groupBy(rows, (r) => new Date(r.time).toISOString().slice(0, 10));
  for (const [day, of] of days) await writeRecent(recentDayPath(root, "test", day), [of]);
}

/** A nightly compaction whose window ends `after` days past `day`. */
const compact = (root: string, stations: StoredStation[], day: number, after = 40) =>
  compactDaily({
    source: source({}),
    stations,
    store: root,
    start: day + (after - 1) * DAY,
    end: day + after * DAY,
    unattended: true,
  });

describe("heldDigest", () => {
  const rows = [row(2, "difference", 1, 4), row(1, "gap", 1)];

  it("is the same for the same rows in any order", () => {
    assert.equal(heldDigest(rows), heldDigest([...rows].reverse()));
  });

  it("changes with any time, kind, export value or year value", () => {
    const base = heldDigest(rows);
    for (const changed of [
      [row(3, "difference", 1, 4), rows[1]!],
      [row(2, "gap", 1), rows[1]!],
      [row(2, "difference", 2, 4), rows[1]!],
      [row(2, "difference", 1, 5), rows[1]!],
      [{ ...rows[0]!, year: { level: 4, flag: Flag.good } }, rows[1]!],
    ])
      assert.notEqual(heldDigest(changed), base);
  });
});

describe("runsOf", () => {
  it("names the held times among the export's, and refuses an export that no longer has them alone", () => {
    const times = [1, 2, 3, 4, 5, 6];
    const held = new Map<number, HeldKind>([
      [2, "gap"],
      [3, "gap"],
      [4, "difference"],
      [6, "gap"],
    ]);
    const runs = runsOf(times, held);
    assert.deepEqual(runs, [
      [2, 3, "gap", 2],
      [4, 4, "difference", 1],
      [6, 6, "gap", 1],
    ]);
    assert.deepEqual(heldTimes(runs, times), held);
    // A time added inside a run, and a held time gone.
    assert.equal(heldTimes(runs, [1, 2, 2.5, 3, 4, 5, 6]), null);
    assert.equal(heldTimes(runs, [1, 2, 3, 5, 6]), null);
  });
});

describe("accepts", () => {
  const record = {
    export: "v",
    digest: "d",
    outcome: "explained" as const,
    at: "2026-12-01T00:00:00.000Z",
  };
  const now = Date.parse(record.at);

  it("takes only an explained record of the same export and rows, made within 14 days", () => {
    assert.ok(accepts(record, "v", "d", now + 13 * DAY));
    assert.ok(!accepts(record, "v", "d", now + 14 * DAY));
    assert.ok(!accepts(record, "w", "d", now));
    assert.ok(!accepts(record, "v", "e", now));
    assert.ok(!accepts({ ...record, outcome: "none" }, "v", "d", now));
    assert.ok(!accepts(undefined, "v", "d", now));
    // A record from a clock ahead of this one is no evidence yet.
    assert.ok(!accepts(record, "v", "d", now - 1));
  });
});

describe("decide", () => {
  const t = Date.UTC(2026, 2, 10, 12);

  it("explains a difference only by the year file's value at that time", () => {
    const diff = [row(t, "difference", 1, 4)];
    assert.equal(decide(diff, [at(t, 4)], {}), "explained");
    assert.equal(decide(diff, [at(t, 1)], {}), "export");
    assert.equal(decide(diff, [at(t, 2)], {}), "third");
    assert.equal(decide(diff, [at(t, 4, Flag.good)], {}), "third");
    assert.equal(decide(diff, [at(t + HOUR, 4)], {}), "none");
    assert.equal(decide(diff, [], {}), "none");
  });

  it("explains a gap the source serves readings around in its month, but not one it can't show", () => {
    const gap = [row(t, "gap", 1)];
    const around = [at(t - HOUR, 1), at(t + HOUR, 1)];
    assert.equal(decide(gap, around, {}), "explained");
    assert.equal(decide(gap, [...around, at(t, 1)], {}), "export");
    assert.equal(decide(gap, [...around, at(t, 2)], {}), "third");
    // An answer that stops before the time, or holds nothing in its month.
    assert.equal(decide(gap, [at(t - HOUR, 1)], {}), "none");
    assert.equal(decide(gap, [at(t - 30 * DAY, 1), at(t + 30 * DAY, 1)], {}), "none");
    assert.equal(decide(gap, [], {}), "none");
    // A stretch the source doesn't serve around the time, in a month it serves
    // otherwise, can't show it withdrew this reading.
    const month = Date.UTC(2026, 2, 1);
    assert.equal(decide(gap, [at(month, 1), at(t + HOUR, 1)], {}), "none");
    assert.equal(decide(gap, [at(t - DAY, 1), at(t + DAY, 1)], {}), "explained");
    assert.equal(decide(gap, [at(t - DAY - 1, 1), at(t + HOUR, 1)], {}), "none");
    // A source that never withdraws a reading leaves the stored months as they are.
    assert.equal(decide(gap, around, { keepsStored: true }), "none");
    // Nor a time no refetch would ask for.
    assert.equal(decide(gap, around, { covered: (time) => time !== t }), "none");
  });

  it("reads the readings around a gap at a year's edge from the month asked with it", () => {
    const newYear = Date.UTC(2026, 0, 1);
    const gap = [row(newYear, "gap", 1)];
    const january = [at(newYear + HOUR, 1)];
    assert.equal(decide(gap, january, {}), "none");
    assert.equal(decide(gap, january, { reach: [at(newYear - HOUR, 1)] }), "explained");
  });

  it("judges two readings at one time by the first, which backfill would keep", () => {
    const diff = [row(t, "difference", 1, 2)];
    assert.equal(decide(diff, asStored([at(t, 1), at(t, 2)]), {}), "export");
    assert.equal(decide(diff, asStored([at(t, 2), at(t, 1)]), {}), "explained");
  });

  it("takes the worst outcome of a day's times", () => {
    const rows = [row(t, "difference", 1, 4), row(t + HOUR, "difference", 1, 4)];
    assert.equal(decide(rows, [at(t, 4), at(t + HOUR, 4)], {}), "explained");
    assert.equal(decide(rows, [at(t, 4), at(t + HOUR, 1)], {}), "export");
    assert.equal(decide(rows, [at(t, 2), at(t + HOUR, 1)], {}), "export");
    assert.equal(decide(rows, [at(t, 2)], {}), "third");
  });

  it("compares the answer as the store holds it, the source's flag beside QC's", () => {
    const qc = {
      ...row(t, "difference", 1),
      year: { level: 0.704100004529953, flag: Flag.preliminary },
    };
    // The year file reads back the FLOAT of the level to 0.1 mm.
    const [stored] = asStored([at(t, 0.704088)]);
    assert.equal(stored!.source_flag, Flag.preliminary);
    assert.equal(
      decide([{ ...qc, year: { level: stored!.level, flag: Flag.preliminary } }], [stored!], {}),
      "explained",
    );
    assert.equal(decide([qc], [stored!], {}), "third");
  });
});

describe("holdsAround", () => {
  const t = Date.UTC(2026, 10, 14);
  const rows = [row(t, "gap", 1)];
  const answer = [at(t - HOUR, 1), at(t + HOUR, 1)];
  const file = { from: t - 30 * DAY, to: t + 30 * DAY };

  it("takes a file that reaches past the held row and holds what the year file has around it", () => {
    assert.ok(holdsAround(file, rows, [t - HOUR, t + HOUR], answer));
    // A reading the file lacks more than a day from every held row says nothing about them.
    assert.ok(holdsAround(file, rows, [t - DAY - 1, t - HOUR, t + HOUR, t + DAY + 1], answer));
  });

  it("refuses a file that starts or ends within a day of a held row it lacks", () => {
    for (const reach of [
      { from: t + 1 },
      { from: t - DAY + 1 },
      { to: t - 1 },
      { to: t + DAY - 1 },
    ])
      assert.ok(!holdsAround({ ...file, ...reach }, rows, [], answer));
    assert.ok(holdsAround({ from: t - DAY, to: t + DAY }, rows, [], answer));
    // A reading it has needs no reach.
    assert.ok(holdsAround({ from: t, to: t }, rows, [], [at(t, 1)]));
  });

  it("refuses a file that lacks a reading the year file has within a day of a held row", () => {
    for (const lacking of [t - DAY, t - 2 * HOUR, t + 2 * HOUR, t + DAY])
      assert.ok(!holdsAround(file, rows, [lacking, t - HOUR, t + HOUR].sort(), answer));
  });

  it("refuses a file that lacks the reading at a held difference", () => {
    assert.ok(!holdsAround(file, [row(t, "difference", 1, 2)], [t - HOUR, t, t + HOUR], answer));
  });

  it("takes a file's word for a row it has a reading for, whatever it lacks nearby", () => {
    const served = [...answer, at(t, 1)];
    assert.ok(holdsAround(file, rows, [t - 2 * HOUR], served));
    // But not for the row beside it that the file lacks.
    const both = [...rows, row(t + 2 * HOUR, "gap", 1)];
    assert.ok(!holdsAround(file, both, [t - 2 * HOUR], served));
  });

  it("refuses a file's word for a gap within a day of New Year, which another year file is beside", () => {
    const newYear = Date.UTC(2027, 0, 1);
    const reach = { from: newYear - 30 * DAY, to: newYear + 30 * DAY };
    for (const [time, held] of [
      [newYear - DAY - 1, true],
      [newYear - DAY, false],
      [newYear, false],
      [newYear + DAY - 1, false],
      [newYear + DAY, true],
    ] as const)
      assert.equal(holdsAround(reach, [row(time, "gap", 1)], [], []), held);
    // One it has a reading for needs no other.
    assert.ok(holdsAround(reach, [row(newYear, "gap", 1)], [], [at(newYear, 1)]));
  });

  it("checks around every row the file lacks, not only the first and last", () => {
    const days = [0, 5, 10].map((d) => row(t + d * DAY, "gap", 1));
    assert.ok(!holdsAround(file, days, [t + 5 * DAY + HOUR], answer));
    assert.ok(holdsAround(file, days, [t + 3 * DAY], answer));
  });
});

describe("held.json and explained.json", () => {
  it("refuse a malformed file, and read an absent one as empty", async () => {
    const root = store();
    assert.deepEqual(await readHeld(root, "test"), {});
    assert.deepEqual(await readExplained(root, "test"), {});
    const digest = "a".repeat(64);
    const entry = {
      station: "test/a",
      epoch: 1,
      year: 2026,
      export: "v",
      digest,
      runs: [[1, 2, "gap", 2]],
    };
    const write = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value));
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(root, "test", ".state"), { recursive: true });
    write(heldPath(root, "test"), {
      "2026-01-01": {
        checked: "2026-02-01T00:00:00.000Z",
        stations: { [heldKey("test/a", 1)]: entry },
      },
    });
    assert.equal(Object.keys(await readHeld(root, "test")).length, 1);
    for (const bad of [
      { "2026-13-01": { checked: "2026-02-01T00:00:00.000Z", stations: {} } },
      { "2026-01-01": { stations: {} } },
      { "2026-01-01": { checked: "x", stations: { "test/a 2": entry } } },
      { "2026-01-01": { checked: "2026-02-01T00:00:00.000Z", stations: { "test/a 2": entry } } },
      {
        "2026-01-01": {
          checked: "2026-02-01T00:00:00.000Z",
          stations: { "test/a 1": { ...entry, runs: [[2, 1, "gap", 1]] } },
        },
      },
      {
        "2026-01-01": {
          checked: "2026-02-01T00:00:00.000Z",
          stations: { "test/a 1": { ...entry, digest: "x" } },
        },
      },
    ]) {
      write(heldPath(root, "test"), bad);
      await assert.rejects(readHeld(root, "test"), InvalidRecord);
    }
    for (const text of ["null", "[]", '{"2026-1-05": {}}']) {
      writeFileSync(heldPath(root, "test"), text);
      await assert.rejects(readHeld(root, "test"), InvalidRecord, text);
      writeFileSync(explainedPath(root, "test"), text);
      await assert.rejects(readExplained(root, "test"), InvalidRecord, text);
    }
    write(explainedPath(root, "test"), {
      "2026-01-01": {
        "test/a 1": { export: "v", digest, outcome: "maybe", at: "2026-02-01T00:00:00.000Z" },
      },
    });
    await assert.rejects(readExplained(root, "test"), /Invalid explanation/);
    // A time its writers wouldn't give, one that rolls over into another date included.
    for (const time of ["2099-02-31T00:00:00.000Z", "2026-02-01T00:00:00Z", "2026-02-01"]) {
      write(explainedPath(root, "test"), {
        "2026-01-01": { "test/a 1": { export: "v", digest, outcome: "explained", at: time } },
      });
      await assert.rejects(readExplained(root, "test"), InvalidRecord, time);
    }
    writeFileSync(explainedPath(root, "test"), "{");
    await assert.rejects(readExplained(root, "test"), InvalidRecord);
  });

  it("starts an invalid file over when dropping a withheld station", async () => {
    const root = store();
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(root, "test", ".state"), { recursive: true });
    writeFileSync(heldPath(root, "test"), "[]");
    writeFileSync(explainedPath(root, "test"), "{");
    assert.deepEqual(await dropHeld(root, "test", () => true), []);
    assert.deepEqual(await readHeld(root, "test"), {});
    assert.deepEqual(await readExplained(root, "test"), {});
  });

  it("drop a withheld station's rows and records, keeping the rest", async () => {
    const root = store();
    const digest = "a".repeat(64);
    const entry = (id: string) => ({
      station: id,
      epoch: 1,
      year: 2026,
      export: "v",
      digest,
      runs: [[1, 1, "gap", 1]],
    });
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(root, "test", ".state"), { recursive: true });
    writeFileSync(
      heldPath(root, "test"),
      JSON.stringify({
        "2026-01-01": {
          checked: "2026-02-01T00:00:00.000Z",
          stations: { "test/a 1": entry("test/a"), "test/b 1": entry("test/b") },
        },
        "2026-01-02": {
          checked: "2026-02-01T00:00:00.000Z",
          stations: { "test/a 1": entry("test/a") },
        },
      }),
    );
    const record = { export: "v", digest, outcome: "explained", at: "2026-02-01T00:00:00.000Z" };
    writeFileSync(
      explainedPath(root, "test"),
      JSON.stringify({ "2026-01-01": { "test/a 1": record, "test/b 1": record } }),
    );
    assert.deepEqual(await dropHeld(root, "test", (id) => id === "test/a"), ["test/a"]);
    const held = await readHeld(root, "test");
    assert.deepEqual(Object.keys(held), ["2026-01-01"]);
    assert.deepEqual(Object.keys(held["2026-01-01"]!.stations), ["test/b 1"]);
    assert.deepEqual(Object.keys((await readExplained(root, "test"))["2026-01-01"]!), ["test/b 1"]);
    assert.deepEqual(await dropHeld(root, "test", (id) => id === "test/a"), []);
  });
});

describe("compaction with verify", () => {
  const day = Date.UTC(2026, 2, 10);
  const name = "2026-03-10";
  const yearFile = (root: string) => seriesPath(root, "levels", "test", "a", 2026);

  /** A store whose year file holds 4 where the export holds 1, and lacks the export's 01:00. */
  async function held(root: string) {
    const a = station("a");
    // QC marked the stored value suspect; the source's own flag stays preliminary.
    await writeObservations(
      yearFile(root),
      [{ ...at(day, 4, Flag.suspect), source_flag: Flag.preliminary }, at(day + 2 * HOUR, 1)],
      "NAP",
    );
    await writeDays(
      root,
      [day, day + HOUR, day + 2 * HOUR].map((t) => ({ ...at(t, 1), station: a.id, epoch: 1 })),
    );
    return a;
  }

  it("holds the rows and lists them, then stops holding them once the source explains them, and retires the day", async () => {
    const root = store();
    const a = await held(root);
    const first = await compact(root, [a], day);
    assert.match(first.failed.join(" "), /differs from the export/);
    assert.match(first.failed.join(" "), /gap/);
    const listed = await readHeld(root, "test");
    const entry = listed[name]!.stations[heldKey(a.id, 1)]!;
    assert.deepEqual(entry.runs, [
      [day, day, "difference", 1],
      [day + HOUR, day + HOUR, "gap", 1],
    ]);
    // The source serves the stored value, and nothing at 01:00 between readings.
    const answers = { [a.id]: [at(day - HOUR, 2), at(day, 4), at(day + 2 * HOUR, 1)] };
    await verify({ source: source(answers), stations: [a], store: root });
    const record = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
    assert.equal(record.outcome, "explained");
    assert.equal(record.digest, entry.digest);
    const next = await compact(root, [a], day);
    assert.deepEqual(next.failed, []);
    assert.ok(!existsSync(recentDayPath(root, "test", name)));
    assert.deepEqual(await readHeld(root, "test"), {});
    // The year file keeps what the source serves.
    assert.deepEqual(
      (await readObservations(yearFile(root))).map((r) => [r.time, r.level]),
      [
        [day, 4],
        [day + 2 * HOUR, 1],
      ],
    );
  });

  it("keeps holding a day the source doesn't explain, saying what it serves", async () => {
    for (const [answer, outcome] of [
      [[at(day - HOUR, 1), at(day, 1), at(day + 2 * HOUR, 1)], "export"],
      [[at(day - HOUR, 1), at(day, 3), at(day + 2 * HOUR, 1)], "third"],
      [[at(day, 4)], "none"],
      [[], "none"],
    ] as const) {
      const root = store();
      const a = await held(root);
      await compact(root, [a], day);
      await verify({ source: source({ [a.id]: [...answer] }), stations: [a], store: root });
      assert.equal((await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome, outcome);
      assert.notDeepEqual((await compact(root, [a], day)).failed, []);
      assert.ok(existsSync(recentDayPath(root, "test", name)));
    }
  });

  it("accepts the rows before the cutoff, keeping the day in the window without a receipt", async () => {
    const root = store();
    const a = await held(root);
    // Before the cutoff, the difference only warns; the gap, in a day without a receipt, holds it.
    assert.match((await compact(root, [a], day, 10)).failed.join(" "), /differs/);
    const answers = { [a.id]: [at(day - HOUR, 2), at(day, 4), at(day + 2 * HOUR, 1)] };
    await verify({ source: source(answers), stations: [a], store: root });
    const next = await compact(root, [a], day, 10);
    assert.deepEqual(next.failed, []);
    assert.ok(existsSync(recentDayPath(root, "test", name)));
    const folds = JSON.parse(readFileSync(join(root, "test", ".state", "folds.json"), "utf8"));
    assert.equal(folds.folded?.[name], undefined);
    // Still listed, so the record keeps covering the rows until the day retires.
    assert.ok((await readHeld(root, "test"))[name]);
    assert.deepEqual((await compact(root, [a], day)).failed, []);
    assert.ok(!existsSync(recentDayPath(root, "test", name)));
  });

  /** A store whose year file holds 4 where the export holds 1, with no gap. */
  async function revised(root: string) {
    const a = station("a");
    await writeObservations(yearFile(root), [at(day, 4), at(day + HOUR, 1)], "NAP");
    await writeDays(
      root,
      [day, day + HOUR].map((t) => ({ ...at(t, 1), station: a.id, epoch: 1 })),
    );
    return a;
  }

  it("warns of a difference before the cutoff, until verify finds the source serving another reading", async () => {
    for (const [answer, outcome] of [
      [at(day, 1), "export"],
      [at(day, 3), "third"],
    ] as const) {
      const root = store();
      const a = await revised(root);
      const first = await compact(root, [a], day, 10);
      assert.deepEqual(first.failed, []);
      assert.match(first.warned?.join(" ") ?? "", /2026-03-10: held until .*differs/);
      assert.ok((await readHeld(root, "test"))[name]?.stations[heldKey(a.id, 1)]);
      await verify({ source: source({ [a.id]: [answer] }), stations: [a], store: root });
      assert.equal((await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome, outcome);
      assert.match((await compact(root, [a], day, 10)).failed.join(" "), /differs/, outcome);
      assert.ok(existsSync(recentDayPath(root, "test", name)));
    }
  });

  it("keeps warning of a difference verify can't judge, and fails once the day expires", async () => {
    const root = store();
    const a = await revised(root);
    await compact(root, [a], day, 10);
    await verify({ source: source({}), stations: [a], store: root });
    assert.equal((await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome, "none");
    assert.deepEqual((await compact(root, [a], day, 10)).failed, []);
    assert.match((await compact(root, [a], day)).failed.join(" "), /differs/);
  });

  it("fails a difference before the cutoff at a source verify can't ask", async () => {
    const root = store();
    const a = await revised(root);
    const summary = await compactDaily({
      source: { ...source({}), observations: undefined },
      stations: [a],
      store: root,
      start: day + 9 * DAY,
      end: day + 10 * DAY,
      unattended: true,
    });
    assert.match(summary.failed.join(" "), /differs/);
  });

  it("keeps a finding of another reading through a failed refresh, so the day still fails", async () => {
    const root = store();
    const a = await revised(root);
    await compact(root, [a], day, 10);
    await verify({ source: source({ [a.id]: [at(day, 3)] }), stations: [a], store: root });
    const first = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
    assert.equal(first.outcome, "third");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const failed = await verify({
      source: source({ [a.id]: new Error("HTTP 503") }),
      stations: [a],
      store: root,
      now: Date.parse(first.at) + HOUR,
    });
    assert.match(failed.warned?.join(" ") ?? "", /1 refresh failed/);
    const kept = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
    assert.equal(kept.outcome, "third");
    assert.ok(kept.at > first.at);
    // The finding stands, so the run doesn't fail on it.
    assert.deepEqual(failed.failed, []);
    assert.match((await compact(root, [a], day, 10)).failed.join(" "), /differs/);
  });

  it("fails a difference before the cutoff at a station verify skips", async () => {
    const root = store();
    const a = await revised(root);
    const summary = await compactDaily({
      source: source({}, { backfillHold: () => "paused" }),
      stations: [a],
      store: root,
      start: day + 9 * DAY,
      end: day + 10 * DAY,
      unattended: true,
    });
    assert.match(summary.failed.join(" "), /differs/);
  });

  it("fails a verify run in which no station's request succeeded", async () => {
    const root = store();
    const a = await revised(root);
    await compact(root, [a], day, 10);
    const summary = await verify({
      source: source({ [a.id]: new Error("HTTP 403") }),
      stations: [a],
      store: root,
    });
    assert.deepEqual(summary.failed, ["verify test: no station's request succeeded"]);
  });

  it("voids a record when either file changes at a held time", async () => {
    const root = store();
    const a = await held(root);
    await compact(root, [a], day);
    const answers = { [a.id]: [at(day - HOUR, 2), at(day, 4), at(day + 2 * HOUR, 1)] };
    await verify({ source: source(answers), stations: [a], store: root });
    // A write to the year file at another time leaves the record standing.
    await writeObservations(
      yearFile(root),
      [
        { ...at(day, 4, Flag.suspect), source_flag: Flag.preliminary },
        at(day + 2 * HOUR, 1),
        at(day + 5 * DAY, 9),
      ],
      "NAP",
    );
    // At a held time, it doesn't.
    const changed = store();
    const b = await held(changed);
    await compact(changed, [b], day);
    await verify({ source: source(answers), stations: [b], store: changed });
    await writeObservations(yearFile(changed), [at(day, 5), at(day + 2 * HOUR, 1)], "NAP");
    assert.match((await compact(changed, [b], day)).failed.join(" "), /differs/);
    assert.deepEqual((await compact(root, [a], day)).failed, []);
  });

  it("warns of an unreadable explained.json and accepts nothing", async () => {
    const root = store();
    const a = await held(root);
    await compact(root, [a], day);
    writeFileSync(explainedPath(root, "test"), "{");
    const next = await compact(root, [a], day);
    assert.notDeepEqual(next.failed, []);
    assert.match(next.warned?.join(" ") ?? "", /explained/);
  });
});

describe("compaction's held.json", () => {
  it("writes an invalid list again from the run's holds", async () => {
    const root = store();
    const day = Date.UTC(2026, 2, 10);
    const a = station("a");
    await writeObservations(seriesPath(root, "levels", "test", "a", 2026), [at(day, 4)], "NAP");
    await writeDays(root, [{ ...at(day, 1), station: a.id, epoch: 1 }]);
    await compact(root, [a], day);
    const listed = await readHeld(root, "test");
    writeFileSync(heldPath(root, "test"), "[]");
    const next = await compact(root, [a], day);
    assert.match(next.warned?.join(" ") ?? "", /Invalid held.*written again/);
    assert.deepEqual(
      Object.keys((await readHeld(root, "test"))["2026-03-10"]!.stations),
      Object.keys(listed["2026-03-10"]!.stations),
    );
  });
});

describe("verify", () => {
  const day = Date.UTC(2026, 2, 10);
  const name = "2026-03-10";

  /** Each station's year file lacks the reading at `time` its export has; one daily file holds them all. */
  async function gaps(root: string, stations: StoredStation[], time = day) {
    for (const s of stations)
      await writeObservations(
        seriesPath(root, "levels", "test", s.source_id, new Date(time).getUTCFullYear()),
        [at(time + HOUR, 1)],
        "NAP",
      );
    await writeDays(
      root,
      stations.flatMap((s) => [
        { ...at(time, 1), station: s.id, epoch: 1 },
        { ...at(time + HOUR, 1), station: s.id, epoch: 1 },
      ]),
    );
  }
  const gap = (root: string, a: StoredStation, time = day) => gaps(root, [a], time);

  it("asks the epoch's span of the year, and the month before for a gap on New Year's Day", async () => {
    const root = store();
    const newYear = Date.UTC(2026, 0, 1);
    const a = station("a", {
      epochs: [epoch(1, { since: "2025-06-01T00:00:00Z" })],
    });
    await gap(root, a, newYear);
    await compact(root, [a], newYear);
    const s = source({ [a.id]: [at(newYear - HOUR, 1), at(newYear + HOUR, 1)] });
    await verify({ source: s, stations: [a], store: root });
    assert.deepEqual(s.asked, [
      [a.id, "2026-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
      [a.id, "2025-12-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
    ]);
    assert.equal(
      (await readExplained(root, "test"))["2026-01-01"]![heldKey(a.id, 1)]!.outcome,
      "explained",
    );
  });

  it("asks an epoch opened mid-year from its start, and says nothing of a closed epoch's rows", async () => {
    const root = store();
    const since = "2026-03-01T00:00:00Z";
    const a = station("a", {
      epochs: [epoch(1, { state: "closed", until: since }), epoch(2, { since })],
    });
    // Each epoch has a gap on its day.
    for (const [e, time] of [
      [1, Date.UTC(2026, 1, 10)],
      [2, day],
    ] as const) {
      await writeObservations(
        seriesPath(root, "levels", "test", "a", 2026, e),
        [at(time + HOUR, 1)],
        "NAP",
      );
      await writeDays(root, [
        { ...at(time, 1), station: a.id, epoch: e },
        { ...at(time + HOUR, 1), station: a.id, epoch: e },
      ]);
    }
    await compact(root, [a], Date.UTC(2026, 1, 10), 60);
    await compact(root, [a], day);
    const listed = await readHeld(root, "test");
    assert.ok(listed["2026-02-10"]?.stations[heldKey(a.id, 1)]);
    assert.ok(listed[name]?.stations[heldKey(a.id, 2)]);
    const answer = [Date.UTC(2026, 1, 10), day].flatMap((t) => [at(t - HOUR, 1), at(t + HOUR, 1)]);
    const s = source({ [a.id]: answer });
    await verify({ source: s, stations: [a], store: root });
    assert.deepEqual(s.asked, [[a.id, since.replace("Z", ".000Z"), "2027-01-01T00:00:00.000Z"]]);
    const explained = await readExplained(root, "test");
    assert.equal(explained[name]![heldKey(a.id, 2)]!.outcome, "explained");
    assert.equal(explained["2026-02-10"]![heldKey(a.id, 1)]!.outcome, "none");
  });

  it("asks several stations at once with a concurrency, recording each", async () => {
    const root = store();
    const stations = ["a", "b", "c"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    let open = 0;
    let most = 0;
    const s = source(
      {},
      {
        observations: async (st, from, to) => {
          s.asked.push([st.id, from.toISOString(), to.toISOString()]);
          most = Math.max(most, ++open);
          await new Promise((resolve) => setTimeout(resolve, 20));
          open--;
          return [at(day - HOUR, 1), at(day + HOUR, 1)];
        },
      },
    );
    const summary = await verify({ source: s, stations, store: root, concurrency: 2 });
    assert.equal(most, 2);
    assert.equal(s.asked.length, 3);
    assert.deepEqual(summary.warned, ["verify test: 3 explained"]);
    const explained = await readExplained(root, "test");
    for (const st of stations)
      assert.equal(explained[name]![heldKey(st.id, 1)]!.outcome, "explained", st.id);
  });

  it("asks one station's epochs in turn, never at once", async () => {
    const root = store();
    const since = "2026-03-01T00:00:00Z";
    // A source that archives previous epochs asks a closed one on the same datum too.
    const a = station("a", {
      epochs: [epoch(1, { state: "closed", until: since }), epoch(2, { since })],
    });
    const b = station("b");
    for (const [e, time] of [
      [1, Date.UTC(2026, 1, 10)],
      [2, day],
    ] as const) {
      await writeObservations(
        seriesPath(root, "levels", "test", "a", 2026, e),
        [at(time + HOUR, 1)],
        "NAP",
      );
      // Station b has a gap on the later day too, written with a's.
      await writeDays(
        root,
        [a.id, ...(e === 2 ? [b.id] : [])].flatMap((id) => [
          { ...at(time, 1), station: id, epoch: id === a.id ? e : 1 },
          { ...at(time + HOUR, 1), station: id, epoch: id === a.id ? e : 1 },
        ]),
      );
    }
    await writeObservations(
      seriesPath(root, "levels", "test", "b", 2026),
      [at(day + HOUR, 1)],
      "NAP",
    );
    await compact(root, [a, b], Date.UTC(2026, 1, 10), 60);
    await compact(root, [a, b], day);
    const open = new Map<string, number>();
    let most = 0;
    let both = false;
    const s = source(
      {},
      {
        observations: async (st, from, to) => {
          s.asked.push([st.id, from.toISOString(), to.toISOString()]);
          open.set(st.id, (open.get(st.id) ?? 0) + 1);
          most = Math.max(most, open.get(st.id)!);
          both ||= open.size === 2;
          await new Promise((resolve) => setTimeout(resolve, 20));
          if (open.get(st.id) === 1) open.delete(st.id);
          else open.set(st.id, open.get(st.id)! - 1);
          return [Date.UTC(2026, 1, 10), day].flatMap((t) => [at(t - HOUR, 1), at(t + HOUR, 1)]);
        },
        metadata: { id: "test", archive: "previous" } as Source["metadata"],
      },
    );
    await verify({ source: s, stations: [a, b], store: root, concurrency: 2 });
    assert.equal(s.asked.filter(([id]) => id === a.id).length, 2);
    assert.equal(most, 1);
    assert.ok(both, "the other worker asks station b meanwhile");
    const explained = await readExplained(root, "test");
    assert.equal(explained["2026-02-10"]![heldKey(a.id, 1)]!.outcome, "explained");
    assert.equal(explained[name]![heldKey(a.id, 2)]!.outcome, "explained");
  });

  it("takes a year of minute readings, more than a call's arguments hold", async () => {
    const root = store();
    const a = station("a", { interval_s: 60 });
    await gap(root, a);
    await compact(root, [a], day);
    const minutes = Array.from({ length: 300_000 }, (_, i) =>
      at(Date.UTC(2026, 0, 1) + i * 60_000, 1),
    );
    const s = source({ [a.id]: minutes.filter((r) => r.time !== day) });
    const summary = await verify({ source: s, stations: [a], store: root });
    assert.deepEqual(summary.warned, ["verify test: 1 explained"]);
    assert.equal(
      (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome,
      "explained",
    );
  });

  it("keeps an explained record a failed refresh would have replaced", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const key = heldKey(a.id, 1);
    const entry = (await readHeld(root, "test"))[name]!.stations[key]!;
    const old = {
      export: entry.export,
      digest: entry.digest,
      outcome: "explained",
      at: new Date(Date.now() - 8 * DAY).toISOString(),
    };
    writeFileSync(explainedPath(root, "test"), JSON.stringify({ [name]: { [key]: old } }));
    const s = source({ [a.id]: new Error("503") });
    const summary = await verify({ source: s, stations: [a], store: root });
    assert.equal(s.asked.length, 1);
    assert.equal(summary.warned?.[0], "verify test: 1 refresh failed");
    assert.match(summary.warned?.join(" ") ?? "", /503/);
    assert.deepEqual((await readExplained(root, "test"))[name]![key], old);
    assert.deepEqual((await compact(root, [a], day)).failed, []);
  });

  it("leaves a stored level outside the span out of the year file, as compaction does", async () => {
    const root = store();
    const a = station("a");
    await writeObservations(
      seriesPath(root, "levels", "test", "a", 2026),
      [{ ...at(day, 999_999), flag: Flag.bad }, at(day + HOUR, 1)],
      "NAP",
    );
    await writeDays(root, [
      { ...at(day, 1), station: a.id, epoch: 1 },
      { ...at(day + HOUR, 1), station: a.id, epoch: 1 },
    ]);
    assert.match((await compact(root, [a], day)).failed.join(" "), /gap/);
    const s = source({ [a.id]: [at(day - HOUR, 1), at(day + HOUR, 1)] });
    await verify({ source: s, stations: [a], store: root });
    assert.equal(
      (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome,
      "explained",
    );
  });

  it("records an error for a station whose files can't be read, and asks the next", async () => {
    const root = store();
    const stations = ["a", "b"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    writeFileSync(seriesPath(root, "levels", "test", "a", 2026), "not parquet");
    const around = [at(day - HOUR, 1), at(day + HOUR, 1)];
    const s = source({ [stations[0]!.id]: around, [stations[1]!.id]: around });
    const summary = await verify({ source: s, stations, store: root });
    assert.deepEqual(
      s.asked.map(([id]) => id),
      ["test/b"],
    );
    assert.match(summary.warned?.join(" ") ?? "", /test\/a: /);
    const explained = (await readExplained(root, "test"))[name]!;
    assert.equal(explained[heldKey("test/a", 1)]!.outcome, "error");
    assert.equal(explained[heldKey("test/b", 1)]!.outcome, "explained");
  });

  it("drops records of rows no longer held, with nothing else to ask", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const record = {
      export: "v",
      digest: "a".repeat(64),
      outcome: "explained",
      at: new Date().toISOString(),
    };
    const key = heldKey(a.id, 1);
    const entry = (await readHeld(root, "test"))[name]!.stations[key]!;
    writeFileSync(
      explainedPath(root, "test"),
      JSON.stringify({
        "2026-03-01": { [key]: record },
        [name]: { [key]: { ...record, export: entry.export, digest: entry.digest } },
      }),
    );
    const s = source({});
    await verify({ source: s, stations: [a], store: root });
    assert.deepEqual(s.asked, []);
    assert.deepEqual(Object.keys(await readExplained(root, "test")), [name]);
  });

  it("stops rather than start the records over when it can't read them", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const { mkdirSync } = await import("node:fs");
    mkdirSync(explainedPath(root, "test"));
    await assert.rejects(verify({ source: source({}), stations: [a], store: root }));
  });

  it("lists the station-days no answer explained on the run's page", async () => {
    const root = store();
    const stations = ["a", "b", "c"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    const s = source({
      [stations[0]!.id]: [at(day - HOUR, 1), at(day, 1), at(day + HOUR, 1)],
      [stations[1]!.id]: [at(day - HOUR, 1), at(day + HOUR, 1)],
      [stations[2]!.id]: new Error("503"),
    });
    const summary = await verify({ source: s, stations, store: root });
    // The counts and station-days first, where the page's list of warnings starts.
    assert.deepEqual(summary.warned, [
      "verify test: 1 explained, 1 export, 1 error",
      `test/a ${name}: export`,
      "test/c: Error: 503",
    ]);
    const again = await verify({ source: s, stations, store: root });
    assert.match(again.warned?.join(" ") ?? "", /1 export/);
  });

  it("lists as many station-days as the page shows, and says how many more the log has", async () => {
    const root = store();
    const stations = Array.from({ length: 21 }, (_, i) =>
      station(`s${String(i).padStart(2, "0")}`),
    );
    await gaps(root, stations);
    await compact(root, stations, day);
    const served = [at(day - HOUR, 1), at(day, 1), at(day + HOUR, 1)];
    const s = source(Object.fromEntries(stations.map((st) => [st.id, served])));
    const summary = await verify({ source: s, stations, store: root });
    assert.equal(summary.warned!.length, 20);
    assert.equal(summary.warned![0], "verify test: 21 export");
    assert.equal(summary.warned![18], `test/s17 ${name}: export`);
    assert.equal(summary.warned![19], "3 more in the log");
  });

  it("never explains a gap at a source that keeps stored readings", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const s = source({ [a.id]: [at(day - HOUR, 1), at(day + HOUR, 1)] }, { keepsStored: true });
    await verify({ source: s, stations: [a], store: root });
    assert.equal((await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome, "none");
  });

  it("explains a level the source serves with more decimals than the store keeps, as backfill wrote it", async () => {
    const root = store();
    const a = station("a");
    const answer = [at(day - HOUR, 0.5), at(day, 0.704088), at(day + HOUR, 0.6)];
    const s = source({ [a.id]: answer });
    await backfillYear(
      s,
      a,
      "levels",
      new Date(Date.UTC(2026, 0, 1)),
      new Date(Date.UTC(2027, 0, 1)),
      a.epochs[0]!,
      seriesFiles(seriesDir(root, "levels", "test", "a", 1), readObservationFile),
      new Map(),
    );
    await writeDays(root, [
      { ...at(day, 0.7), station: a.id, epoch: 1 },
      { ...at(day + HOUR, 0.6), station: a.id, epoch: 1 },
    ]);
    assert.match((await compact(root, [a], day)).failed.join(" "), /differs/);
    await verify({ source: s, stations: [a], store: root });
    assert.equal(
      (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome,
      "explained",
    );
  });

  it("skips a station withheld, held for a datum decision or under a backfill hold", async () => {
    for (const extra of [
      { withheld: () => "refused" },
      { backfillHold: () => true },
    ] as Partial<Source>[]) {
      const root = store();
      const a = station("a");
      await gap(root, a);
      await compact(root, [a], day);
      const s = source({}, extra);
      await verify({ source: s, stations: [a], store: root });
      assert.deepEqual(s.asked, []);
    }
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const held = station("a", {
      epochs: [epoch(1), epoch(2, { datum: "MSL", state: "held", since: "2026-06-01T00:00:00Z" })],
    });
    const s = source({});
    await verify({ source: s, stations: [held], store: root });
    assert.deepEqual(s.asked, []);
  });

  it("asks refreshes first, then stations never asked, then the longest ago, an error included", async () => {
    const root = store();
    const ids = ["a", "b", "c", "d"];
    const stations = ids.map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    const around = (s: StoredStation) =>
      [at(day - HOUR, 1), at(day + HOUR, 1)].map((r) => [s.id, r] as const);
    const answers = Object.fromEntries(stations.map((s) => [s.id, around(s).map(([, r]) => r)]));
    const now = Date.now();
    // b: explained 8 days ago; c: an error a day ago; d: explained just now.
    const records = await readHeld(root, "test");
    const record = (id: string, outcome: string, ago: number) => ({
      export: records[name]!.stations[heldKey(`test/${id}`, 1)]!.export,
      digest: records[name]!.stations[heldKey(`test/${id}`, 1)]!.digest,
      outcome,
      at: new Date(now - ago).toISOString(),
    });
    writeFileSync(
      explainedPath(root, "test"),
      JSON.stringify({
        [name]: {
          [heldKey("test/b", 1)]: record("b", "explained", 8 * DAY),
          [heldKey("test/c", 1)]: record("c", "error", DAY),
          [heldKey("test/d", 1)]: record("d", "explained", HOUR),
        },
      }),
    );
    const s = source(answers);
    await verify({ source: s, stations, store: root, now });
    assert.deepEqual(
      s.asked.map(([id]) => id),
      ["test/b", "test/a", "test/c"],
    );
  });

  it("ends the run at a wait past its budget, recording the station asked and saving the rest", async () => {
    const root = store();
    const stations = ["a", "b"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    const s = source(
      {},
      {
        observations: async (st) => {
          s.asked.push([st.id, "", ""]);
          await sleep(60 * 60_000, "the test's rate limit");
          return [];
        },
      },
    );
    const summary = await verify({ source: s, stations, store: root, budget: 1 });
    assert.deepEqual(summary.failed, []);
    assert.equal(s.asked.length, 1);
    assert.match(summary.warned?.join(" ") ?? "", /stopped: .*rate limit/);
    const explained = await readExplained(root, "test");
    assert.equal(explained[name]![heldKey("test/a", 1)]!.outcome, "error");
    assert.equal(explained[name]![heldKey("test/b", 1)], undefined);
  });

  it("fails a verify run in which every station was blocked, but not one only the budget ended", async () => {
    const root = store();
    const stations = ["a", "b"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    const blocked = await verify({
      source: source(
        {},
        {
          observations: async () => {
            throw new Blocked("the source refused 3 stations in a row");
          },
        },
      ),
      stations,
      store: root,
    });
    assert.deepEqual(blocked.failed, ["verify test: no station's request succeeded"]);
    const late = await verify({
      source: source(
        {},
        {
          observations: async () => {
            throw new PastDeadline("a retry would pass the run's deadline");
          },
        },
      ),
      stations,
      store: root,
    });
    assert.deepEqual(late.failed, []);
  });

  it("fails a verify run a block stopped on a refresh whose record is kept", async () => {
    const root = store();
    const stations = ["a", "b"].map((id) => station(id));
    await gaps(root, stations);
    await compact(root, stations, day);
    const answers = Object.fromEntries(
      stations.map((s) => [s.id, [at(day - HOUR, 1), at(day + HOUR, 1)]]),
    );
    await verify({ source: source(answers), stations: [stations[0]!], store: root });
    // a's record is due for its refresh, so it's asked first, and b never is.
    const now = Date.now() + 8 * DAY;
    const summary = await verify({
      source: source(
        {},
        {
          observations: async () => {
            throw new Blocked("the source refused 3 stations in a row");
          },
        },
      ),
      stations,
      store: root,
      now,
    });
    assert.match(summary.warned?.join(" ") ?? "", /1 refresh failed, 1 not asked/);
    assert.deepEqual(summary.failed, ["verify test: no station's request succeeded"]);
  });

  it("asks nothing with no budget left", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    const s = source({});
    await verify({ source: s, stations: [a], store: root, budget: 0 });
    assert.deepEqual(s.asked, []);
  });

  it("records rows written since compaction held them as moved, and fails only when compaction has checked them since", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    // A backfill wrote the missing reading after compaction listed it.
    await writeObservations(
      seriesPath(root, "levels", "test", "a", 2026),
      [at(day, 1), at(day + HOUR, 1)],
      "NAP",
    );
    const s = source({});
    const first = await verify({ source: s, stations: [a], store: root });
    assert.deepEqual(first.failed, []);
    assert.deepEqual(s.asked, []);
    const record = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
    assert.equal(record.outcome, "moved");
    // Compaction checked the day again and still listed the old rows, so the two disagree.
    const listed = await readHeld(root, "test");
    listed[name]!.checked = new Date(Date.parse(record.at) + 1000).toISOString();
    writeFileSync(heldPath(root, "test"), JSON.stringify(listed));
    const again = await verify({ source: s, stations: [a], store: root });
    assert.match(again.failed.join(" "), /still differ/);
  });

  it("refuses an unreadable held.json, and starts explained.json over from an unreadable one", async () => {
    const root = store();
    const a = station("a");
    await gap(root, a);
    await compact(root, [a], day);
    writeFileSync(explainedPath(root, "test"), "[]");
    const s = source({ [a.id]: [at(day - HOUR, 1), at(day + HOUR, 1)] });
    const summary = await verify({ source: s, stations: [a], store: root });
    assert.match(summary.warned?.join(" ") ?? "", /Invalid explanation/);
    assert.equal(
      (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!.outcome,
      "explained",
    );
    writeFileSync(heldPath(root, "test"), "[]");
    await assert.rejects(verify({ source: s, stations: [a], store: root }), /Invalid held/);
  });

  describe("with a bulk file", () => {
    const around = [at(day - HOUR, 1), at(day + HOUR, 1)];
    const serves = [...around, at(day, 1)];
    /** A source whose `observations` reads `file` when it's given one, and records only the asks without. */
    const withFile = (
      file: Observation[] | Error,
      answer: Observation[] | Error,
      {
        from = day - 30 * DAY,
        to = day + 30 * DAY,
        modified = Date.now() - HOUR,
      }: { from?: number; to?: number; modified?: number } = {},
    ) => {
      const s = source({ "test/a": answer });
      const api = s.observations!;
      s.observations = async (st, start, end, bulk) =>
        bulk
          ? (bulk.rows as Observation[]).filter(
              (r) => r.time >= start.getTime() && r.time < end.getTime(),
            )
          : api(st, start, end);
      s.bulk = async () => {
        if (file instanceof Error) throw file;
        return { from, to, modified, rows: file };
      };
      return s;
    };
    const verified = async (s: Source, year = [at(day + HOUR, 1)]) => {
      const root = store();
      const a = station("a");
      await gap(root, a);
      await writeObservations(seriesPath(root, "levels", "test", "a", 2026), year, "NAP");
      await compact(root, [a], day);
      const summary = await verify({ source: s, stations: [a], store: root });
      return { summary, record: (await readExplained(root, "test"))[name]?.[heldKey(a.id, 1)] };
    };

    it("explains a gap from the file, as of the file's last change, asking the source nothing", async () => {
      const modified = Date.now() - 20 * HOUR;
      const s = withFile(around, new Error("not asked"), { modified });
      const { record, summary } = await verified(s);
      assert.equal(record?.outcome, "explained");
      assert.equal(record?.at, new Date(modified).toISOString());
      assert.deepEqual(s.asked, []);
      assert.equal(summary.stations, 1);
      assert.match(summary.warned?.join(" ") ?? "", /bulk files explained 1 station-days/);
    });

    it("explains a difference whose year-file value the file has", async () => {
      const s = withFile([...around, at(day, 2)], new Error("not asked"));
      const { record } = await verified(s, [at(day, 2), at(day + HOUR, 1)]);
      assert.equal(record?.outcome, "explained");
      assert.deepEqual(s.asked, []);
    });

    it("asks the source before recording that it serves another reading", async () => {
      // The file has the export's value, and the source has since revised it to the year file's.
      const s = withFile(serves, [...around, at(day, 2)]);
      const { record } = await verified(s, [at(day, 2), at(day + HOUR, 1)]);
      assert.equal(record?.outcome, "explained");
      assert.equal(s.asked.length, 1);
      const still = withFile(serves, serves);
      assert.equal((await verified(still)).record?.outcome, "export");
      assert.equal(still.asked.length, 1);
    });

    it("asks the source where the file is older than the day's last export", async () => {
      // The export can take a reading published after the file until six days after its day.
      const last = day + 7 * DAY;
      for (const [modified, outcome, asked] of [
        [last - 1, "export", 1],
        [last, "explained", 0],
      ] as const) {
        const s = withFile(around, serves, { modified });
        assert.equal((await verified(s)).record?.outcome, outcome);
        assert.equal(s.asked.length, asked);
      }
    });

    it("asks the source where the file fails, ends too soon or starts too late", async () => {
      // The source still serves the reading, so taking the file's word would explain a gap that isn't one.
      for (const s of [
        withFile(new Error("404"), serves),
        withFile([at(day - HOUR, 1)], serves, { to: day - HOUR }),
        withFile([at(day + HOUR, 1)], serves, { from: day + HOUR }),
        // Published late, behind the newest reading the file was written with.
        withFile(around, serves, { to: day + HOUR }),
      ]) {
        assert.equal((await verified(s)).record?.outcome, "export");
        assert.equal(s.asked.length, 1);
      }
    });

    it("asks the source where the file is short, lacking a reading the year file has", async () => {
      // Readings on both sides of the gap, but not the one an hour after it that the year file holds.
      const s = withFile([at(day - HOUR, 1), at(day + 2 * HOUR, 1)], serves);
      assert.equal((await verified(s)).record?.outcome, "export");
      assert.equal(s.asked.length, 1);
    });

    it("reads the file once for a station, and asks only about the epoch it doesn't explain", async () => {
      const root = store();
      const since = "2026-03-01T00:00:00Z";
      const a = station("a", {
        epochs: [epoch(1, { state: "closed", until: since }), epoch(2, { since })],
      });
      const early = Date.UTC(2026, 1, 10);
      for (const [e, time] of [
        [1, early],
        [2, day],
      ] as const) {
        await writeObservations(
          seriesPath(root, "levels", "test", "a", 2026, e),
          [at(time + HOUR, 1)],
          "NAP",
        );
        await writeDays(root, [
          { ...at(time, 1), station: a.id, epoch: e },
          { ...at(time + HOUR, 1), station: a.id, epoch: e },
        ]);
      }
      await compact(root, [a], early, 60);
      await compact(root, [a], day);
      // The file serves the first epoch's reading, and not the second's.
      const first = [at(early, 1), at(early + HOUR, 1)];
      const s = withFile([...first, ...around], first, { from: early - DAY });
      const read = s.bulk!;
      let reads = 0;
      s.bulk = (...args) => (reads++, read(...args));
      s.metadata.archive = "previous";
      const summary = await verify({ source: s, stations: [a], store: root });
      const records = await readExplained(root, "test");
      assert.equal(records["2026-02-10"]?.[heldKey(a.id, 1)]?.outcome, "export");
      assert.equal(records[name]?.[heldKey(a.id, 2)]?.outcome, "explained");
      assert.equal(reads, 1);
      assert.equal(s.asked.length, 1);
      assert.match(summary.warned?.[0] ?? "", /: 1 explained, 1 export$/);
    });

    it("explains nothing where the file and the source both fail", async () => {
      const { summary, record } = await verified(withFile(new Error("404"), new Error("503")));
      assert.equal(record?.outcome, "error");
      assert.deepEqual(summary.failed, ["verify test: no station's request succeeded"]);
    });

    /** Two held stations, of which the file explains only `test/a`. */
    const two = async (refusal: Error) => {
      const root = store();
      const stations = ["b", "a"].map((id) => station(id));
      await gaps(root, stations);
      await compact(root, stations, day);
      const s = withFile(around, new Error("not asked"));
      const read = s.bulk!;
      s.bulk = async (st, parse) => {
        if (st.id === "test/b") throw new Error("no readings");
        return read(st, parse);
      };
      const levels = s.observations!;
      s.observations = async (st, start, end, file) => {
        if (!file) throw refusal;
        return levels(st, start, end, file);
      };
      const summary = await verify({ source: s, stations, store: root });
      const records = (await readExplained(root, "test"))[name]!;
      return {
        summary,
        outcomes: ["a", "b"].map((id) => records[heldKey(`test/${id}`, 1)]?.outcome),
      };
    };

    it("reads every file though the source refuses requests, and fails the run that refusal", async () => {
      for (const refusal of [new Blocked("blocked"), new Error("403")]) {
        const { summary, outcomes } = await two(refusal);
        assert.deepEqual(outcomes, ["explained", "error"]);
        assert.deepEqual(summary.failed, ["verify test: no station's request succeeded"]);
      }
      const late = await two(new PastDeadline("a wait would pass the run's deadline"));
      assert.deepEqual(late.outcomes, ["explained", "error"]);
      assert.deepEqual(late.summary.failed, []);
    });

    it("keeps what the source answered since the file's last change", async () => {
      const root = store();
      const a = station("a");
      await gap(root, a);
      await compact(root, [a], day);
      const outcomeOf = async (s: Source) => {
        await verify({ source: s, stations: [a], store: root });
        return (await readExplained(root, "test"))[name]?.[heldKey(a.id, 1)]?.outcome;
      };
      assert.equal(await outcomeOf(withFile(new Error("503"), serves)), "export");
      // The file now answers, but was last changed before the source served the reading.
      const older = withFile(around, serves, { modified: Date.now() - 40 * HOUR });
      assert.equal(await outcomeOf(older), "export");
      assert.equal(older.asked.length, 1);
      // One changed since shows that the source withdrew it.
      const newer = withFile(around, new Error("not asked"), { modified: Date.now() + HOUR });
      assert.equal(await outcomeOf(newer), "explained");
      assert.deepEqual(newer.asked, []);
      // Dated no later than the run, though the file's date is, so compaction can accept it.
      const record = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
      assert.ok(Date.parse(record.at) <= Date.now());
    });

    it("keeps the source's finding of nothing through a failed request, from a file older than it", async () => {
      const root = store();
      const a = station("a");
      await gap(root, a);
      await compact(root, [a], day);
      const older = Date.now() - 40 * HOUR;
      for (const [file, answer] of [
        [new Error("503"), []],
        [around, new Error("503")],
        [around, new Error("503")],
      ] as [Observation[] | Error, Observation[] | Error][]) {
        const s = withFile(file, answer, { modified: older });
        await verify({ source: s, stations: [a], store: root });
        assert.equal(s.asked.length, 1);
        const record = (await readExplained(root, "test"))[name]![heldKey(a.id, 1)]!;
        assert.equal(record.outcome, "none");
      }
      // An answer about other rows says nothing of these.
      const records = await readExplained(root, "test");
      records[name]![heldKey(a.id, 1)]!.digest = "0".repeat(64);
      writeFileSync(explainedPath(root, "test"), JSON.stringify(records));
      const s = withFile(around, new Error("not asked"), { modified: older });
      await verify({ source: s, stations: [a], store: root });
      assert.deepEqual(s.asked, []);
    });

    it("reads no file for a day whose exports aren't over, nor takes its date for later than now", async (t) => {
      const today = Math.floor(Date.now() / DAY) * DAY;
      const time = today - 7 * DAY;
      const root = store();
      const a = station("a");
      await gap(root, a, time);
      await compact(root, [a], time, 7);
      assert.ok((await readHeld(root, "test"))[new Date(time).toISOString().slice(0, 10)]);
      let reads = 0;
      const run = async (now: number) => {
        t.mock.timers.enable({ apis: ["Date"], now });
        const s = withFile([at(time - HOUR, 1), at(time + HOUR, 1)], [], {
          modified: today + 2 * DAY,
        });
        const read = s.bulk!;
        s.bulk = (...args) => (reads++, read(...args));
        await verify({ source: s, stations: [a], store: root });
        t.mock.timers.reset();
        return s.asked.length;
      };
      assert.ok((await run(today - 1)) > 0);
      assert.equal(reads, 0);
      await run(today);
      assert.equal(reads, 1);
    });

    /** What a run over `n` stations does when reading a file does `file`. */
    const many = async (n: number, file: (read: number) => Promise<never>, budget?: number) => {
      const root = store();
      const stations = Array.from({ length: n }, (_, i) => station(`s${i}`));
      await gaps(root, stations);
      await compact(root, stations, day);
      const s = source(Object.fromEntries(stations.map((st) => [st.id, around])));
      let reads = 0;
      s.bulk = () => file(++reads);
      const summary = await verify({ source: s, stations, store: root, budget });
      return { reads, asked: s.asked.length, page: formatSummary(summary) };
    };
    const refusal = (status: string) => new HttpError(`GET file returned ${status}`, "");

    it("reads no more files once eight requests in a row fail, and says so on the run's page", async () => {
      const { reads, asked, page } = await many(10, async () => {
        throw refusal("timeout");
      });
      assert.equal(reads, 8);
      assert.equal(asked, 10);
      assert.match(page, /read no more files, as 8 requests failed in a row/);
    });

    it("reads on past sites without a file, and past failures an answer comes between", async () => {
      const missing = await many(10, async () => {
        throw refusal("404");
      });
      assert.equal(missing.reads, 10);
      const s = withFile(around, new Error("not asked"));
      const good = await many(20, async (read) => {
        if (read % 8 === 0) return s.bulk!(station("s0"), async () => []) as Promise<never>;
        throw refusal("503");
      });
      assert.equal(good.reads, 20);
      const between = await many(10, async (read) => {
        throw read === 5 ? new Error("has no readings") : refusal("503");
      });
      assert.equal(between.reads, 10);
    });

    it("ends a file's wait at the files' share of the budget, and the source's at the run's end", async () => {
      const root = store();
      const a = station("a");
      await gap(root, a);
      await compact(root, [a], day);
      const left: number[] = [];
      const s = source({});
      s.bulk = async () => {
        left.push(within(3600));
        throw new PastDeadline("a retry would pass the run's deadline");
      };
      s.observations = async () => {
        left.push(within(3600));
        return serves;
      };
      const summary = await verify({ source: s, stations: [a], store: root, budget: 60 });
      // Forty of the sixty minutes for files, and all that's left for the source.
      const [file, asked] = left.map((ms) => Math.round(ms / 60_000));
      assert.deepEqual([file, asked], [40, 60]);
      assert.match(
        formatSummary(summary),
        /read no more files, as their share of the budget passed/,
      );
    });

    it("leaves a third of the budget to ask the source", async () => {
      // A tenth of a minute, of which files have four seconds.
      const { reads, asked, page } = await many(
        3,
        async () => {
          // Without the run's deadline, as a download that ends past it.
          await new Promise((resolve) => setTimeout(resolve, 4100));
          throw new Error("slow");
        },
        0.1,
      );
      assert.equal(reads, 1);
      assert.equal(asked, 3);
      assert.match(page, /read no more files, as their share of the budget passed/);
    });
  });

  it("says a source with nothing to ask has nothing to verify", async () => {
    const root = store();
    const summary = await verify({
      source: { ...source({}), observations: undefined },
      stations: [],
      store: root,
    });
    assert.match(summary.warned?.join(" ") ?? "", /no observations/);
  });
});

describe("the deadline", () => {
  it("throws, as a block, at a wait that would pass it", async () => {
    setDeadline(Date.now() + 1000);
    await assert.rejects(
      sleep(5000, "a wait"),
      (error) => error instanceof PastDeadline && error instanceof Blocked,
    );
    await sleep(1, "a short wait");
  });

  it("cuts a request's timeout to whole milliseconds", () => {
    assert.equal(within(300), 300_000);
    for (const left of [1001, 1005, 299_999]) {
      setDeadline(Date.now() + left);
      const ms = within(300);
      assert.ok(Number.isInteger(ms) && ms > 0 && ms <= left, String(ms));
    }
    setDeadline(Date.now() - 1);
    assert.throws(() => within(300), PastDeadline);
  });
});
