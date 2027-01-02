/**
 * Fetch from upstream sources into the store.
 *
 *   node scripts/ingest.ts stations [source...] [--accept-epochs] [--accept-withheld] [--no-publish]
 *   node scripts/ingest.ts publish
 *   node scripts/ingest.ts links [--concurrency 4] [--prune]
 *   node scripts/ingest.ts matches [--concurrency 4] [--accept-matches] [--prune]
 *   node scripts/ingest.ts backfill <source> <station,...|all|preliminary|erratum:<id>> <start> <end>
 *       [--first <file>] [--shard <i>/<n>] [--refetch | --skip-written] [--skip-unscreened]
 *       [--with-inactive] [--existing-only] [--budget <minutes> [--resume]]
 *   node scripts/ingest.ts compact <source> [--days 1] [--rebuild-bounds] [--unattended | --recover-day YYYY-MM-DD --sha256 HASH | --keep-archive YYYY-MM-DD --sha256 HASH | --accept-missing YYYY-MM-DD]
 *   node scripts/ingest.ts verify <source> [--budget <minutes>] [--concurrency 4] [--unattended]
 *   node scripts/ingest.ts requalify <source> <station,...|all> <start> <end> [--shard <i>/<n>]
 *       [--budget <minutes>]
 *   node scripts/ingest.ts withhold <source> [--accept-withheld]
 *   node scripts/ingest.ts drop <source> [--dry-run]
 *   node scripts/ingest.ts misplaced <source> [--dry-run | --unattended]
 *   node scripts/ingest.ts delete-years <source> <station> <epoch> <year,...>
 *   node scripts/ingest.ts inventory <source> [--rebuild-inventory]
 *   node scripts/ingest.ts steps <source> [--budget <minutes>]
 *   node scripts/ingest.ts analyze <source> [--all] [--requalify [--budget 120]]
 *   node scripts/ingest.ts fit <source> [<station,...>] [--all] [--shard 1/4] [--concurrency 4] [--budget 120]
 *       [--only-fitted] [--accept-matches]
 *
 * `stations` refreshes each source's list in the store, <source>/stations.parquet,
 * after snapshotting the previous one to history/, then writes stations.parquet,
 * sources.json, errata.json and their definitions (datapackage.json), unless `--no-publish`; `publish` writes only those. It
 * changes no file in the repo. A new source's first refresh starts its list.
 * `backfill` writes every product a station has over [start, end) (dates as YYYY or YYYY-MM-DD, end
 * exclusive) into its yearly files, replacing that range and keeping the rest,
 * so a rerun gives the same files. A calendar month the fetch returned nothing
 * for keeps what it had, so an outage never deletes stored values; a value the
 * source withdraws stays until its month is fetched again with others. A
 * source that never withdraws one (`keepsStored`, the EA) keeps every stored
 * level, so a day its archive lacks keeps what the store has.
 * Backfill skips a year whose file is already complete (see `yearDone` in
 * src/backfill.ts), so a run cut short doesn't fetch those again; `--refetch`
 * fetches every year anyway, and `--skip-written` skips every ended year that
 * has a file, complete or not (from 2026 on, see `COMPACTED_SINCE`), so a long campaign of runs doesn't fetch
 * provisional years again each time. `--first` names a file of station IDs to
 * run before the rest, and `--shard 2/8` takes the second of eight sets of
 * stations, split by a hash of their IDs, so separate jobs can split them.
 * `--budget` with `all` starts stations only for that many minutes and saves the ones it didn't
 * walk, which the next run with the same arguments takes up (src/jobs/backfill-left.ts).
 * `preliminary` in place of the stations takes every station, active or not,
 * whose bounds hold a preliminary value, from that value's month (or `start`,
 * the cutoff, when it's earlier) to `end`, and lists the ones past the
 * cutoff. After fetching a station's levels, backfill reads its earliest
 * preliminary value again into <source>/.state/bounds.parquet.
 * `erratum:<id>` takes the source's stations that `stations.parquet` lists
 * the erratum at, as the last publish gave them, so a migration can refetch
 * an erratum given by a rule without a list of its own.
 * Skipping looks only at the files of the epoch a year is written to, so a
 * new epoch starts its years over. `compact` folds the last `--days` whole UTC
 * days of the poller's daily files, <source>/recent/<YYYY-MM-DD>.parquet, into each station's year
 * files, each row into its datum epoch's, then writes each station's first and
 * last level to <source>/.state/bounds.parquet (`updateBounds` in
 * src/store/recent.ts); `--rebuild-bounds` reads every station's again rather
 * than keep the ones it knows. It prints a summary, and adds it to
 * the workflow run's page. Compaction holds a day whose year files lack a
 * reading the daily file has, or hold another value, and lists those rows in
 * <source>/.state/held.json. `verify` asks the source about them, as a
 * `backfill <source> <station> <year> <year + 1> --refetch` would,
 * `--concurrency` stations at a time, and records in
 * <source>/.state/explained.json whether its answer explains the year files
 * (src/verify.ts); compaction then stops holding rows a record explains. It
 * asks for `--budget` minutes and ends the run at a wait that would pass them,
 * and `--unattended` lets a source with nothing to ask pass. `requalify` works the flags of stations' observed
 * levels out again over the years [start, end) from the store alone (src/store/requalify.ts),
 * so a QC rule change reaches stored values without fetching them again;
 * with `--budget` it starts stations only for that many minutes.
 * `withhold` deletes the files of a source's withheld stations, whose owner
 * refused republication, and their rows in its bounds, years and daily files
 * (src/withhold.ts); the source's next refresh drops them from its list.
 * `misplaced` drops the rows in a datum epoch's files from outside its span that
 * the epoch holding their time already has, as an epoch opened with a start in
 * the past leaves them, and lists any others (src/store/misplaced.ts); with
 * `--unattended`, as Compact daily runs it, it leaves a source alone while a
 * migration touching it is unfinished, and rows still waiting for the published
 * list don't fail it.
 * `delete-years` deletes a station's year files of levels that hold only values
 * flagged bad and outside the span, which a year file can't be emptied of, and their rows in the
 * inventory (src/delete-years.ts); the bounds and `missing_years` follow
 * `compact --rebuild-bounds` and `publish`.
 * `inventory` reads the source's year files of levels into <source>/inventory.parquet,
 * which backfill, compaction and requalify then keep (src/store/years.ts).
 * `steps` reads the days of the source's year files whose inventory version changed
 * into <source>/days.parquet, for at most `--budget` minutes, and writes the zero steps
 * of every station whose days are all read to <source>/steps.parquet (src/store/days.ts).
 * `analyze` judges the source's stations that are due from their levels in the
 * store, such as whether they carry a tide, into <source>/analysis.parquet
 * (src/store/analysis.ts), `--all` every station, and lists the stations whose
 * QC that changes; `--requalify` requalifies them, and every station after its
 * first verdict, over every year, starting stations for `--budget` minutes, 120 when not given;
 * given `--budget` and not `--all`, the judging starts stations only within those minutes too,
 * and the next run judges the rest; `--budget 0` starts none and counts them.
 * `fit` fits harmonic constants to the source's stations whose fit is due, from their
 * final values in the store, into <source>/fits.parquet and <source>/constituents.parquet
 * (src/fit/store.ts), and scores slackwater-database's constants for each gauge on the fit's
 * held-out year, into <source>/references.parquet (src/fit/reference-links.ts), then reduces
 * the tidal datums of each fit whose datums are due, into <source>/datums.parquet
 * (src/fit/datums.ts); `--all` fits every station again, station IDs or `--shard` limit the run,
 * and `--budget` starts stations, and then datums, only for that many minutes, the largest tides
 * first, leaving the rest due; the datums of the stations a run fitted are reduced in it whatever
 * the budget.
 *
 * A station the source now reports against another reference opens a datum
 * epoch, whose values go to files of their own (docs/stations.md). `backfill`
 * writes the current epoch, never before its start, and skips a
 * station whose new epoch is held for a decision. For a source with `archive:
 * "previous"`, backfill writes each closed epoch's span to its files too. `backfill all` skips inactive
 * stations unless given `--with-inactive`; naming one still works, adapters refuse values in any datum but
 * the station's, and backfill refuses a file whose `datum` column names another.
 *
 * The store is STILLWELL_STORE: a directory (default `data`) or an `s3://` URL.
 * Its bucket is public, so a source whose terms bar republishing its data keeps
 * its list and series in STILLWELL_RESTRICTED_STORE instead, which must be a
 * separate store, and ingest refuses to write one without it. Commercial use is
 * a tag on each station for readers to filter on; it doesn't move a station.
 */
import "./threadpool.ts";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  backfillYear,
  earliestPreliminary,
  epochSpans,
  orderStations,
  parseShard,
  parseStationList,
  preliminaryRuns,
  readerOf,
  seriesFiles,
  shard,
  wholeEndedYear,
  COMPACTED_SINCE,
  years,
  yearsToFetch,
  type YearReport,
} from "../src/backfill.ts";
import { Dropped } from "../src/span.ts";
import { emptyKey, keepsEmptyYears, readEmptyYears, writeEmptyYears } from "../src/empty-years.ts";
import {
  forgetYear,
  mergeBackfilled,
  readBackfilled,
  recordWalk,
  statedYears,
  writeBackfilled,
  type Backfilled,
} from "../src/backfilled.ts";
import {
  backfillKey,
  readCampaigns,
  reopenCampaigns,
  writeCampaign,
  type Campaign,
} from "../src/jobs/backfill-left.ts";
import { useDiskCache } from "../src/cache.ts";
import { compactDaily } from "../src/store/daily.ts";
import { Blocked, fetchText, setTransport } from "../src/http.ts";
import { verify } from "../src/verify.ts";
import {
  chunks,
  formatSummary,
  lastDays,
  pool,
  poolUntil,
  qcFor,
  REFETCH_YEARS,
  writePreliminary,
  type RunSummary,
} from "../src/store/recent.ts";
import { appendFile, readFile } from "node:fs/promises";
import { isHeld, splitStarts } from "../src/epochs.ts";
import {
  readStationBounds,
  setConnections,
  publishedSources,
  readJsonArray,
  readPublishedErrata,
  readStationList,
  writeJsonArray,
  type YearStats,
  readJson,
} from "../src/store/parquet.ts";
import {
  commitYears,
  markYears,
  readYears,
  reconcileYears,
  type MonthCounts,
} from "../src/store/years.ts";
import { loadReferences } from "../src/fit/reference-links.ts";
import { datumsSource } from "../src/fit/datums-store.ts";
import { fitSource, readFits } from "../src/fit/store.ts";
import {
  loadMigrations,
  unfinished,
  waitingFails,
  type Record as MigrationRecord,
} from "../src/jobs/migrations.ts";
import {
  analyzeCounts,
  chainOutputs,
  fitCounts,
  requalifyCounts,
  type Counts,
} from "../src/jobs/chain.ts";
import { requalifyInWorker, UnreportedWrite } from "../src/store/requalify.ts";
import {
  analyze,
  markRequalified,
  pending,
  readAnalysis,
  requalifiedMarks,
} from "../src/store/analysis.ts";
import {
  boundsPath,
  linksPath,
  matchesPath,
  requalifyLeftPath,
  seriesDir,
  stationListPath,
  stationsPath,
  checksPath,
  yearsPath,
  daysPath,
  stepsPath,
  RECENT_DAYS,
  migrationsPath,
} from "../src/store/paths.ts";
import {
  describeReport,
  hasHistory,
  epochOf,
  listOf,
  startedListOf,
  publishStations,
  stationsToMeasure,
  toMeasure,
  refreshSource,
  AfterWrite,
  needsPerson,
} from "../src/refresh.ts";
import type {
  StoredStation,
  Observation,
  PublishedExtreme,
  Source,
  SourceMetadata,
  Station,
} from "../src/schema.ts";
import { errata, errataProblems, questions, sourceOf, sources } from "../src/sources/index.ts";
import { DROPS, dropFiles, removePrefixes, withhold, withheldReason } from "../src/withhold.ts";
import { deleteYears } from "../src/delete-years.ts";
import { isStep, scanSteps } from "../src/store/days.ts";
import { misplaced } from "../src/store/misplaced.ts";
import { storeFor, storeOfSource, STORE } from "../src/store/stores.ts";
import { measureLinks, readLinks, writeLinks } from "../src/links.ts";
import {
  compareStations,
  differsByData,
  readMatches,
  sameByData,
  shiftedByData,
  tooManyStopped,
  withoutGone,
  writeMatches,
  type DataMatch,
} from "../src/matches.ts";
import { linkedByLevels } from "../src/same-as.ts";
import { FINDINGS, describeRefusals, refusalSummary } from "../src/checks.ts";
import { describeComparison } from "../src/fit/datum-checks.ts";
import { checkRecoveryOptions, INGEST_OPTIONS } from "../src/ingest-options.ts";

