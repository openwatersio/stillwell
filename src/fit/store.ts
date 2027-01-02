import type { Erratum } from "../errata.ts";
import type { Source, StoredStation } from "../schema.ts";
import { FILES } from "../store/files.ts";
import {
  eachStation,
  exists,
  listedIds,
  readRows,
  resolvedWith,
  StationRows,
  writeTable,
} from "../store/parquet.ts";
import {
  constituentsPath,
  fitsPath,
  referencesPath,
  seriesPath,
  stationsPath,
} from "../store/paths.ts";
import { poolUntil } from "../store/recent.ts";
import { retryRewrite } from "../store/rewrite.ts";
import { readYears, type YearRow } from "../store/years.ts";
import {
  constituentInventoryMatches,
  engineVersion,
  FIT_EVIDENCE_VERSION,
  fitStation,
  type Fit,
  type FitContext,
  type FittedCandidate,
} from "./fit.ts";
import { readFitDatums, writeFitDatums } from "./datums.ts";
import { referencesDue, type Link, type Reference, type ReferenceScore } from "./references.ts";
import { Busy, emptyInputs, finalYear, holds, inputsDigest, Unfit, type Inputs } from "./series.ts";
import { fitInWorker, scoreInWorker, workerCount } from "./workers.ts";

/**
 * A source's fits in the store: `<source>/fits.parquet`, a row per station,
 * `<source>/constituents.parquet`, a row per fitted station and candidate, and
 * `<source>/references.parquet`, a row per fit and slackwater-database
 * record of its gauge. `fitSource` fits the stations that are due, scores
 * again the ones whose records changed, and keeps the rest's rows.
 */

/** A TIMESTAMPTZ as DuckDB returns it, in ISO form; null stays null. */
const iso = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(Number((value as { micros: bigint }).micros / 1000n)).toISOString();
const number = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

const FIT_NUMBERS = [
  "hours",
  "evidence_version",
  "calendar_hours",
  "coverage_fraction",
  "months_observed",
  "longest_run_hours",
  "largest_gap_hours",
  "condition_number",
  "max_pair_correlation",
  "observations_per_parameter",
  "fitted_score_hours",
  "fitted_variance_explained",
  "observed_tidal_sd_m",
  "largest_amplitude_m",
  "constituents_count",
  "candidates_count",
  "z0_m",
  "rms_m",
  "fitted_rms_m",
  "residual_lines",
  "residual_lines_rms_m",
  "years",
  "held_out",
  "held_out_hours",
  "held_out_rms_m",
  "held_out_ratio",
  "variance_explained",
  "d1_rms_m",
  "d2_rms_m",
  "d4_rms_m",
  "d6_rms_m",
  "turns",
  "turns_missed",
  "turn_time_mean_min",
  "turn_time_rms_min",
  "turn_height_mean_m",
  "turn_height_rms_m",
  "mean_range_m",
] as const;

/** A source's fits by station; none before its first run. */
export async function readFits(store: string, source: string): Promise<Map<string, Fit>> {
  const path = fitsPath(store, source);
  if (!(await exists(path))) return new Map();
  return new Map(
    (await readRows(path)).map((r) => {
      const fit = {
        id: String(r.id),
        fitted: iso(r.fitted)!,
        reason: text(r.reason),
        version: text(r.version),
        since: iso(r.since),
        until: iso(r.until),
        node_corrections: text(r.node_corrections),
        engine: String(r.engine),
        settled_before: iso(r.settled_before),
        source_qc_start: iso(r.source_qc_start),
        max_pair_correlation_between:
          r.max_pair_correlation_between === null || r.max_pair_correlation_between === undefined
            ? null
            : (r.max_pair_correlation_between as { items: unknown[] }).items.map(String),
        largest_amplitude_constituent: text(r.largest_amplitude_constituent),
        constituents_digest: text(r.constituents_digest),
        candidates_digest: text(r.candidates_digest),
        inputs: String(r.inputs),
        ...Object.fromEntries(FIT_NUMBERS.map((name) => [name, number(r[name])])),
      } as Fit;
      return [fit.id, fit];
    }),
  );
}

