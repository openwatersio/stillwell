/**
 * The Apply errata workflow's steps (.github/workflows/apply-errata.yml): it
 * requalifies the stations whose `flagged` errata spans differ from what the
 * store's record, `<source>/.state/applied.json`, says their flags were worked out
 * against, publishes, reads the store back, and moves each verified source's
 * record (docs/contributing/operations.md#errata).
 *
 *   node scripts/apply-errata.ts plan --out plan.json
 *   node scripts/apply-errata.ts apply <source> --plan plan.json --out outcome.json
 *   node scripts/apply-errata.ts verify --plan plan.json --outcomes <dir>
 *   node scripts/apply-errata.ts run                 all three, with a publish, on a local store
 *   node scripts/apply-errata.ts baseline            record the code's errata as applied, for every source
 *   node scripts/apply-errata.ts retry <source>      try a held source again
 *   node scripts/apply-errata.ts accept <source>     let a source held by the outside limit or the release check through once
 *   node scripts/apply-errata.ts held                the held sources, as the GitHub output `held`
 *
 * STILLWELL_STORE and its credentials are the store's, as for scripts/ingest.ts.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  clean,
  checkReleased,
  describe,
  FIRST_YEAR,
  fromJson,
  hashOf,
  hold,
  overLimit,
  planSource,
  publishedHash,
  reachOf,
  releasedSpans,
  settled,
  specsOf,
  toJson,
  unpublished,
  verified,
  withPending,
  type Applied,
  type HoldKind,
  type Reach,
  type SourcePlan,
  type StationYear,
} from "../src/jobs/errata.ts";
import { loadMigrations, unfinished, type Record as Migrations } from "../src/jobs/migrations.ts";
import { listOf, startedListOf } from "../src/refresh.ts";
import { sourcesFor } from "../src/sources/jobs.ts";
import { errata, errataProblems, sourceOf, sources } from "../src/sources/index.ts";
import { errataReader, StoreReadError } from "../src/store/errata-reader.ts";
import { readJson, readJsonArray, readRows, writeJson } from "../src/store/parquet.ts";
import {
  appliedBaselinePath,
  appliedPath,
  errataPath,
  migrationsPath,
  stationsPath,
} from "../src/store/paths.ts";
import { pool } from "../src/store/recent.ts";
import { requalifyInWorker } from "../src/store/requalify.ts";
import { readYears } from "../src/store/years.ts";
import { STORE } from "../src/store/stores.ts";

type Planned = SourcePlan & { reach: Reach[]; unlisted: string[] };
interface Plan {
  /** Every source the plan read; one not in `sources` had nothing to do. */
  checked: string[];
  sources: Planned[];
  /** The sources that couldn't be planned for a reason other than having no list yet, which fails the run. */
  broken: string[];
}
/**
 * How a source's apply job ended: `applied`; `held` over the outside limit;
 * `failed` for a reason a run can't fix by trying again; `unread` where a read
 * of the store failed; `waiting` for a migration that started after the plan.
 */
interface Outcome {
  source: string;
  status: "applied" | "held" | "failed" | "unread" | "waiting";
  reason: string;
  report: string[];
  outside: StationYear[];
  /** The spans each station's adapter flags itself, its errata's included. */
  adapter: { [station: string]: [number, number][] };
  /** Stations whose source couldn't judge them, whose flags requalify only raises. */
  unjudged: string[];
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    plan: { type: "string" },
    outcomes: { type: "string" },
  },
});
const [command, name] = positionals;

const readRecord = async (source: string) => {
  const record = (await readJson(appliedPath(STORE, source))) as Applied | null;
  return record && { ...record, pending: record.pending ?? [] };
};
const writeRecord = (record: Applied) => writeJson(appliedPath(STORE, record.source), record);

