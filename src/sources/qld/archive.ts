import { LOCAL_OFFSET_MS } from "./feed.ts";

/** A gauge's readings from one of MSQ's archive files, with or without a header. */
export interface Readings {
  /** MSQ's station number, such as `101023`. */
  number: string;
  rows: { time: number; level: number }[];
  /** The times the file lists with no reading, 9.999, so a check of the file's years or of another file's copy still sees them. */
  blank: number[];
}

/** One of MSQ's archived interval recordings files with its header: a year, or a range of years, of one gauge. */
export interface Archive extends Readings {
  name: string;
  /** Given to the minute in the header. */
  lat: number;
  lon: number;
}

/** The level MSQ's files give where the gauge had no reading, as through Townsville's 2020. */
const NO_READING = 9.999;

/** The line above a headed file's readings, which a headerless file lacks. */
export const HEADED = /^Date\s*,\s*Time\s*,\s*Ind\s*,\s*Reading/m;

/** `Ind` for a reading at the fixed interval; 1, -1 and 0 mark high water, low water and slack. */
const INTERVAL_READING = "9";
/** `01/01/2025 , 00:00 ,  9 ,   1.244`, or in the 2024 files `1/01/2024, 00:00 ,9,2.63`. */
const ROW =
  /^(\d{1,2})\/(\d{2})\/(\d{4})\s*,\s*(\d{2}):(\d{2})\s*,\s*(-?\d+)\s*,\s*(-?\d+(?:\.\d+)?)[,\s]*$/;
const INTERVAL_MIN = 10;

function degrees(value: string, label: string, limit: number): number {
  const m = /^(-?)(\d+)\s+(\d+(?:\.\d+)?)$/.exec(value.trim());
  const d = m ? Number(m[2]) + Number(m[3]) / 60 : NaN;
  if (!m || Number(m[3]) >= 60 || d > limit)
    throw new Error(`Unreadable MSQ archive ${label}: ${value}`);
  return m[1] ? -d : d;
}

/**
 * Reads an archive file in UTC, keeping interval readings at ten-minute marks
 * only, as from Mackay's one-minute 2020 file, or, where `hourly`, each of
 * an hourly file's readings on the hour. It throws on a file whose
 * readings aren't on LAT at its station datum, aren't on UTC+10, aren't at an
 * interval that divides ten minutes, or at 60 where `hourly`, or whose rows don't add up to the count
 * it states, and on an interval reading off that interval, a position that
 * isn't one, or a row whose time doesn't exist or is listed twice with two
 * values. A time listed twice with one value is read once, and a level of
 * 9.999 is no reading.
 */
export function parseArchive(text: string, hourly = false): Archive {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => HEADED.test(l));
  if (start < 0) throw new Error("MSQ archive has no Date, Time, Ind, Reading header");
  const header = lines.slice(0, start);
  /** A header line's fields after its key, such as `["0.000", "ABOVE"]`; files from 2024 end each line in empty fields. */
  const fields = (key: string): string[] => {
    const line = header.find((l) => l.trim().startsWith(key));
    if (line === undefined) throw new Error(`MSQ archive header has no "${key}"`);
    const at = line.indexOf("=,");
    const rest = at >= 0 ? line.slice(at + 2) : line.slice(line.indexOf(",", key.length) + 1);
    const out = rest.split(",").map((f) => f.trim());
    while (out.length > 1 && !out.at(-1)) out.pop();
    return out;
  };
  const value = (key: string): string => fields(key)[0]!;
  const expect = (key: string, wanted: string) => {
    const got = value(key);
    if (got !== wanted) throw new Error(`MSQ archive gives ${key} as ${got}, not ${wanted}`);
  };
  expect("Time Zone", "1000E");
  expect("Data Class", "INTERVAL");
  expect("Readings in this file are referred to", "LOWEST ASTRONOMICAL TIDE DATUM");
  // The height of that reference above or below the station datum, as `0.000`, `0.000 ,ABOVE` or `0`.
  const height = value("which is the following height");
  if (!/^-?\d+(?:\.\d+)?$/.test(height) || Number(height) !== 0)
    throw new Error(`MSQ archive gives which is the following height as ${height}, not 0`);
  const interval = Number(value("The readings have a fixed interval minutes"));
  if (
    hourly
      ? interval !== 60
      : !Number.isInteger(interval) || interval < 1 || INTERVAL_MIN % interval
  )
    throw new Error(
      `MSQ archive gives The readings have a fixed interval minutes as ${value("The readings have a fixed interval minutes")}, ${hourly ? "not 60" : `which doesn't divide ${INTERVAL_MIN}`}`,
    );
  const count = Number(value("Number of valid readings"));

  const rows: Archive["rows"] = [];
  const blank: number[] = [];
  /** Each time read; Townsville's 2020 file lists a day twice, with the same values, counted twice. */
  const seen = new Map<number, number>();
  let read = 0;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    const m = ROW.exec(line.trim());
    if (!m) throw new Error(`Unreadable MSQ archive row: ${line.slice(0, 100)}`);
    read++;
    const [, day, month, year, hour, minute, ind, level] = m as unknown as string[];
    const local = new Date(Date.UTC(+year!, +month! - 1, +day!, +hour!, +minute!));
    if (
      local.getUTCFullYear() !== +year! ||
      local.getUTCMonth() !== +month! - 1 ||
      local.getUTCDate() !== +day! ||
      local.getUTCHours() !== +hour! ||
      local.getUTCMinutes() !== +minute!
    )
      throw new Error(`MSQ archive row has a time that doesn't exist: ${line.trim()}`);
    if (ind !== INTERVAL_READING) continue;
    if (+minute! % interval)
      throw new Error(`MSQ archive row is off its ${interval}-minute interval: ${line.trim()}`);
    if (+minute! % INTERVAL_MIN) continue;
    const time = local.getTime() - LOCAL_OFFSET_MS;
    const value = Number(level);
    if (!Number.isFinite(value)) throw new Error(`MSQ archive row has no level: ${line.trim()}`);
    const earlier = seen.get(time);
    if (earlier !== undefined) {
      if (earlier !== value)
        throw new Error(
          `MSQ archive lists ${day}/${month}/${year} ${hour}:${minute} twice, as ${earlier} and ${value}`,
        );
      continue;
    }
    seen.set(time, value);
    if (value !== NO_READING) rows.push({ time, level: value });
    else blank.push(time);
  }
  rows.sort((a, b) => a.time - b.time);
  if (read !== count)
    throw new Error(`MSQ archive has ${read} rows but states ${count} valid readings`);
  return {
    number: value("Tidal Station Number"),
    name: value("Tidal Station Name"),
    lat: degrees(value("Latitude"), "latitude", 90),
    lon: degrees(value("Longitude"), "longitude", 180),
    rows,
    blank,
  };
}

