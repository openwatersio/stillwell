/** The store as the erratum checks read it (`npm run errata:check`). */
import { isDeepStrictEqual } from "node:util";
import {
  idsOf,
  MatchesChangedError,
  published,
  StoreReadError,
  utcDay,
  type Erratum,
  type StoreReader,
} from "../errata.ts";
import { matchesDigest, matchOf, MATCHES_DIGEST, relaysOffset } from "../matches.ts";
import type { Station, StoredStation } from "../schema.ts";
import { sourceOf } from "../sources/index.ts";
import { withheldReason } from "../withhold.ts";
import {
  readJsonArray,
  readMetadata,
  readObservationsBetween,
  readRows,
  readStationList,
  writtenIfAny,
} from "./parquet.ts";
import { errataPath, seriesPath, stationListPath, stationsPath, yearsPath } from "./paths.ts";
import { spanWindow } from "./recent.ts";
import { STORE, storeOfSource } from "./stores.ts";
import { readYears, spanFiles } from "./years.ts";

export { MatchesChangedError, StoreReadError };

/** The rows of `stations.parquet` as the stations `relaysOffset` takes. */
export const stationsOf = (rows: Record<string, unknown>[]) =>
  rows.map((r) => ({ ...r, id: String(r.id), same_as: idsOf(r.same_as) }) as unknown as Station);

/** `read`, with any failure marked as the store's: a file that isn't there reads as empty, not as a failure. */
async function unreadable<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    throw error instanceof StoreReadError ? error : new StoreReadError(error);
  }
}

/**
 * A reader over the store, each source's list read once. `rootOf` gives the
 * store a source's series are in, and `root` the public store `rows` reads.
 */
export function errataReader(
  rootOf: (source: string) => string = (source) => storeOfSource(sourceOf(source).metadata),
  root: string = STORE,
): StoreReader {
  const lists = new Map<string, Promise<StoredStation[] | null>>();
  const listOf = (source: string) => {
    if (!lists.has(source))
      lists.set(
        source,
        // A failed read isn't kept, so the next check asks again.
        unreadable(() => readStationList(stationListPath(rootOf(source), source))).catch(
          (error) => {
            lists.delete(source);
            throw error;
          },
        ),
      );
    return lists.get(source)!;
  };
  const reader: StoreReader = {
    async station(id) {
      const slash = id.indexOf("/");
      if (slash < 1) throw new Error(`${id} isn't a station ID, <source>/<id>`);
      return (await listOf(id.slice(0, slash)))?.find((s) => s.id === id) ?? null;
    },
    async list(source) {
      // Read afresh, its time on both sides, so the stations are the file of that time, not one cached by an earlier check.
      const path = stationListPath(rootOf(source), source);
      const before = await unreadable(() => writtenIfAny(path));
      if (before === null) return null;
      const stations = await unreadable(() => readStationList(path));
      if (!stations || (await unreadable(() => writtenIfAny(path))) !== before)
        throw new StoreReadError(`${path} was written while it was read`);
      return { stations, written: before };
    },
    written: (path) => unreadable(() => writtenIfAny(`${root}/${path}`)),
    async spanFiles(source) {
      // Both files' times on both sides, so the rows are each file's of that time. The epochs are those
      // `stations.parquet` publishes, which publish counted in: a station waiting on new epochs keeps its
      // published ones there, where the list already has the new.
      const inventory = yearsPath(rootOf(source), source);
      const stations = `${root}/stations.parquet`;
      const times = () =>
        Promise.all([inventory, stations].map((path) => unreadable(() => writtenIfAny(path))));
      const [written = null, published = null] = await times();
      if (written === null || published === null) return null;
      const listed = await unreadable(() => readStationList(stations));
      const rows = await unreadable(() => readYears(rootOf(source), source));
      const [after, publishedAfter] = await times();
      if (!rows || !listed || after !== written || publishedAfter !== published)
        throw new StoreReadError(`${inventory} or ${stations} was written while it was read`);
      const own = listed.filter((s) => s.id.startsWith(`${source}/`));
      const epochs = new Map(own.map((s) => [s.id, s.epochs]));
      const files = spanFiles([...rows.values()], [...epochs.keys()], (id, epoch) =>
        spanWindow(epochs.get(id)!, epoch),
      );
      const errata = new Map(
        own.map((s) => [s.id, idsOf((s as unknown as Record<string, unknown>).errata)]),
      );
      return { files, errata, written, published };
    },
    rows: (path) => unreadable(() => readRows(`${root}/${path}`)),
    async relaysOffset() {
      const path = `${root}/stations.parquet`;
      const before = await unreadable(() => writtenIfAny(path));
      if (before === null) throw new StoreReadError(`there's no ${path}`);
      const [metadata, rows] = [
        await unreadable(() => readMetadata(path)),
        await unreadable(() => readRows(path)),
      ];
      if ((await unreadable(() => writtenIfAny(path))) !== before)
        throw new StoreReadError(`${path} was written while it was read`);
      const matches = (await unreadable(() => readRows(`${root}/matches.parquet`))).map(matchOf);
      if (metadata[MATCHES_DIGEST] !== matchesDigest(matches))
        throw new MatchesChangedError(
          `matches.parquet isn't the file the publish that wrote stations.parquet read, as when matches wrote it since; check again after the next publish`,
        );
      return { rows, offsets: relaysOffset(stationsOf(rows), matches) };
    },
    async levels(id, since, until) {
      const listed = await reader.station(id);
      if (!listed) throw new Error(`the store doesn't list ${id}`);
      const [from, to] = [utcDay(since), utcDay(until)];
      if (!(from < to)) throw new Error(`${since} to ${until} isn't a span of UTC days`);
      // Each epoch's rows only within its span, as every reader goes by span: a split left rows in the earlier epoch's files until `ingest misplaced` moves them.
      const epochs = listed.epochs.length
        ? listed.epochs.map((e) => ({
            id: e.id,
            rejected: e.state === "rejected",
            since: e.since ? Date.parse(e.since) : -Infinity,
            until: e.until ? Date.parse(e.until) : Infinity,
          }))
        : [{ id: 1, rejected: false, since: -Infinity, until: Infinity }];
      // A rejected epoch's files are read as the epoch before it, so a time in both goes to the one that isn't rejected.
      const byTime = new Map<number, Awaited<ReturnType<StoreReader["levels"]>>[number]>();
      for (const epoch of epochs) {
        const [lo, hi] = [Math.max(from, epoch.since), Math.min(to, epoch.until)];
        if (lo >= hi) continue;
        for (
          let year = new Date(lo).getUTCFullYear();
          year <= new Date(hi - 1).getUTCFullYear();
          year++
        )
          for (const o of await unreadable(() =>
            readObservationsBetween(
              seriesPath(
                rootOf(listed.source),
                "levels",
                listed.source,
                listed.source_id,
                year,
                epoch.id,
              ),
              lo,
              hi,
            ),
          )) {
            if (epoch.rejected && byTime.has(o.time)) continue;
            byTime.set(o.time, { ...o, epoch: epoch.id });
          }
      }
      return [...byTime.values()].sort((a, b) => a.time - b.time);
    },
  };
  return reader;
}

