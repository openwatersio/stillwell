/**
 * Errors in what a source publishes, found while ingesting it: values on the
 * wrong clock or day, positions far from the gauge, metadata that contradicts
 * the data, two endpoints that disagree. Each source's errata are in
 * `src/sources/<source>/errata.ts`, which the adapter registry imports,
 * reviewed with the code that handles them. The registry supplies the spans
 * that mark readings suspect on fetch, polling of retained live rows,
 * compaction and requalification.
 * Other handling is the adapter's, which cites the ID (`erratum \`<id>\``) where it
 * works around it. `publish` lists each station's errata in the `errata`
 * column of `stations.parquet` and writes them to `errata.json`. An entry
 * also records its report to the agency, which `npm run errata` drafts.
 * Once the agency fixes the data and the store has refetched it, the entry
 * goes and its ID moves to `retired`. The same file holds the source's
 * `questions` to its agency that aren't errors, which go in the same message
 * and aren't published. An entry whose stations a rule over what the store
 * records decides, such as an adapter's own rule or the levels a source sent
 * outside the span (`OUT_OF_SPAN`), gives that rule in place of a list
 * (`StationRule`). See docs/contributing/sources.md.
 */
import {
  Flag,
  Unjudged,
  type BulkFile,
  type Observation,
  type Source,
  type Station,
  type StoredStation,
} from "./schema.ts";
import { possible, sentOutsideSpan, SPAN_TEXT, type SpanFile } from "./span.ts";
import { median } from "./stats.ts";
import { isUrlSafe, yearsPath } from "./store/paths.ts";

/** What the store does about an erratum. */
export const HANDLING = ["corrected", "flagged", "dropped", "refused", "avoided", "kept"] as const;
/**
 * `corrected`: values or metadata changed to what the source should have
 * published. `flagged`: values kept, flagged `suspect` or worse. `dropped`:
 * stations or values left out. `refused`: the adapter refuses the file, so its
 * values are missing until it's fixed. `avoided`: the store doesn't use the
 * wrong part, so nothing in it is affected. `kept`: kept as the source serves it.
 */
export type Handling = (typeof HANDLING)[number];

export interface Erratum {
  /** `<source>-<what>`, never reused. */
  id: string;
  source: string;
  /**
   * Store station IDs known to be affected; null for every station of the
   * source. Partial or empty where the source doesn't say which stations, or
   * they aren't in the store; `error` says which. Other sources' records that
   * copy the source's values, such as GESLA's copy of a gauge, are listed here
   * too, so one erratum covers every record that carries the error. Empty for
   * an entry with a `rule` until `resolved` or `publishedMembers` fills it.
   */
  stations: string[] | null;
  /** The rule over the source's listed stations that gives `stations`, in place of a list. */
  rule?: StationRule;
  /**
   * The UTC days of values the error is in, `since` to before `until`; null
   * for an open end or none. What the store lacks or changed as a result can
   * be wider, and `response` says so.
   */
  since: string | null;
  until: string | null;
  /**
   * For an error that comes and goes, the runs of UTC days it's in, each a
   * `[since, until)` pair, in order. Only these are flagged, and `since` and
   * `until` are the ends of the first and last.
   */
  days?: [string, string][];
  /**
   * The UTC time (`YYYY-MM-DDTHH:MMZ`) on the `since` day the error starts at,
   * where the earlier values that day are sound; the day's start without one.
   */
  from?: string;
  /**
   * The UTC time on the day before `until` the error ends before, where the
   * later values that day are sound; the day's end without one.
   */
  to?: string;
  /** What the source publishes wrong. */
  error: string;
  handling: Handling;
  /** What the store does about it. */
  response: string;
  /** How it was found and how sure it is. */
  evidence: string | null;
  /** The day it was first reported to the agency; null until then. */
  reported: string | null;
  /** Where the report went and what the agency answered. */
  report: string | null;
  /** Reads the store back and throws where it doesn't hold what the entry says (`npm run errata:check`). */
  check?: Check;
}

/**
 * Which of a source's listed stations an erratum is at, where a rule over
 * what the store records about each station decides it: a field the adapter
 * keeps on each station in its list, the year files' counts of levels
 * outside the span (`OUT_OF_SPAN`), or what `matches` measures, as whether a
 * copy relays its gauge's readings on another clock, which publish gives each
 * station as `relays_offset` (`relaysOffset` in src/matches.ts). The
 * erratum's stations are then the source's listed stations the rule takes,
 * never a list kept by hand. A rule names only the source's own stations,
 * and isn't for a `flagged` entry, whose span the store flags as it fetches,
 * before anything holds what the rule reads.
 */
export interface StationRule {
  /** The stations in plain English, for the report to the agency, such as "every gage whose altitude…". */
  where: string;
  /**
   * Whether a station of `erratum`'s source is one, as its source's list keeps
   * it with the adapter's own fields, and with `span_files` (`SpanFile[]`),
   * its year files' counts of levels outside the span, where publish read
   * them, and `relays_offset`, where publish gives it; null where the station
   * doesn't record what the rule reads, as a list written before the adapter
   * kept a field doesn't, a reader other than publish, which gives no
   * `span_files`, or a station `matches` decided nothing of.
   */
  test: (station: Record<string, unknown>, erratum: Erratum) => boolean | null;
  /**
   * Whether the draft to the agency lists the stations `stations.parquet`
   * gives the entry after `where`: so where the agency can't apply the rule
   * itself, as to what the store last fetched, and not where it can and the
   * list would run to thousands, as for a field of its own metadata.
   */
  listed?: boolean;
}

