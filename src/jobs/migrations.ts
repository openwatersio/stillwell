import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { INGEST_OPTIONS } from "../ingest-options.ts";
import { MAX_TIMEOUT, commandProblems, isSource, laneOf, words } from "./commands.ts";

/**
 * The work a merged change needs done to the store, which the Migrations
 * workflow runs once, one step at a time, after the change merges
 * (src/migrations/README.md).
 */
export interface Migration {
  description: string;
  /**
   * What the migration writes, which a migration that fails holds back and one
   * waiting for it shares: each source its steps name, `links` and `matches`
   * (`written`), and any other source whose state it depends on.
   */
  touches?: string[];
  /**
   * What fixed its failed step, where the fix is outside the step's own text,
   * as in an adapter or a shared function. A change to it retries the failed
   * step, as a change to the step does (`mended`).
   */
  fixed?: string;
  steps: Step[];
}

export type Step =
  /** ingest.ts arguments, separated by spaces; `timeout` in minutes, 180 by default. */
  | { ingest: string; timeout?: number }
  /** A read-back of the store, which throws when it finds something wrong; `timeout` in minutes, 30 by default. */
  | { check: string; verify: (store: string) => Promise<void>; timeout?: number };

/** Flags a step can't pass: the `--accept-*` ones accept whatever the source reports when the step runs, long after the review. */
const REFUSED = ["--accept-epochs", "--accept-withheld", "--accept-matches", "--dry-run"];

export function argsOf(step: { ingest: string }): string[] {
  return step.ingest.split(/\s+/).filter(Boolean);
}

