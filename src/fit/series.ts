import { createHash } from "node:crypto";
import { fitVersion } from "@slackwater/engine";
import { errataOf, utcDay, type Erratum } from "../errata.ts";
import { Flag, type Epoch, type SourceMetadata, type StoredStation } from "../schema.ts";
import { exists, listFiles, scanObservationsBetween } from "../store/parquet.ts";
import { seriesPath } from "../store/paths.ts";
import type { YearRow } from "../store/years.ts";
import type { Sample } from "../types.ts";
import { LINES } from "./names.ts";
import { hourOf } from "./scores.ts";

/**
 * The levels a harmonic fit or a tidal datum reads from a station's year
 * files: every datum epoch in the current datum, and only values the source's
 * adapter counts as final. It reads what the store's flags allow. An erratum whose
 * values shouldn't be read is `flagged`, which marks them suspect for every
 * reader; one that is `kept` has evidence for serving its values, so a fit
 * reads them, and records the erratum with what else it read.
 */

/** Why a series can't be read for a fit. The fit's row carries the message. */
export class Unfit extends Error {}

/** A station whose year files are being written: its fit waits, and what the store holds for it stays. */
export class Busy extends Unfit {}

/**
 * Which values a read takes. `final` is what a fit takes: values the source's
 * adapter counts as final. `measured` is every measured value, final or not, which
 * a datum takes, since it needs complete months more than verified ones.
 */
export type Values = "final" | "measured";

/** What a read used, so a fit can be reproduced and a changed input refits it. */
export interface Inputs {
  /** Each year file's version, by `<epoch> <year>`. */
  versions: Record<string, string>;
  /** The station's epochs as they were read. */
  epochs: Pick<Epoch, "id" | "since" | "until" | "to_current" | "state">[];
  source_qc_start: string | null;
  /** For a source that never finalizes, the instant its measured values were read as final before. */
  settled_before: string | null;
  /** The errata touching the station in the years read. */
  errata: Record<string, Pick<Erratum, "handling" | "since" | "until">>;
  /** `inputsDigest` when the fit ran: the fit is due again when it changes. */
  digest: string;
}

export const emptyInputs = (): Inputs => ({
  versions: {},
  epochs: [],
  source_qc_start: null,
  settled_before: null,
  errata: {},
  digest: "",
});

/**
 * The fit's method, counted up whenever a change to `src/fit/` could change a
 * fit's constants or scores in a way the rest of the digest doesn't show, so
 * every stored fit comes due under the new one.
 * The fit's lines, with each line's Rayleigh comparison, are in the digest
 * itself, and need no count. A change in `@slackwater/engine` that can move a
 * fit raises the engine's own `fitVersion`, which the digest also holds.
 */
export const METHOD = 4;

/**
 * A digest of everything a station's fit depends on: its
 * year files up to its final year (`stationFinalYear`), with their versions, the final
 * year where the station has a file that late and its own last year where it
 * doesn't, so a record that has ended isn't fitted again each January, the years
 * after the source's final one that it reads and can't hold out, its epochs
 * and their conversions, where its source's checks start, every erratum that
 * names it with its handling, the source's rule for final values, the
 * candidates with their Rayleigh comparisons, the method's version, and the
 * engine's `fitVersion` (`engineFit`, the installed engine's unless given).
 * Another release of the engine with the same `fitVersion` leaves it alone.
 * A fit records it, and is due again when it changes.
 */
export function inputsDigest(
  station: StoredStation,
  context: Pick<ReadContext, "metadata" | "years" | "errata" | "now"> & {
    finalYear: number | null;
    engineFit?: number;
  },
): string {
  const { metadata, years } = context;
  const own = [...years.values()].filter((r) => r.id === station.id);
  const final =
    context.finalYear === null
      ? null
      : stationFinalYear(station, { ...context, finalYear: context.finalYear }, own);
  const files = own
    .filter((r) => r.year === null || final === null || r.year <= final)
    .map((r) => [r.epoch, r.year, r.version ?? null])
    .sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1]));
  const touching = new Set(errataOf(station, context.errata));
  // Years after the source's final one that the fit reads and can't hold out. The source's year
  // reaching one makes it a year to hold out, which neither the files nor `final` would show.
  const held =
    context.finalYear === null
      ? new Set<number>()
      : ownFinalYears(station, { ...context, finalYear: context.finalYear }, own);
  const unheld = [
    ...new Set(
      own.flatMap((r) =>
        r.year !== null && r.year > context.finalYear! && r.year <= final! && !held.has(r.year)
          ? [r.year]
          : [],
      ),
    ),
  ].sort((a, b) => a - b);
  // A fit reads nothing after the station's last year, wherever the final year has got to.
  const listed = files.flatMap(([, year]) => (year === null ? [] : [Number(year)]));
  const last = listed.length ? Math.max(...listed) : Infinity;
  return createHash("sha256")
    .update(
      JSON.stringify({
        files,
        final: final === null ? null : Math.min(final, last),
        ...(unheld.length ? { unheld } : {}),
        epochs: [...station.epochs]
          .sort((a, b) => a.id - b.id)
          .map(({ id, since, until, to_current, state }) => [id, since, until, to_current, state]),
        source_qc_start: station.source_qc_start ?? null,
        errata: context.errata
          .filter((e) => touching.has(e.id))
          .map((e) => [e.id, e.handling, e.since, e.until])
          .sort(),
        finalizes: metadata.finalizes,
        settles_after_months: metadata.settles_after_months ?? null,
        method: METHOD,
        engine_fit: context.engineFit ?? fitVersion,
        candidates: LINES.map((c) => [c.name, c.doodson, c.comparison ?? null]),
      }),
    )
    .digest("hex")
    .slice(0, 16);
}