/**
 * The stations whose source sent a level outside the span in the entry's
 * span of days, at the last fetch that counted each month
 * (`sentOutsideSpan` in src/span.ts): the rule of a `<source>-fill-values`
 * erratum. Only publish, and a check comparing with what it published, gives
 * a station its `span_files`, from the source's inventory, so every other
 * reader, a fit among them, takes the stations `stations.parquet` lists the
 * entry at. A station leaves once every month of its files in the span, in
 * years that have ended, is counted with none, as the agency fixing the data
 * and the store refetching whole years would show.
 */
export const OUT_OF_SPAN: StationRule = {
  where: `every station whose levels, as we last fetched them, include one outside ${SPAN_TEXT} in these days`,
  test: (s, e) => sentOutsideSpan(s.span_files as SpanFile[] | undefined, span(e)),
  listed: true,
};

/**
 * `errata` with each rule's stations filled from `listed`, every station in
 * the store's lists as publish or a fit reads them: those of the erratum's
 * source the rule takes. A station that doesn't hold what the rule reads
 * keeps what was last published, the errata `earlier` gives it from
 * `stations.parquet`, until its list is next written with the field or
 * `matches` decides it; a fit reads the lists alone, so it keeps those of a
 * rule over `relays_offset` as published. What was last published is all a
 * station carries, so a rollback to a build without the rule publishes that
 * build's stations, and after it a station nothing decides keeps those until
 * its list is written with the field or the next `matches` run decides it.
 */
export function resolved(
  errata: Erratum[],
  listed: Iterable<{ id: string; source: string }>,
  earlier: Map<string, string[]> = new Map(),
): Erratum[] {
  if (!errata.some((e) => e.rule)) return errata;
  const stations = [...listed];
  return errata.map((e) => {
    const rule = e.rule;
    if (!rule) return e;
    const members = stations.filter((s) => {
      if (s.source !== e.source) return false;
      const taken = rule.test(s as unknown as Record<string, unknown>, e);
      return taken === null ? (earlier.get(s.id) ?? []).includes(e.id) : taken;
    });
    return { ...e, stations: members.map((s) => s.id).sort() };
  });
}

/**
 * `errata` with each rule's stations as `stations.parquet` published them:
 * the stations whose `errata` holds its ID. A reader of the published files,
 * such as an erratum's check or the read-back after a publish, judges the
 * stations a publish gave, since the lists the rule read may have changed
 * since.
 */
export function publishedMembers(errata: Erratum[], rows: Record<string, unknown>[]): Erratum[] {
  const listed = new Map(errata.filter((e) => e.rule).map((e) => [e.id, [] as string[]]));
  if (!listed.size) return errata;
  for (const r of rows) for (const id of idsOf(r.errata)) listed.get(id)?.push(String(r.id));
  return errata.map((e) => (e.rule ? { ...e, stations: listed.get(e.id)!.sort() } : e));
}

/** An erratum as a worker thread is sent it, without the functions a message can't carry; a fit uses neither, a rule's stations being resolved before. */
export type SentErratum = Omit<Erratum, "check" | "rule">;

/** `errata` as a worker thread is sent them (`SentErratum`). */
export const sendable = (errata: Erratum[]): SentErratum[] =>
  errata.map(({ check: _check, rule: _rule, ...erratum }) => erratum);

/** A list column as DuckDB gives it in a row: an array, or a vector with `items`. */
export const idsOf = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(String)
    : v && typeof v === "object" && "items" in v
      ? (v.items as unknown[]).map(String)
      : [];

/**
 * Reads the store back, as a migration's check does, and throws where it
 * doesn't hold what the entry says: the error, as the store keeps it, and
 * what the store did about it, such as a span flagged, values shifted,
 * dropped or kept. A check that throws after a refetch means the source
 * changed the data, so the entry needs looking at again.
 */
export type Check = (store: StoreReader, erratum: Erratum) => Promise<void>;

/**
 * The store couldn't be read, or not as one publish wrote it, as against
 * holding something a check didn't expect: the check says nothing about the
 * erratum this run (`unreadable` in `npm run errata:check`).
 */
export class StoreReadError extends Error {
  constructor(cause: unknown) {
    super(`couldn't read the store: ${(cause as Error)?.message ?? cause}`, { cause });
  }
}

/**
 * `matches.parquet` isn't the file the publish that wrote `stations.parquet`
 * read, by the digest it recorded, as when `matches` wrote it since: nothing
 * failed to read, and the next publish reads it.
 */
export class MatchesChangedError extends StoreReadError {
  constructor(message: string) {
    super(message);
    this.message = message;
  }
}

/** What a check reads the store through; `npm run errata:check` gives it. */
export interface StoreReader {
  /** A station's levels at times from `since` to before `until` (UTC days, `YYYY-MM-DD`), from every epoch's files, by time. */
  levels(
    station: string,
    since: string,
    until: string,
  ): Promise<(Observation & { epoch: number })[]>;
  /** A station, of any source, as the store lists it in its source's list, or null when it doesn't. */
  station(id: string): Promise<StoredStation | null>;
  /** Every row of a Parquet file in the public store, by its path under the root, such as `stations.parquet`; none when there's no file. */
  rows(path: string): Promise<Record<string, unknown>[]>;
  /** A source's list, every station with the adapter's own fields, and when it was last written, in milliseconds; null when there's no list. */
  list(source: string): Promise<{ stations: StoredStation[]; written: number } | null>;
  /** When a file in the public store, by its path under the root, was last written, in milliseconds; null when there's no file. */
  written(path: string): Promise<number | null>;
  /**
   * The rows of `stations.parquet`, and whether each copy relays the readings
   * of a gauge it's linked to on another clock, as `relaysOffset` in
   * src/matches.ts finds it from the pairs in `matches.parquet` and the links
   * in those rows; absent where it decides nothing. Throws
   * `MatchesChangedError` where `matches.parquet` isn't the file the publish
   * that wrote those rows read. The rows hold no source's own fields, such as
   * UHSLC's contributor, so a copy only such a field shows (`redistributed` in
   * src/same-as.ts) isn't found.
   */
  relaysOffset(): Promise<{ rows: Record<string, unknown>[]; offsets: Map<string, boolean> }>;
  /**
   * A source's year files with their counts of levels outside the span, by
   * station of the source in `stations.parquet`, each counted within its epoch
   * as that file publishes it, as publish gives a rule them (`spanFiles` in
   * src/store/years.ts); each of those stations' errata (`errata`), from the
   * same read; and when the inventory (`written`) and `stations.parquet`
   * (`published`) were last written, in milliseconds. Null when either file
   * is missing. Throws `StoreReadError` where either is written while it is
   * read.
   */
  spanFiles(source: string): Promise<CountedFiles | null>;
}

