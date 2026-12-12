/**
 * Station lists in the store: refreshing a source's list, and publishing
 * stations.parquet from every list. docs/stations.md has the design.
 */
import { isDeepStrictEqual } from "node:util";
import { currentEpoch } from "./epochs.ts";
import { correctPositions } from "./positions.ts";
import { decideKinds } from "./kinds.ts";
import {
  exists,
  anyFile,
  highestEpochs,
  listable,
  publishedSources,
  recentEpochs,
  readStationBounds,
  readPublishedEpochs,
  resolvedWith,
  readStationList,
  writeJson,
  writeJsonArray,
  writeStationList,
  writeOffsets,
  writeStations,
  writeChecks,
  writeChecksHistory,
  readChecks,
  lastWritten,
  readChecksHistory,
  readMetadata,
} from "./store/parquet.ts";
import {
  boundsPath,
  sourceSeriesFiles,
  stationDir,
  stationFiles,
  recentDayPath,
  recentDayPaths,
  RECENT_DAYS,
  historyDir,
  historyPath,
  stationListPath,
  stationsPath,
  offsetsPath,
  checksHistoryPath,
  checksPath,
  sourcesPath,
  errataPath,
  PRODUCTS,
} from "./store/paths.ts";
import type {
  Epoch,
  StoredStation,
  ListedStation,
  Source,
  SourceMetadata,
  Station,
} from "./schema.ts";
import { covers, errataOf, published, type Erratum, type Question } from "./errata.ts";
import { linkGauges, type LinkReport } from "./same-as.ts";
import { linkShifts, readLinks } from "./links.ts";
import {
  MATCHES_DIGEST,
  matchesDigest,
  readMatches,
  relaysOffset,
  type DataMatch,
} from "./matches.ts";
import { JSON_FILES, dataPackage } from "./store/files.ts";
import {
  offsetRows,
  tideStations,
  withDatums,
  type BuiltStation,
  testingLat,
  type DatumReport,
} from "./datums.ts";
import { checkRows, named, ofSources, type CheckRow } from "./checks.ts";
import {
  carriedCredit,
  changes,
  HISTORY_KEPT,
  track,
  type Identity,
  type SeenRow,
} from "./checks-history.ts";
import {
  fitDatumGaps,
  fitLats,
  readSourceFits,
  testedKey,
  type FitDatumGap,
  type SourceComparison,
  type SourceFits,
} from "./fit/datum-checks.ts";
import { readFitDatums, stationFit, type StationFit } from "./fit/datums.ts";
import { readFits } from "./fit/store.ts";
import { isDropped } from "./sources/gesla/dropped.ts";
import { backfillStatus } from "./backfilled.ts";
import {
  outOfSpan,
  readYears,
  spanFiles,
  usableShares,
  writeYears,
  type OutOfSpan,
} from "./store/years.ts";
import type { SpanFile } from "./span.ts";
import { unwrittenSplits } from "./store/splits.ts";
import { spanWindow } from "./store/recent.ts";
import { isStep, readSteps, type StepRow } from "./store/days.ts";
import { DAY_MS, settled } from "./zero-steps.ts";
import { currentAnalysis, withAnalysis } from "./store/analysis.ts";
import { mergeStationList, type EpochChange } from "./stations.ts";
import {
  dropWithheldRows,
  tooManyWithheld,
  withFiles,
  withheldReason,
  withheldStations,
} from "./withhold.ts";

/** What a refresh changed, written beside its snapshot. */
export interface RefreshReport {
  source: string;
  time: string;
  added: string[];
  retired: string[];
  /** Retired by the source itself, listed inactive, rather than dropped from its list. */
  withdrawn: string[];
  /** Decisions the source asks for even if the station was already inactive. */
  review?: string[];
  /** Withheld (`Source.withheld`): dropped from the list, with their rows in the bounds and daily files. */
  removed: string[];
  /** Removed stations whose series files are still in the store, for `ingest withhold` to delete. */
  unwithheld: string[];
  changed: { id: string; fields: string[] }[];
  epochs: EpochChange[];
  /** `POSITIONS` entries whose station the source has moved, kept where the source puts it. */
  positions: string[];
  /** `KINDS` entries whose station the source now gives a kind of its own, which it keeps. */
  kinds: string[];
}

export interface RefreshOptions {
  now: string;
  /** Accept more epochs opening at once than the guard allows, after a person checked them. */
  acceptEpochs?: boolean;
  /** Accept withholding more stations than `withholdLimit` allows, after a person checked the rule. */
  acceptWithheld?: boolean;
}

/** Why a refresh kept the previous list, as an error the caller reports. */
export class Refused extends Error {}

/** A failure after the refresh wrote the new list, so the store has it, with the refresh's report. */
export class AfterWrite extends Error {
  readonly report: RefreshReport;
  constructor(message: string, report: RefreshReport) {
    super(message);
    this.report = report;
  }
}

/**
 * Refresh one source's list in `store`: fetch, merge, check, snapshot the
 * previous list and write the new one. Throws `Refused`, writing nothing, when
 * a guard fails.
 */
