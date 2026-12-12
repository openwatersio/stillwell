/**
 * The poller: polls every public hourly source's live stations into the live
 * store, each station at its `min_interval_s`, hourly where it gives none, and
 * writes each source's daily files from it (workers/live/README.md). It runs
 * in the live Worker's container (workers/live). Each pass runs in a process of
 * its own (server/pass.ts), as does each source's export (server/export.ts).
 *
 *   node server/ingest.ts [source...]
 *
 * STILLWELL_LIVE is the live store's endpoint (src/realtime/live.ts), STILLWELL_LIVE_TOKEN its token, and
 * STILLWELL_STORE the store it reads the station lists from. With PORT set, it
 * answers `GET /health` there, which the Worker asks to know it's up. With
 * GITHUB_TOKEN set, a source reporting a station in another datum starts the
 * Monthly refresh of that source (retry policy in workers/live/README.md). With
 * STILLWELL_RESTART=1, which says something starts it again, it stops for a
 * source its outbound address can't reach (src/realtime/egress.ts).
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sources, sourceOf } from "../src/sources/index.ts";
import type { Source } from "../src/schema.ts";
import { egress, restartDue, unreachable } from "../src/realtime/egress.ts";
import { liveStore } from "../src/realtime/live.ts";
import { refresh } from "../src/realtime/refresh.ts";
import {
  BLOCKED_MS,
  dailyExports,
  exportDelay,
  exportWindow,
  PassError,
  reserveHour,
  schedule,
  slots,
  type PassResult,
} from "../src/realtime/schedule.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
/** How long a pass may run before it's stopped, as the hourly workflow's 50-minute limit stopped a run. */
const PASS_TIMEOUT_MS = 50 * MINUTE_MS;
const PASS = fileURLToPath(new URL("pass.ts", import.meta.url));
const EXPORT = fileURLToPath(new URL("export.ts", import.meta.url));
/** How many passes run at once: each is a process of its own, holding up to about 800 MB. */
const PASSES_AT_ONCE = 2;
/** How long a due restart waits for a running pass of a source polled hourly by agreement, which takes seconds. */
const AGREED_WAIT_MS = 2 * MINUTE_MS;

const names = [...new Set(process.argv.slice(2))];
// The live store and the daily files are public, so a source whose terms bar republishing isn't polled.
const chosen = (names.length ? names.map(sourceOf) : Object.values(sources)).filter(
  (s) => s.metadata.hourly && s.metadata.license.redistribution,
);
if (!chosen.length) throw new Error("no hourly source named");
// Unset, the store would be a local `data` with no lists, and every pass would find none.
if (!process.env.STILLWELL_STORE) throw new Error("set STILLWELL_STORE to the store");

// The last lines of output, the passes' and exports' included, which `GET /log` answers, since a container's own
// output is hard to reach.
const recent: string[] = [];
const write = process.stderr.write.bind(process.stderr);
process.stderr.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
  for (const line of String(chunk).split("\n"))
    if (line) recent.push(`${new Date().toISOString()} ${line}`);
  recent.splice(0, recent.length - 300);
  return write(chunk, ...rest);
}) as typeof process.stderr.write;
const live = liveStore(process.env.STILLWELL_LIVE ?? "");
const health = process.env.PORT
  ? createServer((request, response) => {
      if (request.url === "/log") response.writeHead(200).end(recent.join("\n"));
      else response.writeHead(request.url === "/health" ? 200 : 404).end();
    }).listen(Number(process.env.PORT))
  : null;

let stopping = false;
const wake = new Set<() => void>();
// Running passes, stopped with the service so none outlives it beside the next one.
const running = new Set<ReturnType<typeof spawn>>();
const passSlots = slots(PASSES_AT_ONCE);
const stop = () => {
  stopping = true;
  for (const child of running) child.kill("SIGTERM");
  for (const resume of wake) resume();
};
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, stop);
// Hold egress restarts through startup and while a blocked source or failed hourly pass rests.
const resting = new Map<string, number>();
// Let an hourly pass finish if possible, since its reservation survives a restart.
let agreed = 0;
const startedHourly = new Set<string>();

const began = Date.now();
// Allow two complete reservation windows and time in the slot queue.
// A prolonged store outage must not disable recovery for every other source.
const startupUntil = began + 3 * HOUR_MS;
for (const { metadata } of chosen)
  if (metadata.poller === "hourly") resting.set(metadata.id, startupUntil);
