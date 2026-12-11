/**
 * When publish first found each finding of `checks.parquet`, and the
 * findings it no longer finds, which `checks-history.parquet` keeps. Each
 * publish reads both files as the one before wrote them and carries the times
 * forward, so a reader can tell a finding that is new from one that has stood
 * for months, and see when one went away. `FILES.checks` and
 * `FILES["checks-history"]` in `src/store/files.ts` define the columns.
 */
import { createHash } from "node:crypto";
import type { CheckRow, Finding } from "./checks.ts";

/** What publish keeps of a finding from one publish to the next. */
export interface Seen {
  /** The finding's stable ID (`findingId`). */
  finding_id: string;
  /** When a publish first found it, an ISO time; null for one found before publish kept the time. */
  first_seen: string | null;
  /** When a publish last found it again after one that cleared it; null where none has. */
  returned: string | null;
  /** When a publish last found it: the publish's own time in `checks.parquet`. Null in the history for one last found by a publish whose time isn't known. */
  last_seen: string | null;
  /** The credits owed for `offset_m` where it was carried from a linked series, as the station's `datums_attribution` gave them when the finding was last found; null otherwise. */
  offset_attribution: string[] | null;
}

/** One row of `checks.parquet` as publish writes it. */
export type SeenRow = CheckRow & Seen;

/** What says which finding a row is: its kind and what it is about. */
export type Identity = Pick<
  CheckRow,
  "finding" | "station" | "other" | "stations" | "how" | "record" | "datum" | "epoch" | "since"
>;

/**
 * One row of `checks-history.parquet`: a finding the latest publish didn't
 * find, with what it measured when last found. It has no `detail`, so no
 * sentence that could name a station the finding isn't about.
 */
export type PastRow = Omit<CheckRow, "detail"> &
  Seen & {
    /** When a publish first could look for it and didn't find it; null while none has been able to. */
    cleared: string | null;
  };

/** A row of either file as a publish reads it back, which a file from another build can leave without the kept columns. */
export type Read<T> = Omit<T, keyof Seen> & Partial<Seen>;

/** The key-value metadata of a `checks.parquet` whose publish kept `checks-history.parquet` beside it. */
export const HISTORY_KEPT = "checks_history";

/** The version of `KEYS`, which goes into every `finding_id`: a change to what identifies a finding gives every finding a new ID. */
export const IDENTITY_VERSION = 1;

const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));

/** Two stations of a pair that has no direction, in one order whichever way a publish gives them. */
const pair = (r: Identity) => [r.station, r.other ?? ""].sort();

/**
 * What makes a finding the same one from publish to publish, besides its
 * kind: the stations, record or datum it is about, never what it measured,
 * so a pair whose RMS moves stays one finding. A pair without a direction is
 * the same either way round, and a group whatever order its stations are in.
 * A group that gains or loses a station is another group, and a source's
 * unread inventory is one finding whichever station its list starts with. A
 * link dropped for two reasons, as by a decision and by the station's own
 * ID, is one finding, which clears when neither holds; it runs from the
 * station that names the link to the one named.
 */
const KEYS: Record<Finding, (row: Identity) => (string | null)[]> = {
  link_dropped: (r) => [r.station, r.other],
  link_skipped: (r) => [...pair(r), r.how],
  group_wide: (r) => [...(r.stations ?? [r.station])].sort(),
  levels_differ: pair,
  levels_shifted: pair,
  datum_join_far: (r) => [r.station, r.record],
  chart_datum_above_lat: (r) => [r.station, r.datum],
  datum_differs_from_fit: (r) => [r.station, r.datum],
  out_of_span: (r) => [r.station],
  inventory_unread: (r) => [sourceOf(r.station)],
  level_across_gap: (r) => [r.station, String(r.epoch), r.since?.slice(0, 10) ?? null],
  datum_jump: (r) => [r.station, String(r.epoch), r.since?.slice(0, 10) ?? null],
  steps_unread: (r) => [sourceOf(r.station)],
  steps_unscanned: (r) => [sourceOf(r.station)],
};

