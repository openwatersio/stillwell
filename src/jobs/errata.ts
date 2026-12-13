import { createHash } from "node:crypto";
import {
  covers,
  dayAfter,
  errataOf,
  FIRST_YEAR,
  idsOf,
  published,
  publishedMembers,
  spans,
  utcDay,
  type Erratum,
  type StoreReader,
} from "../errata.ts";
import { Flag } from "../schema.ts";

/**
 * The Apply errata workflow's plan and record (docs/contributing/operations.md#errata):
 * which `flagged` errata spans each source's stored flags were last worked out
 * against, kept in the store as `<source>/.state/applied.json`, and the requalify
 * that brings them to what the code says.
 */

/** A `flagged` erratum's span, as one source's stations carry it. */
export interface Spec {
  id: string;
  /** The source's stations it names; null for every station of the erratum's own source. */
  stations: string[] | null;
  since: string | null;
  until: string | null;
  days?: [string, string][];
  from?: string;
  to?: string;
}

/** Changed flags outside the work's spans in one station-year. */
export interface StationYear {
  station: string;
  year: number;
  raised: number;
  cleared: number;
}

/**
 * What holds a source: changes outside the spans over the limit, a release check
 * or an erratum's check that failed, or a dry run or requalify that failed for a
 * reason other than a read. `accept` lets the first two through.
 */
export type HoldKind = "outside" | "release" | "check" | "failed";

/** Why a source's errata aren't applied, and the specs they were tried with. */
export interface Held {
  kind: HoldKind;
  reason: string;
  /** `hashOf` the plan tried; another is tried again on its own. */
  specs: string;
  time: string;
  report: string[];
  /** Set by `accept`: the next run lets these specs through the check that held them, once. */
  accepted?: boolean;
}

/** `<source>/.state/applied.json`. */
export interface Applied {
  source: string;
  /** Previous spans retained for audits and recovery, outside the active specs. */
  released?: Spec[];
  errata: Spec[];
  /**
   * Specs a run may have applied or removed, saved before the first write.
   * An attempted removal keeps the old span pending even if the code reverts
   * to that same spec. Only verification clears it.
   */
  pending: (Spec & { retired?: true })[];
  /** `publishedHash` of the source's errata as `stations.parquet` and `errata.json` were last published with them. */
  published: string;
  time: string;
  outside: StationYear[];
  held: Held | null;
}

/** The most values one station-year may change outside the spans before a source is held. */
export const OUTSIDE_LIMIT = 100;

export { FIRST_YEAR };

/** JSON with object keys sorted, so two equal values read the same. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

const sha = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

/**
 * JSON that keeps an open end's `Infinity` and `-Infinity`, which `JSON.stringify`
 * writes as null, for the plan and outcome files the workflow's jobs hand on.
 */
export function toJson(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v === Infinity ? "Infinity" : v === -Infinity ? "-Infinity" : v,
  );
}

export function fromJson<T>(text: string): T {
  return JSON.parse(text, (_, v: unknown) =>
    v === "Infinity" ? Infinity : v === "-Infinity" ? -Infinity : v,
  ) as T;
}

/** Error text as the public record keeps it: a URL, such as the store's endpoint in a read error, left out. */
export const clean = (text: string) => text.replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, "<url>");

/**
 * The spans of `flagged` errata on `source`'s stations: each that names one of
 * them, whatever source's file it's in, with only those stations, and each of
 * the source's own that names every station.
 */
