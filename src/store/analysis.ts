import { isDeepStrictEqual } from "node:util";
import { currentEpoch } from "../epochs.ts";
import { SWITCHES, fromSource, qc, type QcOptions } from "../qc.ts";
import {
  Flag,
  Unjudged,
  type StoredStation,
  type Observation,
  type Source,
  type Station,
} from "../schema.ts";
import { DRAINS_RUNS, TIDE_M, drains, tideOf } from "../tidal.ts";
import {
  exists,
  listFiles,
  listYears,
  readJsonArray,
  readObservations,
  readRows,
  readStationBounds,
  writeJsonArray,
  writeTable,
} from "./parquet.ts";
import { FILES } from "./files.ts";
import { analysisHistoryPath, analysisPath, boundsPath, seriesDir, seriesPath } from "./paths.ts";
import { chunks, pool, qcFor } from "./recent.ts";

/**
 * What the store measures about each station from the values it holds, in
 * `<source>/analysis.parquet`, rather than lists written into code:
 * whether its levels carry a tide (`tidal`, which picks QC's flatline and
 * outlier rules in `qcFor`), and the measures behind that. `listOf` merges a
 * station's row into it, so backfill, recent, compaction and requalify judge
 * its values by it, and `publish` puts `tidal` and `tide_m` in
 * `stations.parquet`. `ingest analyze` writes it (`analyze`).
 */
export interface Analysis {
  id: string;
  /** When the station was last judged, as an ISO instant. */
  analyzed: string;
  /** `RULES` as it was then, so a change to QC's rules requalifies the stations it reaches (`reaches`). */
  rules: string;
  /** `JUDGE` as it was then, so a change to `judge` judges every station again; null in a row written before it was kept. */
  judge: string | null;
  /** Whether the station's levels carry a tide (`judge`); null where its values can't say. */
  tidal: boolean | null;
  /** The lunar tide, M2's and O1's amplitudes added, in meters (`tideOf`). */
  tide_m: number | null;
  /** Days of the last year with usable values. */
  days: number | null;
  /** Runs of the last year that a tide gauge's flatline rules flag and still water's don't (`drains` in `judge`). */
  drains: number | null;
  /**
   * The most common step between the last year's values, in seconds, whatever
   * their flags; null with under two values. `publish` gives it as `interval_s`
   * where the source gives none.
   */
  step_s: number | null;
  /**
   * The middle level of the last year's usable values, in meters above the
   * zero of the epoch it was measured in (`level_epoch`): where the water
   * stood then, which publish sets a set's mean sea level beside
   * (`FROM_LAST_YEAR_M` in `src/fit/datums.ts`) while that epoch is the
   * station's current one (`standingLevel`). Null under `COVERED_DAYS` days of
   * them, or in a row judged before it was kept.
   */
  level_m: number | null;
  /**
   * The ID of the epoch `level_m` was measured in, so a level from before the
   * station's zero moved isn't set beside datums on its zero now. Null with
   * no `level_m`, or in a row written before it was kept, whose level stands
   * only at a station with one epoch.
   */
  level_epoch: number | null;
  /**
   * What the sea-level guard read from the station's list when it was judged
   * (`seaLevelOf`), so a station whose offsets or ground change is judged
   * again; null where it read neither, or in a row written before it was kept.
   */
  sea_level: string | null;
  /**
   * When the station's stored years were last requalified under its
   * verdict: null while a verdict that changed its QC waits for `requalify`
   * (`pending`).
   */
  requalified: string | null;
}

/**
 * QC's rules by version, oldest first, each with the one rule its change is
 * confined to, by its switch in `QcOptions` (`SWITCHES`), or null where it
 * can change any station's flags. A rule a station's options turn off
 * doesn't run, so a change to it can't change that station's flags, whatever
 * rules read its marks. Add a version with any change to a rule in
 * `src/qc.ts` or to `qcFor`, so `analyze` judges every station again and
 * requalifies the stored years of those whose options use a rule changed
 * since their verdict's `rules` (`reaches`); the rest keep their flags. A
 * change to `qcFor` changes some stations' options, so it takes null.
 * test/rules.test.ts checks each version's flags changed since the last only
 * for the option sets its rule reaches.
 */
export const RULES_HISTORY: readonly { rules: string; rule: keyof typeof SWITCHES | null }[] = [
  { rules: "tidal-1", rule: null },
  // held-1 and jumps-1 also changed `qcFor`; span-1 changed several rules.
  { rules: "held-1", rule: null },
  { rules: "jumps-1", rule: null },
  { rules: "span-1", rule: null },
  { rules: "outliers-1", rule: "outliers" },
  { rules: "jumps-2", rule: "jumps" },
];