useDiskCache();

/** Whether a station isn't withheld, so its rows in the monthly files stay (`withoutGone`). */
const shown = (id: string) => {
  const source = sources[id.split("/")[0]!];
  return !source || withheldReason(source, id) === null;
};

/**
 * With `--prune`, `links` and `matches` only take out the rows `withoutGone`
 * does, measuring nothing, so the Ingest workflow can drop a withheld or
 * dropped station's rows in minutes after a `withhold` or `drop`. A file with
 * no such row isn't written.
 */
async function prune<T>(
  path: string,
  stored: number,
  kept: T[],
  write: (rows: T[]) => Promise<void>,
): Promise<void> {
  if (kept.length < stored) await write(kept);
  console.log(
    `${path}: ${stored - kept.length} rows naming a withheld or dropped station taken out, ${kept.length} kept`,
  );
}

/**
 * The stations `--prune` tells gone rows by, from each source's list as
 * stored: `withoutGone` reads only their IDs, so it needs no levels, bounds or
 * matches. A dropped record is known only through its source's list, so a
 * source `drop` covers with no list fails the run, leaving `file` unchanged.
 */
async function listedStations(
  store: string,
  held: Source[],
  file: string,
): Promise<StoredStation[] | null> {
  const stations: StoredStation[] = [];
  for (const source of held) {
    const list = await readStationList(stationListPath(store, source.metadata.id));
    if (list) stations.push(...list);
    else if (source.metadata.id in DROPS) {
      console.error(`${store}: no list for ${source.metadata.id}; ${file} unchanged`);
      process.exitCode = 1;
      return null;
    }
  }
  return stations;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: INGEST_OPTIONS,
});
const [command, ...args] = positionals;
const recoveryRequested = checkRecoveryOptions(command, values);
if (values.resume && command !== "backfill") throw new Error("--resume goes with backfill");

switch (command) {
  case "stations":
    await refreshStations(args.length ? args : Object.keys(sources));
    break;
  case "publish":
    for (const store of new Set(Object.values(sources).flatMap(storesOf))) await publish(store);
    break;
  case "links":
    // From the source lists, as publish builds stations.parquet, for the next publish to carry offsets along (src/links.ts).
    setConnections(positive("concurrency"));
    for (const store of new Set(Object.values(sources).flatMap(storesOf))) {
      const held = Object.values(sources).filter((s) => storesOf(s).includes(store));
      if (values.prune) {
        const listed = await listedStations(store, held, "links");
        if (!listed) continue;
        const stored = await readLinks(store);
        const kept = withoutGone(stored, listed, shown);
        await prune(linksPath(store), stored.length, kept, (rows) => writeLinks(store, rows));
        continue;
      }
      const stations = await stationsToMeasure(store, held);
      const previous = withoutGone(await readLinks(store), stations, shown);
      const { rows, failed } = await measureLinks(
        store,
        stations,
        positive("concurrency"),
        previous,
      );
      await writeLinks(store, rows);
      // Written first, so the pairs that were read are kept; a failed read keeps its pair's last row.
      if (failed) process.exitCode = 1;
    }
    break;
  case "matches":
    // Nearby series compared by their levels, for the next publish to link those that agree (src/matches.ts).
    setConnections(positive("concurrency"));
    for (const store of new Set(Object.values(sources).flatMap(storesOf))) {
      const held = Object.values(sources).filter((s) => storesOf(s).includes(store));
      if (values.prune) {
        const listed = await listedStations(store, held, "matches");
        if (!listed) continue;
        const stored = await readMatches(store);
        const kept = withoutGone(stored, listed, shown);
        await prune(matchesPath(store), stored.length, kept, (rows) => writeMatches(store, rows));
        continue;
      }
      const { stations, declared } = await toMeasure(store, held, { fits: false });
      // A missing list or inventory leaves no stations; last month's file stays.
      if (!stations.length) {
        console.error(`${store}: no stations to compare; matches unchanged`);
        process.exitCode = 1;
        continue;
      }
      // Before the stopped-agreeing guard, so a withheld or dropped station's rows don't count as stopped.
      const previous = withoutGone(await readMatches(store), stations, shown);
      const { rows, failed, pairs } = await compareStations(
        store,
        stations,
        positive("concurrency"),
        previous,
        (s) => sources[s.source]?.hourlyMeans?.(s) ?? false,
        declared,
      );
      // A link by levels lasts while they agree; these won't be linked by them at the next publish.
      const agreeing = new Set(rows.filter(sameByData).map((m) => `${m.a} ${m.b}`));
      const stopped = previous.filter((m) => sameByData(m) && !agreeing.has(`${m.a} ${m.b}`));
      const agreed = previous.filter(sameByData).length;
      if (tooManyStopped(stopped.length, agreed) && !values["accept-matches"]) {
        console.error(
          `${store}: ${stopped.length} of ${agreed} pairs stopped agreeing at once; matches unchanged. Check them and rerun with --accept-matches:`,
        );
        for (const m of stopped) console.error(`  ${m.a} ${m.b}`);
        process.exitCode = 1;
        continue;
      }
      await writeMatches(store, rows);
      const linked = new Set(stations.flatMap((s) => s.same_as.map((o) => `${s.id} ${o}`)));
      const line = (m: DataMatch) =>
        `${m.a} ${m.b}: ${m.months} months, ${(m.rms_m * 100).toFixed(1)} cm` +
        (m.lag_h
          ? `, ${(m.lag_rms_m * 100).toFixed(1)} cm with b ${m.lag_h > 0 ? "+" : ""}${m.lag_h} h`
          : "");
      const byId = new Map(stations.map((s) => [s.id, s]));
      // Only what the next publish links by levels: two of a source's stations that merely agree are two sensors.
      const linkable = (m: DataMatch) =>
        byId.has(m.a) && byId.has(m.b) && linkedByLevels(m, byId.get(m.a)!, byId.get(m.b)!);
      const fresh = rows.filter((m) => linkable(m) && !linked.has(`${m.a} ${m.b}`));
      const differ = rows.filter((m) => differsByData(m) && linked.has(`${m.a} ${m.b}`));
      const shifted = rows.filter(shiftedByData);
      console.log(
        `${matchesPath(store)}: ${rows.length} of ${pairs} pairs compared, ${rows.filter(sameByData).length} agree; ${failed} failed`,
      );
      for (const m of fresh) console.log(`  agree, not yet linked: ${line(m)}`);
      for (const m of differ) console.log(`  linked, but differ: ${line(m)}`);
      for (const m of shifted) console.log(`  agree only with a clock offset: ${line(m)}`);
      for (const m of stopped) console.log(`  agreed last month, not now: ${line(m)}`);
      // Written first, so the pairs that were read are kept; a failed read keeps its pair's last row.
      if (failed) process.exitCode = 1;
    }
    break;
  case "backfill": {
    const [source, ids, start, end] = args;
    if (!source || !ids || !start || !end || args.length !== 4) usage();
    if (values.budget !== undefined) {
      if (ids !== "all") throw new Error("--budget resumes `all`");
      if (!/^\d{1,3}$/.test(values.budget))
        throw new Error("--budget must be a whole number of minutes, from 0 to 999");
    }
    if (values.resume && values.budget === undefined)
      throw new Error("--resume goes with --budget");
    if (values["existing-only"] && (ids !== "all" || !values.refetch))
      throw new Error("--existing-only requires an all-stations refetch");
    // A station whose years outlast a budget would fetch them all again on every run, and the next run
    // would gather the same count of years done, so it makes no progress.
    if (values.refetch && values.budget !== undefined)
      throw new Error("--refetch and --budget contradict each other");
    await backfill(source, ids, parseDate(start), parseDate(end));
    break;
  }
  case "requalify": {
    const [source, ids, start, end] = args;
    if (!source || !ids || !start || !end) usage();
    if (values.budget === undefined) {
      await requalifyStations(source, ids, parseYear(start), parseYear(end));
      break;
    }
    // A budgeted run saves the stations it didn't finish, each with its years,
    // and the next starts with them, each over its own years and that run's, so
    // a source too big for the budget doesn't leave the same stations out each
    // time. 0 saves them all, starting none.
    if (ids !== "all" || values.shard) throw new Error("--budget resumes `all`, unsharded");
    if (!/^\d+$/.test(values.budget))
      throw new Error("--budget must be a whole number of minutes, 0 or more");
    const minutes = Number(values.budget);
    const range = { start: parseYear(start), end: parseYear(end) };
    const path = requalifyLeftPath(storeOfSource(sourceOf(source).metadata), source);
    const prior = ((await readJsonArray(path)) ?? []) as {
      id: string;
      start: number;
      end: number;
    }[];
    const first = new Map(
      prior.map((p) => [
        p.id,
        { start: Math.min(p.start, range.start), end: Math.max(p.end, range.end) },
      ]),
    );
    const { left, failed } = await requalifyStations(
      source,
      ids,
      range.start,
      range.end,
      minutes ? Date.now() + minutes * 60_000 : 0,
      undefined,
      first,
    );
    // A station that failed is tried again too, over this run's years only, so
    // one that always fails, such as on a file holding two datums, stops once
    // its year leaves the range rather than widening it each month. One whose
    // batch couldn't be marked wasn't tried, so it keeps its saved years.
    const failedIds = new Map(failed.map((f) => [f.split(": ")[0]!, f]));
    await writeJsonArray(path, [
      ...left.map((id) => ({ id, ...(first.get(id) ?? range) })),
      ...[...failedIds]
        .filter(([id]) => id.startsWith(`${source}/`) && !left.includes(id))
        .map(([id, f]) => ({
          id,
          ...((f.startsWith(`${id}: inventory not marked:`) && first.get(id)) || range),
        })),
    ]);
    break;
  }
  case "compact": {
    const [source] = args;
    if (!source || args.length !== 1) usage();
    await compact(source, Number(values.days));
    break;
  }
  case "verify": {
    const [source] = args;
    // Its records decide what compaction deletes, so it has no dry run.
    if (!source || args.length !== 1 || values["dry-run"]) usage();
    await verifySource(source);
    break;
  }
  case "withhold": {
    const [source] = args;
    if (!source || args.length !== 1 || values["dry-run"]) usage();
    await withholdStations(source);
    break;
  }
  case "drop": {
    const [source] = args;
    if (!source || args.length !== 1) usage();
    await dropStations(source);
    break;
  }
  case "misplaced": {
    const [source] = args;
    if (!source || args.length !== 1 || (values.unattended && values["dry-run"])) usage();
    await misplacedRows(source);
    break;
  }
  case "delete-years": {
    const [source, station, epoch, years] = args;
    if (!source || !station || !epoch || !years || args.length > 4 || values["dry-run"]) usage();
    const { files, gone, rows } = await deleteYears(
      storeOfSource(sourceOf(source).metadata),
      source,
      station,
      parseEpoch(epoch),
      years.split(",").map(parseYear),
      removePrefixes,
    );
    const lines = [
      `${source}/${station}: ${files.length} year files deleted, ${rows} values flagged bad`,
      ...files.map((f) => `  ${f}`),
      ...(gone.length
        ? [`${gone.length} named years had no file, deleted by an earlier run or never there`]
        : []),
      `Run \`compact ${source} --rebuild-bounds\` and \`publish\` to rebuild the bounds and the missing years.`,
    ];
    for (const line of lines) console.log(line);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) await appendFile(summary, ["```", ...lines, "```", ""].join("\n"));
    break;
  }
  case "inventory": {
    const [source] = args;
    if (!source) usage();
    setConnections(positive("concurrency"));
    const store = storeOfSource(sourceOf(source).metadata);
    const years = await reconcileYears(store, source, {
      start: true,
      rebuild: values["rebuild-inventory"],
      keep: (id) => withheldReason(sourceOf(source), id) === null,
      concurrency: positive("concurrency"),
    });
    console.log(`${source}: read ${years!.read} year files into ${yearsPath(store, source)}`);
    for (const file of years!.failed) console.error(`  can't read ${file}`);
    if (years!.failed.length) process.exitCode = 1;
    break;
  }
  case "steps": {
    const [source] = args;
    if (!source) usage();
    const store = storeOfSource(sourceOf(source).metadata);
    // 0 reads no file, and still scans the stations whose days are current and marks the rest.
    const minutes = Number(values.budget);
    if (values.budget !== undefined && !(Number.isInteger(minutes) && minutes >= 0))
      throw new Error("--budget must be a whole number of minutes, 0 or more");
    const budget = values.budget === undefined ? Infinity : minutes * 60_000;
    const scan = await scanSteps(store, source, {
      budget,
      keep: (id) => withheldReason(sourceOf(source), id) === null,
    });
    const lines = [
      `${source}: read the days of ${scan.read} year files into ${daysPath(store, source)}${scan.left ? `, and left ${scan.left} for the next run` : ""}`,
      `  scanned ${scan.scanned} station epochs; ${scan.steps.filter(isStep).length} zero steps in ${stepsPath(store, source)}`,
      ...(scan.pending.length
        ? [
            `  ${scan.pending.length} stations not scanned, keeping their last steps, since a file of theirs isn't read, has no version in the inventory, or they're marked as being written: ${scan.pending.slice(0, 20).join(", ")}${scan.pending.length > 20 ? ", …" : ""}`,
          ]
        : []),
      ...(scan.untidal.length
        ? [
            `  ${scan.untidal.length} stations scanned at the river threshold, not yet judged tidal or not: ${scan.untidal.slice(0, 20).join(", ")}${scan.untidal.length > 20 ? ", …" : ""}`,
          ]
        : []),
      ...scan.mismatched.map(
        (f) =>
          `  ${f}'s levels hash to another version than its inventory row's; run \`inventory ${source} --rebuild-inventory\``,
      ),
      ...scan.failed.map((f) => `  can't read ${f}`),
    ];
    for (const line of lines) console.log(line);
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) await appendFile(summary, ["```", ...lines, "```", ""].join("\n"));
    if (scan.failed.length) process.exitCode = 1;
    break;
  }
  case "analyze": {
    const [source] = args;
    if (!source) usage();
    await analyzeSource(source);
    break;
  }
  case "fit": {
    const [source, ids] = args;
    if (!source) usage();
    await fitStations(source, ids);
    break;
  }
  default:
    usage();
}

