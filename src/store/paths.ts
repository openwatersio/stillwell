import type { Product } from "../schema.ts";

/**
 * The store's layout, under a root that is a local directory or an `s3://` URL:
 *
 *   stations.parquet                                    one row per series
 *   sources.json                                        license, attribution, contact, finalizes and active stations per source
 *   errata.json                                         errors in what sources publish, and what the store does about them
 *   datapackage.json                                    the definition of each file here for readers (files.ts)
 *   sources.schema.json, errata.schema.json             the JSON Schemas of sources.json and errata.json
 *   stations/offsets.parquet                            each station's offsets by epoch, rebuilt with stations.parquet
 *   stations/links.parquet                              offsets measured between linked series' levels, once a month
 *   stations/matches.parquet                            nearby series compared by their levels, once a month, for linking
 *   stations/<source>.parquet                           one source's list, with datum epochs
 *   stations/bounds/<source>.parquet                    first, last, earliest preliminary and screened, by compaction and backfill
 *   stations/analysis/<source>.parquet                  what analysis measures from each station's levels, such as whether they carry a tide
 *   stations/years/<source>.parquet                     each year file of levels: hours, values by flag and a version
 *   stations/empty/<source>.json                        years a `--skip-written` backfill found nothing in, for 30 days
 *   stations/backfilled/<source>.json                   each station's years, by epoch, that backfill got an answer for or compaction carried whole
 *   stations/requalify/<source>.json                    stations a `requalify --budget` run didn't finish, for the next
 *   history/stations/<source>/<time>.parquet            the list as each refresh started, less withheld stations
 *   history/stations/<source>/<time>.json               what that refresh changed
 *   history/analysis/<source>/<time>.json               stations whose QC an analysis changed
 *   fits/<source>.parquet                               each station's harmonic fit: its window, the files it read and its scores
 *   constituents/<source>.parquet                       each fit's candidate constituents, kept or not, with their constants
 *   fits/references/<source>.parquet                    slackwater-database's constants for each fitted gauge, scored on the fit's held-out year
 *   fits/datums/<source>.parquet                        each fit's tidal datums: observed from its levels, and predicted from its constants
 *   recent/<source>/<YYYY-MM-DD>.parquet                one UTC day of every live station's values, for 30 days
 *   obs/<source>/<station>/<year>.parquet               observed levels
 *   extremes/<source>/<station>/<year>.parquet          the source's observed high and low waters
 *   predictions/<source>/<station>/<year>.parquet       the source's predicted curve
 *   predicted-extremes/<source>/<station>/<year>.parquet the source's predicted high and low waters
 *   site/reports/<name>.json                            a work-planning report for the site's page, each night (scripts/publish-reports.ts)
 *   applied/<source>.json                               the errata spans the source's stored flags were last worked out against (src/jobs/errata.ts)
 *   applied/baseline.json                               when the Apply errata workflow's record began
 *
 * `<station>` is the station's `source_id`, which `isUrlSafe` keeps to
 * characters a key and a URL both hold as they are. Each datum epoch has
 * files of its own: epoch 1 at the paths above, a later one with its number
 * after `<station>`, as `obs/<source>/<station>/2/<year>.parquet`. Every file
 * is in its epoch's one datum.
 */
export const DATASET: Record<Product, string> = {
  levels: "obs",
  extremes: "extremes",
  predictions: "predictions",
  predicted_extremes: "predicted-extremes",
};

/** Every product a station can have files for. */
export const PRODUCTS = Object.keys(DATASET) as Product[];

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

/** The directory that holds one epoch's yearly files: the station's own for epoch 1, its numbered subdirectory for a later one. */
export function seriesDir(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
  epoch = 1,
): string {
  const dir = stationDir(root, product, source, sourceId);
  return epoch === 1 ? dir : `${dir}/${epoch}`;
}

/**
 * Whether a `source_id` can go into a key and a URL as it is: letters, digits,
 * `.`, `_`, `~` and `-`, and not only dots.
 */
export function isUrlSafe(sourceId: string): boolean {
  return /^[\w.~-]+$/.test(sourceId) && !/^\.+$/.test(sourceId);
}

/** An ID with each character a URL would have to encode as `_`, for a source whose own IDs can hold one. */
export function urlSafe(id: string): string {
  return id.replace(/[^\w.~-]/g, "_");
}

/** A station's directory for one product, which holds epoch 1's years and later epochs' directories. */
export function stationDir(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
): string {
  // A no-op for a URL-safe ID; it still finds the files of a withheld ID that isn't one.
  return `${root}/${DATASET[product]}/${source}/${encodeURIComponent(sourceId)}`;
}

/** A glob for every station's epoch-1 files, at the plain paths, for one source. */
export function sourceFirstEpochFiles(root: string, product: Product, source: string): string {
  return `${root}/${DATASET[product]}/${source}/*/*.parquet`;
}

