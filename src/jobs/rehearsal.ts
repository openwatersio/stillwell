import { spawn } from "node:child_process";
import { spans, type Erratum, type StoreReader } from "../errata.ts";
import { Flag } from "../schema.ts";
import { StoreReadError } from "../store/errata-reader.ts";
import { isMissing } from "../store/parquet.ts";
import { yearsPath } from "../store/paths.ts";
import { words } from "./commands.ts";
import { argsOf, written, type Migration, type Record } from "./migrations.ts";

/**
 * What a pull request's CI can tell about a migration from the public store
 * before it merges (src/migrations/README.md): the store as it is holds
 * everything no step still to run writes, so whatever a migration needs of
 * that part is right or wrong already.
 */

/** A migration to rehearse, from the first step the record doesn't have as done. */
export interface Rehearsal {
  id: string;
  migration: Migration;
  from: number;
  /** Whether the change names it: its file, or a file of a source it touches. What it finds wrong fails the change. */
  named: boolean;
}

/**
 * The migrations to rehearse for a change: each the record doesn't have as
 * done whose file the change touches, or a file of a source it touches, and
 * each the record has failed, since its fix can lie in any code its check
 * calls. One the change doesn't name is rehearsed for what it tells (`named`):
 * a migration that failed on `main` isn't every pull request's to answer for.
 */
export function selected(
  migrations: [string, Migration][],
  record: Record,
  changed: string[],
): Rehearsal[] {
  const rows = new Map(record.migrations.map((r) => [r.id, r]));
  const out: Rehearsal[] = migrations.flatMap(([id, migration]) => {
    const row = rows.get(id);
    if (row?.state === "done") return [];
    const touched = [...written(migration), ...(migration.touches ?? []), ...(row?.touches ?? [])];
    const named = changed.some(
      (path) =>
        path === `src/migrations/${id}.ts` ||
        touched.some((t) => path.startsWith(`src/sources/${t}/`)),
    );
    return named || row?.state === "failed" ? [{ id, migration, from: row?.step ?? 0, named }] : [];
  });
  // Those the change names first, so another's failure doesn't spend the time and reads theirs need.
  return out.filter((r) => r.named).concat(out.filter((r) => !r.named));
}

/**
 * The migrations the record has failed or under way whose file is gone, as
 * after a rename or a delete: the workflow stops every migration at one.
 */
export function lost(migrations: [string, Migration][], record: Record): string[] {
  const files = new Set(migrations.map(([id]) => id));
  return record.migrations.filter((r) => r.state !== "done" && !files.has(r.id)).map((r) => r.id);
}

/**
 * Whether a migration's source cites an erratum, so its check reads the
 * erratum's span: the ID as a whole string, or a filter of the errata by the
 * erratum's source, as a check of every erratum of a source is written.
 */
export function cites(source: string, erratum: Pick<Erratum, "id" | "source">): boolean {
  const quoted = (text: string) => ['"', "'", "`"].map((q) => q + text + q);
  const compared = quoted(erratum.source).flatMap((q) => [`.source === ${q}`, `.source == ${q}`]);
  return (
    quoted(erratum.id).some((q) => source.includes(q)) ||
    (compared.some((c) => source.includes(c)) && /\.check\b/.test(source))
  );
}

/** The `ingest` steps from step `from` to before step `to`. */
export function pending(migration: Migration, from: number, to: number): { ingest: string }[] {
  return migration.steps.slice(from, Math.max(from, to)).filter((s) => "ingest" in s);
}

/** How a check's read of the store ended. */
export type Outcome =
  | { kind: "passed" }
  /** It threw an error of its own: what it found the store to hold. */
  | { kind: "failed"; error: string }
  /** It threw what a mistake in its code throws, before it judged anything. */
  | { kind: "crashed"; error: string }
  /** The store couldn't be read. */
  | { kind: "unreadable"; error: string }
  /** It was stopped at the rehearsal's limit. */
  | { kind: "timeout" }
  /** The rehearsal's time was spent before it. */
  | { kind: "unstarted" };

/** What a failed read of the store says where no `StoreReadError` wraps it, or a check kept only its message. */
const NETWORK =
  /couldn't read the store|IO Error|HTTP Error|Could not establish connection|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed/;

/** What a mistake in code throws, by its class or by V8's wording where a check wrapped it in an error of its own. */
const MISTAKES = [TypeError, ReferenceError, RangeError, SyntaxError];
const MISTAKE =
  /\b(TypeError|ReferenceError|RangeError|SyntaxError)\b|is not (iterable|a function|a constructor|defined)|Cannot read properties of|Cannot access '|Invalid time value/;