async function refreshStations(ids: string[]): Promise<void> {
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const stores = new Set<string>();
  const summary: string[] = [];
  for (const id of ids) {
    const source = sourceOf(id);
    try {
      const store = storeOfSource(source.metadata);
      stores.add(store);
      const { stations, report } = await refreshSource(store, source, {
        now,
        acceptEpochs: values["accept-epochs"],
        acceptWithheld: values["accept-withheld"],
      });
      const active = stations.filter((s) => s.status === "active").length;
      const lines = describeReport(report);
      lines[0] += `; ${active} active, ${stations.length - active} inactive`;
      for (const line of lines) console.log(line);
      summary.push(...lines);
      // The list is written either way; the run fails so a person sees it.
      if (needsPerson(report)) process.exitCode = 1;
      if (report.unwithheld.length && process.env.GITHUB_ACTIONS)
        console.log(
          `::warning title=Withheld files remain::${report.unwithheld.length} ${id} stations were removed from the list but still have series files; run \`ingest withhold ${id}\``,
        );
    } catch (error) {
      // One source failing doesn't stop the others; it keeps its list unless the new one was written.
      const why = error instanceof Error ? error.message : String(error);
      const lines =
        error instanceof AfterWrite
          ? [`${id}: ${why}`, ...describeReport(error.report)]
          : [`${id}: ${why}; keeping the list in the store`];
      for (const line of lines) console.error(line);
      summary.push(...lines);
      process.exitCode = 1;
    }
  }
  // The lists are written, so their report is kept even if publishing fails.
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, ["```", ...summary, "```", ""].join("\n"));
  if (!values["no-publish"]) for (const store of stores) await publish(store);
}

/** The store a source's list is in, or none for a restricted source with no restricted store configured. */
function storesOf(source: Source): string[] {
  try {
    return [storeOfSource(source.metadata)];
  } catch {
    return [];
  }
}

/**
 * Rebuild `stations.parquet`, `sources.json`, `errata.json` and their definitions for `store`, unless a source
 * that has had a list there, by the published file or its history, has none.
 */
async function publish(store: string): Promise<void> {
  // A restricted source with no restricted store configured isn't in this one.
  const inStore = (metadata: SourceMetadata) => {
    try {
      return storeOfSource(metadata) === store;
    } catch {
      return false;
    }
  };
  const held = Object.values(sources).filter((s) => inStore(s.metadata));
  // A source the published file lists, or that has history, has had a list:
  // publishing without it would drop its stations.
  const published = new Set(await publishedSources(stationsPath(store)));
  const expected: string[] = [];
  for (const { metadata } of held)
    if (published.has(metadata.id) || (await hasHistory(store, metadata.id)))
      expected.push(metadata.id);
  // Each station's errata before this publish rewrites them, which a migration's `erratum:<id>` backfill fetched by.
  const listed = process.env.STILLWELL_MIGRATION
    ? await readPublishedErrata(stationsPath(store))
    : new Map<string, string[]>();
  const result = await publishStations(store, held, expected, errata, questions);
  if ("count" in result) {
    console.log(`${stationsPath(store)}: ${result.count} stations`);
    for (const [pair, counts] of Object.entries(result.links.pairs).sort())
      console.log(
        `  same_as ${pair}: ${Object.entries(counts)
          .map(([how, n]) => `${n} by ${how}`)
          .join(", ")}`,
      );
    const { joined, fromFit, computed, unused } = result.datums;
    console.log(
      `  datums: ${fromFit} with the tidal datums of their own fit, ${computed} with an offset computed from a linked series, ${joined} joined to a slackwater-database record`,
    );
    for (const [reason, count] of Object.entries(unused))
      console.log(`  fit datums not taken at ${count} stations: ${reason}`);
    // The rows themselves are in checks.parquet.
    const { rows, otherSource, withheld, changes } = result.checks;
    console.log(
      `${checksPath(store)}: ${FINDINGS.map((f) => `${rows.filter((c) => c.finding === f).length} ${f}`).join(", ")}; left out ${otherSource} naming a source this store doesn't hold and ${withheld} naming a withheld station`,
    );
    console.log(
      `  since the last publish: ${changes.fresh} found for the first time, ${changes.returned} found again after they had cleared, ${changes.cleared} cleared (checks-history.parquet)`,
    );
    for (const [id, { stations, carried }] of result.carried)
      console.log(
        `  ${id}: ${stations} stations by its rule, ${carried} of them carried from the last publish because nothing the rule reads decides them`,
      );
    // What the comparison of datums with fits covered, so a source with few or no rows isn't read as agreement.
    const comparisons = result.fitComparisons.map((c) => `  ${describeComparison(c)}`);
    for (const line of comparisons) console.log(line);
    const refusals = describeRefusals(rows);
    for (const line of refusals) console.log(line);
    const waiting = [...result.waiting].map(
      ([id, why]) => `  ${id} keeps its published epochs until its new ones are written: ${why}`,
    );
    for (const line of waiting) console.warn(line);
    // On the run's page too, since nothing else says a split is waiting on a backfill.
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary && comparisons.length)
      await appendFile(
        summary,
        [
          "Tidal stations' datums compared with their own fits, by source (`datum_differs_from_fit` in checks.parquet):",
          "```",
          ...comparisons,
          "```",
          "",
        ].join("\n"),
      );
    if (summary) await appendFile(summary, refusalSummary(rows));
    if (summary && waiting.length)
      await appendFile(
        summary,
        [
          `${waiting.length} stations keep their published epochs until a backfill writes their new ones:`,
          "```",
          ...waiting,
          "```",
          "",
        ].join("\n"),
      );
    for (const e of result.unknownErrata)
      console.error(`  erratum or question lists a station not in the store: ${e}`);
    for (const p of errataProblems) console.error(`  errata: ${p}; left out`);
    // A typo in an erratum's stations tags nothing, one in a question's names the wrong gauge to its agency, and a bad errata file leaves
    // its errata out, so fail the run to say so, after publishing: holding back
    // every source's list for it would cost more.
    if (
      result.unknownErrata.length ||
      errataProblems.length ||
      (await waitingFails([...result.waiting.keys()], process.env, undefined, listed))
    )
      process.exitCode = 1;
  } else {
    console.error(
      `${stationsPath(store)} not written: no list in the store for ${result.missing.join(", ") || "any source"}`,
    );
    process.exitCode = 1;
  }
}