/** What `StoreReader.spanFiles` reads. */
export interface CountedFiles {
  files: Map<string, SpanFile[]>;
  errata: Map<string, string[]>;
  written: number;
  published: number;
}

const DAY_MS = 86_400_000;

/** `day` (`YYYY-MM-DD`) as UTC midnight, refusing text that isn't a real day: `Date.parse` rolls 2023-04-31 over to May. */
export function utcDay(day: string): number {
  const time = Date.parse(`${day}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 10) !== day
  )
    throw new Error(`${day} isn't a UTC day, YYYY-MM-DD`);
  return time;
}

/** The UTC day `n` days after `day`. */
export const dayAfter = (day: string, n: number) =>
  new Date(utcDay(day) + n * DAY_MS).toISOString().slice(0, 10);

/** How far back to check an open start even when the inventory begins later. */
export const FIRST_YEAR = 1700;

/** A span as `[from, to)` UTC days, a calendar year at a time. */
async function yearsOfSpan(
  store: StoreReader,
  e: Pick<Erratum, "id" | "since" | "until">,
  station: string,
): Promise<[string, string][]> {
  let since = e.since;
  if (!since) {
    const rows = (await store.rows(yearsPath("", station.split("/")[0]!))).filter(
      (r) => r.id === station,
    );
    // A marked station can have earlier files missing from the inventory.
    if (rows.some((r) => r.year === null))
      throw new StoreReadError(`check ${station}'s first year after inventory reconciliation`);
    const years = rows.map((r) => Number(r.year));
    // Reconciliation can clear a mark after another short listing.
    since = `${Math.min(FIRST_YEAR, ...years)}-01-01`;
  }
  const until = e.until ?? dayAfter(new Date().toISOString().slice(0, 10), 1);
  const spans: [string, string][] = [];
  for (let from = since; from < until;) {
    const next = `${Number(from.slice(0, 4)) + 1}-01-01`;
    spans.push([from, next < until ? next : until]);
    from = next;
  }
  return spans;
}

/**
 * Throws unless a `flagged` entry's span holds each station's levels flagged
 * `suspect` or worse, and no day just outside it has more than half its levels
 * flagged above a source flag that was good. The span is read whole, a year at a
 * time, since any year's file can lose its flags on its own. An open start
 * reaches back at least to FIRST_YEAR and an open end through today. Inside the
 * span `source_flag` isn't required, since a value stored before it was kept and
 * already suspect has none; outside, such a value doesn't count. A day with no
 * levels, such as one in a gap or a dropped span, isn't judged, and a station with
 * none in the span fails. An entry with `days` has every run read whole, and the
 * days outside the first and last. `stations` defaults to every station the entry
 * lists. A station protected ahead of its first backfill can opt into `allowEmpty`.
 * Use `requireSourceFlag` when the source flags are known to have been kept.
 * Pass `untilDay: false` for a record whose values the day the span ends are
 * suspect for a reason of their own, such as a datum jump GESLA's rule finds there,
 * and `sinceDay: false` where the day before it starts is, and so the rest of a
 * narrowed first or last day; the other is judged still. A first or last day the
 * entry narrows with `from` or `to` is read from or to that time, and the rest of
 * that day is judged as a day outside the span is.
 */
export async function flaggedSpan(
  store: StoreReader,
  e: Pick<Erratum, "id" | "stations" | "since" | "until" | "days" | "from" | "to">,
  stations: string[] = e.stations ?? [],
  {
    sinceDay = true,
    untilDay = true,
    allowEmpty = false,
    requireSourceFlag = false,
  }: {
    sinceDay?: boolean;
    untilDay?: boolean;
    allowEmpty?: boolean;
    requireSourceFlag?: boolean;
  } = {},
): Promise<void> {
  if (!e.since && !e.until) throw new Error(`${e.id} has no span`);
  if (!stations.length) throw new Error(`${e.id} names no station to read`);
  // Each a UTC day, and which of its times lie outside the span.
  const [start, end] = span(e);
  const outsideDay = { what: "outside the span", keep: () => true };
  const before = { what: "before the span's `from`", keep: (t: number) => t < start };
  const after = { what: "after the span's `to`", keep: (t: number) => t >= end };
  const outside = [
    sinceDay && e.since ? { day: dayAfter(e.since, -1), ...outsideDay } : null,
    untilDay && e.until ? { day: e.until, ...outsideDay } : null,
    sinceDay && e.from ? { day: e.since!, ...before } : null,
    untilDay && e.to ? { day: dayAfter(e.until!, -1), ...after } : null,
  ].filter((d) => d !== null);
  for (const station of stations) {
    // Runs of days are read a year at a time, since a read of each would fetch a year's file once a run.
    const runs = e.days?.map(([a, b]) => [utcDay(a), utcDay(b)] as const);
    const spans = await yearsOfSpan(store, e, station);
    if (!spans.length) throw new Error(`${station}'s years start after ${e.id}'s span`);
    let read = 0;
    for (const [from, to] of spans) {
      const all = await store.levels(station, from, to);
      const rows = runs
        ? all.filter((o) => runs.some(([a, b]) => o.time >= a && o.time < b))
        : all.filter((o) => o.time >= start && o.time < end);
      read += rows.length;
      if (requireSourceFlag && rows.some((r) => r.source_flag === undefined))
        throw new Error(`${station} from ${from} lost a source flag`);
      const missed = rows.filter((o) => o.flag < Flag.suspect);
      if (missed.length) {
        const first = new Date(missed[0]!.time).toISOString().slice(0, 10);
        throw new Error(
          `${missed.length} of ${station}'s ${rows.length} levels from ${from} to ${to}, the first on ${first}, aren't suspect`,
        );
      }
    }
    if (!read && !allowEmpty)
      throw new Error(
        `the store holds no ${station} levels from ${spans[0]![0]} to ${spans.at(-1)![1]}`,
      );
    for (const { day, what, keep } of outside) {
      const rows = (await store.levels(station, day, dayAfter(day, 1))).filter((o) => keep(o.time));
      // The source's own suspect flag is its call, not spill from the erratum.
      const flagged = rows.filter(
        (o) =>
          // A value without `source_flag` was stored before it was kept, so whose flag it is can't be told.
          o.flag >= Flag.suspect && o.source_flag !== undefined && o.source_flag < Flag.suspect,
      ).length;
      if (flagged > rows.length / 2)
        throw new Error(
          `${flagged} of ${station}'s ${rows.length} levels on ${day}, ${what}, are suspect`,
        );
    }
  }
}

/**
 * The median of `other`'s level minus `station`'s at all matching instants
 * from `since` to before `until` (UTC days). The matches must cover at least
 * 300 distinct UTC hours, whatever the sampling interval.
 */
export async function medianGap(
  store: StoreReader,
  station: string,
  other: string,
  since: string,
  until: string,
): Promise<number> {
  const [a, b] = await Promise.all([
    store.levels(station, since, until),
    store.levels(other, since, until),
  ]);
  const theirs = new Map(b.map((o) => [o.time, o.level]));
  const mine = new Map(a.map((o) => [o.time, o.level]));
  const gaps: number[] = [];
  const hours = new Set<number>();
  for (const [time, level] of mine) {
    if (!theirs.has(time)) continue;
    gaps.push(theirs.get(time)! - level);
    hours.add(Math.floor(time / 3_600_000));
  }
  if (hours.size < 300)
    throw new Error(
      `${station} and ${other} share only ${hours.size} hours from ${since} to ${until}`,
    );
  return median(gaps);
}

/**
 * Throws unless the store lists `station` in these datum epochs: one starting at
 * each instant of `starts` after the first, each with its `to_current`.
 */
export async function splitInto(
  store: StoreReader,
  station: string,
  starts: string[],
  toCurrent: (number | null)[],
): Promise<void> {
  const epochs = (await store.station(station))?.epochs ?? [];
  const found = JSON.stringify([
    epochs.slice(1).map((e) => e.since),
    epochs.map((e) => e.to_current),
  ]);
  const expected = JSON.stringify([starts, toCurrent]);
  if (found !== expected)
    throw new Error(`${station}'s epochs start and convert as ${found}, not ${expected}`);
}

/**
 * Throws unless the store holds `station`'s levels in `year` with no level
 * outside the store's span beside possible ones: those are dropped, and a year
 * file of nothing else keeps them flagged `bad`.
 */
export async function impossibleDropped(
  store: StoreReader,
  station: string,
  year: number,
): Promise<void> {
  const rows = await store.levels(station, `${year}-01-01`, `${year + 1}-01-01`);
  if (!rows.length) throw new Error(`the store holds no ${station} levels in ${year}`);
  const kept = rows.filter((o) => !possible(o.level));
  if (kept.length && kept.length < rows.length)
    throw new Error(
      `${station}'s ${year} holds ${kept.length} impossible levels beside possible ones`,
    );
  if (kept.some((o) => o.flag !== Flag.bad))
    throw new Error(`${station}'s ${year} holds impossible levels not flagged bad`);
}

/**
 * Throws unless the `year` of each of `examples`, the station-years whose
 * levels outside the span the entry was written from, holds them only as rows
 * flagged `bad` (`impossibleDropped`), at each example `stations.parquet`
 * still lists the `OUT_OF_SPAN` erratum at, and unless it lists the erratum at
 * the stations the counts decide (`listedAsCounted`). An example that has left
 * isn't read: the counts that took it out are checked with the rest. Where
 * the erratum is at no station and no station's counts take it, it passes and
 * says so, since that is the agency's fix showing, after which the entry can
 * be retired. The members,
 * their epochs and the counts come from one read (`StoreReader.spanFiles`),
 * which a publish meanwhile can't mix with another's.
 */
export async function listedOutsideSpan(
  store: StoreReader,
  e: Erratum,
  examples: [string, number][],
): Promise<void> {
  if (e.rule !== OUT_OF_SPAN) throw new Error(`${e.id} isn't given by the rule OUT_OF_SPAN`);
  const read = await store.spanFiles(e.source);
  if (!read) throw new Error(`the store has no ${e.source} inventory or no stations.parquet`);
  const members = membersOf(read, e.id);
  // Only where no station's counts take it: one they do is missing, which the comparison reports.
  const taken = [...read.files.values()].some((files) => takenAt(read, files, e));
  if (!members.size && !taken) {
    console.log(
      `${e.id}: stations.parquet lists it at no station, as when every station's counts in its days are none; the entry can be retired`,
    );
    return;
  }
  for (const [station, year] of examples)
    if (members.has(station)) await impossibleDropped(store, station, year);
  await listedAsCounted(store, e, read);
}

/**
 * Whether `OUT_OF_SPAN` takes a station with `files` as the publish of `read`
 * decided it, in the year `stations.parquet` was written, so a check after
 * the year turns judges the publish by the year it ran in.
 */
export const takenAt = (read: CountedFiles, files: SpanFile[] | undefined, e: Erratum) =>
  sentOutsideSpan(files, span(e), read.published);

/** The stations a `StoreReader.spanFiles` read lists `erratum` at. */
export const membersOf = (read: CountedFiles, erratum: string): Set<string> =>
  new Set([...read.errata].filter(([, ids]) => ids.includes(erratum)).map(([id]) => id));

/**
 * Throws unless `stations.parquet` lists an `OUT_OF_SPAN` erratum at each
 * station whose counts decide the rule exactly where the rule takes it, both
 * ways, from `read`, or one read of its own. A station the counts leave
 * undecided keeps what was published before, which this can't judge. Where
 * the two disagree and the inventory was written after `stations.parquet`,
 * the counts may be newer than the publish, so it can't judge the erratum
 * this run (`StoreReadError`); where they agree, they agree whatever the
 * order.
 */
export async function listedAsCounted(
  store: StoreReader,
  e: Erratum,
  read?: CountedFiles | null,
): Promise<void> {
  if (e.rule !== OUT_OF_SPAN) throw new Error(`${e.id} isn't given by the rule OUT_OF_SPAN`);
  read ??= await store.spanFiles(e.source);
  if (!read) throw new Error(`the store has no ${e.source} inventory or no stations.parquet`);
  const members = membersOf(read, e.id);
  const [unlisted, extra]: string[][] = [[], []];
  for (const [id, files] of read.files) {
    const taken = takenAt(read, files, e);
    if (taken === true && !members.has(id)) unlisted.push(id);
    if (taken === false && members.has(id)) extra.push(id);
  }
  if (!unlisted.length && !extra.length) return;
  const found = `stations.parquet lists ${e.id} at stations other than the counts decide: missing at ${unlisted.length} (${unlisted.slice(0, 5).join(", ")}), at ${extra.length} whose files count none (${extra.slice(0, 5).join(", ")})`;
  if (read.written > read.published)
    throw new StoreReadError(
      `the ${e.source} inventory was written after stations.parquet, and ${found}; check again after the next publish`,
    );
  throw new Error(found);
}

/**
 * A question to a source's agency that isn't an error, such as what a datum
 * or flag means, whether a series is right, or a request for data. No work
 * waits on its answer: `meanwhile` says what the store does until then.
 */
export interface Question {
  /** `<source>-<what>`, never reused, and unique across errata and questions. */
  id: string;
  source: string;
  /** The source's own store station IDs it's about; null for the source as a whole. */
  stations: string[] | null;
  /** What we ask the agency, in plain English. */
  question: string;
  /** What the answer would change in the store. */
  why: string;
  /** What the store does until it's answered. */
  meanwhile: string;
  /** The day it was sent to the agency; null until then. */
  asked: string | null;
  /** Where it went and what the agency said; with no `asked` date, why it's held back. */
  answer: string | null;
}

/** A source's `errata.ts`: its errata and questions as written, and the IDs it retired. */
export interface ErrataFile {
  errata: {
    id: string;
    stations: string[] | "every station" | StationRule;
    since?: string | null;
    until?: string | null;
    /** Runs of days in place of `since` and `until`. */
    days?: [string, string][];
    from?: string;
    to?: string;
    handling: Handling;
    error: string;
    response: string;
    evidence?: string | null;
    reported?: string | null;
    report?: string | null;
    check: Check;
  }[];
  questions?: {
    id: string;
    stations: string[] | "every station";
    question: string;
    why: string;
    meanwhile: string;
    asked?: string | null;
    answer?: string | null;
  }[];
  retired: string[];
}

export const REPO = "openwatersio/stillwell";
/** An entry's fields, so a misspelled one, which would widen or drop a span, is refused. */
const FIELDS = new Set([
  "id",
  "stations",
  "since",
  "until",
  "days",
  "from",
  "to",
  "handling",
  "error",
  "response",
  "evidence",
  "reported",
  "report",
  "check",
]);
/** A question's fields, refused otherwise for the same reason. */
const QUESTION_FIELDS = new Set([
  "id",
  "stations",
  "question",
  "why",
  "meanwhile",
  "asked",
  "answer",
]);

/** Whether `time` is a real UTC time, `YYYY-MM-DDTHH:MMZ`, on `day`. */
function isTimeOn(time: string, day: string | null): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\dZ$/.test(time) &&
    time.slice(0, 10) === day &&
    // Midnight narrows nothing at a start, and leaves a whole day unflagged at an end.
    !time.endsWith("T00:00Z")
  );
}