async function firstYears(source: string, work: SourcePlan["work"], planning = false) {
  const open = work
    .flatMap((w) => [...w.old, ...(w.new ? [w.new] : [])])
    .filter((s) => s.since === null);
  if (!open.length) return new Map<string, number>();
  const years = await readYears(STORE, source).catch((error: unknown) => {
    throw new StoreReadError(error);
  });
  // A short listing can hide an earlier file even after the mark clears.
  const first = new Map<string, number>();
  for (const row of years?.values() ?? []) {
    // Planning can overlap a normal writer. Apply checks again under
    // the source lock, and verification must not sign off a marked year.
    if (
      !planning &&
      row.year === null &&
      open.some((s) => !s.stations || s.stations.includes(row.id))
    )
      throw new StoreReadError(`${row.id}: reconcile the inventory before applying open spans`);
    if (row.year !== null && row.year < (first.get(row.id) ?? FIRST_YEAR))
      first.set(row.id, row.year);
  }
  return first;
}

function output(values: { [key: string]: string }): void {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v.replace(/\n/g, " ")}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
}

function summary(lines: string[]): void {
  for (const line of lines) console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n\n`);
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Whether an error is a failed read or a worker that exited, which another run
 * may not meet, rather than something in the data, as running out of memory is. A worker passes back only
 * the message, so it goes by DuckDB's and Node's words for them.
 */
const isRead = (text: string) =>
  /\b(IO|HTTP) Error\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|couldn't read the store|worker exited/i.test(
    text,
  );

/** The sources the workflow writes: those it may publish, as every scheduled job. */
const scheduled = () => sourcesFor("lists");

const waitsFor = async () =>
  unfinished(await loadMigrations(), (await readJson(migrationsPath(STORE))) as Migrations | null);

async function plan(): Promise<Plan> {
  if (!(await readJson(appliedBaselinePath(STORE)))) {
    summary([
      `No baseline at ${appliedBaselinePath(STORE)}, so no errata are applied: dispatch Apply errata with \`baseline\` once the store holds what the code's errata say.`,
    ]);
    return { checked: [], sources: [], broken: [] };
  }
  // A file that breaks the rules loses its errata, which would read as retired and clear their flags.
  if (errataProblems.length)
    throw new Error(
      `the errata files have problems, so nothing is applied: ${errataProblems.join("; ")}`,
    );
  const waits = await waitsFor();
  const thisYear = new Date().getUTCFullYear();
  const checked: string[] = [];
  const out: Planned[] = [];
  const lines: string[] = [];
  const broken: string[] = [];
  for (const source of scheduled()) {
    // One source that can't be planned, such as one whose list was lost, doesn't stop the rest.
    try {
      const record = await readRecord(source);
      const found = planSource(source, record, errata, waits);
      if (!found) {
        if (record?.held) {
          await writeRecord(settled(record));
          lines.push(`- ${source}: nothing left to do, so its hold is cleared`);
        }
        checked.push(source);
        continue;
      }
      // A migration's backfill can change flags while this job waits. Keep
      // those spans for a rollback even before reading the list or dry run.
      const track = !found.skipped || (record && waits.has(source));
      const pending = track && found.work.length ? withPending(record, found) : null;
      if (pending && record && toJson(pending.pending) !== toJson(record.pending))
        await writeRecord(pending);
      // A new source has no list until a refresh starts it, and publish leaves its errata out until then.
      const list = found.skipped ? [] : await startedListOf(STORE, sourceOf(source));
      if (!list) {
        lines.push(`- ${source}: not planned, no station list yet`);
        continue;
      }
      const { stations, unlisted } = found.skipped
        ? { stations: [], unlisted: [] }
        : reachOf(
            found.work,
            list.map((s) => s.id),
            thisYear,
            await firstYears(source, found.work, true),
          );
      if (pending && !record) await writeRecord(pending);
      checked.push(source);
      out.push({ ...found, reach: stations, unlisted });
      lines.push(
        found.skipped
          ? `- ${source}: ${found.skipped}`
          : `- ${source}: ${found.work.map((w) => `${w.id} ${!w.old.length ? "new" : !w.new ? "retired" : "changed"}`).join(", ") || "errata text only"}; ${stations.length} stations to requalify${unlisted.length ? `; not in its list, so not requalified: ${unlisted.join(", ")}` : ""}${found.accepted ? `; the ${found.accepted} check accepted` : ""}`,
      );
    } catch (error) {
      broken.push(source);
      lines.push(`- ${source}: not planned, ${clean(message(error))}`);
    }
  }
  summary([
    "### Errata to apply",
    "",
    ...(lines.length ? lines : ["Nothing: every source's record matches the code."]),
  ]);
  return { checked, sources: out, broken };
}