const candidate = (r: Record<string, unknown>): FittedCandidate => ({
  id: String(r.id),
  version: String(r.version),
  fitted: iso(r.fitted),
  name: String(r.name),
  rank: Number(r.rank),
  // DuckDB returns a list as a value holding its items.
  doodson: (r.doodson as { items: unknown[] }).items.map(Number),
  speed: Number(r.speed),
  kept: Boolean(r.kept),
  // A file written before the column has no inferred constants.
  inferred: Boolean(r.inferred),
  reason: text(r.reason),
  conflict: text(r.conflict),
  amplitude_m: number(r.amplitude_m),
  phase_deg: number(r.phase_deg),
  amplitude_ci_m: number(r.amplitude_ci_m),
  phase_ci_deg: number(r.phase_ci_deg),
  snr: number(r.snr),
  yearly_amplitude_sd_m: number(r.yearly_amplitude_sd_m),
  yearly_phase_sd_deg: number(r.yearly_phase_sd_deg),
  yearly_se_m: number(r.yearly_se_m),
});

/**
 * A source's candidate rows; none before its first run. A large source's are more than the default
 * heap holds: `openConstituents` reads them some stations at a time.
 */
export async function readConstituents(store: string, source: string): Promise<FittedCandidate[]> {
  const path = constituentsPath(store, source);
  if (!(await exists(path))) return [];
  return (await readRows(path)).map(candidate);
}

/**
 * A source's candidate rows, for changing those of `stations` without holding the rest. Each
 * station's go to `visit` in turn, in the order `readConstituents` gives them.
 */
export function openConstituents(
  store: string,
  source: string,
  stations: Iterable<string>,
  visit: (id: string, rows: FittedCandidate[]) => void,
): Promise<StationRows> {
  return StationRows.open(constituentsPath(store, source), FILES.constituents, stations, (rows) => {
    for (const [id, own] of Map.groupBy(rows, (r) => String(r.id))) visit(id, own.map(candidate));
  });
}

const REFERENCE_NUMBERS = [
  "constituents",
  "unpredicted",
  "held_out",
  "held_out_hours",
  "held_out_rms_m",
  "variance_difference_se_m2",
  "d1_rms_m",
  "d2_rms_m",
  "d4_rms_m",
  "d6_rms_m",
  "turns",
  "turns_missed",
  "turn_time_mean_min",
  "turn_time_rms_min",
  "turn_height_mean_m",
  "turn_height_rms_m",
] as const;

/** A source's reference scores, in the file's order; none before its first run. */
export async function readReferences(store: string, source: string): Promise<ReferenceScore[]> {
  const path = referencesPath(store, source);
  if (!(await exists(path))) return [];
  return (await readRows(path)).map(
    (r) =>
      ({
        id: String(r.id),
        version: String(r.version),
        fitted: iso(r.fitted)!,
        reference: String(r.reference),
        reference_source: String(r.reference_source),
        reference_license: String(r.reference_license),
        reference_commercial_use: Boolean(r.reference_commercial_use),
        reference_attribution: String(r.reference_attribution),
        release: String(r.release),
        digest: String(r.digest),
        link: String(r.link) as Link,
        linked: text(r.linked),
        node_corrections: String(r.node_corrections),
        node_corrections_assumed: Boolean(r.node_corrections_assumed),
        seen: r.seen === null || r.seen === undefined ? null : Boolean(r.seen),
        scored: iso(r.scored)!,
        ...Object.fromEntries(REFERENCE_NUMBERS.map((name) => [name, number(r[name])])),
      }) as ReferenceScore,
  );
}