/** The version of QC's rules: the last in `RULES_HISTORY`. */
export const RULES = RULES_HISTORY.at(-1)!.rules;

/**
 * Whether QC with `options` can flag differently now than under the rules
 * version `since`: a rule changed after it in `history` is one `options`
 * turns on, or reaches every station, or `since` isn't in `history`.
 */
export function reaches(since: string, options: QcOptions, history = RULES_HISTORY): boolean {
  const at = history.findIndex((v) => v.rules === since);
  return (
    at < 0 ||
    history.slice(at + 1).some((v) => v.rule === null || (options[v.rule] ?? SWITCHES[v.rule]))
  );
}

/**
 * The version of `judge`'s rules. Change it with any threshold or rule a
 * verdict depends on, so `analyze` judges every station again and requalifies
 * only those whose QC changes with their verdict.
 */
export const JUDGE = "level-1";

/** Days of the last year with values that a verdict needs. */
export const COVERED_DAYS = 30;

/**
 * Water this far above sea level, in meters, isn't tidal, whatever its fit
 * says: flash floods and dam schedules put 8 to 30 cm into M2 and O1 at
 * mountain streams and tailwaters (USGS's Salt River near Roosevelt, the
 * Colorado at Lees Ferry), and the tidal streams measured sit within 10 m.
 */
export const ABOVE_SEA_M = 10;

/**
 * How far a site's ground (`ground_m`, the altitude a source such as USGS gives
 * where it gives no offset for the gauge's zero) may sit above its water, in meters, so
 * a site whose ground is more than `ABOVE_SEA_M` plus this above the sea is
 * above it, whatever its gauge reads. An estimated ground is a few meters out
 * and a bank stands above the water; Middle Haddam on the tidal Connecticut
 * sits on ground 8 m up.
 */
const GROUND_MARGIN_M = 10;

/** Stations `analyze` judges between writes. */
const BATCH = 500;

/** A verdict stands this long before `analyze` judges the station again. */
const REJUDGE_MS = 365 * 86_400_000;

const DAY_MS = 86_400_000;

type Verdict = Omit<
  Analysis,
  "id" | "analyzed" | "rules" | "judge" | "sea_level" | "requalified" | "level_epoch"
>;

/**
 * Whether a station's levels carry a tide, from its last year: the lunar
 * tide (`tideOf`) is `TIDE_M` or more, on `COVERED_DAYS` days or more,
 * its water sits within `ABOVE_SEA_M` of sea level where its datums can say
 * (`toSeaLevel`), or its ground (`ground_m`) within that and
 * `GROUND_MARGIN_M` where they can't, and, away from the coast, no more
 * than `DRAINS_RUNS` runs of a still level are ones a tide gauge's flatline rules flag and still
 * water's don't, as at a creek that drains to a sill at low water: the rules
 * QC gives a tidal river or lake of its tide, and six hours elsewhere. On the coast such runs are a
 * stuck gauge or one left dry, which QC should flag: Coruña, with a 1.25 m
 * tide, has 732 of them in its last year in GESLA. Null, where the values
 * can't say: under `COVERED_DAYS` days, or too coarse to fit. The flags start
 * over from the source's (`fromSource`), so the verdict doesn't depend on the
 * one QC used when they were written, and `suspect`, the source's errata
 * and adapter spans, are flagged as `requalify` flags them.
 */
