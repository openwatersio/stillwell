import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import type { Erratum, StoreReader } from "../src/errata.ts";
import {
  begin,
  declarationProblems,
  fail,
  loadMigrations,
  type Migration,
  type Record,
} from "../src/jobs/migrations.ts";
import {
  cites,
  lost,
  outcomeOf,
  outcomeOfProcess,
  pending,
  selected,
  unflagged,
  verdict,
} from "../src/jobs/rehearsal.ts";
import { Flag } from "../src/schema.ts";
import { StoreReadError } from "../src/store/errata-reader.ts";
import { migrationsPath } from "../src/store/paths.ts";

const NOW = new Date("2026-12-05T00:00:00Z");
const ok = async () => {};
const steps = (...s: Migration["steps"]): Migration => ({ description: "", steps: s });

describe("a migration's last write", () => {
  const declared = (...s: Migration["steps"]) => ({ ...steps(...s), touches: ["ea"] });
  it("is read back by a check, which only a publish follows", () => {
    const check = { check: "c", verify: ok };
    assert.deepEqual(declarationProblems("20261207-a", declared({ ingest: "compact ea" })), []);
    assert.deepEqual(declarationProblems("20261208-a", declared({ ingest: "compact ea" })), [
      "add a `check` step that reads back what the steps wrote",
    ]);
    assert.deepEqual(
      declarationProblems(
        "20261208-a",
        declared({ ingest: "compact ea" }, check, { ingest: "requalify ea all 2020 2027" }),
      ),
      ["end with a `check` step: only `publish` follows the last one"],
    );
    assert.deepEqual(
      declarationProblems(
        "20261208-a",
        declared({ ingest: "compact ea" }, check, { ingest: "publish" }),
      ),
      [],
    );
  });
});

/** A store holding hourly levels for each `station year`, flagged `suspect` in the years `flagged` names. */
function storeOf(held: string[], flagged: string[] = []): StoreReader & { read: string[] } {
  const read: string[] = [];
  return {
    read,
    async station() {
      return null;
    },
    async list() {
      return null;
    },
    async written() {
      return null;
    },
    async relaysOffset() {
      return { rows: [], offsets: new Map() };
    },
    async spanFiles() {
      return null;
    },
    async rows(path) {
      return held
        .filter((h) => path === `${h.split("/")[0]}/inventory.parquet`)
        .map((h) => ({ id: h.split(" ")[0], year: Number(h.split(" ")[1]) }));
    },
    async levels(station, since, until) {
      const year = since.slice(0, 4);
      read.push(`${station} ${year}`);
      if (!held.includes(`${station} ${year}`)) return [];
      const out = [];
      for (let time = Date.parse(since); time < Date.parse(until); time += 3_600_000)
        out.push({
          time,
          level: 1,
          flag: flagged.includes(`${station} ${year}`) ? Flag.suspect : Flag.good,
          epoch: 1,
        });
      return out;
    },
  };
}