/**
 * Works the plan's stations out without writing, counting changed flags inside
 * and outside the spans, then, unless a station-year changes more than the limit
 * outside them, requalifies them with `ingest requalify`, which marks their
 * years as any requalify does.
 */
async function apply(p: Planned): Promise<Outcome> {
  const base = { source: p.source, adapter: {}, unjudged: [] as string[] };
  // A migration that started after the plan goes first: its steps can run between this job's.
  const migration = (await waitsFor()).get(p.source);
  if (migration)
    return {
      ...base,
      status: "waiting",
      reason: `waits for migration ${migration}`,
      report: [],
      outside: [],
    };
  const list = await listOf(STORE, sourceOf(p.source));
  const byId = new Map(list.map((s) => [s.id, s]));
  const outside: StationYear[] = [];
  const adapter: Outcome["adapter"] = {};
  const unjudged = new Set<string>();
  let inside = 0;
  const errors: string[] = [];
  // Worked out again under the source's lock, since a refresh may have changed the list since the plan.
  let first: Map<string, number>;
  try {
    first = await firstYears(p.source, p.work);
  } catch (error) {
    if (!(error instanceof StoreReadError)) throw error;
    return {
      ...base,
      status: "unread",
      reason: "inventory unavailable",
      report: [clean(message(error))],
      outside: [],
    };
  }
  const reach = reachOf(
    p.work,
    list.map((s) => s.id),
    new Date().getUTCFullYear(),
    first,
  ).stations;
  const tasks = reach.flatMap((r) => r.ranges.map((range) => ({ r, range })));
  await pool(tasks, 4, async ({ r, range: [start, end] }) => {
    try {
      const result = await requalifyInWorker(
        p.source,
        byId.get(r.id)!,
        STORE,
        start,
        end,
        undefined,
        { dryRun: true, spans: r.spans },
      );
      for (const y of result.years ?? []) {
        inside += y.inside;
        if (y.raised + y.cleared)
          outside.push({ station: r.id, year: y.year, raised: y.raised, cleared: y.cleared });
      }
      // A station's ranges can fall in different epochs, each with the adapter's spans for its own.
      adapter[r.id] = [...(adapter[r.id] ?? []), ...(result.suspect ?? [])];
      if (result.unjudged) unjudged.add(r.id);
    } catch (error) {
      errors.push(`${r.id}: ${message(error)}`);
    }
  });
  outside.sort((a, b) =>
    a.station < b.station ? -1 : a.station > b.station ? 1 : a.year - b.year,
  );
  const report = outside.map(describe);
  summary([
    `### ${p.source}`,
    "",
    `Dry run: ${inside} flags change inside the spans; ${outside.length} station-years change outside them.`,
    ...report.map((l) => `- ${l}`),
    ...[...unjudged].map(
      (id) => `- ${id}: the source can't judge its record, so requalify only raises its flags`,
    ),
  ]);
  const done = { ...base, report, outside, adapter, unjudged: [...unjudged].sort() };
  if (errors.length)
    return {
      ...done,
      status: errors.every(isRead) ? "unread" : "failed",
      reason: "the dry run failed",
      report: [...errors, ...report],
    };
  const over = overLimit(outside);
  if (over.length && p.accepted !== "outside")
    return {
      ...done,
      status: "held",
      reason: `${over.length} station-years change more than the limit outside the spans`,
    };
  // Each run of years once, over every station it covers: `all` where that's the whole list.
  const groups = Map.groupBy(
    reach.flatMap((r) => r.ranges.map(([start, end]) => ({ id: r.id, key: `${start} ${end}` }))),
    (g) => g.key,
  );
  for (const [key, group] of groups) {
    const ids = group.map((g) => g.id);
    const batches = ids.length === list.length ? [["all"]] : chunk(ids, 50_000);
    for (const batch of batches) {
      const args = ["scripts/ingest.ts", "requalify", p.source, batch.join(","), ...key.split(" ")];
      const run = spawnSync(process.execPath, args, {
        encoding: "utf8",
        maxBuffer: 256 * 2 ** 20,
      });
      process.stdout.write(run.stdout ?? "");
      process.stderr.write(run.stderr ?? "");
      if (run.status !== 0)
        return {
          ...done,
          status: isRead(`${run.stdout}\n${run.stderr}`) ? "unread" : "failed",
          reason: `\`ingest requalify ${p.source} … ${key}\` failed`,
        };
    }
  }
  return { ...done, status: "applied", reason: "" };
}

