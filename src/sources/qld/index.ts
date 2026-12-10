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
import { HEADED, parseArchive, parseBare, type Archive, type Readings } from "./archive.ts";
import { codeOf, datasets, isHourly, type Dataset } from "./catalogue.ts";
import { FEED_URL, LOCAL_OFFSET_MS, parseFeed } from "./feed.ts";
import { defaultRefetch, yearOf } from "../schedule.ts";
import { NAMES, SITES } from "./sites.ts";

/** A table's own entry for a site, never one its prototype has, such as `constructor`'s. */
const own = <T>(table: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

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
/** Years after a local year that MSQ may still publish its file: 2026's comes in early 2027. */
const LATE_YEARS = 1;

export const metadata: SourceMetadata = {
  id: "qld",
  name: "Queensland Government tide gauges",
  url: FEED_PAGE,
  // The catalogue gives CC-BY-4.0 as the `license_id` of the feed's dataset and of each archive dataset.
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
  if (fresh || !catalogue || Date.now() - catalogue.at > 3600_000) {
    const read = datasets();
    const entry = { at: Date.now(), datasets: read };
    catalogue = entry;
    // A failed read isn't kept, so the next call reads the catalogue again.
    read.catch(() => {
      if (catalogue === entry) catalogue = undefined;
    });
  }
  return catalogue.datasets;
}

/**
 * The header of a dataset's newest file with one, for a gauge's position;
 * null, with a warning, where it can't be read or no file has a header, so one
 * bad file leaves the rest of the list.
 */
async function newestArchive(d: Dataset): Promise<Archive | null> {
  try {
    for (const year of [...d.years.keys()].sort((a, b) => b - a)) {
      const archive = await archiveYear(d, year);
      if (!archive) throw new Error(`its ${year} file is another gauge's`);
      if ("lat" in archive) return archive;
    }
    throw new Error("none of its files has a header to give its position");
  } catch (e) {
    console.warn(`qld: leaving ${d.name} out of the list: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Files MSQ names for one gauge's year that hold another gauge's readings, by
 * the gauge's number, then the year, then the number the file holds (erratum
 * `qld-tangalooma-2020-holds-shorncliffe`).
 */
const ANOTHER_GAUGE: Record<string, Record<number, string>> = {
  // Tangalooma Jetty's 2020 file is Shorncliffe's.
  "101023": { 2020: "100903" },
};

/**
 * Files MSQ names for one year that hold other local years, by the gauge's
 * number, then the year the file is named for, then the years it holds
 * (erratum `qld-years-filed-under-another`). Exported for tests.
 */
export const MISFILED: Record<string, Record<number, number[]>> = {
  // Pinkenba's 2017 file is a copy of its 2016 file.
  "046047A": { 2017: [2016] },
  // Tangalooma Jetty's 2021 file holds 2020.
  "101023": { 2021: [2020] },
  // Munna Point's 2020 file holds 2020 and a copy of its 2021 file.
  "101484": { 2020: [2020, 2021] },
};

/** The local years the file a dataset names for `year` holds. */
const holds = (d: Dataset, year: number) => own(MISFILED, d.code)?.[year] ?? [year];

/**
 * The file a dataset names for `year`, with its header or, as MSQ's files
 * before about 2020 are, without one; null where an erratum names it as
 * another gauge's.
 */
async function archiveYear(d: Dataset, year: number): Promise<Archive | Readings | null> {
  const url = d.years.get(year)!;
  const text = await getText(url, {
    fresh: year >= new Date().getUTCFullYear() - SETTLED_YEARS,
  });
  // A headerless file's gauge is the code its name opens with; an hourly one must state its interval.
  const hourly = isHourly(url);
  if (hourly && !HEADED.test(text))
    throw new Error(`MSQ's hourly ${year} archive at ${url} has no header`);
  const archive = HEADED.test(text)
    ? parseArchive(text, hourly)
    : parseBare(text, codeOf(url) ?? "");
  // A file holds the local years the catalogue names it for, one or a range, or those an erratum lists.
  const named = [...d.years].filter(([, u]) => u === url).map(([y]) => y);
  if (archive.number !== d.code) {
    if (named.some((y) => own(ANOTHER_GAUGE, d.code)?.[y] === archive.number)) return null;
    throw new Error(`MSQ's ${year} archive at ${url} is station ${archive.number}, not ${d.code}`);
  }
  const span = new Set(named.flatMap((y) => holds(d, y)));
  const stray = [...archive.rows.map((r) => r.time), ...archive.blank].find(
    (t) => !span.has(localYear(t)),
  );
  if (stray !== undefined)
    throw new Error(
      `MSQ's ${year} archive at ${url} has a reading in ${localYear(stray)}, at ${new Date(stray).toISOString()}`,
    );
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
  // A paired gauge whose archive now holds another station number was replaced: its pair needs checking again.
  for (const [site, pair] of Object.entries(SITES)) {
    const d = byName.get(pair.dataset);
    if (d && d.code !== pair.number)
      throw new Error(
        `qld/${site} is paired with MSQ ${pair.number}, but its archive is ${d.code}`,
      );
  }
  const out: QldStation[] = [];
  for (const f of sites.values()) {
    // A site with no row that reads has no position. The refresh fails rather than drop it, which
    // would stop its polling quietly; the list stands, and the poller reports the refusal.
    if (!Number.isFinite(f.lat)) throw new Error(f.refusal ?? `qld/${f.site} has no position`);
    out.push(
      listed(f.site, own(NAMES, f.site) ?? f.site, f.lat, f.lon, true, own(SITES, f.site) ?? null),
    );
  }
  for (const [site, pair] of Object.entries(SITES)) {
    if (sites.has(site)) continue;
    const d = byName.get(pair.dataset);
    if (!d) continue;
    const a = await newestArchive(d);
    if (!a) continue;
    out.push(listed(site, own(NAMES, site) ?? placeOf(d), a.lat, a.lon, false, pair));
  }
  const paired = new Set(Object.values(SITES).map((s) => s.dataset));
  for (const d of found) {
    if (paired.has(d.name)) continue;
    const a = await newestArchive(d);
    if (!a) continue;
    // An archive whose slug is a known feed site's name, as Karumba's, is another gauge than that
    // site's. The test is against NAMES, not today's feed, so the ID never moves; a new feed site
    // named like an archive fails the list as two gauges with one ID until NAMES has it.
    const id =
      own(NAMES, d.slug) || own(SITES, d.slug) ? `${d.slug}-${d.code.toLowerCase()}` : d.slug;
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
    else if (f?.refusal) out.set(s.id, new Error(f.refusal));
    else out.set(s.id, f ? within(f.rows, start, end, Flag.preliminary) : []);
  }
  return out;
}

const localYear = (time: number) => new Date(time + LOCAL_OFFSET_MS).getUTCFullYear();

/**
 * A station's archived years over [start, end). A site only the feed carries
 * has none: its values come from the poller, and a backfill that returned the
 * feed's week would replace the polled values of the months it touches.
 *
 * A backfill replaces each UTC month the result has values in, and counts a
 * UTC year whose last values are near its end as finished. A UTC December
 * spans two local years, its last 10 hours falling on 1 January AEST, so
 * while either year has no file, the month is left out: a paired site keeps
 * its polled values meanwhile, and the UTC year stays unfinished, so a later
 * backfill reads the month whole once the file is published. Once the year
 * after the missing one has passed too, MSQ won't publish it, and the month
 * is read as the archive has it. A year only an `.ashx` file on
 * `www.tmr.qld.gov.au` holds, which refuses scripts, throws, so a backfill
 * leaves it missing (question `qld-archive-route`); the UTC year before is
 * read without its first 10 hours. Where two files hold a time, a reading
 * against no reading throws, as two readings that differ do. A file of
 * several years is read once. A file holding a year other than the
 * catalogue's throws, except one the erratum `qld-years-filed-under-another`
 * lists, whose years are read from it.
 */
async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  if (station.datum !== expectedDatum(station))
    throw new Error(
      `Queensland ${station.id} is on ${expectedDatum(station)}, asked in ${station.datum}`,
    );
  const { dataset: name, msq_number: number } = station as QldStation;
  if (!name) return [];
  const d = (await cachedDatasets()).find((x) => x.name === name);
  if (!d) throw new Error(`The Queensland catalogue no longer lists ${name}`);
  if (d.code !== number)
    throw new Error(`${station.id} is MSQ ${number}, but its archive is now ${d.code}`);
  const first = localYear(start.getTime());
  const last = localYear(end.getTime() - 1);
  // A year only an .ashx file holds fails, so a backfill leaves it missing, but not for its first 10
  // hours, which fall in the UTC year before: that year is read without them.
  for (const [year, url] of d.unread)
    if (year >= first && year <= last && end.getTime() > Date.UTC(year, 0, 1))
      throw new Error(
        `MSQ's ${year} for ${station.id} is only in ${url}, which refuses scripted requests (question qld-archive-route)`,
      );
  // Each file that holds a year asked for, once: a file of several years, or one an erratum lists as holding another year.
  const files = new Map<string, Readings | null>();
  for (const [named, url] of d.years) {
    if (files.has(url) || !holds(d, named).some((y) => y >= first && y <= last)) continue;
    files.set(url, await archiveYear(d, named));
  }
  // Where two files hold a time, as a copy of another year's file does, they must agree, a
  // reading against no reading (null) too.
  const held = new Map<number, { level: number | null; url: string }>();
  const inRange = (t: number) => t >= start.getTime() && t < end.getTime();
  for (const [url, file] of files) {
    const times: [number, number | null][] = [
      ...(file?.rows ?? []).map((r): [number, number] => [r.time, r.level]),
      ...(file?.blank ?? []).map((t): [number, null] => [t, null]),
    ];
    for (const [time, level] of times) {
      if (!inRange(time)) continue;
      const other = held.get(time);
      if (other && other.level !== level)
        throw new Error(
          `MSQ's files ${other.url} and ${url} hold ${station.id} at ${new Date(time).toISOString()} as ${other.level ?? "no reading"} and ${level ?? "no reading"}`,
        );
      held.set(time, { level, url });
    }
  }
  const rows: Observation[] = [...held]
    .filter((e): e is [number, { level: number; url: string }] => e[1].level !== null)
    .sort((a, b) => a[0] - b[0])
    .map(([time, { level }]) => ({ time, level, flag: Flag.good }));
  // MSQ publishes a year's file early in the next, so a file is late, not abandoned, until the year after.
  const pending = (year: number) =>
    ![...d.years.keys()].some((y) => holds(d, y).includes(year)) &&
    localYear(Date.now()) <= year + LATE_YEARS;
  return rows.filter((r) => {
    const month = new Date(r.time);
    const first = Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1);
    const next = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
    return !pending(localYear(first)) && !pending(localYear(next - 1));
  });
}

export const source: Source = {
  metadata,
  stations,
  recent,
  sweepsWhole: true,
  // The first pass, on 9 December 2026, asked 12 hours, so the feed-only sites' days before it are taken back while
  // the feed and the nightly folds still reach them: a deploy by 13 December still reaches 9 December.
  sweepAgain: "2026-12-14T00:00:00Z",
  observations,
  pollOnly: (s) => !(s as QldStation).dataset,
  // An archive that comes to hold another gauge's files, as when MSQ replaces one, starts a new record.
  seriesChanged: (committed, listed) => {
    const [was, is] = [(committed as QldStation).msq_number, (listed as QldStation).msq_number];
    return was && is && was !== is ? `MSQ's archive is now station ${is}, not ${was}` : null;
  },
  schedule: {
    // Archive-only gauges hold no preliminary values for the default refetch to find, and a December
    // waits for the next year's file, so the last two years of every archive are read again (the end year is exclusive).
    refetch: (today) => [
      ...defaultRefetch(today),
      ["all", `${yearOf(today) - 2}`, `${yearOf(today)}`, "--with-inactive"],
    ],
  },
};
