import { createHash } from "node:crypto";
import {
  covers,
  dayAfter,
  errataOf,
  published,
  spans,
  utcDay,
  type Erratum,
  type StoreReader,
} from "../errata.ts";
import { Flag } from "../schema.ts";

/**
 * The Apply errata workflow's plan and record (docs/contributing/operations.md#errata):
 * which `flagged` errata spans each source's stored flags were last worked out
 * against, kept in the store as `applied/<source>.json`, and the requalify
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

/** Why a source's errata aren't applied, and the specs they were tried with. */
export interface Held {
  reason: string;
  /** `hashOf` the plan tried; another is tried again on its own. */
  specs: string;
  time: string;
  report: string[];
  /** Set by `accept`: the next run applies these specs whatever changes outside them. */
  accepted?: boolean;
}

/** `applied/<source>.json`. */
export interface Applied {
  source: string;
  errata: Spec[];
  /** `publishedHash` of the source's errata as `stations.parquet` and `errata.json` were last published with them. */
  published: string;
  time: string;
  outside: StationYear[];
  held: Held | null;
}

/** The most values one station-year may change outside the spans before a source is held. */
export const OUTSIDE_LIMIT = 100;

/** Where an open start reaches back to: requalify reads only the years a station has files for. */
export const FIRST_YEAR = 1700;

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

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

/** One erratum's change on a source: new (`old` null), retired (`new` null) or edited. */
export interface Work {
  id: string;
  old: Spec | null;
  new: Spec | null;
}

/** Every difference between what the record applied and what the code says, either way. */
export function workOf(applied: Spec[], specs: Spec[]): Work[] {
  const old = new Map(applied.map((s) => [s.id, s]));
  const now = new Map(specs.map((s) => [s.id, s]));
  return [...new Set([...old.keys(), ...now.keys()])]
    .sort()
    .filter((id) => sha(old.get(id) ?? null) !== sha(now.get(id) ?? null))
    .map((id) => ({ id, old: old.get(id) ?? null, new: now.get(id) ?? null }));
}

/** A spec's `[from, to)` times in ms, as the registry flags them. */
export function specSpans(spec: Spec): [number, number][] {
  return spans({ id: "" }, [{ ...spec, stations: null, handling: "flagged" } as Erratum]);
}

const yearOf = (day: string) => Number(day.slice(0, 4));

/** The years a spec's runs reach: an open start from `FIRST_YEAR`, an open end through `thisYear`. */
function yearsOf(spec: Spec, thisYear: number): number[] {
  const out: number[] = [];
  for (const [since, until] of spec.days ?? [[spec.since, spec.until]]) {
    const start = since ? yearOf(since) : FIRST_YEAR;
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
): { stations: Reach[]; unlisted: string[] } {
  const named = new Set(
    work.flatMap((w) => [...(w.old?.stations ?? []), ...(w.new?.stations ?? [])]),
  );
  const every = work.some((w) => w.old?.stations === null || w.new?.stations === null);
  const known = new Set(listed);
  const ids = every ? listed : [...named].filter((s) => known.has(s));
  const stations = [...ids].sort().map((id) => {
    const specs = work.flatMap((w) => [w.old, w.new].filter((s) => reaches(s, id))) as Spec[];
    return {
      id,
      ranges: ranges(specs.flatMap((s) => yearsOf(s, thisYear))),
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
  /** Whether a held source runs because a maintainer accepted its changes outside the spans. */
  accepted: boolean;
}

/**
 * What a source needs, or null when its record matches the code. It waits
 * while a migration not yet done touches it (`unfinished`), or while it's held
 * with the specs it has now.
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
  const work = workOf(record?.errata ?? [], specs);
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
    accepted: !!held?.accepted,
  };
}

/** The station-years whose changes outside the spans hold the source. */
export function overLimit(outside: StationYear[]): StationYear[] {
  return outside.filter((o) => o.raised + o.cleared > OUTSIDE_LIMIT);
}

export function describe(o: StationYear): string {
  return `${o.station} ${o.year}: ${o.raised} raised, ${o.cleared} cleared outside the spans`;
}

/** The record once the plan is applied and verified. */
export function verified(plan: SourcePlan, outside: StationYear[], now = new Date()): Applied {
  return {
    source: plan.source,
    errata: plan.specs,
    published: plan.published,
    time: now.toISOString(),
    outside,
    held: null,
  };
}

/** The record with the source held, keeping what it last applied. */
export function hold(
  record: Applied | null,
  plan: SourcePlan,
  reason: string,
  report: string[],
  now = new Date(),
): Applied {
  return {
    ...(record ?? {
      source: plan.source,
      errata: [],
      published: "",
      time: now.toISOString(),
      outside: [],
    }),
    held: { reason, specs: plan.hash, time: now.toISOString(), report },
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
 * The times at `station` that the old specs flagged and nothing in the code
 * flags now: an erratum's old span less its new one, less every span the code's
 * errata flag at the station.
 */
export function releasedSpans(
  work: Work[],
  station: string,
  errata: Erratum[],
): [number, number][] {
  const old = work.flatMap((w) => (reaches(w.old, station) ? specSpans(w.old!) : []));
  const now = [
    ...work.flatMap((w) => (reaches(w.new, station) ? specSpans(w.new!) : [])),
    ...spans({ id: station }, errata),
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
 * end reads from the station's first year in `first` to today. Returns the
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
    const from = Math.max(lo, Date.UTC(first, 0, 1));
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
 * The stations of `source` whose `errata` in `stations.parquet` aren't the
 * errata the code lists at them, each with what it has and what it should.
 */
export function misListed(
  rows: Record<string, unknown>[],
  source: string,
  errata: Erratum[],
): string[] {
  const ids = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.map(String)
      : v && typeof v === "object" && "items" in v
        ? (v.items as unknown[]).map(String)
        : [];
  return rows
    .filter((r) => r.source === source)
    .flatMap((r) => {
      const has = ids(r.errata).sort();
      const should = errataOf({ id: String(r.id), source }, errata).sort();
      return sha(has) === sha(should)
        ? []
        : [`${String(r.id)} lists ${has.join(", ") || "none"}, not ${should.join(", ") || "none"}`];
    });
}