async function backfill(sourceId: string, ids: string, start: Date, end: Date): Promise<void> {
  const source = sourceOf(sourceId);
  if (!source.observations && !source.predictions && !source.extremes && !source.predictedExtremes)
    throw new Error(`${sourceId} has no backfill feed`);
  const store = storeOfSource(source.metadata);
  // Each worker writes its stations' years; on one connection they'd wait on each other's uploads.
  setConnections(positive("concurrency"));
  const list = await listOf(store, source);
  // A refresh never stores an empty list, so this is a broken file or every station withheld, and a run would
  // pass having read nothing.
  if (!list.length)
    throw new Error(
      `${sourceId}: no station to backfill: the store's list is empty or all withheld`,
    );
  // `preliminary` takes each station from its earliest preliminary value, active or not.
  let ranges: Map<string, [Date, Date]> | undefined;
  // Stations listed past the cutoff with nothing after it to fetch, whose value is cleared.
  let behind: string[] = [];
  let named: StoredStation[];
  const bounds = await readStationBounds(boundsPath(store, sourceId));
  // Bounds an older build wrote have no `preliminary`, and backfill leaves them alone.
  const legacy = [...bounds.values()].some((b) => b.preliminary === undefined);
  const failed: string[] = [];
  // Each failure prints as it happens too, since a run killed by its time limit
  // never reaches the summary.
  const fail = (what: string, error: unknown) => {
    const line = `${what}: ${error instanceof Error ? error.message : error}`;
    failed.push(line);
    console.error(`failed: ${line}`);
  };
  // Even a failed fetch can advance the preliminary bound on read-back.
  // A migration may name its targets directly or through an erratum.
  const targeted = ids !== "all" && ids !== "preliminary";
  const available = (s: StoredStation) => {
    const reason = source.backfillHold?.(s);
    if (!reason) return true;
    if (targeted) fail(s.id, `${reason}; refresh the station list`);
    else console.error(`  ${s.id}: ${reason}; skipped`);
    return false;
  };
  if (ids === "preliminary") {
    if (legacy)
      throw new Error(
        `${sourceId}'s bounds predate preliminary values; run \`compact ${sourceId} --rebuild-bounds\` first`,
      );
    const { runs, past, unscreened } = preliminaryRuns(
      // A held station is skipped, so it isn't listed either.
      (values.shard ? shard(list, ...parseShard(values.shard)) : list).filter(
        (s) => available(s) && !isHeld(s.epochs),
      ),
      bounds,
      start,
      end,
      values["skip-unscreened"],
    );
    if (unscreened.length)
      console.log(
        `${sourceId}: skipped ${unscreened.length} stations with a year of record and no value the source screened`,
      );
    named = runs.map((r) => r.station);
    ranges = new Map(runs.map((r) => [r.station.id, [r.from, r.to]]));
    await reportPast(sourceId, start, past);
    // Their files end before the cutoff, which no read looks behind, so they're listed once.
    behind = past.map((p) => p.id).filter((id) => !ranges!.has(id));
  } else if (ids.startsWith("erratum:"))
    named = await listedAt(store, sourceId, list, ids.slice(8));
  else
    named =
      ids === "all"
        ? list.filter((s) => s.status === "active" || values["with-inactive"])
        : // A station named twice, by either form of its ID, is walked once.
          [...new Set(ids.split(",").map((id) => find(list, sourceId, id)))];
  // Judge the selector before sharding and holds. An empty shard or a
  // scheduled refetch with nothing due can be legitimate.
  if (ids === "all" && !values["existing-only"] && named.length < list.length) {
    const note = `${sourceId}: ${named.length} active, ${list.length - named.length} inactive. \`all\` skips inactive stations without \`--with-inactive\`.`;
    console.log(
      !named.length && process.env.GITHUB_ACTIONS
        ? `::warning title=No active stations::${note}`
        : note,
    );
    const page = process.env.GITHUB_STEP_SUMMARY;
    if (page) await appendFile(page, `${note}\n`);
  }
  if (values["existing-only"]) {
    const inventory = await readYears(store, sourceId);
    if (!inventory) throw new Error(sourceId + " has no observations inventory to refetch");
    const existing = new Set(
      [...inventory.values()].filter((row) => row.year !== null).map((row) => row.id),
    );
    named = named.filter((station) => existing.has(station.id));
  }
  // A station whose new epoch is held for a decision gets nothing, in either datum.
  let wanted = named.filter((s) => {
    // A datum hold mustn't hide a channel failure from a targeted request.
    if (targeted && !available(s)) return false;
    if (isHeld(s.epochs)) {
      if (ids === "all") available(s);
      console.error(`  ${s.id}: held for a datum change; skipped`);
    }
    return !isHeld(s.epochs);
  });
  if (values.shard && ids !== "all" && ids !== "preliminary")
    throw new Error("--shard splits `all` or `preliminary`, not named stations");
  // `preliminary` took its shard before picking stations, so the cutoff list is the shard's too.
  if (values.shard && ids === "all") wanted = shard(wanted, ...parseShard(values.shard));
  if (ids === "all") wanted = wanted.filter(available);
  if (values["with-inactive"] && ids !== "all") throw new Error("--with-inactive goes with `all`");
  if (values["skip-written"] && values.refetch)
    throw new Error("--skip-written and --refetch contradict each other");
  // Skipping every written year would skip the very years holding preliminary values.
  if (values["skip-unscreened"] && ids !== "preliminary")
    throw new Error("--skip-unscreened goes with `preliminary`");
  if (values["skip-written"] && ids === "preliminary")
    throw new Error("--skip-written and `preliminary` contradict each other");
  if (values.first) {
    const text = await readFile(values.first, "utf8");
    const first = parseStationList(text, sourceId, /\.csv$/i.test(values.first));
    wanted = orderStations(wanted, first);
    // Stations in another shard, inactive or misspelled don't run first here.
    // Unsharded, a file that matches nothing is a mistake, not an order.
    const here = new Set(wanted.map((s) => s.id));
    const matched = first.filter((id) => here.has(id)).length;
    if (!matched && !values.shard)
      throw new Error(`${values.first} names none of the ${sourceId} stations here`);
    console.log(
      `${values.first}: ${matched} of its ${first.length} ${sourceId} stations run first`,
    );
  }
  const now = Date.now();
  const mode = values["skip-written"] ? "written" : values.refetch ? "none" : "complete";
  const resumeYears =
    values.budget !== undefined ? await readBackfilled(store, sourceId) : undefined;
  // A retraction can reach backfilled.json while backfill.json is unwritable.
  // Repair every affected campaign before trusting its finished stations.
  if (resumeYears?.invalidated) {
    const pending = new Set<string>();
    for (const entry of resumeYears.invalidated.values()) if (entry.reopen) pending.add(entry.id);
    if (pending.size) {
      await reopenCampaigns(store, sourceId, pending);
      for (const entry of resumeYears.invalidated.values()) delete entry.reopen;
      await writeBackfilled(store, sourceId, resumeYears);
    }
  }
  // A budgeted run starts stations, and their years, only for that many minutes, and records the
  // ones it walked without a failure, which a run with --resume leaves out (src/jobs/backfill-left.ts).
  // 0 walks none.
  let campaign: { key: string; rows: Campaign[]; done: Set<string> } | undefined;
  let deadline = Infinity;
  if (values.budget !== undefined) {
    // A millisecond short, so a budget of 0 is already past when the run looks.
    deadline = now + Number(values.budget) * 60_000 - 1;
    const key = backfillKey({
      start,
      end,
      shard: values.shard,
      mode,
      withInactive: !!values["with-inactive"],
    });
    const rows = await readCampaigns(store, sourceId);
    const saved = values.resume ? rows.find((r) => r.key === key) : undefined;
    if (values.resume)
      console.log(
        saved
          ? `${sourceId}: resuming, ${saved.done.length} stations already walked`
          : `${sourceId}: nothing to resume with these arguments, so starting over`,
      );
    const done = new Set(saved?.done);
    wanted = wanted.filter((s) => !done.has(s.id));
    campaign = { key, done, rows: await writeCampaign(store, sourceId, rows, key, done) };
  }
  // Stations walked to the end without a failure, in a batch whose files were all written.
  let finished = 0;
  let unsaved = false;
  console.log(`${sourceId}: backfilling ${wanted.length} stations`);

  let skipped = 0;
  // Years a skip-written campaign found empty lately, skipped rather than asked again.
  // Only a source that says so keeps a record (`keepsEmptyYears`). One that
  // can't be read is neither used nor written over this run.
  // Any fetch can disprove an old answer. Only --skip-written trusts it.
  const emptyRecord = keepsEmptyYears(source.metadata)
    ? await readEmptyYears(store, sourceId, now).catch((error: Error) => {
        console.error(
          `${sourceId}: asking for every year, recording none; the empty-years record: ${error.message}`,
        );
        return undefined;
      })
    : undefined;
  const empty = mode === "written" ? emptyRecord : undefined;
  // The whole years each station's levels came back for, for the source's completeness, merged
  // into the record at each write. One that can't be read now fails the run and isn't written over.
  const previousYears =
    resumeYears ??
    (await readBackfilled(store, sourceId).catch((error: Error) => {
      fail("backfilled years, recording none", error);
      return undefined;
    }));
  const backfilled: Backfilled | undefined = previousYears && new Map();
  let emptyFound = false;
  // What the run's fetches and the stored years it rewrote left out as outside `SPAN_M`.
  const leftOut = new Dropped();
  let leftOutYears = 0;
  // Series years whose every level was outside it, written as rows flagged bad.
  const badYears: string[] = [];
  let emptySkipped = 0;
  let emptyRecorded = 0;
  // Each station's earliest preliminary value, read again after its levels
  // were fetched, written to the bounds after each batch of 100 stations, so
  // a run stopped by its time limit keeps most of them.
  let preliminary = new Map<string, { preliminary: number | null; screened?: boolean }>(
    behind.map((id) => [id, { preliminary: null }]),
  );
  // Compaction and the read below look for preliminary values from this year on;
  // a `preliminary` run from an earlier start reads from there, so it sees what it fetched.
  const cutoffYear = new Date(now).getUTCFullYear() - REFETCH_YEARS;
  const fromYear = ranges ? Math.min(cutoffYear, start.getUTCFullYear()) : cutoffYear;
  const cutoff = Date.UTC(cutoffYear, 0, 1);
  let saving = Promise.resolve();
  // Saved at most every 5 minutes after a station that found one, and after
  // each batch, since a CO-OPS run can end at its time limit before its first
  // batch of 100 does; a run killed between saves loses only those minutes.
  let emptySaved = Date.now();
  const saveEmpty = (force = false) => {
    if (!emptyRecord || !emptyFound) return saving;
    if (!force && Date.now() - emptySaved < 5 * 60_000) return saving;
    emptySaved = Date.now();
    const record = new Map(emptyRecord);
    emptyFound = false;
    saving = saving.then(() =>
      writeEmptyYears(store, sourceId, record, now).catch((error) => fail("empty years", error)),
    );
    return saving;
  };
  // Whether a bounds write failed since the batch's last save, so its stations aren't recorded.
  let boundsUnsaved = false;
  const save = () => {
    const found = preliminary;
    preliminary = new Map();
    saving = saving.then(async () => {
      if (!found.size) return;
      try {
        if (!(await writePreliminary(store, sourceId, found)))
          console.log(
            `${sourceId}: bounds predate preliminary values; run \`compact ${sourceId} --rebuild-bounds\` to record them`,
          );
      } catch (error) {
        fail("bounds", error);
        boundsUnsaved = true;
      }
    });
    return saving;
  };
  // The epochs a station's fetch writes, each with its part of the range (`epochSpans`).
  const spansOf = (station: StoredStation) => {
    const [begin, until] = ranges?.get(station.id) ?? [start, end];
    return epochSpans(
      station.epochs,
      begin,
      until,
      source.metadata.archive,
      splitStarts(source.overrides?.splits?.[station.id], source.metadata.utc_offsets ?? [0, 0]),
    );
  };
  // A source that blocks this client fails every request after, so the run
  // stops rather than go on through its stations.
  let stopped: Blocked | undefined;
  const rejected: [string, number, number][] = [];
  const invalidated: NonNullable<Backfilled["invalidated"]> = new Map();
  const reopen = new Set<string>();
  for (const batch of chunks(wanted, 100)) {
    if (stopped || Date.now() > deadline) break;
    // Their rows in the source's years say they're being written until the batch
    // ends. Before the bounds are lowered, so a batch skipped here leaves them alone.
    const ids = batch.filter((s) => s.products.includes("levels")).map((s) => s.id);
    const written = new Map<string, YearStats | null>();
    const uncertain = new Set<string>();
    // Each fetched year file's levels outside the span by month, which its row keeps.
    const counted = new Map<string, MonthCounts>();
    const present = new Set<string>();
    const absent = new Set<string>();
    let marked: string[];
    try {
      marked = await markYears(store, sourceId, ids);
    } catch (error) {
      fail(`years (skipped ${batch.length} stations)`, error);
      continue;
    }
    // Before a batch, a station's value is lowered to where its fetch starts,
    // since the fetch may write preliminary values from there. A run killed
    // partway leaves it too early, which the next refetch reads again, rather
    // than too late, which nothing would correct. A `preliminary` run fetches
    // from the value itself, so it has nothing to lower.
    const prior = new Map<string, number | null>();
    const lowered = new Map<string, { preliminary: number }>();
    if (!ranges && !legacy)
      for (const station of batch) {
        if (!station.products.includes("levels")) continue;
        // A station with no row is new to compaction, which reads its files.
        // Only the current epoch's values count, so only its span lowers.
        // No read looks before the cutoff, so neither does the lowered value, and a
        // fetch that ends before it needs none.
        const span = spansOf(station).find((s) => s.epoch.id === epochOf(station));
        const known = bounds.get(station.id)?.preliminary;
        const from = span ? Math.max(span.from.getTime(), cutoff) : Infinity;
        if (
          !span ||
          from >= span.to.getTime() ||
          known === undefined ||
          (known && Date.parse(known) <= from)
        )
          continue;
        prior.set(station.id, known ? Date.parse(known) : null);
        lowered.set(station.id, { preliminary: from });
      }
    if (lowered.size)
      try {
        await writePreliminary(store, sourceId, lowered);
      } catch (error) {
        // Fetched unlowered, a killed run could leave these too late; they wait for the next run.
        fail(`bounds (skipped ${batch.length} stations)`, error);
        await commitYears(store, sourceId, marked, new Map()).catch((e) => fail("inventory", e));
        continue;
      }
    // Lowered stations that fetched no year of levels, having none to fetch or
    // stopping first, get their value back.
    const fetched = new Set<string>();
    const walked: string[] = [];

    await pool(batch, positive("concurrency"), async (station) => {
      if (stopped || Date.now() > deadline) return;
      const spans = spansOf(station);
      const current = epochOf(station);
      const [firstStated, lastStated] = statedYears(source, station);
      // Whether a fetch failed, or the budget ended the walk, so a budgeted run walks it again.
      let unfinished = false;
      let cutShort = false;
      let levels: string | undefined;
      // The years of the station's levels whose fetch failed, or skipped part-written, which go unrecorded.
      const failedYears = new Set<string>();
      for (const product of station.products)
        for (const { epoch, from: since, to: until } of spans) {
          if (stopped || cutShort) break;
          // One read per series tells which years are done, rather than one per year;
          // --skip-written needs a listing, and a read of years from 2026 on.
          let plan;
          let files;
          const ownEpoch = product === "levels" && epoch.id === current;
          try {
            const dir = seriesDir(
              storeFor(station),
              product,
              station.source,
              station.source_id,
              epoch.id,
            );
            plan = await yearsToFetch(dir, since, until, mode, now, station.source_qc_start);
            if (plan.fetch.length) files = seriesFiles(dir, readerOf(product));
            // A station picked for its preliminary value is read again even with no year
            // left to fetch, so one the source finalized drops out.
            if (ownEpoch && (plan.fetch.length || ranges)) levels = dir;
          } catch (error) {
            fail(`${station.id} ${product}`, error);
            unfinished = true;
            if (product === "levels")
              for (const [from] of years(since, until))
                failedYears.add(`${epoch.id} ${from.getUTCFullYear()}`);
            continue;
          }
          skipped += plan.skipped;
          // A year skipped but not known to be whole goes unrecorded (`partial`).
          if (product === "levels")
            for (const y of plan.partial) failedYears.add(`${epoch.id} ${y}`);
          for (const [from, to] of plan.fetch) {
            if (stopped) break;
            // A station's years can outlast the budget, so they stop at it too.
            if (Date.now() > deadline) {
              unfinished = cutShort = true;
              break;
            }
            const year = from.getUTCFullYear();
            const key = emptyKey(station.id, product, epoch.id, year);
            const compacted = product === "levels" && year >= COMPACTED_SINCE;
            const listed = plan.listed?.has(year);
            const series = files!;
            const stored = async () => listed || (await series.get(year)).rows.length > 0;
            const label = `${station.id} ${product} ${year}${epoch.id === current ? "" : ` (epoch ${epoch.id})`}`;
            const report: YearReport = { dropped: new Dropped(), allOutOfSpan: false };
            const invalidate = () => {
              if (emptyRecord?.delete(key)) emptyFound = true;
              invalidated.set(key, { id: station.id, epoch: epoch.id, at: now });
              if (product === "levels") rejected.push([station.id, epoch.id, year]);
              reopen.add(station.id);
              unfinished = true;
              if (product === "levels") failedYears.add(`${epoch.id} ${year}`);
            };
            try {
              const seen = empty?.get(key);
              if (
                empty &&
                seen &&
                previousYears &&
                Date.parse(seen) > (previousYears.invalidated?.get(key)?.at ?? -Infinity)
              ) {
                // Compaction can create a partial file after we cached an empty answer.
                if (!compacted || !(await stored())) {
                  emptySkipped++;
                  continue;
                }
                empty.delete(key);
                emptyFound = true;
              }
              if (ownEpoch) fetched.add(station.id);
              const rows = await backfillYear(
                source,
                station,
                product,
                from,
                to,
                epoch,
                series,
                written,
                report,
              );
              if (
                ((rows !== "empty" && rows !== undefined) ||
                  report.dropped.count ||
                  report.hadFile) &&
                emptyRecord?.delete(key)
              )
                emptyFound = true;
              if (report.months) counted.set(series.path(year), report.months);
              if (product === "levels" && report.hadFile && !written.has(series.path(year)))
                present.add(series.path(year));
              // Counted whatever came of the year, so a source whose values all turned to fill shows as that.
              if (report.dropped.count) {
                leftOut.merge(report.dropped);
                leftOutYears++;
                const note = `left out ${report.dropped.describe()}`;
                if (report.allOutOfSpan) {
                  badYears.push(label);
                  console.log(
                    `${label}: every level the source sent was outside the span, so the year is ${rows} rows flagged bad; ${note}`,
                  );
                } else if (rows === "empty" || rows === undefined) console.log(`${label}: ${note}`);
                else console.log(`${label}: ${rows} rows; ${note}`);
              }
              // An empty answer for a year from 2026 on that has a file, perhaps compaction's
              // last weeks, may be an outage, so it doesn't vouch for the rest of the year.
              if (rows === "empty") {
                // Rejected readings are a response. Never cache them as an empty
                // year or report a completed walk when there is no file.
                if (report.dropped.count && !report.hadFile) {
                  invalidate();
                  if (product === "levels") absent.add(series.path(year));
                  const [begin, endAt] = ranges?.get(station.id) ?? [start, end];
                  if (
                    campaign ||
                    (begin.getTime() <= Date.UTC(year, 0, 1) &&
                      Date.UTC(year + 1, 0, 1) <= Math.min(endAt.getTime(), now)) ||
                    (keepsEmptyYears(source.metadata) && !emptyRecord)
                  )
                    fail(label, new Error(`no storable ${product} for the year`));
                  continue;
                }
                // A year with a file keeps being asked for, so an outage never blocks its refill.
                // One outside the station's stated record isn't recorded: publish never judges
                // it, and a static release has centuries of them, most answered unread.
                const cacheable =
                  empty &&
                  year >= firstStated &&
                  year <= lastStated &&
                  wholeEndedYear(from, to, now);
                if ((compacted || cacheable) && (await stored())) {
                  if (compacted) failedYears.add(`${epoch.id} ${year}`);
                } else if (cacheable) {
                  empty.set(key, new Date(now).toISOString());
                  emptyFound = true;
                  emptyRecorded++;
                }
              } else if (rows !== undefined && !report.dropped.count)
                console.log(`${label}: ${rows} rows`);
            } catch (error) {
              // A failed neighbor read can stop QC after the target and its datum
              // are known. Its fetch counts still belong to the target.
              if (report.received) {
                if (!report.hadFile) invalidate();
                else if (emptyRecord?.delete(key)) emptyFound = true;
              }
              if (product === "levels" && (report.writeFailed || report.hadFile)) {
                if (report.writeFailed) uncertain.add(station.id);
                const file = series.path(year);
                if (report.months) counted.set(file, report.months);
                if (!written.has(file)) {
                  // COPY may have landed without an acknowledgment. The failed
                  // write invalidated the cache. An old file proves only presence.
                  if (
                    report.hadFile ||
                    (await series.get(year).then(
                      (r) => r.rows.length > 0,
                      () => false,
                    ))
                  )
                    present.add(file);
                  else
                    console.warn(
                      `${label}: could not confirm a year file. Run backfill with --refetch to restore the fetch counts.`,
                    );
                }
              }
              if (error instanceof Blocked) stopped ??= error;
              else fail(label, error);
              unfinished = true;
              if (product === "levels") failedYears.add(`${epoch.id} ${from.getUTCFullYear()}`);
            }
          }
        }
      // Whatever the fetches did, the files now say where the preliminary values start.
      // Bounds an older build wrote are left alone, so there's nothing to read for.
      if (levels && !legacy)
        try {
          // Within the current epoch, the rows compaction counts.
          const epoch = station.epochs.find((e) => e.id === epochOf(station))!;
          const window: [number, number] = [
            epoch.since ? Date.parse(epoch.since) : -Infinity,
            epoch.until ? Date.parse(epoch.until) : Infinity,
          ];
          preliminary.set(station.id, await earliestPreliminary(levels, window, fromYear));
        } catch (error) {
          fail(`${station.id} preliminary`, error);
          unfinished = true;
        }
      // A stop or the budget may have cut the station's walk short. Publish judges the empty years.
      const cut = stopped || cutShort;
      if (backfilled && !cut && station.products.includes("levels")) {
        const [begin, until] = ranges?.get(station.id) ?? [start, end];
        recordWalk(backfilled, station, spans, begin, until, now, failedYears);
      }
      if (!cut && !unfinished) walked.push(station.id);
      await saveEmpty();
    });
    await saveEmpty(true);
    // A batch whose record, inventory or bounds weren't written isn't done, so a budgeted run walks it again,
    // nor one whose record couldn't be read, so its years weren't recorded.
    let batchSaved = backfilled !== undefined;
    if (reopen.size)
      try {
        const rows = await reopenCampaigns(store, sourceId, reopen);
        if (campaign) campaign.rows = rows;
        reopen.clear();
      } catch (error) {
        for (const entry of invalidated.values()) entry.reopen = true;
        fail("reopening stations", error);
        batchSaved = false;
      }
    // Merged into the record as it is now, so a compaction's years since this run started stay.
    if (backfilled && (backfilled.size || rejected.length || invalidated.size))
      try {
        const record = mergeBackfilled(await readBackfilled(store, sourceId), backfilled);
        for (const [id, epoch, year] of rejected) forgetYear(record, id, epoch, year);
        for (const [key, value] of invalidated) (record.invalidated ??= new Map()).set(key, value);
        await writeBackfilled(store, sourceId, record);
        invalidated.clear();
        backfilled.clear();
        rejected.length = 0;
      } catch (error) {
        fail("backfilled years", error);
        batchSaved = false;
      }
    try {
      await commitYears(
        store,
        sourceId,
        marked.filter((id) => !uncertain.has(id)),
        written,
        counted,
        present,
        absent,
      );
    } catch (error) {
      fail("inventory", error);
      batchSaved = false;
    }
    for (const [id, time] of prior)
      if (!fetched.has(id) && !preliminary.has(id)) preliminary.set(id, { preliminary: time });
    boundsUnsaved = false;
    await save();
    if (boundsUnsaved) batchSaved = false;
    if (campaign && batchSaved && walked.length) {
      for (const id of walked) campaign.done.add(id);
      try {
        campaign.rows = await writeCampaign(
          store,
          sourceId,
          campaign.rows,
          campaign.key,
          campaign.done,
        );
        finished += walked.length;
      } catch (error) {
        fail("stations walked", error);
        // Not counted as done, so a chain doesn't go on as if they were.
        for (const id of walked) campaign.done.delete(id);
        unsaved = true;
      }
    }
  }
  // Values set before any batch, such as the stations behind the cutoff.
  await save();
  const why = { written: "already written", complete: "already complete", none: "" }[mode];
  if (why) console.log(`${sourceId}: skipped ${skipped} years ${why}`);
  if (emptySkipped)
    console.log(`${sourceId}: skipped ${emptySkipped} years found empty in the last 30 days`);
  // A jump here, against the years written, is the sign of an outage answering with nothing.
  if (emptyRecorded)
    console.log(`${sourceId}: recorded ${emptyRecorded} years with no file that came back empty`);
  await reportLeftOut(sourceId, leftOut, leftOutYears, badYears);
  console.log(`${sourceId}: ${failed.length} failed`);
  if (campaign) {
    const left = wanted.filter((s) => !campaign!.done.has(s.id)).length;
    // Done: a run with these arguments starts over, unless the record can't be written.
    if (!left && !unsaved)
      try {
        await writeCampaign(store, sourceId, campaign.rows, campaign.key, null);
      } catch (error) {
        fail("stations walked", error);
      }
    console.log(`${sourceId}: ${finished} stations walked, ${left} left for a run with --resume`);
    await reportLeft({ left, done: unsaved ? 0 : finished, waiting: 0 });
  }
  if (stopped) console.error(`${sourceId}: stopped: ${stopped.message}`);
  for (const f of failed) console.error(`  ${f}`);
  if (failed.length || stopped) process.exitCode = 1;
}

