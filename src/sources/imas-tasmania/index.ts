import { createHash } from "node:crypto";
import { csvFields } from "../../csv.ts";
import { getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
} from "../../schema.ts";
import { zipEntries } from "../pegelonline/index.ts";

const DOI = "https://doi.org/10.25959/GEFX-FV62";
const ARCHIVE =
  "https://data.imas.utas.edu.au/attachments/f41b5349-1251-4f89-aaf3-46e12d692f1e/TideMonitoring_rawdata.zip";
const SHA256 = "f8462005ebcd52b593fe4a21577840dd2aabf7ae23feefb727a096a4d7b8fca2";
const DATUM = "AHD-TAS83";
const UTC_OFFSET = 10;
const INTERVAL_S = 360;
const COLUMNS = "DateTime_AEST,WL_AHD,Predicted,Residual";
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export const metadata: SourceMetadata = {
  id: "imas-tasmania",
  name: "IMAS Tasmania Tide Monitoring Project",
  url: DOI,
  license: {
    id: "CC-BY-NC-4.0",
    name: "Creative Commons Attribution-NonCommercial 4.0 International",
    url: "https://creativecommons.org/licenses/by-nc/4.0/",
    commercial_use: false,
    redistribution: true,
  },
  attribution: `Palmer, K. (2023). Tasmania Tide Monitoring Project [Data set]. Institute for Marine and Antarctic Studies (IMAS), University of Tasmania (UTAS). ${DOI}`,
  // IMAS publishes the data manager's mailbox at this help page.
  contact: {
    email: "IMAS.DataManager@utas.edu.au",
    url: "https://data.imas.utas.edu.au/static/help.html",
  },
  hourly: false,
  finalizes: false,
  settles_after_months: 0,
  settles_basis: "stated",
  empty_means_none: true,
  utc_offsets: [UTC_OFFSET, UTC_OFFSET],
};

type ArchiveStation = ListedStation & { record_start: string; record_end: string };

function archiveTimestamp(value: string): number {
  const parts = /^(\d{1,2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(value);
  if (parts) {
    const [, day, month, year, hour, minute] = parts;
    const local = `${year}-${month}-${day!.padStart(2, "0")}T${hour}:${minute}:00.000Z`;
    const t = Date.parse(local);
    if (Number.isFinite(t) && new Date(t).toISOString() === local)
      return t - UTC_OFFSET * 3_600_000;
  }
  throw new Error(`Invalid IMAS archive timestamp: ${value}`);
}

function splitFile(text: string): { headers: string[]; rows: string[] } {
  const lines = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const header = lines.indexOf(COLUMNS);
  if (header < 0 || header === lines.length - 1) throw new Error("Missing IMAS water-level table");
  return { headers: lines.slice(0, header), rows: lines.slice(header + 1) };
}

function* observationRows(rows: string[]) {
  let previous: number | undefined;
  for (const row of rows) {
    const fields = row.split(",");
    if (fields.length !== 4) throw new Error(`Invalid IMAS observation row: ${row}`);
    const time = archiveTimestamp(fields[0]!);
    if (previous !== undefined && time - previous !== INTERVAL_S * 1000)
      throw new Error(`Invalid IMAS six-minute grid at ${fields[0]}`);
    previous = time;
    yield { row, time, level: fields[1]! };
  }
}

export function listStation(id: string, text: string): ArchiveStation {
  const { headers, rows } = splitFile(text);
  const fields = new Map(
    headers.map((line) => {
      const [key, value] = csvFields(line);
      return [key, value] as const;
    }),
  );
  const name = fields.get("Site name");
  const latitude = fields.get("Latitude") ?? "";
  const longitude = fields.get("Longitude") ?? "";
  const lat = Number(latitude);
  const lon = Number(longitude);
  // The St Helens CSV omits the surveyed mark. See erratum `imas-tasmania-st-helens-benchmark`.
  const benchmark = fields.get("Survey benchmark") || (id === "GB_STHELENS" ? "SPM9340 RM4" : "");
  if (
    !name ||
    !DECIMAL.test(latitude) ||
    !DECIMAL.test(longitude) ||
    !(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)
  )
    throw new Error(`Invalid IMAS station metadata: ${id}`);
  let first: number | undefined;
  let last: number | undefined;
  for (const { time } of observationRows(rows)) {
    first ??= time;
    last = time;
  }
  const start = fields.get("Start");
  const end = fields.get("End");
  if (
    first === undefined ||
    last === undefined ||
    (start && archiveTimestamp(start) !== first) ||
    (end && archiveTimestamp(end) !== last)
  )
    throw new Error(`Invalid IMAS record span: ${id}`);
  return {
    ...stationDefaults(metadata),
    id: `${metadata.id}/${id}`,
    source_id: id,
    name,
    lat,
    lon,
    country_code: "AU",
    kind: "estuary",
    interval_s: INTERVAL_S,
    datum: DATUM,
    // Table 4 marks Burns Bay's SPM10801 as destroyed after the initial survey.
    reference: benchmark ? { id: benchmark.replace(/\*$/, ""), since: null } : null,
    datums: {},
    products: ["levels"],
    first: null,
    last: null,
    record_start: new Date(first).toISOString(),
    record_end: new Date(last).toISOString(),
    tide_station: null,
    same_as: [],
    status: "inactive",
    live: false,
    min_interval_s: null,
    source_url: DOI,
  };
}

export function parseLevels(text: string, start: Date, end: Date): Observation[] {
  const { rows } = splitFile(text);
  const from = start.getTime();
  const to = end.getTime();
  const out: Observation[] = [];
  for (const { row, time, level } of observationRows(rows)) {
    if (level === "NaN") continue;
    const m = Number(level);
    if (!DECIMAL.test(level) || !Number.isFinite(m))
      throw new Error(`Invalid IMAS observed level: ${row}`);
    if (time >= from && time < to) out.push({ time, level: m, flag: Flag.good });
  }
  return out;
}

let archive: Promise<ReturnType<typeof zipEntries>> | undefined;

function matchesRelease(base64: string): boolean {
  return createHash("sha256").update(base64, "base64").digest("hex") === SHA256;
}

function files() {
  return (archive ??= getText(ARCHIVE, { base64: true, keep: matchesRelease })
    .catch((error) => {
      archive = undefined;
      throw error;
    })
    .then((base64) => {
      if (!matchesRelease(base64)) throw new Error("Unexpected IMAS archive SHA-256");
      return zipEntries(base64);
    }));
}

export const source: Source = {
  metadata,
  async stations() {
    const stations: ArchiveStation[] = [];
    for (const [file, stream] of await files()) {
      const id = /^([A-Z_]+)_aest_ahd\.csv$/.exec(file)?.[1];
      if (!id) throw new Error(`Unexpected IMAS archive entry: ${file}`);
      stations.push(listStation(id, await new Response(stream()).text()));
    }
    return stations;
  },
  recordSpan(station) {
    const { record_start, record_end } = station as Partial<ArchiveStation>;
    return { first: record_start ?? null, last: record_end ?? null };
  },
  async observations(station, start, end) {
    if (station.datum !== DATUM)
      throw new Error(`IMAS levels are in ${DATUM}, got ${station.datum}`);
    const { first, last } = source.recordSpan!(station);
    if (
      (first && Date.parse(first) >= end.getTime()) ||
      (last && Date.parse(last) < start.getTime())
    )
      return [];
    const stream = (await files()).get(`${station.source_id}_aest_ahd.csv`);
    if (!stream) throw new Error(`Missing IMAS archive station ${station.source_id}`);
    return parseLevels(await new Response(stream()).text(), start, end);
  },
};