/** `error` and each error it was thrown for. */
function chain(error: unknown): unknown[] {
  const out: unknown[] = [];
  for (let e = error; e !== undefined && e !== null && out.length < 10;)
    (out.push(e), (e = e instanceof Error ? e.cause : undefined));
  return out;
}

/** The outcome of a check that threw `error`. */
export function outcomeOf(error: unknown): Outcome {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const all = chain(error);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
  if (all.some((e) => e instanceof StoreReadError)) return { kind: "unreadable", error: text };
  // A file that isn't there is what the store holds, not a failed request.
  if (all.some((e) => NETWORK.test(message(e)) && !isMissing(e)))
    return { kind: "unreadable", error: text };
  if (
    !(error instanceof Error) ||
    all.some((e) => MISTAKES.some((type) => e instanceof type) || MISTAKE.test(message(e)))
  )
    return { kind: "crashed", error: text };
  return { kind: "failed", error: error.message };
}

/** The outcomes a check's process can print. */
const PRINTED = ["passed", "failed", "crashed", "unreadable"];

/**
 * The outcome a Node process running `args` prints as the last line of its
 * output, as `scripts/rehearse.ts check` does. It's stopped after `ms`, which
 * is a timeout; one that dies another way, as on a promise nothing awaited or
 * when killed for memory, or that prints no outcome, crashed.
 */
export function outcomeOfProcess(args: string[], ms: number): Promise<Outcome> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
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
      const died: Outcome = {
        kind: "crashed",
        error: `the check's process ended with ${signal ?? `status ${code}`}: ${err.trim().split("\n").slice(-12).join("\n")}`,
      };
      if (code !== 0) return resolve(died);
      try {
        const outcome = JSON.parse(out.trim().split("\n").at(-1)!) as Outcome;
        resolve(PRINTED.includes(outcome?.kind) ? outcome : died);
      } catch {
        resolve(died);
      }
    });
  });
}

/** What an outcome proves, with `ahead` steps still to run before the check. */
export function verdict(
  outcome: Outcome,
  ahead: number,
): { level: "ok" | "warning" | "error" | "unreadable"; text: string } {
  const steps = `${ahead} step${ahead === 1 ? "" : "s"}`;
  switch (outcome.kind) {
    case "crashed":
      return {
        level: "error",
        text: `threw what a mistake in its code throws, not a judgment of the store: ${outcome.error}. A check throws an error of its own that says what the store holds, whatever it finds there.`,
      };
    case "unreadable":
      return { level: "unreadable", text: outcome.error };
    case "timeout":
      return {
        level: "warning",
        text: ahead
          ? "was stopped at the rehearsal's limit, having thrown nothing"
          : "didn't finish within the rehearsal's limit, so the store isn't shown to pass it",
      };
    case "unstarted":
      return { level: "warning", text: "wasn't run: the rehearsal's time was spent" };
    case "passed":
      return ahead
        ? {
            level: "warning",
            text: `passes before its ${steps} have run, so it can't tell their work from none`,
          }
        : { level: "ok", text: "passes on the store as it is" };
    case "failed":
      return ahead
        ? {
            level: "ok",
            text: `stops before its ${steps} have run, which proves nothing either way: ${outcome.error}`,
          }
        : {
            level: "error",
            text: `fails on the store as it is, with no step left to run before it: ${outcome.error}`,
          };
  }
}

interface Range {
  source: string;
  /** Null for every station of the source. */
  ids: Set<string> | null;
  start: number;
  end: number;
  ingest: string;
}

/**
 * The station-years a step works the errata's flags out for again: a
 * `requalify` of whole years. A shard takes part of `all`, and a backfill
 * leaves a year it finds complete, a station that isn't active, and stored
 * values its source no longer serves, so neither counts.
 */
function reflagged(step: { ingest: string }): Range | null {
  const args = argsOf(step);
  const [command, source, which, start, end] = words(args);
  const years = [Number(start), Number(end)];
  if (command !== "requalify" || !source || !which || !years.every(Number.isInteger)) return null;
  if (args.some((a) => a === "--shard" || a.startsWith("--shard="))) return null;
  return {
    source,
    ids:
      which === "all"
        ? null
        : new Set(
            which.split(",").map((id) => (id.startsWith(`${source}/`) ? id : `${source}/${id}`)),
          ),
    start: years[0]!,
    end: years[1]!,
    ingest: step.ingest,
  };
}

