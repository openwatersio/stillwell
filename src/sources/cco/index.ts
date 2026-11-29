import { clocksGoBack, repeatedHours } from "./clock.ts";
import { firstOfMonth } from "../schedule.ts";
import { getText } from "../../http.ts";
import { inSpan } from "../../span.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
  type Station,
} from "../../schema.ts";

/**
 * The Channel Coastal Observatory's real-time API for the National Network of
 * Regional Coastal Monitoring Programmes' tide gauges: 10-minute levels in
 * meters above chart datum. Every request needs a key tied to a domain. See
 * README.md.
 */
const API = "https://coastalmonitoring.org/observations";
const HOUR_MS = 3_600_000;
/** Levels a gauge sends where it has none, besides 9999 and ±999.9999. */
const FILL = new Set([99.999, -99.999, -10, -9.99999]);
/** The most hours one site's request covers; the API caps a longer one. */
const MAX_HOURS = 8760;

export const metadata: SourceMetadata = {
  id: "cco",
  name: "Channel Coastal Observatory, National Network of Regional Coastal Monitoring Programmes",
  url: "https://www.coastalmonitoring.org/ccoresources/api/",
  // The API page (`url`) names and links the license.
  license: {
    id: "OGL-UK-3.0",
    name: "Open Government Licence v3.0",
    url: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    commercial_use: true,
    redistribution: true,
  },
  attribution:
    "Real time data are from the National Network of Regional Coastal Monitoring Programmes, made freely available under the terms of the Open Government Licence v3.0. Data are not quality-controlled in real time.",
  // The contact the API page (`url`) gives.
  contact: { url: "https://www.coastalmonitoring.org/contact_us", email: "cco@channelcoast.org" },
  terms:
    "The API page asks for the credit, and the note that data are not quality-controlled in real time, on pages and other outputs that use the data.",
  chart_datum: "CD",
  // The Admiralty Tide Tables' offset added to Ordnance Datum levels (tide QC manual, 2.4).
  datum_aliases: { CD: "ACD" },
  // The API has each reading within 10 minutes.
  hourly: true,
  // The key is for one read of each site an hour (README.md).
  poller: "hourly",
  // Readings carry no flag until the monthly check, which can flag them.
  finalizes: true,
  // An outage is an error, so a year with no readings has none.
  empty_means_none: true,
};

/** Requests that go out start this far apart; the API publishes no rate limit. */
export const pacing = { requestMs: 1000 };
let nextSlot = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + pacing.requestMs;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/** The key and the domain it was issued for, from the environment. */
function credentials(): Record<string, string> {
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process
    ?.env;
  const key = env?.CCO_API_KEY;
  const referer = env?.CCO_REFERER;
  if (!key || !referer)
    throw new Error("CCO needs CCO_API_KEY and CCO_REFERER, the domain the key was issued for");
  // The key goes in a header, never the URL, so it stays out of logs and cache keys.
  return { "x-api-key": key, referer };
}

/**
 * GESLA's records of CCO's gauges by the name CCO lists them under, which the
 * store links as one gauge. Whitby Harbour is a gauge of its own, 150 m from
 * the EA's and BODC's Whitby: CMEMS, GESLA and TICON keep the two apart, so
 * only its CCO record is linked.
 */
const GESLA: Record<string, string> = {
  "arun platform": "gesla/arun_platform-arn-gbr-cco",
  brighton: "gesla/brighton-btn-gbr-cco",
  "deal pier": "gesla/deal_pier-dlp-gbr-cco",
  exmouth: "gesla/exmouth-exm-gbr-cco",
  "hastings pier": "gesla/hastings_pier-hgp-gbr-cco",
  "herne bay": "gesla/herne_bay-hby-gbr-cco",
  lymington: "gesla/lymington-lym-gbr-cco",
  penarth: "gesla/penarth-pen-gbr-cco",
  "port isaac": "gesla/port_isaac-pti-gbr-cco",
  "sandown pier": "gesla/sandown_pier-sdp-gbr-cco",
  scarborough: "gesla/scarborough-sca-gbr-cco",
  "second severn crossing": "gesla/severn_bridge-ssc-gbr-cco",
  "swanage pier": "gesla/swanage_pier-swp-gbr-cco",
  "west bay harbour": "gesla/west_bay_harbour-wbh-gbr-cco",
  "whitby harbour": "gesla/whitby_harbour-wtb-gbr-cco",
};

interface Feature {
  geometry?: { type?: string; coordinates?: number[] } | null;
  properties?: {
    id?: unknown;
    sensor?: unknown;
    date?: unknown;
    value?: unknown;
    QCflag?: unknown;
  };
}