/**
 * All three files. A run can stop between them, so each candidate row and
 * each reference row carries its fit's `version`: a reader joins on it, `due`
 * fits a station again when its candidate rows and its fit disagree, and
 * `referencesDue` scores it again when its reference rows do. The fits go
 * last, so no fit row names rows that aren't written yet.
 */
export async function writeFits(
  store: string,
  source: string,
  fits: Fit[],
  constituents: FittedCandidate[] | StationRows,
  references: ReferenceScore[] = [],
): Promise<void> {
  if (Array.isArray(constituents))
    await writeTable(constituentsPath(store, source), constituents, FILES.constituents);
  else await constituents.write();
  // A source that has never had a scored record has no file.
  if (references.length || (await exists(referencesPath(store, source))))
    await writeTable(referencesPath(store, source), references, FILES.references);
  await writeTable(fitsPath(store, source), fits, FILES.fits);
}

/**
 * Take stations' rows out of the fit files and the datums file, as `withhold`
 * and `drop` do for a station whose values leave the store, since its
 * constants, its records' scores and its datums are made from them. Rewrites
 * only where a file holds one, and returns the stations found.
 */
export async function dropFits(
  store: string,
  source: string,
  gone: (id: string) => boolean,
): Promise<string[]> {
  const fits = await readFits(store, source);
  const path = constituentsPath(store, source);
  const fitted = (await exists(path)) ? await listedIds([path]) : [];
  const references = await readReferences(store, source);
  const datums = await readFitDatums(store, source);
  const found = new Set(
    [...fits.keys(), ...fitted, ...references.map((r) => r.id), ...datums.keys()].filter(gone),
  );
  if (!found.size) return [];
  await using constituents = await openConstituents(store, source, [], () => undefined);
  await constituents.put(new Map(fitted.filter(gone).map((id) => [id, []])));
  // Datums first, so none outlasts the fit it was reduced from.
  if ([...datums.keys()].some(gone))
    await writeFitDatums(
      store,
      source,
      [...datums.values()].filter((d) => !gone(d.id)),
    );
  // Candidates and scores first, so neither outlasts the fit row that names them.
  await writeFits(
    store,
    source,
    [...fits.values()].filter((f) => !gone(f.id)),
    constituents,
    references.filter((r) => !gone(r.id)),
  );
  return [...found].sort();
}

/**
 * Whether a station's fit should run again: it has none, anything it depends
 * on has changed (`inputsDigest`: a year file, an epoch, an erratum's
 * decision, the source's final year or the station's own last one, the method,
 * the engine's `fitVersion`),
 * or its candidate rows aren't the ones its row names. A release of the
 * engine that leaves `fitVersion` alone doesn't make a fit due; the row's
 * `engine` says which release fitted it. A station without constants is
 * tried again only when one of those changes.
 */
export function due(
  previous: Fit | undefined,
  digest: string,
  rows: readonly FittedCandidate[] = [],
): boolean {
  if (!previous) return true;
  let stored: string | undefined;
  try {
    stored = (JSON.parse(previous.inputs) as Inputs).digest;
  } catch {
    // Inputs that can't be read can't show the fit is current.
  }
  if (stored !== digest) return true;
  // An older release that rewrites the file keeps a row's digest and drops its evidence.
  if (previous.evidence_version !== FIT_EVIDENCE_VERSION) return true;
  if (previous.version === null) return rows.length > 0;
  if (!rows.length) return true;
  return !constituentInventoryMatches(previous, rows);
}

/**
 * What a source's constituent rows and the counts and digests of its fits disagree on: the rows of
 * a fit that aren't the ones it names, and rows no fit has. A fit from before the evidence isn't
 * compared. The files are written one after the other, so a mismatch can be a run between the two.
 */
