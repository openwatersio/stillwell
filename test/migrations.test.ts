import assert from "node:assert/strict";
import { migrationsPath } from "../src/store/paths.ts";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { FLAGS, commandProblems, laneOf } from "../src/jobs/commands.ts";
import {
  type Migration,
  type Record,
  begin,
  claim,
  declarationProblems,
  done,
  fail,
  loadMigrations,
  mended,
  next,
  print,
  problems,
  release,
  retry,
  retryAll,
  skip,
  skipped,
  written,
} from "../src/jobs/migrations.ts";
import {
  answeredNothing,
  refetched,
  refetchSteps,
  untilJudged,
} from "../src/migrations/20261206-count-fill-values.ts";
import { StoreReadError } from "../src/errata.ts";
import type { SpanFile } from "../src/span.ts";
import { errata } from "../src/sources/index.ts";

const NOW = new Date("2026-11-16T00:00:00Z");
const words = (s: string) => s.split(" ");
const steps = (...s: Migration["steps"]): Migration => ({ description: "", steps: s });
const ok = async () => {};
/** The step `next` picks, or undefined when none runs. */
const run = (migrations: [string, Migration][], record: Record) => {
  const found = next(migrations, record);
  return "stopped" in found ? undefined : (found.run ?? undefined);
};

describe("commands", () => {
  it("skips the flags ingest.yml's group job knows take no value", () => {
    const script: string = parse(readFileSync(".github/workflows/ingest.yml", "utf8")).jobs.group
      .steps[0].run;
    const listed = /^\s*(--[a-z-]+(?: \| --[a-z-]+)*) \| --\*=\*/m.exec(script)?.[1].split(" | ");
    assert.deepEqual(listed?.toSorted(), [...FLAGS].toSorted());
  });

  it("puts a command in the concurrency group ingest.yml gives it", () => {
    assert.equal(laneOf(words("requalify usace 01,02 1982 2027")), "store-usace");
    assert.equal(laneOf(words("backfill usgs all 2026 2027 --shard 1/3")), "store-usgs");
    assert.equal(laneOf(words("analyze --concurrency 8 cmems --all")), "store-cmems");
    assert.equal(laneOf(words("publish")), "store");
    assert.equal(laneOf(words("matches --accept-matches --concurrency 16")), "matches");
  });

  it("refuses invalid missing-day decisions at the CLI before opening the store", () => {
    for (const option of [["--sha256", "a".repeat(64)], ["--unattended"]]) {
      const run = spawnSync(
        process.execPath,
        ["scripts/ingest.ts", "compact", "ea", "--accept-missing", "2026-01-01", ...option],
        {
          encoding: "utf8",
          env: { ...process.env, STILLWELL_STORE: join(tmpdir(), "unused-stillwell-store") },
        },
      );
      assert.notEqual(run.status, 0);
      assert.match(run.stderr, /--sha256 must accompany|manual compact/);
    }
  });

  it("requires one started source and a valid date for an explicit recovery", async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "compact-args-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const run = (args: string[]) =>
      spawnSync(process.execPath, ["scripts/ingest.ts", "compact", ...args], {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: dir, GITHUB_ACTIONS: "", GITHUB_STEP_SUMMARY: "" },
      });
    const decision = ["--accept-missing", "2026-01-01"];
    assert.match(run(["ea", "usgs", ...decision]).stderr, /usage: ingest.ts/);
    assert.match(run(["ea", "--accept-missing", "2026-02-30"]).stderr, /UTC day/);
    assert.match(run(["ea", ...decision]).stderr, /requires a station list/);
    assert.equal(run(["ea", "--unattended"]).status, 0);
  });

  it("refuses what a step can't run", () => {
    const decision = "--keep-archive 2026-01-01 --sha256 " + "a".repeat(64);
    assert.match(
      commandProblems(words("backfill usgs all 2025 2026 " + decision), 180)[0],
      /manual compact/,
    );
    assert.match(commandProblems(words("compact ea --recover-day 2026-01-01"), 180)[0], /sha256/);
    assert.deepEqual(commandProblems(words("compact ea " + decision), 180), []);
    assert.match(commandProblems(words("teleport ea"), 180)[0], /not a command/);
    assert.match(commandProblems(words("compact --days 6"), 180)[0], /takes 1 arguments, not 0/);
    assert.match(commandProblems(words("compact nope"), 180)[0], /Unknown source/);
    assert.match(commandProblems(words("publish"), 0)[0], /timeout/);
    assert.match(commandProblems(words("publish"), 361)[0], /timeout/);
    assert.deepEqual(commandProblems(words("compact ea --days 6"), 180), []);
    assert.match(commandProblems(words("drop gesla -- --dry-run"), 180)[0], /can't hold --/);
    assert.deepEqual(commandProblems(words("withhold ea"), 180), []);
    assert.match(commandProblems(words("requalify ea all"), 180)[0], /takes 4 arguments, not 2/);
    assert.match(commandProblems(words("compact ea --rebuild-bound"), 180)[0], /Unknown option/);
    assert.match(commandProblems(words("stations ea"), 180)[0], /--no-publish/);
    assert.deepEqual(commandProblems(words("stations ea --no-publish"), 180), []);
  });
});