/**
 * `010120190000  0.662`: a reading's day, month, year, hour and minute in AEST,
 * then its level, to the millimetre, as every line of these files gives it,
 * so a file cut off inside its last line doesn't read as a shorter level.
 */
const BARE_ROW = /^(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})\s+(-?\d+\.\d{3})$/;

/**
 * Reads a file of bare `DDMMYYYYHHMM level` lines, as MSQ's files before
 * about 2020 are, for the gauge `number` its file name gives, and gives its
 * readings in UTC. With no header to say so, the readings are taken to be on
 * LAT in AEST, as the gauges' later files state theirs are (erratum
 * `qld-years-without-header`). It throws on a line it can't read, a blank
 * line before the last reading, a time that doesn't exist or isn't at a
 * ten-minute mark, a time listed twice with two values, and a file with no
 * readings. A time listed twice with one value is read once, and a level of
 * 9.999 is no reading.
 */
export function parseBare(text: string, number: string): Readings {
  const seen = new Map<number, number>();
  const rows: Readings["rows"] = [];
  const blank: number[] = [];
  let gap = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      gap = true;
      continue;
    }
    if (gap && seen.size) throw new Error("MSQ archive file has a blank line among its readings");
    gap = false;
    const m = BARE_ROW.exec(line);
    if (!m) throw new Error(`Unreadable MSQ archive line: ${line.slice(0, 100)}`);
    const [, day, month, year, hour, minute, level] = m as unknown as string[];
    const local = new Date(Date.UTC(+year!, +month! - 1, +day!, +hour!, +minute!));
    if (
      local.getUTCFullYear() !== +year! ||
      local.getUTCMonth() !== +month! - 1 ||
      local.getUTCDate() !== +day! ||
      local.getUTCHours() !== +hour! ||
      local.getUTCMinutes() !== +minute!
    )
      throw new Error(`MSQ archive line has a time that doesn't exist: ${line}`);
    if (+minute! % INTERVAL_MIN)
      throw new Error(`MSQ archive line is off a ${INTERVAL_MIN}-minute mark: ${line}`);
    const time = local.getTime() - LOCAL_OFFSET_MS;
    const value = Number(level);
    const earlier = seen.get(time);
    if (earlier !== undefined) {
      if (earlier !== value)
        throw new Error(`MSQ archive lists ${line.slice(0, 12)} twice, as ${earlier} and ${value}`);
      continue;
    }
    seen.set(time, value);
    if (value !== NO_READING) rows.push({ time, level: value });
    else blank.push(time);
  }
  if (!seen.size) throw new Error("MSQ archive file holds no readings");
  rows.sort((a, b) => a.time - b.time);
  return { number, rows, blank };
}
