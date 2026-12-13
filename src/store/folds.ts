import { utcDay } from "../errata.ts";
import { readJson } from "./parquet.ts";
import { foldsPath, RECENT_DAYS, recentDays } from "./paths.ts";

export type Folds = {
  folded: Record<string, string>;
  pending: string[];
  failed?: string[];
  unchecked?: string[];
  retiring?: Record<string, string>;
  after?: string;
  through?: string;
};

/** Pending and acknowledged dates both matter to withholding and epoch allocation. */
export async function readFolds(store: string, source: string): Promise<Folds> {
  const path = foldsPath(store, source);
  const value = await readJson(path, { rejectNull: true });
  if (value === null) return { folded: {}, pending: [] };
  const { folded, after, pending, through, unchecked, retiring, failed } = value as Folds;
  if (
    !folded ||
    typeof folded !== "object" ||
    Array.isArray(folded) ||
    !Array.isArray(pending) ||
    (failed !== undefined && !Array.isArray(failed)) ||
    (unchecked !== undefined && !Array.isArray(unchecked))
  )
    throw new Error(`Invalid fold record at ${path}`);
  if (
    retiring !== undefined &&
    (!retiring || typeof retiring !== "object" || Array.isArray(retiring))
  )
    throw new Error(`Invalid retirement record at ${path}`);
  for (const [day, version] of [...Object.entries(folded), ...Object.entries(retiring ?? {})]) {
    utcDay(day);
    if (!version || typeof version !== "string")
      throw new Error(`Invalid version at ${path} for ${day}`);
  }
  for (const day of [...pending, ...(failed ?? []), ...(unchecked ?? []), after, through])
    if (day !== undefined) utcDay(day);
  return value as Folds;
}

/** Also probe days since the last scan, even after a long interruption. */
export function retainedDays(record: Folds, today: number): Set<string> {
  const gap = record.through ? Math.ceil((today - utcDay(record.through)) / 86400000) : 0;
  return new Set([
    ...Object.keys(record.folded),
    ...Object.keys(record.retiring ?? {}),
    ...record.pending,
    ...(record.unchecked ?? []),
    ...recentDays(today, Math.max(RECENT_DAYS + 1, gap + 1)),
  ]);
}