export function judge(
  // `ground_m` is a source's own list field, such as USGS's, kept in the list's `extra`.
  station: Station & { ground_m?: number | null },
  rows: Observation[],
  suspect: [number, number][] = [],
): Verdict {
  // A suspect or bad value written before `source_flag` was kept may be QC's, so it can't start over; it's left out.
  const start = fromSource(
    rows.filter((r) => r.source_flag !== undefined || r.flag < Flag.suspect),
    suspect,
  );
  // Held levels aren't flatlines, so neither side judges them and they don't count as `drains`.
  const still = qc(start, { flatline_s: 48 * 3600, outliers: false, held: false });
  const flags = still.map((r) => r.flag);
  const times = still.map((r) => r.time);
  const levels = still.map((r) => r.level);
  const tide_m = tideOf({ times, levels, source: flags });
  // At a river or lake, which keeps the outlier check off tidal or not, the
  // flatline rules QC gives tidal water of this tide, so `drains` counts only
  // holds those rules would flag: where a tide under `CENTIMETER_TIDE_M` moves in
  // whole centimeters, they allow the two days still water gets, so a hold at
  // low water, as at Werkendam in the Biesbosch, makes no difference to its QC
  // and doesn't count; a hold that wavers within `FLATLINE_M` counts, as those
  // rules flag it. Elsewhere a tidal verdict also turns the outlier check on,
  // so every hold a plain six hours flags counts, values exactly equal, at an
  // estuary as at a gauge of no kind: a
  // gauge of no kind on the coast can read its zero to a few millimeters for
  // hours when it drops out or is left dry, and a tidal
  // verdict lets QC flag that.
  const river = station.kind === "river" || station.kind === "lake";
  const tide = qc(start, {
    ...(river ? qcFor({ ...station, tidal: true, tide_m }) : {}),
    outliers: false,
    held: false,
  });
  // The year to the last usable value, as `tideOf` fits it, so a flagged tail doesn't shift one measure and not the others.
  const end = still.findLast((r) => r.flag < Flag.suspect && Number.isFinite(r.level))?.time ?? 0;
  const since = end - 366 * DAY_MS;
  const usable = still.filter((r) => r.time > since && r.flag < Flag.suspect);
  const days = new Set(usable.map((r) => Math.floor(r.time / DAY_MS))).size;
  const runs = drains(still, tide, end);
  // From every stored time in the year to the last, whatever its flag, sorted and without repeats.
  const stored = [...new Set(rows.map((r) => r.time))].sort((a, b) => a - b);
  const latest = stored.at(-1) ?? 0;
  const step_s = modalStep(stored.filter((t) => t > latest - 366 * DAY_MS));
  const middle = usable.map((r) => r.level).sort((a, b) => a - b)[usable.length >> 1] ?? 0;
  const level_m = days < COVERED_DAYS ? null : middle;
  if (tide_m === null || days < COVERED_DAYS)
    return { tidal: null, tide_m, days, drains: runs, step_s, level_m };
  const offset = toSeaLevel(station);
  const aboveSea =
    offset !== null
      ? offset + middle > ABOVE_SEA_M
      : (station.ground_m ?? -Infinity) > ABOVE_SEA_M + GROUND_MARGIN_M;
  return {
    tidal: tide_m >= TIDE_M && !aboveSea && (station.kind === "coastal" || runs <= DRAINS_RUNS),
    tide_m,
    days,
    drains: runs,
    step_s,
    level_m,
  };
}