describe("a requalify that stops inside an erratum's span", () => {
  const CROZET = "cmems/IlePossessionCrozetTG";
  const erratum = (fields: Partial<Erratum>): Erratum => ({
    id: "refmar-crozet",
    source: "refmar",
    stations: ["refmar/173", CROZET],
    since: "1997-02-17",
    until: "2005-01-01",
    error: "",
    handling: "flagged",
    response: "",
    evidence: null,
    reported: null,
    report: null,
    ...fields,
  });
  const held = [1998, 1999, 2000, 2001, 2003].map((y) => `${CROZET} ${y}`);

  it("fails on a year of the span the store holds unflagged and no step requalifies", async () => {
    // As 20261203-french-values-before-2005 ran: the end year is exclusive, and the span runs through 2004.
    const store = storeOf(held);
    const found = await unflagged(
      store,
      [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }],
      [erratum({})],
    );
    assert.equal(found.problems.length, 1);
    assert.match(
      found.problems[0]!,
      /leaves cmems\/IlePossessionCrozetTG's 2003 as it is, where 8760 of its 8760 levels in refmar-crozet's span aren't suspect/,
    );
    // Only the year no step reaches is read.
    assert.deepEqual(store.read, [`${CROZET} 2003`]);
  });

  it("passes once the steps reach every year of the span the store holds", async () => {
    for (const ingest of [
      ["requalify cmems IlePossessionCrozetTG 1997 2005"],
      [
        "requalify cmems IlePossessionCrozetTG 1997 2002",
        "requalify cmems all 2002 2005 --budget 180",
      ],
    ]) {
      const store = storeOf(held);
      const found = await unflagged(
        store,
        ingest.map((i) => ({ ingest: i })),
        [erratum({})],
      );
      assert.deepEqual(found, { problems: [], notes: [], unread: [] }, ingest.join("; "));
      assert.deepEqual(store.read, []);
    }
  });

  it("passes where the year a step leaves is flagged already", async () => {
    const found = await unflagged(
      storeOf(held, [`${CROZET} 2003`]),
      [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }],
      [erratum({})],
    );
    assert.deepEqual(found.problems, []);
  });

  it("doesn't count a backfill, a shard, or a step whose years aren't years", async () => {
    // A backfill leaves a complete year, an inactive station and values no longer served; a shard takes part of `all`.
    for (const other of [
      "backfill cmems IlePossessionCrozetTG 2003 2004",
      "backfill cmems all 2003-01-01 2004-01-01 --refetch",
      "requalify cmems all 2002 2005 --shard 1/2 --budget 180",
      "requalify cmems all 2002 later",
    ]) {
      const found = await unflagged(
        storeOf(held),
        [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }, { ingest: other }],
        [erratum({})],
      );
      assert.equal(found.problems.length, 1, other);
    }
  });

  it("notes a span the migration doesn't cite, which Apply errata may be what flags", async () => {
    const found = await unflagged(
      storeOf(held),
      [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }],
      [erratum({})],
      () => false,
    );
    assert.deepEqual(found.problems, []);
    assert.match(found.notes[0]!, /2003 as it is.*doesn't cite the erratum/);
  });

  it("says which stations the inventory can't answer for, and which years it ran out of reads for", async () => {
    const step = [{ ingest: "requalify cmems IlePossessionCrozetTG,Other 1997 2002" }];
    const marked = storeOf(held);
    const rows = marked.rows;
    marked.rows = async (path) => [...(await rows(path)), { id: CROZET, year: null }];
    const found = await unflagged(marked, step, [erratum({})]);
    assert.deepEqual(found.unread, [
      `${CROZET}: the inventory marks it as being written`,
      "cmems/Other: the inventory has no year for it",
    ]);
    const spent = await unflagged(storeOf(held), step, [erratum({})], undefined, { years: 0 });
    assert.deepEqual(spent.problems, []);
    assert.deepEqual(spent.unread.slice(0, 1), [`${CROZET} 2003 (refmar-crozet)`]);
  });

  it("reads nothing for a span the step's years don't reach, or years the store doesn't hold", async () => {
    // The store holds the gauge's 2005 alone, as it did cmems/UrtTG's under a span from 1995 to 2007.
    const urt = storeOf([`${CROZET} 2005`]);
    const whole = erratum({ since: "1995-01-01", until: "2008-01-01" });
    assert.deepEqual(
      await unflagged(
        urt,
        [{ ingest: "requalify cmems IlePossessionCrozetTG 2005 2006" }],
        [whole],
      ),
      { problems: [], notes: [], unread: [] },
    );
    const apart = storeOf(held);
    await unflagged(
      apart,
      [{ ingest: "requalify cmems IlePossessionCrozetTG 2010 2012" }],
      [erratum({})],
    );
    assert.deepEqual([...urt.read, ...apart.read], []);
  });

  it("judges each run of days, an open end, and an erratum on every station of the source", async () => {
    const store = storeOf([`${CROZET} 2001`, `${CROZET} 2002`, `${CROZET} 2026`]);
    const runs = erratum({
      days: [
        ["2001-03-01", "2001-04-01"],
        ["2026-03-01", "2026-04-01"],
      ],
    });
    const found = await unflagged(
      store,
      [{ ingest: "requalify cmems IlePossessionCrozetTG 2001 2002" }],
      [runs],
    );
    // 2002 lies between the runs, and 2026 in the second.
    assert.deepEqual(store.read, [`${CROZET} 2026`]);
    assert.match(found.problems[0]!, /2026 as it is, where 744 of its 744 levels/);
    const open = erratum({ id: "cmems-all", source: "cmems", stations: null, until: null });
    const every = await unflagged(
      storeOf(held),
      [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }],
      [open, erratum({ id: "other-source", source: "gesla", stations: null })],
    );
    assert.equal(every.problems.length, 1);
    assert.match(every.problems[0]!, /cmems-all's span/);
  });

  it("stops where the store can't be read, and names a station it doesn't list", async () => {
    const failing = storeOf(held);
    failing.levels = async () => {
      throw new StoreReadError(new Error("HTTP 503"));
    };
    const step = [{ ingest: "requalify cmems IlePossessionCrozetTG 1997 2002" }];
    await assert.rejects(unflagged(failing, step, [erratum({})]), StoreReadError);
    const unlisted = storeOf(held);
    unlisted.levels = async (id) => {
      throw new Error(`the store doesn't list ${id}`);
    };
    const found = await unflagged(unlisted, step, [erratum({})]);
    assert.deepEqual(found.problems, []);
    assert.match(found.unread[0]!, /2003 \(refmar-crozet\): the store doesn't list/);
    // A failed request nothing wrapped stops it too.
    unlisted.levels = async () => {
      throw new Error("HTTP Error: HTTP GET error (HTTP 503 Service Unavailable)");
    };
    await assert.rejects(unflagged(unlisted, step, [erratum({})]), /503/);
  });
});

