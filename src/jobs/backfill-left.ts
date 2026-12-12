/**
 * The stations each budgeted `backfill <source> all` has walked without a failure, by its
 * arguments: `<source>/.state/backfill.json`, a row per set of arguments. A run starts its row
 * empty and adds its stations after each batch, so one stopped at the job's limit loses at most
 * that batch. A run with `--resume`, as a chain's next run is, walks only the listed stations it
 * hasn't, a station listed since included, and drops the row once none is left; any other run with
 * those arguments starts over.
 */
import { readJsonArray, writeJsonArray } from "../store/parquet.ts";
import { backfillLeftPath } from "../store/paths.ts";

export type Campaign = { key: string; done: string[] };

/** What makes two runs the same backfill: its range, shard and what it skips and takes. */
export function backfillKey(run: {
  start: Date;
  end: Date;
  shard?: string;
  mode: "written" | "complete" | "none";
  withInactive: boolean;
}): string {
  return [
    run.start.toISOString(),
    run.end.toISOString(),
    run.shard ?? "",
    run.mode,
    run.withInactive ? "inactive" : "active",
    "v2", // Older walks could count rejected readings as an empty year.
  ].join(" ");
}

/** A source's rows; empty when it has none. */
export async function readCampaigns(store: string, source: string): Promise<Campaign[]> {
  return ((await readJsonArray(backfillLeftPath(store, source))) ?? []) as Campaign[];
}

/** A refetch can disprove a completed walk saved under different arguments. */
export async function reopenCampaigns(
  store: string,
  source: string,
  ids: ReadonlySet<string>,
): Promise<Campaign[]> {
  const rows = await readCampaigns(store, source);
  const next = rows.map((r) => ({ ...r, done: r.done.filter((id) => !ids.has(id)) }));
  if (next.some((r, i) => r.done.length !== rows[i]!.done.length))
    await writeJsonArray(backfillLeftPath(store, source), next);
  return next;
}

/** `rows` with `key`'s replaced by `done`, or dropped for null, as written. */
export async function writeCampaign(
  store: string,
  source: string,
  rows: Campaign[],
  key: string,
  done: Iterable<string> | null,
): Promise<Campaign[]> {
  const next = [
    ...rows.filter((r) => r.key !== key),
    ...(done ? [{ key, done: [...done].sort() }] : []),
  ];
  await writeJsonArray(backfillLeftPath(store, source), next);
  return next;
}
