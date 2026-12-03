/**
 * Rows in a datum epoch's files from outside that epoch's span. An epoch
 * opened with a start in the past, such as RWS's split at the 2005 NAP
 * revision or a zero move a refresh finds later, ends the earlier epoch
 * before values already written to its files; readers and every writer go by
 * span, so those rows are never read, but they stay in the files. `misplaced`
 * finds them and drops each one whose time the epoch that holds it already
 * has, since the store's values belong there and came from a later fetch.
 * A row no epoch's span holds, or whose epoch lacks its time, stays and is
 * reported: moving it would assume it's in that epoch's reference.
 *
 * Readers of the published `stations.parquet`, the levels API's among them,
 * read the earlier epoch's files at that time until they have the new list,
 * so a row also stays while the published epochs still read it from its file,
 * or the store's `stations.parquet` was written less than `PUBLISHED_FOR_MS`
 * ago, longer than the API answers from a list it read before.
 */
import type { Epoch, StoredStation } from "../schema.ts";
import { dropTimes, listFiles, readPublishedEpochs, readTimes } from "./parquet.ts";
import {
  DATASET,
  PRODUCTS,
  seriesPath,
  sourceEpochDirs,
  sourceFirstEpochFiles,
  stationsPath,
} from "./paths.ts";
import { epochWindow } from "./recent.ts";
import { markYears, reconcileYears } from "./years.ts";
import type { Product } from "../schema.ts";

/** One file with rows outside its epoch's span. */
export interface MisplacedFile {
  file: string;
  product: Product;
  id: string;
  epoch: number;
  year: number;
  /** Rows outside the span whose own epoch holds their time: dropped, or with `dryRun`, to drop. */
  dropped: number;
  /** Rows outside the span its own epoch lacks, or that no epoch's span holds: kept. */
  kept: { time: number; epoch: number | null }[];
  /** Rows the right epoch holds that the published epochs still read from this file, or read until lately: kept for now. */
  waiting: number;
  /** Whether the file is left with no rows, so it's deleted. */
  emptied: boolean;
}

/** The open or closed epoch whose span holds `time`: the one a reader takes it from. */
function ownerOf(station: StoredStation, time: number) {
  return station.epochs.find((e) => {
    if (e.state !== "open" && e.state !== "closed") return false;
    const w = epochWindow(station.epochs, e.id);
    return w !== null && time >= w[0] && time < w[1];
  });
}

/**
 * The times from an epoch's end on in its levels file of `year` that the file of
 * the epoch holding each lacks, so that no reader takes a value there. Each file
 * is read by its path, since a listing that came back short would pass.
 */
export async function lacking(
  store: string,
  station: StoredStation,
  epoch: number,
  year: number,
): Promise<number[]> {
  const end = epochWindow(station.epochs, epoch)?.[1];
  if (end === undefined) return [];
  const path = (id: number) =>
    seriesPath(store, "levels", station.source, station.source_id, year, id);
  const past = (await readTimes(path(epoch))).filter((t) => t >= end);
  const held = new Map<number, Set<number>>();
  const out: number[] = [];
  for (const time of past) {
    const owner = ownerOf(station, time)?.id;
    if (owner !== undefined && !held.has(owner))
      held.set(owner, new Set(await readTimes(path(owner))));
    if (owner === undefined || !held.get(owner)!.has(time)) out.push(time);
  }
  return out;
}

/** The product, station, epoch and year of a series file under `<dataset>/<source>/`; null for any other path. */
export function seriesFileKey(
  source: string,
  file: string,
): { product: Product; sourceId: string; epoch: number; year: number } | null {
  const parts = file.split("/");
  const year = Number(parts.at(-1)!.replace(/\.parquet$/, ""));
  // Epoch 1's files sit in the station's directory; a later epoch's one level down, so a station named like its source still parses.
  const first = parts.at(-3) === source && PRODUCTS.some((p) => DATASET[p] === parts.at(-4));
  const at = first ? -4 : -5;
  const product = PRODUCTS.find((p) => DATASET[p] === parts.at(at));
  const epoch = first ? 1 : Number(parts.at(-2));
  const dir = parts.at(first ? -2 : -3);
  if (!product || parts.at(at + 1) !== source || !Number.isInteger(year) || !dir) return null;
  if (!Number.isInteger(epoch)) return null;
  try {
    return { product, sourceId: decodeURIComponent(dir), epoch, year };
  } catch {
    return null;
  }
}

/**
 * The zone's Browser Cache TTL, to which Cloudflare raises a cached response's
 * `max-age` (`workers/api/index.ts`).
 */
export const BROWSER_CACHE_MS = 4 * 60 * 60_000;

/**
 * How long `stations.parquet` stands before `misplaced` drops rows that an
 * earlier one read: longer than the levels Worker answers from a list it read
 * before (`CATALOG_MAX_AGE_MS`), and than a station page, with its epochs, for
 * the browser to read year files by, can last: Cloudflare keeps it for
 * `maxAge` and `swr` in `site/astro.config.mjs`, and a browser it serves can
 * keep it for `BROWSER_CACHE_MS` after that, with time for the reads a request
 * starts.
 */