describe("what a check's rehearsal proves", () => {
  it("tells a mistake in the check from what it found and from a store it couldn't read", () => {
    assert.equal(outcomeOf(new TypeError("group.same_as is not iterable")).kind, "crashed");
    assert.equal(outcomeOf("a string").kind, "crashed");
    assert.equal(outcomeOf(new Error("cco/89 starts 1996-03-19")).kind, "failed");
    assert.equal(outcomeOf(new StoreReadError(new Error("x"))).kind, "unreadable");
    assert.equal(outcomeOf(new Error("IO Error: Could not resolve hostname")).kind, "unreadable");
    // A file that isn't there is what the store holds, so running it again changes nothing.
    assert.equal(
      outcomeOf(new Error('IO Error: No files found that match the pattern "x"')).kind,
      "failed",
    );
    assert.equal(outcomeOf(new Error("HTTP Error: x (HTTP 404 Not Found)")).kind, "failed");
  });

  it("finds a mistake under an error a check wrapped it in", () => {
    const mistake = new TypeError("group.same_as is not iterable");
    assert.equal(outcomeOf(new Error(`bodc-x: ${mistake.message}`)).kind, "crashed");
    assert.equal(outcomeOf(new Error("bodc-x failed", { cause: mistake })).kind, "crashed");
    const unread = new Error("x", { cause: new StoreReadError(new Error("y")) });
    assert.equal(outcomeOf(unread).kind, "unreadable");
    // A check that kept only the message of a read that failed.
    const kept = new Error(`bodc-x: ${new StoreReadError(new Error("Invalid Parquet")).message}`);
    assert.equal(outcomeOf(kept).kind, "unreadable");
    assert.equal(outcomeOf(new Error("IO Error: SSL connection timed out")).kind, "unreadable");
  });

  it("takes an erratum as cited by its whole ID, or by a check of every erratum of its source", () => {
    const e = { id: "linz-north-cape-sensor-fault", source: "linz" };
    assert.ok(cites('const IDS = ["linz-north-cape-sensor-fault"];', e));
    assert.ok(!cites('const IDS = ["linz-north-cape-sensor-fault-2014"];', e));
    assert.ok(
      cites('for (const x of errata.filter((x) => x.source === "linz")) await x.check(r, x)', e),
    );
    assert.ok(!cites('errata.filter((x) => x.source === "bodc").map((x) => x.check)', e));
    // Its source quoted elsewhere, beside a filter by another's, cites nothing.
    assert.ok(
      !cites('touches: ["linz"], errata.filter((x) => x.source === "bodc").map((x) => x.check)', e),
    );
    assert.ok(!cites('{ ingest: "requalify linz RBCT 2013 2014" }', e));
  });

  it("fails a crash whatever is left to run, and a failure only with nothing left", () => {
    const failed = { kind: "failed", error: "x" } as const;
    assert.equal(verdict({ kind: "crashed", error: "TypeError: x" }, 3).level, "error");
    assert.equal(verdict({ kind: "crashed", error: "TypeError: x" }, 0).level, "error");
    assert.equal(verdict(failed, 3).level, "ok");
    assert.equal(verdict(failed, 0).level, "error");
    assert.equal(verdict({ kind: "passed" }, 0).level, "ok");
    assert.equal(verdict({ kind: "passed" }, 1).level, "warning");
    assert.equal(verdict({ kind: "timeout" }, 0).level, "warning");
    assert.equal(verdict({ kind: "unstarted" }, 0).level, "warning");
    assert.equal(verdict({ kind: "unreadable", error: "x" }, 0).level, "unreadable");
  });
});