/** A kind this build doesn't have, as a file another build wrote can hold: everything it could be about. */
const OTHER = (r: Identity) => [
  r.station,
  r.other,
  r.how,
  r.record,
  r.datum,
  ...(r.stations ?? []),
];

/** A finding's identity in canonical form, the same in every publish that finds it. */
export const keyOf = (row: Identity) =>
  JSON.stringify([
    row.finding,
    ...((KEYS as Record<string, typeof OTHER | undefined>)[row.finding] ?? OTHER)(row),
  ]);

/**
 * A finding's stable ID, `finding_id` in both files: 16 hex digits of the
 * SHA-256 of `IDENTITY_VERSION` and `keyOf`. It is what a triage decision or
 * a report about a finding refers to, and it is worked out from the row, never
 * read back, so a file can't carry one the row doesn't give.
 */
export const findingId = (row: Identity) =>
  createHash("sha256")
    .update(JSON.stringify([IDENTITY_VERSION, keyOf(row)]))
    .digest("hex")
    .slice(0, 16);

/**
 * The credits owed for a row's `offset_m` carried from a linked series, as
 * its station gives them: known only while the station still carries that
 * very offset to that datum. Null otherwise: an offset that isn't carried,
 * a station no longer listed, and one whose offset has since changed or
 * come from elsewhere, whose credits now may be another series'.
 */
export function carriedCredit(
  row: Pick<CheckRow, "datum" | "offset_m" | "offset_source">,
  station:
    | {
        datums: Record<string, number>;
        datums_source?: Record<string, string>;
        datums_attribution?: string[];
      }
    | undefined,
): string[] | null {
  const datum = row.datum ?? "";
  return row.offset_source === "computed" &&
    station?.datums_source?.[datum] === "computed" &&
    station.datums[datum] === row.offset_m
    ? (station.datums_attribution ?? [])
    : null;
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : -Infinity);

/**
 * The rows of `checks.parquet` and `checks-history.parquet` for a publish at
 * `now` that found `found`, from the two files as the publish before wrote
 * them (`before`; a store without them gives none, and `written` is when its
 * `checks.parquet` was written, where known).
 *
 * - A finding the last publish had keeps its times, and is last seen now.
 * - One it didn't have is first seen now, unless the history holds it: then
 *   it keeps its `first_seen` and leaves the history, with `returned` now
 *   where a publish had cleared it.
 * - One the last publish had and this one doesn't goes to the history as it
 *   was last found, without its `detail`, cleared now. Where `unchecked`
 *   says this publish couldn't look for it, as for a station's levels
 *   outside the span while its source's inventory can't be read, it waits
 *   there with no `cleared` until a publish can, and comes back without
 *   `returned` if that one finds it.
 *
 * A row of the last file that has no `first_seen`, as every row of a file
 * written before publish kept the time, keeps none, and was last seen when
 * that file was written. `credit` gives the credits owed for a row's
 * `offset_m` carried from a linked series, or null where its station no
 * longer carries that offset: a row of such a file that leaves for the history takes them then,
 * and keeps no offset where they aren't known. The history keeps only rows `ours` passes, so a station since
 * withheld, or of a source the store no longer holds, is named in neither
 * file.
 *
 * Publish writes `interim` to the history before `checks.parquet` and `past`
 * after it: `interim` also keeps the findings that return, so a publish that
 * stops between the writes leaves every finding in at least one file. One
 * then in both that this publish finds keeps the times `checks.parquet` has
 * for it, which never lost it, and the history's `first_seen` where that
 * file has none. One it doesn't find is read from the file
 * that has the later word on it: the history, unless the other file found it
 * again after the history cleared it, or, with `untimed`, was written by a
 * build that keeps no times, which found it after any time the history has.
 */