/** The times, `[from, to)` in ms, an entry's one span covers; infinite at an open end. */
export function span(e: Pick<Erratum, "since" | "until" | "from" | "to">): [number, number] {
  return [
    e.from ? Date.parse(e.from) : e.since === null ? -Infinity : utcDay(e.since),
    e.to ? Date.parse(e.to) : e.until === null ? Infinity : utcDay(e.until),
  ];
}

/** Reads an entry's text and day fields, refusing what they can't be. */
function reader(raw: Record<string, unknown>, at: string) {
  const text = (name: string, required: boolean): string | null => {
    const value = raw[name] ?? null;
    if (value !== null && (typeof value !== "string" || !value.trim()))
      throw new Error(`${at}: "${name}" isn't text`);
    if (required && value === null) throw new Error(`${at}: no "${name}"`);
    return value as string | null;
  };
  const day = (name: string): string | null => {
    const value = text(name, false);
    if (value !== null)
      try {
        utcDay(value);
      } catch {
        throw new Error(`${at}: "${name}" is ${value}, not YYYY-MM-DD`);
      }
    return value;
  };
  return { text, day };
}

/** An entry's `days`: real days, each run `[since, until)`, in order and apart. */
function dayRuns(value: unknown, at: string): [string, string][] {
  if (!Array.isArray(value) || !value.length) throw new Error(`${at}: "days" holds no runs`);
  let last = "";
  return value.map((run) => {
    if (!Array.isArray(run) || run.length !== 2 || !run.every((d) => typeof d === "string"))
      throw new Error(`${at}: a run in "days" isn't a pair of days`);
    const [since, until] = run as [string, string];
    for (const d of [since, until])
      try {
        utcDay(d);
      } catch {
        throw new Error(`${at}: "days" holds ${d}, not YYYY-MM-DD`);
      }
    // Runs that touch are one run, which would read as a sound day between them.
    if (since >= until || since <= last)
      throw new Error(
        `${at}: the run from ${since} to ${until} in "days" is empty or out of order`,
      );
    last = until;
    return [since, until];
  });
}

