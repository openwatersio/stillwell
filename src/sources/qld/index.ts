import { getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
  type Station,
} from "../../schema.ts";
import { parseArchive, type Archive } from "./archive.ts";
import { datasets, type Dataset } from "./catalogue.ts";
import { FEED_URL, LOCAL_OFFSET_MS, parseFeed } from "./feed.ts";
import { NAMES, SITES } from "./sites.ts";

const DATASET_PAGE = "https://www.data.qld.gov.au/dataset/";
const FEED_PAGE = `${DATASET_PAGE}coastal-data-system-near-real-time-storm-tide-data`;
/** MSQ's archives refer every reading to LAT; a gauge paired with one is on it too. */
const LAT = "LAT";
/**
 * Queensland Port Datum, which the environment department gives for every
 * feed site. At a site MSQ doesn't archive, nothing ties it to LAT (question
 * `qld-storm-tide-datum`).
 */
const QPD = "QPD";
const INTERVAL_S = 600;
/** Cached archive years can still be revised until the year after next. */
const SETTLED_YEARS = 2;

export const metadata: SourceMetadata = {
  id: "qld",
  name: "Queensland Government tide gauges",
  url: FEED_PAGE,
  license: {
    id: "CC-BY-4.0",
    name: "Creative Commons Attribution 4.0",
    url: "https://creativecommons.org/licenses/by/4.0/",
    commercial_use: true,
    redistribution: true,
  },
  attribution: "© State of Queensland",
  // MSQ's tides page gives this mailbox for questions about its tide data.
  contact: { email: "tides@msq.qld.gov.au", url: "https://www.msq.qld.gov.au/Tides" },
  hourly: true,
  // MSQ publishes each year's archive early in the next, which replaces the polled values.
  finalizes: true,
  utc_offsets: [10, 10],
};

/** A station with the archive it is read from, if any. */
export type QldStation = ListedStation & {
  /** MSQ's station number, from its archive. */
  msq_number: string | null;
  /** The catalogue dataset of the station's archive; null for a site only the feed carries. */
  dataset: string | null;
};

const feed = async () => parseFeed(await getText(FEED_URL, { fresh: true }));

let catalogue: { at: number; datasets: Promise<Dataset[]> } | undefined;
/** The catalogue, read once in a while rather than for each station-year a backfill asks for. */
function cachedDatasets(fresh = false): Promise<Dataset[]> {
  if (fresh || !catalogue || Date.now() - catalogue.at > 3600_000)
    catalogue = { at: Date.now(), datasets: datasets() };
  return catalogue.datasets;
}

async function newestArchive(d: Dataset): Promise<Archive> {
  const year = Math.max(...d.years.keys());
  return archiveYear(d, year);
}

async function archiveYear(d: Dataset, year: number): Promise<Archive> {
  const url = d.years.get(year)!;
  const archive = parseArchive(
    await getText(url, { fresh: year >= new Date().getUTCFullYear() - SETTLED_YEARS }),
  );
  if (archive.number !== d.code)
    throw new Error(`MSQ's ${year} archive at ${url} is station ${archive.number}, not ${d.code}`);
  return archive;
}

/** A dataset's place name, from its title, such as "Lizard Island". */
const placeOf = (d: Dataset) =>
  d.title
    .split(/\s*(?:tide gauge|—)/i)[0]!
    .replace(/\s+/g, " ")
    .trim();

function listed(
  site: string,
  name: string,
  lat: number,
  lon: number,
  live: boolean,
  pair: { dataset: string; number: string } | null,
): QldStation {
  return {
    ...stationDefaults(metadata),
    id: `${metadata.id}/${site}`,
    source_id: site,
    name,
    lat,
    lon,
    country_code: "AU",
    kind: null,
    interval_s: INTERVAL_S,
    datum: pair ? LAT : QPD,
    datums: {},
    products: ["levels"],
    first: null,
    last: null,
    tide_station: null,
    same_as: [],
    status: live ? "active" : "inactive",
    live,
    min_interval_s: 3600,
    source_url: pair ? `${DATASET_PAGE}${pair.dataset}` : FEED_PAGE,
    msq_number: pair?.number ?? null,
    dataset: pair?.dataset ?? null,
  };
}

/**
 * Every feed site, every gauge `SITES` pairs with an archive under its feed
 * name whether the feed carries it today or not, and every other archive as a
 * gauge of its own.
 */
