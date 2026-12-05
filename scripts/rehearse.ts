/**
 * Rehearses the migrations a change is about against the store before it
 * merges, reading only (src/migrations/README.md): STILLWELL_STORE, which CI
 * sets to the public store with no credentials.
 *
 *   node scripts/rehearse.ts --base origin/main   the migrations not yet done that the commits since the base change,
 *                                                  or whose sources' files they change, and each that has failed
 *   node scripts/rehearse.ts <id>...              these migrations, where the record doesn't have them as done,
 *                                                  and each that has failed
 *   node scripts/rehearse.ts check <id> <step>    one check's outcome, as JSON: what the rehearsal runs for each,
 *                                                  in a process of its own so it can be stopped
 *
 * `--limit <minutes>` is how long one check may read, 10 by default, and
 * `--total <minutes>` how long they all may, 35 by default. Exits 1 where a
 * migration the change names would fail after it merges, and 2 where the
 * store couldn't be read, which proves nothing: run it again.
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadMigrations, type Record } from "../src/jobs/migrations.ts";
import {
  MOST_YEARS,
  cites,
  lost,
  outcomeOf,
  pending,
  selected,
  unflagged,
  verdict,
  type Outcome,
} from "../src/jobs/rehearsal.ts";
import { errata } from "../src/sources/index.ts";
import { errataReader } from "../src/store/errata-reader.ts";
import { readJson } from "../src/store/parquet.ts";
import { migrationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const { values, positionals } = parseArgs({
  options: {
    base: { type: "string" },
    limit: { type: "string", default: "10" },
    total: { type: "string", default: "35" },
  },
  allowPositionals: true,
});
const migrations = await loadMigrations();

if (positionals[0] === "check") {
  const [, id, step] = positionals;
  const found = migrations.find(([m]) => m === id)?.[1].steps[Number(step)];
  if (!found || !("check" in found)) throw new Error(`${id} has no check at step ${step}`);
  let outcome: Outcome = { kind: "passed" };
  try {
    await found.verify(STORE);
  } catch (error) {
    outcome = outcomeOf(error);
  }
  console.log(JSON.stringify(outcome));
  process.exit(0);
}

// A check's own limit is at most 360 minutes, and a timer takes no more than 2^31 ms.
const limit = Number(values.limit) * 60_000;
const total = Number(values.total) * 60_000;
for (const [name, value] of Object.entries({ limit, total }))
  if (!(value > 0 && value <= 360 * 60_000))
    throw new Error(`--${name} isn't a number of minutes from 0 to 360`);
const started = Date.now();
const unknown = positionals.filter((id) => !migrations.some(([m]) => m === id));
if (unknown.length) throw new Error(`no migration ${unknown.join(", ")}`);

let changed = positionals.map((id) => `src/migrations/${id}.ts`);
if (values.base) {
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", `${values.base}...HEAD`], {
    encoding: "utf8",
  });
  // Without renames, so a migration file moved away is listed as changed.
  if (diff.status !== 0) throw new Error(`git diff ${values.base}...HEAD failed: ${diff.stderr}`);
  changed = [...changed, ...diff.stdout.split("\n").filter(Boolean)];
}
// No code a migration runs changed, so the store isn't asked.
if (!changed.some((path) => /^(src|scripts)\//.test(path))) {
  console.log("nothing under src/ or scripts/ changed: nothing to rehearse");
  process.exit(0);
}

const KINDS = ["passed", "failed", "crashed", "unreadable"];

/** One check, in a process of its own, stopped after `ms`. */
function rehearse(id: string, step: number, ms: number): Promise<Outcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [import.meta.filename, "check", id, String(step)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let [out, err, stopped] = ["", "", false];
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    const timer = setTimeout(() => {
      stopped = true;
      child.kill("SIGKILL");
    }, ms);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (stopped) return resolve({ kind: "timeout" });
      // It died without an outcome, as on a promise nothing awaited, or was killed, as for memory.
      const died: Outcome = {
        kind: "crashed",
        error: `the check's process ended with ${signal ?? `status ${code}`}: ${err.trim().split("\n").slice(-12).join("\n")}`,
      };
      if (code !== 0) return resolve(died);
      try {
        const outcome = JSON.parse(out.trim().split("\n").at(-1)!) as Outcome;
        resolve(KINDS.includes(outcome?.kind) ? outcome : died);
      } catch {
        resolve(died);
      }
    });
  });
}

