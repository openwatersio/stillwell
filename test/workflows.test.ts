import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { INGEST_OPTIONS } from "../src/ingest-options.ts";
import { commandProblems, laneOf } from "../src/jobs/commands.ts";

type Step = { uses?: string; run?: string; with?: Record<string, string | boolean> };

describe("publishing jobs", () => {
  // A run's own checkout can predate a source's registration, and publishing
  // from it would drop that source's stations from stations.parquet.
  for (const [file, job] of [
    ["monthly.yml", "publish"],
    ["compact-daily.yml", "publish"],
    ["publish.yml", "publish"],
  ] as const)
    it(`${file} ${job} checks out main as it is when the job starts`, () => {
      const workflow = parse(readFileSync(`.github/workflows/${file}`, "utf8"));
      const steps: Step[] | undefined = workflow.jobs[job]?.steps;
      assert.ok(steps, `${file} has a ${job} job`);
      const checkouts = steps.filter((s) => s.uses?.startsWith("actions/checkout@"));
      assert.deepEqual(
        checkouts.map((s) => s.with?.ref),
        ["main"],
      );
    });
});

describe("CI", () => {
  it("deploys on a push though a pull-request-only job up its chain is skipped, and only after its needs pass", () => {
    type Job = { needs?: string | string[]; if?: string };
    const jobs: Record<string, Job> = parse(readFileSync(".github/workflows/ci.yml", "utf8")).jobs;
    const needs = (name: string) => [jobs[name]?.needs ?? []].flat();
    const chain = (name: string): string[] => needs(name).flatMap((n) => [n, ...chain(n)]);
    const deploy = jobs.deploy!;
    // A job skipped on a push anywhere up the chain skips deploy unless its condition sets a status function.
    if (chain("deploy").some((n) => jobs[n]?.if?.includes("pull_request")))
      assert.match(deploy.if ?? "", /^!cancelled\(\) && /);
    for (const n of needs("deploy"))
      assert.ok(deploy.if?.includes(`needs.${n}.result == 'success'`), `deploy waits on ${n}`);
  });
});

describe("Canary", () => {
  const workflow = parse(readFileSync(".github/workflows/canary.yml", "utf8"));

  it("queues the weekly triggers together until the first one has a result", () => {
    assert.match(workflow.jobs.canary.if, /github.ref == 'refs\/heads\/main'/);
    assert.deepEqual(workflow.concurrency, {
      group: "canary-${{ github.ref }}",
      "cancel-in-progress": false,
      queue: "max",
    });
    assert.match(workflow["run-name"], /inputs\.weekly.*Weekly Canary/);
    assert.equal(workflow.on.workflow_dispatch.inputs.weekly.default, false);
    assert.match(
      workflow.jobs.gate.steps[0].env.WEEKLY,
      /github.event_name == 'schedule'.*inputs\.weekly/,
    );
  });

  it("lets a hung step fail before GitHub cancels the entire job", () => {
    for (const job of [workflow.jobs.gate, workflow.jobs.canary]) {
      const limits: number[] = job.steps.map(
        (step: { "timeout-minutes": number }) => step["timeout-minutes"],
      );
      assert.ok(limits.every((n) => n > 0));
      assert.ok(limits.reduce((a, b) => a + b, 0) < job["timeout-minutes"]);
    }
  });

  it("retries a failed weekly probe, honors cancellation and allows manual probes", () => {
    const script = workflow.jobs.gate.steps[0].run;
    const gate = (result: string, weekly = true, attempt = 1, earlyMonday = false) => {
      const dir = mkdtempSync(join(tmpdir(), "canary-gate-"));
      const file = join(dir, "output");
      try {
        const run = spawnSync(
          "bash",
          [
            "-e",
            "-c",
            `
        date() {
          if [ "$3" = '7 hours ago' ]; then
            if [ "$EARLY" = true ]; then echo "2026-12-06 7"; else echo "2026-12-08 2"; fi
          elif [ "$3" = '2026-12-08 1 days ago' ]; then echo 2026-12-07T07:00:00Z
          elif [ "$3" = '2026-12-06 6 days ago' ]; then echo 2026-11-30T07:00:00Z
          else exit 1; fi
        }
        timeout() {
          echo "$@" >&2
          [ "$RESULT" != timeout ] || return 124
          [ "$RESULT" != 504 ] || return 1
          echo "$RESULT"
        }
        ${script}
      `,
          ],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              GITHUB_OUTPUT: file,
              WEEKLY: String(weekly),
              ATTEMPT: String(attempt),
              RESULT: result,
              EARLY: String(earlyMonday),
              GH_REPO: "openwatersio/stillwell",
            },
          },
        );
        assert.equal(run.status, 0, run.stderr);
        if (weekly && attempt === 1) {
          assert.match(run.stderr, /90s gh api .*--paginate .*branch=main .*status=completed/);
          assert.ok(
            run.stderr.includes(`created=>=${earlyMonday ? "2026-11-30" : "2026-12-07"}T07:00:00Z`),
          );
          assert.match(run.stderr, /display_title == "Weekly Canary".*conclusion/);
        } else assert.equal(run.stderr, "");
        return readFileSync(file, "utf8").trim();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    for (const outcome of ["failure", "timed_out", "timeout", "504", "", "failure\nsuccess"])
      assert.equal(gate(outcome), "run=true", outcome);
    assert.equal(gate("success\nfailure", true, 1, true), "run=false");
    assert.equal(gate("success"), "run=false");
    assert.equal(gate("cancelled"), "run=false");
    assert.equal(gate("success", false), "run=true");
    assert.equal(gate("success", true, 2), "run=true");
  });
});

