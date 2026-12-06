import { currentEpoch } from "../epochs.ts";
import type { Erratum } from "../errata.ts";
import type { Source, StoredStation } from "../schema.ts";
import { pool } from "../store/recent.ts";
import { readYears } from "../store/years.ts";
import {
  datumsDue,
  datumsVersion,
  readFitDatums,
  readCurrentEpochs,
  reduceDatums,
  writeFitDatums,
  type FitDatums,
} from "./datums.ts";
import type { Fit, FittedCandidate } from "./fit.ts";
import { Busy } from "./series.ts";
import { readConstituents, readFits } from "./store.ts";
import { datumsInWorker, workerCount } from "./workers.ts";

/**
 * A source's tidal datums in the store: `<source>/datums.parquet`, a row
 * per station with constants. `datumsSource` reduces the stations whose
 * datums are due, after `fitSource` has written the fits they come from.
 */

/** A fit's constants from its candidate rows, in their order. */
export const constantsOf = (
  rows: readonly {
    version: string;
    kept: boolean;
    name: string;
    amplitude_m: number | null;
    phase_deg: number | null;
  }[],
  version: string,
) =>
  rows
    .filter(
      (r) => r.version === version && r.kept && r.amplitude_m !== null && r.phase_deg !== null,
    )
    .map((r) => ({ name: r.name, amplitude: r.amplitude_m!, phase: r.phase_deg! }));

export interface DatumsReport {
  /** Stations whose datums were reduced in this run. */
  reduced: string[];
  /** Of those, the ones with no observed datums, with why. */
  none: { id: string; reason: string }[];
  /** Stations whose reduction threw, with the error. */
  failed: string[];
  /** Stations whose year files are being written, left as they were for the next run. */
  waiting: string[];
  /** Stations whose epochs changed after their fit, as when a refit failed, left as they were for the next fit. */
  stale: string[];
  /** Stations whose stored datums are current. */
  current: number;
  /** Stations due that a run with `until` didn't start, left due for the next run. */
  left: number;
}

/**
 * The least share of the held-out year's tidal-band variance a fit's constants
 * must explain (`variance_explained`) for its LAT to test a chart datum. Half:
 * constants that explain less predict a lowest tide nobody can lean on.
 */
export const SOUND_VARIANCE = 0.5;

/**
 * Each station's lowest astronomical tide from its own fit, as an offset in
 * `datums`' sense (meters to add to a level to refer it to LAT), for
 * `withDatums` to test a fixed chart surface against where `datums` has no
 * LAT. A fit counts only where it is sound: the station's levels carry a tide
 * (`tidal`), the constants explain at least `SOUND_VARIANCE` of the held-out
 * year's tidal band, the datums row belongs to the station's fit, and the fit
 * read the station's epochs as they are now, so the row's heights are above
 * the zero of its current epoch. A file that can't be read throws.
 */
export async function fittedLats(
  store: string,
  source: string,
  stations: readonly StoredStation[],
): Promise<Map<string, number>> {
  const rows = await readFitDatums(store, source);
  if (!rows.size) return new Map();
  const fits = await readFits(store, source);
  const lats = new Map<string, number>();
  for (const station of stations) {
    const [row, fit] = [rows.get(station.id), fits.get(station.id)];
    const lat = row?.predicted?.LAT;
    if (
      lat === undefined ||
      !fit ||
      station.tidal !== true ||
      !((fit.variance_explained ?? -Infinity) >= SOUND_VARIANCE) ||
      row!.version !== fit.version ||
      row!.fitted !== fit.fitted ||
      row!.datum !== station.datum ||
      row!.epoch !== currentEpoch(station.epochs).id ||
      !readCurrentEpochs(station, fit)
    )
      continue;
    lats.set(station.id, Math.round(-lat * 1e4) / 1e4 + 0);
  }
  return lats;
}

/** How many stations are reduced between writes, so a run that stops loses at most these. */
const BATCH = 25;

/**
 * Reduce the datums of `source`'s stations that are due (`datumsDue`), or of
 * every station with constants with `all`, from the fits in the store, and
 * write the file after each batch. A row whose fit is gone or has another
 * `version` or `fitted` leaves the file, so no row describes a fit that isn't
 * the station's. A reduction that throws leaves the station without a row and
 * is reported. A station whose year files are being written, or whose epochs
 * changed after its fit, keeps any row it has for that fit. With `until`, it
 * starts no batch after that time and reports how many stations are left.
 */