export function specsOf(source: string, errata: Erratum[]): Spec[] {
  return errata
    .filter((e) => e.handling === "flagged" && (e.since !== null || e.until !== null))
    .flatMap((e) => {
      const stations =
        e.stations === null
          ? e.source === source
            ? null
            : undefined
          : e.stations.filter((s) => s.startsWith(`${source}/`)).sort();
      if (stations === undefined || stations?.length === 0) return [];
      return [
        {
          id: e.id,
          stations,
          since: e.since,
          until: e.until,
          ...(e.days ? { days: e.days } : {}),
          ...(e.from ? { from: e.from } : {}),
          ...(e.to ? { to: e.to } : {}),
        },
      ];
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** A digest of the errata `publish` lists for `source`'s stations, so a change to any of their text is publishing work. */
export function publishedHash(source: string, errata: Erratum[]): string {
  return sha(
    published(errata.filter((e) => covers(e, source))).sort((a, b) =>
      (a as Erratum).id < (b as Erratum).id ? -1 : 1,
    ),
  );
}

/** What a hold is tried with: the specs and the published errata. */
export const hashOf = (specs: Spec[], published: string) => sha({ specs, published });

/**
 * One erratum's change on a source: new (`old` empty), retired (`new` null) or
 * edited. `old` holds what the record applied and every spec a run tried since.
 */
export interface Work {
  id: string;
  old: Spec[];
  new: Spec | null;
}

/**
 * Every difference between what the store's flags may hold, the record's
 * applied and pending specs, and what the code says, either way.
 */
export function workOf(applied: Spec[], pending: Applied["pending"], specs: Spec[]): Work[] {
  const now = new Map(specs.map((s) => [s.id, s]));
  const prior = [...applied, ...pending.map(({ retired: _, ...spec }) => spec)];
  const ids = new Set([...prior, ...specs].map((s) => s.id));
  return [...ids].sort().flatMap((id) => {
    const old = [...new Map(prior.filter((s) => s.id === id).map((s) => [sha(s), s])).values()];
    const next = now.get(id) ?? null;
    // Even a pending spec identical to the applied one may have had its flags cleared.
    const done =
      sha(applied.find((s) => s.id === id) ?? null) === sha(next) &&
      !pending.some((s) => s.id === id);
    return done ? [] : [{ id, old, new: next }];
  });
}

/** A spec's `[from, to)` times in ms, as the registry flags them. */
export function specSpans(spec: Spec): [number, number][] {
  return spans({ id: "" }, [{ ...spec, stations: null, handling: "flagged" } as Erratum]);
}

const yearOf = (day: string) => Number(day.slice(0, 4));

/** The years a spec's runs reach: an open start from `FIRST_YEAR` or an earlier inventoried file, an open end through `thisYear`. */
function yearsOf(spec: Spec, thisYear: number, first = FIRST_YEAR): number[] {
  const out: number[] = [];
  for (const [since, until] of spec.days ?? [[spec.since, spec.until]]) {
    const start = since ? yearOf(since) : first;
    const end = until ? yearOf(dayAfter(until, -1)) + 1 : thisYear + 1;
    for (let y = start; y < end; y++) out.push(y);
  }
  return out;
}

/** Whole years as `[start, end)` runs. */
export function ranges(years: Iterable<number>): [number, number][] {
  const out: [number, number][] = [];
  for (const y of [...new Set(years)].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && last[1] === y) last[1] = y + 1;
    else out.push([y, y + 1]);
  }
  return out;
}

/** A station's part of the work: the years to requalify and the spans, old and new, its changes count inside. */
export interface Reach {
  id: string;
  ranges: [number, number][];
  spans: [number, number][];
}

const reaches = (spec: Spec | null, station: string) =>
  !!spec && (spec.stations === null || spec.stations.includes(station));

const specsIn = (w: Work) => [...w.old, ...(w.new ? [w.new] : [])];

/**
 * Each station the work reaches, with the years of the union of its old and
 * new spans. `listed` is the source's list: a spec naming every station
 * reaches each, and a named station the list doesn't hold has no files to
 * requalify, so it's left out and returned in `unlisted`.
 */
export function reachOf(
  work: Work[],
  listed: string[],
  thisYear: number,
  first: ReadonlyMap<string, number> = new Map(),
): { stations: Reach[]; unlisted: string[] } {
  const named = new Set(work.flatMap((w) => specsIn(w).flatMap((s) => s.stations ?? [])));
  const every = work.some((w) => specsIn(w).some((s) => s.stations === null));
  const known = new Set(listed);
  const ids = every ? listed : [...named].filter((s) => known.has(s));
  const stations = [...ids].sort().map((id) => {
    const specs = work.flatMap((w) => specsIn(w).filter((s) => reaches(s, id)));
    return {
      id,
      ranges: ranges(specs.flatMap((s) => yearsOf(s, thisYear, first.get(id)))),
      spans: specs.flatMap(specSpans),
    };
  });
  return {
    stations: stations.filter((s) => s.ranges.length),
    unlisted: [...named].filter((s) => !known.has(s)).sort(),
  };
}

/** One source's plan. */
export interface SourcePlan {
  source: string;
  specs: Spec[];
  published: string;
  hash: string;
  work: Work[];
  /** Why it waits, when it does. */
  skipped: string | null;
  /** The check a maintainer accepted, which lets the source through it once. */
  accepted: "outside" | "release" | null;
}

/**
 * What a source needs, or null when its record matches the code and nothing is
 * pending. It waits while a migration not yet done touches it (`unfinished`),
 * or while it's held with the specs it has now.
 */
export function planSource(
  source: string,
  record: Applied | null,
  errata: Erratum[],
  unfinished: Map<string, string>,
): SourcePlan | null {
  const specs = specsOf(source, errata);
  const pub = publishedHash(source, errata);
  const hash = hashOf(specs, pub);
  const work = workOf(record?.errata ?? [], record?.pending ?? [], specs);
  if (!work.length && pub === record?.published) return null;
  const migration = unfinished.get(source);
  const held = record?.held?.specs === hash ? record.held : null;
  const skipped = migration
    ? `waits for migration ${migration}`
    : held && !held.accepted
      ? `held: ${held.reason}`
      : null;
  return {
    source,
    specs,
    published: pub,
    hash,
    work,
    skipped,
    accepted:
      held?.accepted && (held.kind === "outside" || held.kind === "release") ? held.kind : null,
  };
}

/** The station-years whose changes outside the spans hold the source. */
export function overLimit(outside: StationYear[]): StationYear[] {
  return outside.filter((o) => o.raised + o.cleared > OUTSIDE_LIMIT);
}

export function describe(o: StationYear): string {
  return `${o.station} ${o.year}: ${o.raised} raised, ${o.cleared} cleared outside the spans`;
}

const empty = (source: string, now: Date): Applied => ({
  source,
  errata: [],
  pending: [],
  published: "",
  time: now.toISOString(),
  outside: [],
  held: null,
});

const bySpec = (list: Spec[]) =>
  [...new Map(list.map((s) => [sha(s), s])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));

/** A retirement has no new spec, so record the spans it may clear. */
export function withPending(record: Applied | null, plan: SourcePlan, now = new Date()): Applied {
  const base = record ?? empty(plan.source, now);
  return {
    ...base,
    pending: bySpec([
      ...(base.pending ?? []),
      // Older planners compare a pending spec with the applied one by hash.
      // Keep a removal distinct so a code rollback still restores its flags.
      ...plan.work.flatMap((w) => (w.new ? [w.new] : w.old.map((s) => ({ ...s, retired: true })))),
    ]),
  };
}

/** The record of a source with nothing left to do: nothing pending, and no hold. */
export function settled(record: Applied): Applied {
  return { ...record, pending: [], held: null };
}

/**
 * The record once the plan is applied and verified. An erratum whose check
 * still waits for another source (`waiting`) keeps what the record had, and
 * its tried specs stay pending, so a later run applies and checks it again.
 */
export function verified(
  record: Applied | null,
  plan: SourcePlan,
  outside: StationYear[],
  waiting = new Set<string>(),
  now = new Date(),
): Applied {
  const released = bySpec([
    ...(record?.released ?? []),
    ...plan.work.flatMap((w) =>
      waiting.has(w.id) ? [] : w.old.filter((s) => sha(s) !== sha(w.new)),
    ),
  ]);
  return {
    source: plan.source,
    ...(released.length ? { released } : {}),
    errata: bySpec([
      ...plan.specs.filter((s) => !waiting.has(s.id)),
      ...(record?.errata ?? []).filter((s) => waiting.has(s.id)),
    ]),
    pending: (record?.pending ?? []).filter((s) => waiting.has(s.id)),
    published: plan.published,
    time: now.toISOString(),
    outside,
    held: null,
  };
}

/** The record with the source held, keeping what it last applied and what's pending. */
export function hold(
  record: Applied | null,
  plan: SourcePlan,
  kind: HoldKind,
  reason: string,
  report: string[],
  now = new Date(),
): Applied {
  return {
    ...(record ?? empty(plan.source, now)),
    held: {
      kind,
      reason: clean(reason),
      specs: plan.hash,
      time: now.toISOString(),
      report: report.map(clean),
    },
  };
}

/** `[from, to)` times in `a` and not in `b`. */
export function subtract(a: [number, number][], b: [number, number][]): [number, number][] {
  let out = a.filter(([from, to]) => from < to);
  for (const [lo, hi] of b)
    out = out.flatMap(([from, to]): [number, number][] =>
      hi <= from || lo >= to
        ? [[from, to]]
        : [
            ...(from < lo ? [[from, lo] as [number, number]] : []),
            ...(hi < to ? [[hi, to] as [number, number]] : []),
          ],
    );
  return out;
}

/**
 * The times at `station` that the old specs flagged and nothing flags now: an
 * erratum's old spans less its new one, less every span the code's errata flag
 * at the station, less the spans its adapter flags itself (`adapter`), such as
 * GESLA's datum jumps.
 */
export function releasedSpans(
  work: Work[],
  station: string,
  errata: Erratum[],
  adapter: [number, number][] = [],
): [number, number][] {
  const source = station.slice(0, station.indexOf("/"));
  const old = work.flatMap((w) => w.old.filter((s) => reaches(s, station)).flatMap(specSpans));
  const now = [
    ...work.flatMap((w) => (reaches(w.new, station) ? specSpans(w.new!) : [])),
    // As the registry flags them: another source's errata only where they name this station.
    ...spans(
      { id: station },
      errata.filter((e) => covers(e, source)),
    ),
    ...adapter,
  ];
  return subtract(old, now);
}

const DAY_MS = 86_400_000;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

/**
 * Throws unless the values in `released` read back unflagged: of those with a
 * source flag better than suspect, no more than one in ten each station-day is
 * still suspect, since QC flags a few on its own. A value with no source flag
 * isn't counted, since whether its flag is the source's isn't known. An open
 * start reads from the lower bound in `first`, an open end through today. Returns the
 * station-days counted.
 */
export async function checkReleased(
  store: StoreReader,
  station: string,
  released: [number, number][],
  first: number,
  now = Date.now(),
): Promise<number> {
  let days = 0;
  for (const [lo, hi] of released) {
    const from = lo === -Infinity ? Date.UTC(first, 0, 1) : lo;
    const to = Math.min(hi, utcDay(dayOf(now)) + DAY_MS);
    // A year at a time, so a long span reads each file once.
    for (
      let y = new Date(from).getUTCFullYear();
      from < to && y <= new Date(to - 1).getUTCFullYear();
      y++
    ) {
      const since = Math.max(utcDay(dayOf(from)), Date.UTC(y, 0, 1));
      const until = Math.min(utcDay(dayOf(to - 1)) + DAY_MS, Date.UTC(y + 1, 0, 1));
      const rows = (await store.levels(station, dayOf(since), dayOf(until))).filter(
        (o) =>
          o.time >= from &&
          o.time < to &&
          o.source_flag !== undefined &&
          o.source_flag < Flag.suspect,
      );
      for (const [day, list] of Map.groupBy(rows, (o) => dayOf(o.time))) {
        days++;
        const stuck = list.filter((o) => o.flag >= Flag.suspect).length;
        if (stuck > list.length / 10)
          throw new Error(
            `${stuck} of ${station}'s ${list.length} levels on ${day}, which no erratum flags now, are still suspect`,
          );
      }
    }
  }
  return days;
}

/**
 * What `errata.json` and `stations.parquet` don't hold as the code would
 * publish them for `source`: the errata that cover it, each with only the
 * source's stations, since another source's copies are listed only once it has
 * a list, and each of its stations' `errata`. An erratum given by a rule is
 * judged at the stations `stations.parquet` lists it at, since the lists the
 * rule read may have changed since the publish.
 */
export function unpublished(
  errataRows: object[],
  stationRows: Record<string, unknown>[],
  source: string,
  code: Erratum[],
): string[] {
  const errata = publishedMembers(code, stationRows);
  const own = (rows: object[]) =>
    new Map(
      (rows as Erratum[])
        .filter((e) => covers(e, source))
        .map((e) => [
          e.id,
          // The file is written through DuckDB, which gives every entry each field any has, as null where it has none.
          sha(
            Object.fromEntries(
              Object.entries({
                ...e,
                stations: e.stations && e.stations.filter((s) => s.startsWith(`${source}/`)),
              }).filter(([, v]) => v !== null && v !== undefined),
            ),
          ),
        ]),
    );
  const [has, should] = [own(errataRows), own(published(errata.filter((e) => covers(e, source))))];
  const out = [...new Set([...has.keys(), ...should.keys()])]
    .filter((id) => has.get(id) !== should.get(id))
    .sort()
    .map(
      (id) =>
        `errata.json ${has.has(id) ? (should.has(id) ? "differs on" : "still lists") : "lacks"} ${id}`,
    );
  return [...out, ...misListed(stationRows, source, errata).map((m) => `stations.parquet: ${m}`)];
}

/**
 * The stations of `source` whose `errata` in `stations.parquet` aren't the
 * errata the code lists at them, each with what it has and what it should.
 */
export function misListed(
  rows: Record<string, unknown>[],
  source: string,
  errata: Erratum[],
): string[] {
  return rows
    .filter((r) => r.source === source)
    .flatMap((r) => {
      const has = idsOf(r.errata).sort();
      const should = errataOf({ id: String(r.id), source }, errata).sort();
      return sha(has) === sha(should)
        ? []
        : [`${String(r.id)} lists ${has.join(", ") || "none"}, not ${should.join(", ") || "none"}`];
    });
}
