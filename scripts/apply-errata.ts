/**
 * The Apply errata workflow's steps (.github/workflows/apply-errata.yml): it
 * requalifies the stations whose `flagged` errata spans differ from what the
 * store's record, `applied/<source>.json`, says their flags were worked out
 * against, publishes, reads the store back, and moves each verified source's
 * record (docs/contributing/operations.md#errata).
 *
 *   node scripts/apply-errata.ts plan --out plan.json
 *   node scripts/apply-errata.ts apply <source> --plan plan.json --out outcome.json
 *   node scripts/apply-errata.ts verify --plan plan.json --outcomes <dir>
 *   node scripts/apply-errata.ts run                 all three, with a publish, on a local store
 *   node scripts/apply-errata.ts baseline            record the code's errata as applied, for every source
 *   node scripts/apply-errata.ts retry <source>      try a held source again
 *   node scripts/apply-errata.ts accept <source>     apply a held source's changes outside its spans
 *   node scripts/apply-errata.ts held                the held sources, as the GitHub output `held`
 *
 * `verify` reads PUBLISHED (the publish job's result) and PUBLISHED_FROM (the
 * commit it published from), and moves a record only when that publish
 * succeeded from this run's commit, GITHUB_SHA. STILLWELL_STORE and its
 * credentials are the store's, as for scripts/ingest.ts.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  checkReleased,
  describe,
  FIRST_YEAR,
  hold,
  misListed,
  overLimit,
  planSource,
  reachOf,
  releasedSpans,
  specsOf,
  publishedHash,
  hashOf,
  verified,
  type Applied,
  type Reach,
  type SourcePlan,
  type StationYear,
} from "../src/jobs/errata.ts";
import { loadMigrations, unfinished, type Record as Migrations } from "../src/jobs/migrations.ts";
import { listOf } from "../src/refresh.ts";
import { sourcesFor } from "../src/sources/jobs.ts";
import { errata, errataProblems, sourceOf, sources } from "../src/sources/index.ts";
import { errataReader, StoreReadError } from "../src/store/errata-reader.ts";
import { readJson, readRows, writeJson } from "../src/store/parquet.ts";
import { appliedBaselinePath, appliedPath, stationsPath } from "../src/store/paths.ts";
import { pool } from "../src/store/recent.ts";
import { requalifyInWorker } from "../src/store/requalify.ts";
import { readYears } from "../src/store/years.ts";
import { STORE } from "../src/store/stores.ts";

type Planned = SourcePlan & { reach: Reach[]; unlisted: string[] };
interface Plan {
  /** Every source the plan looked at; one not in `sources` was unchanged. */
  checked: string[];
  sources: Planned[];
}
interface Outcome {
  source: string;
  status: "applied" | "held" | "failed";
  reason: string;
  report: string[];
  outside: StationYear[];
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

const readRecord = async (source: string) =>
  (await readJson(appliedPath(STORE, source))) as Applied | null;
const writeRecord = (record: Applied) => writeJson(appliedPath(STORE, record.source), record);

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

/** The sources the workflow writes: those it may publish, as every scheduled job. */
const scheduled = () => sourcesFor("lists");

async function plan(): Promise<Plan> {
  if (!(await readJson(appliedBaselinePath(STORE)))) {
    summary([
      `No baseline at ${appliedBaselinePath(STORE)}, so no errata are applied: dispatch Apply errata with \`baseline\` once the store holds what the code's errata say.`,
    ]);
    return { checked: [], sources: [] };
  }
  // A file that breaks the rules loses its errata, which would read as retired and clear their flags.
  if (errataProblems.length)
    throw new Error(
      `the errata files have problems, so nothing is applied: ${errataProblems.join("; ")}`,
    );
  const migrations = (await readJson(`${STORE}/migrations.json`)) as Migrations | null;
  const waits = unfinished(await loadMigrations(), migrations);
  const thisYear = new Date().getUTCFullYear();
  const checked = scheduled();
  const out: Planned[] = [];
  for (const source of checked) {
    const found = planSource(source, await readRecord(source), errata, waits);
    if (!found) continue;
    const needsList = !found.skipped && found.work.length > 0;
    const listed = needsList ? (await listOf(STORE, sourceOf(source))).map((s) => s.id) : [];
    const { stations, unlisted } = needsList
      ? reachOf(found.work, listed, thisYear)
      : { stations: [], unlisted: [] };
    out.push({ ...found, reach: stations, unlisted });
  }
  const lines = out.map((p) =>
    p.skipped
      ? `- ${p.source}: ${p.skipped}`
      : `- ${p.source}: ${p.work.map((w) => `${w.id} ${!w.old ? "new" : !w.new ? "retired" : "changed"}`).join(", ") || "errata text only"}; ${p.reach.length} stations to requalify${p.unlisted.length ? `; not in its list, so not requalified: ${p.unlisted.join(", ")}` : ""}${p.accepted ? "; changes outside the spans accepted" : ""}`,
  );
  summary([
    "### Errata to apply",
    "",
    ...(lines.length ? lines : ["Nothing: every source's record matches the code."]),
  ]);
  return { checked, sources: out };
}

/**
 * Works the plan's stations out without writing, counting changed flags inside
 * and outside the spans, then, unless a station-year changes more than the limit
 * outside them, requalifies them with `ingest requalify`, which marks their
 * years as any requalify does.
 */
async function apply(p: Planned): Promise<Outcome> {
  const fail = (reason: string, report: string[] = [], outside: StationYear[] = []): Outcome => ({
    source: p.source,
    status: "failed",
    reason,
    report,
    outside,
  });
  const list = await listOf(STORE, sourceOf(p.source));
  const byId = new Map(list.map((s) => [s.id, s]));
  const outside: StationYear[] = [];
  let inside = 0;
  const errors: string[] = [];
  const tasks = p.reach.flatMap((r) => r.ranges.map((range) => ({ r, range })));
  await pool(tasks, 4, async ({ r, range: [start, end] }) => {
    try {
      const { years } = await requalifyInWorker(
        p.source,
        byId.get(r.id)!,
        STORE,
        start,
        end,
        undefined,
        {
          dryRun: true,
          spans: r.spans,
        },
      );
      for (const y of years ?? []) {
        inside += y.inside;
        if (y.raised + y.cleared)
          outside.push({ station: r.id, year: y.year, raised: y.raised, cleared: y.cleared });
      }
    } catch (error) {
      errors.push(`${r.id}: ${error instanceof Error ? error.message : error}`);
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
  ]);
  if (errors.length) return fail("the dry run failed", errors, outside);
  const over = overLimit(outside);
  if (over.length && !p.accepted)
    return {
      source: p.source,
      status: "held",
      reason: `${over.length} station-years change more than the limit outside the spans`,
      report,
      outside,
    };
  // Each run of years once, over every station it covers: `all` where that's the whole list.
  const groups = Map.groupBy(
    p.reach.flatMap((r) => r.ranges.map(([start, end]) => ({ id: r.id, key: `${start} ${end}` }))),
    (g) => g.key,
  );
  for (const [key, group] of groups) {
    const ids = group.map((g) => g.id);
    const batches = ids.length === list.length ? [["all"]] : chunk(ids, 50_000);
    for (const batch of batches) {
      const args = ["scripts/ingest.ts", "requalify", p.source, batch.join(","), ...key.split(" ")];
      const run = spawnSync(process.execPath, args, { stdio: "inherit" });
      if (run.status !== 0)
        return fail(`\`ingest ${args.slice(1, 3).join(" ")} … ${key}\` failed`, report, outside);
    }
  }
  return { source: p.source, status: "applied", reason: "", report, outside };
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
 * Reads back each applied source and moves its record, or holds it: the
 * erratum listing in stations.parquet, the release check, and each changed
 * erratum's own check once every source it names applied or was unchanged.
 * Returns how many sources failed.
 */
async function verify(
  planned: Plan,
  outcomes: Map<string, Outcome>,
  publish: { ok: boolean; why: string },
): Promise<number> {
  const reader = errataReader(() => STORE, STORE);
  const shown = errata.filter((e) => sources[e.source]?.metadata.license.redistribution);
  const now = new Date();
  const lines: string[] = [];
  let failed = 0;
  const passed = new Map<string, SourcePlan>();
  const holds = new Map<string, { plan: SourcePlan; reason: string; report: string[] }>();
  const rows = publish.ok ? await readRows(stationsPath(STORE)) : [];
  for (const p of planned.sources) {
    if (p.skipped) continue;
    const outcome = p.reach.length
      ? outcomes.get(p.source)
      : { source: p.source, status: "applied" as const, reason: "", report: [], outside: [] };
    if (!outcome || outcome.status !== "applied") {
      holds.set(p.source, {
        plan: p,
        reason: outcome?.reason ?? "its apply job didn't finish",
        report: outcome?.report ?? [],
      });
      continue;
    }
    if (!publish.ok) {
      failed++;
      lines.push(`- ${p.source}: not verified, ${publish.why}; the next run applies it again`);
      continue;
    }
    try {
      const wrong = misListed(rows, p.source, shown);
      if (wrong.length) throw new Error(`stations.parquet: ${wrong.slice(0, 5).join("; ")}`);
      const years = await readYears(STORE, p.source).catch((error: unknown) => {
        throw new StoreReadError(error);
      });
      const first = (id: string) =>
        Math.min(
          ...[...(years?.values() ?? [])]
            .filter((r) => r.id === id && r.year !== null)
            .map((r) => r.year!),
          Infinity,
        );
      let days = 0;
      for (const r of p.reach) {
        const released = releasedSpans(p.work, r.id, errata);
        const from = first(r.id);
        if (released.length)
          days += await checkReleased(
            reader,
            r.id,
            released,
            from === Infinity ? FIRST_YEAR : from,
          );
      }
      passed.set(p.source, p);
      lines.push(
        `- ${p.source}: listed in stations.parquet; ${days} station-days released read back unflagged`,
      );
    } catch (error) {
      if (error instanceof StoreReadError) {
        failed++;
        lines.push(`- ${p.source}: not verified, ${error.message}; the next run applies it again`);
        continue;
      }
      holds.set(p.source, {
        plan: p,
        reason: `verify: ${(error as Error).message}`,
        report: outcomes.get(p.source)?.report ?? [],
      });
    }
  }
  // An erratum's own check reads every source it names, so it runs once each has applied or had nothing to apply.
  const unchanged = new Set(
    planned.checked.filter((s) => !planned.sources.some((p) => p.source === s)),
  );
  const changed = new Set(
    planned.sources.flatMap((p) => (passed.has(p.source) ? p.work.map((w) => w.id) : [])),
  );
  for (const id of [...changed].sort()) {
    const e = errata.find((x) => x.id === id);
    if (!e?.check) continue;
    const named = [
      ...new Set([e.source, ...(e.stations ?? []).map((s) => s.slice(0, s.indexOf("/")))]),
    ];
    const waiting = named.filter((s) => !passed.has(s) && !unchanged.has(s));
    if (waiting.length) {
      lines.push(`- ${id}: its check waits for ${waiting.join(", ")}`);
      continue;
    }
    try {
      await e.check(reader, e);
      lines.push(`- ${id}: its check passed`);
    } catch (error) {
      for (const s of named)
        if (passed.has(s) && passed.get(s)!.work.some((w) => w.id === id)) {
          const plan = passed.get(s)!;
          passed.delete(s);
          // A read that failed says nothing about the erratum, so the next run tries again.
          if (error instanceof StoreReadError) {
            failed++;
            lines.push(`- ${s}: not verified, ${id}'s check ${error.message}`);
            continue;
          }
          holds.set(s, {
            plan,
            reason: `${id}'s check failed: ${(error as Error).message}`,
            report: outcomes.get(s)?.report ?? [],
          });
        }
    }
  }
  for (const [source, p] of passed) {
    await writeRecord(verified(p, outcomes.get(source)?.outside ?? [], now));
    lines.push(`- ${source}: applied`);
  }
  for (const [source, { plan: p, reason, report }] of holds) {
    failed++;
    await writeRecord(hold(await readRecord(source), p, reason, report, now));
    lines.push(`- ${source}: held, ${reason}`);
  }
  summary(["### Verified", "", ...(lines.length ? lines : ["Nothing to verify."])]);
  return failed;
}

async function heldList(): Promise<string[]> {
  const out: string[] = [];
  for (const source of scheduled()) {
    const held = (await readRecord(source))?.held;
    if (held)
      out.push(
        `${source} since ${held.time}: ${held.reason}${held.accepted ? " (accepted, applying next run)" : ""}`,
      );
  }
  return out;
}

function readPlan(): Plan {
  if (!values.plan) throw new Error("--plan <file> is required");
  return JSON.parse(readFileSync(values.plan, "utf8")) as Plan;
}

async function needHeld(source: string | undefined): Promise<Applied> {
  if (!source || !scheduled().includes(source))
    throw new Error(`usage: ${command} <source>, a scheduled source`);
  const record = await readRecord(source);
  if (!record?.held) throw new Error(`${source} isn't held`);
  return record;
}

switch (command) {
  case "plan": {
    const found = await plan();
    if (values.out) writeFileSync(values.out, JSON.stringify(found));
    const run = found.sources.filter((p) => !p.skipped);
    output({
      sources: JSON.stringify(run.filter((p) => p.reach.length).map((p) => p.source)),
      publish: String(run.length > 0),
    });
    break;
  }
  case "apply": {
    const p = readPlan().sources.find((s) => s.source === name);
    if (!p || p.skipped) throw new Error(`the plan has nothing to apply for ${name}`);
    const outcome = await apply(p);
    if (values.out) {
      mkdirSync(dirname(values.out), { recursive: true });
      writeFileSync(values.out, JSON.stringify(outcome));
    }
    if (outcome.status !== "applied") summary([`${name}: ${outcome.status}, ${outcome.reason}`]);
    break;
  }
  case "verify": {
    const dir = values.outcomes;
    const outcomes = new Map<string, Outcome>(
      (dir ? readdirSync(dir).filter((f) => f.endsWith(".json")) : []).map((f) => {
        const o = JSON.parse(readFileSync(join(dir!, f), "utf8")) as Outcome;
        return [o.source, o];
      }),
    );
    const from = process.env.PUBLISHED_FROM;
    const publish =
      process.env.PUBLISHED !== "success"
        ? { ok: false, why: `the publish ${process.env.PUBLISHED || "didn't run"}` }
        : from && process.env.GITHUB_SHA && from !== process.env.GITHUB_SHA
          ? { ok: false, why: `main moved on to ${from} before the publish` }
          : { ok: true, why: "" };
    if (await verify(readPlan(), outcomes, publish)) process.exitCode = 1;
    break;
  }
  case "run": {
    // Writes outside the workflow share no concurrency group with the scheduled jobs.
    if (/^[a-z0-9]+:\/\//.test(STORE))
      throw new Error(`run works on a local store; the workflow applies errata on ${STORE}`);
    const found = await plan();
    const outcomes = new Map<string, Outcome>();
    for (const p of found.sources.filter((s) => !s.skipped && s.reach.length))
      outcomes.set(p.source, await apply(p));
    let publish = { ok: true, why: "" };
    if (found.sources.some((p) => !p.skipped)) {
      const run = spawnSync(process.execPath, ["scripts/ingest.ts", "publish"], {
        stdio: "inherit",
      });
      if (run.status !== 0) publish = { ok: false, why: "the publish failed" };
    }
    if (await verify(found, outcomes, publish)) process.exitCode = 1;
    break;
  }
  case "baseline": {
    if (await readJson(appliedBaselinePath(STORE)))
      throw new Error(`${appliedBaselinePath(STORE)} already exists`);
    if (errataProblems.length)
      throw new Error(`the errata files have problems: ${errataProblems.join("; ")}`);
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
        accepted: false,
      };
      await writeRecord(verified(p, [], now));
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