// Logged at each start, so the log shows which addresses a source that drops some of them answers.
const address = await egress().catch(
  (error: unknown) => `unknown (${error instanceof Error ? error.message : String(error)})`,
);
console.error(`poller: outbound address ${address}`);

// Started a few seconds apart, so a restart doesn't run every source's first pass at once.
await Promise.all([
  ...chosen.map((source, i) => sleep(i * 20_000).then(() => run(source))),
  exports(),
]);
// The loops end only when the process is told to stop; the health server would keep it running.
health?.close();

/**
 * Write the daily files in a pass slot so each export shares the passes' memory budget.
 */
async function exports(): Promise<void> {
  // After the first passes, so a start doesn't export an empty today.
  await sleep(10 * MINUTE_MS);
  const write = dailyExports(exportSource, console.error, Date.now);
  round: while (!stopping) {
    const started = Date.now();
    const window = exportWindow(started);
    const phases =
      window === "regular"
        ? (["regular"] as const)
        : window === "early"
          ? (["final"] as const)
          : (["final", "regular"] as const);
    for (const phase of phases) {
      for (const { metadata } of chosen) {
        if (stopping) break;
        await passSlots.acquire();
        try {
          if (stopping) break;
          const now = Date.now();
          // If a slot opened on a new day, give every source its final day first.
          if (
            phase === "regular" &&
            Math.floor(now / (24 * HOUR_MS)) !== Math.floor(started / (24 * HOUR_MS))
          )
            continue round;
          await write(metadata.id, now, phase);
        } finally {
          passSlots.release();
        }
      }
    }
    if (window === "early" && exportWindow(Date.now()) === "regular") continue;
    await sleep(exportDelay(started, Date.now()));
  }
}

