import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { recentDays } from "../src/store/paths.ts";
import {
  BLOCKED_MS,
  PassError,
  RETRY_MS,
  reserveHour,
  schedule,
  slots,
  type PassResult,
} from "../src/realtime/schedule.ts";
import { emptySummary } from "../src/store/recent.ts";
import { refresh } from "../src/realtime/refresh.ts";

const MINUTE = 60_000;

/**
 * Run `schedule` on a fake clock for `minutes`, answering each pass with
 * `answer`, and return each pass's time, groups and whether it seeded.
 */
async function simulate(
  minutes: number,
  answer: (call: number, now: number) => PassResult | Error,
  refreshes: number[] = [],
): Promise<{ at: number; due: number[] | null; seeding: boolean }[]> {
  let now = 0;
  const calls: { at: number; due: number[] | null; seeding: boolean }[] = [];
  await schedule({
    clock: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    stopped: () => now >= minutes * MINUTE,
    log: () => {},
    refresh: async () => {
      refreshes.push(now / MINUTE);
      return now + 24 * 60 * MINUTE;
    },
    pass: async (due, seeding) => {
      const at = now;
      calls.push({ at: at / MINUTE, due, seeding });
      const result = answer(calls.length, at);
      if (result instanceof Error) throw result;
      return result;
    },
  });
  return calls;
}

const ok = (intervals: number[]): PassResult => ({
  ok: true,
  summary: emptySummary("poll test", 1),
  intervals,
  seeded: true,
});

