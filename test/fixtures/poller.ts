// Run the real poller loops on a clock, replacing only their children and remote endpoints.
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";

const minute = 60_000;
const midnight = Date.parse("2026-01-01T00:00Z");
const firstExport = Number(process.env.TEST_FIRST_EXPORT_MINUTES);
// A restart at 23:51 starts the export ten minutes later, at 00:01.
mock.timers.enable({ apis: ["Date", "setTimeout"], now: firstExport ? midnight - 9 * minute : midnight });
const ready = Promise.withResolvers<void>();
let claims = 0;
let starting = 0;
globalThis.fetch = async (url) => {
  switch (new URL(String(url)).pathname) {
    case "/cdn-cgi/trace":
      ready.resolve();
      return new Response("ip=192.0.2.1");
    case "/last-clean-pass":
      return Response.json({ finished: Date.now() - 45 * minute });
    case "/start-hour":
      if (process.env.TEST_STARTUP === "duplicate") console.log("hourly scheduler");
      if (process.env.TEST_STARTUP === "offline") return new Response(null,{status:503});
      if (process.env.TEST_STARTUP === "late" && Date.now()<midnight+66*minute) return new Response(null,{status:404});
      if (process.env.TEST_STARTUP === "missing" && starting++ === 0) return new Response(null,{status:404});
      return Response.json({ wait: process.env.TEST_STARTUP ? 62 * minute : 5000 });
    case "/reserve-hour":
      if (process.env.TEST_STARTUP === "duplicate" && Date.now()<midnight+62*minute) throw new Error("early duplicate scheduler");
      claims++;
      if(process.env.TEST_STARTUP==="unavailable")return new Response(null,{status:503});
      if (claims === 1 && process.env.TEST_STARTUP === "error") return new Response(null,{status:503});
      if (claims === 1 && process.env.TEST_STARTUP === "deferred") return Response.json({wait:10*minute});
      // Between two unreachable passes, D1 defers the poll for five minutes.
      // On retry the reply is still in flight when EA becomes due for a restart.
      if (claims === 3) await new Promise((resolve) => setTimeout(resolve, 45_000));
      return Response.json({ wait: claims === 2 ? 5 * minute : 0 });
    default:
      throw new Error(`Unexpected request to ${url}`);
  }
};

mock.method(
  childProcess,
  "spawn",
  (_cmd: string, [file, source, days]: string[], options: { env?: NodeJS.ProcessEnv }) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
    });
    const exporting = file.endsWith("export.ts");
    const final = days === "2025-12-26";
    const first = firstExport && exporting && final && source === "cco" && Date.now() < midnight + 5 * minute;
    if (firstExport && exporting) console.log("starting", source, new Date().toISOString().slice(11, 16), final ? "final" : "regular");
    setTimeout(() => {
      if (exporting) {
        console.log("export", source, days);
        console.log("temporary", options.env?.TMPDIR ?? "");
        if (firstExport) {
          if (!first) child.stdout.emit("data", days.replaceAll(",", "\n") + "\n");
          child.emit("close", first ? 1 : 0);
          return;
        }
        // CCO has no list. EA completed one day and died mid-line on the second.
        if (source === "ea" && days.includes("2025-12-27")) child.stdout.emit("data", "2025-12-27\n2025-12-28");
        child.emit("close", source === "ea" ? 1 : 0);
      } else {
        console.log("pass", source, claims);
        if (source==="cco") console.log("elapsed",Date.now()-midnight);
        const healthy = source === "cco" && process.env.TEST_HEALTHY_HOURLY === "1";
        const summary = {
          stations: 1,
          failed: healthy ? [] : ["station (fetch failed: ETIMEDOUT)"],
        };
        const offline = ["offline", "unavailable"].includes(process.env.TEST_STARTUP ?? "");
        const intervals = source === "cco" ? [0] : offline ? [179 * 60, 180 * 60] : [65 * 60];
        child.stdout.emit("data", JSON.stringify({ summary, intervals, seeded: true }));
        child.emit("close", 0);
      }
    }, first ? firstExport * minute : 1000);
    return child;
  },
);
syncBuiltinESMExports();

let done = false;
const run = import("../../server/ingest.ts").then(() => (done = true));
await Promise.race([ready.promise, run]);
for (let seconds = 0; seconds < (process.env.TEST_STARTUP ? 220 : 70) * 60 && !done; seconds++) {
  await setImmediate();
  mock.timers.tick(1000);
}
if (!done) throw new Error("Poller did not restart");
await run;
console.log("stopped after", Date.now() - midnight);