/**
 * Print what a backfill left out as outside the store's span, and the years where that was every
 * level, and add them to the workflow run's page. A source whose values all turned to fill
 * shows here as bad values, not as a station gone quiet.
 */
async function reportLeftOut(
  sourceId: string,
  leftOut: Dropped,
  years: number,
  bad: string[],
): Promise<void> {
  if (!leftOut.count) return;
  const lines = [
    `${sourceId}: left out ${leftOut.describe()} in ${years} series years`,
    ...(bad.length
      ? [
          `${sourceId}: ${bad.length} series years held no other level, so they are written as rows flagged bad:`,
          ...bad.slice(0, 100).map((b) => `  ${b}`),
          ...(bad.length > 100 ? [`  and ${bad.length - 100} more`] : []),
        ]
      : []),
  ];
  console.log(lines.join("\n"));
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page) await appendFile(page, ["```", ...lines, "```", ""].join("\n"));
}

/**
 * The stations of `list` that `stations.parquet` lists erratum `id` at, as
 * the last publish gave them. An erratum of another source fails the run, so
 * a typo doesn't pass as a refetch of nothing. An erratum listed at none of
 * the source's stations, as one is once the agency has fixed its data, or a
 * store that publishes no errata, such as one never published, has nothing
 * to refetch, and says so.
 */