describe("schedule", () => {
  it("fetches every station first, then each group at its own interval", async () => {
    const calls = await simulate(13, () => ok([360, 600]));
    assert.deepEqual(
      calls.map((c) => [c.at, c.due]),
      [
        [0, null],
        [6, [360]],
        [10, [600]],
        [12, [360]],
      ],
    );
    // Only the first pass after a start seeds.
    assert.deepEqual(
      calls.map((c) => c.seeding),
      [true, false, false, false],
    );
  });

  it("waits for a group's interval after a failed pass, never sooner", async () => {
    const calls = await simulate(13, (call) =>
      call === 1 ? ok([360]) : { ...ok([360]), ok: false },
    );
    assert.deepEqual(
      calls.map((c) => c.at),
      [0, 6, 12],
    );
  });

  it("tries a failed first pass again after a few minutes, and seeds until one succeeds", async () => {
    const calls = await simulate(11, (call) => (call === 1 ? new Error("down") : ok([3600])));
    assert.deepEqual(
      calls.map((c) => [c.at, c.due, c.seeding]),
      [
        [0, null, true],
        [RETRY_MS / MINUTE, null, true],
      ],
    );
  });

  it("reserves an hourly pass before a child can die, including across a restart", async () => {
    let now = 0;
    let until = 0;
    const starts: number[] = [];
    const run = (end: number) =>
      schedule({
        clock: () => now,
        sleep: async (ms) => {
          now = Math.min(end * MINUTE, now + ms);
        },
        stopped: () => now >= end * MINUTE,
        log: () => {},
        refresh: async () => null,
        pass: async () => {
          await reserveHour(async () => {
            if (now < until) return until - now;
            until = now + 60 * MINUTE;
            return 0;
          });
          starts.push(now / MINUTE);
          if (starts.length === 1) {
            const started = now;
            now += 10 * MINUTE;
            throw new PassError("killed", started);
          }
          return ok([0]);
        },
      });
    await run(30);
    await run(121);
    assert.deepEqual(starts, [0, 60, 120]);
  });

  it("defers a poll on a store error without consuming a known hourly interval", async () => {
    let now = 0;
    let attempts = 0;
    const starts: number[] = [];
    await schedule({
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 75 * MINUTE,
      log: () => {},
      refresh: async () => null,
      pass: async () => {
        await reserveHour(async () => {
          if (++attempts % 2) throw new Error("D1 unavailable");
          return 0;
        });
        starts.push(now / MINUTE);
        return ok([0]);
      },
    });
    assert.deepEqual(starts, [5, 70]);
  });

  it("requires an explicit zero wait before a pass", async () => {
    for (const invalid of [NaN, -1, Infinity, 0.2]) {
      await assert.rejects(
        reserveHour(async () => invalid),
        /invalid reservation reply/,
      );
    }
  });

  it("fetches a group new to the list at once", async () => {
    const calls = await simulate(8, (call) => ok(call === 1 ? [3600] : [3600, 60]));
    // The second pass runs at the hour; the 60-second group it reports runs a minute later.
    const late = await simulate(62, (call) => ok(call === 1 ? [3600] : [3600, 60]));
    assert.deepEqual(
      calls.map((c) => c.at),
      [0],
    );
    assert.deepEqual(
      late.slice(0, 3).map((c) => [c.at, c.due]),
      [
        [0, null],
        [60, [3600]],
        [60 + 5000 / MINUTE, [60]],
      ],
    );
  });

  it("rests a blocked source", async () => {
    const blocked = { ...emptySummary("poll test", 1), blocked: true };
    const calls = await simulate(BLOCKED_MS / MINUTE + 1, (call) =>
      call === 1 ? { ...ok([360]), summary: blocked } : ok([360]),
    );
    assert.deepEqual(
      calls.map((c) => c.at),
      [0, BLOCKED_MS / MINUTE],
    );
  });

  it("reads a list with nothing to poll again hourly, not every few seconds", async () => {
    const calls = await simulate(61, () => ok([]));
    assert.deepEqual(
      calls.map((c) => c.at),
      [0, 60],
    );
  });

  it("seeds again on the next pass when a seed failed", async () => {
    const calls = await simulate(13, (call) => ({ ...ok([360]), seeded: call > 1 }));
    assert.deepEqual(
      calls.map((c) => c.seeding),
      [true, true, false],
    );
  });

  it("honors a confirmed refresh's full day of cooldown", async () => {
    const refreshes: number[] = [];
    const changed = { ...emptySummary("poll test", 1), datumChanged: true };
    await simulate(25 * 60, () => ({ ...ok([3600]), summary: changed }), refreshes);
    assert.deepEqual(refreshes, [0, 24 * 60]);
  });

  it("waits an hour to try a refresh again when it couldn't start one", async () => {
    let now = 0;
    const refreshes: number[] = [];
    const changed = { ...emptySummary("poll test", 1), datumChanged: true };
    await schedule({
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 150 * MINUTE,
      log: () => {},
      refresh: async () => {
        refreshes.push(now / MINUTE);
        return null;
      },
      pass: async () => ({ ...ok([360]), summary: changed }),
    });
    assert.deepEqual(refreshes, [0, 60, 120]);
  });

  it("waits an hour after a rejected refresh without delaying the next poll", async () => {
    let now = 0;
    const attempts: number[] = [];
    const polls: number[] = [];
    const changed = { ...emptySummary("poll test", 1), datumChanged: true };
    await schedule({
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 70 * MINUTE,
      log: () => {},
      refresh: async () => {
        attempts.push(now / MINUTE);
        throw new Error("timeout");
      },
      pass: async () => {
        polls.push(now / MINUTE);
        return { ...ok([360]), summary: changed };
      },
    });
    assert.deepEqual(attempts, [0, 60]);
    assert.deepEqual(
      polls,
      Array.from({ length: 12 }, (_, i) => i * 6),
    );
  });

  it("rechecks a dispatched plan, retries its failure and honors a later successful plan", async (t) => {
    const start = Date.parse("2026-01-01T00:00Z");
    const hour = 60 * MINUTE;
    t.mock.timers.enable({ apis: ["Date"], now: start });
    const posts: number[] = [];
    const lookups: number[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      const elapsed = (Date.now() - start) / hour;
      if (init.method === "POST") {
        posts.push(elapsed);
        return new Response(null, { status: 204 });
      }
      if (url.includes("/jobs?")) {
        const planned = elapsed === 1 ? null : elapsed === 2 ? "failure" : "success";
        return Response.json({ jobs: [{ name: "plan", conclusion: planned }], total_count: 1 });
      }
      lookups.push(elapsed);
      const last = posts.at(-1);
      const runs =
        last === undefined
          ? []
          : [
              {
                id: posts.length,
                run_attempt: 1,
                display_title: "Refresh eccc",
                conclusion: elapsed === 2 ? "failure" : elapsed === 1 ? null : "success",
                created_at: new Date(start + last * hour).toISOString(),
              },
            ];
      return Response.json({ workflow_runs: runs, total_count: runs.length });
    });
    const changed = { ...emptySummary("poll test", 1), datumChanged: true };
    await schedule({
      sleep: async (ms) => {
        t.mock.timers.setTime(Date.now() + ms);
      },
      stopped: () => Date.now() >= start + 26 * hour,
      refresh: () => refresh("eccc", "token"),
      pass: async () => ({ ...ok([3600]), summary: changed }),
    });
    assert.deepEqual(posts, [0, 2]);
    assert.deepEqual(lookups, [0, 1, 2, 3]);
  });

  it("finds a refresh whose acknowledgement was lost before dispatching another", async (t) => {
    let posted = 0;
    const created_at = new Date().toISOString();
    const unrelated = [
      { id: 7, run_attempt: 1, display_title: "Refresh test", conclusion: "cancelled" },
      { display_title: "Refresh test-other", conclusion: "success" },
      { display_title: "Refetch test", conclusion: null },
    ];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posted++;
        throw new Error("lost acknowledgement");
      }
      if (url.includes("/runs/7/attempts/1/jobs"))
        return Response.json({ jobs: [], total_count: 0 });
      if (!posted)
        return Response.json({ workflow_runs: unrelated, total_count: unrelated.length });
      const page = new URL(url).searchParams.get("page");
      return Response.json({
        total_count: 101,
        workflow_runs:
          page === "2"
            ? [
                {
                  run_attempt: 1,
                  display_title: "Refresh ea test",
                  conclusion: "success",
                  created_at,
                },
              ]
            : Array(100).fill(unrelated[1]),
      });
    });
    await assert.rejects(refresh("test", "token"), /lost acknowledgement/);
    assert.equal(await refresh("test", "token"), Date.parse(created_at) + 24 * 3_600_000);
    assert.equal(posted, 1);
  });

  it("doesn't mistake a failed plan for a refresh or reset a prior run's clock", async (t) => {
    let planned = false;
    let posts = 0;
    const prior = Date.now() - 23 * 3_600_000;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/runs/12/attempts/1/jobs") && new URL(url).searchParams.get("page") !== "2")
        return Response.json({
          jobs: Array(100).fill({ name: "unrelated", conclusion: "success" }),
          total_count: 101,
        });
      if (url.includes("/runs/12/attempts/1/jobs"))
        return Response.json({
          jobs: [{ name: "plan", conclusion: planned ? "success" : "failure" }],
          total_count: 101,
        });
      return Response.json({
        total_count: 1,
        workflow_runs: [
          {
            id: 12,
            run_attempt: 1,
            display_title: "Refresh eccc qld2",
            conclusion: "failure",
            created_at: new Date(prior).toISOString(),
          },
        ],
      });
    });
    assert.equal(await refresh("eccc", "token"), null);
    planned = true;
    assert.equal(await refresh("eccc", "token"), prior + 24 * 3_600_000);
    assert.equal(posts, 1);
  });

  it("retries a failed Monthly plan while keepalive is still running", async (t) => {
    const { jobs } = parse(readFileSync(".github/workflows/monthly.yml", "utf8"));
    assert.deepEqual(
      Object.keys(jobs)
        .filter((name) => !jobs[name].needs)
        .sort(),
      ["keepalive", "plan"],
    );
    assert.equal(jobs.lists.needs, "plan");
    let outcome: string | null | undefined;
    let posts = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/runs/12/attempts/1/jobs")) {
        const jobs: { name: string; conclusion: string | null }[] = [
          { name: "keepalive", conclusion: null },
        ];
        if (outcome !== undefined) jobs.push({ name: "plan", conclusion: outcome });
        return Response.json({ jobs, total_count: jobs.length });
      }
      return Response.json({
        workflow_runs: [{ id: 12, run_attempt: 1, display_title: "Monthly", conclusion: null }],
        total_count: 1,
      });
    });
    for (outcome of [undefined, null, "success", "unknown", "skipped"]) {
      assert.equal(await refresh("eccc", "token"), null);
      assert.equal(posts, 0);
    }
    for (outcome of ["failure", "timed_out", "cancelled"]) {
      posts = 0;
      assert.equal(await refresh("eccc", "token"), null);
      assert.equal(posts, 1, outcome);
    }
  });

  it("keeps a prior refresh's cooldown when the plan fails on a rerun", async (t) => {
    const created_at = new Date(Date.now() - 3_600_000).toISOString();
    const until = Date.parse(created_at) + 24 * 3_600_000;
    let posts = 0;
    let previous: string | null = "success";
    let run_attempt: number | undefined = 3;
    let conclusion: string | null = null;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/runs/12/attempts/1"))
        return previous === "unavailable"
          ? new Response("down", { status: 503 })
          : Response.json({ conclusion: previous });
      if (url.endsWith("/runs/12/attempts/2")) return Response.json({ conclusion: "failure" });
      if (url.includes("/jobs?")) {
        const jobs = url.includes("/attempts/1/")
          ? [
              { name: "plan", conclusion: "success" },
              { name: "lists (eccc)", conclusion: "success" },
            ]
          : [{ name: "plan", conclusion: "failure" }];
        return Response.json({ jobs, total_count: jobs.length });
      }
      return Response.json({
        workflow_runs: [{ id: 12, run_attempt, display_title: "Monthly", conclusion, created_at }],
        total_count: 1,
      });
    });
    for (conclusion of [null, "failure", "cancelled"]) {
      assert.equal(await refresh("eccc", "token"), until);
    }
    previous = "failure"; // A later job failed after the plan succeeded.
    assert.equal(await refresh("eccc", "token"), until);
    previous = "unavailable";
    await assert.rejects(refresh("eccc", "token"), /503/);
    previous = null;
    assert.equal(await refresh("eccc", "token"), null);
    previous = "cancelled";
    assert.equal(await refresh("eccc", "token"), until);
    assert.equal(posts, 0);
    assert.equal(await refresh("ea", "token"), null);
    run_attempt = undefined;
    await assert.rejects(refresh("ea", "token"), /attempt number/);
    assert.equal(posts, 1);
  });

  it("counts a completed source refresh even when Monthly was later cancelled", async (t) => {
    // GitHub derives the job name from the job ID and matrix, and the step name from its command.
    const { jobs } = parse(readFileSync(".github/workflows/monthly.yml", "utf8"));
    assert.equal(jobs.plan.name, undefined);
    assert.equal(jobs.lists.name, undefined);
    assert.deepEqual(Object.keys(jobs.lists.strategy.matrix), ["source"]);
    const steps: { name?: string; run?: string }[] = jobs.lists.steps;
    const step = steps.find((s) => s.run?.includes("scripts/monthly.sh refresh"));
    assert.ok(step?.run);
    const created_at = new Date().toISOString();
    let completed = false;
    let posts = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posts++;
        return new Response(null, { status: 204 });
      }
      if (url.includes("/runs/12/attempts/1/jobs"))
        return Response.json({
          jobs: [
            { name: "lists (ea)", conclusion: "success" },
            {
              name: "lists (eccc)",
              conclusion: "cancelled",
              steps: [
                {
                  name: step.name ?? `Run ${step.run}`,
                  conclusion: completed ? "success" : "skipped",
                },
              ],
            },
          ],
          total_count: 2,
        });
      return Response.json({
        workflow_runs: [
          {
            id: 12,
            run_attempt: 1,
            display_title: "Refresh ea eccc",
            conclusion: "cancelled",
            created_at,
          },
        ],
        total_count: 1,
      });
    });
    const until = Date.parse(created_at) + 24 * 3_600_000;
    assert.equal(await refresh("ea", "token"), until);
    assert.equal(await refresh("eccc", "token"), null);
    completed = true;
    assert.equal(await refresh("eccc", "token"), until);
    assert.equal(posts, 1);
  });

  it("defers dispatch when the second page of Monthly jobs fails", async (t) => {
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.notEqual(init.method, "POST");
      if (url.includes("/runs/12/attempts/1/jobs"))
        return new URL(url).searchParams.get("page") === "2"
          ? new Response("down", { status: 503 })
          : Response.json({
              jobs: Array(100).fill({ name: "other", conclusion: "success" }),
              total_count: 101,
            });
      return Response.json({
        workflow_runs: [
          { id: 12, run_attempt: 1, display_title: "Monthly", conclusion: "failure" },
        ],
        total_count: 1,
      });
    });
    await assert.rejects(refresh("ea", "token"), /503/);
  });

  it("doesn't dispatch on an incomplete list of previous refreshes", async (t) => {
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      assert.notEqual(init.method, "POST");
      return Response.json({ workflow_runs: [], total_count: 1 });
    });
    await assert.rejects(refresh("test", "token"), /Incomplete list/);
  });

  it("counts intervals from when a pass began, after a wait for a slot, and rests from when it ended", async () => {
    let now = 0;
    const calls: number[] = [];
    const blocked = { ...emptySummary("poll test", 1), blocked: true };
    await schedule({
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 120 * MINUTE,
      log: () => {},
      refresh: async () => null,
      pass: async () => {
        // Each pass waits 20 minutes for a slot, then runs 5.
        now += 20 * MINUTE;
        calls.push(now / MINUTE);
        const started = now;
        now += 5 * MINUTE;
        return calls.length === 1
          ? { ...ok([360]), started }
          : { ...ok([360]), summary: blocked, started };
      },
    });
    // The second pass is asked for at minute 26, after the first's interval from when it began (20),
    // and runs from 46 to 51; its block rests the source an hour from then, and the next waits until 131.
    assert.deepEqual(calls, [20, 46, 131]);
  });

  it("waits a full hour after a slow agreed pass exits, including a failed child", async () => {
    let now = 0;
    const starts: number[] = [];
    await schedule({
      hourly: true,
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 240 * MINUTE,
      log: () => {},
      refresh: async () => null,
      pass: async () => {
        const started = now;
        starts.push(started / MINUTE);
        now += 30 * MINUTE;
        if (starts.length === 2) throw new PassError("killed", started);
        return { ...ok([3600]), started };
      },
    });
    assert.deepEqual(starts, [0, 90, 180]);
  });

  it("retries a failed pass that waited for a slot after it ended", async () => {
    let now = 0;
    const calls: number[] = [];
    await schedule({
      clock: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      stopped: () => now >= 60 * MINUTE,
      log: () => {},
      refresh: async () => null,
      pass: async () => {
        // The first pass waits 30 minutes for a slot, then is stopped 10 minutes in.
        if (!calls.length) {
          now += 30 * MINUTE;
          calls.push(now / MINUTE);
          const started = now;
          now += 10 * MINUTE;
          throw new PassError("killed", started);
        }
        calls.push(now / MINUTE);
        return ok([3600]);
      },
    });
    // Tried again RETRY_MS after it ended (40), not at once, as counting from when it was asked (0) would.
    assert.deepEqual(calls, [30, 40 + RETRY_MS / MINUTE]);
  });

  it("reads the list again hourly once the source has nothing left to poll", async () => {
    const calls = await simulate(70, (call) => ok(call === 1 ? [360] : []));
    assert.deepEqual(
      calls.map((c) => [c.at, c.due]),
      [
        [0, null],
        [6, [360]],
        [66, null],
      ],
    );
  });
});

