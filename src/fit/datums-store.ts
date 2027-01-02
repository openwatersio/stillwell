import type { Erratum } from "../errata.ts";
import type { Source, StoredStation } from "../schema.ts";
import { resolvedWith } from "../store/parquet.ts";
import { stationsPath } from "../store/paths.ts";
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
import { constituentInventoryMatches, type Fit, type FittedCandidate } from "./fit.ts";
import { Busy } from "./series.ts";
import { openConstituents, readFits } from "./store.ts";
import { datumsInWorker, workerCount } from "./workers.ts";

/**
 * A source's tidal datums in the store: `<source>/datums.parquet`, a row
 * per station with constants. `datumsSource` reduces the stations whose
 * datums are due, after `fitSource` has written the fits they come from. A
 * row reduced from an earlier fit stays until a reduction of the current one
 * succeeds, so a station keeps the LAT that tests its fixed chart surfaces
 * (`fitLats` in `src/fit/datum-checks.ts`); its `version` and `fitted` say
 * which fit it is from.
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

/** How many stations are reduced between writes, so a run that stops loses at most these. */
const BATCH = 25;

/**
 * Reduce the datums of `source`'s stations that are due (`datumsDue`), or of
 * every station with constants with `all`, from the fits in the store, and
 * write the file after each batch. A row leaves the file with its station's
 * constants: where the station left the list, or has no fit with constants.
 * A station keeps any row it has, from its current fit or an earlier one,
 * until a reduction replaces it: where the reduction throws, which is
 * reported, where its year files are being written, where its epochs changed
 * after its fit, and where the run doesn't reach it. With `until`, it starts
 * no batch after that time and reports how many stations are left.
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
     * says. Their fit put their rows out of date, so a run that left them for the next would
     * publish them with an earlier fit's datums until then. Datums are seconds a station.
     */
    fitted?: string[];
    /** The clock `until` is read against. */
    clock?: () => number;
    /** Reduces one station: on a worker thread, unless a caller gives another way. */
    reduce?: typeof reduceDatums;
    /** Report the queue before work starts and after each saved batch. */
    checkpoint?: (progress: DatumsReport) => Promise<void>;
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
  const rows = new Map([...before].filter(([id]) => listed.has(id) && !!fits.get(id)?.version));
  /** Whether a station's row is from its current fit. */
  const ofFit = (id: string) => {
    const [fit, row] = [fits.get(id), rows.get(id)];
    return !!row && fit?.version === row.version && fit.fitted === row.fitted;
  };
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
  const rank = (id: string) => (owed.has(id) ? 0 : ofFit(id) ? 2 : 1);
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
  // Older fits can owe reductions too. Replace the estimate from the
  // last saved fit batch before the first reduction can fail.
  await options.checkpoint?.({ ...report, left: todo.length });

  // Each due station's constants, and whether its candidate rows are the ones its fit names. The
  // rows of a large source are more than the heap holds, so they aren't kept.
  const inventory = (fit: Fit, rows: readonly FittedCandidate[]) => ({
    matches: fit.evidence_version == null || constituentInventoryMatches(fit, rows),
    constants: constantsOf(rows, fit.version!),
  });
  const fitOf = new Map(todo.map(({ station, fit }) => [station.id, fit]));
  const inventories = new Map<string, ReturnType<typeof inventory>>();
  {
    await using _ = await openConstituents(store, metadata.id, [], (id, rows) => {
      const fit = fitOf.get(id);
      if (fit) inventories.set(id, inventory(fit, rows));
    });
  }
  const reduce = options.reduce ?? datumsInWorker;
  const workers = workerCount(options.concurrency ?? 1);
  // An erratum given by a rule is at the stations of this list it takes, as publish lists them.
  const errata = await resolvedWith(stationsPath(store), options.errata, stations);
  const context = { store, metadata, years, errata, now: options.now };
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
      try {
        const { matches, constants } = inventories.get(station.id) ?? inventory(fit, []);
        if (!matches) throw new Error("its constituent inventory does not match its fit");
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
        report.failed.push(
          `${station.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
    await save();
    await options.checkpoint?.({ ...report, left: todo.length - i });
    saved = true;
  }
  if (!saved && changed) await save();
  return report;
}