describe("a check's process", () => {
  const run = (code: string, ms = 20_000) => outcomeOfProcess(["-e", code], ms);

  it("gives the outcome it prints last", async () => {
    assert.deepEqual(
      await run(`console.log("reading"); console.log('{"kind":"failed","error":"x"}')`),
      { kind: "failed", error: "x" },
    );
  });

  it("is a timeout only where the limit stopped it", async () => {
    assert.deepEqual(await run("setInterval(() => {}, 1000)", 300), { kind: "timeout" });
  });

  it("crashed where it died, was killed, or printed no outcome", async () => {
    const died = await run(`console.log('{"kind":"passed"}'); process.exit(3)`);
    assert.equal(died.kind, "crashed");
    assert.match((died as { error: string }).error, /status 3/);
    // As the kernel kills one for memory: not the rehearsal's limit, so not a timeout.
    const killed = await run(`process.kill(process.pid, "SIGKILL"); setInterval(() => {}, 1000)`);
    assert.match((killed as { error: string }).error, /SIGKILL/);
    const rejected = await run(`Promise.reject(new TypeError("nothing awaited this"))`);
    assert.match((rejected as { error: string }).error, /nothing awaited this/);
    for (const printed of [`"not json"`, `'{"kind":"timeout"}'`, `'{"id":1}'`, `""`])
      assert.equal((await run(`console.log(${printed})`)).kind, "crashed", printed);
  });
});

describe("the migrations a change is about", () => {
  const all: [string, Migration][] = [
    ["20261101-a", steps({ ingest: "compact ea" }, { check: "c", verify: ok })],
    [
      "20261102-b",
      {
        ...steps({ ingest: "requalify dwr all 2026 2027" }, { check: "c", verify: ok }),
        touches: ["dwr", "gesla"],
      },
    ],
    ["20261103-c", steps({ ingest: "compact bom" }, { ingest: "publish" })],
  ];
  const empty: Record = { baseline: "", migrations: [] };
  const ids = (record: Record, ...changed: string[]) =>
    selected(all, record, changed).map((r) => `${r.id} from ${r.from}`);

  it("are those not done whose file, or a touched source's files, it changes", () => {
    assert.deepEqual(ids(empty, "src/migrations/20261103-c.ts"), ["20261103-c from 0"]);
    assert.deepEqual(ids(empty, "src/sources/gesla/errata.ts"), ["20261102-b from 0"]);
    assert.deepEqual(ids(empty, "src/errata.ts", "docs/stations.md", "src/sources/usgs/x.ts"), []);
    assert.ok(selected(all, empty, ["src/migrations/20261103-c.ts"])[0]!.named);
    assert.deepEqual(ids(begin(all, "20261103-c", NOW), "src/migrations/20261103-c.ts"), []);
  });

  it("start at the step the record has failed, with nothing left before a failed check", () => {
    const failed = fail(
      {
        baseline: "",
        migrations: [{ id: "20261102-b", step: 1, state: "running", error: null, updated: "" }],
      },
      all,
      "20261102-b",
      1,
      "x",
      NOW,
    );
    const [found] = selected(all, failed, ["src/sources/dwr/errata.ts"]);
    assert.equal(found!.from, 1);
    assert.equal(pending(found!.migration, found!.from, 1).length, 0);
    assert.equal(pending(all[2]![1], 0, 2).length, 2);
    // Its fix can lie in any code its check calls, so it's rehearsed whatever changed, and held against no one.
    assert.deepEqual(
      selected(all, failed, ["src/errata.ts"]).map((r) => [r.id, r.named]),
      [["20261102-b", false]],
    );
    // What the change names goes first, whatever its name, so it gets the time and the reads.
    assert.deepEqual(
      selected(all, failed, ["src/migrations/20261103-c.ts"]).map((r) => r.id),
      ["20261103-c", "20261102-b"],
    );
  });

  it("can't lose the file of one the record has failed or under way", () => {
    const under: Record = {
      baseline: "",
      migrations: [
        { id: "20261099-renamed", step: 1, state: "failed", error: "x", updated: "" },
        { id: "20261098-finished", step: 2, state: "done", error: null, updated: "" },
      ],
    };
    assert.deepEqual(lost(all, under), ["20261099-renamed"]);
    assert.deepEqual(lost(all, empty), []);
  });
});

