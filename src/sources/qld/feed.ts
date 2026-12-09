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
  /** Whether the feed gave two different values at one time, so neither can be trusted. */
  repeated: boolean;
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

/**
 * Each site's values in UTC. `DateTime` is read in AEST, and `Seconds`, its
 * Unix time, must agree with it. A row with an empty or unreadable level or
 * position throws, as only `-99.000` marks a missing value.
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
    const [site, seconds, dateTime, value, , , lat, lon] = f as [string, ...string[]];
    if (!site) throw new Error(`Queensland feed row has no site: ${line.slice(0, 150)}`);
    const time = localTime(dateTime!);
    if (Number.isNaN(time))
      throw new Error(`Unreadable Queensland feed time: ${line.slice(0, 150)}`);
    if (seconds !== String(time / 1000))
      throw new Error(
        `Queensland feed Seconds ${seconds} isn't ${dateTime} AEST: ${line.slice(0, 150)}`,
      );
    if (![value, lat, lon].every((x) => NUMBER.test(x!)))
      throw new Error(`Unreadable Queensland feed level or position: ${line.slice(0, 150)}`);
    const level = Number(value);
    let entry = sites.get(site);
    if (!entry) {
      entry = {
        site,
        lat: Number(lat),
        lon: Number(lon),
        rows: [],
        repeated: false,
        seen: new Map(),
      };
      sites.set(site, entry);
    }
    const earlier = entry.seen.get(time);
    if (earlier !== undefined) {
      if (earlier !== level) entry.repeated = true;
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