export async function inventoryProblems(store: string, source: string): Promise<string[]> {
  const fits = await readFits(store, source);
  const problem = (fit: Fit, rows: readonly FittedCandidate[]): string[] => {
    if (fit.evidence_version == null) return [];
    if (fit.version === null)
      return rows.length ? [`${fit.id}: ${rows.length} rows of a fit without constants`] : [];
    return constituentInventoryMatches(fit, rows)
      ? []
      : [`${fit.id}: rows that aren't the ones its fit names`];
  };
  const path = constituentsPath(store, source);
  const held = await exists(path);
  // A fit's run can replace the file during the read, which then starts over with nothing found.
  const { byStation, unfitted } = await retryRewrite(async () => {
    const byStation = new Map<string, string[]>();
    const unfitted: string[] = [];
    if (held)
      await eachStation(path, (id, rows) => {
        const fit = fits.get(id);
        if (fit) byStation.set(id, problem(fit, rows.map(candidate)));
        else unfitted.push(`${id}: rows of a station without a fit`);
      });
    return { byStation, unfitted };
  });
  return [
    ...[...fits.values()].flatMap((fit) => byStation.get(fit.id) ?? problem(fit, [])),
    ...unfitted,
  ];
}

/**
 * The year files a station's last fit read that the inventory has no row for though the store
 * still holds them, by `<epoch> <year>`: what an inventory built from a short listing leaves.
 */
async function missingFromYears(
  store: string,
  station: StoredStation,
  previous: Fit | undefined,
  years: ReadonlyMap<string, YearRow>,
): Promise<string[]> {
  if (!previous?.version) return [];
  let read: string[];
  try {
    read = Object.keys((JSON.parse(previous.inputs) as Inputs).versions);
  } catch {
    return [];
  }
  const missing: string[] = [];
  for (const key of read) {
    if (years.has(`${station.id} ${key}`)) continue;
    const [epoch, year] = key.split(" ").map(Number);
    const path = seriesPath(store, "levels", station.source, station.source_id, year!, epoch);
    if (await holds(path)) missing.push(key);
  }
  return missing;
}

export interface FitReport {
  /** Stations fitted in this run, with constants. */
  fitted: string[];
  /** Stations this run tried that have no constants, with why. */
  none: { id: string; reason: string }[];
  /** Stations fitted before whose records were scored again in this run, without fitting. */
  rescored: string[];
  /** Stations whose fit or scoring threw, with the error. */
  failed: string[];
  /** Stations whose year files are being written, left as they were for the next run. */
  waiting: string[];
  /** Due stations the run's time ended before, which stay due. */
  left: number;
  /** Stations whose stored fit is current. */
  current: number;
}

/** How many stations are scored between writes, so a run that stops loses at most these. */
const BATCH = 25;
/**
 * How many stations are fitted between writes, so a run that is stopped loses
 * at most these, a few minutes of fits (docs/contributing/ingest.md).
 */
const FIT_BATCH = 25;

/**
 * Fit `source`'s stations that are due, or every one with `all`, and write
 * the files after each batch. A station whose fit is current and whose
 * records' scores aren't (`referencesDue`) has only those taken again. A
 * station that leaves the list loses its rows. A fit or a scoring that throws
 * keeps the station's stored rows and is reported, as does
 * a station whose year files are being written. While any station of a
 * source that finalizes is being written, its final year can't be told, and
 * the run waits, writing nothing. With `until`, it stops starting
 * stations at that time and reports how many are left.
 */
