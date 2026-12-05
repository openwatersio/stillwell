import assert from "node:assert/strict";
import { migrationsPath } from "../src/store/paths.ts";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
  declarationProblems,
  done,
  fail,
  loadMigrations,
  next,
  problems,
  retry,
  retryAll,
  skip,
  written,
} from "../src/jobs/migrations.ts";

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

  it("refuses what a step can't run", () => {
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
    assert.match(
      declarationProblems("20261208-a", m)[0]!,
      /run `misplaced` from the Ingest workflow/,
    );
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
      failed: [{ id: "20261101-a", error: "exit 1", since: NOW.toISOString() }],
      waiting: [],
    });
    assert.equal(run(all, retry(failed, "20261101-a", NOW))?.step, 0);
    assert.deepEqual(next(all, skip(failed, all, "20261101-a", NOW)), {
      run: run(all, failed),
      failed: [],
      waiting: [],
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
    await calls({ STOPPED, SINCE: ago(7200) }, "", { fails: "list", status: 1 });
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