/** Checks errata and station epochs published for the entries' own sources. */
export async function checkPublishedErrata(root: string, entries: Erratum[]): Promise<void> {
  const [rows, stations] = await Promise.all([
    readJsonArray(errataPath(root)),
    readStationList(stationsPath(root)),
  ]);
  if (!rows || !stations) throw new Error("the public errata or station catalog is missing");
  const publicById = Map.groupBy(stations, (s) => s.id);
  const reader = errataReader(() => root, root);
  reader.station = async (id) => publicById.get(id)?.[0] ?? null;
  const fields = (row: object) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value != null));
  for (const entry of entries) {
    if (entry.stations?.some((id) => !id.startsWith(`${entry.source}/`)))
      throw new Error(`${entry.id} needs a cross-source publication check`);
    const found = (rows as { id: string }[]).filter((row) => row.id === entry.id);
    if (found.length !== 1 || !isDeepStrictEqual(fields(found[0]!), fields(published([entry])[0]!)))
      throw new Error(`errata.json must contain one current ${entry.id}`);
    let ids = entry.stations;
    if (!ids) {
      const list = await readStationList(stationListPath(root, entry.source));
      if (!list?.length) throw new Error(`no stations listed for ${entry.source}`);
      const source = sourceOf(entry.source);
      ids = list.filter((s) => !withheldReason(source, s.id)).map((s) => s.id);
    }
    const expected = new Set(ids);
    for (const id of expected) {
      if (publicById.get(id)?.length !== 1 || !publicById.get(id)?.[0]?.errata?.includes(entry.id))
        throw new Error(`the public catalog must list ${id} with ${entry.id}`);
    }
    if (stations.some((s) => !expected.has(s.id) && s.errata?.includes(entry.id)))
      throw new Error(`the public catalog attaches ${entry.id} to an unexpected station`);
    if (!entry.check) throw new Error(`${entry.id} has no check`);
    await entry.check(reader, entry);
  }
}
