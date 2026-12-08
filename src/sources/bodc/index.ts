import { utcDay } from "../../errata.ts";
import { yearOf } from "../schedule.ts";
import { getJson, HttpError } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
} from "../../schema.ts";

/**
 * BODC's processed, quality-controlled 15-minute levels from the UK National
 * Tide Gauge Network, from its ERDDAP, in meters above Admiralty Chart Datum.
 * See README.md. BODC's processed data page has the whole record, from 1915,
 * but only to a registered, logged-in user, as are its near-real-time files,
 * and it sells the last month's; ERDDAP's datasets are open and start in 2022.
 */
const ERDDAP = "https://erddap.bodc.ac.uk/erddap/tabledap";

export const metadata: SourceMetadata = {
  id: "bodc",
  name: "British Oceanographic Data Centre, UK National Tide Gauge Network",
  url: "https://www.bodc.ac.uk/data/hosted_data_systems/sea_level/uk_tide_gauge_network/",
  // Each dataset's `license` attribute, which BODC confirmed in writing for the
  // network's processed data (ticket BODCREQ-11479, on openwatersio/stillwell#80),
  // allowing republishing under CC BY 4.0. BODC's site-wide copyright page is
  // stricter, but its processed data page names no licence.
  license: {
    id: "OGL-UK-3.0",
    name: "Open Government Licence v3.0",
    url: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    commercial_use: true,
    redistribution: true,
  },
  // The Environment Agency is each dataset's `creator_name`.
  attribution:
    "British Oceanographic Data Centre, as part of the function of the National Tidal and Sea Level Facility; Environment Agency",
  // BODC's published enquiries address. The datasets also name tgi@noc.ac.uk as
  // publisher and the EA's enquiries address as creator.
  contact: { email: "enquiries@bodc.ac.uk" },
  chart_datum: "CD",
  // Admiralty Chart Datum.
  datum_aliases: { CD: "ACD" },
  // BODC processes each month weeks to months after it ends.
  hourly: false,
  // BODC sends no preliminary values, but it adds months late, fills gaps and
  // reflags months it has published, so the monthly refetch reads the last
  // three years again (`schedule`).
  finalizes: true,
};

/** Admiralty Chart Datum, which BODC's levels are measured from. */
const DATUM = "CD";

/**
 * Chart datum's height relative to ordnance datum (Newlyn, or the local one
 * where the network uses it), in meters, by BODC's port code, from NTSLF's
 * table (https://ntslf.org/tides/datum). README.md says how the EA's readings
 * compare with it. Harwich and Portbury aren't in the table.
 */
const CD_TO_OD: Record<string, number> = {
  ABE: -2.25,
  BAN: -2.01,
  BAR: -2.44,
  BOU: -1.4,
  CRO: -2.75,
  DEV: -3.22,
  DOV: -3.67,
  FIS: -2.44,
  HEY: -4.9,
  HIN: -5.9,
  HOL: -3.05,
  ILF: -4.8,
  IMM: -3.9,
  IOM: -2.75,
  JER: -5.88,
  KIN: -2.5,
  LEI: -2.9,
  LER: -1.22,
  LIV: -4.93,
  LLA: -3.85,
  LOW: -1.5,
  MHA: -3.71,
  MIL: -1.62,
  MUM: -5.0,
  NEW: -3.05,
  NHA: -3.52,
  NPO: -5.81,
  NSH: -2.6,
  POR: -1.8,
  PRU: -1.24,
  PTM: -2.73,
  SHE: -2.9,
  STM: -2.91,
  STO: -2.71,
  TOB: -2.39,
  ULL: -2.75,
  WEY: -0.93,
  WHI: -3.0,
  WIC: -1.71,
  WOR: -4.2,
};

/** Gauges outside Great Britain and Northern Ireland. */
const COUNTRY: Record<string, string> = { JER: "JE", IOM: "IM" };

/**
 * The channel BODC's processed series is at most gauges. Each dataset holds
 * every sensor's channel and marks none as the processed one, so the channel is
 * the one that matches GESLA's copy of BODC's processed files, and where that
 * copy says nothing, the one BODC's site history of the gauge names (README.md).
 * `CHANNELS` names the gauges that differ, and the canary compares each
 * gauge's latest year with its site history (history.ts).
 */
const LEVEL = "ASLVBG02";

/** A channel and the first UTC day it's read from; the first of a list has none. */
interface Period {
  since?: string;
  channel: string;
}

/** `LEVEL`, then `channel` from the day BODC's processed series moved to it. */
const movedTo = (channel: string, since = "2025-09-01"): Period[] => [
  { channel: LEVEL },
  { since, channel },
];

/**
 * Gauges whose processed series isn't `LEVEL` throughout, by port code, each
 * channel in order (erratum `bodc-erddap-channels`). A channel is read until
 * the next one's first day. Hinkley Point's two channels never both hold values
 * in a month, so each is read over the months it has.
 */