function runPoller({ healthy = false, firstExportMinutes = 0, startup = "" } = {}) {
  return spawnSync(
    process.execPath,
    ["test/fixtures/poller.ts", "cco", "ea", ...(startup === "duplicate" ? ["cco"] : [])],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        PORT: "",
        STILLWELL_STORE: "https://store.invalid",
        STILLWELL_LIVE: "https://live.invalid",
        STILLWELL_RESTART: "1",
        TEST_HEALTHY_HOURLY: healthy ? "1" : "",
        TEST_FIRST_EXPORT_MINUTES: String(firstExportMinutes),
        TEST_STARTUP: startup,
      },
    },
  );
}

it("lets a healthy hourly pass complete before another source restarts the poller", () => {
  const result = runPoller({ healthy: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /pass cco 3/);
  assert.match(result.stderr, /restarting.*ea.*2 passes/);
});

it("keeps the first poll queued through a missing startup route and the quiet hour", () => {
  const result = runPoller({ startup: "missing" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /404/);
  assert.ok(Number(/elapsed (\d+)/.exec(result.stdout)?.[1]) >= 67 * 60_000, result.stdout);
});

it("holds restarts until the first hourly claim succeeds after a wait or failure", () => {
  for (const startup of ["error", "deferred"]) {
    const result = runPoller({ startup });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /restart held/);
    assert.match(result.stdout, /pass cco 3/, result.stdout);
  }
});

it("runs one scheduler per source even when named twice", () => {
  const result = runPoller({ startup: "duplicate" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.match(/hourly scheduler/g)?.length, 1);
  assert.doesNotMatch(result.stderr, /early duplicate scheduler/);
});

it("holds a restart through repeated startup failures until a poll runs", () => {
  const result = runPoller({ startup: "late" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /restart held/);
  assert.match(result.stdout, /pass cco/);
});

it("allows egress recovery after sustained reservation failures without starting a child", () => {
  for (const startup of ["offline", "unavailable"]) {
    const result = runPoller({ startup });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /restart held/);
    assert.match(result.stderr, /restarting.*ea.*3 passes/);
    const elapsed = Number(/stopped after (\d+)/.exec(result.stdout)?.[1]);
    assert.ok(elapsed >= 180 * 60_000 && elapsed < 181 * 60_000, result.stdout);
    assert.doesNotMatch(result.stdout, /pass cco/);
  }
});

it("catches up a missed 00:05 export once, only before the final fold", () => {
  for (const [firstExportMinutes, starts] of [
    [12, ["00:01", "00:13"]],
    [1, ["00:01", "00:05"]],
    [40, ["00:01"]],
  ] as const) {
    const result = runPoller({ firstExportMinutes });
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.trim().split("\n");
    assert.deepEqual(
      lines
        .filter((line) => line.startsWith("starting cco") && line.endsWith(" final"))
        .map((line) => line.slice(0, -6)),
      starts.map((start) => `starting cco ${start}`),
      result.stderr,
    );
    assert.equal(lines.filter((line) => line === "export cco 2025-12-26").length, starts.length);
    if (firstExportMinutes === 40) {
      assert.match(result.stderr, /cco.*2025-12-26.*missed/);
      assert.match(result.stderr, /ea.*2025-12-26.*missed/);
    } else {
      const routine = lines.findIndex((line) => line.startsWith("export cco 2025-12-27"));
      const final = lines.indexOf("export ea 2025-12-26");
      assert.ok(final >= 0 && final < routine);
      assert.ok(lines.lastIndexOf("export cco 2025-12-26") < routine);
    }
  }
});

it("waits for an hourly claim and counts unreachable passes across a deferral", () => {
  const result = runPoller();
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split("\n");
  assert.deepEqual(
    lines.filter((line) => line.startsWith("pass cco")),
    ["pass cco 1", "pass cco 3"],
  );
  assert.match(result.stderr, /restarting.*cco.*2 passes/);

  // The first week's exports had no list for CCO and one complete line for EA.
  const week = recentDays(Date.parse("2026-01-01"), 7);
  const writes = (source: string) =>
    lines
      .filter((line) => line.startsWith(`export ${source} `))
      .map((line) => line.split(" ")[2]!.split(",").sort());
  assert.doesNotMatch(result.stderr, /cco.*2025-12-26.*(missed|pending)/);
  assert.deepEqual(writes("cco"), [week.slice(0, 1), week, week.slice(1)], result.stderr);
  assert.deepEqual(writes("ea"), [week.slice(0, 1), week.slice(1), week.slice(2)], result.stderr);
  for (const line of lines.filter((line) => line.startsWith("temporary "))) {
    const dir = line.slice("temporary ".length);
    assert.ok(dir);
    assert.equal(existsSync(dir), false);
  }
});

describe("slots", () => {
  it("lets at most n hold a slot, and hands each freed one to the next in line", async () => {
    const pool = slots(2);
    const order: string[] = [];
    let holding = 0;
    let most = 0;
    const hold = async (name: string, release: Promise<void>) => {
      await pool.acquire();
      holding++;
      most = Math.max(most, holding);
      order.push(name);
      await release;
      holding--;
      pool.release();
    };
    let free!: () => void;
    const first = new Promise<void>((resolve) => (free = resolve));
    const all = Promise.all([
      hold("a", first),
      hold("b", Promise.resolve()),
      hold("c", Promise.resolve()),
      hold("d", Promise.resolve()),
    ]);
    await new Promise((resolve) => setImmediate(resolve));
    free();
    await all;
    assert.equal(most, 2);
    assert.deepEqual(order, ["a", "b", "c", "d"]);
  });
});
