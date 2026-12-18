import type { Product } from "../schema.ts";

/**
 * The store's layout, under a root that is a local directory or an `s3://` URL:
 *
 *   stations.parquet                                      one row per series
 *   offsets.parquet                                       each station's offsets by epoch, rebuilt with stations.parquet
 *   links.parquet                                         offsets measured between linked series' levels, once a month
 *   matches.parquet                                       nearby series compared by their levels, once a month, for linking
 *   checks.parquet                                        what publish found wrong with links and datums, rebuilt with stations.parquet
 *   checks-history.parquet                                the findings of checks.parquet the latest publish no longer found, rebuilt with it
 *   sources.json                                          license, attribution, contact, finalizes and active stations per source
 *   errata.json                                           errors in what sources publish, and what the store does about them
 *   datapackage.json                                      the definition of each file here for readers (files.ts)
 *   sources.schema.json, errata.schema.json               the JSON Schemas of sources.json and errata.json
 *   .state/migrations.json                                the Migrations workflow's record (scripts/migrations.ts)
 *   .state/applied-baseline.json                          when the Apply errata workflow's record began
 *   .state/reports/<name>.json                            a work-planning report for the site's page, each night (scripts/publish-reports.ts)
 *   <source>/stations.parquet                             one source's list, with datum epochs
 *   <source>/inventory.parquet                                each year file of levels: hours, values by flag and a version
 *   <source>/analysis.parquet                             what analysis measures from each station's levels, such as whether they carry a tide
 *   <source>/days.parquet                                 each year file's daily median and mean of the levels QC passes
 *   <source>/steps.parquet                                the zero steps the monthly scan found, and the stations it didn't reach
 *   <source>/fits.parquet                                 each station's harmonic fit: its window, the files it read and its scores
 *   <source>/constituents.parquet                         each fit's candidate constituents, kept or not, with their constants
 *   <source>/datums.parquet                               each fit's tidal datums: observed from its levels, and predicted from its constants
 *   <source>/references.parquet                           slackwater-database's constants for each fitted gauge, scored on the fit's held-out year
 *   <source>/<station>/levels/<epoch>/<year>.parquet      observed levels
 *   <source>/<station>/extremes/<epoch>/<year>.parquet    the source's observed high and low waters
 *   <source>/<station>/predictions/<epoch>/<year>.parquet the source's predicted curve
 *   <source>/<station>/predicted-extremes/<epoch>/<year>.parquet the source's predicted high and low waters
 *   <source>/recent/<YYYY-MM-DD>.parquet                  one UTC day of every live station's values
 *   <source>/.state/folds.json                            the daily versions compaction has accounted for
 *   <source>/.state/held.json                             the daily rows compaction held, by day and station, for `verify`
 *   <source>/.state/explained.json                        what `verify` found the source says about those rows
 *   <source>/.state/bounds.parquet                        first, last, earliest preliminary and screened, by compaction and backfill
 *   <source>/.state/empty.json                            empty answers for `--skip-written`, kept 30 days (key, seen, version 2)
 *   <source>/.state/backfilled.json                       each station's completed years and invalidated empty answers, by epoch
 *   <source>/.state/backfill.json                         stations each budgeted `backfill … all` walked, which `--resume` leaves out
 *   <source>/.state/requalify.json                        stations a `requalify --budget` run didn't finish, for the next
 *   <source>/.state/applied.json                          the errata spans the source's stored flags were last worked out against (src/jobs/errata.ts)
 *   <source>/.state/history/stations/<time>.parquet       the list as each refresh started, less withheld stations
 *   <source>/.state/history/stations/<time>.json          what that refresh changed
 *   <source>/.state/history/analysis/<time>.json          stations whose QC an analysis changed
 *
 * Every file about a source is under `<source>/`, and the root holds only
 * store-wide files, `.state/` and source folders. `.state/` holds the store's
 * own working files, for ingest and the site's reports; nothing in it is
 * defined in files.ts. A source ID starts with a
 * letter, so it is never `.state`, and no glob starts at the root, since `*`
 * matches `.state` as well as a source.
 *
 * `<station>` is the station's `source_id`, which `isUrlSafe` keeps to
 * characters a key and a URL both hold as they are, so a station's `id` is the
 * start of its files' keys: `coops/9447130/levels/1/2024.parquet`. Since a
 * station's directory sits beside the source's own files, `isStationDir` keeps
 * a `source_id` from naming one of them. Each datum epoch has a directory of
 * its own, numbered from 1, and every file is in its epoch's one datum.
 *
 * Each function takes the root and returns a path under it; with `""` for the
 * root it returns the key, with no leading slash.
 */
export const DATASET: Record<Product, string> = {
  levels: "levels",
  extremes: "extremes",
  predictions: "predictions",
  predicted_extremes: "predicted-extremes",
};

/** Every product a station can have files for. */
export const PRODUCTS = Object.keys(DATASET) as Product[];