export async function refreshSource(
  store: string,
  source: Source,
  options: RefreshOptions,
): Promise<{ stations: StoredStation[]; report: RefreshReport }> {
  const id = source.metadata.id;
  const listPath = stationListPath(store, id);
  const stored = await readStationList(listPath);
  // A list that went missing would read as an empty store, and rebuild every station.
  if (!stored && (await hasHistory(store, id))) throw new Refused(lostList(store, id));
  if (!stored && (await publishedWithoutList(store, id)))
    throw new Refused(unlistedPublished(store, id));
  // Nor is a store with the source's series a new source: a list started from
  // the fetch would forget what the old one carried forward, such as USACE's
  // series picks, and write another series into the same files.
  if (!stored && (await hasSeries(store, id)))
    throw new Refused(
      `the store has ${id} series but no list or history for it; copy ${stationListPath("", id)} in from a snapshot or another store, such as the public one at https://stillwell.openwaters.io, rather than start one from the fetch`,
    );
  const held = (s: Pick<Station, "id">) => withheldReason(source, s.id) !== null;
  // A withheld station leaves the list, rather than stay inactive like one the source stopped listing.
  const removed = (stored ?? []).filter(held);
  const previous = (stored ?? []).filter((s) => !held(s));
  const tooMany = tooManyWithheld(id, removed.length, stored?.length ?? 0);
  if (tooMany && !options.acceptWithheld) throw new Refused(tooMany);

  const positioned = correctPositions(await source.stations(previous));
  const kinds = decideKinds(id, positioned.stations, previous);
  const listing = { stations: kinds.stations, stale: positioned.stale };
  const stale = listing.stale;
  const fetched = listing.stations.filter((s) => !held(s));
  if (!fetched.length) throw new Refused("listed no stations");
  const stray = fetched.find((s) => s.source !== id || !s.source_id);
  if (stray) throw new Refused(`${stray.id} isn't a ${id} station with a code`);
  const shrunk = shrankSharply(previous, fetched);
  if (shrunk) throw new Refused(shrunk);

  const options_ = {
    now: options.now,
    offsets: source.metadata.utc_offsets ?? ([0, 0] as [number, number]),
    archive: source.metadata.archive,
    decisions: source.overrides?.epochs ?? {},
    splits: source.overrides?.splits ?? {},
    restarts: source.overrides?.restarts ?? {},
    seriesChanged: source.seriesChanged?.bind(source),
  };
  const { stations, changes } = mergeStationList(previous, fetched, options_);
  // A fetch whose stations all lack a datum merges to nothing for a new source.
  if (!stations.length) throw new Refused("listed no stations with a datum");
  await renumberAboveFiles(store, stations, previous);
  // Splits are decisions reviewed with the code, so they don't count against the limit on what the source reports.
  const opened = changes.filter((c) => (c.event === "opened" || c.event === "held") && !c.bySplit);
  // A station already held isn't a new change.
  const limit = Math.max(5, Math.floor(previous.length * 0.02));
  if (opened.length > limit && !options.acceptEpochs)
    throw new Refused(
      `${opened.length} stations changed datum at once (limit ${limit}): ${opened.map((c) => c.id).join(", ")}; check them and rerun with --accept-epochs`,
    );

  // A GESLA record dropped for holding another gauge's values was a decision in `isDropped`, not the source's.
  const listedInactive = new Set(
    fetched
      .filter((s) => s.status === "inactive" && !(s.source === "gesla" && isDropped(s.source_id)))
      .map((s) => s.id),
  );
  const report = {
    ...reportOf(id, options.now, previous, stations, changes, listedInactive),
    removed: removed.map((s) => s.id),
    // Every withheld station the store has known, not only those this refresh
    // removes, so the report keeps asking for `withhold` until it runs. Read
    // before the snapshot, so the report it stores has them.
    unwithheld: source.withheld
      ? await withFiles(store, id, (await withheldStations(store, source, { files: false })).ids)
      : [],
    positions: stale,
    kinds: kinds.stale,
  };
  const review = fetched.flatMap((s) => (s.review ? [`${s.id}: ${s.review}`] : []));
  if (review.length) report.review = review;
  // The list it read goes to history before it's replaced, without withheld
  // stations. A new source's snapshot, its empty list, goes after its first
  // list instead, so a run cut short between the two can't leave history with
  // no list to refuse on.
  const snapshot = async () => {
    await writeStationList(historyPath(store, id, options.now, "parquet"), previous);
    await writeJsonArray(historyPath(store, id, options.now, "json"), [report]);
  };
  if (stored) await snapshot();
  // A new source has no files yet, so its years start empty and every run keeps
  // them. Before its list, so a failure here leaves it new for the next refresh.
  if (!stored) await writeYears(store, id, []);
  await writeStationList(listPath, stations);
  if (!stored) await snapshot();
  try {
    await dropWithheldRows(store, source);
  } catch (error) {
    throw new AfterWrite(
      `wrote the new list, but couldn't drop withheld stations' rows (${error instanceof Error ? error.message : String(error)}); run \`ingest withhold ${id}\``,
      report,
    );
  }
  return { stations, report };
}

/**
 * A new epoch takes an `id` above any epoch directory already in the store, or
 * any epoch the daily files of the last `RECENT_DAYS` have rows for, so one restored from a
 * snapshot never reuses another's files or rows.
 */
async function renumberAboveFiles(
  store: string,
  stations: StoredStation[],
  previous: StoredStation[],
): Promise<void> {
  const before = new Map(previous.map((s) => [s.id, new Set(s.epochs.map((e) => e.id))]));
  const changed = stations.filter((s) => {
    const known = before.get(s.id);
    return s.epochs.some((e) => !known?.has(e.id));
  });
  if (!changed.length) return;
  // Every product, not only the ones a station lists now: one it dropped may
  // still have files under an epoch id. A source's first refresh has every
  // station new, and one listing per product beats one per station; a few
  // stations are cheaper one by one.
  const patterns =
    changed.length > 50
      ? PRODUCTS.map((p) => sourceSeriesFiles(store, p, changed[0]!.source))
      : changed.flatMap((s) => PRODUCTS.map((p) => stationFiles(store, p, s.source, s.source_id)));
  const onDiskOf = await highestEpochs(patterns);
  const inRecent = await recentEpochs(
    recentDayPaths(store, changed[0]!.source, Date.now(), RECENT_DAYS),
  );
  for (const station of changed) {
    const known = before.get(station.id) ?? new Set<number>();
    const fresh = station.epochs.filter((e) => !known.has(e.id));
    const onDisk = Math.max(
      inRecent.get(station.id) ?? 1,
      ...PRODUCTS.map(
        (p) => onDiskOf.get(stationDir(store, p, station.source, station.source_id)) ?? 1,
      ),
    );
    // A station new to the list with no later epochs on disk starts at 1.
    if (!known.size && onDisk === 1) continue;
    let next = Math.max(onDisk + 1, ...[...known].map((n) => n + 1));
    for (const epoch of fresh) epoch.id = Math.max(epoch.id, next++);
  }
}