async function listedAt(
  store: string,
  sourceId: string,
  list: StoredStation[],
  id: string,
): Promise<StoredStation[]> {
  const erratum = errata.find((e) => e.id === id);
  if (erratum?.source !== sourceId) throw new Error(`${id} isn't an erratum of ${sourceId}'s`);
  const published = await readPublishedErrata(stationsPath(store));
  if (!published.size) {
    console.log(
      `${id}: ${stationsPath(store)} is missing or lists no station's errata, so nothing is fetched`,
    );
    return [];
  }
  const named = list.filter((s) => published.get(s.id)?.includes(id));
  console.log(`${id}: ${named.length} stations, as ${stationsPath(store)} lists it`);
  return named;
}

/**
 * Print the stations whose values are still preliminary from before `cutoff`,
 * which `backfill … preliminary` doesn't fetch again from there, and add them to the workflow
 * run's page.
 */
async function reportPast(
  sourceId: string,
  cutoff: Date,
  past: { id: string; preliminary: string }[],
): Promise<void> {
  if (!past.length) return;
  // The run's page holds 1 MiB, so a long list is cut short there and here.
  const lines = [
    `${sourceId}: ${past.length} stations hold values still preliminary from before ${cutoff.toISOString().slice(0, 10)}, past the cutoff:`,
    ...past.slice(0, 1000).map((p) => `  ${p.id} since ${p.preliminary}`),
    ...(past.length > 1000 ? [`  and ${past.length - 1000} more`] : []),
  ];
  console.log(lines.join("\n"));
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page) await appendFile(page, ["```", ...lines, "```", ""].join("\n"));
}

/**
 * A source registered since the last Monthly refresh has no list yet, so the
 * scheduled jobs that pick it up have nothing to do until that refresh starts it.
 */
async function notStarted(sourceId: string): Promise<void> {
  const note = `${sourceId}: no station list yet; the Monthly workflow starts it, or dispatch Monthly with \`sources: ${sourceId}\` to start it now`;
  console.log(note);
  // On a run's page too, so a store that lost everything doesn't pass unseen.
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=No station list::${note}`);
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page) await appendFile(page, `${note}\n`);
}

async function compact(sourceId: string, days: number): Promise<void> {
  let live = 0;
  const source = sourceOf(sourceId);
  const started = await startedListOf(storeOfSource(source.metadata), source);
  if (!started && recoveryRequested)
    throw new Error(`${sourceId}: recovery requires a station list`);
  if (!started) return await notStarted(sourceId);
  const summary = await reporting(`compact ${sourceId}`, async () => {
    if (!Number.isInteger(days) || days < 1 || days > RECENT_DAYS)
      throw new Error(`--days must be a whole number from 1 to ${RECENT_DAYS}`);
    const concurrency = positive("concurrency");
    setConnections(concurrency);
    const stations = started;
    live = stations.filter(
      (s) => s.live && s.status === "active" && s.products.includes("levels"),
    ).length;
    const [start, end] = lastDays(Date.now(), days);
    return compactDaily({
      source,
      stations,
      store: storeOfSource(source.metadata),
      unattended: values.unattended,
      recoverDay: values["recover-day"],
      keepArchive: values["keep-archive"],
      sha256: values.sha256,
      acceptMissing: values["accept-missing"],
      concurrency,
      start,
      end,
      rebuildBounds: values["rebuild-bounds"],
    });
  });
  // A failed fold can leave a changed file. Surface the error even if its reread succeeded.
  if (summary.failed.length) process.exitCode = 1;
  // Every live station silent means the daily files are missing, empty or not being written.
  else if (live && summary.stale.length >= live) await liveSilent(sourceId);
}

/**
 * Ask the source about the rows compaction holds (src/verify.ts). Its answers
 * must be the source's current ones, so the disk cache is set aside.
 */
async function verifySource(sourceId: string): Promise<void> {
  const source = sourceOf(sourceId);
  if (!source.observations) {
    if (values.unattended) return note(`${sourceId}: no observations to ask, nothing to verify`);
    throw new Error(`${sourceId} has no observations to ask`);
  }
  const budget = values.budget === undefined ? undefined : Math.round((budgetMs() + 1) / 60_000);
  const store = storeOfSource(source.metadata);
  const started = await startedListOf(store, source);
  if (!started) return notStarted(sourceId);
  setTransport(fetchText);
  const concurrency = positive("concurrency");
  setConnections(concurrency);
  const summary = await reporting(`verify ${sourceId}`, () =>
    verify({ source, stations: started, store, budget, concurrency }),
  );
  if (summary.failed.length) process.exitCode = 1;
}

/**
 * Fails a compaction that found no live station with values, which the live
 * poller has to be looked at for. A migration's step goes on instead, saying so
 * on the run's page: its fold is done, and Compact daily watches the poller.
 */
async function liveSilent(sourceId: string): Promise<void> {
  const migration = process.env.STILLWELL_MIGRATION;
  if (!migration) {
    process.exitCode = 1;
    return;
  }
  const note = `compact ${sourceId}: no live station has values in the days folded; ${migration} goes on`;
  console.log(process.env.GITHUB_ACTIONS ? `::warning title=Live values missing::${note}` : note);
  const page = process.env.GITHUB_STEP_SUMMARY;
  if (page) await appendFile(page, `${note}\n`);
}

/**
 * Run a job and print its summary, adding it to the workflow run's page when
 * there is one. A job that throws still leaves a line there saying why.
 */
async function reporting(title: string, run: () => Promise<RunSummary>): Promise<RunSummary> {
  const page = process.env.GITHUB_STEP_SUMMARY;
  let summary;
  try {
    summary = await run();
  } catch (error) {
    if (page)
      await appendFile(
        page,
        `### ${title}\n\nFailed: ${error instanceof Error ? error.message : error}\n`,
      );
    throw error;
  }
  const text = formatSummary(summary);
  console.log(text);
  if (page) await appendFile(page, text);
  return summary;
}

