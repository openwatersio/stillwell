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

/**
 * Each site's values in UTC. `DateTime` is read rather than `Seconds`, which the
 * environment department says counts local time, not Unix time.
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
    const [site, , dateTime, value, , , lat, lon] = f as [string, ...string[]];
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dateTime!))
      throw new Error(`Unreadable Queensland feed time: ${line.slice(0, 150)}`);
    const time = Date.parse(`${dateTime}Z`) - LOCAL_OFFSET_MS;
    const level = Number(value);
    if (!Number.isFinite(level))
      throw new Error(`Unreadable Queensland feed level: ${line.slice(0, 150)}`);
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
      if (!Number.isFinite(entry.lat) || !Number.isFinite(entry.lon))
        throw new Error(`Queensland feed site ${site} has no position`);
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