describe("migration problems", () => {
  const one = (step: Migration["steps"][number]) => problems(steps(step));
  it("refuses decisions and dry runs a step can't make", () => {
    assert.deepEqual(problems(steps()), ["no steps"]);
    assert.match(
      problems(steps({ check: "c", verify: ok }, { ingest: "compact ea" }))[0],
      /first step is a check/,
    );
    assert.match(one({ ingest: "withhold ea --accept-withheld" })[0], /--accept-withheld/);
    for (const separator of [" ", "="]) {
      assert.match(
        one({ ingest: "compact ea --accept-missing" + separator + "2026-01-01" })[0],
        /a step can't pass --accept-missing/,
      );
    }
    assert.match(one({ ingest: "drop gesla --dry-run" })[0], /--dry-run/);
  });

  it("refuses a withhold or drop with no prune of both files after it", () => {
    const prunes: Migration["steps"] = [{ ingest: "matches --prune" }, { ingest: "links --prune" }];
    assert.deepEqual(problems(steps({ ingest: "withhold ea" }, ...prunes)), []);
    assert.deepEqual(problems(steps({ ingest: "drop gesla" }, ...prunes.toReversed())), []);
    assert.deepEqual(problems(steps({ ingest: "compact ea" })), []);
    assert.deepEqual(one({ ingest: "withhold ea" }), [
      "withhold ea: follow it with a `matches --prune` step",
      "withhold ea: follow it with a `links --prune` step",
    ]);
    assert.deepEqual(problems(steps(...prunes, { ingest: "drop gesla" })).length, 2);
    assert.deepEqual(
      problems(steps({ ingest: "withhold ea" }, { ingest: "matches" }, prunes[1]!)),
      ["withhold ea: follow it with a `matches --prune` step"],
    );
    assert.deepEqual(
      problems(steps({ ingest: "withhold ea" }, ...prunes, { ingest: "drop gesla" }, prunes[0]!)),
      ["drop gesla: follow it with a `links --prune` step"],
    );
  });

  it("refuses a budget that can end a requalify before it's done", () => {
    assert.deepEqual(one({ ingest: "requalify ea all 2020 2027" }), []);
    assert.match(one({ ingest: "requalify ea all 2020 2027 --budget 0" })[0], /--budget/);
    assert.match(one({ ingest: "analyze ea --all --requalify" })[0], /--budget/);
    assert.deepEqual(
      one({ ingest: "analyze ea --all --requalify --budget 240", timeout: 240 }),
      [],
    );
  });

  it("refuses a budgeted backfill, which nothing takes up after its step", () => {
    assert.deepEqual(one({ ingest: "backfill coops all 2024 2025" }), []);
    assert.match(one({ ingest: "backfill coops all 2024 2025 --budget 500" })[0], /--budget/);
    assert.match(
      one({ ingest: "backfill coops all 2024 2025 --budget 9 --resume" })[0],
      /--resume/,
    );
  });

  it("refuses --with-inactive on named stations, as ingest does", () => {
    assert.match(
      one({ ingest: "backfill coops 8574680 1990 1991 --refetch --with-inactive" })[0],
      /--with-inactive goes with `all`/,
    );
    assert.deepEqual(one({ ingest: "backfill coops all 1990 1991 --refetch --with-inactive" }), []);
  });

  it("finds every migration in src/migrations runnable", async () => {
    for (const [id, migration] of await loadMigrations())
      assert.deepEqual(problems(migration), [], id);
  });

  // A fill-value erratum pruned to no stations, or retired, mustn't stop the migrations from loading.
  it("gives a fill-value erratum that's gone or names no stations no refetch step", () => {
    const sources = (from: typeof errata) => refetchSteps(from).map((s) => s.ingest.split(" ")[1]);
    assert.deepEqual(sources(errata), [
      "cco",
      "cdec",
      "cmems",
      "gesla",
      "pegelonline",
      "usace",
      "usgs",
    ]);
    const pruned = errata
      .filter((e) => e.id !== "usgs-fill-values")
      .map((e) => (e.id === "cdec-fill-values" ? { ...e, stations: [], rule: undefined } : e));
    assert.deepEqual(sources(pruned), ["cco", "cmems", "gesla", "pegelonline", "usace"]);
  });

  // The stations of an erratum given by a rule are read from stations.parquet as the step runs, never listed here.
  it("refetches a fill-value erratum given by a rule at the stations stations.parquet lists it at", () => {
    const steps = refetchSteps(errata);
    assert.equal(
      steps.find((s) => s.ingest.startsWith("backfill usace "))?.ingest,
      `backfill usace erratum:usace-fill-values 1982 ${new Date().getUTCFullYear() + 1} --refetch`,
    );
    // CCO's, whose fill values lie inside the span, keeps its list.
    assert.equal(
      steps.find((s) => s.ingest.startsWith("backfill cco "))?.ingest.split(" ")[2],
      errata.find((e) => e.id === "cco-fill-values")!.stations!.join(","),
    );
  });

  it("fails a fill-value source only where it answered nothing for every station with files", () => {
    assert.equal(answeredNothing(3, 3), true);
    assert.equal(answeredNothing(3, 1), false);
    assert.equal(answeredNothing(0, 0), false);
  });

  it("finds the stations a rule erratum's step fetched, from what it lists and the counts", () => {
    const e = errata.find((x) => x.id === "usace-fill-values")!;
    // A 2025 file counting `n` below the span in March and none in other months, or with only April counted.
    const file = (n: number | null, partial = false): SpanFile => {
      const months = Array.from({ length: 12 }, (_, m) =>
        m === 2 ? n : partial && m !== 3 ? null : 0,
      );
      return {
        year: 2025,
        window: [-Infinity, Infinity],
        below_span: months,
        above_span: months.map((c) => (c === null ? null : 0)),
      };
    };
    const uncounted: SpanFile = {
      year: 2025,
      window: [-Infinity, Infinity],
      below_span: null,
      above_span: null,
    };
    const read = {
      files: new Map<string, SpanFile[]>([
        ["usace/sends", [file(5)]],
        ["usace/carried", [uncounted]],
        ["usace/left", [file(0)]],
        // Counted in part and not listed: never listed, so not among those fetched.
        ["usace/other", [file(null, true)]],
        ["usace/empty", []],
      ]),
      errata: new Map([
        ["usace/sends", [e.id]],
        ["usace/carried", [e.id]],
        ["usace/left", []],
        ["usace/other", []],
        ["usace/empty", []],
      ]),
      written: 1,
      published: Date.UTC(2026, 11, 6),
    };
    assert.deepEqual(refetched(read, e), {
      stayed: ["usace/carried", "usace/sends"],
      sending: ["usace/sends"],
      carried: ["usace/carried"],
      left: ["usace/left"],
      uncounted: ["usace/carried"],
      withFiles: 2,
    });
    // The one member answered nothing; a never-listed station counted whole by another backfill doesn't hide it.
    const outage = refetched(
      {
        ...read,
        files: new Map([
          ["usace/a", [uncounted]],
          ["usace/b", [file(0)]],
        ]),
        errata: new Map([
          ["usace/a", [e.id]],
          ["usace/b", []],
        ]),
      },
      e,
    );
    assert.equal(answeredNothing(outage.withFiles, outage.uncounted.length), true);
    // A member whose only file there is a rejected epoch's: no fetch writes it, so the step didn't reach it.
    const rejected = refetched(
      {
        ...read,
        files: new Map([["usace/r", [{ ...file(5), rejected: true }]]]),
        errata: new Map([["usace/r", [e.id]]]),
      },
      e,
    );
    assert.deepEqual([rejected.sending, rejected.withFiles], [["usace/r"], 0]);
  });

  it("judges a fill-value check again while it can't be judged, by one deadline, and fails on what it finds", async () => {
    let calls = 0;
    const unreadable = async () => {
      if (++calls < 3) throw new StoreReadError("the inventory was written after stations.parquet");
      return "judged";
    };
    assert.equal(await untilJudged(unreadable, Date.now() + 60_000, 0), "judged");
    assert.equal(calls, 3);
    // A deadline shared with checks before it: no time left for another try, so the first failure stands.
    calls = 0;
    await assert.rejects(untilJudged(unreadable, Date.now() + 5, 10), StoreReadError);
    assert.equal(calls, 1);
    await assert.rejects(
      untilJudged(
        async () => {
          throw new Error("missing at 1");
        },
        Date.now() + 60_000,
        0,
      ),
      /missing at 1/,
    );
  });

  it("orders migrations by ID", async () => {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    try {
      // A date long after today loads too: a name's date only has to be a real one.
      for (const name of ["20261116-fix-usace.ts", "20261116-fix.ts", "29991231-later.ts"])
        await writeFile(join(dir, name), "export default { description: '', steps: [] }");
      assert.deepEqual(
        (await loadMigrations(pathToFileURL(`${dir}/`))).map(([id]) => id),
        ["20261116-fix", "20261116-fix-usace", "29991231-later"],
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("refuses a file in src/migrations that isn't named to run", async () => {
    for (const name of ["20261116_fix-ea.ts", "20261131-fix.ts", "fix-ea.ts"]) {
      const dir = await mkdtemp(join(tmpdir(), "migrations-"));
      try {
        await writeFile(join(dir, "README.md"), "");
        await writeFile(join(dir, name), "export default {}");
        await assert.rejects(loadMigrations(pathToFileURL(`${dir}/`)), new RegExp(name));
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
});

describe("what a migration touches", () => {
  it("is each source its steps name, and the links and matches files, but not what publish rebuilds", () => {
    const m = steps(
      { ingest: "stations usgs --no-publish" },
      { ingest: "requalify ea all 2026 2027" },
      { ingest: "matches --concurrency 16" },
      { ingest: "links --prune" },
      { ingest: "publish" },
      { check: "c", verify: ok },
    );
    assert.deepEqual(written(m), ["ea", "links", "matches", "usgs"]);
  });

  it("can't clean up moved rows in a step, which would fail while they wait", () => {
    const m = { ...steps({ ingest: "publish" }, { ingest: "misplaced ea" }), touches: ["ea"] };
    assert.deepEqual(declarationProblems("20261207-before", m), []);
    assert.match(declarationProblems("20261208-a", m)[0]!, /leave `misplaced` to Compact daily/);
  });

  it("is declared in full by a migration written since declarations began", () => {
    const m = steps({ ingest: "compact ea" }, { check: "c", verify: ok });
    assert.deepEqual(declarationProblems("20261207-before", m), []);
    assert.deepEqual(declarationProblems("20261208-a", m), ['declare touches: ["ea"]']);
    assert.deepEqual(
      declarationProblems("20261208-a", { ...m, touches: ["ea", "rws", "links"] }),
      [],
    );
    assert.deepEqual(declarationProblems("20261208-a", { ...m, touches: ["nope"] }), [
      "touches lacks ea, which its steps write",
      "touches: nope isn't a source, links or matches",
    ]);
  });

  it("is declared by every migration in src/migrations that has to", async () => {
    for (const [id, migration] of await loadMigrations())
      assert.deepEqual(declarationProblems(id, migration), [], id);
  });
});

describe("the record", () => {
  const all: [string, Migration][] = [
    ["20261101-a", steps({ ingest: "compact ea" }, { check: "c", verify: ok, timeout: 10 })],
    ["20261102-b", steps({ ingest: "requalify usgs all 2026 2027", timeout: 300 })],
  ];
  const empty: Record = { baseline: "", migrations: [] };

  it("runs each step of each migration in order, then nothing", () => {
    let record = empty;
    assert.deepEqual(run(all, record), {
      id: "20261101-a",
      step: 0,
      kind: "ingest",
      args: ["compact", "ea"],
      lane: "store-ea",
      timeout: 180,
    });
    record = done(record, all, "20261101-a", 0, NOW);
    assert.deepEqual(run(all, record), {
      id: "20261101-a",
      step: 1,
      kind: "check",
      lane: "check",
      timeout: 10,
    });
    record = done(record, all, "20261101-a", 1, NOW);
    assert.equal(record.migrations.find((r) => r.id === "20261101-a")?.state, "done");
    assert.equal(run(all, record)?.lane, "store-usgs");
    record = done(record, all, "20261102-b", 0, NOW);
    assert.equal(run(all, record), undefined);
  });

  it("begins with the migrations up to the baseline done, and runs one merged later under an earlier name", () => {
    assert.equal(run(all, begin(all, "20261101-a", NOW))?.id, "20261102-b");
    assert.equal(run(all, begin(all, "20261102-b", NOW)), undefined);
    assert.equal(run(all, begin(all, "", NOW))?.id, "20261101-a");
    const late: [string, Migration][] = [
      ["20261100-late", steps({ ingest: "compact ea" })],
      ...all,
    ];
    // One merged after the record began, under an earlier name, runs.
    assert.equal(run(late, begin(all, "20261102-b", NOW))?.id, "20261100-late");
  });

  it("stops at a migration with fewer steps than its record", () => {
    const shorter: [string, Migration][] = [["20261101-a", steps({ ingest: "compact ea" })]];
    const record = done(empty, all, "20261101-a", 0, NOW);
    assert.match((next(shorter, record) as { stopped: string }).stopped, /record is at step 1/);
  });

  it("holds a failed step until it's retried, then runs it again, or until it's skipped", () => {
    const failed = fail(empty, all, "20261101-a", 0, "exit 1", NOW);
    assert.deepEqual(next(all, failed), {
      run: {
        id: "20261102-b",
        step: 0,
        kind: "ingest",
        args: words("requalify usgs all 2026 2027"),
        lane: "store-usgs",
        timeout: 300,
      },
      more: false,
      failed: [{ id: "20261101-a", error: "exit 1", since: NOW.toISOString() }],
      waiting: [],
      queued: [],
    });
    assert.equal(run(all, retry(failed, "20261101-a", NOW))?.step, 0);
    assert.deepEqual(next(all, skip(failed, all, "20261101-a", NOW)), {
      run: run(all, failed),
      more: false,
      failed: [],
      waiting: [],
      queued: [],
    });
    assert.throws(() => retry(empty, "20261101-a", NOW), /hasn't failed/);
    // A re-run of the failed step's old attempt can't undo the skip, or record a step the row isn't at.
    assert.throws(
      () => done(skip(failed, all, "20261101-a", NOW), all, "20261101-a", 0, NOW),
      /done/,
    );
    assert.throws(() => done(failed, all, "20261101-a", 1, NOW), /at step 0/);
    assert.throws(() => done(empty, all, "20261101-a", 1, NOW), /not started/);
    assert.equal(done(failed, all, "20261101-a", 0, NOW).migrations[0]!.state, "running");
    assert.throws(() => skip(failed, all, "20261130-typo", NOW), /no migration/);
  });

  it("runs a migration merged after one named later has run", () => {
    const later = done(empty, all, "20261102-b", 0, NOW);
    assert.equal(run(all, later)?.id, "20261101-a");
  });

  it("finishes a migration partway through its steps before starting one merged since", () => {
    const late: [string, Migration][] = [
      ["20261100-late", steps({ ingest: "compact ea" })],
      ...all,
    ];
    const partway = done(empty, all, "20261101-a", 0, NOW);
    assert.deepEqual(run(late, partway), {
      id: "20261101-a",
      step: 1,
      kind: "check",
      lane: "check",
      timeout: 10,
    });
  });

  /** Migrations on the sources `of` names, one step each, in name order. */
  const on = (...of: string[]): [string, Migration][] =>
    of.map((s, i) => [
      `2026110${i + 1}-${i}`,
      steps(...s.split(",").map((id) => ({ ingest: `compact ${id}` }))),
    ]);
  const held = (found: ReturnType<typeof next>) => {
    assert.ok(!("stopped" in found));
    return [found.run?.id, found.waiting.map((w) => `${w.id} behind ${w.behind} (${w.over})`)];
  };

  it("holds back what touches a failed migration's sources, whatever its name, and runs the rest", () => {
    const all = on("ea", "usgs", "ea");
    const failed = fail(empty, all, "20261103-2", 0, "exit 1", NOW);
    // The one named earlier touches the same source, so it waits too.
    assert.deepEqual(held(next(all, failed)), [
      "20261102-1",
      ["20261101-0 behind 20261103-2 (ea)"],
    ]);
    const after = done(failed, all, "20261102-1", 0, NOW);
    assert.equal(run(all, after), undefined);
    assert.equal(run(all, retry(after, "20261103-2", NOW))?.id, "20261103-2");
    assert.equal(run(all, skip(after, all, "20261103-2", NOW))?.id, "20261101-0");
  });

  it("keeps migrations behind a waiting one in name order", () => {
    // The second shares ea with the failed first, so the third, sharing usgs with the second, waits for it.
    const all = on("ea", "ea,usgs", "usgs", "bom");
    const failed = fail(empty, all, "20261101-0", 0, "exit 1", NOW);
    assert.deepEqual(held(next(all, failed)), [
      "20261104-3",
      ["20261102-1 behind 20261101-0 (ea)", "20261103-2 behind 20261102-1 (usgs)"],
    ]);
  });

  it("goes on with one under way, ahead of a retried one beside it", () => {
    const two: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "compact ea" }, { ingest: "compact ea" })],
      ["20261102-b", steps({ ingest: "compact bom" }, { ingest: "compact bom" })],
    ];
    const partway = done(
      fail(empty, two, "20261101-a", 0, "exit 1", NOW),
      two,
      "20261102-b",
      0,
      NOW,
    );
    assert.equal(run(two, partway)?.id, "20261102-b");
    const both = retry(partway, "20261101-a", NOW);
    assert.equal(run(two, both)?.id, "20261102-b");
    assert.equal(run(two, done(both, two, "20261102-b", 1, NOW))?.id, "20261101-a");
  });

  it("holds what the record says a migration touched, though its file no longer does", () => {
    const before = on("ea", "ea");
    const failed = fail(empty, before, "20261101-0", 0, "exit 1", NOW);
    assert.deepEqual(failed.migrations[0]!.touches, ["ea"]);
    // The fix leaves only a publish in the failed migration's steps.
    const fixed: [string, Migration][] = [["20261101-0", steps({ ingest: "publish" })], before[1]!];
    assert.deepEqual(held(next(fixed, failed)), [undefined, ["20261102-1 behind 20261101-0 (ea)"]]);
    assert.deepEqual(retry(failed, "20261101-0", NOW).migrations[0]!.touches, ["ea"]);
  });

  it("holds what a migration declares beyond its steps, and the links and matches files", () => {
    const all: [string, Migration][] = [
      ["20261101-a", { ...steps({ ingest: "matches" }), touches: ["matches", "rws"] }],
      ["20261102-b", steps({ ingest: "matches --prune" })],
      ["20261103-c", steps({ ingest: "compact rws" })],
      ["20261104-d", steps({ ingest: "links --prune" }, { ingest: "publish" })],
      // Measured whole, so it reads rws, which is held.
      ["20261105-e", steps({ ingest: "links --concurrency 4" })],
    ];
    const failed = fail(empty, all, "20261101-a", 0, "exit 1", NOW);
    assert.deepEqual(held(next(all, failed)), [
      "20261104-d",
      [
        "20261102-b behind 20261101-a (matches)",
        "20261103-c behind 20261101-a (rws)",
        "20261105-e behind 20261101-a (rws)",
      ],
    ]);
  });

  it("lets one under way finish before a retried one that now shares with it", () => {
    const before: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "compact ea" })],
      ["20261102-b", steps({ ingest: "compact bom" }, { ingest: "compact bom" })],
    ];
    const failed = fail(empty, before, "20261101-a", 0, "exit 1", NOW);
    const partway = done(failed, before, "20261102-b", 0, NOW);
    // The fix to the failed step reaches into the source the other is partway through.
    const fixed: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "compact bom" })],
      before[1]!,
    ];
    const again = retry(partway, "20261101-a", NOW);
    assert.equal(run(fixed, again)?.id, "20261102-b");
    const finished = done(again, fixed, "20261102-b", 1, NOW);
    assert.equal(run(fixed, finished)?.id, "20261101-a");
  });

  it("measures only after what's partway through, and only waits for measuring still to do", () => {
    const all: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "compact ea" }, { ingest: "links" })],
      ["20261102-b", steps({ ingest: "compact bom" }, { ingest: "compact bom" })],
    ];
    // Both fail, the second partway, and both are retried: the second finishes before the first measures.
    const first = fail(done(empty, all, "20261101-a", 0, NOW), all, "20261101-a", 1, "x", NOW);
    const second = fail(done(first, all, "20261102-b", 0, NOW), all, "20261102-b", 1, "x", NOW);
    const both = retryAll(second, NOW);
    assert.equal(run(all, both)?.id, "20261102-b");
    assert.equal(run(all, done(both, all, "20261102-b", 1, NOW))?.id, "20261101-a");
    // Once its measuring is done, a failed later step holds nothing it only read.
    const measured: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "matches" }, { check: "c", verify: ok })],
      ["20261102-b", steps({ ingest: "compact bom" })],
    ];
    const check = fail(
      done(empty, measured, "20261101-a", 0, NOW),
      measured,
      "20261101-a",
      1,
      "x",
      NOW,
    );
    const other = fail(check, measured, "20261102-b", 0, "x", NOW);
    assert.equal(run(measured, retry(other, "20261101-a", NOW))?.id, "20261101-a");
  });

  it("holds a full links measurement while matches is held", () => {
    const all: [string, Migration][] = [
      ["20261101-a", steps({ ingest: "matches" })],
      ["20261102-b", steps({ ingest: "links" })],
    ];
    assert.deepEqual(held(next(all, fail(empty, all, "20261101-a", 0, "x", NOW))), [
      undefined,
      ["20261102-b behind 20261101-a (matches)"],
    ]);
  });

  it("retries every failed migration at once, after a failure they share", () => {
    const all = on("ea", "bom");
    const two = fail(fail(empty, all, "20261101-0", 0, "x", NOW), all, "20261102-1", 0, "x", NOW);
    assert.deepEqual(
      retryAll(two, NOW).migrations.map((r) => r.state),
      ["running", "running"],
    );
    assert.throws(() => retryAll(empty, NOW), /no migration has failed/);
  });

  it("stops every migration while a failed or unfinished one's file is gone", () => {
    const renamed = fail(empty, all, "20261099-old-name", 0, "exit 1", NOW);
    assert.match((next(all, renamed) as { stopped: string }).stopped, /20261099-old-name failed/);
    const partway: Record = {
      baseline: "",
      migrations: [
        { id: "20261099-old-name", step: 1, state: "running", error: null, updated: "" },
      ],
    };
    assert.match((next(all, partway) as { stopped: string }).stopped, /no such file/);
    // Skipping it clears the stop, though its file is gone.
    assert.equal(run(all, skip(partway, all, "20261099-old-name", NOW))?.id, "20261101-a");
    // A done migration whose file is gone is history, and stops nothing.
    const gone: Record = {
      baseline: "",
      migrations: [{ id: "20261099-old-name", step: 1, state: "done", error: null, updated: "" }],
    };
    assert.equal(run(all, gone)?.id, "20261101-a");
  });

  it("stops at a migration that can't run", () => {
    const bad: [string, Migration][] = [["20261101-a", steps({ ingest: "teleport ea" })]];
    assert.match((next(bad, empty) as { stopped: string }).stopped, /can't run/);
  });
});