export async function fitSource(
  store: string,
  source: Source,
  stations: StoredStation[],
  options: {
    now: Date;
    errata: Erratum[];
    all?: boolean;
    /** Only these stations, by `id`; none of them when empty, as an empty shard is. */
    only?: string[];
    /** How many stations are fitted at once, each on a thread of its own; one where not given. */
    concurrency?: number;
    /**
     * When to stop starting stations, in epoch milliseconds: the ones a run doesn't reach stay due
     * for the next. Every run fits the stations with the largest measured tide first.
     */
    until?: number;
    /** The clock `until` is read against. */
    clock?: () => number;
    /** Fits one station: on a worker thread, unless a caller gives another way. */
    fit?: typeof fitStation;
    /** Scores a fitted station's records again: on a worker thread, unless a caller gives another way. */
    score?: typeof scoreInWorker;
    /**
     * slackwater-database's records of a station's gauge (`referenceIndex`), or null where they
     * can't be told, which leaves a current fit's scores as they are. Not told where not given.
     */
    references?: (station: StoredStation) => Reference[] | null;
    /** After a batch is stored, report the unfinished fits and scores, including later batches. */
    checkpoint?: (progress: FitReport) => Promise<void>;
    log?: (line: string) => void;
  },
): Promise<FitReport> {
  const { metadata } = source;
  const years = await readYears(store, metadata.id);
  if (!years)
    throw new Error(
      `${metadata.id} has no inventory; run \`ingest inventory ${metadata.id}\` first`,
    );
  const engine = engineVersion();
  // A list that comes back empty would take every station's rows with it.
  if (!stations.length) throw new Error(`${metadata.id} lists no stations to fit`);
  const report: FitReport = {
    fitted: [],
    none: [],
    rescored: [],
    failed: [],
    waiting: [],
    left: 0,
    current: 0,
  };
  const listed = new Map(stations.map((s) => [s.id, s]));
  const before = await readFits(store, metadata.id);
  const fits = new Map([...before].filter(([id]) => listed.has(id)));
  const scores = new Map<string, ReferenceScore[]>();
  const scored = await readReferences(store, metadata.id);
  for (const row of scored) {
    if (!listed.has(row.id)) continue;
    if (!scores.has(row.id)) scores.set(row.id, []);
    scores.get(row.id)!.push(row);
  }
  const referencesOf = options.references ?? (() => null);
  /** The candidate rows of stations changed since the last save, none for one that loses them. */
  const changed = new Map<string, FittedCandidate[]>();
  const save = async () => {
    await constituents.put(changed);
    changed.clear();
    await writeFits(
      store,
      metadata.id,
      [...fits.values()],
      constituents,
      // Scores with no fit to join, as a build that doesn't keep this file leaves them, go.
      [...scores].flatMap(([id, rows]) => (fits.get(id)?.version ? rows : [])),
    );
  };
  const chosen = stations.filter((s) => !options.only || options.only.includes(s.id));

  const writing = new Set(
    [...years.values()].filter((r) => r.epoch === null || r.year === null).map((r) => r.id),
  );
  const qcStarts = new Map(
    stations.flatMap((s) =>
      s.source_qc_start ? [[s.id, Date.parse(s.source_qc_start)] as const] : [],
    ),
  );
  // Stations being written vote for no year, so the final year may be theirs to change, and a
  // run on the wrong one would fit every station twice. The run waits, writing nothing.
  if (metadata.finalizes && writing.size) {
    options.log?.(
      `  ${writing.size} stations' year files are being written, so ${metadata.id}'s final year can't be told`,
    );
    report.waiting.push(...chosen.map((s) => s.id));
    return report;
  }
  let final: number | null;
  let unfit = "";
  try {
    final = finalYear(metadata, years, options.now, qcStarts);
  } catch (error) {
    if (!(error instanceof Unfit)) throw error;
    final = null;
    unfit = error.message;
  }

  // An erratum given by a rule is at the stations of this list it takes, as publish lists them.
  const errata = await resolvedWith(stationsPath(store), options.errata, stations);
  const base = { store, metadata, years, errata, now: options.now, engine };
  const digestOf = (station: StoredStation) =>
    inputsDigest(station, {
      metadata,
      years,
      errata,
      now: options.now,
      finalYear: final,
    });
  const until = options.until ?? Infinity;
  const clock = options.clock ?? Date.now;
  // What the run needs of the candidate rows, and not the rows: a large source has millions, more
  // than the heap holds, so each station's are read, judged and left on disk.
  const selected = new Set(chosen.map((s) => s.id));
  /** Whether each chosen station with candidate rows is due a fit. */
  const isDue = new Map<string, boolean>();
  const constants = new Map<string, ReturnType<typeof constantsOf>>();
  await using constituents = await openConstituents(
    store,
    metadata.id,
    listed.keys(),
    (id, rows) => {
      const s = listed.get(id);
      if (!s) return void changed.set(id, []);
      if (!selected.has(id) || writing.has(id)) return;
      isDue.set(id, due(fits.get(id), digestOf(s), rows));
      constants.set(id, constantsOf(rows));
    },
  );
  // Rows a save takes out whatever is fitted: those of stations that left the list, and scores
  // with no fit to join.
  const dropped =
    before.size !== fits.size ||
    changed.size > 0 ||
    scored.some((row) => !fits.get(row.id)?.version);
  const todo: StoredStation[] = [];
  /** Stations due a fit that the inventory can't be trusted for. */
  const refused = new Set<string>();
  for (const s of chosen) {
    if (writing.has(s.id)) {
      report.waiting.push(s.id);
      continue;
    }
    if (!options.all && !(isDue.get(s.id) ?? due(fits.get(s.id), digestOf(s)))) continue;
    // An inventory built from a short listing lacks rows for files the store still holds, and a
    // fit from it would replace constants with ones from less of the record. A file that is
    // really gone, as after `delete-years` or a new epoch, is a change to fit again for.
    const short = await missingFromYears(store, s, fits.get(s.id), years);
    if (short.length) {
      refused.add(s.id);
      report.failed.push(
        `${s.id}: the inventory lacks ${short.length} year files its fit read and the store still holds, ${short[0]} among them; run \`ingest inventory ${metadata.id}\``,
      );
      continue;
    }
    todo.push(s);
  }
  // A station whose fit stands and whose records don't: a release changed one's constants, or a link did.
  const fitting = new Set(todo.map((s) => s.id));
  // Not while the source has no final year: nothing can be read as the fits read it.
  const rescore = chosen.filter((s) => {
    if (final === null || fitting.has(s.id) || refused.has(s.id) || writing.has(s.id)) return false;
    if (!fits.has(s.id)) return false;
    const references = referencesOf(s);
    return (
      references !== null && referencesDue(fits.get(s.id)!, scores.get(s.id) ?? [], references)
    );
  });
  report.current =
    chosen.length - todo.length - rescore.length - report.waiting.length - report.failed.length;
  // Largest tide first, so a run that can't reach every station spends its time where a fit says
  // most. A station analysis hasn't measured comes last, and none is ever left out for its size.
  const tide = (s: StoredStation) => (Number.isFinite(s.tide_m) ? s.tide_m! : -1);
  todo.sort((a, b) => tide(b) - tide(a));

  if (final === null) {
    // A source with constants has had a final year, so losing it is a fault and no reason to take
    // them away: in the inventory, such as a rebuild from a short listing, or, for a source that
    // never finalizes, in a build without the `settles_after_months` its fits were made under.
    const fitted = todo.filter((s) => fits.get(s.id)?.version);
    if (fitted.length)
      throw new Error(
        `${metadata.id}: ${unfit}, though ${fitted.length} of its stations have constants; check ${metadata.finalizes ? "its inventory" : "its `settles_after_months`"}`,
      );
  }
  // A run whose time has passed fits nothing and says how many stations are due. It still takes
  // out the rows of stations that left the list, which is no fit's work.
  if (clock() > until) {
    report.left = todo.length + rescore.length;
    if (dropped) await save();
    return report;
  }
  if (final === null) {
    // No station of the source can be fitted, and each one's row says why.
    for (const station of todo) {
      fits.set(station.id, {
        ...blank(station.id, options.now, engine, digestOf(station)),
        reason: unfit,
      });
      changed.set(station.id, []);
      scores.delete(station.id);
      report.none.push({ id: station.id, reason: unfit });
    }
    await save();
    return report;
  }
  const context: FitContext = { ...base, finalYear: final };
  const fit = options.fit ?? fitInWorker;
  const workers = workerCount(options.concurrency ?? 1);
  let saved = false;
  for (let i = 0; i < todo.length; i += FIT_BATCH) {
    if (clock() > until) {
      report.left += todo.length - i;
      break;
    }
    const batch = todo.slice(i, i + FIT_BATCH);
    const late = await poolUntil(
      batch,
      workers,
      until,
      async (station) => {
        try {
          // A station whose links can't be told is fitted without scores, which the next run that can tell them takes.
          const result = await fit(station, {
            ...context,
            references: referencesOf(station) ?? [],
          });
          fits.set(station.id, result.fit);
          changed.set(station.id, result.constituents);
          if (result.references.length) scores.set(station.id, result.references);
          else scores.delete(station.id);
          if (result.fit.reason === null) report.fitted.push(station.id);
          else report.none.push({ id: station.id, reason: result.fit.reason });
          options.log?.(
            result.fit.reason === null
              ? `  ${station.id}: fitted ${result.fit.since!.slice(0, 4)} to ${result.fit.held_out! - 1}, scored on ${result.fit.held_out}`
              : `  ${station.id}: ${result.fit.reason}`,
          );
        } catch (error) {
          if (error instanceof Busy) return void report.waiting.push(station.id);
          report.failed.push(
            `${station.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
      options.clock,
    );
    report.left += late.length;
    await save();
    await options.checkpoint?.({
      ...report,
      left: report.left + todo.length - i - batch.length + rescore.length,
    });
    saved = true;
  }
  const score = options.score ?? scoreInWorker;
  for (let i = 0; i < rescore.length; i += BATCH) {
    if (clock() > until) {
      report.left += rescore.length - i;
      break;
    }
    const late = await poolUntil(
      rescore.slice(i, i + BATCH),
      workers,
      until,
      async (station) => {
        const stored = fits.get(station.id)!;
        const references = referencesOf(station) ?? [];
        try {
          // A fit without constants, or a gauge no record is left for, has no rows to take.
          const rows =
            stored.version === null || !references.length
              ? []
              : await score(station, stored, constants.get(station.id) ?? [], {
                  ...context,
                  references,
                });
          if (rows.length) scores.set(station.id, rows);
          else scores.delete(station.id);
          report.rescored.push(station.id);
          options.log?.(`  ${station.id}: scored ${rows.length} records again`);
        } catch (error) {
          if (error instanceof Busy) return void report.waiting.push(station.id);
          report.failed.push(
            `${station.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      },
      options.clock,
    );
    report.left += late.length;
    await save();
    await options.checkpoint?.({
      ...report,
      left: report.left + Math.max(0, rescore.length - i - BATCH),
    });
    saved = true;
  }
  // With nothing fitted or scored, the files change only by the rows a save takes out.
  if (!saved && dropped) await save();
  return report;
}

/** A fit's constants from its candidate rows, in their order. */
const constantsOf = (rows: readonly FittedCandidate[]) =>
  rows
    .filter((r) => r.kept && r.amplitude_m !== null && r.phase_deg !== null)
    .map((r) => ({ name: r.name, amplitude: r.amplitude_m!, phase: r.phase_deg! }));

const blank = (id: string, now: Date, engine: string, digest: string): Fit => ({
  id,
  fitted: now.toISOString(),
  reason: null,
  version: null,
  since: null,
  until: null,
  node_corrections: null,
  max_pair_correlation_between: null,
  largest_amplitude_constituent: null,
  constituents_digest: null,
  candidates_digest: null,
  engine,
  settled_before: null,
  source_qc_start: null,
  inputs: JSON.stringify({ ...emptyInputs(), digest }),
  ...(Object.fromEntries(FIT_NUMBERS.map((name) => [name, null])) as unknown as Pick<
    Fit,
    (typeof FIT_NUMBERS)[number]
  >),
  evidence_version: FIT_EVIDENCE_VERSION,
});
