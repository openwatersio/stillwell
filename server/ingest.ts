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
 * Monthly refresh of that source, unless one started in the last day. With
 * STILLWELL_RESTART=1, which says something starts it again, it stops for a
 * source its outbound address can't reach (src/realtime/egress.ts).
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { sources, sourceOf } from "../src/sources/index.ts";
import type { Source } from "../src/schema.ts";
import { recentDays } from "../src/store/paths.ts";
import { egress, restartDue, unreachable } from "../src/realtime/egress.ts";
import { liveStore } from "../src/realtime/live.ts";
import {
  BLOCKED_MS,
  PassError,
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
/** Minutes past each hour when the daily files are written: today's every hour, the 6 days before after midnight. */
const EXPORT_MINUTE = 5;
/** How many passes run at once: each is a process of its own, holding up to about 800 MB. */
const PASSES_AT_ONCE = 2;
/** How long a due restart waits for a running pass of a source polled hourly by agreement, which takes seconds. */
const AGREED_WAIT_MS = 2 * MINUTE_MS;

const names = process.argv.slice(2);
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
// When each source may be asked again that a restart would ask sooner: one a pass found blocked, and one polled
// hourly by agreement whose pass may not have recorded itself.
const resting = new Map<string, number>();
// Running passes of sources polled hourly by agreement: one stopped partway records nothing, so the next start
// would read its source again within the hour.
let agreed = 0;

const began = Date.now();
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
 * Write the daily files until the process stops: the last 7 days at start, so a restart misses none, then today's
 * every hour at `EXPORT_MINUTE`, and the 7 days up to today after midnight, so a day's late values reach its file.
 */
async function exports(): Promise<void> {
  // After the first passes, so a start doesn't export an empty today.
  await sleep(10 * MINUTE_MS);
  // The UTC day of the last run that rewrote the 7 days: a run that starts late, past midnight's hour, still does.
  let rewrote = "";
  while (!stopping) {
    const now = Date.now();
    const today = recentDays(now, 1)[0]!;
    const days = rewrote === today ? [today] : recentDays(now, 7);
    let ok = true;
    for (const { metadata } of chosen)
      if (!stopping) ok = (await exportSource(metadata.id, days)) && ok;
    if (ok && days.length > 1) rewrote = today;
    const next =
      Math.ceil((Date.now() - EXPORT_MINUTE * MINUTE_MS) / HOUR_MS) * HOUR_MS +
      EXPORT_MINUTE * MINUTE_MS;
    await sleep(next - Date.now());
  }
}

/** Run server/export.ts for one source, in a pass slot so it shares the passes' memory budget; whether it succeeded. */
async function exportSource(id: string, days: string[]): Promise<boolean> {
  await passSlots.acquire();
  try {
    // The stop may have come during the wait for a slot.
    if (stopping) return false;
    return await new Promise<boolean>((resolve) => {
      const child = spawn(process.execPath, [EXPORT, id, days.join(",")], {
        stdio: ["ignore", "inherit", "pipe"],
      });
      child.stderr!.on("data", (chunk) => process.stderr.write(chunk));
      running.add(child);
      const timer = setTimeout(() => child.kill("SIGKILL"), PASS_TIMEOUT_MS);
      child.on("close", (code) => {
        clearTimeout(timer);
        running.delete(child);
        if (code !== 0) console.error(`${id}: export ended with ${code}`);
        resolve(code === 0);
      });
    });
  } finally {
    passSlots.release();
  }
}

/** Poll one source until the process stops (`schedule`). */
async function run(source: Source): Promise<void> {
  const id = source.metadata.id;
  // A source polled hourly by agreement, as CCO is, waits for the hour since its last pass, so a restart doesn't
  // read every site again within it.
  if (source.metadata.poller === "hourly") {
    const last = await live.lastPass(id).catch(() => null);
    if (last !== null && Date.now() - last < HOUR_MS) {
      console.error(`${id}: waits until an hour after its last pass`);
      await sleep(last + HOUR_MS - Date.now());
    }
  }
  // The source's passes in a row that its host answered no connection of.
  let silent = 0;
  await schedule({
    pass: async (due, seeding) => {
      const hourly = source.metadata.poller === "hourly";
      const result = await pass(id, due, seeding, hourly).catch((error: unknown) => {
        // A pass that ends with no result breaks the run, as one the host answered does.
        silent = 0;
        if (hourly) resting.set(id, Date.now() + HOUR_MS);
        throw error;
      });
      silent = unreachable(result.summary) ? silent + 1 : 0;
      if (result.summary?.blocked) resting.set(id, Date.now() + BLOCKED_MS);
      // A pass that failed may have read its sites and not recorded itself.
      if (hourly && !result.ok) resting.set(id, Date.now() + HOUR_MS);
      if (silent && !stopping) await restartIfDue(id, silent);
      return result;
    },
    refresh: () => refresh(id),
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
  if (stopping) {
    passSlots.release();
    throw new Error("stopping");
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
      passSlots.release();
      throw new PassError(error instanceof Error ? error.message : String(error), started);
    }
    running.add(child);
    if (hourly) agreed++;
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
      if (hourly) agreed--;
      passSlots.release();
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

/**
 * Start the Monthly refresh of one source, as the hourly workflow does on a
 * datum change: unless one that refreshes it started on `main` in the last day.
 * Returns whether a refresh started or one already had.
 */
async function refresh(source: string): Promise<boolean> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.error(`${source}: a datum changed; set GITHUB_TOKEN to start its refresh`);
    return false;
  }
  const api = "https://api.github.com/repos/openwatersio/stillwell/actions/workflows/monthly.yml";
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "stillwell-ingest",
  };
  const since = new Date(Date.now() - 24 * HOUR_MS).toISOString();
  const runs = await fetch(
    `${api}/runs?branch=main&event=workflow_dispatch&per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
    { headers, signal: AbortSignal.timeout(30_000) },
  );
  if (!runs.ok) {
    console.error(`${source}: can't list refreshes: ${await runs.text()}`);
    return false;
  }
  const { workflow_runs } = (await runs.json()) as {
    workflow_runs: { display_title: string; conclusion: string | null }[];
  };
  // The titles monthly.yml gives a refresh, as the hourly workflow matches them.
  const refreshes = new RegExp(`^(Monthly|Refresh( [a-z-]+)* ${source}( [a-z-]+)*)$`);
  if (workflow_runs.some((r) => r.conclusion !== "cancelled" && refreshes.test(r.display_title)))
    return true;
  const response = await fetch(`${api}/dispatches`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: "main", inputs: { sources: source } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) console.error(`${source}: refresh not started: ${await response.text()}`);
  return response.ok;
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