/**
 * Rebuild `stations.parquet`, `offsets.parquet`, `checks.parquet`, `checks-history.parquet`, `sources.json` and `errata.json` in `store`, with
 * `datapackage.json` and the JSON Schemas that define them (`src/store/files.ts`), from the lists of
 * `all`, the sources it holds, their bounds, and their inventories' flag counts for `rank`. A source in `expected` that
 * has no list, because it went missing, stops the rebuild, which would
 * otherwise drop its stations from what the store publishes; it returns the
 * missing ones. A source in neither is new, and
 * joins once it has a list. Stations sharing a gauge are linked and given a
 * preferred series as the file is built (`src/same-as.ts`), and the result
 * says what was linked. Each station carries the IDs of its `errata`, and
 * `errata.json` those of the sources the store holds (each source's
 * `errata.ts`, read by `src/errata.ts`); the result names any station an erratum or a
 * question to an agency lists that a source in the store doesn't, a typo or a station since
 * removed. Questions aren't published. `now` is the time a finding this
 * publish is the first to find, or to clear, gets (`src/checks-history.ts`).
 */
export async function publishStations(
  store: string,
  all: Source[],
  expected: string[],
  errata: Erratum[],
  questions: Pick<Question, "id" | "stations">[] = [],
  now: string = new Date().toISOString(),
): Promise<
  | {
      count: number;
      links: LinkReport;
      datums: DatumReport;
      /** The rows written to `checks.parquet`, how many were left out for naming another source's or a withheld station, and how many this publish found for the first time, found again after they had cleared, and cleared. */
      checks: {
        rows: SeenRow[];
        otherSource: number;
        withheld: number;
        changes: { fresh: number; returned: number; cleared: number };
      };
      /** For each source with a tidal station, what the comparison of datums with fits covered. */
      fitComparisons: SourceComparison[];
      unknownErrata: string[];
      /** Each erratum given by a rule, its stations and how many of them are carried from the last publish because nothing the rule reads decides them, as a list that holds no fact for it or a pair `matches` measured too little. */
      carried: Map<string, { stations: number; carried: number }>;
      /** Stations published with their earlier epochs, since their new ones aren't written yet, with why. */
      waiting: Map<string, string>;
    }
  | { missing: string[] }