/** A source's errata and retired IDs from its `errata.ts`, or an Error saying what's wrong. */
export function parseErrata(
  source: string,
  data: unknown,
): { errata: Erratum[]; retired: string[] } {
  const where = `src/sources/${source}/errata.ts`;
  const file = (data ?? {}) as { errata?: unknown; retired?: unknown };
  if (!Array.isArray(file.errata) || !Array.isArray(file.retired))
    throw new Error(`${where}: needs "errata" and "retired" arrays`);
  if (!file.retired.every((id) => typeof id === "string"))
    throw new Error(`${where}: "retired" holds something other than IDs`);
  const retired = file.retired as string[];
  const errata = (file.errata as Record<string, unknown>[]).map((raw, i) => {
    const at = `${where} #${i + 1}`;
    const unknown = Object.keys(raw).filter((k) => !FIELDS.has(k));
    if (unknown.length) throw new Error(`${at}: no field ${unknown.join(", ")}`);
    const { text, day } = reader(raw, at);
    const id = text("id", true)!;
    if (!new RegExp(`^${source}-[a-z0-9-]+$`).test(id))
      throw new Error(`${at}: ID ${id} isn't ${source}-<what>`);
    if (retired.includes(id)) throw new Error(`${at}: ID ${id} is retired`);
    const listed = raw.stations;
    const rule = isRule(listed) ? listed : undefined;
    if (
      !rule &&
      listed !== "every station" &&
      !(Array.isArray(listed) && listed.every((s) => typeof s === "string"))
    )
      throw new Error(`${at}: "stations" is neither a list, "every station" nor a rule`);
    if (rule && raw.handling === "flagged")
      throw new Error(`${at}: a "flagged" entry lists its stations, never a rule`);
    const stations = listed === "every station" ? null : rule ? [] : (listed as string[]);
    for (const s of stations ?? [])
      if (!/^[a-z0-9-]+\/./.test(s)) throw new Error(`${at}: station ${s} isn't <source>/<id>`);
    // Another source's record is listed only beside the original it copies.
    if (stations?.length && !stations.some((s) => s.startsWith(`${source}/`)))
      throw new Error(`${at}: lists none of ${source}'s stations`);
    let [since, until] = [day("since"), day("until")];
    if (since && until && since >= until) throw new Error(`${at}: "since" isn't before "until"`);
    const days = raw.days === undefined ? undefined : dayRuns(raw.days, at);
    if (days) {
      if (since || until) throw new Error(`${at}: "days" goes without "since" or "until"`);
      [since, until] = [days[0]![0], days.at(-1)![1]];
    }
    const [from, to] = [text("from", false), text("to", false)];
    if (from !== null && !isTimeOn(from, since))
      throw new Error(`${at}: "from" isn't a time, YYYY-MM-DDTHH:MMZ, on the "since" day`);
    if (to !== null && !isTimeOn(to, until && dayAfter(until, -1)))
      throw new Error(`${at}: "to" isn't a time, YYYY-MM-DDTHH:MMZ, on the day before "until"`);
    if (days && (from || to)) throw new Error(`${at}: "days" goes without "from" or "to"`);
    // `errata.json` publishes whole days, so `response` is where a reader learns the time.
    for (const time of [from, to].filter((t) => t !== null))
      if (raw.handling !== "flagged" || !String(raw.response).includes(time.slice(11, 16)))
        throw new Error(
          `${at}: "from" and "to" go on a "flagged" entry whose "response" gives them`,
        );
    const [lo, hi] = span({ since, until, ...(from ? { from } : {}), ...(to ? { to } : {}) });
    if (lo >= hi) throw new Error(`${at}: "from" and "to" leave an empty span`);
    if (raw.check !== undefined && typeof raw.check !== "function")
      throw new Error(`${at}: "check" isn't a function`);
    const handling = text("handling", true)!;
    if (!(HANDLING as readonly string[]).includes(handling))
      throw new Error(`${at}: handling ${handling} isn't one of ${HANDLING.join(", ")}`);
    return {
      id,
      source,
      stations,
      since,
      until,
      ...(days ? { days } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      error: text("error", true)!,
      handling: handling as Handling,
      response: text("response", true)!,
      evidence: text("evidence", false),
      reported: day("reported"),
      report: text("report", false),
      ...(rule ? { rule } : {}),
      ...(raw.check ? { check: raw.check as Check } : {}),
    };
  });
  return { errata, retired };
}

/** Whether an entry's `stations` is a rule: plain-English text and a test. */
function isRule(value: unknown): value is StationRule {
  const v = value as Partial<StationRule> | null;
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    typeof v.where === "string" &&
    v.where.trim() !== "" &&
    typeof v.test === "function"
  );
}