/** IDs in comma-joined batches of at most `size` characters, under an argument's limit. */
function chunk(ids: string[], size: number): string[][] {
  const out: string[][] = [[]];
  let length = 0;
  for (const id of ids) {
    if (length + id.length + 1 > size && out.at(-1)!.length) (out.push([]), (length = 0));
    out.at(-1)!.push(id);
    length += id.length + 1;
  }
  return out;
}

/**
 * Reads back each applied source and moves its record, or holds it: what
 * `errata.json` and `stations.parquet` publish for it, the release check, and
 * each changed erratum's own check once every source it names applied or had
 * nothing to do. A source that can't be judged this run, for a missing
 * outcome, a failed read or a publish that doesn't show the code yet, is left
 * for the next. Returns how many sources weren't applied.
 */
async function verify(planned: Plan, outcomes: Map<string, Outcome>): Promise<number> {
  const reader = errataReader(() => STORE, STORE);
  const shown = errata.filter((e) => sources[e.source]?.metadata.license.redistribution);
  const now = new Date();
  const lines: string[] = [];
  let failed = 0;
  const passed = new Map<string, Planned>();
  const holds = new Map<
    string,
    { plan: SourcePlan; kind: HoldKind; reason: string; report: string[] }
  >();
  const later = (source: string, why: string) => {
    failed++;
    lines.push(`- ${source}: not verified, ${clean(why)}; the next run applies it again`);
  };
  let published: { errata: object[]; stations: Record<string, unknown>[] } | Error;
  try {
    published = {
      errata: ((await readJsonArray(errataPath(STORE))) ?? []) as object[],
      stations: await readRows(stationsPath(STORE)),
    };
  } catch (error) {
    published = new StoreReadError(error);
  }
  for (const p of planned.sources) {
    if (p.skipped) continue;
    const outcome: Outcome | undefined = p.reach.length
      ? outcomes.get(p.source)
      : {
          source: p.source,
          status: "applied",
          reason: "",
          report: [],
          outside: [],
          adapter: {},
          unjudged: [],
        };
    if (!outcome) {
      later(p.source, "its apply job left no outcome");
      continue;
    }
    if (outcome.status === "waiting") {
      lines.push(`- ${p.source}: ${outcome.reason}`);
      continue;
    }
    if (outcome.status === "unread") {
      later(p.source, `${outcome.reason}: ${outcome.report[0] ?? "a read failed"}`);
      continue;
    }
    if (outcome.status !== "applied") {
      const kind = outcome.status === "held" ? "outside" : "failed";
      holds.set(p.source, { plan: p, kind, reason: outcome.reason, report: outcome.report });
      continue;
    }
    if (published instanceof Error) {
      later(p.source, published.message);
      continue;
    }
    const missing = unpublished(published.errata, published.stations, p.source, shown);
    if (missing.length) {
      later(
        p.source,
        `the store doesn't publish the code's errata yet: ${missing.slice(0, 5).join("; ")}`,
      );
      continue;
    }
    try {
      const first = await firstYears(p.source, p.work);
      let days = 0;
      const notes: string[] = [];
      for (const r of p.reach) {
        if (outcome.unjudged.includes(r.id)) {
          notes.push(`${r.id} isn't release-checked: its source can't judge its record`);
          continue;
        }
        const released = releasedSpans(p.work, r.id, errata, outcome.adapter[r.id] ?? []);
        if (!released.length) continue;
        try {
          days += await checkReleased(reader, r.id, released, first.get(r.id) ?? FIRST_YEAR);
        } catch (error) {
          if (error instanceof StoreReadError || p.accepted !== "release") throw error;
          notes.push(`release check accepted: ${message(error)}`);
        }
      }
      passed.set(p.source, p);
      lines.push(
        `- ${p.source}: published; ${days} station-days released read back unflagged`,
        ...notes.map((n) => `  - ${n}`),
      );
    } catch (error) {
      if (error instanceof StoreReadError) later(p.source, error.message);
      else
        holds.set(p.source, {
          plan: p,
          kind: "release",
          reason: `release check: ${message(error)}`,
          report: outcome.report,
        });
    }
  }
  // An erratum's own check reads every source it names, so it runs once each has applied or had nothing to do.
  const unchanged = new Set(
    planned.checked.filter((s) => !planned.sources.some((p) => p.source === s)),
  );
  const waiting = new Map<string, Set<string>>();
  const changed = new Set([...passed.values()].flatMap((p) => p.work.map((w) => w.id)));
  for (const id of [...changed].sort()) {
    const e = errata.find((x) => x.id === id);
    if (!e?.check) continue;
    const named = [
      ...new Set([e.source, ...(e.stations ?? []).map((s) => s.slice(0, s.indexOf("/")))]),
    ];
    const mine = named.filter((s) => passed.get(s)?.work.some((w) => w.id === id));
    const blocked = named.filter((s) => !passed.has(s) && !unchanged.has(s));
    if (blocked.length) {
      // Left pending at these sources, so it's applied and checked again once the others are.
      for (const s of mine) waiting.set(s, (waiting.get(s) ?? new Set()).add(id));
      lines.push(`- ${id}: its check waits for ${blocked.join(", ")}`);
      continue;
    }
    try {
      await e.check(reader, e);
      lines.push(`- ${id}: its check passed`);
    } catch (error) {
      for (const s of mine) {
        const plan = passed.get(s)!;
        passed.delete(s);
        // A read that failed says nothing about the erratum.
        if (error instanceof StoreReadError) later(s, `${id}'s check ${error.message}`);
        else
          holds.set(s, {
            plan,
            kind: "check",
            reason: `${id}'s check failed: ${message(error)}`,
            report: outcomes.get(s)?.report ?? [],
          });
      }
    }
  }
  for (const [source, p] of passed) {
    const wait = waiting.get(source);
    await writeRecord(
      verified(await readRecord(source), p, outcomes.get(source)?.outside ?? [], wait, now),
    );
    lines.push(`- ${source}: applied${wait ? `, but for ${[...wait].join(", ")}` : ""}`);
  }
  for (const [source, { plan: p, kind, reason, report }] of holds) {
    failed++;
    await writeRecord(hold(await readRecord(source), p, kind, reason, report, now));
    lines.push(`- ${source}: held, ${reason}`);
  }
  summary(["### Verified", "", ...(lines.length ? lines : ["Nothing to verify."])]);
  return failed;
}