/**
 * For a source that never finalizes, the instant its values have settled
 * before: the start of the latest calendar year that began at least
 * `settles_after_months` before `now`, so every year before it ended that
 * long ago. Null for a source that finalizes, which marks its own final
 * values. Throws `Unfit` where the source's revision window isn't known.
 */
export function settledBefore(metadata: SourceMetadata, now: Date): Date | null {
  if (metadata.finalizes) return null;
  const months = metadata.settles_after_months;
  if (months === undefined)
    throw new Unfit(`${metadata.id} never finalizes its values and states no revision window`);
  const year = (y: number) => Date.UTC(y, 0, 1);
  let y = now.getUTCFullYear();
  while (Date.UTC(y, months, 1) > +now) y--;
  return new Date(year(y));
}

/**
 * A source's last whole year of final values, which every one of its gauges'
 * fits reads up to, and a gauge whose own values are final later reads past
 * (`stationFinalYear`). For a source that never
 * finalizes, the year before `settledBefore`. Otherwise the latest year before
 * the current one in which most of its stations with values that year have no
 * preliminary ones the source will still check, over all their epochs: a year
 * that ended by a station's `source_qc_start`, in `qcStarts` by station, is
 * final as it stands. A station marked as being written votes for no year.
 */
export function finalYear(
  metadata: SourceMetadata,
  years: ReadonlyMap<string, YearRow>,
  now: Date,
  qcStarts: ReadonlyMap<string, number> = new Map(),
): number {
  const settled = settledBefore(metadata, now);
  if (settled) return settled.getUTCFullYear() - 1;
  const writing = new Set(
    [...years.values()].filter((r) => r.epoch === null || r.year === null).map((r) => r.id),
  );
  const preliminary = new Map<number, Map<string, boolean>>();
  for (const r of years.values()) {
    if (writing.has(r.id) || r.year === null || !r.flags) continue;
    const stations = preliminary.get(r.year) ?? new Map<string, boolean>();
    const checked = Date.UTC(r.year + 1, 0, 1) > (qcStarts.get(r.id) ?? -Infinity);
    stations.set(
      r.id,
      (stations.get(r.id) ?? false) || (checked && r.flags[Flag.preliminary]! > 0),
    );
    preliminary.set(r.year, stations);
  }
  const final = [...preliminary]
    .filter(([year]) => year < now.getUTCFullYear())
    .filter(([, stations]) => [...stations.values()].filter(Boolean).length * 2 < stations.size)
    .map(([year]) => year);
  if (!final.length) throw new Unfit(`${metadata.id} has no year of final values`);
  return Math.max(...final);
}

/**
 * The years after its source's last year of final values (`finalYear`, given as
 * `context.finalYear`) in which a station's own values are final: years before the current one in
 * which it has a value a final read takes and no preliminary one its source will still check,
 * over all its epochs. As for the source's year, a year that ends after the station's
 * `source_qc_start` is held back by any preliminary value, one from before that date too. A fit can hold out one of these, and no other year after the source's. A
 * source's gauges aren't all checked to the same year, so one's values can be final years after
 * most are. None for a source that never finalizes, which has one year for all its gauges. `rows`
 * are the station's rows of the years file, where the caller holds them.
 */