> {
  // The epochs readers have now, which a station keeps until its new ones are written.
  const earlier = await readPublishedEpochs(stationsPath(store));
  const built = await builtStations(store, all, expected, earlier?.epochs);
  if ("missing" in built) return built;
  const { gauges, linked, datums, sourceFits, listed, report, steps, since, waiting, spans } =
    built;
  const { unread: inventoriesUnread, files, matches, stored, lats } = built;
  // A store's errata are its own sources' and those listing their copies; a restricted source's stay out of the public store, even where a public copy is listed.
  const held = new Set(listed.map((s) => s.metadata.id));
  // A source not passed in, such as a restricted one when publishing the public store, counts as restricted.
  const open = new Set(
    all.filter((s) => s.metadata.license.redistribution).map((s) => s.metadata.id),
  );
  // An erratum given by a rule takes its stations from the lists, as the adapter recorded its facts, from what
  // `matches` measured of a copy's clock, and from each station's year files' counts of levels outside the span,
  // which only publish gives a rule.
  const offsets = relaysOffset(gauges, matches);
  const facts = gauges.map((s) => ({
    ...s,
    relays_offset: offsets.get(s.id) ?? null,
    ...(files.has(s.id) ? { span_files: files.get(s.id) } : {}),
  }));
  // Read after the epochs above, from the same file: one that can't be read stops publish there, before anything is written.
  const ruled = await resolvedWith(stationsPath(store), errata, facts);
  // The findings as the last publish left them, read before anything is written too. A store that has neither
  // file has none. One file without the other is a loss, which the times can't be carried across; a
  // `checks.parquet` without times and no history is a store before its first publish that keeps them.
  const [hasChecks, hasHistory] = [
    await exists(checksPath(store)),
    await exists(checksHistoryPath(store)),
  ];
  const before = {
    rows: hasChecks ? await readChecks(checksPath(store)) : [],
    past: hasHistory ? await readChecksHistory(checksHistoryPath(store)) : [],
  };
  const kept = hasChecks && HISTORY_KEPT in (await readMetadata(checksPath(store)));
  // When the last publish found its findings, for rows of a file that doesn't say.
  const written = hasChecks ? new Date(await lastWritten(checksPath(store))).toISOString() : null;
  const lost =
    hasHistory && !hasChecks
      ? "checks.parquet is missing beside its history, so each finding the history doesn't hold is first seen now"
      : kept && !hasHistory
        ? "checks-history.parquet is missing, so the findings that had cleared are forgotten"
        : hasHistory && !kept
          ? "checks.parquet was last written by a build that keeps no times, so its findings have no first_seen, and the ones that cleared meanwhile aren't in the history"
          : null;
  if (lost) console.warn(`::warning::${lost}`);
  // A rule's stations that nothing it reads decides, which keep what was last published, for the sources this store holds.
  const carried = new Map(
    ruled.flatMap((e) => {
      const rule = e.rule;
      if (!rule || !held.has(e.source)) return [];
      const at = new Set(e.stations);
      const kept = facts.filter(
        (s) => at.has(s.id) && rule.test(s as unknown as Record<string, unknown>, e) === null,
      );
      return [[e.id, { stations: at.size, carried: kept.length }] as const];
    }),
  );
  const shown = ruled
    .filter(
      (e) =>
        held.has(e.source) || (open.has(e.source) && [...held].some((source) => covers(e, source))),
    )
    // A copy in another store, such as a restricted source's, isn't named here.
    .map((e) => ({
      ...e,
      stations: e.stations && e.stations.filter((id) => held.has(id.slice(0, id.indexOf("/")))),
    }));
  for (const station of linked) station.errata = errataOf(station, shown);
  // Files written one after the other: if a later write fails, they're from
  // different publishes until the next one.
  await writeOffsets(offsetsPath(store), linked.flatMap(offsetRows));
  // What linking and datums found, naming only this store's stations, as `shown` does, and none withheld.
  const withheld = (id: string) => listed.some((s) => withheldReason(s, id) !== null);
  const fits: { gaps: FitDatumGap[] } = { gaps: [] };
  const fitComparisons: SourceComparison[] = [];
  const tested: string[] = [];
  for (const source of listed) {
    const id = source.metadata.id;
    // Only a station whose levels carry a tide is compared, so a source with none has nothing to read.
    const tidal = linked.filter((s) => s.source === id && s.tidal === true);
    const read = sourceFits.get(id);
    if (!tidal.length || !read) continue;
    const { gaps, comparison, tested: reached } = fitDatumGaps(id, tidal, read, waiting);
    fits.gaps.push(...gaps);
    tested.push(...reached);
    fitComparisons.push(comparison);
  }
  const zeroSteps = await settledSteps(store, listed, linked, shown, waiting, stored);
  const checks = checkRows(
    report,
    datums,
    held,
    withheld,
    fits,
    { spans, unread: inventoriesUnread },
    zeroSteps,
  );
  // A finding this publish couldn't look for isn't cleared: a listed station's levels outside the span while its
  // source's inventory can't be read, a datum the comparison with the fit didn't reach, a chart surface the fit
  // can't test, a pair `matches` holds no row for, and a group or a link by levels while `matches` holds no pair.
  const stationOf = new Map(linked.map((s) => [s.id, s]));
  const compared = new Set(matches.flatMap((m) => [`${m.a} ${m.b}`, `${m.b} ${m.a}`]));
  const datumsTested = new Set(tested);
  const unchecked = (row: Identity) => {
    if (!named(row).every((id) => stationOf.has(id))) return false;
    const station = stationOf.get(row.station)!;
    switch (row.finding) {
      case "out_of_span":
        return inventoriesUnread.has(station.source);
      // A station whose levels carry no tide, or that no longer has the offset, has nothing left to compare.
      case "datum_differs_from_fit":
        return (
          station.tidal !== false &&
          typeof station.datums[row.datum ?? ""] === "number" &&
          !datumsTested.has(testedKey(row.station, row.datum ?? ""))
        );
      case "chart_datum_above_lat":
        return (
          station.tidal !== false &&
          typeof station.datums[row.datum ?? ""] === "number" &&
          testingLat(lats, row.station) === undefined
        );
      case "levels_differ":
      case "levels_shifted":
        return !compared.has(`${row.station} ${row.other}`);
      // With no pair compared at all, as when `matches.parquet` is missing, links by levels aren't made, nor the groups they join.
      case "link_skipped":
        return row.how === "data" && matches.length === 0;
      case "group_wide":
        return matches.length === 0;
      // A step at a station the scan didn't reach, or of a source whose steps can't be read, wasn't looked for.
      case "level_across_gap":
      case "datum_jump":
        return (
          zeroSteps.unread.has(station.source) ||
          (zeroSteps.unscanned.get(station.source)?.includes(row.station) ?? false)
        );
      default:
        return false;
    }
  };
  const tracked = track(checks.rows, { ...before, written }, now, {
    unchecked,
    credit: (row) => carriedCredit(row, stationOf.get(row.station)),
    ours: (row) => ofSources(row, held) && !named(row).some(withheld),
    untimed: hasChecks && !kept,
  });
  // The history before and after `checks.parquet`, so a publish that stops between leaves every finding in a file.
  await writeChecksHistory(checksHistoryPath(store), tracked.interim);
  await writeChecks(checksPath(store), tracked.rows, { [HISTORY_KEPT]: "kept" });
  await writeChecksHistory(checksHistoryPath(store), tracked.past);
  // The measured step stands in for an interval the source doesn't give in the published file
  // only, after ranking and pairing, which read the source's own, as ingest does. The digest of
  // the pairs read lets a check tell whether it reads the same matches.parquet.
  await writeStations(
    stationsPath(store),
    linked.map((s) =>
      s.interval_s === null && steps.has(s.id) ? { ...s, interval_s: steps.get(s.id)! } : s,
    ),
    { [MATCHES_DIGEST]: matchesDigest(matches) },
  );
  await writeJsonArray(
    sourcesPath(store),
    listed.map((s) =>
      sourceEntry(
        s.metadata,
        linked.filter((st) => st.source === s.metadata.id),
        since.get(s.metadata.id),
      ),
    ),
  );
  await writeJsonArray(errataPath(store), published(shown));
  // The definition of every file above, for readers (src/store/files.ts).
  await writeJson(`${store}/datapackage.json`, dataPackage());
  for (const [path, schema] of Object.entries(JSON_FILES))
    await writeJson(`${store}/${path.replace(/\.json$/, ".schema.json")}`, schema);
  const ids = new Set(linked.map((s) => s.id));
  // A withheld station is gone on purpose, though an erratum may still name it.
  const unknownErrata = [...errata, ...questions].flatMap((e) =>
    (e.stations ?? [])
      .filter((id) => held.has(id.slice(0, id.indexOf("/"))) && !ids.has(id) && !withheld(id))
      .map((id) => `${e.id} ${id}`),
  );
  return {
    count: linked.length,
    links: report,
    datums,
    checks: { ...checks, rows: tracked.rows, changes: changes(tracked, now) },
    fitComparisons,
    unknownErrata,
    carried,
    waiting,
  };
}

/**
 * The stations in `store`'s lists, with their bounds and analysis, linked
 * (`linkGauges`), as `stations.parquet` is built from them, with the step
 * analysis measured for each station whose source gives no interval; or the
 * sources in `expected` that have no list. Given the `published` epochs, a
 * station whose listed epochs move times to files not yet written
 * (`unwrittenSplits`) keeps its published ones, and is named in `waiting`.
 */
async function linkedStations(
  store: string,
  all: Source[],
  expected: string[],
  published?: Map<string, Epoch[]>,
): Promise<
  | {
      gauges: StoredStation[];
      listed: Source[];
      report: LinkReport;
      /** Each station's measured step where its source gives no interval. */
      steps: Map<string, number>;
      /** The middle level of each station's last year of levels, where its analysis has one. */
      levels: Map<string, number>;
      /** Each source's `backfillStatus` `since`, absent where it isn't known. */
      since: Map<string, number | null>;
      waiting: Map<string, string>;
      /** The pairs `matches` compared, which linked them. */
      matches: DataMatch[];
      /** The listed stations whose sources sent levels outside the span. */
      spans: Map<string, OutOfSpan>;
      /** Each source whose inventory couldn't be read, with its listed stations, sorted. */
      unread: Map<string, string[]>;
      /** The year files of each listed station of a source whose inventory was read, for a rule over their counts (`spanFiles`). */
      files: Map<string, SpanFile[]>;
      /** The station epochs with a year file, as `<id> <epoch>`, of each source whose inventory was read. */
      stored: Map<string, Set<string>>;
    }
  | { missing: string[] }
