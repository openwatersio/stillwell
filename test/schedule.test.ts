import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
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
      return true;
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
        refresh: async () => false,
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
      refresh: async () => false,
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

  it("starts a refresh for a datum change at most once a day", async () => {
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
        return false;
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

  it("finds a refresh whose acknowledgement was lost before dispatching another", async (t) => {
    let posted = 0;
    const created_at = new Date().toISOString();
    const unrelated = [
      { display_title: "Refresh test", conclusion: "cancelled" },
      { display_title: "Refresh test-other", conclusion: "success" },
      { display_title: "Refetch test", conclusion: null },
    ];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (init.method === "POST") {
        posted++;
        throw new Error("lost acknowledgement");
      }
      if (!posted)
        return Response.json({ workflow_runs: unrelated, total_count: unrelated.length });
      const page = new URL(url).searchParams.get("page");
      return Response.json({
        total_count: 101,
        workflow_runs:
          page === "2"
            ? [{ display_title: "Refresh ea test", conclusion: null, created_at }]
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
      if (url.includes("/runs/12/jobs"))
        return Response.json({
          jobs: [{ name: "plan", conclusion: planned ? "success" : "failure" }],
        });
      return Response.json({
        total_count: 1,
        workflow_runs: [
          {
            id: 12,
            display_title: "Refresh eccc qld2",
            conclusion: "failure",
            created_at: new Date(prior).toISOString(),
          },
        ],
      });
    });
    assert.equal(await refresh("eccc", "token"), true);
    planned = true;
    assert.equal(await refresh("eccc", "token"), prior + 24 * 3_600_000);
    assert.equal(posts, 1);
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
      refresh: async () => true,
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
      refresh: async () => true,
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

it("waits for an hourly claim and counts unreachable passes across a deferral", () => {
  const result = spawnSync(process.execPath, ["test/fixtures/poller.ts", "cco", "ea"], {
    encoding: "utf8",
    env: {
      ...process.env,
      PORT: "",
      STILLWELL_STORE: "https://store.invalid",
      STILLWELL_LIVE: "https://live.invalid",
      STILLWELL_RESTART: "1",
    },
  });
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
  assert.deepEqual(writes("cco"), [week, week.slice(1)]);
  assert.deepEqual(writes("ea"), [week, week.slice(2)]);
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