async function heldList(): Promise<string[]> {
  const out: string[] = [];
  for (const source of scheduled()) {
    let held;
    try {
      held = (await readRecord(source))?.held;
    } catch (error) {
      // Named rather than passed over, so the issue doesn't close while its hold is unknown.
      out.push(`${source}: its record can't be read (${clean(message(error))})`);
      continue;
    }
    if (held)
      out.push(
        `${source} since ${held.time}: ${held.reason}${held.accepted ? " (accepted, applying next run)" : ""}`,
      );
  }
  return out;
}

function readPlan(): Plan {
  if (!values.plan) throw new Error("--plan <file> is required");
  return fromJson<Plan>(readFileSync(values.plan, "utf8"));
}

function readOutcomes(dir: string | undefined): Map<string, Outcome> {
  // No directory where no source had stations to requalify, or the download failed.
  if (!dir || !existsSync(dir)) return new Map();
  return new Map(
    readdirSync(dir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        const o = fromJson<Outcome>(readFileSync(join(dir, f), "utf8"));
        return [o.source, o];
      }),
  );
}

async function needHeld(source: string | undefined): Promise<Applied> {
  if (!source || !scheduled().includes(source))
    throw new Error(`usage: ${command} <source>, a scheduled source`);
  const record = await readRecord(source);
  if (!record?.held) throw new Error(`${source} isn't held`);
  return record;
}