/** The days server/export.ts uploaded, or null when the source has no station list yet. */
async function exportSource(id: string, days: string[]): Promise<string[] | null> {
  // A killed child can't clean up its own Parquet files.
  const dir = mkdtempSync(join(tmpdir(), "daily-"));
  try {
    return await new Promise<string[] | null>((resolve, reject) => {
      const child = spawn(process.execPath, [EXPORT, id, days.join(",")], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, TMPDIR: dir },
      });
      let out = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => process.stderr.write(chunk));
      running.add(child);
      const timer = setTimeout(() => child.kill("SIGKILL"), PASS_TIMEOUT_MS);
      child.on("error", reject);
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        running.delete(child);
        if (code !== 0) console.error(`${id}: export ended with ${signal ?? code}`);
        resolve(code === 0 && !out ? null : out.split("\n").slice(0, -1));
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Poll one source until the process stops (`schedule`). */
async function run(source: Source): Promise<void> {
  const id = source.metadata.id;
  // The source's passes in a row that its host answered no connection of.
  let silent = 0;
  await schedule({
    hourly: source.metadata.poller === "hourly",
    pass: async (due, seeding) => {
      const hourly = source.metadata.poller === "hourly";
      const result = await pass(id, due, seeding, hourly).catch((error: unknown) => {
        // A deferred reservation hasn't asked the host and can't break its run of silence.
        if (error instanceof PassError) {
          silent = 0;
          if (hourly) resting.set(id, Date.now() + HOUR_MS);
        }
        throw error;
      });
      silent = unreachable(result.summary) ? silent + 1 : 0;
      if (result.summary?.blocked) resting.set(id, Date.now() + BLOCKED_MS);
      // A pass that failed may have read its sites and not recorded itself.
      if (hourly && !result.ok) resting.set(id, Date.now() + HOUR_MS);
      if (silent && !stopping) await restartIfDue(id, silent);
      return result;
    },
    refresh: async () => {
      const wait = await live.reserveHour(id, "refresh");
      if (wait === 0) return refresh(id);
      if (!Number.isSafeInteger(wait) || wait < 0) throw new Error("invalid refresh reservation");
      return Date.now() + wait;
    },
    sleep,
    stopped: () => stopping,
    log: (message) => console.error(`${id}: ${message}`),
  });
}

/**
 * Stop the poller when a source's host answers none of its connections and a restart is due (`restartDue`), where
 * STILLWELL_RESTART=1 says something starts it again: the Worker's cron does within a minute, and a new start can
 * leave from another address. It ends the running passes and export, as a deploy does, so it first waits up to
 * `AGREED_WAIT_MS` for a running pass of a source polled hourly by agreement, and holds while one still runs or a
 * source rests (`resting`); the source's next unreachable pass asks again. A failed read of the source's last clean
 * pass restarts nothing.
 */
async function restartIfDue(id: string, passes: number): Promise<void> {
  if (process.env.STILLWELL_RESTART !== "1") return;
  const clean = await live.lastCleanPass(id).catch(() => null);
  const due = (held: boolean) => {
    const now = Date.now();
    return restartDue({
      passes,
      uptime: now - began,
      sinceClean: clean === null ? null : now - clean,
      held,
    });
  };
  if (stopping || !due(false)) return;
  for (let waited = 0; agreed > 0 && waited < AGREED_WAIT_MS && !stopping; waited += 5000)
    await sleep(5000);
  if (stopping) return;
  if (!due(agreed > 0 || [...resting.values()].some((until) => until > Date.now()))) {
    console.error(`poller: ${id} hasn't answered ${address} in ${passes} passes; restart held`);
    return;
  }
  console.error(
    `poller: restarting for another outbound address: ${id} hasn't answered ${address} in ${passes} passes`,
  );
  stop();
  // The loops end on their own; this is for a handle that would keep a stopped poller from exiting.
  setTimeout(() => process.exit(0), 30_000).unref();
}

/**
 * Run server/pass.ts for one source and read its result, stopping it after
 * `PASS_TIMEOUT_MS`. It waits for a slot while `PASSES_AT_ONCE` others run,
 * and fetches up to the time it gets one.
 */
async function pass(
  id: string,
  intervals: number[] | null,
  seeding: boolean,
  hourly = false,
): Promise<PassResult> {
  const asked = Date.now();
  await passSlots.acquire();
  // A wait this long is a source going unpolled behind others' passes.
  if (Date.now() - asked > MINUTE_MS)
    console.error(`${id}: waited ${Math.round((Date.now() - asked) / 1000)}s for a pass slot`);
  // A restart during the claim could spend the hour without starting the pass.
  if (hourly) agreed++;
  const release = () => {
    if (hourly) agreed--;
    passSlots.release();
  };
  try {
    if (hourly && !stopping)
      await reserveHour(async () => {
        if (startedHourly.has(id)) {
          const wait = await live.reserveHour(id);
          if (wait === 0 && resting.get(id) === startupUntil) resting.delete(id);
          return wait;
        }
        const wait = await live.reserveHour(id, "start");
        if (!Number.isSafeInteger(wait) || wait <= 0) throw new Error("missing startup delay");
        startedHourly.add(id);
        return wait;
      });
    if (stopping) throw new Error("stopping");
  } catch (error) {
    release();
    throw error;
  }
  const started = Date.now();
  return new Promise<PassResult>((resolve, reject) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(
        process.execPath,
        [PASS, id, String(started), intervals?.join(",") || "all", seeding ? "1" : "0"],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (error) {
      release();
      throw new PassError(error instanceof Error ? error.message : String(error), started);
    }
    running.add(child);
    const timer = setTimeout(() => child.kill("SIGKILL"), PASS_TIMEOUT_MS);
    let out = "";
    child.stdout!.on("data", (chunk) => (out += chunk));
    child.stderr!.on("data", (chunk) => process.stderr.write(chunk));
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      running.delete(child);
      release();
    };
    child.on("error", (error) => {
      finish();
      reject(new PassError(error.message, started));
    });
    child.on("close", (code, signal) => {
      finish();
      // The result is the last line; an adapter's own output can come before it.
      const last = out.trim().split("\n").at(-1);
      try {
        const result = JSON.parse(last ?? "") as Omit<PassResult, "ok">;
        resolve({ ...result, ok: code === 0, started });
      } catch {
        reject(new PassError(`pass ended with ${signal ?? `exit ${code}`} and no result`, started));
      }
    });
  });
}

function sleep(ms: number): Promise<void> {
  // A source that comes back from a stopped pass after the signal ends at once, rather than hold the stop.
  if (stopping) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wake.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wake.add(done);
  });
}