export function ownFinalYears(
  station: Pick<StoredStation, "id" | "source_qc_start"> & Partial<Pick<StoredStation, "epochs">>,
  context: Pick<ReadContext, "metadata" | "years" | "now"> & { finalYear: number },
  rows: readonly YearRow[] = [...context.years.values()].filter((r) => r.id === station.id),
): Set<number> {
  if (!context.metadata.finalizes) return new Set();
  const qcStart = station.source_qc_start ? Date.parse(station.source_qc_start) : -Infinity;
  /** By year: whether a final read takes any value, and whether the source will still check one. */
  const byYear = new Map<number, { taken: boolean; pending: boolean }>();
  for (const r of rows) {
    if (r.year === null || !r.flags) continue;
    if (r.year <= context.finalYear || r.year >= context.now.getUTCFullYear()) continue;
    const checked = Date.UTC(r.year + 1, 0, 1) > qcStart;
    const preliminary = r.flags[Flag.preliminary]!;
    const state = byYear.get(r.year) ?? { taken: false, pending: false };
    // A read takes the station's own epochs, and leaves out one that can't be converted to the current datum.
    const epoch = station.epochs?.find((e) => e.id === r.epoch);
    const read = station.epochs ? epoch !== undefined && epoch.to_current !== null : true;
    state.taken ||= read && (r.flags[Flag.good]! > 0 || (!checked && preliminary > 0));
    state.pending ||= checked && preliminary > 0;
    byYear.set(r.year, state);
  }
  return new Set([...byYear].filter(([, y]) => y.taken && !y.pending).map(([year]) => year));
}

/**
 * The last year a station's fit reads up to: the source's last year of final values, or the
 * latest later year in which the station's own are final (`ownFinalYears`).
 */
export function stationFinalYear(
  station: Pick<StoredStation, "id" | "source_qc_start"> & Partial<Pick<StoredStation, "epochs">>,
  context: Pick<ReadContext, "metadata" | "years" | "now"> & { finalYear: number },
  rows?: readonly YearRow[],
): number {
  return Math.max(context.finalYear, ...ownFinalYears(station, context, rows));
}

/** The errata that touch `station` from `start` to before `end`. */
export function errataIn(
  errata: Erratum[],
  station: { id: string; source: string },
  period: { start: number; end: number },
): Erratum[] {
  const touching = new Set(errataOf(station, errata));
  return errata.filter(
    (e) =>
      touching.has(e.id) &&
      (e.since === null || utcDay(e.since) < period.end) &&
      (e.until === null || utcDay(e.until) > period.start),
  );
}

/**
 * Whether the store holds the file at `path`. A remote path with no wildcard is read, since a
 * listing of one echoes it back whether or not it exists. A path with a glob character, as a
 * station ID can have, is matched against a listing, which then lists for real, so another
 * station's file doesn't count.
 */