/** The last request's end: the next one starts after it, so the observatory sees one request at a time. */
let inFlight: Promise<unknown> = Promise.resolve();

/** Runs one request at a time, however many stations a run reads at once. */
function alone<T>(request: () => Promise<T>): Promise<T> {
  const turn = inFlight.then(request, request);
  inFlight = turn.catch(() => undefined);
  return turn;
}

async function tides(time: string, query = "", hours?: number): Promise<Feature[]> {
  const text = await alone(() =>
    getText(`${API}/tides/${time}.geojson${query}`, {
      fresh: true,
      pace,
      headers: credentials(),
      // A year of one site can take minutes to answer; a short window or the list shouldn't hold a run for that long.
      timeout: hours !== undefined && hours > 24 ? 900 : undefined,
    }),
  );
  const body = JSON.parse(text) as { features?: Feature[] };
  if (!Array.isArray(body.features)) throw new Error("CCO answered without a feature list");
  return body.features;
}

/**
 * Every site the tides group lists. A site's `id` is a number; an external
 * site's is a link to its provider's page, with no readings, so it's left out.
 */
export async function stations(_previous?: Station[], now = Date.now()): Promise<ListedStation[]> {
  const listed = new Map<string, ListedStation>();
  let dated = false;
  for (const { geometry, properties: p } of await tides("latest")) {
    const [lon, lat] = geometry?.coordinates ?? [];
    if (!/^\d+$/.test(String(p?.id))) continue;
    // A site that loses its name or position would otherwise be retired by the next refresh.
    if (typeof p?.sensor !== "string" || typeof lat !== "number" || typeof lon !== "number")
      throw new Error(`CCO site ${p?.id} has no name or position`);
    // A layer can answer in British National Grid, or with the axes swapped; the network's gauges are around Great Britain.
    if (lat < 49 || lat > 61 || lon < -9 || lon > 3)
      throw new Error(
        `CCO site ${p?.id} is at ${lat}, ${lon}, which isn't a position around Great Britain`,
      );
    const id = String(p!.id);
    const last = parseDate(p!.date);
    // Active while it reported within the year, as the store's other lists judge it.
    const active = last !== null && last > now - 366 * 24 * HOUR_MS;
    dated ||= last !== null;
    listed.set(id, {
      ...stationDefaults(metadata),
      id: `cco/${id}`,
      source_id: id,
      name: p.sensor,
      lat,
      lon,
      country_code: "GB",
      kind: "coastal",
      interval_s: 600,
      datum: "CD",
      datums: {},
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: GESLA[p.sensor.toLowerCase()] ? [GESLA[p.sensor.toLowerCase()]!] : [],
      status: active ? "active" : "inactive",
      live: active,
      // Stillwell told the observatory it reads each site once an hour.
      min_interval_s: 3600,
      source_url: "https://coastalmonitoring.org/observations/",
    });
  }
  // An empty list is a broken response; taken at its word, it would retire every station.
  if (!listed.size) throw new Error("CCO listed no tide gauges");
  // Dates in another layout would read every site as stopped.
  if (!dated) throw new Error("CCO listed no site with a date YYYYMMDD#hhmmss");
  return [...listed.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Levels in meters above chart datum over [start, end), a request of up to a
 * year at a time. A request for a time and a duration answers with every
 * reading in the hours before the time.
 */
export async function levels(sourceId: string, start: Date, end: Date): Promise<Observation[]> {
  if (!/^\d+$/.test(sourceId)) throw new Error(`CCO has no site ${sourceId}`);
  const out = new Map<number, Observation>();
  // Fill values by time, so a reading both of two overlapping requests brought is one.
  const fill = new Map<number, { level: number; flag: Flag }>();
  // A window that starts inside the two hours the clocks' change leaves in doubt is read from their start,
  // since one hour alone can't be judged (erratum `cco-repeated-hour`).
  const change = clocksGoBack(start.getUTCFullYear());
  const from =
    start.getTime() > change && start.getTime() < change + 2 * HOUR_MS ? change : start.getTime();
  for (let cursor = end.getTime(); cursor > from;) {
    const hours = Math.min(MAX_HOURS, Math.ceil((cursor - from) / HOUR_MS));
    const features = await tides(
      new Date(cursor).toISOString().replace(/[-:T]|\.\d+Z/g, ""),
      `?sensor=${sourceId}&duration=${hours}`,
      hours,
    );
    // Several sites can answer a request that names one; keep only the one asked for.
    const mine = features.filter(({ properties: p }) => String(p?.id) === sourceId);
    // An answer with features but none of this site's is a response this adapter misreads, not a gap.
    if (features.length && !mine.length)
      throw new Error(`CCO answered for site ${sourceId} with no feature carrying its id`);
    for (const { properties: p } of mine) {
      const time = parseDate(p?.date);
      if (time === null) throw new Error(`CCO reading of site ${sourceId} has date ${p?.date}`);
      // The API sends the value as text, such as "3.88300"; a missing one is null or blank, or 9999 in the manual's files.
      const text = typeof p?.value === "string" ? p.value.trim() : p?.value;
      if (text === null || text === undefined || text === "") continue;
      const level =
        typeof text === "string" && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(text)
          ? Number(text)
          : text;
      if (typeof level !== "number" || !Number.isFinite(level))
        throw new Error(`CCO reading of site ${sourceId} has value ${p?.value}`);
      // Fill values (erratum `cco-fill-values`): 9999 and ±999.9999, which no tide reaches, and the exact ±99.999, −10 and −9.99999 that gauges send in their place.
      const flag = flagOf(p?.QCflag);
      if (Math.abs(level) >= 999 || FILL.has(level)) {
        fill.set(time, { level, flag });
        continue;
      }
      out.set(time, { time, level, flag });
    }
    // Each request starts one reading inside the last, so a reading at the edge the API leaves out of a window isn't lost; the Map drops the repeat.
    if (cursor - hours * HOUR_MS <= from) break;
    cursor -= hours * HOUR_MS - 600_000;
  }
  // `inSpan` counts the fill outside the span, such as 9999, in the run's tally of what a fetch left out,
  // for the readings in [start, end) only.
  for (const [time, { level, flag }] of fill)
    if (time >= start.getTime() && time < end.getTime()) inSpan(level, time, flag);
  // The same reading twice, a second apart (erratum `cco-duplicate-stamps`): keep the first. This runs on every
  // reading the requests brought, so the pair's first stays whichever window asked for it, but for a window whose own edge falls between the two stamps.
  const kept: Observation[] = [];
  for (const o of [...out.values()].sort((a, b) => a.time - b.time)) {
    const last = kept.at(-1);
    // Levels differ in tenths of a millimeter as integers, so a pair 5 mm apart falls on one side whatever the doubles round to.
    if (
      last &&
      o.time - last.time <= 2000 &&
      Math.round(Math.abs(o.level - last.level) * 10_000) <= 50
    )
      continue;
    kept.push(o);
  }
  // Judged on every reading the requests brought, before the window cuts any.
  const doubtful = repeatedHours(kept);
  return kept
    .filter((o) => o.time >= start.getTime() && o.time < end.getTime())
    .map((o) =>
      doubtful.some(([a, b]) => o.time >= a && o.time < b)
        ? { ...o, flag: Math.max(o.flag, Flag.suspect) as Flag, source_flag: o.flag }
        : o,
    );
}

/** A `YYYYMMDD#hhmmss` stamp, in UTC, as milliseconds; null where it isn't a real time. */
function parseDate(text: unknown): number | null {
  const m = /^(\d{4})(\d\d)(\d\d)#(\d\d)(\d\d)(\d\d)$/.exec(String(text));
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const time = Date.UTC(y, mo - 1, d, h, mi, s);
  // Date.UTC rolls 31 February over to March, so a stamp is checked by turning it back.
  const back = new Date(time).toISOString();
  return back.startsWith(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`) ? time : null;
}

/**
 * The monthly check's flag, which follows the IOC's scheme (TideQCManual
 * v1.0, table 1). None means not checked yet. A value the check marks missing
 * (9) that the API still sends is bad, so a refetch replaces the stored one.
 */
function flagOf(code: unknown): Flag {
  // 0 is "no QC performed" in the IOC scheme.
  const text = String(code ?? "").trim();
  if (text === "" || text === "0") return Flag.preliminary;
  switch (text) {
    case "1":
    case "5": // correct but extreme
      return Flag.good;
    case "2":
      return Flag.interpolated;
    case "4":
    case "8":
    case "9":
      return Flag.bad;
    // Doubtful (3), a reference change (6), flat-lining (7) and any code the manual doesn't list.
    default:
      return Flag.suspect;
  }
}

export const source: Source = {
  metadata,
  // A month's flags arrive within weeks, and reading from the earliest preliminary reading would read the
  // archive from 1996, so every active station is read again from 12 months back (README.md).
  schedule: {
    refetch: (today) => [["all", firstOfMonth(today, -12), firstOfMonth(today), "--refetch"]],
  },
  stations,
  observations: (s: Station, start, end) => levels(s.source_id, start, end),
  // The repeated hour of each autumn clock change (erratum `cco-repeated-hour`), so requalify flags it in stored values.
  suspect: async (_station, record) => {
    const spans: [number, number][] = [];
    for await (const rows of record()) spans.push(...repeatedHours(rows));
    return spans;
  },
};