describe("Compact daily", () => {
  it("drops each source's misplaced rows after its compaction, a failed one too", () => {
    const workflow = parse(readFileSync(".github/workflows/compact-daily.yml", "utf8"));
    const steps: (Step & { id?: string; run?: string; if?: string })[] =
      workflow.jobs.compact.steps;
    const at = (command: string) => steps.findIndex((s) => s.run?.startsWith(command));
    const drop = at('node scripts/ingest.ts misplaced "$SOURCE" --unattended');
    const compact = at("node scripts/ingest.ts compact");
    assert.ok(compact >= 0 && drop > compact);
    assert.ok(steps[compact]!.run!.includes("--unattended"));
    // Not where the checkout of main or its install failed.
    const install = steps[drop - 1]!;
    assert.equal(install.run, "npm ci");
    assert.equal(install.id, "install");
    assert.equal(install.if, "${{ !cancelled() && steps.main.outcome == 'success' }}");
    assert.equal(steps[drop]!.if, "${{ !cancelled() && steps.install.outcome == 'success' }}");
    // From main as it is then, so its migrations are the ones merged by then.
    const checkout = steps.slice(0, drop).findLast((s) => s.uses?.startsWith("actions/checkout@"));
    assert.equal(checkout?.with?.ref, "main");
    assert.equal(checkout?.id, "main");
  });

  it("asks the source about held rows after misplaced, a failed compaction too, within the job's limit", () => {
    const workflow = parse(readFileSync(".github/workflows/compact-daily.yml", "utf8"));
    const job = workflow.jobs.compact;
    const steps: (Step & {
      run?: string;
      if?: string;
      env?: Record<string, string>;
      "timeout-minutes"?: number;
    })[] = job.steps;
    const at = (command: string) => steps.findIndex((s) => s.run?.startsWith(command));
    const drop = at('node scripts/ingest.ts misplaced "$SOURCE"');
    const verify = at('node scripts/ingest.ts verify "$SOURCE" --budget 30 --unattended');
    assert.ok(drop >= 0 && verify > drop);
    assert.equal(steps[verify]!.if, "${{ !cancelled() && steps.install.outcome == 'success' }}");
    // Its own deadline is 30 minutes; the step's limit leaves the save after it.
    assert.ok(steps[verify]!["timeout-minutes"]! > 30);
    for (const key of ["USGS_API_KEY", "CCO_API_KEY", "CCO_REFERER"])
      assert.equal(steps[verify]!.env?.[key], `\${{ secrets.${key} }}`);
    // The gate's skip covers it: it's in the job the gate guards.
    assert.equal(job.if, "needs.gate.outputs.run == 'true'");
    const limits = steps.map((s) => (s as { "timeout-minutes"?: number })["timeout-minutes"] ?? 0);
    assert.ok(limits.reduce((a, b) => a + b, 0) + 10 <= job["timeout-minutes"]);
  });
});

describe("store", () => {
  // The bucket moves by changing the repository variable, so a step that names
  // one would keep writing the old bucket after the move.
  it("every step that writes the store reads its bucket from STILLWELL_BUCKET", () => {
    for (const file of readdirSync(".github/workflows")) {
      const text = readFileSync(`.github/workflows/${file}`, "utf8");
      for (const [, value] of text.matchAll(/STILLWELL_STORE:[ \t]*(.*)/g))
        if (value!.startsWith("s3:"))
          assert.equal(value!.trim(), "s3://${{ vars.STILLWELL_BUCKET }}", file);
    }
  });
});