> {
  const stations: StoredStation[] = [];
  const stored = new Map<string, Set<string>>();
  const spans = new Map<string, OutOfSpan>();
  const unread = new Map<string, string[]>();
  const files = new Map<string, SpanFile[]>();
  const listed: Source[] = [];
  const missing: string[] = [];
  const usable = new Map<string, number>();
  const steps = new Map<string, number>();
  const levels = new Map<string, number>();
  const since = new Map<string, number | null>();
  const waiting = new Map<string, string>();
  const now = Date.now();
  for (const source of all) {
    const list = await readStationList(stationListPath(store, source.metadata.id));
    if (!list) {
      if (expected.includes(source.metadata.id)) missing.push(source.metadata.id);
      continue;
    }
    listed.push(source);
    const bounds = await readStationBounds(boundsPath(store, source.metadata.id));
    const analysis = await currentAnalysis(store, source.metadata.id, source.flaggedSpans, bounds);
    let kept = withoutWithheld(source, list).map((s) => ({
      ...s,
      ...bounds.get(s.id),
      tidal: analysis.get(s.id)?.tidal ?? null,
      tide_m: analysis.get(s.id)?.tide_m ?? null,
    }));
    if (published) {
      const unwritten = await unwrittenSplits(
        store,
        source.metadata.id,
        kept,
        published,
        now,
        source.overrides?.withdrawn,
      );
      for (const [id, why] of unwritten) waiting.set(id, why);
      kept = kept.map((s) => (unwritten.has(s.id) ? asPublished(s, published.get(s.id)!) : s));
    }
    // Readers' business, not publishing's, so a file that can't be read leaves it unknown.
    const status = await backfillStatus(store, source, kept, now).catch((error: unknown) => {
      console.warn(`${source.metadata.id}: no backfill status: ${String(error)}`);
      return null;
    });
    if (status) since.set(source.metadata.id, status.since);
    stations.push(...kept.map((s) => ({ ...s, missing_years: status?.missing.get(s.id) ?? null })));
    for (const s of list) {
      const step = analysis.get(s.id)?.step_s;
      if (s.interval_s === null && step != null) steps.set(s.id, step);
      const level = analysis.get(s.id)?.level_m;
      if (level != null) levels.set(s.id, level);
    }
    // An inventory that can't be read doesn't stop publishing. Its stations count as having a
    // record, whole, so `rank` never demotes one for a read that failed, and have no levels
    // counted outside the span, which `unread` names for checks.parquet. A missing one is a loss,
    // since a refresh writes one for every source: it ranks as an empty inventory does, and
    // `unread` names it too. One that exists with no rows is read, with nothing counted.
    let lost = false;
    const years = await readYears(store, source.metadata.id).then(
      (rows) => {
        if (!rows) {
          lost = true;
          console.warn(
            `${source.metadata.id}: the inventory file is missing, so no levels outside the span are counted`,
          );
        }
        return [...(rows?.values() ?? [])];
      },
      (error: unknown) => {
        console.warn(
          `${source.metadata.id}: ranking without the inventory, and counting no levels outside the span: ${String(error)}`,
        );
        return null;
      },
    );
    const shares = years ? usableShares(years) : new Map(kept.map((s) => [s.id, 1] as const));
    for (const [id, share] of shares) usable.set(id, share);
    // Only listed stations, so a station a list dropped, whose rows may stay, is named nowhere, each
    // file counted within its epoch as published, a rejected epoch's in its own span, as readers still
    // serve it: the `out_of_span` rows and the fill-value rule read the same windows (`spanWindow`).
    const epochs = new Map(kept.map((s) => [s.id, s.epochs]));
    const window = (id: string, epoch: number) => {
      const list = epochs.get(id);
      return list ? spanWindow(list, epoch).window : null;
    };
    const counts = outOfSpan(years ?? [], window);
    for (const [id, found] of counts) spans.set(id, found);
    // An inventory that is missing or couldn't be read decides no rule: its stations keep what was last published.
    if (years && !lost)
      stored.set(
        source.metadata.id,
        new Set(
          years.flatMap((r) => (r.epoch !== null && r.year !== null ? [`${r.id} ${r.epoch}`] : [])),
        ),
      );
    if (years && !lost)
      for (const [id, found] of spanFiles(years, [...epochs.keys()], (id, epoch) =>
        spanWindow(epochs.get(id)!, epoch),
      ))
        files.set(id, found);
    if ((!years || lost) && kept.length)
      unread.set(source.metadata.id, kept.map((s) => s.id).sort());
  }
  if (missing.length || !listed.length) return { missing };
  const matches = await readMatches(store);
  const { stations: gauges, report } = linkGauges(stations, new Date(), usable, matches);
  return {
    gauges,
    listed,
    report,
    steps,
    levels,
    since,
    waiting,
    matches,
    spans,
    unread,
    files,
    stored,
  };
}

/**
 * The zero steps of each listed source's `steps.parquet` at its listed
 * stations that no erratum in `errata` or epoch of the station settles
 * (`settled` in src/zero-steps.ts), the listed stations of each source whose
 * steps are missing or can't be read, which don't stop publishing, and those
 * its last scan didn't reach, or with an epoch that has year files in the
 * inventory and no `scanned` mark, listed or written since. A step in an epoch the station no longer lists,
 * or a held or rejected one, which the scan doesn't read, is left out. A
 * station `waiting` for its new epochs' files is published on its old epochs,
 * which the scan, reading the list, didn't read: it counts as not scanned.
 * Prints how many each source's errata and epochs settled.
 */