/** The most station-years a rehearsal's `unflagged` calls read between them. */
export const MOST_YEARS = 300;

/**
 * Where `steps` requalify part of a `flagged` erratum's span and leave the
 * rest of it unflagged in the store: a year of the span the store holds for
 * the station, which no step of `steps` requalifies, with levels that aren't
 * `suspect`. No step flags them. Where the migration's file cites the erratum
 * (`cited`), its check reads the span and fails after the steps as it would
 * now, which is a problem; where it doesn't, the Apply errata workflow may be
 * what flags the rest, so it's a note. A step that names `all` isn't read,
 * since its stations are the store's to name. `unread` is what it couldn't
 * judge: a station with no year in the inventory or marked there as being
 * written, one the store doesn't list, and the years past `budget`.
 */
export async function unflagged(
  store: StoreReader,
  steps: { ingest: string }[],
  errata: Erratum[],
  cited: (erratum: Erratum) => boolean = () => true,
  budget: { years: number } = { years: MOST_YEARS },
): Promise<{ problems: string[]; notes: string[]; unread: string[] }> {
  const ranges = steps.flatMap((s) => reflagged(s) ?? []);
  const covered = (station: string, year: number) =>
    ranges.some(
      (r) =>
        station.startsWith(`${r.source}/`) &&
        (r.ids?.has(station) ?? true) &&
        year >= r.start &&
        year < r.end,
    );
  const held = new Map<string, Promise<{ [key: string]: unknown }[]>>();
  const rowsOf = async (station: string) => {
    const source = station.split("/")[0]!;
    if (!held.has(source)) held.set(source, store.rows(yearsPath("", source)));
    return (await held.get(source)!).filter((r) => r.id === station);
  };
  const out = { problems: [] as string[], notes: [] as string[], unread: [] as string[] };
  const seen = new Set<string>();
  for (const range of ranges) {
    if (!range.ids) continue;
    for (const station of range.ids) {
      const rows = await rowsOf(station);
      const years = [...new Set(rows.flatMap((r) => (r.year == null ? [] : [Number(r.year)])))];
      years.sort((a, b) => a - b);
      // No row is a station the inventory doesn't know, and a row with no year one a run is writing (src/store/years.ts).
      const stale = !rows.length
        ? "the inventory has no year for it"
        : rows.some((r) => r.year == null)
          ? "the inventory marks it as being written"
          : null;
      if (stale && !seen.has(station)) out.unread.push(`${station}: ${stale}`);
      seen.add(station);
      for (const e of errata) {
        const own = e.stations ? e.stations.includes(station) : e.source === range.source;
        if (!own || seen.has(`${station} ${e.id}`)) continue;
        const runs = spans({ id: station }, [e]);
        const inRuns = (year: number) =>
          runs.some(([a, b]) => a < Date.UTC(year + 1, 0, 1) && b > Date.UTC(year, 0, 1));
        // An erratum the step's years don't reach isn't what the step is for.
        if (!years.some((y) => y >= range.start && y < range.end && inRuns(y))) continue;
        seen.add(`${station} ${e.id}`);
        for (const year of years.filter((y) => inRuns(y) && !covered(station, y))) {
          if (budget.years <= 0) {
            out.unread.push(`${station} ${year} (${e.id})`);
            continue;
          }
          budget.years--;
          const [from, to] = [Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1)];
          const inside = (time: number) => runs.some(([a, b]) => time >= a && time < b);
          let levels: Awaited<ReturnType<StoreReader["levels"]>>;
          try {
            levels = (await store.levels(station, day(from), day(to))).filter((o) =>
              inside(o.time),
            );
          } catch (error) {
            if (outcomeOf(error).kind === "unreadable") throw error;
            // A station the store doesn't list, such as one of a source it may not republish, has nothing to read.
            out.unread.push(`${station} ${year} (${e.id}): ${(error as Error).message}`);
            continue;
          }
          const missed = levels.filter((o) => o.flag < Flag.suspect);
          if (!missed.length) continue;
          const found = `\`${range.ingest}\` leaves ${station}'s ${year} as it is, where ${missed.length} of its ${levels.length} levels in ${e.id}'s span aren't suspect`;
          if (cited(e))
            out.problems.push(
              `${found}: an end year is exclusive, so requalify every year of the span the store holds`,
            );
          else
            out.notes.push(
              `${found}, and the migration doesn't cite the erratum, so its check may not read the span`,
            );
        }
      }
    }
  }
  return out;
}

const day = (time: number) => new Date(time).toISOString().slice(0, 10);