/**
 * A source's questions from its `errata.ts`, or an Error saying what's wrong.
 * Read apart from its errata, so a bad question costs only the file's
 * questions, never the errata that change what the store holds.
 */
export function parseQuestions(source: string, data: unknown): Question[] {
  const where = `src/sources/${source}/errata.ts`;
  const file = (data ?? {}) as { questions?: unknown; retired?: unknown };
  if (file.questions === undefined) return [];
  if (!Array.isArray(file.questions)) throw new Error(`${where}: "questions" isn't an array`);
  const retired = Array.isArray(file.retired) ? (file.retired as unknown[]) : [];
  return (file.questions as Record<string, unknown>[]).map((raw, i) => {
    const at = `${where} question #${i + 1}`;
    if (raw === null || typeof raw !== "object") throw new Error(`${at}: isn't an entry`);
    const unknown = Object.keys(raw).filter((k) => !QUESTION_FIELDS.has(k));
    if (unknown.length) throw new Error(`${at}: no field ${unknown.join(", ")}`);
    const { text, day } = reader(raw, at);
    const id = text("id", true)!;
    if (!new RegExp(`^${source}-[a-z0-9-]+$`).test(id))
      throw new Error(`${at}: ID ${id} isn't ${source}-<what>`);
    if (retired.includes(id)) throw new Error(`${at}: ID ${id} is retired`);
    const listed = raw.stations;
    if (
      listed !== "every station" &&
      !(Array.isArray(listed) && listed.every((s) => typeof s === "string"))
    )
      throw new Error(`${at}: "stations" is neither a list nor "every station"`);
    const stations = listed === "every station" ? null : (listed as string[]);
    if (stations && (!stations.length || new Set(stations).size < stations.length))
      throw new Error(`${at}: "stations" is empty or names a station twice`);
    // A question goes to the source's own agency, about its own stations.
    for (const s of stations ?? [])
      if (!s.startsWith(`${source}/`) || !isUrlSafe(s.slice(source.length + 1)))
        throw new Error(`${at}: station ${s} isn't one of ${source}'s`);
    return {
      id,
      source,
      stations,
      question: text("question", true)!,
      why: text("why", true)!,
      meanwhile: text("meanwhile", true)!,
      asked: day("asked"),
      answer: text("answer", false),
    };
  });
}

