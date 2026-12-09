import { LOCAL_OFFSET_MS } from "./feed.ts";

/** One of MSQ's archived interval recordings files: a year, or a range of years, of one gauge. */
export interface Archive {
  /** MSQ's station number, such as `101023`. */
  number: string;
  name: string;
  /** Given to the minute in the header. */
  lat: number;
  lon: number;
  rows: { time: number; level: number }[];
}

/** `Ind` for a reading at the fixed interval; 1, -1 and 0 mark high water, low water and slack. */
const INTERVAL_READING = "9";
const ROW =
  /^(\d{2})\/(\d{2})\/(\d{4})\s*,\s*(\d{2}):(\d{2})\s*,\s*(-?\d+)\s*,\s*(-?\d+(?:\.\d+)?)$/;

function degrees(value: string, label: string): number {
  const m = /^(-?)(\d+)\s+(\d+(?:\.\d+)?)$/.exec(value.trim());
  if (!m) throw new Error(`Unreadable MSQ archive ${label}: ${value}`);
  const d = Number(m[2]) + Number(m[3]) / 60;
  return m[1] ? -d : d;
}

/**
 * Reads an archive file in UTC, keeping interval readings only. It throws on a
 * file whose readings aren't on LAT at its station datum, aren't on UTC+10,
 * aren't at ten minutes, or whose rows don't add up to the count it states.
 */
export function parseArchive(text: string): Archive {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^Date\s*,\s*Time\s*,\s*Ind\s*,\s*Reading/.test(l));
  if (start < 0) throw new Error("MSQ archive has no Date, Time, Ind, Reading header");
  const header = lines.slice(0, start);
  const value = (key: string): string => {
    const line = header.find((l) => l.trim().startsWith(key));
    if (line === undefined) throw new Error(`MSQ archive header has no "${key}"`);
    const at = line.indexOf("=,");
    const rest = at >= 0 ? line.slice(at + 2) : line.slice(line.indexOf(",", key.length) + 1);
    return rest.replace(/,\s*$/, "").trim();
  };
  const expect = (key: string, wanted: string) => {
    const got = value(key);
    if (got !== wanted) throw new Error(`MSQ archive gives ${key} as ${got}, not ${wanted}`);
  };
  expect("Time Zone", "1000E");
  expect("Data Class", "INTERVAL");
  expect("The readings have a fixed interval minutes", "10");
  expect("Readings in this file are referred to", "LOWEST ASTRONOMICAL TIDE DATUM");
  expect("which is the following height", "0.000");
  const count = Number(value("Number of valid readings"));

  const rows: Archive["rows"] = [];
  let read = 0;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    const m = ROW.exec(line.trim());
    if (!m) throw new Error(`Unreadable MSQ archive row: ${line.slice(0, 100)}`);
    read++;
    const [, day, month, year, hour, minute, ind, level] = m as unknown as string[];
    if (ind !== INTERVAL_READING) continue;
    const time = Date.UTC(+year!, +month! - 1, +day!, +hour!, +minute!) - LOCAL_OFFSET_MS;
    rows.push({ time, level: Number(level) });
  }
  if (read !== count)
    throw new Error(`MSQ archive has ${read} rows but states ${count} valid readings`);
  return {
    number: value("Tidal Station Number"),
    name: value("Tidal Station Name"),
    lat: degrees(value("Latitude"), "latitude"),
    lon: degrees(value("Longitude"), "longitude"),
    rows,
  };
}