async function settledSteps(
  store: string,
  listed: Source[],
  stations: StoredStation[],
  errata: Erratum[],
  waiting: ReadonlyMap<string, string>,
  stored: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<{
  found: StepRow[];
  unread: Map<string, string[]>;
  unscanned: Map<string, string[]>;
}> {
  const found: StepRow[] = [];
  const unread = new Map<string, string[]>();
  const unscanned = new Map<string, string[]>();
  for (const source of listed) {
    const id = source.metadata.id;
    const own = new Map(stations.filter((s) => s.source === id).map((s) => [s.id, s]));
    const steps = await readSteps(store, id).catch((error: unknown) => {
      console.warn(`${id}: the zero steps couldn't be read: ${String(error)}`);
      return null;
    });
    if (!steps) {
      if (own.size) unread.set(id, [...own.keys()].sort());
      continue;
    }
    let [counted, byErratum, byEpoch] = [0, 0, 0];
    const notScanned = new Set<string>();
    // An epoch with year files and no `scanned` mark was listed or written since the scan.
    const scannedEpochs = new Set(
      steps.flatMap((s) => (s.rule === "scanned" ? [`${s.station} ${s.epoch}`] : [])),
    );
    const files = stored.get(id);
    const marked = new Set(steps.map((s) => s.station));
    for (const step of steps) {
      const station = own.get(step.station);
      if (!station || !isStep(step)) {
        if (station && step.rule === "unscanned") notScanned.add(step.station);
        continue;
      }
      if (waiting.has(step.station)) {
        notScanned.add(step.station);
        continue;
      }
      const epoch = station.epochs.find((e) => e.id === step.epoch);
      if (!epoch || epoch.state === "held" || epoch.state === "rejected") continue;
      counted++;
      const by = settled(
        {
          rule: step.rule,
          day: Date.parse(step.since) / DAY_MS,
          before: Date.parse(step.before) / DAY_MS,
        },
        station,
        errata,
      );
      if (!by) found.push(step);
      else if ("erratum" in by) byErratum++;
      else byEpoch++;
    }
    for (const [station, { epochs }] of own) {
      const since = epochs.some(
        (e) =>
          e.state !== "held" &&
          e.state !== "rejected" &&
          files?.has(`${station} ${e.id}`) &&
          !scannedEpochs.has(`${station} ${e.id}`),
      );
      // Without the inventory, a station with no row at all was listed since the scan or has no
      // year files, which can't be told apart, so it counts as not scanned.
      const unmarked =
        !files &&
        !marked.has(station) &&
        epochs.some((e) => e.state !== "held" && e.state !== "rejected");
      if (waiting.has(station) || since || unmarked) notScanned.add(station);
    }
    if (notScanned.size) unscanned.set(id, [...notScanned].sort());
    if (counted || notScanned.size)
      console.log(
        `${id}: ${counted} zero steps at listed stations, ${notScanned.size} stations not scanned, ${byErratum} steps settled by an erratum and ${byEpoch} by an epoch`,
      );
  }
  return { found, unread, unscanned };
}

/**
 * A station with its published epochs, and the datum and offsets of the
 * current one, which the list's current epoch replaces: a change can move the
 * offsets under the same label, as a split with `new_offsets` does.
 */
function asPublished<T extends StoredStation>(station: T, epochs: Epoch[]): T {
  const current = currentEpoch(epochs);
  return { ...station, epochs, datum: current.datum, datums: current.datums };
}

/**
 * The stations of `store`'s lists as `publishStations` publishes them, linked
 * and with their datums, before errata and the fields a publish adds to each
 * row; or the sources in `expected` that have no list. It reads the store and
 * writes nothing, so a check can compare what a publish would write with what
 * the store holds (`scripts/datums-check.ts`).
 */
export async function builtStations(
  store: string,
  all: Source[],
  expected: string[],
  earlier?: Map<string, Epoch[]>,
) {
  const built = await linkedStations(store, all, expected, earlier);
  if ("missing" in built) return built;
  const { gauges, listed, report, steps, since, waiting, matches, spans, unread, files, stored } =
    built;
  // Each source's fits, read once: they give the stations their sets and test the fixed chart
  // surfaces here, and publish compares them with the datums.
  const sourceFits = await readFitsOf(store, listed);
  const fits = stationFits(gauges, sourceFits, built.levels);
  const lats = fitLats(gauges, sourceFits, waiting);
  const { stations: linked, report: datums } = withDatums(
    gauges,
    await tideStations(),
    linkShifts(await readLinks(store), gauges),
    fits,
    lats,
  );
  return {
    gauges,
    linked,
    datums,
    fits,
    lats,
    sourceFits,
    listed,
    report,
    steps,
    since,
    waiting,
    matches,
    spans,
    unread,
    files,
    stored,
  };
}

/**
 * The stations `links` measures pairs from: as publish builds them, with the
 * offsets carried through shared references but none through measured
 * shifts, so a pair is chosen by the offsets its stations have without it.
 */
export async function stationsToMeasure(store: string, all: Source[]): Promise<BuiltStation[]> {
  return (await toMeasure(store, all)).stations;
}

/**
 * `stationsToMeasure`, with the pairs an ID names more than `ID_KM` apart
 * (`declared`), which `matches` compares so their levels can vouch for the ID.
 * A station keeps its published epochs until its new ones are written, as at
 * publish. `matches` compares levels alone, so with `fits: false` no fit is
 * read and no fixed chart surface is tested.
 */
export async function toMeasure(
  store: string,
  all: Source[],
  { fits = true }: { fits?: boolean } = {},
): Promise<{ stations: BuiltStation[]; declared: [string, string][] }> {
  const earlier = await readPublishedEpochs(stationsPath(store));
  const built = await linkedStations(store, all, [], earlier?.epochs);
  if ("missing" in built) return { stations: [], declared: [] };
  // A pair is chosen by what its stations have of their own. Without a source's fit files a
  // pair only its fits tell apart isn't chosen this month and keeps its last row; the monthly
  // files never wait on them.
  // The fits also test the fixed chart surfaces as publish does, so the same surfaces are refused and carried.
  const sourceFits = fits
    ? await readFitsOf(store, built.listed, (source, error) =>
        console.warn(`${source}: measuring without its fits' datums: ${String(error)}`),
      )
    : new Map<string, SourceFits>();
  return {
    stations: withDatums(
      built.gauges,
      await tideStations(),
      undefined,
      stationFits(built.gauges, sourceFits, built.levels),
      fitLats(built.gauges, sourceFits, built.waiting),
    ).stations,
    declared: built.report.far,
  };
}

/**
 * The fits and their datums of each source a store holds, by source. A file
 * that can't be read throws, since publishing without it would take every
 * set of its source away, unless `unread` takes the error, and then the
 * source has none.
 */
async function readFitsOf(
  store: string,
  listed: Source[],
  unread?: (source: string, error: unknown) => void,
): Promise<Map<string, SourceFits>> {
  const all = new Map<string, SourceFits>();
  for (const { metadata } of listed) {
    try {
      all.set(metadata.id, await readSourceFits(store, metadata.id));
    } catch (error) {
      if (!unread) throw error;
      unread(metadata.id, error);
    }
  }
  return all;
}

/**
 * What each fitted station's fit gives `stations.parquet` (`stationFit`), by
 * station ID. A source's rows are taken only with its fits, which say whether
 * each row is still the station's. `levels` holds the middle level of each
 * station's last year of levels, which a set must stand near.
 */
function stationFits(
  stations: StoredStation[],
  read: ReadonlyMap<string, SourceFits>,
  levels: ReadonlyMap<string, number>,
): Map<string, StationFit> {
  const all = new Map<string, StationFit>();
  for (const s of stations) {
    const fits = read.get(s.source);
    if (fits?.fits.has(s.id))
      all.set(
        s.id,
        stationFit(s, fits.fits.get(s.id), fits.datums.get(s.id), levels.get(s.id) ?? null),
      );
  }
  return all;
}

/**
 * Metadata that is ingest's business, not part of a source's terms, so
 * `sources.json` leaves it out: offsets, the archive's reference, the datum
 * names datums.ts reads, and which jobs and poller run for the source. `finalizes` stays in, since it
 * tells a reader whether the source's `preliminary` values will ever change.
 */
const INGEST_ONLY = new Set([
  "utc_offsets",
  "archive",
  "hourly",
  "empty_means_none",
  "skip_empty",
  "poller",
  "chart_datum",
  "datum_aliases",
]);

/**
 * A source's entry in `sources.json`: its metadata less what only ingest uses,
 * the number of its `stations` that are active, and its `backfill`, from
 * `since` and the stations' `missing_years`, null where `since` isn't known.
 * `license.commercial_use` is true only where every station allows it,
 * inactive ones too, since their series stay.
 */
export function sourceEntry(
  metadata: SourceMetadata,
  stations: Pick<Station, "status" | "commercial_use" | "missing_years">[],
  since?: number | null,
): object {
  const judged = stations.filter((st) => st.missing_years);
  const complete = judged.filter((st) => !st.missing_years!.length).length;
  return {
    ...Object.fromEntries(Object.entries(metadata).filter(([key]) => !INGEST_ONLY.has(key))),
    prominent_notice: metadata.prominent_notice === true,
    license: {
      ...metadata.license,
      commercial_use: metadata.license.commercial_use && stations.every((st) => st.commercial_use),
    },
    settles_after_months: metadata.settles_after_months ?? null,
    settles_basis: metadata.settles_basis ?? null,
    stations: stations.filter((st) => st.status === "active").length,
    backfill:
      since === undefined ? null : { since, complete, incomplete: judged.length - complete },
  };
}

/** A source's list from the store, with each station's analysis (`withAnalysis`), or an error naming what to run. */
export async function listOf(store: string, source: Source): Promise<StoredStation[]> {
  const sourceId = source.metadata.id;
  const list = await readStationList(stationListPath(store, sourceId));
  if (!list && (await hasHistory(store, sourceId))) throw new Error(lostList(store, sourceId));
  if (!list)
    throw new Error(
      `No station list for ${sourceId} in ${store}; run \`stations ${sourceId}\` to start it`,
    );
  return withAnalysis(store, sourceId, withoutWithheld(source, list), source.flaggedSpans);
}

/** A list without withheld stations, which one not refreshed since they were withheld still has. */
export function withoutWithheld(source: Source, list: StoredStation[]): StoredStation[] {
  return list.filter((s) => withheldReason(source, s.id) === null);
}

/**
 * A source's list from the store, with each station's analysis, or null for a source whose list was never
 * started, such as one registered since the last Monthly refresh. A list that
 * existed and is gone, or series with no list, are still errors. Over HTTP, which can't list files, a list
 * counts as having existed when the published `stations.parquet` names the source, and series as a daily file of the last `RECENT_DAYS`.
 */
export async function startedListOf(
  store: string,
  source: Source,
): Promise<StoredStation[] | null> {
  const sourceId = source.metadata.id;
  const list = await readStationList(stationListPath(store, sourceId));
  if (list)
    return withAnalysis(store, sourceId, withoutWithheld(source, list), source.flaggedSpans);
  // HTTP can't list the history or series files, so a reader there checks the published list and the daily
  // files; a list lost before its source was first published reads as never started.
  if (!listable(store)) {
    // Every store has a stations.parquet once it publishes, so none means a wrong store URL.
    if (!(await exists(stationsPath(store)))) throw new Error(`no ${stationsPath(store)}`);
    if ((await publishedSources(stationsPath(store))).includes(sourceId))
      throw new Error(lostList(store, sourceId));
    for (const path of recentDayPaths(store, sourceId, Date.now(), RECENT_DAYS))
      if (await exists(path))
        throw new Error(`the store has ${sourceId} series but no list for it`);
    return null;
  }
  if (await hasHistory(store, sourceId)) throw new Error(lostList(store, sourceId));
  if (await publishedWithoutList(store, sourceId))
    throw new Error(unlistedPublished(store, sourceId));
  // The refresh refuses such a store too, so waiting for it would wait for good.
  if (await hasSeries(store, sourceId))
    throw new Error(`the store has ${sourceId} series but no list or history for it`);
  return null;
}

/** Whether `store` holds any of a source's values: series files in any epoch, or a daily file. */
async function hasSeries(store: string, sourceId: string): Promise<boolean> {
  return anyFile([
    recentDayPath(store, sourceId, "*"),
    ...PRODUCTS.map((p) => sourceSeriesFiles(store, p, sourceId)),
  ]);
}

/** Whether a source's list has ever been written to `store`. */
export async function hasHistory(store: string, sourceId: string): Promise<boolean> {
  return exists(historyPath(store, sourceId, "*", "parquet"));
}

/**
 * Whether a source with no list here has one elsewhere: in the published
 * `stations.parquet`, or at `stations/<source>.parquet`, where a store laid
 * out by type keeps it, published or not.
 */
async function publishedWithoutList(store: string, sourceId: string): Promise<boolean> {
  return (
    (await publishedSources(stationsPath(store))).includes(sourceId) ||
    (await exists(`${store}/stations/${sourceId}.parquet`))
  );
}

function unlistedPublished(store: string, sourceId: string): string {
  return `${stationsPath(store)} or a list laid out by type names ${sourceId} but there's no list at ${stationListPath(store, sourceId)}; move a store laid out by type with scripts/relayout.ts, or copy the list in from a snapshot, rather than start over`;
}

function lostList(store: string, sourceId: string): string {
  return `the store has history for ${sourceId} but no list at ${stationListPath(store, sourceId)}; copy its latest snapshot in ${historyDir(store, sourceId)}/ back rather than start over`;
}

/** The epoch new values for a station go to. */
export function epochOf(station: StoredStation): number {
  return currentEpoch(station.epochs).id;
}

/**
 * A truncated list can still name every gauge and lose the status that
 * starts its feeds or backfills. Count the same IDs on both sides so a
 * newly active gauge can't mask the loss of another.
 */
export function shrankSharply(previous: Station[], fetched: ListedStation[]): string | null {
  const active = new Set<string>();
  const live = new Set<string>();
  for (const s of previous) {
    if (s.status !== "active") continue;
    active.add(s.id);
    if (s.live) live.add(s.id);
  }
  const seen = new Set<string>();
  let stillActive = 0;
  let stillLive = 0;
  for (const s of fetched) {
    if (seen.has(s.id)) return `duplicate station ${s.id}`;
    seen.add(s.id);
    if (s.status !== "active") continue;
    if (active.has(s.id)) stillActive++;
    if (s.live && live.has(s.id)) stillLive++;
  }
  for (const [what, before, now] of [
    ["stations", active.size, stillActive],
    ["live stations", live.size, stillLive],
  ] as const)
    if (before >= 20 && now < before / 2)
      return `lists ${now} ${what}, down from ${before} among the same IDs`;
  return null;
}

const COMPARED = (s: StoredStation) => {
  const { epochs: _, first: __, last: ___, ...fields } = s;
  return fields;
};

function reportOf(
  source: string,
  time: string,
  previous: StoredStation[],
  stations: StoredStation[],
  epochs: EpochChange[],
  listedInactive: Set<string>,
): RefreshReport {
  const before = new Map(previous.map((s) => [s.id, s]));
  const report: RefreshReport = {
    source,
    time,
    added: [],
    retired: [],
    withdrawn: [],
    removed: [],
    unwithheld: [],
    changed: [],
    epochs,
    positions: [],
    kinds: [],
  };
  for (const station of stations) {
    const old = before.get(station.id);
    if (!old) {
      report.added.push(station.id);
      continue;
    }
    if (old.status === "active" && station.status === "inactive") {
      report.retired.push(station.id);
      if (listedInactive.has(station.id)) report.withdrawn.push(station.id);
    }
    const [a, b] = [COMPARED(old), COMPARED(station)] as Record<string, unknown>[];
    // A field left out, as the lists seeded from YAML files leave out nulls, is null.
    const fields = [...new Set([...Object.keys(a!), ...Object.keys(b!)])]
      .filter((key) => !isDeepStrictEqual(a![key] ?? null, b![key] ?? null))
      .sort();
    if (fields.length) report.changed.push({ id: station.id, fields });
  }
  return report;
}

/**
 * Whether a refresh's report needs a person, so the run fails: an epoch held
 * or waiting, a station the source retired or flags for review, a moved `POSITIONS` entry,
 * a `KINDS` entry the source now gives a kind of its own, or a removed
 * station whose series files `ingest withhold` hasn't deleted.
 */
export function needsPerson(report: RefreshReport): boolean {
  return (
    report.epochs.some((e) => e.event === "held" || e.event === "waiting") ||
    report.withdrawn.length > 0 ||
    !!report.review?.length ||
    report.positions.length > 0 ||
    report.kinds.length > 0 ||
    report.unwithheld.length > 0
  );
}

/** A report as lines for a log or a job summary. */
export function describeReport(report: RefreshReport): string[] {
  const lines = [
    `${report.source}: ${report.added.length} added, ${report.retired.length} retired, ${report.changed.length} changed${report.removed.length ? `, ${report.removed.length} removed` : ""}`,
  ];
  for (const id of report.added.slice(0, 20)) lines.push(`  added ${id}`);
  for (const id of report.removed) lines.push(`  removed ${id}, withheld from the store`);
  if (report.unwithheld.length)
    lines.push(
      `  ${report.unwithheld.length} removed stations still have series files: run \`ingest withhold ${report.source}\` to delete them`,
    );
  for (const id of report.retired)
    lines.push(
      `  retired ${id}${report.withdrawn.includes(id) ? ", by the source; see its log above" : ""}`,
    );
  for (const reason of report.review ?? []) lines.push(`  ${reason}`);
  for (const c of report.changed.slice(0, 50)) lines.push(`  ${c.id}: ${c.fields.join(", ")}`);
  for (const e of report.epochs)
    lines.push(
      `  ${e.id}: epoch ${e.event}, ${e.from} to ${e.to}${e.reason ? ` (${e.reason})` : ""}; overrides key "${e.key}"`,
    );
  for (const p of report.positions)
    lines.push(`  ${p}; check its entry in POSITIONS (src/positions.ts)`);
  for (const k of report.kinds) lines.push(`  ${k}; remove its entry from KINDS (src/kinds.ts)`);
  return lines;
}