describe("rehearse.ts", () => {
  const ID = "20261120-prefer-stations-with-levels";
  async function rehearse(
    record: (all: [string, Migration][]) => Record | null,
    args: string[] = [ID],
  ) {
    const dir = await mkdtemp(join(tmpdir(), "rehearse-"));
    try {
      const made = record(await loadMigrations());
      if (made) {
        await mkdir(dirname(migrationsPath(dir)), { recursive: true });
        await writeFile(migrationsPath(dir), JSON.stringify(made));
      }
      return spawnSync(process.execPath, ["scripts/rehearse.ts", ...args], {
        env: { ...process.env, STILLWELL_STORE: dir, GITHUB_ACTIONS: "", GITHUB_STEP_SUMMARY: "" },
        encoding: "utf8",
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const before = (all: [string, Migration][]) => all[all.findIndex(([id]) => id === ID) - 1]![0];

  it("fails a failed check that still fails on the store, with no step left before it", async () => {
    const run = await rehearse((all) => fail(begin(all, before(all), NOW), all, ID, 1, "x", NOW));
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stdout, /ERROR .*step 1, .* fails on the store as it is, with no step left/);
  });

  it("tells a failed check the change doesn't name, without failing the change", async () => {
    const failed = (all: [string, Migration][]) =>
      fail(begin(all, before(all), NOW), all, ID, 1, "x", NOW);
    // Another migration's file is all the change touches.
    const run = await rehearse(failed, ["20261119-cco-brighton-placeholder"]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /WARNING .*fails on the store as it is.*failed on the base/);
  });

  it("warns where the record has a migration under way that the checkout lacks", async () => {
    // The change didn't remove it: a checkout behind the record lacks it too.
    const run = await rehearse((all) => ({
      ...begin(all, ID, NOW),
      migrations: [
        ...begin(all, ID, NOW).migrations,
        { id: "20261099-renamed", step: 1, state: "running", error: null, updated: "" },
      ],
    }));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /WARNING 20261099-renamed: .*no such file/);
  });

  it("fails where the commits since the base remove or rename such a file", async () => {
    const script = join(import.meta.dirname, "../scripts/rehearse.ts");
    for (const remove of [
      ["rm", "-q", "src/migrations/20261099-renamed.ts"],
      ["mv", "src/migrations/20261099-renamed.ts", "src/migrations/20261100-new-name.ts"],
    ]) {
      const dir = await mkdtemp(join(tmpdir(), "rehearse-"));
      try {
        // A repository of its own, whose second commit takes the file away.
        const git = (...args: string[]) => {
          const config = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
          const run = spawnSync("git", [...config, "-c", "commit.gpgsign=false", ...args], {
            cwd: dir,
            encoding: "utf8",
          });
          assert.equal(run.status, 0, run.stderr);
        };
        await mkdir(join(dir, "src/migrations"), { recursive: true });
        await writeFile(join(dir, "src/migrations/20261099-renamed.ts"), "export default {};\n");
        git("init", "-q");
        git("add", "-A");
        git("commit", "-q", "-m", "a");
        git(...remove);
        git("commit", "-q", "-m", "b");
        const all = await loadMigrations();
        const record: Record = {
          ...begin(all, all.at(-1)![0], NOW),
          migrations: [
            ...begin(all, all.at(-1)![0], NOW).migrations,
            { id: "20261099-renamed", step: 1, state: "failed", error: "x", updated: "" },
          ],
        };
        await mkdir(dirname(migrationsPath(join(dir, "store"))), { recursive: true });
        await writeFile(migrationsPath(join(dir, "store")), JSON.stringify(record));
        const run = spawnSync(process.execPath, [script, "--base", "HEAD~1"], {
          cwd: dir,
          env: {
            ...process.env,
            STILLWELL_STORE: join(dir, "store"),
            GITHUB_ACTIONS: "",
            GITHUB_STEP_SUMMARY: "",
          },
          encoding: "utf8",
        });
        assert.equal(run.status, 1, run.stderr + run.stdout);
        assert.match(run.stdout, /ERROR 20261099-renamed: .*no such file/);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it("refuses a limit a timer can't keep", async () => {
    const run = await rehearse((all) => begin(all, ID, NOW), [ID, "--limit", "35792"]);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /--limit isn't a number of minutes/);
  });

  it("passes the same check while its step is still to run", async () => {
    const run = await rehearse((all) => begin(all, before(all), NOW));
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /ok .*step 1, .* stops before its 1 step have run/);
  });

  it("reads no check of a migration the record has as done, and fails with no record", async () => {
    const done = await rehearse((all) => begin(all, ID, NOW));
    assert.equal(done.status, 0, done.stderr);
    assert.match(done.stdout, /no migration the change is about is still to run/);
    const none = await rehearse(() => null);
    assert.equal(none.status, 1, none.stderr);
    assert.match(none.stdout, /ERROR the record: .* isn't there/);
  });
});