export const CHANNELS: Record<string, Period[]> = {
  BAR: movedTo("ASLVRADR"),
  BOU: movedTo("ASLVRADR"),
  CRO: movedTo("ASLVRADR"),
  FIS: movedTo("ASLVRADR"),
  HAR: movedTo("ASLVRADR"),
  HIN: [
    { channel: "ASLVTD01" },
    { since: "2023-01-01", channel: "ASLVRADR" },
    { since: "2025-01-01", channel: "ASLVTD01" },
    { since: "2025-07-01", channel: "ASLVRADR" },
  ],
  HOL: movedTo("ASLVBG01"),
  IMM: movedTo("ASLVRADR"),
  KIN: movedTo("ASLVRADR"),
  LEI: [{ channel: "ASLVBG01" }, { since: "2025-09-01", channel: LEVEL }],
  NPO: movedTo("ASLVRADR"),
  PTB: movedTo("ASLVRADR"),
  SHE: movedTo("ASLVBG01"),
  TOB: movedTo("ASLVBG01"),
  ULL: movedTo("ASLVRADR", "2026-05-01"),
  WEY: movedTo("ASLVBG01"),
};

/** A gauge's channels in order, by port code in either case. */
const periodsOf = (code: string): Period[] => CHANNELS[code.toUpperCase()] ?? [{ channel: LEVEL }];

/** The channels the adapter reads a gauge's values from in a UTC year, sorted. */
export const channelsIn = (code: string, year: number): string[] =>
  [
    ...new Set([...channels(code, Date.UTC(year, 0), Date.UTC(year + 1, 0))].map(([, , c]) => c)),
  ].sort();

/** [from, to) split where a gauge's processed channel changes, each piece with its channel. */
function* channels(code: string, from: number, to: number): Generator<[number, number, string]> {
  const periods = periodsOf(code);
  for (const [i, { channel }] of periods.entries()) {
    const next = periods[i + 1]?.since;
    const since = periods[i]!.since;
    const a = Math.max(from, since ? utcDay(since) : -Infinity);
    const b = Math.min(to, next ? utcDay(next) : Infinity);
    if (a < b) yield [a, b, channel];
  }
}

type Cell = string | number | null;
type Row = Record<string, Cell>;

interface Table {
  table: { columnNames: string[]; rows: Cell[][] };
}

function rowsOf(body: Table): Row[] {
  const { columnNames, rows } = body.table;
  return rows.map((r) => Object.fromEntries(columnNames.map((c, i) => [c, r[i] ?? null])));
}

/** `<dataset>.json?<variables>&<constraints>`, each part percent-encoded. */
function url(dataset: string, variables: string, constraints: string[] = []): string {
  return `${ERDDAP}/${dataset}.json?${[variables, ...constraints].map(encodeURIComponent).join("&")}`;
}

/** Each gauge's dataset, such as `LER_ukcff_4109_001`, by port code. */
export async function datasets(): Promise<Row[]> {
  const rows = rowsOf(
    await request(
      url("allDatasets", "datasetID,title,minLongitude,minLatitude", ['datasetID=~".*_ukcff_.*"']),
    ),
  );
  // An empty list is a broken response; taken at its word, it would retire every station.
  if (!rows.length)
    throw new Error("BODC's ERDDAP listed no UK National Tide Gauge Network datasets");
  return rows;
}

let byCode: Promise<Map<string, string>> | undefined;

/** The dataset of a port code, looked up once a run, since `stations.parquet` doesn't keep it. */
async function datasetOf(code: string): Promise<string> {
  // A failed lookup isn't kept, so the next station asks again.
  byCode ??= datasets()
    .then(byPort)
    .catch((error: unknown) => {
      byCode = undefined;
      throw error;
    });
  const dataset = (await byCode).get(code.toUpperCase());
  if (!dataset) throw new Error(`BODC's ERDDAP has no dataset for ${code}`);
  return dataset;
}

/** Datasets by port code, refusing two for one code, since which is the gauge's isn't known. */
function byPort(rows: Row[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    const dataset = String(r.datasetID);
    const code = dataset.split("_")[0]!;
    const other = out.get(code);
    if (other)
      throw new Error(`BODC's ERDDAP has two datasets for ${code}: ${other} and ${dataset}`);
    out.set(code, dataset);
  }
  return out;
}