/**
 * Every source's errata and questions, from each one's `errata.ts`, by source
 * ID, and what is wrong with them: a file whose errata break the rules loses
 * its errata, one whose questions do loses its questions, and an ID two
 * entries share, erratum or question, or one retired anywhere leaves out the
 * later entry, as does an erratum listing a station of a source not in `known`. The registry reads them as it loads, so such a file must cost only
 * its own errata, not every job; the tests and `publish` fail on the problems.
 * A file that doesn't load fails the registry's import, which the type check
 * and the tests catch before it merges.
 */
export function readErrata(
  files: Record<string, unknown>,
  known: string[] = Object.keys(files),
): {
  errata: Erratum[];
  questions: Question[];
  problems: string[];
} {
  const problems: string[] = [];
  const all = Object.entries(files).flatMap(([source, data]) => {
    try {
      return [parseErrata(source, data)];
    } catch (error) {
      problems.push((error as Error).message);
      return [];
    }
  });
  const asks = Object.entries(files).flatMap(([source, data]) => {
    try {
      return parseQuestions(source, data);
    } catch (error) {
      problems.push((error as Error).message);
      return [];
    }
  });
  const retired = new Set(all.flatMap((f) => f.retired));
  const seen = new Set<string>();
  const errata = all
    .flatMap((f) => f.errata)
    .filter((e) => {
      const problem = seen.has(e.id) ? "used twice" : retired.has(e.id) ? "retired" : null;
      if (problem) problems.push(`erratum ID ${e.id} is ${problem}`);
      // A copy's station is checked here, where every source is known: one of no source would flag nothing.
      const stranger = (e.stations ?? []).find(
        (id) => !known.includes(id.slice(0, id.indexOf("/"))),
      );
      if (stranger)
        problems.push(`erratum ${e.id} lists ${stranger}, a station of no registered source`);
      seen.add(e.id);
      return !problem && !stranger;
    });
  const questions = asks.filter((q) => {
    const problem = seen.has(q.id) ? "used twice" : retired.has(q.id) ? "retired" : null;
    if (problem) problems.push(`question ID ${q.id} is ${problem}`);
    seen.add(q.id);
    return !problem;
  });
  return { errata, questions, problems };
}

/**
 * Spans of a station's values its `flagged` errata mark `suspect`: those that
 * name it, or every station, and bound a span, or each run of its `days`. A flagged erratum without a span, such as GESLA's
 * datum jumps, is its adapter's to work out.
 */
export function spans(station: { id: string }, errata: Erratum[]): [number, number][] {
  return errata
    .filter(
      (e) =>
        e.handling === "flagged" &&
        (e.stations === null || e.stations.includes(station.id)) &&
        (e.since !== null || e.until !== null),
    )
    .flatMap((e) => (e.days ? e.days.map(([since, until]) => span({ since, until })) : [span(e)]));
}

/**
 * The source with its errata's spans flagged: added to the spans `suspect`
 * returns, exposed to polling, compaction and analysis as `flaggedSpans`, and marked
 * in the levels `observations` and `recent` fetch, keeping the source's own
 * flag as `source_flag`.
 */