/** A command-line option that must be a whole number of at least 1. */
function positive(name: "concurrency" | "budget", fallback?: string): number {
  const value = Number(values[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`--${name} must be a whole number of at least 1`);
  return value;
}

/**
 * `--budget` in milliseconds, a millisecond short, so a budget of 0 is already past when a run
 * looks: it starts no station and still counts those that are due.
 */
function budgetMs(fallback?: string): number {
  const value = values.budget ?? fallback ?? "";
  if (!/^\d{1,3}$/.test(value))
    throw new Error("--budget must be a whole number of minutes, from 0 to 999");
  return Number(value) * 60_000 - 1;
}

/** A station by its ID or its source's own code. */
function find(list: StoredStation[], sourceId: string, id: string): StoredStation {
  const station = list.find((s) => s.id === id || s.id === `${sourceId}/${id}`);
  if (!station) throw new Error(`No station ${id} in ${sourceId}'s list`);
  return station;
}

/**
 * Requalify stations 100 at a time. A station whose turn comes after `until`
 * isn't started, and is returned in `left`; one requalified without a failure
 * goes to `finished` once its files are written. Those in `first` go first,
 * each over its own years. With a budget, `all` takes only the stations the
 * inventory has a file in range for, or has marked as being written, or every
 * station for a source without one.
 */
async function requalifyStations(
  sourceId: string,
  ids: string,
  start: number,
  end: number,
  until = Infinity,
  finished?: (id: string) => Promise<void>,
  first = new Map<string, { start: number; end: number }>(),
): Promise<RunSummary & { left: string[] }> {
  if (start >= end)
    throw new Error(`requalify ${start} ${end} holds no year; the end is exclusive`);
  if (values.shard && ids !== "all") throw new Error("--shard splits `all`, not named stations");
  const source = sourceOf(sourceId);
  const store = storeOfSource(source.metadata);
  const list = await listOf(store, source);
  // Every station with files, inactive ones too, since their stored values are QC'd as well.
  let stations = ids === "all" ? list : ids.split(",").map((id) => find(list, sourceId, id));
  if (values.shard) stations = shard(stations, ...parseShard(values.shard));
  // Only a budgeted run, whose budget the rest would spend: an inventory a
  // short listing left a row out of would otherwise hide a station from a hand run.
  const rows = ids === "all" && until < Infinity ? await readYears(store, sourceId) : null;
  if (rows) {
    const due = new Set(
      [...rows.values()]
        .filter((r) => {
          const { start: from, end: to } = first.get(r.id) ?? { start, end };
          return r.year === null || (r.year >= from && r.year < to);
        })
        .map((r) => r.id),
    );
    // A saved station always, so a row the listing left out doesn't drop its saved years.
    stations = stations.filter((s) => due.has(s.id) || first.has(s.id));
  }
  stations = [
    ...stations.filter((s) => first.has(s.id)),
    ...stations.filter((s) => !first.has(s.id)),
  ];
  setConnections(positive("concurrency"));
  const left: string[] = [];
  const summary = await reporting(`requalify ${sourceId} ${start}–${end}`, async () => {
    const s: RunSummary = {
      title: `requalify ${sourceId} ${start}–${end}`,
      stations: stations.length,
      updated: 0,
      stale: [],
      failed: [],
      waiting: [],
      values: 0,
      files: 0,
    };
    for (const batch of chunks(stations, 100)) {
      const ids = batch.map((station) => station.id);
      // Out of time: the rest aren't marked, which would rewrite the inventory for nothing.
      if (Date.now() > until) {
        left.push(...ids);
        continue;
      }
      const written = new Map<string, YearStats>();
      // A batch that can't be marked isn't written, so the years can't go stale.
      let marked: string[];
      try {
        marked = await markYears(store, sourceId, ids);
      } catch (error) {
        // Each named, so a budgeted run saves them for the next.
        for (const id of ids)
          s.failed.push(
            `${id}: inventory not marked: ${error instanceof Error ? error.message : error}`,
          );
        continue;
      }
      const uncertain = new Set<string>();
      const late = await poolUntil(batch, positive("concurrency"), until, async (station) => {
        try {
          const { files, changed, dropped, warnings } = await requalifyInWorker(
            sourceId,
            station,
            storeFor(station),
            first.get(station.id)?.start ?? start,
            first.get(station.id)?.end ?? end,
            written,
          );
          if (files) s.updated++;
          s.files += files;
          s.values += changed;
          if (dropped.count) {
            (s.dropped ??= new Dropped()).merge(dropped);
            console.log(`${station.id}: left out ${dropped.describe()}`);
          }
          for (const w of warnings) (s.warned ??= []).push(`${station.id}: ${w}`);
        } catch (error) {
          s.failed.push(`${station.id}: ${error instanceof Error ? error.message : error}`);
          if (error instanceof UnreportedWrite) uncertain.add(station.id);
          return;
        }
        await finished?.(station.id);
      });
      left.push(...late.map((station) => station.id));
      try {
        // Both a worker that dies and a write that throws can leave an unreported file.
        await commitYears(
          store,
          sourceId,
          marked.filter((id) => !uncertain.has(id)),
          written,
        );
      } catch (error) {
        s.failed.push(`years: ${error instanceof Error ? error.message : error}`);
      }
    }
    // First, so the summary's first 20 warnings never leave it out.
    if (left.length)
      (s.warned ??= []).unshift(`${left.length} stations not started, for the next run`);
    s.stations -= left.length;
    return s;
  });
  if (summary.failed.length) process.exitCode = 1;
  return { ...summary, left };
}

async function fitStations(sourceId: string, ids?: string): Promise<void> {
  const source = sourceOf(sourceId);
  const store = storeOfSource(source.metadata);
  if (ids && values.shard) throw new Error("--shard splits every station, not named ones");
  // A budget is minutes of a job's six hours, and 0 fits nothing and still says how many stations are due.
  if (values.budget !== undefined && !/^\d{1,3}$/.test(values.budget))
    throw new Error("--budget must be a whole number of minutes, from 0 to 999");
  // A source the adapter reads no levels from, such as one of predictions only, has nothing to fit.
  if (!source.observations && !source.metadata.hourly) {
    console.log(`fit ${sourceId}: its adapter reads no levels`);
    return;
  }
  // Monthly keeps up a source once any of its stations has constants, so fitting one by hand
  // starts that. A file of stations without constants, or an empty one, starts nothing.
  if (
    values["only-fitted"] &&
    ![...(await readFits(store, sourceId)).values()].some((f) => f.version !== null)
  ) {
    console.log(`fit ${sourceId}: no station has constants yet, and --only-fitted starts none`);
    return;
  }
  const list = await listOf(store, source);
  const only = ids
    ? ids.split(",").map((id) => (id.startsWith(`${sourceId}/`) ? id : `${sourceId}/${id}`))
    : values.shard
      ? shard(list, ...parseShard(values.shard)).map((s) => s.id)
      : undefined;
  const unknown = (ids ? only! : []).filter((id) => !list.some((s) => s.id === id));
  if (unknown.length) throw new Error(`${sourceId} lists no ${unknown.join(", ")}`);
  // A millisecond short, so a budget of 0 is already past when the run looks. The datums step
  // shares it, but for the stations this run fits, whose datums it always reduces.
  const until =
    values.budget !== undefined ? { until: Date.now() + Number(values.budget) * 60_000 - 1 } : {};
  const report = await fitSource(store, source, list, {
    now: new Date(),
    errata,
    all: values.all,
    ...(only ? { only } : {}),
    references: await loadReferences(store, sourceId, shown, values["accept-matches"]),
    // Preserve progress if a later batch or the datums process runs out of memory.
    checkpoint: (saved) => reportLeft(fitCounts(saved)),
    ...until,
    // Each station on a thread of its own, as many at once as the machine has cores for.
    concurrency: positive("concurrency"),
    log: (line) => console.log(line),
  });
  const lines = [
    `fit ${sourceId}: ${report.fitted.length} fitted, ${report.none.length} without constants, ${report.rescored.length} scored again, ${report.current} current, ${report.waiting.length} being written, ${report.left} left for the next run, ${report.failed.length} failed`,
    ...report.failed.map((f) => `  failed ${f}`),
  ];
  const summary = async (out: string[]) => {
    for (const line of out) console.log(line);
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (file) await appendFile(file, ["```", ...out, "```", ""].join("\n"));
  };
  // The fit's report first, so a datums step that throws doesn't hide it.
  await summary(lines).catch((error) => {
    // A summary error shouldn't prevent counting or reducing outstanding datums.
    console.error(error);
    process.exitCode = 1;
  });
  if (report.failed.length) process.exitCode = 1;
  // From the fits just written, so a station fitted in this run has its datums reduced in it too.
  const datums = await datumsSource(store, source, list, {
    now: new Date(),
    errata,
    all: values.all,
    ...(only ? { only } : {}),
    ...until,
    fitted: report.fitted,
    checkpoint: (saved) => reportLeft(fitCounts(report, saved)),
    concurrency: positive("concurrency"),
    log: (line) => console.log(line),
  });
  await reportLeft(fitCounts(report, datums));
  await summary([
    `datums ${sourceId}: ${datums.reduced.length} reduced, ${datums.none.length} of them without observed datums, ${datums.current} current, ${datums.waiting.length} being written, ${datums.stale.length} waiting for a fit, ${datums.left} left for the next run, ${datums.failed.length} failed`,
    ...datums.failed.map((f) => `  failed ${f}`),
  ]);
  if (datums.failed.length) process.exitCode = 1;
  // Not counted as left, and a source that finalizes waits whole for one station: a green run
  // that fitted nothing says why.
  if (report.waiting.length && process.env.GITHUB_ACTIONS)
    console.log(
      `::warning::fit ${sourceId}: ${report.waiting.length} stations wait on year files being written and aren't counted as left; a chain whose run leaves none has its next run read those files again`,
    );
}

/**
 * Writes a budgeted run's counts as the step's `left`, `done` and `waiting` outputs, which the Ingest
 * workflow's `next` job and the Monthly workflow's fit read. The last values for
 * each output win, so the datums report replaces the fit checkpoints.
 */
async function reportLeft(counts: Counts): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  if (file) await appendFile(file, chainOutputs(counts));
}