describe("Publish", () => {
  const workflow = () => parse(readFileSync(".github/workflows/publish.yml", "utf8"));

  it("publishes when a merge changes the definitions", () => {
    assert.deepEqual(workflow().on, {
      push: {
        branches: ["main"],
        paths: ["src/store/files.ts", ".github/workflows/publish.yml"],
      },
    });
    const { publish } = workflow().jobs;
    assert.equal(publish.concurrency.group, "store");
    assert.equal(publish.environment, "lake");
    assert.ok(
      publish.steps.some((s: { run?: string }) => s.run === "node scripts/ingest.ts publish"),
    );
  });

  // `workflow_run` names a workflow, so a rename would stop the deploy without an error.
  it("is followed by a site deploy", () => {
    const site = parse(readFileSync(".github/workflows/site.yml", "utf8"));
    assert.ok(site.on.workflow_run.workflows.includes(workflow().name));
  });

  // The path filter sees only the files it names, so a definition read from another file
  // could change without a publish.
  it("watches the only file the definitions come from", () => {
    const source = readFileSync("src/store/files.ts", "utf8");
    // Prettier starts each import and re-export at a line's start, and ends a long one with `} from`.
    assert.doesNotMatch(source, /^(import\b|(export|\}).*\bfrom ["'])|\bimport\(|\brequire\(/m);
  });
});

describe("Migrations", () => {
  it("writes the record one job at a time, and holds no group while a step waits or runs", () => {
    const workflow = parse(readFileSync(".github/workflows/migrations.yml", "utf8"));
    // A group over the whole run would keep every other migration waiting on one step.
    assert.equal(workflow.concurrency, undefined);
    const group = { group: "migrations", "cancel-in-progress": false, queue: "max" };
    assert.deepEqual(workflow.jobs.plan.concurrency, group);
    assert.deepEqual(workflow.jobs.record.concurrency, group);
    assert.equal(workflow.jobs.step.concurrency.group, "${{ needs.plan.outputs.lane }}");
    // The jobs that start runs leave no token on disk for an install script.
    for (const job of [workflow.jobs.plan, workflow.jobs.record]) {
      const checkout = (job.steps as Step[]).find((s) => s.uses?.startsWith("actions/checkout@"));
      assert.equal(checkout?.with?.["persist-credentials"], false);
    }
    // Two runs that plan together never both open the issue.
    assert.equal(workflow.jobs.stopped.concurrency.group, "migrations-issue");
    // Every other job that runs the script only reads the store.
    const writes = /migrations\.ts"? ("\$ACTION"|next --claim|done|fail|retry|skip|baseline)/;
    for (const [name, job] of Object.entries(workflow.jobs) as [string, { steps: Step[] }][])
      assert.equal(
        job.steps.some((s) => writes.test(s.run ?? "")),
        name === "plan" || name === "record",
        name,
      );
  });

  it("takes its step in the record under its run's ID, and starts a run for a step to take beside it", () => {
    const { plan } = parse(readFileSync(".github/workflows/migrations.yml", "utf8")).jobs;
    const steps: (Step & { id?: string; if?: string; env?: { [key: string]: string } })[] =
      plan.steps;
    const next = steps.find((s) => s.id === "next")!;
    assert.equal(next.run, 'node scripts/migrations.ts next --claim "$GITHUB_RUN_ID"');
    // The token asks GitHub whether the run that took a step has ended.
    assert.equal(next.env?.GH_TOKEN, "${{ github.token }}");
    const start = steps[steps.indexOf(next) + 1]!;
    assert.equal(start.if, "steps.next.outputs.more != ''");
    assert.match(start.run ?? "", /^gh workflow run migrations\.yml --ref main \|\| /);
    assert.equal(plan.permissions.actions, "write");
  });

  it("checks out main as it is when the job starts for a publish step only", () => {
    const workflow = parse(readFileSync(".github/workflows/migrations.yml", "utf8"));
    const steps: Step[] = workflow.jobs.step.steps;
    const checkouts = steps.filter((s) => s.uses?.startsWith("actions/checkout@"));
    assert.deepEqual(
      checkouts.map((s) => s.with?.ref),
      ["${{ needs.plan.outputs.lane == 'store' && 'main' || github.sha }}"],
    );
  });
  // A fix merged to main retries its migration with no dispatch, before the run plans its step.
  it("retries a failed migration that a merged change fixed before it plans, whatever started the run", () => {
    const workflow = parse(readFileSync(".github/workflows/migrations.yml", "utf8"));
    const steps: (Step & {
      id?: string;
      run?: string;
      if?: string;
      env?: { [key: string]: string };
    })[] = workflow.jobs.plan.steps;
    const fixed = steps.findIndex((s) => s.run?.includes("node scripts/migrations.ts fixed"));
    const next = steps.findIndex((s) => s.id === "next");
    const dispatched = steps.findIndex((s) => s.run?.includes('"$ACTION" "$MIGRATION"'));
    assert.ok(dispatched >= 0 && dispatched < fixed && fixed < next);
    // Whatever started the run: a push, the schedule or a dispatch.
    assert.doesNotMatch(steps[fixed]!.if!, /event_name|inputs/);
    // The store's, as the plan's has; it asks GitHub nothing, so it takes no token.
    const { GH_TOKEN: _, ...store } = steps[next]!.env!;
    assert.deepEqual(steps[fixed]!.env, store);
  });
});

describe("Monthly's keepalive", () => {
  // GitHub disables a scheduled workflow after 60 days without a commit, so each needs enabling.
  it("enables every workflow that runs on a schedule", () => {
    const steps: { run?: string }[] = parse(readFileSync(".github/workflows/monthly.yml", "utf8"))
      .jobs.keepalive.steps;
    const loop = steps.map((s) => s.run ?? "").join("\n");
    for (const file of readdirSync(".github/workflows").filter((f) => f.endsWith(".yml")))
      if (parse(readFileSync(`.github/workflows/${file}`, "utf8")).on?.schedule)
        assert.match(loop, new RegExp(`\\b${file.replace(".", "\\.")}\\b`), file);
  });
});

describe("Monthly's agency drafts", () => {
  // The drafts read what the publish just wrote, in its group, so no other publish comes between.
  it("follow the publish in its job, keep the drafts as an artifact, and leave the publish standing", () => {
    const { jobs } = parse(readFileSync(".github/workflows/monthly.yml", "utf8"));
    assert.equal(jobs.drafts, undefined);
    const steps: (Step & { id?: string; if?: string; env?: Record<string, string> })[] =
      jobs.publish.steps;
    const publish = steps.findIndex((s) => s.run === "node scripts/ingest.ts publish");
    const drafts = steps.findIndex((s) => s.run?.includes("node scripts/checks-drafts.ts"));
    assert.ok(publish >= 0 && drafts === publish + 1);
    const step = steps[drafts] as (typeof steps)[number] & { "continue-on-error"?: boolean };
    assert.equal(step["continue-on-error"], true);
    assert.equal(step.env?.STILLWELL_STORE, steps[publish].env?.STILLWELL_STORE);
    assert.doesNotMatch(JSON.stringify(jobs.publish), /GH_TOKEN|gh (issue|pr|api)/);
    // The job summary holds the counts, never a draft.
    assert.doesNotMatch(step.run!, /drafts\/\*/);
    // Its own time, inside the job's, so a stalled read can't fail the publish job.
    const timed = step as { "timeout-minutes"?: number };
    const publishing = steps[publish] as { "timeout-minutes"?: number };
    assert.ok(
      publishing["timeout-minutes"]! + timed["timeout-minutes"]! < jobs.publish["timeout-minutes"],
    );
    // A failure is said in the summary.
    const failed = steps[drafts + 1];
    assert.equal(failed.if, `\${{ steps.${step.id}.outcome == 'failure' }}`);
    assert.match(failed.run!, /GITHUB_STEP_SUMMARY/);
    const upload = steps[drafts + 2];
    assert.ok(upload.uses?.startsWith("actions/upload-artifact@"));
    assert.equal(upload.if, `\${{ steps.${step.id}.outcome == 'success' }}`);
    assert.match(String(upload.with?.path), /drafts\//);
  });
});

describe("Apply errata", () => {
  const workflow = () => parse(readFileSync(".github/workflows/apply-errata.yml", "utf8"));

  it("requalifies in each source's group, publishes from main in the store group, and runs once a run", () => {
    const { jobs, concurrency } = workflow();
    assert.equal(concurrency.group, "apply-errata");
    for (const [name, job] of Object.entries(jobs) as [string, { if: string }][])
      assert.match(job.if, /github\.run_attempt == 1/, name);
    assert.match(jobs.apply.concurrency.group, /format\('store-\{0\}', matrix\.source\)/);
    assert.match(jobs.publish.concurrency.group, /'store'/);
    const checkouts = (jobs.publish.steps as Step[]).filter((s) =>
      s.uses?.startsWith("actions/checkout@"),
    );
    assert.deepEqual(
      checkouts.map((s) => s.with?.ref),
      ["main"],
    );
    assert.ok(
      jobs.publish.steps.some((s: { run?: string }) => s.run === "node scripts/ingest.ts publish"),
    );
  });
});

describe("Ingest", () => {
  it("checks out main as it is when the job starts for a publish only", () => {
    const workflow = parse(readFileSync(".github/workflows/ingest.yml", "utf8"));
    const steps: Step[] = workflow.jobs.ingest.steps;
    const checkouts = steps.filter((s) => s.uses?.startsWith("actions/checkout@"));
    assert.deepEqual(
      checkouts.map((s) => s.with?.ref),
      ["${{ needs.group.outputs.command == 'publish' && 'main' || github.sha }}"],
    );
  });
});

describe("pruning the link and match files", () => {
  type Job = {
    if?: string;
    needs?: string[];
    concurrency?: { group: string; queue?: string };
    strategy?: { matrix: { command: string[] } };
    steps: { id?: string; run?: string; env?: Record<string, string> }[];
  };
  const jobs = (file: string): Record<string, Job> =>
    parse(readFileSync(`.github/workflows/${file}`, "utf8")).jobs;

  it("follows an Ingest withhold or drop, but not a dry run, with both prunes in their groups", () => {
    const { group, prune } = jobs("ingest.yml");
    const script = group!.steps.find((s) => s.id === "group")!.run!;
    const outputs = (args: string) => {
      const dir = mkdtempSync(join(tmpdir(), "ingest-group-"));
      try {
        const file = join(dir, "output");
        writeFileSync(file, "");
        const run = spawnSync("bash", ["-e", "-c", script], {
          encoding: "utf8",
          env: { ...process.env, ARGS: args, GITHUB_OUTPUT: file },
        });
        assert.equal(run.status, 0, run.stderr);
        return readFileSync(file, "utf8");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };
    assert.match(outputs("withhold gesla"), /^prune=true$/m);
    assert.match(outputs("drop gesla"), /^prune=true$/m);
    assert.doesNotMatch(outputs("drop gesla --dry-run"), /prune=/);
    assert.match(outputs("drop gesla --first=--dry-run"), /^prune=true$/m);
    assert.doesNotMatch(outputs("backfill gesla all 2020 2021"), /prune=/);
    assert.doesNotMatch(outputs("matches --concurrency 16"), /prune=/);
    assert.deepEqual(prune!.needs, ["group", "ingest"]);
    assert.equal(prune!.if, "needs.group.outputs.prune == 'true'");
    assert.deepEqual(prune!.strategy!.matrix.command, ["matches", "links"]);
    assert.equal(prune!.concurrency!.group, "${{ matrix.command }}");
    assert.equal(prune!.concurrency!.queue, "max");
    assert.match(prune!.steps.at(-1)!.run!, /ingest\.ts "\$COMMAND" --prune$/);
  });
});

describe("Ingest concurrency and fit budget", () => {
  type Job = { steps: { id?: string; run?: string; env?: Record<string, string> }[] };
  const { group, ingest }: Record<string, Job> = parse(
    readFileSync(".github/workflows/ingest.yml", "utf8"),
  ).jobs;
  const step = group!.steps.find((s) => s.id === "group")!;
  const runGroup = (args: string, timeout = "180") => {
    const dir = mkdtempSync(join(tmpdir(), "ingest-budget-"));
    try {
      const file = join(dir, "output");
      writeFileSync(file, "");
      const run = spawnSync("bash", ["-e", "-c", step.run!], {
        encoding: "utf8",
        env: { ...process.env, ARGS: args, TIMEOUT: timeout, GITHUB_OUTPUT: file },
      });
      return { status: run.status, stdout: run.stdout, outputs: readFileSync(file, "utf8") };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const outputs = (args: string, timeout?: string) => {
    const run = runGroup(args, timeout);
    assert.equal(run.status, 0, run.stdout);
    return run.outputs;
  };

  it("serializes every CLI writer with the other jobs that write the same files", () => {
    const commands = [
      "analyze coops",
      "backfill coops all 2020 2021",
      "compact coops",
      "delete-years coops 1 1 2020",
      "drop coops",
      "fit coops",
      "inventory coops",
      "links",
      "matches",
      "misplaced coops",
      "publish",
      "requalify coops all 2020 2021",
      "stations coops --no-publish",
      "steps coops",
      "verify coops --budget 30",
      "withhold coops",
    ];
    const cli = readFileSync("scripts/ingest.ts", "utf8");
    assert.deepEqual(
      [...cli.matchAll(/^  case "([a-z-]+)":/gm)].map((m) => m[1]).sort(),
      commands.map((args) => args.split(" ")[0]),
    );
    for (const args of [
      ...commands,
      "inventory --rebuild-inventory coops",
      "--concurrency 4 inventory coops",
    ]) {
      const words = args.split(" ");
      const command = words[0];
      const expected =
        command === "publish"
          ? "store"
          : command === "links" || command === "matches"
            ? command
            : "store-coops";
      if (command === "stations") assert.equal(runGroup(args).status, 1);
      else assert.match(outputs(args), new RegExp(`^name=${expected}$`, "m"), args);
      assert.equal(laneOf(words), expected, args);
      if (command === "verify")
        assert.match(commandProblems(words, 180).join(" "), /not as a step/, args);
      else if (command !== "fit") assert.deepEqual(commandProblems(words, 180), [], args);
    }
    assert.match(commandProblems(["years", "coops"], 180)[0], /not a command/);
    for (const args of ["publish --concurrency 4", "--concurrency 4 publish"]) {
      assert.match(outputs(args), /^command=publish$/m);
      assert.equal(laneOf(args.split(" ")), "store");
    }
  });

  it("gives a fit without one 120 minutes, or what the timeout leaves", () => {
    assert.match(outputs("fit pegelonline"), /^budget=120$/m);
    assert.match(outputs("fit pegelonline --concurrency 4", "360"), /^budget=120$/m);
    assert.match(outputs("fit smhi 2130", "100"), /^budget=70$/m);
    assert.match(outputs("fit smhi", "31"), /^budget=1$/m);
    // After the terminator it is a station's name.
    assert.match(outputs("fit smhi -- --budget"), /^budget=120$/m);
  });

  it("leaves a fit's own budget, a fit of every station, and every other command, alone", () => {
    assert.doesNotMatch(outputs("fit pegelonline --budget 300", "360"), /budget=/);
    assert.doesNotMatch(outputs("fit pegelonline --budget=0"), /budget=/);
    assert.doesNotMatch(outputs("fit pegelonline\t--budget 0"), /budget=/);
    // Every station again can't resume, so it keeps the whole timeout.
    assert.doesNotMatch(outputs("fit pegelonline --all", "360"), /budget=/);
    assert.doesNotMatch(outputs("backfill gesla all 2020 2021"), /budget=/);
    assert.doesNotMatch(outputs("analyze usgs --requalify"), /budget=/);
    assert.doesNotMatch(outputs("publish", "5"), /budget=/);
  });

  it("refuses a fit it can't budget", () => {
    for (const timeout of ["30", "20", "361", "1100", "180.0", "2e2", " 180", "0180", ""]) {
      const run = runGroup("fit smhi 2130", timeout);
      assert.equal(run.status, 1, timeout);
      assert.match(run.stdout, /::error::A fit without --budget/);
      assert.doesNotMatch(run.outputs, /budget=/);
    }
    // Its own budget, or --all, needs none worked out.
    assert.equal(runGroup("fit smhi --budget 5", "20").status, 0);
    assert.equal(runGroup("fit smhi --all", "20").status, 0);
  });

  it("reads the timeout and passes the budget ahead of the arguments, which then override it", () => {
    assert.equal(step.env!.TIMEOUT, "${{ inputs.timeout }}");
    const run = ingest!.steps.find((s) => s.id === "run")!;
    assert.equal(run.env!.BUDGET, "${{ needs.group.outputs.budget }}");
    assert.match(run.run!, /ingest\.ts \$\{BUDGET:\+--budget "\$BUDGET"\} \$ARGS$/m);
  });
});

it("reports a failed Monthly matches pipeline even when its summary succeeds", () => {
  const { matches } = parse(readFileSync(".github/workflows/monthly.yml", "utf8")).jobs;
  const step = matches.steps.find((s: Step) => s.run?.includes("ingest.ts matches"));
  assert.equal(step.shell, "bash -o pipefail {0}");
  const dir = mkdtempSync(join(tmpdir(), "monthly-matches-"));
  try {
    for (const [node, tee, expected] of [
      [0, 0, 0],
      [7, 0, 7],
      [0, 8, 8],
    ] as const) {
      const summary = join(dir, "summary");
      writeFileSync(summary, "");
      const mock = `node() { echo result; return ${node}; }\ntee() { command tee "$@"; return ${tee}; }`;
      const run = spawnSync("bash", ["-o", "pipefail", "-c", mock + "\n" + step.run], {
        cwd: dir,
        encoding: "utf8",
        env: { GITHUB_STEP_SUMMARY: summary, PATH: process.env.PATH },
      });
      assert.equal(run.status, expected, run.stderr);
      assert.match(readFileSync(summary, "utf8"), /## Level matches\n```\nresult\n```/);
    }
    const unwritable = spawnSync(
      "bash",
      ["-o", "pipefail", "-c", "node() { echo result; }\n" + step.run],
      {
        cwd: dir,
        encoding: "utf8",
        env: { GITHUB_STEP_SUMMARY: dir, PATH: process.env.PATH },
      },
    );
    assert.notEqual(unwritable.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("an Ingest chain", () => {
  type Job = {
    if?: string;
    permissions?: Record<string, string>;
    outputs?: Record<string, string>;
    steps: {
      id?: string;
      if?: string;
      uses?: string;
      with?: Record<string, unknown>;
      run?: string;
      env?: Record<string, string>;
    }[];
  };
  const { group, ingest, next }: Record<string, Job> = parse(
    readFileSync(".github/workflows/ingest.yml", "utf8"),
  ).jobs;
  const bash = (script: string, env: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "ingest-chain-"));
    try {
      // A `gh` that prints its arguments.
      writeFileSync(
        join(dir, "gh"),
        '#!/bin/bash\nif [ "$1" = api ]; then echo "api $2" >&2; echo "${GH_API:-0}"; exit; fi\nprintf "gh"; printf " [%s]" "$@"; echo\n',
      );
      chmodSync(join(dir, "gh"), 0o755);
      writeFileSync(join(dir, "output"), "");
      return spawnSync("bash", ["-e", "-c", script], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_OUTPUT: join(dir, "output"),
          ...env,
        },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const step = group!.steps.find((s) => s.id === "group")!;
  const accepts = (args: string) =>
    bash(`${step.run!}\ncat "$GITHUB_OUTPUT"`, {
      ARGS: args,
      TIMEOUT: "180",
      CHAIN: "true",
      REREAD: "false",
    });
  const queue = (left: string, done: string, env: Record<string, string> = {}) =>
    bash(next!.steps.find((s) => s.id === "next")!.run!, {
      LEFT: left,
      DONE: done,
      WAITING: "0",
      REREAD: "false",
      ARGS: "fit smhi --only-fitted",
      TIMEOUT: "180",
      ATTEMPT: "1",
      RUN: "77",
      GH_REPO: "o/r",
      ...env,
    });

  it("takes only a command that takes up what the last run left", () => {
    for (const args of [
      "fit smhi",
      "fit smhi --only-fitted --concurrency 4",
      // After the terminator it is a station's name.
      "fit smhi -- --all",
      "analyze smhi --requalify",
      "analyze smhi --requalify --budget 60",
      "backfill smhi all 2024 2026",
      "backfill usgs all 2026 2027 --shard 1/4 --skip-written",
      "backfill usgs all 2026 2027 --resume --budget 100",
    ])
      assert.equal(accepts(args).status, 0, args);
    for (const args of [
      "fit smhi --all",
      "fit smhi --all --budget 100",
      // What a maintainer accepted before one run, the later runs would accept unseen.
      "fit smhi --accept-matches",
      "analyze smhi",
      "analyze smhi --requalify --all",
      // After the terminator the command reads it as a word, and requalifies nothing.
      "analyze smhi -- --requalify",
      // It takes every station in its years again each run.
      "requalify smhi all 2024 2026 --budget 90",
      "requalify smhi all 2024 2026",
      // Only `all` saves what it left.
      "backfill smhi 2130 2024 2025",
      "backfill smhi preliminary 2023 2026",
      "backfill smhi all 2024 2026 --refetch",
      "backfill smhi -- all 2024 2026 --resume",
      "publish",
    ]) {
      const run = accepts(args);
      assert.equal(run.status, 1, args);
      assert.match(
        run.stdout,
        /::error::chain takes a fit, an analyze with --requalify, or a backfill of all stations without --refetch, and none with --all/,
      );
    }
    // A chained analyze's requalify ends within the timeout, as a fit does, so it writes its counts.
    const budgeted = (args: string, timeout: string) =>
      bash(`${step.run!}\ncat "$GITHUB_OUTPUT"`, {
        ARGS: args,
        TIMEOUT: timeout,
        CHAIN: "true",
        REREAD: "false",
      });
    assert.match(budgeted("analyze smhi --requalify", "180").stdout, /^budget=120$/m);
    assert.equal(budgeted("fit smhi --budget 120", "5").status, 1);
    assert.equal(budgeted("backfill smhi all 2024 2026 --budget=60", "60").status, 1);
    assert.equal(budgeted("fit smhi --budget 179", "180").status, 1);
    assert.equal(budgeted("analyze smhi --requalify --budget 45", "60").status, 0);
    assert.match(budgeted("analyze smhi --requalify", "60").stdout, /^budget=30$/m);
    assert.doesNotMatch(budgeted("analyze smhi --requalify --budget 45", "60").stdout, /^budget=/m);
    assert.match(budgeted("backfill smhi all 2024 2026", "360").stdout, /^budget=120$/m);
    assert.doesNotMatch(
      budgeted("backfill smhi all 2024 2026 --budget 300", "360").stdout,
      /^budget=/m,
    );
    assert.match(
      budgeted("backfill smhi all 2024 2026", "30").stdout,
      /::error::A chained backfill without --budget needs a timeout/,
    );
    const short = budgeted("analyze smhi --requalify", "30");
    assert.equal(short.status, 1);
    assert.match(short.stdout, /::error::A chained analyze without --budget needs a timeout/);
    // Without `chain`, nothing is asked of the command.
    assert.equal(step.env!.CHAIN, "${{ inputs.chain }}");
    assert.equal(bash(step.run!, { ARGS: "publish", TIMEOUT: "180", CHAIN: "false" }).status, 0);
  });

  it("starts the next run with the same arguments while a run finishes some and leaves some", () => {
    for (const [left, done] of [
      ["412", "38"],
      // More left than a run before it can have had, as after a backfill made stations due.
      ["900", "1"],
    ]) {
      const run = queue(left!, done!);
      assert.equal(run.status, 0, run.stdout);
      assert.match(
        run.stdout,
        /^gh \[workflow\] \[run\] \[ingest\.yml\] \[--ref\] \[main\] \[-f\] \[args=fit smhi --only-fitted\] \[-f\] \[timeout=180\] \[-f\] \[chain=true\]$/m,
      );
    }
    assert.equal(
      next!.steps.find((s) => s.id === "next")!.env!.COMMAND,
      "${{ needs.group.outputs.command }}",
    );
    // A re-run starts the next only if no earlier attempt did.
    const again = queue("412", "38", { ATTEMPT: "3", GH_API: "0" });
    assert.match(again.stdout, /^gh \[workflow\] \[run\]/m);
    assert.deepEqual(again.stderr.trim().split("\n"), [
      "api repos/o/r/actions/runs/77/attempts/1/jobs?per_page=100",
      "api repos/o/r/actions/runs/77/attempts/2/jobs?per_page=100",
    ]);
    const started = queue("412", "38", { ATTEMPT: "2", GH_API: "1" });
    assert.equal(started.status, 0);
    assert.doesNotMatch(started.stdout, /^gh /m);
    const stuck = queue("412", "0");
    assert.equal(stuck.status, 1);
    assert.doesNotMatch(stuck.stdout, /^gh /m);
    assert.match(stuck.stdout, /finished none, so the chain stops/);
    for (const [left, done] of [
      ["", "5"],
      ["0", "5"],
      ["x", "5"],
      ["1; echo", "5"],
      ["5", ""],
      ["5", "-1"],
      ["5", "x"],
    ]) {
      const run = queue(left!, done!);
      assert.equal(run.status, 1, `${left} ${done}`);
      assert.doesNotMatch(run.stdout, /^gh /m);
    }
  });

  it("resumes each backfill exactly once even with an option terminator", () => {
    for (let args of [
      "backfill smhi all 2024 2026",
      "backfill smhi all 2024 2026 --resume",
      "backfill smhi -- all 2024 2026",
    ]) {
      for (let i = 0; i < 2; i++) {
        assert.equal(accepts(args).status, 0, args);
        const run = queue("40", "60", { ARGS: args, COMMAND: "backfill" });
        assert.equal(run.status, 0, run.stdout);
        const nextArgs = /\[args=([^\]]+)\] \[-f\] \[timeout=180\] \[-f\] \[chain=true\]/.exec(
          run.stdout,
        );
        assert.ok(nextArgs, run.stdout);
        args = nextArgs[1];
        const tokens = args.split(" ");
        const parsed = parseArgs({ args: tokens, options: INGEST_OPTIONS, allowPositionals: true });
        assert.equal(parsed.values.resume, true, args);
        assert.equal(tokens.filter((a) => a === "--resume").length, 1, args);
        assert.deepEqual(parsed.positionals, ["backfill", "smhi", "all", "2024", "2026"]);
      }
    }
  });

  it("has the next run read the year files again, once, when a run leaves none and sets stations aside", () => {
    const dispatched = (reread: boolean) =>
      new RegExp(
        `^gh \\[workflow\\] \\[run\\] \\[ingest\\.yml\\] \\[--ref\\] \\[main\\] \\[-f\\] \\[args=fit smhi --only-fitted\\] \\[-f\\] \\[timeout=180\\] \\[-f\\] \\[chain=true\\]${reread ? " \\[-f\\] \\[reread=true\\]" : ""}$`,
        "m",
      );
    // A whole source set aside finishes none, and that isn't the chain getting nowhere.
    const first = queue("0", "0", { WAITING: "13989" });
    assert.equal(first.status, 0, first.stdout);
    assert.match(first.stdout, dispatched(true));
    assert.match(
      first.stdout,
      /::notice::13989 stations wait on year files marked as being written/,
    );
    assert.match(queue("0", "4", { WAITING: "2" }).stdout, dispatched(true));
    // Still set aside after the files were read again, as where one couldn't be read.
    const last = queue("0", "0", { WAITING: "2", REREAD: "true" });
    assert.equal(last.status, 1);
    assert.doesNotMatch(last.stdout, /^gh /m);
    assert.match(last.stdout, /after those files were read again, so the chain stops/);
    // A run that left stations and finished some goes on as any other, whatever it set aside.
    for (const reread of ["false", "true"]) {
      const on = queue("40", "9", { WAITING: "2", REREAD: reread });
      assert.match(on.stdout, dispatched(false));
      assert.doesNotMatch(on.stdout, /reread/);
    }
    // One that left stations and finished none stops, whatever it set aside.
    assert.equal(queue("40", "0", { WAITING: "2" }).status, 1);
    // A budget in the arguments isn't cut for the reading, so it has to leave the last hour.
    for (const args of ["fit smhi --budget 150", "fit smhi --budget=121", "fit smhi --budget x"]) {
      const over = queue("0", "3", { WAITING: "2", ARGS: args });
      assert.equal(over.status, 1, args);
      assert.doesNotMatch(over.stdout, /^gh /m);
      const refused = bash(step.run!, {
        ARGS: args,
        TIMEOUT: "180",
        CHAIN: "true",
        REREAD: "true",
      });
      assert.equal(refused.status, 1, args);
      assert.match(refused.stdout, /A fit with reread and --budget/);
      // Without the reading, the budget is the arguments' own business.
      if (!args.endsWith("x")) assert.equal(queue("40", "3", { ARGS: args }).status, 0, args);
    }
    for (const args of [
      "fit smhi --budget 120",
      "fit smhi --budget=0",
      "fit smhi -- --budget 500",
    ]) {
      assert.match(queue("0", "3", { WAITING: "2", ARGS: args }).stdout, /\[reread=true\]$/m, args);
      assert.equal(
        bash(step.run!, { ARGS: args, TIMEOUT: "180", CHAIN: "true", REREAD: "true" }).status,
        0,
        args,
      );
    }
    // A timeout the next run's group job would refuse stops the chain here, saying why.
    for (const timeout of ["45", "60"]) {
      const brief = queue("0", "3", { WAITING: "2", TIMEOUT: timeout });
      assert.equal(brief.status, 1, timeout);
      assert.doesNotMatch(brief.stdout, /^gh /m);
      assert.match(brief.stdout, /leaves no time to read those files again/);
    }
    assert.match(
      queue("0", "3", { WAITING: "2", TIMEOUT: "61" }).stdout,
      /\[timeout=61\] .*\[reread=true\]$/m,
    );
    assert.match(
      queue("40", "3", { WAITING: "2", TIMEOUT: "45" }).stdout,
      /\[timeout=45\] \[-f\] \[chain=true\]$/m,
    );
    for (const waiting of ["", "x", "-1", "1; echo"]) {
      const bad = queue("0", "0", { WAITING: waiting });
      assert.equal(bad.status, 1, waiting);
      assert.doesNotMatch(bad.stdout, /^gh /m);
    }
    const run = next!.steps.find((s) => s.id === "next")!;
    assert.equal(run.env!.REREAD, "${{ inputs.reread }}");
    assert.equal(run.env!.WAITING, "${{ needs.ingest.outputs.waiting }}");
    assert.equal(ingest!.outputs!.waiting, "${{ steps.run.outputs.waiting }}");

    // The group job names the source to read, for a chained fit only.
    const reread = (args: string, chain = "true") =>
      bash(`${step.run!}\ncat "$GITHUB_OUTPUT"`, {
        ARGS: args,
        TIMEOUT: "180",
        CHAIN: chain,
        REREAD: "true",
      });
    assert.match(reread("fit smhi --only-fitted").stdout, /^reread=smhi$/m);
    assert.match(
      reread("fit --concurrency 4 marine-institute").stdout,
      /^reread=marine-institute$/m,
    );
    for (const [args, chain] of [
      ["fit smhi", "false"],
      ["analyze smhi --requalify", "true"],
      ["fit", "true"],
      ["fit Smhi", "true"],
    ]) {
      const refused = reread(args!, chain);
      assert.equal(refused.status, 1, args);
      assert.doesNotMatch(refused.stdout, /^reread=/m);
    }
    assert.doesNotMatch(accepts("fit smhi").stdout, /^reread=/m);
    assert.equal(step.env!.REREAD, "${{ inputs.reread }}");
    assert.equal(group!.outputs!.reread, "${{ steps.group.outputs.reread }}");
    // The files are read in the ingest job, which holds the source's group, before the fit.
    const at = ingest!.steps.findIndex((s) => s.id === "run");
    const years = ingest!.steps[at - 1]!;
    assert.equal(years.id, "reread");
    assert.equal(years.if, "needs.group.outputs.reread != ''");
    // A file that can't be read doesn't stop the fit of the rest, and fails the job after it.
    const step2 = years as unknown as { "continue-on-error": boolean; "timeout-minutes": number };
    assert.equal(step2["continue-on-error"], true);
    assert.equal(step2["timeout-minutes"], 30);
    const failing = ingest!.steps[at + 1]!;
    assert.equal(
      failing.if,
      "${{ !cancelled() && needs.group.outputs.reread != '' && steps.reread.outcome != 'success' }}",
    );
    assert.equal(bash(failing.run!, {}).status, 1);
    assert.equal(ingest!.steps.length, at + 2);
    // The reading's 30 minutes come out of the fit's budget.
    assert.match(reread("fit smhi --only-fitted").stdout, /^budget=120$/m);
    assert.match(
      bash(`${step.run!}\ncat "$GITHUB_OUTPUT"`, {
        ARGS: "fit smhi",
        TIMEOUT: "100",
        CHAIN: "true",
        REREAD: "true",
      }).stdout,
      /^budget=40$/m,
    );
    const short = bash(step.run!, {
      ARGS: "fit smhi",
      TIMEOUT: "60",
      CHAIN: "true",
      REREAD: "true",
    });
    assert.equal(short.status, 1);
    assert.match(
      short.stdout,
      /A fit with reread without --budget needs a timeout of whole minutes from 61 to 360/,
    );
    assert.equal(years.run, 'node scripts/ingest.ts inventory "$SOURCE"');
    assert.equal(years.env!.SOURCE, "${{ needs.group.outputs.reread }}");
  });

  it("runs for a chained run that counted stations left and wasn't cancelled, with no more than the right to start a run", () => {
    assert.equal(ingest!.outputs!.left, "${{ steps.run.outputs.left }}");
    assert.equal(ingest!.outputs!.done, "${{ steps.run.outputs.done }}");
    assert.ok(ingest!.steps.find((s) => s.id === "run")!.run!.includes("scripts/ingest.ts"));
    assert.equal(
      next!.if,
      "${{ !cancelled() && inputs.chain && ((needs.ingest.outputs.left != '' && needs.ingest.outputs.left != '0') || (needs.ingest.outputs.waiting != '' && needs.ingest.outputs.waiting != '0')) }}",
    );
    assert.deepEqual(next!.permissions, { actions: "write" });
    // It runs none of the repository's code.
    assert.ok(next!.steps.every((s) => !s.uses));
    const env = next!.steps.find((s) => s.id === "next")!.env!;
    assert.equal(env.LEFT, "${{ needs.ingest.outputs.left }}");
    assert.equal(env.DONE, "${{ needs.ingest.outputs.done }}");
    assert.equal(env.ARGS, "${{ inputs.args }}");
  });

  it("is started by Monthly for each source whose fit left stations, from a job that runs none of the repository's code", () => {
    const { lists, chains }: Record<string, Job> = parse(
      readFileSync(".github/workflows/monthly.yml", "utf8"),
    ).jobs;
    // The list job runs the dependencies' code, so it can't start a workflow, and says what it left in an artifact.
    assert.deepEqual(lists!.permissions, { contents: "read" });
    const at = lists!.steps.findIndex((s) => s.id === "fit");
    assert.match(lists!.steps[at]!.run!, /monthly\.sh fit/);
    const [left, upload] = lists!.steps.slice(at + 1);
    assert.equal(
      left!.if,
      "${{ !cancelled() && ((steps.fit.outputs.left != '' && steps.fit.outputs.left != '0') || (steps.fit.outputs.waiting != '' && steps.fit.outputs.waiting != '0')) }}",
    );
    assert.equal(left!.env!.LEFT, "${{ steps.fit.outputs.left }}");
    assert.match(upload!.uses!, /^actions\/upload-artifact@/);
    assert.equal(upload!.with!.name, "fit-left-${{ matrix.source }}");

    assert.deepEqual(chains!.permissions, { actions: "write" });
    assert.deepEqual(
      chains!.steps.map((s) => s.uses?.split("@")[0] ?? "run"),
      ["actions/download-artifact", "run"],
    );
    assert.equal(chains!.steps[0]!.with!.pattern, "fit-left-*");
    const dir = mkdtempSync(join(tmpdir(), "monthly-chains-"));
    try {
      const start = (...names: string[]) => {
        rmSync(join(dir, "fit-left"), { recursive: true, force: true });
        mkdirSync(join(dir, "fit-left"));
        for (const name of names) writeFileSync(join(dir, "fit-left", name), "5\n");
        return bash(`cd "${dir}"\n${chains!.steps[1]!.run!}`, {});
      };
      const two = start("smhi", "coops");
      assert.equal(two.status, 0, two.stdout);
      assert.deepEqual(two.stdout.trim().split("\n"), [
        "gh [workflow] [run] [ingest.yml] [--ref] [main] [-f] [args=fit coops --only-fitted] [-f] [chain=true]",
        "gh [workflow] [run] [ingest.yml] [--ref] [main] [-f] [args=fit smhi --only-fitted] [-f] [chain=true]",
      ]);
      // A source whose fit left none set stations aside, and its chain's first run reads their files again.
      writeFileSync(join(dir, "fit-left", "coops"), "0\n");
      assert.deepEqual(
        bash(`cd "${dir}"\n${chains!.steps[1]!.run!}`, {}).stdout.trim().split("\n"),
        [
          "gh [workflow] [run] [ingest.yml] [--ref] [main] [-f] [args=fit coops --only-fitted] [-f] [chain=true] [-f] [reread=true]",
          "gh [workflow] [run] [ingest.yml] [--ref] [main] [-f] [args=fit smhi --only-fitted] [-f] [chain=true]",
        ],
      );
      // No source left any.
      const none = start();
      assert.equal(none.status, 0);
      assert.equal(none.stdout, "");
      // A name that isn't a source's ID starts nothing, and the rest still start.
      const odd = start("smhi", "x --all", "UPPER");
      assert.equal(odd.status, 1);
      assert.deepEqual(
        odd.stdout.split("\n").filter((l) => l.startsWith("gh ")),
        [
          "gh [workflow] [run] [ingest.yml] [--ref] [main] [-f] [args=fit smhi --only-fitted] [-f] [chain=true]",
        ],
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The arguments Monthly sends are ones the chain takes.
    assert.equal(accepts("fit smhi --only-fitted").status, 0);
  });
});
