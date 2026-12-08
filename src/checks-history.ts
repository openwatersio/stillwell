/**
 * When publish first found each finding of `checks.parquet`, and the
 * findings it no longer finds, which `checks-history.parquet` keeps. Each
 * publish reads both files as the one before wrote them and carries the times
 * forward, so a reader can tell a finding that is new from one that has stood
 * for months, and see when one went away. `FILES.checks` and
 * `FILES["checks-history"]` in `src/store/files.ts` define the columns.
 */
import type { CheckRow, Finding } from "./checks.ts";

/** When publish found a finding. */
export interface Seen {
  /** When a publish first found it, an ISO time; null for one found before publish kept the time. */
  first_seen: string | null;
  /** When a publish last found it again after one that cleared it; null where none has. */
  returned: string | null;
}

/** One row of `checks.parquet` as publish writes it. */
export type SeenRow = CheckRow & Seen;

/**
 * What says which finding a row is: its kind and what it is about. The
 * history keeps these and no more, so it holds nothing a finding measured,
 * no value derived from another station's levels and no sentence that could
 * name a station the finding isn't about.
 */
export type Identity = Pick<
  CheckRow,
  "finding" | "station" | "other" | "stations" | "how" | "record" | "datum"
>;

/** One row of `checks-history.parquet`: a finding the latest publish didn't find. */
export type PastRow = Identity &
  Seen & {
    /** When a publish first could look for it and didn't find it; null while none has been able to. */
    cleared: string | null;
  };

/** The key-value metadata of a `checks.parquet` whose publish kept `checks-history.parquet` beside it. */
export const HISTORY_KEPT = "checks_history";

const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));

/**
 * What makes a finding the same one from publish to publish, besides its
 * kind: the stations, record or datum it is about, never what it measured,
 * so a pair whose RMS moves stays one finding. A group that gains or loses a
 * station is another group, and a source's unread inventory is one finding
 * whichever station its list starts with. A link dropped for two reasons, as
 * by a decision and by the station's own ID, is one finding, which clears
 * when neither holds.
 */
const KEYS: Record<Finding, (row: Identity) => (string | null)[]> = {
  link_dropped: (r) => [r.station, r.other],
  link_skipped: (r) => [r.station, r.other, r.how],
  group_wide: (r) => r.stations ?? [r.station],
  levels_differ: (r) => [r.station, r.other],
  levels_shifted: (r) => [r.station, r.other],
  datum_join_far: (r) => [r.station, r.record],
  chart_datum_above_lat: (r) => [r.station, r.datum],
  datum_differs_from_fit: (r) => [r.station, r.datum],
  out_of_span: (r) => [r.station],
  inventory_unread: (r) => [sourceOf(r.station)],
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

/** A finding's identity as text, the same in every publish that finds it. */
export const keyOf = (row: Identity) =>
  JSON.stringify([
    row.finding,
    ...((KEYS as Record<string, typeof OTHER | undefined>)[row.finding] ?? OTHER)(row),
  ]);

const identity = (r: Identity): Identity => ({
  finding: r.finding,
  station: r.station,
  other: r.other ?? null,
  stations: r.stations ?? null,
  how: r.how ?? null,
  record: r.record ?? null,
  datum: r.datum ?? null,
});

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : -Infinity);

/**
 * The rows of `checks.parquet` and `checks-history.parquet` for a publish at
 * `now` that found `found`, from the two files as the publish before wrote
 * them (`before`; a store without them gives none).
 *
 * - A finding the last publish had keeps its times.
 * - One it didn't have is first seen now, unless the history holds it: then
 *   it keeps its `first_seen` and leaves the history, with `returned` now
 *   where a publish had cleared it.
 * - One the last publish had and this one doesn't goes to the history,
 *   cleared now. Where `unchecked` says this publish couldn't look for it,
 *   as for a station's levels outside the span while its source's inventory
 *   can't be read, it waits there with no `cleared` until a publish can, and
 *   comes back without `returned` if that one finds it.
 *
 * A row of the last file that has no `first_seen`, as every row of a file
 * written before publish kept the time, keeps none. The history keeps only
 * rows `ours` passes, so a station since withheld, or of a source the store
 * no longer holds, is named in neither file.
 *
 * Publish writes `interim` to the history before `checks.parquet` and `past`
 * after it: `interim` also keeps the findings that return, so a publish that
 * stops between the writes leaves every finding in at least one file. One
 * then in both that this publish finds keeps the times `checks.parquet` has
 * for it, which never lost it. One it doesn't find is read from the file
 * that has the later word on it: the history, unless the other file found it
 * again after the history cleared it, or, with `untimed`, was written by a
 * build that keeps no times, which found it after any time the history has.
 */
export function track(
  found: readonly CheckRow[],
  before: { rows: readonly (Identity & Partial<Seen>)[]; past: readonly PastRow[] },
  now: string,
  {
    unchecked = () => false,
    ours = () => true,
    untimed = false,
  }: {
    unchecked?: (row: Identity) => boolean;
    ours?: (row: Identity) => boolean;
    untimed?: boolean;
  } = {},
): { rows: SeenRow[]; past: PastRow[]; interim: PastRow[] } {
  // The first row of a key stands for it, where two rows share one.
  const first = <T extends Identity>(rows: readonly T[]) => {
    const by = new Map<string, T>();
    for (const row of rows) if (!by.has(keyOf(row))) by.set(keyOf(row), row);
    return by;
  };
  const [last, history] = [first(before.rows), first(before.past)];
  const rows = found.map((r): SeenRow => {
    const key = keyOf(r);
    const had = last.get(key);
    if (had) return { ...r, first_seen: had.first_seen ?? null, returned: had.returned ?? null };
    const past = history.get(key);
    if (past)
      return {
        ...r,
        first_seen: past.first_seen,
        returned: past.cleared === null ? past.returned : now,
      };
    return { ...r, first_seen: now, returned: null };
  });
  const here = new Set(found.map(keyOf));
  const past: PastRow[] = [];
  for (const key of new Set([...history.keys(), ...last.keys()])) {
    if (here.has(key)) continue;
    const [had, was] = [last.get(key), history.get(key)];
    // In both files after a publish that stopped between its writes.
    const stale =
      had && was && (untimed || time(had.returned ?? had.first_seen) > time(was.cleared));
    if (was && !stale)
      past.push(was.cleared === null && !unchecked(was) ? { ...was, cleared: now } : was);
    else if (had)
      past.push({
        ...identity(had),
        first_seen: had.first_seen ?? was?.first_seen ?? null,
        returned: had.returned ?? null,
        cleared: unchecked(had) ? null : now,
      });
  }
  const returning = [...history].flatMap(([key, row]) => (here.has(key) ? [row] : []));
  return { rows, past: past.filter(ours), interim: [...past, ...returning].filter(ours) };
}

/** How many findings a publish at `now` found for the first time, found again after they had cleared, and cleared: each once, where two rows share a key. */
export function changes(
  tracked: { rows: readonly SeenRow[]; past: readonly PastRow[] },
  now: string,
): { fresh: number; returned: number; cleared: number } {
  const count = <T extends Identity>(rows: readonly T[], at: (row: T) => string | null) =>
    new Set(rows.filter((r) => at(r) === now).map(keyOf)).size;
  return {
    fresh: count(tracked.rows, (r) => r.first_seen),
    returned: count(tracked.rows, (r) => r.returned),
    cleared: count(tracked.past, (r) => r.cleared),
  };
}