const found = { error: 0, warning: 0, unreadable: 0 };
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, "### Migration rehearsal\n\n");
function say(level: "ok" | "warning" | "error" | "unreadable", id: string, text: string): void {
  if (level !== "ok") found[level]++;
  const line = `${id}: ${text}`;
  console.log(`${level === "ok" ? "ok" : level.toUpperCase()} ${line}`);
  // An annotation is one line.
  const flat = line.replace(/\r?\n/g, " ");
  if (process.env.GITHUB_ACTIONS && level !== "ok")
    console.log(
      `::${level === "warning" ? "warning" : "error"} title=Migration rehearsal::${flat}`,
    );
  // As it goes, so a job stopped partway leaves what it found.
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `- ${level === "ok" ? "ok" : `**${level}**`} ${flat}\n`,
    );
}

let record: Record | null = null;
try {
  record = (await readJson(migrationsPath(STORE))) as Record | null;
} catch (error) {
  const outcome = outcomeOf(error);
  if (outcome.kind !== "unreadable") throw error;
  say("unreadable", "the record", outcome.error);
}
if (record) {
  // A checkout behind the record lacks files the change didn't remove, so only a removal here fails.
  for (const id of lost(migrations, record))
    say(
      changed.includes(`src/migrations/${id}.ts`) ? "error" : "warning",
      id,
      "the record has it failed or under way, and src/migrations/ has no such file: on `main` every migration stops until it's restored or skipped",
    );
  const chosen = selected(migrations, record, changed);
  if (!chosen.length) console.log("no migration the change is about is still to run");
  const store = errataReader(() => STORE, STORE);
  const budget = { years: MOST_YEARS };
  for (const { id, migration, from, named } of chosen) {
    console.log(`\n${id}, from step ${from} of ${migration.steps.length}`);
    // What the change doesn't name failed before it, and is told, not held against it.
    const tell = (level: Parameters<typeof say>[0], text: string) =>
      say(
        level !== "ok" && !named ? "warning" : level,
        id,
        named ? text : `${text} (failed on the base, in files this change leaves alone)`,
      );
    try {
      const source = readFileSync(new URL(`../src/migrations/${id}.ts`, import.meta.url), "utf8");
      const flags = await unflagged(
        store,
        pending(migration, from, migration.steps.length),
        errata,
        (erratum) => cites(source, erratum),
        budget,
      );
      for (const problem of flags.problems) tell("error", problem);
      for (const note of flags.notes) tell("warning", note);
      if (flags.unread.length)
        tell("warning", `the rehearsal couldn't judge ${flags.unread.join("; ")}`);
    } catch (error) {
      const outcome = outcomeOf(error);
      if (outcome.kind !== "unreadable") throw error;
      tell("unreadable", outcome.error);
    }
    for (const [index, step] of migration.steps.entries()) {
      if (index < from || !("check" in step)) continue;
      const left = Math.min(limit, started + total - Date.now());
      const { level, text } = verdict(
        left > 0 ? await rehearse(id, index, left) : { kind: "unstarted" },
        pending(migration, from, index).length,
      );
      tell(level, `step ${index}, the check "${step.check}", ${text}`);
    }
  }
} else if (!found.unreadable)
  say(
    "error",
    "the record",
    `${migrationsPath(STORE)} isn't there, so no migration's progress is known`,
  );

if (found.unreadable)
  console.log(
    `\nThe store at ${STORE} couldn't be read, so the rehearsal proves nothing. Run it again.`,
  );
process.exit(found.error ? 1 : found.unreadable ? 2 : 0);