/** An option's value as scripts/ingest.ts reads it: the last one given, or none where the arguments don't parse. */
function option(args: string[], name: string): string | undefined {
  try {
    const value = parseArgs({ args, options: INGEST_OPTIONS, allowPositionals: true }).values[
      name as keyof typeof INGEST_OPTIONS
    ];
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a migration's steps write: the source each ingest step names, and
 * `links` or `matches` for a step that rewrites that file whole. `publish`
 * isn't counted: it rebuilds its files from whatever the lists hold, as
 * Compact daily and Monthly do whether or not a migration is stopped, and
 * nearly every migration has one.
 */
export function written(migration: Migration): string[] {
  const out = (migration.steps ?? []).flatMap((step) => {
    if (!("ingest" in step)) return [];
    const [command, source] = words(argsOf(step));
    if (command === "links" || command === "matches") return [command];
    return command === "publish" || !source ? [] : [source];
  });
  return [...new Set(out)].sort();
}

/**
 * Whether a migration's own steps answer for a station's new epochs: a
 * `backfill` step names it, or takes the stations of an erratum
 * (`erratum:<id>`) and `listed`, each station's errata as `stations.parquet`
 * gave them before this publish rewrote it, lists the erratum at it, as the
 * step read them. A step that takes `all` or `preliminary`, or a `stations`
 * step, names no station, and may be unable to write what one waits on.
 */
export function answersFor(
  migration: Migration,
  listed: Map<string, string[]> = new Map(),
): (station: string) => boolean {
  const ids = new Set<string>();
  const errata: [string, string][] = [];
  for (const step of migration.steps ?? []) {
    if (!("ingest" in step)) continue;
    const [command, source, which] = words(argsOf(step));
    if (command !== "backfill" || !source || !which) continue;
    if (which.startsWith("erratum:")) errata.push([source, which.slice("erratum:".length)]);
    // As backfill takes them, with the source or without.
    else
      for (const id of which.split(","))
        ids.add(id.startsWith(`${source}/`) ? id : `${source}/${id}`);
  }
  return (station) =>
    ids.has(station) ||
    errata.some(
      ([source, id]) =>
        station.startsWith(`${source}/`) && (listed.get(station) ?? []).includes(id),
    );
}

/**
 * Whether stations a publish kept on their published epochs (`waiting`) fail
 * it: in a migration (`STILLWELL_MIGRATION`), one its own steps answer for
 * (`answersFor`, with `listed`, the errata `stations.parquet` gave each
 * station before the publish); outside one, any, where the run asks
 * (`STILLWELL_FAIL_ON_WAITING`, which Compact daily sets). So a station that
 * waits on a backfill nobody has run fails the nightly publish, and never an
 * unrelated migration.
 */
export async function waitingFails(
  waiting: string[],
  env: NodeJS.ProcessEnv = process.env,
  migrations?: [string, Migration][],
  listed?: Map<string, string[]>,
): Promise<boolean> {
  if (!waiting.length) return false;
  const id = env.STILLWELL_MIGRATION;
  if (!id) return Boolean(env.STILLWELL_FAIL_ON_WAITING);
  const migration = (migrations ?? (await loadMigrations())).find(([m]) => m === id)?.[1];
  if (!migration) return false;
  const answers = answersFor(migration, listed);
  return waiting.some(answers);
}

/** What a migration holds or waits for: what it declares, what its steps write, and what its record names. */
function touched(migration: Migration, row?: Progress): string[] {
  return [
    ...new Set([...written(migration), ...(migration.touches ?? []), ...(row?.touches ?? [])]),
  ].sort();
}

/**
 * What a migration's remaining steps read beyond what it touches: measuring
 * `links` or `matches` whole reads every source, and `links` follows the pairs
 * `matches` agreed.
 */
function reads(migration: Migration, row?: Progress): { every: boolean; matches: boolean } {
  const measured = (migration.steps ?? []).slice(row?.step ?? 0).flatMap((step) => {
    if (!("ingest" in step)) return [];
    const args = argsOf(step);
    const [command] = words(args);
    return (command === "links" || command === "matches") && !args.includes("--prune")
      ? [command]
      : [];
  });
  return { every: measured.length > 0, matches: measured.includes("links") };
}

/** The first migration that has to declare `touches`. */
export const DECLARES_SINCE = "20261208";

/**
 * What a migration named from `DECLARES_SINCE` lacks: a `misplaced` left to
 * the Ingest workflow, a check after its last write, and a full declaration.
 * `npm test` refuses these, and the workflow doesn't, since it goes by what
 * the steps write whatever is declared: a stop here would hold every
 * migration back.
 */
export function declarationProblems(id: string, migration: Migration): string[] {
  if (id < DECLARES_SINCE) return [];
  const out: string[] = [];
  // `misplaced` drops rows only once the published list has stood for hours (src/store/misplaced.ts), longer than a
  // migration's steps are apart, and fails while any waits.
  if ((migration.steps ?? []).some((s) => "ingest" in s && words(argsOf(s))[0] === "misplaced"))
    out.push("leave `misplaced` to Compact daily, which runs it once the migration is done");
  // Nobody watches a migration once it merges, so its last write is read back by a check.
  const last = (migration.steps ?? []).findLastIndex((s) => "check" in s);
  if (last < 0) out.push("add a `check` step that reads back what the steps wrote");
  else if (written({ ...migration, steps: migration.steps.slice(last + 1) }).length)
    out.push("end with a `check` step: only `publish` follows the last one");
  if (!migration.touches) return [...out, `declare touches: ${JSON.stringify(written(migration))}`];
  const missing = written(migration).filter((t) => !migration.touches!.includes(t));
  if (missing.length) out.push(`touches lacks ${missing.join(", ")}, which its steps write`);
  for (const t of migration.touches)
    if (t !== "links" && t !== "matches" && !isSource(t))
      out.push(`touches: ${t} isn't a source, links or matches`);
  return out;
}

/** Why a migration can't run unattended, or nothing when it can. */
export function problems(migration: Migration): string[] {
  const out: string[] = [];
  if (!migration.steps?.length) out.push("no steps");
  // A check reads back what the steps before it wrote, so one with none before it reads the store unchanged.
  else if ("check" in migration.steps[0])
    out.push("its first step is a check, with nothing yet to check");
  for (const step of migration.steps ?? []) {
    if ("check" in step) {
      if (typeof step.verify !== "function") out.push(`check ${step.check}: no verify`);
      const timeout = step.timeout ?? 30;
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_TIMEOUT)
        out.push(`check ${step.check}: timeout ${timeout} isn't 1 to ${MAX_TIMEOUT} minutes`);
      continue;
    }
    const args = argsOf(step);
    const timeout = step.timeout ?? 180;
    out.push(...commandProblems(args, timeout));
    // Unlike the boolean flags, this decision takes a date in either
    // --name value or --name=value form.
    if (option(args, "accept-missing") !== undefined)
      out.push(`${step.ingest}: a step can't pass --accept-missing`);
    for (const flag of REFUSED.filter((f) => args.includes(f)))
      out.push(`${step.ingest}: a step can't pass ${flag}`);
    // A requalify that stops at its budget leaves stations for a later run and still succeeds.
    const [command] = words(args);
    // So does a budgeted backfill, which nothing takes up after the step.
    if (
      command === "backfill" &&
      (option(args, "budget") !== undefined || args.includes("--resume"))
    )
      out.push(`${step.ingest}: a step's backfill takes no --budget or --resume`);
    const budget = option(args, "budget");
    const requalifies =
      command === "requalify" || (command === "analyze" && args.includes("--requalify"));
    if (
      requalifies &&
      (command === "analyze" || budget !== undefined) &&
      !(Number(budget) >= timeout)
    )
      out.push(`${step.ingest}: pass a --budget of at least the timeout, ${timeout}`);
  }
  out.push(...unpruned(migration.steps ?? []));
  return out;
}

/**
 * A `withhold` or `drop` leaves its stations' rows in matches.parquet and links.parquet until a
 * `matches --prune` and a `links --prune` after it take them out, as the Ingest workflow's prune jobs do.
 */
function unpruned(steps: Step[]): string[] {
  const ingest = steps.map((s) => ("ingest" in s ? argsOf(s) : []));
  const last = ingest.findLastIndex((args) => ["withhold", "drop"].includes(words(args)[0]!));
  if (last < 0) return [];
  const after = ingest.slice(last + 1);
  return ["matches", "links"]
    .filter((c) => !after.some((args) => words(args)[0] === c && args.includes("--prune")))
    .map(
      (c) =>
        `${(steps[last] as { ingest: string }).ingest}: follow it with a \`${c} --prune\` step`,
    );
}

/** Every migration in src/migrations/, by ID (its file name), sorted. */
export async function loadMigrations(
  dir = new URL("../migrations/", import.meta.url),
): Promise<[string, Migration][]> {
  const names = (await readdir(dir)).filter((f) => f !== "README.md" && !f.startsWith("."));
  const bad = names.filter((f) => {
    const m = /^(\d{4})(\d{2})(\d{2})-[a-z0-9-]+\.ts$/.exec(f);
    const date = m && `${m[1]}-${m[2]}-${m[3]}`;
    return !(
      date &&
      !Number.isNaN(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date)
    );
  });
  if (bad.length)
    throw new Error(`src/migrations/ holds ${bad.join(", ")}, not named YYYYMMDD-name.ts`);
  // By ID, the name without .ts, so migrations merged together run in one order: "-" sorts before "." in a name.
  const byId = names.map((f) => f.replace(/\.ts$/, "")).sort();
  return Promise.all(
    byId.map(async (id) => {
      const f = `${id}.ts`;
      const { default: migration } = (await import(new URL(f, dir).href)) as {
        default: Migration;
      };
      return [id, migration] as [string, Migration];
    }),
  );
}

/**
 * A digest of a step as written, which tells whether a later edit changed it:
 * an ingest step's arguments, a check's name and the text of its `verify`,
 * comments and layout included, and the timeout. What a step reads from
 * elsewhere, such as a constant its `verify` names, isn't part of it.
 */
export function print(step: Step): string {
  const parts =
    "ingest" in step
      ? ["ingest", argsOf(step).join(" "), step.timeout ?? null]
      : ["check", step.check, String(step.verify), step.timeout ?? null];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

/** One migration's progress, as `.state/migrations.json` in the store holds it. */
export interface Progress {
  id: string;
  /** The next step to run, or the number of steps once done. */
  step: number;
  state: "running" | "done" | "failed";
  error: string | null;
  updated: string;
  /** What the migration writes, as of the last step recorded; absent on rows recorded without it. */
  touches?: string[];
  /** Set by a retry until a step succeeds: a migration under way that shares something goes first. */
  retried?: boolean;
  /** The ID of the Migrations run that has taken the row's step, until the step is recorded. */
  claimed?: string;
  /**
   * From a failure until a step succeeds: each step's `print` as the failed
   * step ran, and the migration's `fixed`, '' for none. Absent on a failure
   * recorded without them, which only a `retry` runs again.
   */
  steps?: string[];
  fixed?: string;
}

/**
 * The record: the last migration done before it began, '' for none, and each migration's progress, those up to the
 * baseline included as done, so they never run.
 */
export interface Record {
  baseline: string;
  migrations: Progress[];
}

/** What a migration that declares no `touches` is queued over, and those behind it. */
const EVERYTHING = "everything, with no touches declared";

/** A step to run. */
export type Run =
  | { id: string; step: number; kind: "ingest"; args: string[]; lane: string; timeout: number }
  | { id: string; step: number; kind: "check"; lane: "check"; timeout: number };

/**
 * What the workflow does next: a stop of every migration, with why; or the step
 * to take, if any, whether another run could take one beside it (`more`), the
 * failed migrations, those waiting, each behind one that touches the same, and
 * those queued, each behind one with a step taken or free to take one.
 */
export type Next =
  | { stopped: string }
  | {
      run: Run | null;
      more: boolean;
      failed: { id: string; error: string | null; since: string }[];
      waiting: { id: string; behind: string; over: string }[];
      queued: { id: string; behind: string; over: string }[];
    };

/**
 * The next step to take. A failed migration waits for a retry or a skip, and
 * holds back every other that shares something it touches (`touched`); so does
 * one waiting behind it, for those after it. A migration with a `links` or
 * `matches` step still to measure whole also waits while any source is held,
 * and a `links` one while `matches` is. The rest are in order: a migration
 * whose step a run has taken (`claimed`), then those partway through their
 * steps, those not retried before retried ones and any that measures after any
 * that doesn't, then by name those the record doesn't have. Each is queued
 * behind any before it that it shares something with, or whose measuring
 * reads what it writes, so migrations that share nothing have steps taken at
 * once, and those that share run in that order, none's steps between
 * another's. One that declares no `touches`, or none at all, says nothing of
 * what its checks read, so it is queued behind every one before it and every
 * one after it behind it. The step is the first's that is neither queued nor
 * claimed.
 */
export function next(migrations: [string, Migration][], record: Record): Next {
  const rows = new Map(record.migrations.map((r) => [r.id, r]));
  // A failed or unfinished migration whose file is gone, as when one is renamed, stops them all: its record would
  // otherwise be passed over, and the renamed file run again from its first step.
  const files = new Set(migrations.map(([id]) => id));
  const lost = record.migrations.find((r) => r.state !== "done" && !files.has(r.id));
  if (lost)
    return {
      stopped: `the record has ${lost.id} ${lost.state}, but src/migrations/ has no such file: restore it, or skip ${lost.id}`,
    };
  const state = (id: string) => rows.get(id)?.state;
  const failed = migrations.filter(([id]) => state(id) === "failed");
  // What each held thing waits on.
  const held = new Map<string, string>();
  const hold = (id: string, migration: Migration) => {
    for (const t of touched(migration, rows.get(id))) if (!held.has(t)) held.set(t, id);
  };
  for (const [id, migration] of failed) hold(id, migration);
  // A sort keeps the order by name within each rank.
  const rank = ([id, migration]: [string, Migration]) => {
    const row = rows.get(id)!;
    return (row.claimed ? -4 : 0) + (row.retried ? 2 : 0) + (reads(migration, row).every ? 1 : 0);
  };
  const queue = [
    ...migrations.filter(([id]) => state(id) === "running").sort((a, b) => rank(a) - rank(b)),
    ...migrations.filter(([id]) => !rows.has(id)),
  ];
  const waiting: { id: string; behind: string; over: string }[] = [];
  const queued: { id: string; behind: string; over: string }[] = [];
  // What the migrations before this one in the queue write, and `matches` where one reads it, by the first such.
  const busy = new Map<string, string>();
  // The first before this one that reads every source.
  let measuring: string | undefined;
  // The first before this one, and the first that declares nothing it touches.
  let ahead: string | undefined;
  let undeclared: string | undefined;
  const free: [string, Migration][] = [];
  const occupy = (
    id: string,
    things: string[],
    reading: ReturnType<typeof reads>,
    alone: boolean,
  ) => {
    for (const t of things) if (!busy.has(t)) busy.set(t, id);
    if (reading.matches && !busy.has("matches")) busy.set("matches", id);
    if (reading.every) measuring ??= id;
    if (alone) undeclared ??= id;
    ahead ??= id;
  };
  // A migration skipped while a run had its step: the step goes on, at the row's step, so it counts as before every
  // other until that run ends. One whose file is gone says nothing of what it reads.
  for (const row of record.migrations) {
    if (row.state !== "done" || !row.claimed) continue;
    const migration = migrations.find(([id]) => id === row.id)?.[1];
    if (!migration) occupy(row.id, row.touches ?? [], { every: false, matches: false }, true);
    else occupy(row.id, touched(migration, row), reads(migration, row), !migration.touches?.length);
  }
  for (const [id, migration] of queue) {
    const row = rows.get(id);
    const reading = reads(migration, row);
    const things = touched(migration, row);
    const over =
      things.find((t) => held.has(t)) ??
      (reading.every ? [...held.keys()].find(isSource) : undefined) ??
      (reading.matches && held.has("matches") ? "matches" : undefined);
    if (over !== undefined) {
      waiting.push({ id, behind: held.get(over)!, over });
      hold(id, migration);
      continue;
    }
    const shared =
      things.find((t) => busy.has(t)) ??
      (reading.every ? [...busy.keys()].find(isSource) : undefined) ??
      (reading.matches && busy.has("matches") ? "matches" : undefined);
    const source = things.find(isSource);
    const alone = !migration.touches?.length;
    if (shared !== undefined) queued.push({ id, behind: busy.get(shared)!, over: shared });
    else if (measuring !== undefined && source !== undefined)
      queued.push({ id, behind: measuring, over: source });
    else if (undeclared !== undefined) queued.push({ id, behind: undeclared, over: EVERYTHING });
    else if (alone && ahead !== undefined) queued.push({ id, behind: ahead, over: EVERYTHING });
    else if (!row?.claimed) free.push([id, migration]);
    occupy(id, things, reading, alone);
  }
  const out = {
    more: free.length > 1,
    failed: failed.map(([id]) => ({
      id,
      error: rows.get(id)!.error,
      since: rows.get(id)!.updated,
    })),
    waiting,
    queued,
  };
  if (!free.length) return { run: null, ...out };
  const [id, migration] = free[0]!;
  const found = problems(migration);
  if (found.length) return { stopped: `${id} can't run: ${found.join("; ")}` };
  const index = rows.get(id)?.step ?? 0;
  const step = migration.steps[index];
  if (!step)
    return {
      stopped: `${id} has ${migration.steps.length} steps, but its record is at step ${index}`,
    };
  if ("check" in step)
    return {
      run: { id, step: index, kind: "check", lane: "check", timeout: step.timeout ?? 30 },
      ...out,
    };
  const args = argsOf(step);
  return {
    run: {
      id,
      step: index,
      kind: "ingest",
      args,
      lane: laneOf(args),
      timeout: step.timeout ?? 180,
    },
    ...out,
  };
}

/**
 * What each migration not yet done touches, by the first such migration: one
 * failed, running, or not started. With no record, no migration has run, so
 * every one counts.
 */
export function unfinished(
  migrations: [string, Migration][],
  record: Record | null,
): Map<string, string> {
  const rows = new Map(record?.migrations.map((r) => [r.id, r]) ?? []);
  const out = new Map<string, string>();
  for (const [id, migration] of migrations) {
    const row = rows.get(id);
    // One skipped while a run had its step still has that step going.
    if (row?.state === "done" && !row.claimed) continue;
    for (const t of touched(migration, row)) if (!out.has(t)) out.set(t, id);
  }
  // One whose file is gone still holds what its record names.
  for (const row of record?.migrations ?? [])
    if ((row.state !== "done" || row.claimed) && !migrations.some(([id]) => id === row.id))
      for (const t of row.touches ?? []) if (!out.has(t)) out.set(t, row.id);
  return out;
}

function put(record: Record, row: Progress): Record {
  return { ...record, migrations: [...record.migrations.filter((r) => r.id !== row.id), row] };
}

/** A new record whose baseline is `id` ('' for none), with every migration named up to it done. */
export function begin(migrations: [string, Migration][], id: string, now = new Date()): Record {
  if (id && !migrations.some(([m]) => m === id)) throw new Error(`no migration ${id}`);
  return {
    baseline: id,
    migrations: migrations
      .filter(([m]) => id && m <= id)
      .map(([m, migration]) => ({
        id: m,
        step: migration.steps.length,
        state: "done",
        error: "done before the record began",
        updated: now.toISOString(),
      })),
  };
}

/**
 * The record with step `step` of `id` taken by the Migrations run `run`, which
 * `done` or `fail` ends. A migration with no row gets one, `running` at its
 * first step.
 */
export function claim(
  record: Record,
  migrations: [string, Migration][],
  id: string,
  step: number,
  run: string,
  now = new Date(),
): Record {
  const migration = migrations.find(([m]) => m === id)?.[1];
  if (!migration) throw new Error(`no migration ${id}`);
  const row = record.migrations.find((r) => r.id === id);
  if (row ? row.state !== "running" || row.step !== step || row.claimed : step !== 0)
    throw new Error(
      `can't take step ${step} of ${id}: the record has it ${row ? `${row.state} at step ${row.step}${row.claimed ? `, taken by run ${row.claimed}` : ""}` : "not started"}`,
    );
  return put(
    record,
    row
      ? { ...row, claimed: run }
      : {
          id,
          step: 0,
          state: "running",
          error: null,
          updated: now.toISOString(),
          touches: touched(migration),
          claimed: run,
        },
  );
}

/**
 * The record without the claims of runs that have ended: a run that ends with
 * its step unrecorded, as when the step was cancelled before it started, leaves
 * the step for the next run. A row a claim began, with no step recorded, goes
 * with its claim, so the migration is not started again. The same record
 * where no claim's run has ended.
 */
export function release(record: Record, ended: (run: string) => boolean): Record {
  if (!record.migrations.some((r) => r.claimed && ended(r.claimed))) return record;
  return {
    ...record,
    migrations: record.migrations.flatMap((r) => {
      if (!r.claimed || !ended(r.claimed)) return [r];
      // Only a retry of a first step that failed leaves a running row at step 0 otherwise.
      if (r.state === "running" && r.step === 0 && !r.retried) return [];
      const { claimed: _, ...rest } = r;
      return [rest];
    }),
  };
}

/** Whether a migration was skipped, so the result of a step a run had taken then isn't recorded. */
export function skipped(record: Record, id: string): boolean {
  const row = record.migrations.find((r) => r.id === id);
  return row?.state === "done" && row.error === "skipped";
}

/** The record after step `step` of `id` succeeded: the next step, or done after the last. */
export function done(
  record: Record,
  migrations: [string, Migration][],
  id: string,
  step: number,
  now = new Date(),
): Record {
  const migration = migrations.find(([m]) => m === id)?.[1];
  if (!migration) throw new Error(`no migration ${id}`);
  // A step recorded twice, or from an old workflow attempt, can't move a row on from a later step or a finish, such as
  // a skip. A row failed at this step can still be recorded done. The workflow runs no job on a re-run.
  const row = record.migrations.find((r) => r.id === id);
  if (row ? row.state === "done" || row.step !== step : step !== 0)
    throw new Error(
      `can't record step ${step} of ${id}: the record has it ${row ? `${row.state} at step ${row.step}` : "not started"}`,
    );
  const last = step + 1 >= migration.steps.length;
  return put(record, {
    id,
    step: step + 1,
    state: last ? "done" : "running",
    error: null,
    updated: now.toISOString(),
    touches: touched(migration, row),
  });
}

/** The record after step `step` of `id` failed, which holds back every migration that touches what it touches. */
export function fail(
  record: Record,
  migrations: [string, Migration][],
  id: string,
  step: number,
  error: string,
  now = new Date(),
): Record {
  const migration = migrations.find(([m]) => m === id)?.[1];
  const row = record.migrations.find((r) => r.id === id);
  return put(record, {
    id,
    step,
    state: "failed",
    error,
    updated: now.toISOString(),
    // A failure is recorded even where its file is gone, with what the record had.
    touches: migration ? touched(migration, row) : row?.touches,
    ...(migration
      ? { steps: (migration.steps ?? []).map(print), fixed: migration.fixed ?? "" }
      : {}),
  });
}

/** A fix `mended` doesn't retry: why, and what to do about it. */
export interface Refused {
  id: string;
  why: string;
  advice: string;
}

/**
 * The failed migrations a change merged since has fixed: those to retry, and
 * those the edit rules out, with why. A fix changes the step that failed
 * (`print`) or the migration's `fixed`, so a change to neither, such as a
 * comment outside the steps or an import, retries nothing. An edit is a fix
 * to that one step: the record keeps only a step's number and the steps
 * before it have run as they were, and a change to those after it is a new
 * migration's work, so one that changes the number of steps or any other step
 * isn't retried. Nor is one that can't run (`problems`), which would stop
 * every migration once retried. A failure recorded without its steps is left
 * for a `retry`.
 */
export function mended(
  migrations: [string, Migration][],
  record: Record,
): { retry: string[]; refused: Refused[] } {
  const out = { retry: [] as string[], refused: [] as Refused[] };
  for (const [id, migration] of migrations) {
    const row = record.migrations.find((r) => r.id === id);
    if (row?.state !== "failed" || !row.steps) continue;
    const now = (migration.steps ?? []).map(print);
    // Nothing fixed the step that failed, so a retry would run what failed.
    if (now[row.step] === row.steps[row.step] && (migration.fixed ?? "") === (row.fixed ?? ""))
      continue;
    const other = now.findIndex((s, i) => i !== row.step && s !== row.steps![i]);
    const found = problems(migration);
    if (now.length !== row.steps.length)
      out.refused.push({
        id,
        why: `it has ${now.length} steps, and had ${row.steps.length}`,
        advice: "put its steps back, or skip it",
      });
    else if (other >= 0)
      // A step's digest takes its `verify` as written, so one that reads the same store the same way can differ.
      out.refused.push({
        id,
        why: `step ${other} changed, and only step ${row.step}, which failed, can`,
        advice: `put step ${other} back as it was or, where it still does what it did, retry it; or skip it`,
      });
    else if (found.length)
      out.refused.push({ id, why: found.join("; "), advice: "fix its steps, or skip it" });
    else out.retry.push(id);
  }
  return out;
}

/** The record with a failed migration set to run its failed step again. */
export function retry(record: Record, id: string, now = new Date()): Record {
  const row = record.migrations.find((r) => r.id === id);
  if (row?.state !== "failed") throw new Error(`${id} hasn't failed`);
  return put(record, {
    ...row,
    state: "running",
    error: null,
    updated: now.toISOString(),
    retried: true,
  });
}

/** The record with every failed migration set to run its failed step again, as after a failure they share. */
export function retryAll(record: Record, now = new Date()): Record {
  const failed = record.migrations.filter((r) => r.state === "failed");
  if (!failed.length) throw new Error("no migration has failed");
  return failed.reduce((out, r) => retry(out, r.id, now), record);
}

/**
 * The record with a migration that failed or hasn't finished marked done without its remaining steps: one in
 * src/migrations/, or one the record has whose file is gone. A step a run has taken goes on, and its result isn't
 * recorded (`skipped`): the row keeps that run's claim, and what it touches, until the run ends, so `next` takes no
 * step that would run beside it.
 */
export function skip(
  record: Record,
  migrations: [string, Migration][],
  id: string,
  now = new Date(),
): Record {
  const row = record.migrations.find((r) => r.id === id);
  if (!row && !migrations.some(([m]) => m === id)) throw new Error(`no migration ${id}`);
  if (row?.state === "done") throw new Error(`${id} is done`);
  return put(record, {
    id,
    step: row?.step ?? 0,
    state: "done",
    error: "skipped",
    updated: now.toISOString(),
    ...(row?.claimed ? { touches: row.touches, claimed: row.claimed } : {}),
  });
}