/** The folder of the store's own working files, at the root and in each source's. */
export const STATE = ".state";

/** `path` under `root`, or `path` alone for the root `""`. */
function under(root: string, path: string): string {
  return root === "" ? path : `${root}/${path}`;
}

export function seriesPath(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
  year: number,
  epoch = 1,
): string {
  return `${seriesDir(root, product, source, sourceId, epoch)}/${year}.parquet`;
}

/** The directory that holds one epoch's yearly files. */
export function seriesDir(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
  epoch = 1,
): string {
  return `${stationDir(root, product, source, sourceId)}/${epoch}`;
}

/**
 * Whether a `source_id` can go into a key and a URL as it is: letters, digits,
 * `.`, `_`, `~` and `-`, and not only dots.
 */
export function isUrlSafe(sourceId: string): boolean {
  return /^[\w.~-]+$/.test(sourceId) && !/^\.+$/.test(sourceId);
}

/** The names in a source's folder that aren't a station's directory. */
const SOURCE_NAMES = new Set(["recent"]);

/**
 * Whether a `source_id` can name a directory in its source's folder: not
 * `recent`, nor starting with a dot as `.state` does, nor ending as the
 * source's files do.
 */
export function isStationDir(sourceId: string): boolean {
  return (
    !SOURCE_NAMES.has(sourceId) && !sourceId.startsWith(".") && !/\.(parquet|json)$/.test(sourceId)
  );
}

/** An ID with each character a URL would have to encode as `_`, for a source whose own IDs can hold one. */
export function urlSafe(id: string): string {
  return id.replace(/[^\w.~-]/g, "_");
}

/** A station's directory, which holds a directory per product; its key is the station's `id`. */
export function stationRoot(root: string, source: string, sourceId: string): string {
  // A no-op for a URL-safe ID; it still finds the files of a withheld ID that isn't one.
  return under(root, `${source}/${encodeURIComponent(sourceId)}`);
}

/** A station's directory for one product, which holds its epochs' directories. */
export function stationDir(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
): string {
  return `${stationRoot(root, source, sourceId)}/${DATASET[product]}`;
}

/** A glob for every station's files in every epoch, for one source and product. */
export function sourceSeriesFiles(root: string, product: Product, source: string): string {
  return under(root, `${source}/*/${DATASET[product]}/*/*.parquet`);
}

/** A glob for a station's files in every epoch, for one product. */
export function stationFiles(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
): string {
  return `${stationDir(root, product, source, sourceId)}/*/*.parquet`;
}

/** What a series file's path says: its source, station directory as stored, product, epoch and year. */
export type SeriesFile = {
  source: string;
  product: Product;
  /** The station's directory, still URL-encoded. */
  dir: string;
  epoch: number;
  year: number;
};

/**
 * Read a series file's path, `<source>/<station>/<product>/<epoch>/<year>.parquet`
 * under any root, from its end; null for a path of any other shape.
 */
export function seriesFileOf(path: string): SeriesFile | null {
  const parts = path.split("/");
  if (parts.length < 5) return null;
  const [source, dir, folder, epochPart, file] = parts.slice(-5) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const product = PRODUCTS.find((p) => DATASET[p] === folder);
  const year = /^\d{4}\.parquet$/.test(file) ? Number(file.slice(0, 4)) : NaN;
  const epoch = /^[1-9]\d*$/.test(epochPart) ? Number(epochPart) : NaN;
  if (!product || !dir || !Number.isInteger(year) || !Number.isInteger(epoch)) return null;
  return { source, product, dir, epoch, year };
}

/** A source's folder, which holds every file about it. */
export function sourceDir(root: string, source: string): string {
  return under(root, source);
}

function sourceFile(root: string, source: string, name: string): string {
  return under(root, `${source}/${name}`);
}

function sourceState(root: string, source: string, name: string): string {
  return under(root, `${source}/${STATE}/${name}`);
}

export function stationListPath(root: string, source: string): string {
  return sourceFile(root, source, "stations.parquet");
}

export function boundsPath(root: string, source: string): string {
  return sourceState(root, source, "bounds.parquet");
}

export function analysisPath(root: string, source: string): string {
  return sourceFile(root, source, "analysis.parquet");
}

/** The stations an `analyze` run changed QC for, and why. */
export function analysisHistoryPath(root: string, source: string, time: string): string {
  return sourceState(
    root,
    source,
    `history/analysis/${time.replaceAll(":", "").replace(/\.\d+Z$/, "Z")}.json`,
  );
}

export function fitsPath(root: string, source: string): string {
  return sourceFile(root, source, "fits.parquet");
}

export function constituentsPath(root: string, source: string): string {
  return sourceFile(root, source, "constituents.parquet");
}

export function referencesPath(root: string, source: string): string {
  return sourceFile(root, source, "references.parquet");
}

export function fitDatumsPath(root: string, source: string): string {
  return sourceFile(root, source, "datums.parquet");
}