export const PUBLISHED_FOR_MS = 6 * 60 * 60_000;

const span = (from: number, to: number, year: number) =>
  from <= Date.UTC(year, 0, 1) && to >= Date.UTC(year + 1, 0, 1);

/**
 * Find a source's rows outside their epoch's span, in every product, and
 * drop those whose own epoch holds their time, deleting a file left empty,
 * then bring the years file in line. With `dryRun`, changes nothing and
 * reports what it would do. `remove` deletes files (`removePrefixes`).
 */
export async function misplaced(
  store: string,
  source: string,
  stations: StoredStation[],
  remove: (store: string, files: string[]) => Promise<void>,
  {
    dryRun = false,
    keep = () => true,
    now = Date.now(),
  }: { dryRun?: boolean; keep?: (id: string) => boolean; now?: number } = {},
): Promise<{
  files: MisplacedFile[];
  unlisted: string[];
  failed: string[];
  /** When the published `stations.parquet` will have stood long enough for the waiting rows, if it hasn't yet. */
  settles: number | null;
}> {
  const published = await readPublishedEpochs(stationsPath(store));
  const settles =
    published && now - published.written < PUBLISHED_FOR_MS
      ? published.written + PUBLISHED_FOR_MS
      : null;
  // Whether readers of the published list take `time` from `epoch`'s files of a station.
  const readFrom = (epochs: Epoch[] | undefined, epoch: number, time: number) => {
    const w = epochs && epochWindow(epochs, epoch);
    return !!w && time >= w[0] && time < w[1];
  };
  const bySourceId = new Map(stations.map((s) => [s.source_id, s]));
  const files: MisplacedFile[] = [];
  const unlisted: string[] = [];
  const candidates: {
    file: string;
    product: Product;
    station: StoredStation;
    epoch: number;
    year: number;
  }[] = [];
  for (const product of PRODUCTS)
    for (const file of [
      ...(await listFiles(sourceFirstEpochFiles(store, product, source))),
      ...(await listFiles(sourceEpochDirs(store, product, source))),
    ]) {
      const key = seriesFileKey(source, file);
      const station = key && bySourceId.get(key.sourceId);
      if (!key || !station) {
        unlisted.push(file);
        continue;
      }
      const window = epochWindow(station.epochs, key.epoch);
      // A held epoch's rows wait for a decision; a file of an epoch the list lacks is reported.
      if (!station.epochs.some((e) => e.id === key.epoch)) unlisted.push(file);
      if (!window || span(window[0], window[1], key.year)) continue;
      candidates.push({ file, product, station, epoch: key.epoch, year: key.year });
    }
  for (const c of candidates) {
    // Each target read once for this file, and let go after it, so a source's whole history isn't held at once.
    const held = new Map<string, Promise<Set<number>>>();
    const timesOf = (file: string) => {
      if (!held.has(file))
        held.set(
          file,
          readTimes(file).then((t) => new Set(t)),
        );
      return held.get(file)!;
    };
    const [from, until] = epochWindow(c.station.epochs, c.epoch)!;
    const times = await readTimes(c.file);
    const outside = times.filter((t) => t < from || t >= until);
    if (!outside.length) continue;
    const drop: number[] = [];
    const kept: MisplacedFile["kept"] = [];
    let waiting = 0;
    const shown = published?.epochs.get(c.station.id);
    for (const time of outside) {
      const owner = ownerOf(c.station, time);
      const target =
        owner && seriesPath(store, c.product, source, c.station.source_id, c.year, owner.id);
      if (!target || !(await timesOf(target)).has(time))
        kept.push({ time, epoch: owner?.id ?? null });
      // A store with no published list has no readers of one.
      else if (
        published &&
        (settles !== null || readFrom(shown, c.epoch, time) || !readFrom(shown, owner.id, time))
      )
        waiting++;
      else drop.push(time);
    }
    const entry: MisplacedFile = {
      file: c.file,
      product: c.product,
      id: c.station.id,
      epoch: c.epoch,
      year: c.year,
      dropped: drop.length,
      kept,
      waiting,
      emptied: drop.length === times.length,
    };
    files.push(entry);
    if (dryRun || !drop.length) continue;
    // Marked before the write, so a stopped run leaves the station for the next reconcile to read.
    if (c.product === "levels") await markYears(store, source, [c.station.id]);
    if (entry.emptied || !(await dropTimes(c.file, drop))) await remove(store, [c.file]);
  }
  const touched = [
    ...new Set(files.filter((f) => f.product === "levels" && f.dropped).map((f) => f.id)),
  ];
  const years =
    !dryRun && touched.length
      ? await reconcileYears(store, source, { reread: touched, keep })
      : null;
  return { files, unlisted, failed: years?.failed ?? [], settles };
}