export function track(
  found: readonly CheckRow[],
  before: {
    rows: readonly Read<SeenRow>[];
    past: readonly Read<PastRow>[];
    written?: string | null;
  },
  now: string,
  {
    unchecked = () => false,
    ours = () => true,
    credit = () => null,
    untimed = false,
  }: {
    unchecked?: (row: Identity) => boolean;
    ours?: (row: Identity) => boolean;
    credit?: (row: CheckRow) => string[] | null;
    untimed?: boolean;
  } = {},
): { rows: SeenRow[]; past: PastRow[]; interim: PastRow[] } {
  // The first row of a finding stands for it, where two rows share one.
  const first = <T extends Identity>(rows: readonly T[]) => {
    const by = new Map<string, T>();
    for (const row of rows) if (!by.has(findingId(row))) by.set(findingId(row), row);
    return by;
  };
  const [last, history] = [first(before.rows), first(before.past)];
  const rows = found.map((r): SeenRow => {
    const finding_id = findingId(r);
    const [had, past] = [last.get(finding_id), history.get(finding_id)];
    const kept = had
      ? { first_seen: had.first_seen ?? past?.first_seen ?? null, returned: had.returned ?? null }
      : past
        ? {
            first_seen: past.first_seen ?? null,
            returned: past.cleared == null ? (past.returned ?? null) : now,
          }
        : { first_seen: now, returned: null };
    return { ...r, finding_id, ...kept, last_seen: now, offset_attribution: credit(r) };
  });
  const here = new Set(rows.map((r) => r.finding_id));
  const asPast = (
    row: Read<PastRow> | Read<SeenRow>,
    finding_id: string,
    cleared: string | null,
  ): PastRow => {
    const { detail: _, ...rest } = row as Read<SeenRow>;
    // A carried offset from a file that kept no credit takes what its station gives now, and goes where that isn't known.
    const carried = row.offset_source === "computed";
    const offset_attribution = row.offset_attribution ?? (carried ? credit(row as CheckRow) : null);
    return {
      ...rest,
      ...(carried && offset_attribution === null ? { offset_m: null, above_m: null } : {}),
      finding_id,
      first_seen: row.first_seen ?? null,
      returned: row.returned ?? null,
      last_seen: row.last_seen ?? null,
      offset_attribution,
      cleared,
    };
  };
  const past: PastRow[] = [];
  for (const id of new Set([...history.keys(), ...last.keys()])) {
    if (here.has(id)) continue;
    const [had, was] = [last.get(id), history.get(id)];
    // In both files after a publish that stopped between its writes.
    const stale =
      had &&
      was &&
      (untimed ||
        time(had.returned ?? had.first_seen) > time(was.cleared) ||
        (was.cleared == null && time(had.last_seen) > time(was.last_seen)));
    if (was && !stale)
      past.push(
        asPast(was, id, was.cleared == null && unchecked(was) ? null : (was.cleared ?? now)),
      );
    else if (had)
      past.push(
        asPast(
          {
            ...had,
            first_seen: had.first_seen ?? was?.first_seen ?? null,
            last_seen: had.last_seen ?? before.written ?? null,
          },
          id,
          unchecked(had) ? null : now,
        ),
      );
  }
  const returning = [...history].flatMap(([id, row]) =>
    here.has(id) ? [asPast(row, id, row.cleared ?? null)] : [],
  );
  return { rows, past: past.filter(ours), interim: [...past, ...returning].filter(ours) };
}

/** How many findings a publish at `now` found for the first time, found again after they had cleared, and cleared: each once, where two rows share one. */
export function changes(
  tracked: { rows: readonly SeenRow[]; past: readonly PastRow[] },
  now: string,
): { fresh: number; returned: number; cleared: number } {
  const count = <T extends Seen>(rows: readonly T[], at: (row: T) => string | null) =>
    new Set(rows.filter((r) => at(r) === now).map((r) => r.finding_id)).size;
  return {
    fresh: count(tracked.rows, (r) => r.first_seen),
    returned: count(tracked.rows, (r) => r.returned),
    cleared: count(tracked.past, (r) => r.cleared),
  };
}