/** Each year file's days of values QC passes, which the zero-step rules read (src/store/days.ts). */
export function daysPath(root: string, source: string): string {
  return sourceFile(root, source, "days.parquet");
}

/** The zero steps the Monthly `steps` command found in a source's station epochs (src/store/days.ts). */
export function stepsPath(root: string, source: string): string {
  return sourceFile(root, source, "steps.parquet");
}

export function yearsPath(root: string, source: string): string {
  return sourceFile(root, source, "inventory.parquet");
}

/** The stations a `requalify --budget` run didn't finish, with their years, which the next starts with. */
export function requalifyLeftPath(root: string, source: string): string {
  return sourceState(root, source, "requalify.json");
}

/** The stations each budgeted `backfill … all` has walked, by its arguments, which a run with `--resume` leaves out. */
export function backfillLeftPath(root: string, source: string): string {
  return sourceState(root, source, "backfill.json");
}

/** The errata spans a source's stored flags were last worked out against, by the Apply errata workflow. */
export function appliedPath(root: string, source: string): string {
  return sourceState(root, source, "applied.json");
}

/** Without it, the Apply errata workflow applies nothing. */
export function appliedBaselinePath(root: string): string {
  return under(root, `${STATE}/applied-baseline.json`);
}

/** The Migrations workflow's record of each migration's progress (scripts/migrations.ts). */
export function migrationsPath(root: string): string {
  return under(root, `${STATE}/migrations.json`);
}

export function emptyYearsPath(root: string, source: string): string {
  return sourceState(root, source, "empty.json");
}

export function backfilledPath(root: string, source: string): string {
  return sourceState(root, source, "backfilled.json");
}

/** The folder of a source's refresh snapshots and reports. */
export function historyDir(root: string, source: string): string {
  return sourceState(root, source, "history/stations");
}

/** A refresh's snapshot of the list, and with `.json`, its report. */
export function historyPath(
  root: string,
  source: string,
  time: string,
  ext: "parquet" | "json",
): string {
  return `${historyDir(root, source)}/${time.replaceAll(":", "")}.${ext}`;
}

/**
 * One UTC day of a source's live values, `day` as `YYYY-MM-DD`: the poller rewrites today's hourly and the 6 days
 * before nightly (workers/live/README.md, The daily files).
 */
export function recentDayPath(root: string, source: string, day: string): string {
  return sourceFile(root, source, `recent/${day}.parquet`);
}

/** The `count` UTC days up to and including `now`'s, oldest first, as `YYYY-MM-DD`. */
export function recentDays(now: number, count: number): string[] {
  const today = Math.floor(now / 86_400_000);
  return Array.from({ length: count }, (_, i) =>
    new Date((today - count + 1 + i) * 86_400_000).toISOString().slice(0, 10),
  );
}

export function foldsPath(root: string, source: string): string {
  return sourceState(root, source, "folds.json");
}

/** The rows compaction held, by day and station, for `verify` to ask the source about. */
export function heldPath(root: string, source: string): string {
  return sourceState(root, source, "held.json");
}

/** What `verify` found the source to say about the held rows. */
export function explainedPath(root: string, source: string): string {
  return sourceState(root, source, "explained.json");
}

/** Minimum age of a folded daily file before a later compaction can remove it. */
export const RECENT_DAYS = 30;

/** Whole days before today whose exports can still replace readings in the nightly fold. */
export const FOLD_DAYS = 6;

/** The daily files of the `count` UTC days up to and including `now`'s, oldest first. */
export function recentDayPaths(root: string, source: string, now: number, count: number): string[] {
  return recentDays(now, count).map((day) => recentDayPath(root, source, day));
}

export function stationsPath(root: string): string {
  return under(root, "stations.parquet");
}

/** Each station's offsets by epoch, for readers that convert datums without the epochs (`src/datums.ts`). */
export function offsetsPath(root: string): string {
  return under(root, "offsets.parquet");
}

/** Offsets measured between linked series' levels (`src/links.ts`). */
export function linksPath(root: string): string {
  return under(root, "links.parquet");
}

/** Pairs of series compared by their levels, which publish links by (`src/matches.ts`). */
export function matchesPath(root: string): string {
  return under(root, "matches.parquet");
}

/** What publish found wrong with links and datums, one row per finding (`src/checks.ts`). */
export function checksPath(root: string): string {
  return under(root, "checks.parquet");
}

/** The findings an earlier publish found and the latest didn't (`src/checks-history.ts`). */
export function checksHistoryPath(root: string): string {
  return under(root, "checks-history.parquet");
}

export function sourcesPath(root: string): string {
  return under(root, "sources.json");
}

export function errataPath(root: string): string {
  return under(root, "errata.json");
}

/** A work-planning report the Reports workflow publishes for the site's page (`site/src/lib/reports.ts`). */
export function siteReportPath(root: string, name: string): string {
  return under(root, `${STATE}/reports/${name}.json`);
}