export async function holds(path: string): Promise<boolean> {
  return /[*?[]/.test(path) ? (await listFiles(path)).includes(path) : exists(path);
}

export interface ReadContext {
  store: string;
  metadata: SourceMetadata;
  /** The source's years file, by `<id> <epoch> <year>` (`readYears`). */
  years: ReadonlyMap<string, YearRow>;
  errata: Erratum[];
  now: Date;
  /** Filled with what each read used. */
  inputs: Inputs;
}

const HOUR_MS = 3_600_000;

/**
 * A station's levels from `start` to before `end` (epoch ms), in meters in
 * its current datum, sorted by time: for each UTC hour, the value nearest it
 * among those within half an hour that the read takes, at its own time. A
 * record stamped on the hour is read on the hour, an hour whose value on the
 * hour is missing or flagged takes the value beside it, and a record stamped
 * off the hour is read where it is stamped. The earlier of two values equally
 * near an hour is the one read, and an hour is read only where the period
 * holds it, so a period's last half hour belongs to no hour of it. With `spacing`, in ms, every
 * value instead: a year file's values are read in time order, and each one
 * kept is at least `spacing` after the one kept before it, which thins a
 * finer series and leaves a coarser one whole. Flags decide before any value
 * is chosen for an hour, so a value the read doesn't take never stands in the
 * way of one it does. Each epoch's levels are read
 * inside its span and moved by its `to_current`; an epoch that can't be
 * converted is left out, and a rejected epoch's value for an hour yields to
 * another epoch's for the same hour, as it does with `spacing` to another's
 * at the same time. Throws `Unfit` where the station's year files are being
 * written (`Busy`) and, for `final` values of a source that never finalizes, where the period
 * ends after its values have settled. Throws an ordinary error where a year
 * file the years file counts is missing, so no fit records a file it didn't read.
 */
export async function readSeries(
  station: StoredStation,
  period: { start: number; end: number },
  values: Values,
  context: ReadContext,
  spacing?: number,
): Promise<Sample[]> {
  const { store, metadata, years, inputs } = context;
  const settled = values === "final" ? settledBefore(metadata, context.now) : null;
  if (settled && period.end > +settled)
    throw new Unfit(
      `${station.id}: values from ${settled.toISOString().slice(0, 10)} haven't settled`,
    );
  if (years.has(`${station.id} null null`))
    throw new Busy(`${station.id}: its year files are being written`);

  // Only errata in years the station has a file for: one that names every
  // station of a source says nothing about a gauge with no values in its span.
  const held = [...years.values()]
    .filter((r) => r.id === station.id && r.year !== null)
    .map((r) => ({ start: Date.UTC(r.year!, 0, 1), end: Date.UTC(r.year! + 1, 0, 1) }));
  const touching = errataIn(context.errata, station, period).filter((e) =>
    held.some(
      (y) =>
        y.start < period.end &&
        y.end > period.start &&
        (e.since === null || utcDay(e.since) < y.end) &&
        (e.until === null || utcDay(e.until) > y.start),
    ),
  );

  const qcStart = station.source_qc_start ? Date.parse(station.source_qc_start) : null;
  const takes = (flag: Flag, time: number) =>
    flag === Flag.good
      ? true
      : flag !== Flag.preliminary
        ? false
        : values === "measured" || settled !== null || (qcStart !== null && time < qcStart);

  // In id order, so a rejected epoch yields to the one before it.
  const epochs = [...station.epochs].sort((a, b) => a.id - b.id);
  const byTime = new Map<number, number>();
  /** The value held for each hour of an hourly read: its time, its level, how far it is from the hour, and its epoch. */
  const byHour = new Map<
    number,
    { time: number; level: number; distance: number; epoch: number; rejected: boolean }
  >();
  for (const epoch of epochs) {
    if (epoch.to_current === null) continue;
    const start = Math.max(period.start, epoch.since ? Date.parse(epoch.since) : -Infinity);
    const end = Math.min(period.end, epoch.until ? Date.parse(epoch.until) : Infinity);
    if (!(start < end)) continue;
    const rejected = epoch.state === "rejected";
    const last = new Date(end - 1).getUTCFullYear();
    for (let year = new Date(start).getUTCFullYear(); year <= last; year++) {
      // A year the years file doesn't count has no values.
      const version = years.get(`${station.id} ${epoch.id} ${year}`)?.version;
      if (version === undefined) continue;
      inputs.versions[`${epoch.id} ${year}`] = version;
      const path = seriesPath(store, "levels", station.source, station.source_id, year, epoch.id);
      let last = -Infinity;
      // The file's values are visited without making rows of them, since a read keeps a fraction of a finer series.
      const count = await scanObservationsBetween(path, start, end, (time, level, flag) => {
        if (!takes(flag, time) || !Number.isFinite(level)) return;
        // Levels are stored as 32-bit floats; round off the widening noise below 0.1 mm.
        const moved = Math.round((level + epoch.to_current!) * 1e4) / 1e4;
        if (spacing !== undefined) {
          if (time - last < spacing) return;
          last = time;
          if (rejected && byTime.has(time)) return;
          byTime.set(time, moved);
          return;
        }
        const hour = hourOf(time);
        // An hour belongs to the period that holds it, and its value comes from inside the period.
        if (hour * HOUR_MS < period.start || hour * HOUR_MS >= period.end) return;
        const distance = Math.abs(time - hour * HOUR_MS);
        const held = byHour.get(hour);
        if (held) {
          // A rejected epoch's value yields to any other epoch's. Between two of one standing the
          // nearer is read: the earlier of two equally near, and the later epoch's of two at one
          // time.
          if (held.rejected !== rejected ? rejected : distance > held.distance) return;
          if (held.rejected === rejected && distance === held.distance && held.time !== time)
            return;
        }
        byHour.set(hour, { time, level: moved, distance, epoch: epoch.id, rejected });
      });
      // A missing file reads as no rows, as an empty one does.
      if (!count && !(await holds(path)))
        throw new Error(`${station.id}: ${path} is in the years file and missing from the store`);
    }
  }

  const used = epochs.map(({ id, since, until, to_current, state }) => ({
    id,
    since,
    until,
    to_current,
    state,
  }));
  inputs.epochs = used;
  inputs.source_qc_start = station.source_qc_start ?? null;
  if (settled) inputs.settled_before = settled.toISOString();
  for (const { id, handling, since, until } of touching)
    inputs.errata[id] = { handling, since, until };
  const samples: Sample[] = [];
  for (const [time, level] of byTime) samples.push({ time, level });
  for (const { time, level } of byHour.values()) samples.push({ time, level });
  return samples.sort((a, b) => a.time - b.time);
}