export function withErrata(source: Source, errata: Erratum[]): Source {
  const own = errata.filter((e) => covers(e, source.metadata.id));
  if (!own.some((e) => e.handling === "flagged")) return source;
  const mark = (station: { id: string }, rows: Observation[]): Observation[] => {
    const marked = spans(station, own);
    return rows.map((o) =>
      marked.some(([from, to]) => o.time >= from && o.time < to)
        ? {
            ...o,
            flag: Math.max(o.flag, Flag.suspect) as Flag,
            source_flag: o.source_flag ?? o.flag,
          }
        : o,
    );
  };
  const { suspect, observations, recent } = source;
  return {
    ...source,
    flaggedSpans: (station) => spans(station, own),
    suspect: async (station, record) => {
      let adapter: [number, number][];
      // The adapter judges the values outside the errata spans: an erratic span
      // mustn't move a median the adapter's rule reads, such as GESLA's datum
      // jumps, and flag the sound values around it. The values stay, so a
      // rule that needs the record's ends still sees them.
      const marked = spans(station, own);
      const judged = marked.length
        ? async function* () {
            for await (const rows of record())
              yield rows.map((o) =>
                marked.some(([from, to]) => o.time >= from && o.time < to)
                  ? {
                      ...o,
                      flag: Math.max(o.flag, Flag.suspect) as Flag,
                      source_flag: Math.max(o.source_flag ?? o.flag, Flag.suspect) as Flag,
                    }
                  : o,
              );
          }
        : record;
      try {
        adapter = (await suspect?.(station, judged)) ?? [];
      } catch (error) {
        // The errata spans hold whatever the adapter can't judge.
        if (error instanceof Unjudged)
          throw new Unjudged(error.message, [...error.spans, ...spans(station, own)]);
        throw error;
      }
      return [...adapter, ...spans(station, own)];
    },
    ...(observations && {
      observations: async (station: Station, start: Date, end: Date, file?: BulkFile) =>
        mark(station, await observations(station, start, end, file)),
    }),
    ...(recent && {
      recent: async (stations: Station[], start: Date, end: Date) => {
        const fetched = await recent(stations, start, end);
        return new Map(
          [...fetched].map(([id, rows]) => [id, rows instanceof Error ? rows : mark({ id }, rows)]),
        );
      },
    }),
  };
}

/** `errata.json`: each erratum with a link to the file it's kept in. */
export function published(errata: Erratum[]): object[] {
  // `from` and `to` only narrow what the store flags: the published span is in whole days.
  return errata.map(({ check: _, rule: _rule, from: _from, to: _to, ...e }) => ({
    ...e,
    url: `https://github.com/${REPO}/blob/main/src/sources/${e.source}/errata.ts`,
  }));
}

/** A run of days as a reader says it: its day, or its first and last. */
const dayRange = ([since, until]: [string, string]) =>
  dayAfter(since, 1) === until ? since : `${since} to ${dayAfter(until, -1)}`;

const between = (since: string | null, until: string | null) =>
  since && until
    ? `${since} to before ${until}`
    : since
      ? `from ${since}`
      : until
        ? `before ${until}`
        : "";

/** A draft's head: the agency's name, and the channel in its `metadata.contact`. */
export function addressed(metadata: {
  name: string;
  contact: { email?: string; url?: string };
}): string {
  const { email, url } = metadata.contact;
  return `## ${metadata.name}\n\nTo: ${[email, url].filter(Boolean).join(" or ")}\n`;
}

/** A section of a draft: its non-empty paragraphs. */
export const block = (lines: string[]): string => lines.filter(Boolean).join("\n\n") + "\n";

/**
 * The draft of the message to `source`'s agency (`npm run errata`): its
 * errata not yet reported, then its questions not yet asked, under
 * "Questions", each naming only the source's own stations; null when it has
 * neither. An entry with a `report` or a question with an `answer`, but no
 * date it went, is held back, and `held` says why.
 */
export function draft(
  source: string,
  metadata: { name: string; contact: { email?: string; url?: string } },
  errata: Erratum[],
  questions: Question[],
): { text: string | null; held: string[] } {
  // A `report` or `answer` with no date says why the entry is held back for now.
  const own = errata.filter((e) => e.source === source && !e.reported);
  const asks = questions.filter((q) => q.source === source && !q.asked);
  const due = own.filter((e) => !e.report);
  const ask = asks.filter((q) => !q.answer);
  const held = [
    ...own.filter((e) => e.report).map((e) => `${e.id} held: ${e.report}`),
    ...asks.filter((q) => q.answer).map((q) => `${q.id} held: ${q.answer}`),
  ];
  if (!due.length && !ask.length) return { text: null, held };
  const named = (list: string[]) =>
    list.filter((s) => s.startsWith(`${source}/`)).join(", ") || "none listed";
  const stations = (list: string[] | null, rule?: StationRule) =>
    rule
      ? rule.listed
        ? `${rule.where}: ${named(list ?? [])}`
        : rule.where
      : list === null
        ? "every station"
        : named(list);
  const text = [
    addressed(metadata),
    ...due.map((e) =>
      block([
        `### ${e.id}`,
        e.error,
        `Stations: ${stations(e.stations, e.rule)}${between(e.since, e.until) ? `; values ${between(e.since, e.until)}` : ""}${e.days ? `, only on ${e.days.map(dayRange).join(", ")}` : ""}.`,
        e.evidence ?? "",
        `What we do meanwhile: ${e.response}`,
      ]),
    ),
    ...(ask.length ? ["### Questions\n"] : []),
    ...ask.map((q) =>
      block([
        `#### ${q.id}`,
        q.question,
        `Stations: ${q.stations === null ? "the source as a whole" : stations(q.stations)}.`,
        `What the answer would change: ${q.why}`,
        `What we do meanwhile: ${q.meanwhile}`,
      ]),
    ),
  ].join("\n");
  return { text, held };
}

/** The IDs of the errata that affect a station. */
export function errataOf(station: { id: string; source: string }, errata: Erratum[]): string[] {
  return errata
    .filter((e) => (e.stations ? e.stations.includes(station.id) : e.source === station.source))
    .map((e) => e.id);
}

/** Whether `e` is `source`'s, or lists one of its stations as a copy. */
export function covers(e: Erratum, source: string): boolean {
  return e.source === source || (e.stations ?? []).some((s) => s.startsWith(`${source}/`));
}
