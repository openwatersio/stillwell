/**
 * The Migrations workflow's steps (.github/workflows/migrations.yml): which step of src/migrations/ runs next, a
 * check's read-back, and the record of what's done, `.state/migrations.json` in the store.
 *
 *   node scripts/migrations.ts next            the next step, as GitHub outputs: id, step, kind, args, lane, timeout;
 *                                              and where a migration failed or every one is stopped, stopped, with
 *                                              stopped_since where the record has it, and waiting
 *   node scripts/migrations.ts check <id> <step>
 *   node scripts/migrations.ts done <id> <step>
 *   node scripts/migrations.ts fail <id> <step> <error>
 *   node scripts/migrations.ts retry <id|all>
 *   node scripts/migrations.ts fixed           retry each failed migration whose failed step, or `fixed`, has changed
 *   node scripts/migrations.ts skip <id>
 *   node scripts/migrations.ts baseline <id|none>
 *   node scripts/migrations.ts list
 *
 * STILLWELL_STORE and its credentials are the store's, as for scripts/ingest.ts.
 */
import { appendFileSync } from "node:fs";
import {
  begin,
  done,
  fail,
  loadMigrations,
  mended,
  next,
  retry,
  retryAll,
  skip,
  type Migration,
  type Record,
} from "../src/jobs/migrations.ts";
import { readJson, writeJson } from "../src/store/parquet.ts";
import { migrationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const path = migrationsPath(STORE);

async function read(): Promise<Record | null> {
  return (await readJson(path)) as Record | null;
}

async function write(record: Record): Promise<void> {
  await writeJson(path, {
    ...record,
    migrations: [...record.migrations].sort((a, b) => (a.id < b.id ? -1 : 1)),
  });
}

function output(values: { [key: string]: string | number }): void {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
}

const oneLine = (text: string) => text.replace(/\n/g, " ");

const [command, id, step, ...rest] = process.argv.slice(2);
const migrations = await loadMigrations();
const record = await read();
const need = (r: Record | null): Record => {
  if (!r)
    throw new Error(`no record at ${path}: run \`node scripts/migrations.ts baseline <id|none>\``);
  return r;
};

switch (command) {
  case "next": {
    if (!record) {
      const stopped = `no record at ${path}, so no migration runs until \`node scripts/migrations.ts baseline <id|none>\` begins it`;
      console.error(stopped);
      output({ id: "", stopped, stopped_since: "", waiting: "" });
      break;
    }
    const found = next(migrations, record);
    if ("stopped" in found) {
      console.error(found.stopped);
      output({ id: "", stopped: oneLine(found.stopped), stopped_since: "", waiting: "" });
      break;
    }
    const { run, failed } = found;
    // An edit that `fixed` didn't retry is said with the failure, so the summary and the issue carry it.
    const refused = new Map(mended(migrations, record).refused.map((r) => [r.id, r]));
    const stopped = failed
      .map(
        (f) =>
          `${f.id} failed: ${f.error}` +
          (refused.has(f.id)
            ? ` (an edit since isn't retried: ${refused.get(f.id)!.why}; ${refused.get(f.id)!.advice})`
            : ""),
      )
      .join("; ");
    const waiting = found.waiting.map((w) => `${w.id} behind ${w.behind} (${w.over})`).join("; ");
    if (stopped) console.error(stopped);
    if (waiting) console.error(`waiting: ${waiting}`);
    output({
      ...(run
        ? {
            id: run.id,
            step: run.step,
            kind: run.kind,
            args: "args" in run ? run.args.join(" ") : "",
            lane: run.lane,
            timeout: run.timeout,
          }
        : { id: "" }),
      stopped: oneLine(stopped),
      // The oldest failure's, so a newer one doesn't put off the issue.
      stopped_since: failed.map((f) => f.since).sort()[0] ?? "",
      waiting,
    });
    break;
  }
  case "check": {
    const migration = migrations.find(([m]) => m === id)?.[1] as Migration | undefined;
    const found = migration?.steps[Number(step)];
    if (!found || !("check" in found)) throw new Error(`${id} has no check at step ${step}`);
    await found.verify(STORE);
    console.log(`${id}: ${found.check}: passed`);
    break;
  }
  case "done":
    await write(done(need(record), migrations, id!, Number(step)));
    break;
  case "fail":
    await write(
      fail(need(record), migrations, id!, Number(step), rest.join(" ") || "the step failed"),
    );
    break;
  case "fixed": {
    // A store with no record runs no migration, and `next` says so.
    if (!record) break;
    const found = mended(migrations, record);
    for (const r of found.refused) console.error(`${r.id} isn't retried: ${r.why}`);
    if (!found.retry.length) break;
    for (const m of found.retry)
      console.log(`${m}: a change since fixed its failed step, so it's retried`);
    await write(found.retry.reduce((out, m) => retry(out, m), record));
    break;
  }
  case "retry": {
    // A fix merged to main has often retried it already (`fixed`), and a dispatch after that isn't a failure.
    const row = need(record).migrations.find((r) => r.id === id);
    if (
      id === "all"
        ? !record!.migrations.some((r) => r.state === "failed")
        : row?.state === "running"
    ) {
      console.log(id === "all" ? "no migration has failed" : `${id} is already running`);
      break;
    }
    await write(id === "all" ? retryAll(record!) : retry(record!, id!));
    break;
  }
  case "skip":
    await write(skip(need(record), migrations, id!));
    break;
  case "baseline": {
    if (record) throw new Error(`${path} already has a baseline, ${record.baseline || "none"}`);
    // `none` begins with no migration done; a missing name is a mistake, not none.
    if (!id) throw new Error("usage: migrations.ts baseline <id|none>");
    await write(begin(migrations, id === "none" ? "" : id));
    break;
  }
  case "list": {
    // Every migration would read as not started from a store with no record, such as the default `data`.
    if (!record)
      throw new Error(
        `no record at ${path}: set STILLWELL_STORE to the store to list, such as https://stillwell.openwaters.io, or run \`node scripts/migrations.ts baseline <id|none>\` to begin a new one`,
      );
    console.log(`baseline: ${record.baseline || "none"}`);
    const planned = next(migrations, record);
    const behind = new Map("stopped" in planned ? [] : planned.waiting.map((w) => [w.id, w]));
    for (const [m] of migrations) {
      const row = record.migrations.find((r) => r.id === m);
      const state = row
        ? `${row.state}, step ${row.step}${row.error ? `: ${row.error}` : ""}`
        : "not started";
      const wait = behind.get(m);
      console.log(`${m}\t${state}${wait ? `, waiting behind ${wait.behind} (${wait.over})` : ""}`);
    }
    // Rows whose file is gone: a failed or unfinished one stops every migration until it's restored or skipped.
    for (const row of record.migrations)
      if (!migrations.some(([m]) => m === row.id))
        console.log(
          `${row.id}\t${row.state}, step ${row.step}, no file${row.error ? `: ${row.error}` : ""}`,
        );
    break;
  }
  default:
    throw new Error(
      "usage: migrations.ts next | check <id> <step> | done|fail <id> <step> | retry <id|all> | fixed | skip <id> | baseline <id|none> | list",
    );
}