async function analyzeSource(sourceId: string): Promise<void> {
  const source = sourceOf(sourceId);
  const store = storeOfSource(source.metadata);
  const list = await listOf(store, source);
  setConnections(positive("concurrency"));
  // A run given a budget judges and requalifies within it, so a source whose every station is
  // due, as after a change to `JUDGE`, ends inside the job's time and says what it left. One
  // given none, as Monthly's, judges every station due and budgets only the requalify below.
  // So does one with `--all`: a station it left would keep a row no later run finds due.
  const budget =
    values.requalify && values.budget !== undefined && !values.all
      ? Date.now() + budgetMs()
      : undefined;
  const report = await analyze(store, source, list, {
    now: new Date(),
    all: values.all,
    concurrency: positive("concurrency"),
    until: budget,
  });
  const lines = [
    `analyze ${sourceId}: judged ${report.judged} stations${report.left ? `, out of time with ${report.left} not started` : ""}, ${report.changed.length} change QC, ${report.failed.length} failed, ${report.warned.length} with warnings`,
    ...report.changed.map(
      (c) =>
        `  ${c.id}: tidal ${c.from} → ${c.to}${c.tide_m === null ? "" : ` (M2 + O1 ${(c.tide_m * 100).toFixed(1)} cm)`}`,
    ),
    ...report.failed.map((f) => `  failed ${f}`),
    ...report.warned.map((w) => `  warning ${w}`),
  ];
  for (const line of lines) console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, ["```", ...lines, "```", ""].join("\n"));
  if (report.failed.length) process.exitCode = 1;
  if (!values.requalify) return;
  // Every year of every epoch, since a station's verdict holds for its whole
  // record; each station marked once its files are written, so a run stopped
  // partway leaves the rest pending for the next.
  const listed = new Map(list.map((s) => [s.id, s]));
  const analysis = await readAnalysis(store, sourceId);
  // Stations whose rules differ from their kind's come first; the rest are first verdicts that change nothing.
  const differs = (id: string) =>
    !isDeepStrictEqual(
      qcFor({ ...listed.get(id)!, tidal: null }),
      qcFor({ ...listed.get(id)!, ...analysis.get(id)! }),
    );
  const waiting = pending(analysis)
    .filter((id) => listed.has(id))
    .sort((a, b) => Number(differs(b)) - Number(differs(a)));
  // A station starts only within the budget, so the source's compaction isn't held off for long.
  const until = budget ?? Date.now() + budgetMs("120");
  // Finished stations are marked as others finish, at most every 5 minutes, and after each batch,
  // since a batch of 1-minute series can run for hours.
  const marks = requalifiedMarks(
    (ids) => markRequalified(store, sourceId, ids, new Date()),
    5 * 60_000,
  );
  let unmarked: string[] = [];
  let notStarted = 0;
  let finished = 0;
  try {
    let reached = 0;
    for (const batch of chunks(waiting, 100)) {
      if (Date.now() > until) {
        notStarted = waiting.length - reached;
        console.log(`analyze ${sourceId}: out of time, ${notStarted} stations not started`);
        break;
      }
      reached += batch.length;
      const { left } = await requalifyStations(
        sourceId,
        batch.join(","),
        0,
        10_000,
        until,
        (id) => {
          finished += 1;
          return marks.add(id);
        },
      );
      await marks.flush();
      if (left.length) {
        notStarted = waiting.length - reached + left.length;
        console.log(`analyze ${sourceId}: out of time, ${notStarted} stations not started`);
        break;
      }
    }
  } finally {
    // A throw out of a batch still writes the stations finished before it.
    unmarked = await marks.flush();
  }
  if (unmarked.length) {
    console.error(`analyze ${sourceId}: ${unmarked.length} requalified stations left unmarked`);
    process.exitCode = 1;
  }
  await reportLeft(
    analyzeCounts(
      report.left,
      report.settled,
      requalifyCounts(notStarted, finished, unmarked.length),
    ),
  );
}

async function withholdStations(sourceId: string): Promise<void> {
  const source = sourceOf(sourceId);
  const store = storeOfSource(source.metadata);
  const { ids, prefixes, rows } = await withhold(store, source, {
    accept: values["accept-withheld"],
  });
  const lines = [
    `${sourceId}: ${ids.length} withheld stations, ${prefixes.length} directories deleted, rows dropped for ${rows.length}`,
    ...ids.map((id) => `  ${id}: ${withheldReason(source, id)}`),
  ];
  if (ids.length)
    lines.push(
      `Refresh ${sourceId}'s list with the Monthly workflow (sources: ${sourceId}) to drop them from it and publish stations.parquet. In the Ingest workflow, this withhold's prune jobs run \`matches --prune\` and \`links --prune\`, which take their rows out of matches.parquet and links.parquet, as a migration's prune steps do after it; after a withhold run anywhere else, dispatch Ingest with each.`,
    );
  for (const line of lines) console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, ["```", ...lines, "```", ""].join("\n"));
}

/** Delete the files of a source's dropped records, or with --dry-run list them. */
async function dropStations(sourceId: string): Promise<void> {
  const drop = DROPS[sourceId];
  if (!drop) throw new Error(`${sourceId} drops no records`);
  const store = storeOfSource(sourceOf(sourceId).metadata);
  const dryRun = values["dry-run"];
  const { ids, prefixes, cleared } = await dropFiles(store, sourceId, drop, { dryRun });
  const lines = [
    `${sourceId}: ${ids.length} dropped stations with files, ${prefixes.length} directories ${dryRun ? "to delete (dry run)" : "deleted"}`,
    ...ids.map((id) => `  ${id}`),
    `${sourceId}: ${cleared.length} dropped stations' backfilled years ${dryRun ? "to clear (dry run)" : "cleared"}`,
  ];
  if (ids.length && !dryRun)
    lines.push(
      `Run \`compact ${sourceId} --rebuild-bounds\` and \`publish\` so the bounds and stations.parquet drop them. In the Ingest workflow, this drop's prune jobs run \`matches --prune\` and \`links --prune\`, which take their rows out of matches.parquet and links.parquet, as a migration's prune steps do after it; after a drop run anywhere else, dispatch Ingest with each.`,
    );
  for (const line of lines) console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, ["```", ...lines, "```", ""].join("\n"));
}

/** Drop rows outside their epoch's span that the right epoch holds, or with --dry-run list them. */
async function misplacedRows(sourceId: string): Promise<void> {
  const store = storeOfSource(sourceOf(sourceId).metadata);
  const dryRun = values["dry-run"];
  const unattended = values.unattended;
  if (unattended) {
    // A migration's check may still be reading the rows this would drop, and one that fails
    // can mean a split is wrong, so its source is left alone until it's done.
    const record = (await readJson(migrationsPath(STORE))) as MigrationRecord | null;
    const waits = unfinished(await loadMigrations(), record).get(sourceId);
    if (waits)
      return note(`${sourceId}: rows outside their epoch's span stay until ${waits} is done`);
    if (!(await startedListOf(store, sourceOf(sourceId)))) return notStarted(sourceId);
  }
  const list = await listOf(store, sourceOf(sourceId));
  const { files, unlisted, failed, settles } = await misplaced(
    store,
    sourceId,
    list,
    removePrefixes,
    {
      dryRun,
      keep: (id) => withheldReason(sourceOf(sourceId), id) === null,
      requirePublished: unattended,
    },
  );
  const iso = (t: number) => new Date(t).toISOString();
  const fileLines = files.map(
    (f) =>
      `  ${f.file}: ${f.dropped} ${dryRun ? "to drop" : "dropped"}${f.emptied ? ", empty" : ""}${f.kept.length ? `, ${f.kept.length} kept (${f.kept.filter((k) => k.epoch === null).length} in no epoch's span) from ${iso(f.kept[0]!.time)}` : ""}${f.waiting ? `, ${f.waiting} waiting for the published list` : ""}`,
  );
  const perFile = new Set(fileLines);
  const lines = [
    `${sourceId}: ${files.length} files with rows outside their epoch's span; ${files.reduce((n, f) => n + f.dropped, 0)} rows ${dryRun ? "to drop (dry run)" : "dropped"}, ${files.filter((f) => f.emptied).length} files ${dryRun ? "to delete" : "deleted"}, ${files.reduce((n, f) => n + f.kept.length, 0)} rows kept`,
    ...fileLines,
    ...(files.some((f) => f.waiting)
      ? [
          settles === null
            ? `${sourceId}: ${files.reduce((n, f) => n + f.waiting, 0)} rows wait for a publish whose epochs read them from the right files; publish once each station's new epochs are written, then run this again at least six hours later`
            : `${sourceId}: ${files.reduce((n, f) => n + f.waiting, 0)} rows wait until stations.parquet has stood six hours, which it has at ${iso(settles)}; run this again then`,
        ]
      : []),
    ...(unlisted.length
      ? [
          `${sourceId}: ${unlisted.length} files of no listed station or epoch, left as they are`,
          ...unlisted.map((f) => `  ${f}`),
        ]
      : []),
  ];
  if (failed.length) {
    lines.push(
      `${sourceId}: ${failed.length} year files the inventory couldn't read; their stations stay marked for compaction to read again`,
      ...failed.map((f) => `  ${f}`),
    );
    process.exitCode = 1;
  }
  // Rows that wait are work left undone, so a run that leaves them fails. An unattended run
  // comes round again, so it only warns: any publish in the six hours before it makes them wait.
  if (unattended && files.some((f) => f.waiting) && process.env.GITHUB_ACTIONS)
    console.log(
      `::warning title=Moved rows wait::${sourceId}: ${files.reduce((n, f) => n + f.waiting, 0)} rows left for a later run`,
    );
  if (!dryRun && !unattended && files.some((f) => f.waiting)) process.exitCode = 1;
  // Compact daily publishes after its unattended runs.
  if (!dryRun && !unattended && files.some((f) => f.dropped))
    lines.push(
      "Run `publish` to rebuild stations.parquet. Bounds count only rows within an epoch's span, so they stand.",
    );
  for (const line of lines) console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  // An unattended run lists the same files every night, so its page leaves out each file's line.
  const page = unattended ? lines.filter((line) => !perFile.has(line)) : lines;
  if (file && !(unattended && !files.length && !unlisted.length))
    await appendFile(file, ["```", ...page, "```", ""].join("\n"));
}

/** Print a line and add it to the workflow run's page, when there is one. */
async function note(line: string): Promise<void> {
  console.log(line);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, `${line}\n`);
}

function parseEpoch(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`Not an epoch: ${value}`);
  return Number(value);
}

function parseYear(value: string): number {
  if (!/^\d{4}$/.test(value)) throw new Error(`Not a year: ${value}`);
  return Number(value);
}

function parseDate(value: string): Date {
  const day = /^\d{4}$/.test(value) ? `${value}-01-01` : value;
  const date = new Date(day);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day)
    throw new Error(`Not a date: ${value}`);
  return date;
}

function usage(): never {
  console.error(
    "usage: ingest.ts stations [source...] [--accept-epochs] [--accept-withheld] [--no-publish] | publish | links [--concurrency N] [--prune] | matches [--concurrency N] [--accept-matches] [--prune] | backfill <source> <station,...|all|preliminary|erratum:ID> <start> <end> [--first FILE] [--shard I/N] [--refetch | --skip-written] [--skip-unscreened] [--with-inactive] [--existing-only] [--budget MINUTES [--resume]] | compact <source> [--days N] [--rebuild-bounds] [--unattended | --recover-day YYYY-MM-DD --sha256 HASH | --keep-archive YYYY-MM-DD --sha256 HASH | --accept-missing YYYY-MM-DD] | verify <source> [--budget MINUTES] [--concurrency N] [--unattended] | requalify <source> <station,...|all> <start> <end> [--shard I/N] [--budget MINUTES] | withhold <source> [--accept-withheld] | drop <source> [--dry-run] | misplaced <source> [--dry-run | --unattended] | delete-years <source> <station> <epoch> <year,...> | inventory <source> [--rebuild-inventory] | steps <source> [--budget MINUTES] | analyze <source> [--all] [--requalify [--budget MINUTES]] | fit <source> [station,...] [--all] [--shard I/N] [--concurrency N] [--budget MINUTES] [--only-fitted] [--accept-matches]",
  );
  process.exit(1);
}