describe("a fix to a failed migration", () => {
  // `ok` under another text.
  const sees = async (store: string) => void store;
  const original: Migration["steps"] = [
    { ingest: "compact ea" },
    { ingest: "requalify ea 1,2 2020 2021" },
    { check: "c", verify: ok },
  ];
  const other: [string, Migration] = ["20261102-b", steps({ ingest: "compact usgs" })];
  const before: [string, Migration][] = [["20261101-a", steps(...original)], other];
  const edit = (s: Migration["steps"], fixed?: string): [string, Migration][] => [
    ["20261101-a", { ...steps(...s), ...(fixed === undefined ? {} : { fixed }) }],
    other,
  ];
  const empty: Record = { baseline: "", migrations: [] };
  /** Step 1 failed, after step 0 succeeded. */
  const failed = fail(
    done(empty, before, "20261101-a", 0, NOW),
    before,
    "20261101-a",
    1,
    "exit 1",
    NOW,
  );
  const fix = { ingest: "requalify ea 1,2,3 2020 2021" };

  it("records each step and what fixed it with the failure, until a step succeeds", () => {
    const row = failed.migrations.find((r) => r.id === "20261101-a")!;
    assert.deepEqual(row.steps, original.map(print));
    assert.equal(row.fixed, "");
    const next = done(retry(failed, "20261101-a", NOW), before, "20261101-a", 1, NOW);
    assert.deepEqual(
      next.migrations.find((r) => r.id === "20261101-a"),
      {
        id: "20261101-a",
        step: 2,
        state: "running",
        error: null,
        updated: NOW.toISOString(),
        touches: ["ea"],
      },
    );
  });

  it("tells a step by its arguments, its check's name and text, and its timeout", () => {
    const prints = [
      { ingest: "compact ea" },
      { ingest: "compact  ea", timeout: 60 },
      { ingest: "compact usgs" },
      { check: "c", verify: ok },
      { check: "c", verify: sees },
      { check: "d", verify: ok },
      { check: "c", verify: ok, timeout: 10 },
    ].map(print);
    assert.equal(new Set(prints).size, prints.length);
    assert.equal(print({ ingest: " compact   ea " }), prints[0]);
  });

  it("retries one whose failed step changed, or whose `fixed` did", () => {
    const retried = { retry: ["20261101-a"], refused: [] };
    assert.deepEqual(mended(edit([original[0]!, fix, original[2]!]), failed), retried);
    // A longer timeout for a step that ran out of time.
    assert.deepEqual(
      mended(edit([original[0]!, { ...original[1]!, timeout: 300 }, original[2]!]), failed),
      retried,
    );
    // A fix outside the step, which the migration names.
    assert.deepEqual(mended(edit(original, "the adapter reads the new column"), failed), retried);
    // A failed check whose `verify` changed.
    const check = fail(
      done(failed, before, "20261101-a", 1, NOW),
      before,
      "20261101-a",
      2,
      "x",
      NOW,
    );
    assert.deepEqual(
      mended(edit([original[0]!, original[1]!, { check: "c", verify: sees }]), check),
      retried,
    );
  });

  it("leaves one whose failed step and `fixed` are as they failed, whatever else its file changed", () => {
    const none = { retry: [], refused: [] };
    // The same steps from a file that changed elsewhere, as in a comment or an import.
    assert.deepEqual(mended(edit([...original]), failed), none);
    // Another step changed, with no fix to the one that failed: a retry would run the same step.
    assert.deepEqual(
      mended(edit([{ ingest: "compact usgs" }, original[1]!, original[2]!]), failed),
      none,
    );
    // One that isn't failed.
    assert.deepEqual(
      mended(edit([original[0]!, fix, original[2]!]), retry(failed, "20261101-a", NOW)),
      none,
    );
    assert.deepEqual(
      mended(edit([fix, original[1]!, original[2]!]), done(empty, before, "20261101-a", 0, NOW)),
      none,
    );
    // A failure recorded without its steps, as by an earlier build.
    const row = failed.migrations.find((r) => r.id === "20261101-a")!;
    const bare: Record = {
      baseline: "",
      migrations: [{ ...row, steps: undefined, fixed: undefined }],
    };
    assert.deepEqual(mended(edit([original[0]!, fix, original[2]!]), bare), none);
    // One whose file is gone, which stops every migration instead.
    assert.deepEqual(mended([other], failed), none);
  });

  it("refuses a fix that also changes the number of steps or another step, or can't run", () => {
    const why = (s: Migration["steps"], fixed?: string) => {
      const found = mended(edit(s, fixed), failed);
      assert.deepEqual(found.retry, []);
      return found.refused.map((r) => `${r.id}: ${r.why}; ${r.advice}`).join();
    };
    assert.match(
      why([original[0]!, fix]),
      /20261101-a: it has 2 steps, and had 3; put its steps back, or skip it/,
    );
    assert.match(why([...original, original[2]!], "x"), /it has 4 steps, and had 3/);
    // A step put in ahead of the failed one, with the count kept.
    assert.match(
      why([{ ingest: "backfill ea 1" }, original[0]!, original[2]!]),
      /step 0 changed, and only step 1, which failed, can; put step 0 back as it was or, where it still does what it did, retry it; or skip it/,
    );
    // The steps from the failed one on, swapped.
    assert.match(why([original[0]!, original[2]!, original[1]!]), /step 2 changed/);
    // A later check that reads something else under the same name.
    assert.match(why([original[0]!, fix, { check: "c", verify: sees }]), /step 2 changed/);
    assert.match(
      why([original[0]!, original[1]!, { ...original[2]!, timeout: 5 }], "x"),
      /step 2 changed/,
    );
    assert.match(
      why([original[0]!, { ingest: "requalify ea 1,2 2020 2021 --dry-run" }, original[2]!]),
      /can't pass --dry-run; fix its steps, or skip it/,
    );
  });

  it("fails again on the fix without another retry", () => {
    const fixed = edit([original[0]!, fix, original[2]!], "x");
    const again = fail(retry(failed, "20261101-a", NOW), fixed, "20261101-a", 1, "exit 1", NOW);
    assert.deepEqual(mended(fixed, again), { retry: [], refused: [] });
  });

  /**
   * `migrations.ts <command>` against a store whose record has the last migration in src/migrations failed at step
   * 0, with `change` made to the row.
   */
  async function script(command: string[], change: (row: Record["migrations"][0]) => void) {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    try {
      const all = await loadMigrations();
      const id = all.at(-1)![0];
      const record = fail(begin(all, all.at(-2)![0], NOW), all, id, 0, "exit 1", NOW);
      change(record.migrations.find((r) => r.id === id)!);
      await mkdir(dirname(migrationsPath(dir)), { recursive: true });
      await writeFile(migrationsPath(dir), JSON.stringify(record));
      const run = spawnSync(
        process.execPath,
        ["scripts/migrations.ts", ...command.map((c) => (c === "ID" ? id : c))],
        { env: { ...process.env, STILLWELL_STORE: dir, GITHUB_OUTPUT: "" }, encoding: "utf8" },
      );
      const after = JSON.parse(readFileSync(migrationsPath(dir), "utf8")) as Record;
      return { run, row: after.migrations.find((r) => r.id === id)!, all, id };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("is retried by `fixed` when the failed step in src/migrations isn't the one that failed", async () => {
    const { row, run } = await script(["fixed"], (r) => (r.steps![0] = "another"));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(row.state, "running");
    assert.equal(row.retried, true);
    assert.match(run.stdout, /a change since fixed its failed step/);
  });

  it("is left failed by `fixed` as `fail` recorded it, and when the edit changed another step, with why", async () => {
    const same = await script(["fixed"], () => {});
    assert.equal(same.run.status, 0, same.run.stderr);
    assert.equal(same.row.state, "failed");
    const recorded = await script(["fail", "ID", "0", "exit 2"], (r) => delete r.steps);
    assert.deepEqual(
      recorded.row.steps,
      recorded.all.find(([m]) => m === recorded.id)![1].steps.map(print),
    );
    const more = (r: Record["migrations"][0]) => {
      r.steps = ["another", ...r.steps!.slice(1), "one more"];
    };
    const { row, run } = await script(["fixed"], more);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(row.state, "failed");
    assert.match(run.stderr, /isn't retried: it has \d+ steps, and had \d+/);
    const said = await script(["next"], more);
    assert.match(
      said.run.stdout,
      /stopped=.* failed: exit 1 \(an edit since isn't retried: it has \d+ steps, and had \d+; put its steps back, or skip it\)/,
    );
  });

  it("takes a `retry` of one already retried, or of all with none failed, as done", async () => {
    const running = await script(["retry", "ID"], (r) => (r.state = "running"));
    assert.equal(running.run.status, 0, running.run.stderr);
    assert.match(running.run.stdout, /is already running/);
    const all = await script(["retry", "all"], (r) => (r.state = "running"));
    assert.equal(all.run.status, 0, all.run.stderr);
    // One that's done, or that the record doesn't have, is still a mistake.
    assert.notEqual((await script(["retry", "ID"], (r) => (r.state = "done"))).run.status, 0);
    assert.notEqual((await script(["retry", "20991231-none"], () => {})).run.status, 0);
  });

  it("does nothing in a store with no record", async () => {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    try {
      const run = spawnSync(process.execPath, ["scripts/migrations.ts", "fixed"], {
        env: { ...process.env, STILLWELL_STORE: dir },
        encoding: "utf8",
      });
      assert.equal(run.status, 0, run.stderr);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // An older commit's file differs from the one that failed too, and isn't a fix.
  it("is retried only by a run of main's head", async () => {
    const step = parse(
      readFileSync(".github/workflows/migrations.yml", "utf8"),
    ).jobs.plan.steps.find((s: { run?: string }) => s.run?.includes("migrations.ts fixed"));
    assert.equal(step.if, "github.ref == 'refs/heads/main'");
    const dir = await mkdtemp(join(tmpdir(), "migrations-fixed-"));
    try {
      await writeFile(
        join(dir, "git"),
        '#!/bin/sh\n[ -n "$HEAD" ] || exit 2\nprintf "%s\\trefs/heads/main\\n" "$HEAD"\n',
      );
      await writeFile(join(dir, "node"), '#!/bin/sh\necho "ran $*"\n');
      await chmod(join(dir, "git"), 0o755);
      await chmod(join(dir, "node"), 0o755);
      const out = (head: string) =>
        spawnSync("bash", ["-e", "-c", step.run], {
          encoding: "utf8",
          env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_SHA: "abc", HEAD: head },
        });
      assert.equal(out("abc").stdout, "ran scripts/migrations.ts fixed\n");
      const moved = out("def");
      assert.equal(moved.status, 0);
      assert.doesNotMatch(moved.stdout, /^ran/m);
      // A read of main that fails isn't called a move, and the run goes on to plan.
      const unread = out("");
      assert.equal(unread.status, 0);
      assert.match(unread.stdout, /::warning::Couldn't read main's head/);
      assert.doesNotMatch(unread.stdout, /^ran|moved on/m);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("steps taken side by side", () => {
  /** A migration that declares what its step writes, and `more`. */
  const one = (ingest: string, more: string[] = []): Migration => ({
    description: "",
    touches: [ingest.split(" ")[1]!, ...more],
    steps: [{ ingest }, { ingest: "publish" }],
  });
  const all: [string, Migration][] = [
    ["20261101-usgs", one("compact usgs")],
    ["20261102-usgs-gesla", one("compact usgs", ["gesla"])],
    ["20261103-gesla", one("compact gesla")],
    ["20261104-ea", one("compact ea")],
    ["20261105-rws", one("compact rws")],
  ];
  const empty: Record = { baseline: "", migrations: [] };
  const plan = (migrations: [string, Migration][], record: Record) => {
    const found = next(migrations, record);
    if ("stopped" in found) throw new Error(found.stopped);
    return found;
  };
  /** Each run's plan in turn, taking the step it finds, until one finds none. */
  const taken = (migrations: [string, Migration][], from: Record) => {
    let record = from;
    const ids: string[] = [];
    for (let run = 1; ; run++) {
      const found = plan(migrations, record);
      if (!found.run) return { ids, record, found };
      assert.equal(
        found.more,
        plan(migrations, claim(record, migrations, found.run.id, found.run.step, `${run}`, NOW))
          .run !== null,
      );
      record = claim(record, migrations, found.run.id, found.run.step, `${run}`, NOW);
      ids.push(found.run.id);
    }
  };

  it("takes a step of each migration that shares nothing with one before it, and queues the rest in name order", () => {
    const { ids, found } = taken(all, empty);
    assert.deepEqual(ids, ["20261101-usgs", "20261104-ea", "20261105-rws"]);
    // The third shares nothing with the first, and still waits for the second, named before it.
    assert.deepEqual(found.queued, [
      { id: "20261102-usgs-gesla", behind: "20261101-usgs", over: "usgs" },
      { id: "20261103-gesla", behind: "20261102-usgs-gesla", over: "gesla" },
    ]);
    assert.deepEqual(found.waiting, []);
  });

  it("never takes a step a run has taken, and takes the migration's next once that is recorded", () => {
    let { record } = taken(all, empty);
    assert.throws(() => claim(record, all, "20261101-usgs", 0, "9", NOW), /taken by run 1/);
    assert.throws(() => claim(record, all, "20261103-gesla", 1, "9", NOW), /not started/);
    record = done(record, all, "20261101-usgs", 0, NOW);
    assert.equal(record.migrations.find((r) => r.id === "20261101-usgs")?.claimed, undefined);
    // Its own next step, ahead of the one queued behind it.
    assert.deepEqual(
      [plan(all, record).run?.id, plan(all, record).run?.step, plan(all, record).more],
      ["20261101-usgs", 1, false],
    );
    record = done(claim(record, all, "20261101-usgs", 1, "4", NOW), all, "20261101-usgs", 1, NOW);
    assert.equal(plan(all, record).run?.id, "20261102-usgs-gesla");
    assert.throws(() => claim(record, all, "20261101-usgs", 2, "9", NOW), /done at step 2/);
  });

  it("holds what a failed step's migration touches while the others' steps stay taken", () => {
    let { record } = taken(all, empty);
    record = fail(record, all, "20261101-usgs", 0, "exit 1", NOW);
    const found = plan(all, record);
    assert.equal(found.run, null);
    assert.deepEqual(
      found.waiting.map((w) => [w.id, w.behind]),
      [
        ["20261102-usgs-gesla", "20261101-usgs"],
        ["20261103-gesla", "20261102-usgs-gesla"],
      ],
    );
    assert.equal(record.migrations.find((r) => r.id === "20261101-usgs")?.claimed, undefined);
    assert.equal(record.migrations.find((r) => r.id === "20261104-ea")?.claimed, "2");
  });

  it("takes again a step whose run ended without recording it", () => {
    const { record } = taken(all, empty);
    assert.equal(
      release(record, () => false),
      record,
    );
    // A row the claim began goes with it, so a migration whose file is then removed isn't missed.
    const freed = release(record, (run) => run === "2");
    assert.deepEqual(
      freed.migrations.map((r) => [r.id, r.claimed]),
      [
        ["20261101-usgs", "1"],
        ["20261105-rws", "3"],
      ],
    );
    const found = plan(all, freed);
    assert.deepEqual([found.run?.id, found.run?.step], ["20261104-ea", 0]);
    assert.equal(plan(all, claim(freed, all, "20261104-ea", 0, "4", NOW)).run, null);
    // A row with a step recorded, or one retried at its first step, stays, and is taken again.
    const partway = claim(
      done(record, all, "20261104-ea", 0, NOW),
      all,
      "20261104-ea",
      1,
      "5",
      NOW,
    );
    const retried = claim(
      retry(fail(record, all, "20261105-rws", 0, "exit 1", NOW), "20261105-rws", NOW),
      all,
      "20261105-rws",
      0,
      "6",
      NOW,
    );
    for (const [held, id, step] of [
      [partway, "20261104-ea", 1],
      [retried, "20261105-rws", 0],
    ] as const) {
      const row = release(held, (run) => run !== "1").migrations.find((r) => r.id === id);
      assert.deepEqual([row?.state, row?.step, row?.claimed], ["running", step, undefined]);
    }
  });

  it("skips a migration whose step a run has taken, and starts nothing beside that step", () => {
    const { record } = taken(all, empty);
    assert.equal(skipped(record, "20261101-usgs"), false);
    const after = skip(record, all, "20261101-usgs", NOW);
    assert.equal(skipped(after, "20261101-usgs"), true);
    // The step's own result is refused, so the workflow asks `skipped` first.
    assert.throws(() => done(after, all, "20261101-usgs", 0, NOW), /done at step 0/);
    // The run still has the step, so the one that shares its source stays queued, and no step of it is taken.
    assert.equal(plan(all, after).run, null);
    assert.deepEqual(plan(all, after).queued[0], {
      id: "20261102-usgs-gesla",
      behind: "20261101-usgs",
      over: "usgs",
    });
    const over = release(after, (run) => run === "1");
    assert.equal(skipped(over, "20261101-usgs"), true);
    assert.equal(plan(all, over).run?.id, "20261102-usgs-gesla");
    // A measurement, and a migration that declares nothing, hold the rest as long.
    const measure: Migration = {
      description: "",
      touches: ["matches"],
      steps: [{ ingest: "matches" }],
    };
    const undeclared: Migration = { description: "", steps: [{ ingest: "compact ea" }] };
    for (const first of [measure, undeclared]) {
      const pair: [string, Migration][] = [
        ["20261101-first", first],
        ["20261102-rws", one("compact rws")],
      ];
      const going = skip(
        claim(empty, pair, "20261101-first", 0, "1", NOW),
        pair,
        "20261101-first",
        NOW,
      );
      assert.equal(plan(pair, going).run, null);
      assert.equal(
        plan(
          pair,
          release(going, () => true),
        ).run?.id,
        "20261102-rws",
      );
    }
    // One with no step taken has nothing going, and holds nothing.
    assert.equal(plan(all, skip(empty, all, "20261101-usgs", NOW)).run?.id, "20261102-usgs-gesla");
  });

  it("runs a migration that declares nothing it touches alone, as its checks may read any source", () => {
    const undeclared: Migration = { description: "", steps: [{ ingest: "publish" }] };
    const mixed: [string, Migration][] = [
      ["20261101-usgs", one("compact usgs")],
      ["20261102-ea", one("compact ea")],
      ["20261103-undeclared", undeclared],
      ["20261104-empty", { ...undeclared, touches: [] }],
      ["20261105-rws", one("compact rws")],
    ];
    const first = taken(mixed, empty);
    assert.deepEqual(first.ids, ["20261101-usgs", "20261102-ea"]);
    assert.deepEqual(
      first.found.queued.map((q) => [q.id, q.behind]),
      [
        ["20261103-undeclared", "20261101-usgs"],
        ["20261104-empty", "20261103-undeclared"],
        ["20261105-rws", "20261103-undeclared"],
      ],
    );
    // Once those before it are done it runs with nothing beside it.
    let record = first.record;
    for (const id of first.ids)
      for (const step of [0, 1]) {
        if (step) record = claim(record, mixed, id, step, "7", NOW);
        record = done(record, mixed, id, step, NOW);
      }
    assert.deepEqual(taken(mixed, record).ids, ["20261103-undeclared"]);
  });

  it("measures links or matches whole with no source's step taken, and takes none while it measures", () => {
    const measure: Migration = {
      touches: ["links", "matches"],
      description: "",
      steps: [{ ingest: "matches" }, { ingest: "links" }],
    };
    const prune: Migration = {
      description: "",
      touches: ["links"],
      steps: [{ ingest: "links --prune" }],
    };
    const before: [string, Migration][] = [
      ["20261101-usgs", one("compact usgs")],
      ["20261102-measure", measure],
      ["20261103-ea", one("compact ea")],
      ["20261104-prune", prune],
    ];
    // The measurement waits for the source before it, and holds the source and the links file after it.
    const first = taken(before, empty);
    assert.deepEqual(first.ids, ["20261101-usgs"]);
    assert.deepEqual(
      first.found.queued.map((q) => [q.id, q.behind, q.over]),
      [
        ["20261102-measure", "20261101-usgs", "usgs"],
        ["20261103-ea", "20261102-measure", "ea"],
        ["20261104-prune", "20261102-measure", "links"],
      ],
    );
    // A migration that only reads matches waits for one that writes it, and the other way round.
    const links: Migration = { description: "", touches: ["links"], steps: [{ ingest: "links" }] };
    const matches: Migration = {
      description: "",
      touches: ["matches"],
      steps: [{ ingest: "matches --prune" }],
    };
    for (const pair of [
      [
        ["20261101-links", links],
        ["20261102-matches", matches],
      ],
      [
        ["20261101-matches", matches],
        ["20261102-links", links],
      ],
    ] as [string, Migration][][])
      assert.deepEqual(taken(pair, empty).ids, [pair[0]![0]]);
  });
});

describe("the stopped job", () => {
  const script: string = parse(readFileSync(".github/workflows/migrations.yml", "utf8")).jobs
    .stopped.steps[0].run;
  const NOW = Date.parse("2026-11-28T12:00:00Z");
  const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();
  /** The `gh` calls the job's script makes at NOW with no issue open. */
  async function calls(
    env: { ID?: string; STOPPED?: string; SINCE?: string },
    open = "",
    { fails = "", status = 0 } = {},
  ): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "migrations-stopped-"));
    try {
      const log = join(dir, "gh.log");
      await writeFile(log, "");
      // `issue list` answers with issue 1 where one is open, and `issue view` with its body.
      await writeFile(
        join(dir, "gh"),
        '#!/bin/sh\necho "$1 $2" >> "$GH_LOG"\n[ "$2" != "$FAILS" ] || exit 1\n[ -z "$BODY" ] || case "$2" in list) echo 1 ;; view) echo "$BODY" ;; esac\n',
      );
      // A fixed clock that reads `-d` as the runner's GNU `date` does, failing on a time it can't read.
      await writeFile(
        join(dir, "date"),
        `#!/usr/bin/env node\nconst [flag, time] = process.argv.slice(2);\n` +
          `const ms = flag === "-d" ? Date.parse(time) : ${NOW};\n` +
          `if (Number.isNaN(ms)) process.exit(1);\nconsole.log(Math.floor(ms / 1000));\n`,
      );
      await chmod(join(dir, "gh"), 0o755);
      await chmod(join(dir, "date"), 0o755);
      const run = spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          GH_LOG: log,
          GITHUB_STEP_SUMMARY: join(dir, "summary"),
          ID: "",
          STOPPED: "",
          SINCE: "",
          WAITING: "",
          BODY: open,
          FAILS: fails,
          FAILED: "Help.",
          ...env,
        },
      });
      assert.equal(run.status, status, run.stderr);
      return readFileSync(log, "utf8");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const STOPPED = "20261101-a failed: exit 1";

  it("opens an issue once a failed step's stop is 2 hours old", async () => {
    assert.doesNotMatch(await calls({ STOPPED, SINCE: ago(7199) }), /issue create/);
    assert.match(await calls({ STOPPED, SINCE: ago(7200) }), /issue create/);
  });

  it("opens one at once for a stop with no time, or one it can't read", async () => {
    assert.match(await calls({ STOPPED: "no record" }), /issue create/);
    assert.match(await calls({ STOPPED, SINCE: "unknown" }), /issue create/);
  });

  it("leaves issues alone when the run takes a step and nothing has failed", async () => {
    assert.equal(await calls({ ID: "20261101-a" }), "");
  });

  it("rewrites an open issue and comments when the failures change, and not otherwise", async () => {
    const body = (failures: string) => `Migrations have failed since x: ${failures}. Help. More.`;
    const same = await calls({ STOPPED, SINCE: ago(1) }, body(STOPPED));
    assert.doesNotMatch(same, /issue (edit|comment)/);
    // One of two it names is gone.
    const gone = await calls({ STOPPED, SINCE: ago(1) }, body(`${STOPPED}; 20261102-b failed: x`));
    assert.match(gone, /issue comment\nissue edit/);
  });

  it("keeps a run that takes a step green when an issue call fails, and not one that takes none", async () => {
    const taking = { ID: "20261102-b", STOPPED, SINCE: ago(7200) };
    for (const fails of ["list", "create"]) await calls(taking, "", { fails });
    for (const fails of ["view", "comment", "edit"]) await calls(taking, "another", { fails });
    for (const fails of ["list", "create"])
      await calls({ STOPPED, SINCE: ago(7200) }, "", { fails, status: 1 });
    // A comment that fails leaves the body as it was, so the next run says it again.
    assert.doesNotMatch(await calls(taking, "another", { fails: "comment" }), /issue edit/);
  });

  it("opens one for a failed migration while another's step runs", async () => {
    assert.match(await calls({ ID: "20261102-b", STOPPED, SINCE: ago(7200) }), /issue create/);
  });
});

describe("migrations.ts next", () => {
  it("names every failure and what waits, with the oldest failure's time", async () => {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    try {
      const all = await loadMigrations();
      const [older, newer] = ["20261129-coops-verified-flags", "20261202-unmarked-zero-steps"];
      let record = begin(all, all.at(-1)![0], NOW);
      record = fail(record, all, newer!, 0, "second", new Date("2026-11-16T02:00:00Z"));
      record = fail(record, all, older!, 0, "first", new Date("2026-11-16T01:00:00Z"));
      await mkdir(dirname(migrationsPath(dir)), { recursive: true });
      await writeFile(migrationsPath(dir), JSON.stringify(record));
      const found = spawnSync(process.execPath, ["scripts/migrations.ts", "next"], {
        env: { ...process.env, STILLWELL_STORE: dir, GITHUB_OUTPUT: "" },
        encoding: "utf8",
      });
      assert.equal(found.status, 0, found.stderr);
      assert.match(
        found.stdout,
        new RegExp(`stopped=${older} failed: first; ${newer} failed: second`),
      );
      assert.match(found.stdout, /stopped_since=2026-11-16T01:00:00.000Z/);
      assert.match(found.stdout, /^waiting=$/m);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("migrations.ts next --claim", () => {
  // Async, so the server below can answer the script.
  const script = (args: string[], env: NodeJS.ProcessEnv) =>
    new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, ["scripts/migrations.ts", ...args], {
        env: { ...process.env, GITHUB_OUTPUT: "", GH_TOKEN: "", GITHUB_REPOSITORY: "", ...env },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (status) => resolve({ status, stdout, stderr }));
    });

  it("names the run in the record, frees a step whose run ended, and records nothing of a step skipped as it ran", async () => {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    // Run 2 has ended, GitHub fails on run 3, and any other is under way.
    const server = createServer((req, res) => {
      const run = req.url?.split("/").at(-1);
      res.statusCode = run === "3" ? 500 : 200;
      res.end(JSON.stringify({ status: run === "2" ? "completed" : "in_progress" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    const github = {
      STILLWELL_STORE: dir,
      GH_TOKEN: "t",
      GITHUB_REPOSITORY: "o/r",
      GITHUB_API_URL: `http://127.0.0.1:${port}`,
    };
    try {
      const all = await loadMigrations();
      // Neither declares what it touches, so the second waits for the first.
      const [usgs, dwr] = [
        "20261201-usgs-lock-gages-and-columbus-datum",
        "20261203-dwr-corrected-files",
      ];
      const started = begin(all, all.at(-1)![0], NOW);
      const record: Record = {
        ...started,
        migrations: started.migrations.filter((r) => ![usgs, dwr].includes(r.id)),
      };
      await mkdir(dirname(migrationsPath(dir)), { recursive: true });
      await writeFile(migrationsPath(dir), JSON.stringify(record));
      const read = async () =>
        (JSON.parse(await readFile(migrationsPath(dir), "utf8")) as Record).migrations;
      const rows = async () =>
        (await read()).filter((r) => r.claimed).map((r) => [r.id, r.step, r.claimed]);

      // Without --claim, it writes nothing.
      const dry = await script(["next"], github);
      assert.match(dry.stdout, new RegExp(`^id=${usgs}$`, "m"));
      assert.deepEqual(await rows(), []);

      const second = await script(["next", "--claim", "2"], github);
      assert.equal(second.status, 0, second.stderr);
      assert.match(second.stdout, new RegExp(`^id=${usgs}$`, "m"));
      assert.match(second.stdout, /^more=$/m);
      assert.deepEqual(await rows(), [[usgs, 0, "2"]]);
      // Run 2 has ended with its step unrecorded, so run 3 takes it.
      const third = await script(["next", "--claim", "3"], github);
      assert.match(third.stdout, new RegExp(`^id=${usgs}$`, "m"));
      assert.deepEqual(await rows(), [[usgs, 0, "3"]]);
      // GitHub can't say whether run 3 has ended, so its step stays taken, and nothing else is free.
      const fourth = await script(["next", "--claim", "4"], github);
      assert.equal(fourth.status, 0, fourth.stderr);
      assert.match(fourth.stdout, /^id=$/m);
      assert.match(fourth.stderr, /::warning::run 3: GitHub answered 500/);
      assert.deepEqual(await rows(), [[usgs, 0, "3"]]);
      const list = await script(["list"], github);
      assert.match(list.stdout, new RegExp(`^${usgs}\trunning, step 0, taken by run 3$`, "m"));
      assert.match(
        list.stdout,
        new RegExp(`^${dwr}\tnot started, queued behind ${usgs} \\(everything, .*\\)$`, "m"),
      );

      // A recorded step says whether anything has failed or is stopped by then.
      const recorded = await script(["done", usgs, "0"], github);
      assert.equal(recorded.stdout, "clear=true\n");
      await writeFile(
        migrationsPath(dir),
        JSON.stringify(fail({ ...record, migrations: await read() }, all, dwr, 0, "x", NOW)),
      );
      await script(["next", "--claim", "5"], github);
      assert.deepEqual(await rows(), [[usgs, 1, "5"]]);
      // Skipped while run 5 has its step: neither result of that step undoes the skip.
      assert.equal((await script(["skip", usgs], github)).status, 0);
      const row = async () => (await read()).find((r) => r.id === usgs);
      assert.deepEqual(
        [(await row())?.state, (await row())?.error, (await row())?.claimed],
        ["done", "skipped", "5"],
      );
      // The other migration is still failed, and the step's result ends the claim.
      const held = await readFile(migrationsPath(dir), "utf8");
      for (const [result, out] of [
        ["fail", "skipped=true\n"],
        ["done", "clear=false\n"],
      ] as const) {
        // Each from the record as the skip left it, with the run's claim.
        await writeFile(migrationsPath(dir), held);
        const late = await script([result, usgs, "1"], github);
        assert.equal(late.status, 0, late.stderr);
        assert.match(late.stderr, /was skipped while step 1 ran/);
        assert.equal(late.stdout, out);
        assert.deepEqual(
          [(await row())?.state, (await row())?.error, (await row())?.step, (await row())?.claimed],
          ["done", "skipped", 1, undefined],
        );
      }
    } finally {
      server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("migrations.ts list", () => {
  it("fails on a store with no record, rather than call every migration not started", async () => {
    const dir = await mkdtemp(join(tmpdir(), "migrations-"));
    try {
      const run = spawnSync(process.execPath, ["scripts/migrations.ts", "list"], {
        env: { ...process.env, STILLWELL_STORE: dir },
        encoding: "utf8",
      });
      assert.notEqual(run.status, 0);
      assert.match(run.stderr, /no record at .*set STILLWELL_STORE/);
      assert.doesNotMatch(run.stdout, /not started/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