export async function datumsSource(
  store: string,
  source: Source,
  stations: StoredStation[],
  options: {
    now: Date;
    errata: Erratum[];
    all?: boolean;
    /** Only these stations, by `id`; none of them when empty. */
    only?: string[];
    concurrency?: number;
    /** When to stop starting batches, in milliseconds since the epoch. */
    until?: number;
    /**
     * Stations the run has just fitted, by `id`, which are reduced first and whatever `until`
     * says. Their fit put their rows out of date, and a save drops such a row, so a run that left
     * them for the next would publish them without datums until then. Datums are seconds a station.
     */
    fitted?: string[];
    /** The clock `until` is read against. */
    clock?: () => number;
    /** Reduces one station: on a worker thread, unless a caller gives another way. */
    reduce?: typeof reduceDatums;
    log?: (line: string) => void;
  },
): Promise<DatumsReport> {
  const { metadata } = source;
  const years = await readYears(store, metadata.id);
  if (!years)
    throw new Error(
      `${metadata.id} has no inventory; run \`ingest inventory ${metadata.id}\` first`,
    );
  const pkg = datumsVersion();
  // A list that comes back empty would take every station's rows with it.
  if (!stations.length) throw new Error(`${metadata.id} lists no stations to reduce datums for`);
  const report: DatumsReport = {
    reduced: [],
    none: [],
    failed: [],
    waiting: [],
    stale: [],
    current: 0,
    left: 0,
  };
  const listed = new Set(stations.map((s) => s.id));
  const fits = await readFits(store, metadata.id);
  const before = await readFitDatums(store, metadata.id);
  const current = (id: string, row: FitDatums) => {
    const fit = fits.get(id);
    return listed.has(id) && fit?.version === row.version && fit.fitted === row.fitted;
  };
  const rows = new Map([...before].filter(([id, row]) => current(id, row)));
  const changed = rows.size !== before.size;

  const writing = new Set(
    [...years.values()].filter((r) => r.epoch === null || r.year === null).map((r) => r.id),
  );
  const todo: { station: StoredStation; fit: Fit }[] = [];
  for (const station of stations) {
    if (options.only && !options.only.includes(station.id)) continue;
    const fit = fits.get(station.id);
    if (!fit?.version) continue;
    if (!options.all && !datumsDue(fit, rows.get(station.id), pkg)) {
      report.current++;
      continue;
    }
    if (writing.has(station.id)) {
      report.waiting.push(station.id);
      continue;
    }
    // Here rather than in the worker, which sends back only `Busy` as itself.
    if (!readCurrentEpochs(station, fit)) {
      report.stale.push(station.id);
      continue;
    }
    todo.push({ station, fit });
  }
  // The run's own fits first, then the others without a row, so a run short of time reduces what
  // the file lacks before it reduces again what the file has.
  const owed = new Set(options.fitted ?? []);
  const rank = (id: string) => (owed.has(id) ? 0 : rows.has(id) ? 2 : 1);
  todo.sort((a, b) => rank(a.station.id) - rank(b.station.id));
  const save = () =>
    writeFitDatums(
      store,
      metadata.id,
      [...rows.values()].sort((a, b) => a.id.localeCompare(b.id)),
    );
  if (!todo.length) {
    if (changed) await save();
    return report;
  }

  const candidates = new Map<string, FittedCandidate[]>();
  for (const row of await readConstituents(store, metadata.id)) {
    if (!candidates.has(row.id)) candidates.set(row.id, []);
    candidates.get(row.id)!.push(row);
  }
  const reduce = options.reduce ?? datumsInWorker;
  const workers = workerCount(options.concurrency ?? 1);
  const context = { store, metadata, years, errata: options.errata, now: options.now };
  const until = options.until ?? Infinity;
  const clock = options.clock ?? Date.now;
  let saved = false;
  for (let i = 0; i < todo.length;) {
    // Past the deadline only the run's own fits go on. They sort first, so they are the batch's start.
    const late = clock() > until;
    const batch = todo.slice(i, i + BATCH).filter((t) => !late || owed.has(t.station.id));
    if (!batch.length) {
      report.left = todo.length - i;
      break;
    }
    i += batch.length;
    await pool(batch, workers, async ({ station, fit }) => {
      const constants = constantsOf(candidates.get(station.id) ?? [], fit.version!);
      try {
        const row = await reduce(station, fit, constants, context);
        rows.set(station.id, row);
        report.reduced.push(station.id);
        if (row.reason !== null) report.none.push({ id: station.id, reason: row.reason });
        options.log?.(
          row.reason === null
            ? `  ${station.id}: datums over ${row.since!.slice(0, 7)} to ${row.until!.slice(0, 7)}, ${row.months} months, ${row.inferred_hours} hours filled`
            : `  ${station.id}: no observed datums, ${row.reason}`,
        );
      } catch (error) {
        if (error instanceof Busy) return void report.waiting.push(station.id);
        rows.delete(station.id);
        report.failed.push(
          `${station.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
    await save();
    saved = true;
  }
  if (!saved && changed) await save();
  return report;
}