/** A glob for the files in every station's later epochs' directories, for one source. */
export function sourceEpochDirs(root: string, product: Product, source: string): string {
  return `${root}/${DATASET[product]}/${source}/*/*/*.parquet`;
}

/** A glob for the files in a station's later epochs' directories. */
export function epochDirs(
  root: string,
  product: Product,
  source: string,
  sourceId: string,
): string {
  return `${stationDir(root, product, source, sourceId)}/*/*.parquet`;
}

export function stationListPath(root: string, source: string): string {
  return `${root}/stations/${source}.parquet`;
}

export function boundsPath(root: string, source: string): string {
  return `${root}/stations/bounds/${source}.parquet`;
}

export function analysisPath(root: string, source: string): string {
  return `${root}/stations/analysis/${source}.parquet`;
}

/** The stations an `analyze` run changed QC for, and why. */
export function analysisHistoryPath(root: string, source: string, time: string): string {
  return `${root}/history/analysis/${source}/${time.replaceAll(":", "").replace(/\.\d+Z$/, "Z")}.json`;
}

export function fitsPath(root: string, source: string): string {
  return `${root}/fits/${source}.parquet`;
}

export function constituentsPath(root: string, source: string): string {
  return `${root}/constituents/${source}.parquet`;
}

export function referencesPath(root: string, source: string): string {
  return `${root}/fits/references/${source}.parquet`;
}

export function fitDatumsPath(root: string, source: string): string {
  return `${root}/fits/datums/${source}.parquet`;
}

export function yearsPath(root: string, source: string): string {
  return `${root}/stations/years/${source}.parquet`;
}

/** The stations a `requalify --budget` run didn't finish, with their years, which the next starts with. */
export function requalifyLeftPath(root: string, source: string): string {
  return `${root}/stations/requalify/${source}.json`;
}

/** The errata spans a source's stored flags were last worked out against, by the Apply errata workflow. */
export function appliedPath(root: string, source: string): string {
  return `${root}/applied/${source}.json`;
}

/** Without it, the Apply errata workflow applies nothing. */
export function appliedBaselinePath(root: string): string {
  return `${root}/applied/baseline.json`;
}

export function emptyYearsPath(root: string, source: string): string {
  return `${root}/stations/empty/${source}.json`;
}

export function backfilledPath(root: string, source: string): string {
  return `${root}/stations/backfilled/${source}.json`;
}

/** A refresh's snapshot of the list, and with `.json`, its report. */
export function historyPath(
  root: string,
  source: string,
  time: string,
  ext: "parquet" | "json",
): string {
  return `${root}/history/stations/${source}/${time.replaceAll(":", "")}.${ext}`;
}

/**
 * One UTC day of a source's live values, `day` as `YYYY-MM-DD`: the poller rewrites today's hourly and the 6 days
 * before nightly, and an R2 lifecycle rule deletes it after 30 days (workers/live/README.md, The daily files).
 */
export function recentDayPath(root: string, source: string, day: string): string {
  return `${root}/recent/${source}/${day}.parquet`;
}

/** The `count` UTC days up to and including `now`'s, oldest first, as `YYYY-MM-DD`. */
export function recentDays(now: number, count: number): string[] {
  const today = Math.floor(now / 86_400_000);
  return Array.from({ length: count }, (_, i) =>
    new Date((today - count + 1 + i) * 86_400_000).toISOString().slice(0, 10),
  );
}

/** The days a daily file is kept, from its last write, before R2's lifecycle rule deletes it. */
export const RECENT_DAYS = 30;

/** The daily files of the `count` UTC days up to and including `now`'s, oldest first. */
export function recentDayPaths(root: string, source: string, now: number, count: number): string[] {
  return recentDays(now, count).map((day) => recentDayPath(root, source, day));
}

export function stationsPath(root: string): string {
  return `${root}/stations.parquet`;
}

/** Each station's offsets by epoch, for readers that convert datums without the epochs (`src/datums.ts`). */
export function offsetsPath(root: string): string {
  return `${root}/stations/offsets.parquet`;
}

/** Offsets measured between linked series' levels (`src/links.ts`). */
export function linksPath(root: string): string {
  return `${root}/stations/links.parquet`;
}

/** Pairs of series compared by their levels, which publish links by (`src/matches.ts`). */
export function matchesPath(root: string): string {
  return `${root}/stations/matches.parquet`;
}

export function sourcesPath(root: string): string {
  return `${root}/sources.json`;
}

export function errataPath(root: string): string {
  return `${root}/errata.json`;
}

/** A work-planning report the Reports workflow publishes for the site's page, outside the paths the site's Worker routes. */
export function siteReportPath(root: string, name: string): string {
  return `${root}/site/reports/${name}.json`;
}