/** Publishes with `ingest publish`; verify reads back what it wrote, whatever its exit code. */
function publish(): void {
  const run = spawnSync(process.execPath, ["scripts/ingest.ts", "publish"], { stdio: "inherit" });
  if (run.status !== 0) console.error("publish exited nonzero; verify reads back what it wrote");
}

switch (command) {
  case "plan": {
    const found = await plan();
    if (values.out) writeFileSync(values.out, toJson(found));
    const run = found.sources.filter((p) => !p.skipped);
    output({
      sources: JSON.stringify(run.filter((p) => p.reach.length).map((p) => p.source)),
      publish: String(run.length > 0),
      broken: found.broken.join(" "),
    });
    break;
  }
  case "apply": {
    const p = readPlan().sources.find((s) => s.source === name);
    if (!p || p.skipped) throw new Error(`the plan has nothing to apply for ${name}`);
    const outcome = await apply(p);
    if (values.out) {
      mkdirSync(dirname(values.out), { recursive: true });
      writeFileSync(values.out, toJson(outcome));
    }
    if (outcome.status !== "applied") summary([`${name}: ${outcome.status}, ${outcome.reason}`]);
    break;
  }
  case "verify":
    if (await verify(readPlan(), readOutcomes(values.outcomes))) process.exitCode = 1;
    break;
  case "run": {
    // Writes outside the workflow share no concurrency group with the scheduled jobs.
    if (/^[a-z0-9]+:\/\//.test(STORE))
      throw new Error(`run works on a local store; the workflow applies errata on ${STORE}`);
    const found = await plan();
    const outcomes = new Map<string, Outcome>();
    for (const p of found.sources.filter((s) => !s.skipped && s.reach.length))
      outcomes.set(p.source, await apply(p));
    if (found.sources.some((p) => !p.skipped)) publish();
    if ((await verify(found, outcomes)) || found.broken.length) process.exitCode = 1;
    break;
  }
  case "baseline": {
    if (await readJson(appliedBaselinePath(STORE)))
      throw new Error(`${appliedBaselinePath(STORE)} already exists`);
    if (errataProblems.length)
      throw new Error(`the errata files have problems: ${errataProblems.join("; ")}`);
    // A migration not yet done may be what applies an erratum the baseline would record as applied.
    const waits = [...new Set((await waitsFor()).values())];
    if (waits.length)
      throw new Error(`migrations aren't done: ${waits.join(", ")}; baseline once they are`);
    const now = new Date();
    for (const source of scheduled()) {
      const specs = specsOf(source, errata);
      const published = publishedHash(source, errata);
      const p = {
        source,
        specs,
        published,
        hash: hashOf(specs, published),
        work: [],
        skipped: null,
        accepted: null,
      };
      await writeRecord(verified(null, p, [], undefined, now));
    }
    await writeJson(appliedBaselinePath(STORE), {
      time: now.toISOString(),
      commit: process.env.GITHUB_SHA ?? null,
    });
    console.log(`recorded the code's errata as applied for ${scheduled().length} sources`);
    break;
  }
  case "retry": {
    const record = await needHeld(name);
    await writeRecord({ ...record, held: null });
    break;
  }
  case "accept": {
    const record = await needHeld(name);
    if (record.held!.kind !== "outside" && record.held!.kind !== "release")
      throw new Error(
        `${name} is held by ${record.held!.kind === "check" ? "an erratum's check" : "a failure"}, which accept doesn't let through; fix it and \`retry\``,
      );
    await writeRecord({ ...record, held: { ...record.held!, accepted: true } });
    break;
  }
  case "held": {
    const list = await heldList();
    for (const line of list) console.log(line);
    output({ held: list.join("; ") });
    break;
  }
  default:
    throw new Error(
      "usage: apply-errata.ts plan --out <file> | apply <source> --plan <file> --out <file> | verify --plan <file> --outcomes <dir> | run | baseline | retry <source> | accept <source> | held",
    );
}
