/**
 * The Queensland Government's combined seven-day tide feed, which carries
 * MSQ's port gauges and the Coastal Data System's storm-tide sites in one
 * file, every ten minutes.
 */

export const FEED_URL = "https://apps.des.qld.gov.au/data-sets/storm-tides/tide-7dayopdata.csv";

const HEADER = [
  "Site",
  "Seconds",
  "DateTime",
  "Water Level",
  "Prediction",
  "Residual",
  "Latitude",
  "Longitude",
];

/** The feed's marker for a missing value. */
const MISSING = -99;

/** Queensland keeps AEST, UTC+10, all year; both the feed and the archives use it. */
export const LOCAL_OFFSET_MS = 10 * 3600_000;

export interface FeedSite {
  site: string;
  lat: number;
  lon: number;
  rows: { time: number; level: number }[];
  /**
   * Why none of the site's values can be trusted, from its first bad row: two
   * different values at one time, or a level, position or time that can't be
   * read. Null for a site whose rows all read.
   */
  refusal: string | null;
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;

/** `DateTime`, AEST, in UTC milliseconds; NaN for a time that doesn't exist, such as `2026-11-31T00:00`. */
function localTime(dateTime: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(dateTime);
  if (!m) return NaN;
  const [, y, mo, d, h, mi] = m.map(Number) as number[];
  const utc = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  const back = new Date(utc);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo! - 1 ||
    back.getUTCDate() !== d ||
    back.getUTCHours() !== h ||
    back.getUTCMinutes() !== mi
  )
    return NaN;
  return utc - LOCAL_OFFSET_MS;
}

/** Why a row can't be read, or null for one that can. */
function rowProblem(f: string[], time: number): string | null {
  const [, seconds, dateTime, value, , , lat, lon] = f;
  if (Number.isNaN(time)) return `has an unreadable time, ${dateTime}`;
  if (seconds !== String(time / 1000)) return `gives Seconds ${seconds} for ${dateTime} AEST`;
  if (
    ![value, lat, lon].every((x) => NUMBER.test(x!)) ||
    !Number.isFinite(Number(value)) ||
    Math.abs(Number(lat)) > 90 ||
    Math.abs(Number(lon)) > 180
  )
    return `has an unreadable level or position: ${f.join(",")}`;
  return null;
}

/**
 * Each site's values in UTC. `DateTime` is read in AEST, and `Seconds`, its
 * Unix time, must agree with it. A row with an empty or unreadable level,
 * position or time, as only `-99.000` marks a missing value, refuses its site,
 * so one bad site doesn't stop the others. A file whose header or row shape
 * differs throws.
 */
export function parseFeed(text: string): Map<string, FeedSite> {
  const lines = text.split(/\r?\n/);
  const header = (lines[1] ?? "").split(",").map((f) => f.trim());
  if (header.join(",") !== HEADER.join(","))
    throw new Error(`Unexpected Queensland feed header: ${lines[1]?.slice(0, 150)}`);
  const sites = new Map<string, FeedSite & { seen: Map<number, number> }>();
  for (const line of lines.slice(2)) {
    if (!line.trim()) continue;
    const f = line.split(",").map((x) => x.trim());
    if (f.length !== HEADER.length)
      throw new Error(`Queensland feed row has ${f.length} fields: ${line.slice(0, 150)}`);
    const site = f[0]!;
    if (!site) throw new Error(`Queensland feed row has no site: ${line.slice(0, 150)}`);
    let entry = sites.get(site);
    if (!entry) {
      entry = { site, lat: NaN, lon: NaN, rows: [], refusal: null, seen: new Map() };
      sites.set(site, entry);
    }
    const time = localTime(f[2]!);
    const problem = rowProblem(f, time);
    if (problem) {
      entry.refusal ??= `The Queensland feed's ${site} row ${problem}`;
      continue;
    }
    if (Number.isNaN(entry.lat)) {
      entry.lat = Number(f[6]);
      entry.lon = Number(f[7]);
    }
    const level = Number(f[3]);
    const earlier = entry.seen.get(time);
    if (earlier !== undefined) {
      if (earlier !== level)
        entry.refusal ??= `The Queensland feed gives ${site} two different values at ${f[2]}`;
      continue;
    }
    entry.seen.set(time, level);
    if (level !== MISSING) entry.rows.push({ time, level });
  }
  const out = new Map<string, FeedSite>();
  for (const [site, { seen: _, ...entry }] of sites) {
    entry.rows.sort((a, b) => a.time - b.time);
    out.set(site, entry);
  }
  return out;
}