export async function stations(): Promise<ListedStation[]> {
  const rows = await datasets();
  byPort(rows);
  return rows
    .map((r) => {
      const dataset = String(r.datasetID);
      const code = dataset.split("_")[0]!;
      const od = CD_TO_OD[code];
      return {
        ...stationDefaults(metadata),
        id: `${metadata.id}/${code.toLowerCase()}`,
        source_id: code.toLowerCase(),
        name: String(r.title).replace(/^.*tide gauge station /, ""),
        // Immingham's and Newhaven's are -999, and Workington's is in Cornwall:
        // erratum `bodc-erddap-positions`, corrected in POSITIONS.
        lat: Number(r.minLatitude),
        lon: Number(r.minLongitude),
        country_code: COUNTRY[code] ?? "GB",
        kind: "coastal" as const,
        interval_s: 900,
        datum: DATUM,
        datums: (od === undefined ? {} : { AOD: od }) as Record<string, number>,
        products: ["levels" as const],
        first: null,
        last: null,
        tide_station: null,
        same_as: [],
        // Every gauge still runs; BODC's months only arrive late.
        status: "active" as const,
        live: false,
        min_interval_s: null,
        source_url: `${ERDDAP}/${dataset}.html`,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Levels over [start, end) in meters above chart datum, a request per calendar
 * year and processed channel. `code` is the station's `source_id`.
 */
export async function levels(
  code: string,
  start: Date,
  end: Date,
  datum = DATUM,
): Promise<Observation[]> {
  if (datum !== DATUM) throw new Error(`BODC ${code} is measured from ${DATUM}, not ${datum}`);
  const dataset = await datasetOf(code);
  const out: Observation[] = [];
  for (const [y, z] of years(start.getTime(), end.getTime())) {
    for (const [a, b, channel] of channels(code, y, z)) {
      const rows = rowsOf(
        await request(
          // Every time that rounds to a minute in the piece, so a value stamped just off an edge comes with it.
          url(dataset, `time,${channel},F${channel}`, [
            `time>=${new Date(a - 30_000).toISOString()}`,
            `time<${new Date(Math.ceil(b / 60_000) * 60_000 - 30_000).toISOString()}`,
          ]),
        ),
      );
      for (const r of rows) {
        let flag = flagOf(r[`F${channel}`]);
        const level = r[channel];
        if (typeof level !== "number" || flag === null) continue;
        // An improbable 0 or -1 mm stands in for no reading, at some gauges for years (see README.md).
        if (qualifier(r[`F${channel}`]) === "M" && Math.abs(level) <= 0.001) flag = Flag.bad;
        // Times come a few milliseconds off the quarter hour: erratum `bodc-erddap-times`.
        const time = Math.round(Date.parse(String(r.time)) / 60_000) * 60_000;
        if (time >= a && time < b) out.push({ time, level, flag });
      }
    }
  }
  return out;
}

/**
 * BODC's qualifier, quoted as `'M'`: blank is good, `M` improbable, `N` null
 * and `T` interpolated. Any other letter is taken as suspect.
 */
export function flagOf(raw: Cell): Flag | null {
  const f = qualifier(raw);
  if (f === "") return Flag.good;
  if (f === "N") return null;
  if (f === "T") return Flag.interpolated;
  return Flag.suspect;
}

/** BODC's qualifier without its quotes. */
function qualifier(raw: Cell): string {
  return String(raw ?? "")
    .replace(/'/g, "")
    .trim();
}

/** [from, to) split at UTC calendar years. */
function* years(from: number, to: number): Generator<[number, number]> {
  for (let t = from; t < to;) {
    const next = Date.UTC(new Date(t).getUTCFullYear() + 1, 0, 1);
    yield [t, Math.min(next, to)];
    t = next;
  }
}

/** BODC's ERDDAP publishes no limit; requests start a second apart. */
export const pacing = { requestMs: 1000 };
let nextSlot = 0;

export async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + pacing.requestMs;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/**
 * ERDDAP answers a query with no rows with 404 and says so in the body; any
 * other 404 fails. Never cached: BODC adds months to a year, and fills gaps, late.
 */
async function request(href: string): Promise<Table> {
  try {
    return await getJson<Table>(href, { fresh: true, pace });
  } catch (error) {
    if (error instanceof HttpError && /produced no matching results/.test(error.body))
      return { table: { columnNames: [], rows: [] } };
    throw error;
  }
}

/** Forget the dataset lookup, for tests that serve another list. */
export function reset(): void {
  byCode = undefined;
}

export const source: Source = {
  // Gauges whose zero moved with no change of datum marked, found from their
  // values (docs/stations.md, "Unreported zero moves").
  overrides: {
    splits: {
      "bodc/ull": [
        {
          since: "2022-04-14",
          note: "The sensor on the raised zero fails (erratum `bodc-ullapool-2017-zero`).",
        },
      ],
    },
    epochs: {
      "bodc/ull start": {
        to_current: -0.14,
        note: "CMEMS's record of the gauge, equal to BODC's in April 2022, reads about 0.14 m high against four neighbors then.",
      },
    },
  },
  metadata,
  // Months arrive late and in batches, and BODC fills gaps and reflags months it has published, and nothing
  // else fetches them, so every station's last three years are read again, finished ones included.
  schedule: {
    refetch: (today) => [["all", `${yearOf(today) - 2}`, `${yearOf(today) + 1}`, "--refetch"]],
  },
  stations,
  observations: (s, start, end) => levels(s.source_id, start, end, s.datum),
};