async function stations(): Promise<QldStation[]> {
  const [sites, found] = await Promise.all([feed(), cachedDatasets(true)]);
  const byName = new Map(found.map((d) => [d.name, d]));
  const out: QldStation[] = [];
  for (const [site, f] of sites)
    out.push(listed(site, NAMES[site] ?? site, f.lat, f.lon, true, SITES[site] ?? null));
  for (const [site, pair] of Object.entries(SITES)) {
    if (sites.has(site)) continue;
    const d = byName.get(pair.dataset);
    if (!d) continue;
    const a = await newestArchive(d);
    if (a.number !== pair.number)
      throw new Error(`${site} is paired with MSQ ${pair.number}, but its archive is ${a.number}`);
    out.push(listed(site, NAMES[site] ?? placeOf(d), a.lat, a.lon, false, pair));
  }
  const paired = new Set(Object.values(SITES).map((s) => s.dataset));
  for (const d of found) {
    if (paired.has(d.name)) continue;
    const a = await newestArchive(d);
    // An archive whose slug is a feed site's name, as Karumba's, is another gauge than that site's,
    // whether or not the feed carries the site today.
    const taken = sites.has(d.slug) || NAMES[d.slug] || SITES[d.slug];
    const id = taken ? `${d.slug}-${d.code.toLowerCase()}` : d.slug;
    out.push(listed(id, placeOf(d), a.lat, a.lon, false, { dataset: d.name, number: a.number }));
  }
  const ids = new Set<string>();
  for (const s of out) {
    if (ids.has(s.id)) throw new Error(`Two Queensland gauges would be ${s.id}`);
    ids.add(s.id);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function within(
  rows: { time: number; level: number }[],
  start: Date,
  end: Date,
  flag: Flag,
): Observation[] {
  const from = start.getTime();
  const until = end.getTime();
  return rows
    .filter((r) => r.time >= from && r.time < until)
    .map((r) => ({ time: r.time, level: r.level, flag }));
}

const expectedDatum = (s: Station) => ((s as QldStation).dataset ? LAT : QPD);

async function recent(
  stations: Station[],
  start: Date,
  end: Date,
): Promise<Map<string, Observation[] | Error>> {
  const out = new Map<string, Observation[] | Error>();
  if (!stations.length) return out;
  const sites = await feed();
  for (const s of stations) {
    const f = sites.get(s.source_id);
    if (s.datum !== expectedDatum(s))
      out.set(s.id, new Error(`Queensland ${s.id} is on ${expectedDatum(s)}, asked in ${s.datum}`));
    else if (f?.repeated)
      out.set(
        s.id,
        new Error(`The Queensland feed gives ${s.id} two different values at one time`),
      );
    else out.set(s.id, f ? within(f.rows, start, end, Flag.preliminary) : []);
  }
  return out;
}

const localYear = (time: number) => new Date(time + LOCAL_OFFSET_MS).getUTCFullYear();

/**
 * A station's archived years over [start, end), or the feed's last days for a
 * site only the feed carries. An archive year MSQ hosts where a script can't
 * reach it throws, so a backfill never takes it for an empty year.
 */
async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  if (station.datum !== expectedDatum(station))
    throw new Error(
      `Queensland ${station.id} is on ${expectedDatum(station)}, asked in ${station.datum}`,
    );
  const name = (station as QldStation).dataset;
  if (!name) {
    const f = (await feed()).get(station.source_id);
    if (f?.repeated)
      throw new Error(`The Queensland feed gives ${station.id} two different values at one time`);
    return f ? within(f.rows, start, end, Flag.preliminary) : [];
  }
  const d = (await cachedDatasets()).find((x) => x.name === name);
  if (!d) throw new Error(`The Queensland catalogue no longer lists ${name}`);
  const rows: Observation[] = [];
  for (let year = localYear(start.getTime()); year <= localYear(end.getTime() - 1); year++) {
    const blocked = d.blocked.get(year);
    if (blocked)
      throw new Error(
        `MSQ's ${year} archive for ${station.id} is at ${blocked}, which refuses scripts`,
      );
    if (!d.years.has(year)) continue;
    rows.push(...within((await archiveYear(d, year)).rows, start, end, Flag.good));
  }
  return rows;
}

export const source: Source = {
  metadata,
  stations,
  recent,
  observations,
  pollOnly: (s) => !(s as QldStation).dataset,
};