/** The most common step between sorted times, in whole seconds, the shorter on a tie; null with under two. */
export function modalStep(times: number[]): number | null {
  const counts = new Map<number, number>();
  for (let i = 1; i < times.length; i++) {
    const step = Math.round((times[i]! - times[i - 1]!) / 1000);
    if (step > 0) counts.set(step, (counts.get(step) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [step, n] of counts)
    if (best === null || n > counts.get(best)! || (n === counts.get(best)! && step < best))
      best = step;
  return best;
}

/**
 * Datums measured from mean sea level by a national survey, so a level in
 * one is a height above the sea, in the order a station's datums are read.
 * IGLD is the Great Lakes', which sit 75 to 183 m up. A local tidal datum
 * such as MSL doesn't count: upriver it sits at the water, wherever that is.
 */
const SEA_LEVEL = [
  "NAVD88",
  "NGVD29",
  "NHN",
  "NN",
  "HN",
  "NN2000",
  "NAP",
  "AOD",
  "RH2000",
  "IGN69",
  "IGLD",
  "PRVD02",
  "ODM",
];

/**
 * Meters to add to a station's levels to put them above sea level: none
 * where its datum is one (`SEA_LEVEL`), its gauge zero's height in the first
 * such datum its datums give, and null where they give none.
 */
function toSeaLevel(station: Station): number | null {
  if (SEA_LEVEL.includes(station.datum)) return 0;
  const datum = SEA_LEVEL.find((d) => d in (station.datums ?? {}));
  return datum === undefined ? null : station.datums[datum]!;
}

/**
 * What `judge`'s sea-level guard reads from a station's list: its gauge
 * zero's height above sea level (`toSeaLevel`), or else its ground's
 * (`ground_m`), or null where it has neither.
 */
export function seaLevelOf(station: Station & { ground_m?: number | null }): string | null {
  const offset = toSeaLevel(station);
  if (offset !== null) return `datum ${offset}`;
  return typeof station.ground_m === "number" ? `ground ${station.ground_m}` : null;
}

/**
 * The level a station's row measured, where it is on the zero of the station's
 * current epoch: measured in that epoch, or, in a row that names none, at a
 * station that has had one epoch only. Null otherwise.
 */
export function standingLevel(
  row: Pick<Analysis, "level_m" | "level_epoch"> | undefined,
  station: Pick<StoredStation, "epochs">,
): number | null {
  if (!row || row.level_m === null) return null;
  const stands =
    row.level_epoch === null
      ? station.epochs.length === 1
      : row.level_epoch === currentEpoch(station.epochs).id;
  return stands ? row.level_m : null;
}

/** A source's analysis by station ID; empty where there's none yet. */
export async function readAnalysis(store: string, source: string): Promise<Map<string, Analysis>> {
  const path = analysisPath(store, source);
  if (!(await exists(path))) return new Map();
  const rows = await readRows(path);
  return new Map(
    rows.map((r) => [
      String(r.id),
      {
        id: String(r.id),
        analyzed: new Date(r.analyzed as string).toISOString(),
        rules: String(r.rules),
        // A file an older build wrote without `step_s` reads as judged under no `JUDGE`, so the step is measured again.
        judge: r.judge == null || !("step_s" in r) ? null : String(r.judge),
        tidal: (r.tidal as boolean | null) ?? null,
        tide_m: (r.tide_m as number | null) ?? null,
        days: r.days === null ? null : Number(r.days),
        drains: r.drains === null ? null : Number(r.drains),
        // A file written before `step_s` was kept has no such column.
        step_s: r.step_s == null ? null : Number(r.step_s),
        // A file written before `level_m` was kept has no such column; its rows are of an earlier `JUDGE`.
        level_m: r.level_m == null ? null : Number(r.level_m),
        // A file written before `level_epoch` was kept has no such column.
        level_epoch: r.level_epoch == null ? null : Number(r.level_epoch),
        // A file written before `sea_level` was kept has no such column, so each station is judged again.
        sea_level: r.sea_level == null ? null : String(r.sea_level),
        requalified: r.requalified == null ? null : new Date(r.requalified as string).toISOString(),
      },
    ]),
  );
}

/** Stations with their analysis's `tidal` and `tide_m`, null where there's none. */
export async function withAnalysis<T extends Station>(
  store: string,
  source: string,
  stations: T[],
): Promise<T[]> {
  const analysis = await readAnalysis(store, source);
  return stations.map((s) => {
    const a = analysis.get(s.id);
    return { ...s, tidal: a?.tidal ?? null, tide_m: a?.tide_m ?? null };
  });
}

export interface AnalysisReport {
  judged: number;
  /** Stations whose QC options changed with their verdict, which need requalifying. */
  changed: { id: string; from: boolean | null; to: boolean | null; tide_m: number | null }[];
  failed: string[];
  /** Stations judged with less than they should be, such as without their errata spans. */
  warned: string[];
  /**
   * Stations judged and given a verdict, which the next run doesn't find due. One whose values
   * can't say isn't counted: it is usually judged again by every run, so it isn't progress a
   * chain of runs can count.
   */
  settled: number;
  /** Due stations not started because `until` had passed, which the next run starts with any others due. */
  left: number;
}

/**
 * Judge a source's stations that are due (`judge`), from the last two years of
 * their current epoch in the store, and write the source's analysis, keeping
 * the rows of stations not due or not judged. A station is due with no row,
 * a row under other `RULES` or `JUDGE`, no verdict, a verdict whose sea-level
 * input its list no longer gives (`seaLevelOf`), no level that stands on its
 * current epoch's zero (`standingLevel`), or a verdict older than a year, or
 * with `all`. Writes the stations whose QC options change with the
 * new verdict to `<source>/.state/history/analysis/<time>.json` and returns them.
 * With `until`, a time in epoch milliseconds, no station starts after it, and
 * the report counts those it left.
 */
export async function analyze(
  store: string,
  source: Source,
  stations: StoredStation[],
  options: { now: Date; all?: boolean; concurrency?: number; until?: number },
): Promise<AnalysisReport> {
  const id = source.metadata.id;
  const previous = await readAnalysis(store, id);
  const bounds = await readStationBounds(boundsPath(store, id));
  const now = options.now.getTime();
  const due = stations.filter((s) => {
    if (!bounds.get(s.id)?.last) return false;
    const p = previous.get(s.id);
    return (
      options.all ||
      !p ||
      p.rules !== RULES ||
      p.judge !== JUDGE ||
      p.tidal === null ||
      p.sea_level !== seaLevelOf(s) ||
      // Its level was measured on another zero than the station has now, or couldn't be measured
      // when its verdict was kept, so it's measured once its values allow.
      standingLevel(p, s) === null ||
      now - Date.parse(p.analyzed) > REJUDGE_MS
    );
  });
  // Stations this `JUDGE` already found unable to say, or unable to give a level, go last, so a
  // run stopped at `until` doesn't spend it on them again ahead of stations not yet reached.
  const tried = (s: StoredStation) => {
    const p = previous.get(s.id);
    return (
      p !== undefined &&
      (p.tidal === null || p.level_m === null) &&
      p.judge === JUDGE &&
      p.rules === RULES
    );
  };
  due.sort((a, b) => Number(tried(a)) - Number(tried(b)));
  const next = new Map(previous);
  const report: AnalysisReport = {
    judged: 0,
    settled: 0,
    changed: [],
    failed: [],
    warned: [],
    left: 0,
  };
  const listed = new Set(stations.map((s) => s.id));
  // The history too, so a run stopped partway still says which stations it changed.
  const save = async () => {
    await writeAnalysis(
      store,
      id,
      [...next.values()].filter((a) => listed.has(a.id)),
    );
    if (report.changed.length)
      await writeJsonArray(analysisHistoryPath(store, id, options.now.toISOString()), [
        {
          rules: RULES,
          judge: JUDGE,
          changed: [...report.changed].sort((a, b) => a.id.localeCompare(b.id)),
        },
      ]);
  };
  // Written every `BATCH` stations, so a run stopped partway keeps what it judged.
  let reached = 0;
  for (const batch of chunks(due, BATCH)) {
    // Nothing more is written for the batches it won't start.
    if (options.until !== undefined && Date.now() > options.until) {
      report.left += due.length - reached;
      break;
    }
    reached += batch.length;
    await pool(batch, options.concurrency ?? 8, async (station) => {
      if (options.until !== undefined && Date.now() > options.until) {
        report.left++;
        return;
      }
      try {
        const epoch = currentEpoch(station.epochs).id;
        const year = new Date(bounds.get(station.id)!.last!).getUTCFullYear();
        let rows: Observation[] = [];
        for (const y of [year - 1, year])
          rows = rows.concat(
            await readObservations(seriesPath(store, "levels", id, station.source_id, y, epoch)),
          );
        // The source's errata and adapter spans, from the epoch's whole record, as requalify reads it.
        const dir = seriesDir(store, "levels", id, station.source_id, epoch);
        // A record the source can't judge, such as one GESLA's datum-jump check
        // refuses where the store holds only part of it, is judged with the spans
        // it can give, its errata's, and a warning.
        const spans =
          (await source
            .suspect?.(station, async function* () {
              for (const y of [...(await listYears(dir))].sort((a, b) => a - b))
                yield await readObservations(`${dir}/${y}.parquet`);
            })
            .catch((error: unknown) => {
              if (!(error instanceof Unjudged)) throw error;
              report.warned.push(
                `${station.id}: judged without the spans its source can't give, such as datum jumps: ${error.message}`,
              );
              return error.spans;
            })) ?? [];
        const verdict = judge(station, rows, spans);
        const was = previous.get(station.id);
        report.judged++;
        // Values that can't say, such as a new epoch's first weeks, don't undo a
        // verdict, though new rules that reach it requalify the station under it.
        if (verdict.tidal === null && was && was.tidal !== null) {
          // Its old `judge` stays, so it's judged again once its values can say.
          // The step stands whatever the values say about the tide.
          next.set(station.id, {
            ...was,
            step_s: verdict.step_s ?? was.step_s,
            // The last level that could be measured on this zero stands, as the verdict does.
            level_m: verdict.level_m ?? standingLevel(was, station),
            level_epoch:
              verdict.level_m === null && standingLevel(was, station) === null ? null : epoch,
            // New rules that its options don't use leave its stored flags as they are.
            ...(was.rules !== RULES
              ? {
                  rules: RULES,
                  requalified: reaches(was.rules, qcFor({ ...station, ...was }))
                    ? null
                    : was.requalified,
                }
              : {}),
          });
          return;
        }
        const from = was?.tidal ?? null;
        const changed = !isDeepStrictEqual(
          qcFor({ ...station, tidal: from, tide_m: was?.tide_m ?? null }),
          qcFor({ ...station, ...verdict }),
        );
        // A first verdict, or one under new rules its options use, requalifies too: the stored years may be under rules no build has now.
        const requalify = changed || !was || reaches(was.rules, qcFor({ ...station, ...verdict }));
        next.set(station.id, {
          id: station.id,
          analyzed: options.now.toISOString(),
          rules: RULES,
          judge: JUDGE,
          ...verdict,
          // A new epoch's first value or two can't give a step, so the last one measured stands.
          step_s: verdict.step_s ?? was?.step_s ?? null,
          level_epoch: verdict.level_m === null ? null : epoch,
          sea_level: seaLevelOf(station),
          requalified: requalify ? null : was!.requalified,
        });
        if (verdict.tidal !== null) report.settled++;
        if (changed)
          report.changed.push({ id: station.id, from, to: verdict.tidal, tide_m: verdict.tide_m });
      } catch (error) {
        report.failed.push(`${station.id}: ${error instanceof Error ? error.message : error}`);
      }
    });
    await save();
  }
  // Stations no longer listed leave even when none is due.
  if (!due.length) await save();
  report.changed.sort((a, b) => a.id.localeCompare(b.id));
  return report;
}

/** A source's analysis, `rows` sorted by ID. */
export function writeAnalysis(store: string, source: string, rows: Analysis[]): Promise<void> {
  return writeTable(analysisPath(store, source), rows, FILES.analysis);
}

/**
 * Stations whose stored years aren't requalified under their verdict yet:
 * after a first verdict, one under new `RULES` that reach their QC options, or one that changed their QC.
 */
export function pending(analysis: Map<string, Analysis>): string[] {
  return [...analysis.values()].filter((a) => a.requalified === null).map((a) => a.id);
}

/** Record that `ids`' stored years are requalified under their verdicts, as of `now`. */
export async function markRequalified(
  store: string,
  source: string,
  ids: string[],
  now: Date,
): Promise<void> {
  const done = new Set(ids);
  const analysis = await readAnalysis(store, source);
  await writeAnalysis(
    store,
    source,
    [...analysis.values()].map((a) =>
      done.has(a.id) ? { ...a, requalified: now.toISOString() } : a,
    ),
  );
}

/**
 * Stations to mark requalified, given to `write` as they come once `everyMs`
 * has passed since the last write, and by `flush`, one write at a time. A
 * failed write keeps its stations for the next; `flush` returns those still
 * unwritten.
 */
export function requalifiedMarks(
  write: (ids: string[]) => Promise<void>,
  everyMs: number,
): { add(id: string): Promise<void>; flush(): Promise<string[]> } {
  let done: string[] = [];
  let last = Date.now();
  let writing = Promise.resolve();
  const flush = () => {
    const ids = done;
    done = [];
    last = Date.now();
    writing = writing.then(async () => {
      if (!ids.length) return;
      try {
        await write(ids);
      } catch (error) {
        done.push(...ids);
        console.error(
          `couldn't mark ${ids.length} stations requalified: ${error instanceof Error ? error.message : error}`,
        );
      }
    });
    return writing.then(() => [...done]);
  };
  return {
    async add(id) {
      done.push(id);
      if (Date.now() - last >= everyMs) await flush();
    },
    flush,
  };
}

/**
 * Drop the stations `held` names from a source's analysis and its history,
 * rewriting only a file that names one, as withholding needs. Returns the
 * station IDs it dropped.
 */
export async function dropAnalysis(
  store: string,
  source: string,
  held: (station: string) => boolean,
): Promise<string[]> {
  const dropped = new Set<string>();
  const analysis = await readAnalysis(store, source);
  const gone = [...analysis.keys()].filter(held);
  if (gone.length) {
    for (const station of gone) dropped.add(station);
    await writeAnalysis(
      store,
      source,
      [...analysis.values()].filter((a) => !held(a.id)),
    );
  }
  for (const file of await listFiles(analysisHistoryPath(store, source, "*"))) {
    const runs = ((await readJsonArray(file)) ?? []) as { changed: { id: string }[] }[];
    if (!runs.some((r) => r.changed.some((c) => held(c.id)))) continue;
    for (const r of runs) for (const c of r.changed) if (held(c.id)) dropped.add(c.id);
    await writeJsonArray(
      file,
      runs.map((r) => ({ ...r, changed: r.changed.filter((c) => !held(c.id)) })),
    );
  }
  return [...dropped].sort();
}
