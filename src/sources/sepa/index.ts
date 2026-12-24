import { DatumChanged } from "../../epochs.ts";
import { Blocked, getText, HttpError, type RequestOptions } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Overrides,
  type Source,
  type SourceMetadata,
  type Station,
} from "../../schema.ts";
import { REFETCH_YEARS } from "../schedule.ts";

/** SEPA's time series service, a Kisters KiWIS one. See README.md. */
const API = "https://timeseries.sepa.org.uk/KiWIS/KiWIS";
/**
 * SEPA gives a caller with no key daily credits of its own by the value of this header, which it asks
 * to identify the caller: https://timeseriesdoc.sepa.org.uk/api-documentation/register-for-an-api-access-key/
 */
const REFERER = "https://github.com/openwatersio/stillwell";
/** The tidal level parameter, and the short name of its 15-minute series. */
const PARAMETER = "TL";
const SERIES = "15m.Cmd";
const SPACING = "PT15M";
const INTERVAL_S = 900;
const UNIT = "m";
/** The gauge's own zero, which SEPA's levels are measured from. */
const DATUM = "GZ";
const DAY_MS = 86_400_000;
const YEAR_MS = 365 * DAY_MS;
/** SEPA's daily means, each stamped with the start of its day, 09:00 UTC. */
const DAILY = "HDay.Mean";
const DAY_START_MS = 9 * 3_600_000;

export const metadata: SourceMetadata = {
  id: "sepa",
  name: "Scottish Environment Protection Agency",
  url: "https://timeseriesdoc.sepa.org.uk/",
  license: {
    id: "OGL-UK-3.0",
    name: "Open Government Licence v3.0",
    url: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    commercial_use: true,
    redistribution: true,
  },
  // The licence's own statement, for a provider that words none, with SEPA named as it asks: https://timeseriesdoc.sepa.org.uk/
  attribution:
    "Contains public sector information licensed under the Open Government Licence v3.0. Source: Scottish Environment Protection Agency (SEPA)",
  // The service's feedback page gives this mailbox for issues with its data.
  contact: {
    email: "hydrometry-requests@sepa.org.uk",
    url: "https://timeseriesdoc.sepa.org.uk/feedback/",
  },
  hourly: true,
  // SEPA checks each month by hand and replaces the unchecked values and codes.
  finalizes: true,
  // No gauge but Rothesay (`overrides`) shows a step at the date SEPA gives its zero.
  archive: "current",
};

/** A station with the series its levels are read from. */
export type SepaStation = ListedStation & {
  /** The KiWIS ID of its 15-minute tidal level series. */
  ts_id: string;
  /** The first time SEPA's catalogue gives for that series. */
  series_from: string;
};

/** The JSON answer to a KiWIS request. */
async function ask<T>(params: Record<string, string>, options: RequestOptions): Promise<T> {
  const query = new URLSearchParams({
    service: "kisters",
    type: "queryServices",
    datasource: "0",
    format: "json",
    ...params,
  });
  let text: string;
  try {
    text = await getText(`${API}?${query}`, { ...options, headers: { referer: REFERER } });
  } catch (error) {
    if (!(error instanceof HttpError) || !error.body) throw error;
    const message = `${error.message}: ${error.body.slice(0, 300)}`;
    // The credits last a day, so every later request of the run would be refused too.
    if (/credit/i.test(error.body)) throw new Blocked(message);
    throw new Error(message);
  }
  const answer: unknown = JSON.parse(text);
  if (!Array.isArray(answer)) throw new Error(`SEPA's answer isn't a list: ${text.slice(0, 300)}`);
  return answer as T;
}

const FIELDS = [
  "station_no",
  "station_name",
  "station_latitude",
  "station_longitude",
  "stationparameter_no",
  "ts_id",
  "ts_shortname",
  "ts_unitsymbol",
  "ts_spacing",
  "from",
  "to",
  "station_gauge_datum",
  "station_gauge_datum_unit",
  "station_gauge_datum_from",
] as const;

type Series = Record<(typeof FIELDS)[number], string>;

/** The catalogue's rows as objects, from KiWIS's header row and value rows. */
function parseSeries([header, ...rows]: string[][]): Series[] {
  const missing = FIELDS.filter((f) => !header?.includes(f));
  if (missing.length) throw new Error(`SEPA's series list has no ${missing.join(", ")}`);
  return rows.map(
    (row) => Object.fromEntries(FIELDS.map((f) => [f, row[header!.indexOf(f)] ?? ""])) as Series,
  );
}

/**
 * The gauges whose zero SEPA puts at Ordnance Datum, and whose levels were found to agree. A height of 0 can also be
 * a field nobody filled in (question `sepa-gauge-datum-zero`), so one at any other gauge is left out.
 */
const ZERO_AT_AOD = new Set([
  "492364", // Cromarty
  "494728", // Kingairloch
  "503411", // Kingston, by its high waters alone, since it dries
  "511674", // Eriskay
  "511675", // Berneray
  "536544", // Stromness
  "536545", // Kirkwall
]);

/** The height of a gauge's zero above Ordnance Datum, or none where SEPA doesn't say. */
function datumsOf({
  station_no,
  station_gauge_datum: value,
  station_gauge_datum_unit: unit,
}: Series): Record<string, number> {
  const height = value.trim() === "" ? NaN : Number(value);
  const blank = unit === "" || unit === "---";
  if (!Number.isFinite(height) || (!blank && unit !== "AOD")) return {};
  if (height === 0 && (blank || !ZERO_AT_AOD.has(station_no))) return {};
  return { AOD: height };
}

/** Heights SEPA gives for a gauge's zero that its levels contradict (erratum `sepa-gauge-datum-heights`). */
const WRONG_ZEROS: Record<string, number> = { "336675": -3.19, "116037": -1.777 };

/** SEPA gives the date of a gauge's zero in milliseconds. */
function referenceOf({ station_gauge_datum_from: ms }: Series): ListedStation["reference"] {
  if (!/^-?\d+$/.test(ms)) return null;
  const id = new Date(Number(ms)).toISOString().replace(".000Z", "Z");
  return { id, since: id.slice(0, 10) };
}

/**
 * Every gauge with a tidal level parameter, by its 15-minute series, the finest of the 20 series SEPA
 * derives for each. SEPA's own tide gauge names and its `object_type` each miss some.
 */
async function stations(): Promise<SepaStation[]> {
  const series = parseSeries(
    await ask<string[][]>(
      {
        request: "getTimeseriesList",
        stationparameter_no: PARAMETER,
        ts_shortname: SERIES,
        returnfields:
          "station_no,station_name,station_latitude,station_longitude,stationparameter_no,ts_id,ts_shortname,ts_unitsymbol,ts_spacing,coverage,ca_sta",
        ca_sta_returnfields:
          "station_gauge_datum,station_gauge_datum_unit,station_gauge_datum_from",
      },
      { fresh: true },
    ),
  ).filter((s) => s.stationparameter_no === PARAMETER && s.ts_shortname === SERIES);
  if (!series.length) throw new Error("SEPA lists no 15-minute tidal series");
  const seen = new Set<string>();
  const listed = series.map((s): SepaStation => {
    const id = `${metadata.id}/${s.station_no}`;
    if (seen.has(id)) throw new Error(`SEPA lists two 15-minute tidal series at ${id}`);
    seen.add(id);
    if (s.ts_unitsymbol !== UNIT || s.ts_spacing !== SPACING)
      throw new Error(`${id}'s series is in ${s.ts_unitsymbol} every ${s.ts_spacing}`);
    const [lat, lon] = [s.station_latitude, s.station_longitude].map((v) =>
      v.trim() === "" ? NaN : Number(v),
    );
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`${id} has no position`);
    const [first, last] = [Date.parse(s.from), Date.parse(s.to)];
    if (!Number.isFinite(first) || !Number.isFinite(last) || !s.ts_id)
      throw new Error(`${id}'s series has no ID or dates`);
    const live = last > Date.now() - YEAR_MS;
    const datums = datumsOf(s);
    const wrong = datums.AOD !== undefined && WRONG_ZEROS[s.station_no] === datums.AOD;
    return {
      ...stationDefaults(metadata),
      id,
      source_id: s.station_no,
      name: s.station_name.replace(/\s*(Tide Gauge|Tidal)$/, ""),
      lat: lat!,
      lon: lon!,
      country_code: "GB",
      // SEPA defines the parameter as the height of the sea.
      kind: "coastal",
      interval_s: INTERVAL_S,
      datum: DATUM,
      datums: wrong ? {} : datums,
      ...(wrong && { no_datums: true }),
      reference: referenceOf(s),
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: [],
      status: live ? "active" : "inactive",
      live,
      min_interval_s: 3600,
      source_url: null,
      ts_id: s.ts_id,
      series_from: s.from,
    };
  });
  return listed.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** One series of a reply to `getTimeseriesValues`, with the fields `VALUES` asks for. */
interface Reply {
  ts_id: string;
  station_no: string;
  ts_shortname: string;
  rows: string;
  /** Times, values and quality codes. */
  data: [string, number | null, number][];
}

/** What every reply must say of its series. */
const IS: Record<string, string> = {
  stationparameter_no: PARAMETER,
  ts_shortname: SERIES,
  ts_unitsymbol: UNIT,
  ts_spacing: SPACING,
  timezone: "UTC",
  columns: "Timestamp,Value,Quality Code",
};

const VALUES = {
  request: "getTimeseriesValues",
  metadata: "true",
  md_returnfields:
    "ts_id,ts_shortname,ts_unitsymbol,station_no,stationparameter_no,timezone,ts_spacing",
  returnfields: "Timestamp,Value,Quality Code",
  timezone: "UTC",
};

const isoSecond = (time: number) => new Date(time).toISOString().replace(".000Z", "Z");

/**
 * SEPA's quality codes: https://timeseriesdoc.sepa.org.uk/api-documentation/before-you-start/how-data-validity-may-change/
 */
const FLAGS: Record<number, Flag> = {
  50: Flag.good,
  100: Flag.interpolated, // estimated
  140: Flag.preliminary, // provisional
  150: Flag.suspect,
  200: Flag.preliminary, // unchecked, imported from SEPA's earlier database
  254: Flag.preliminary, // unchecked
};

function refuseCut(id: string, { rows, data }: Reply): void {
  if (Number(rows) !== data.length)
    throw new Error(`SEPA's ${id} reply holds ${data.length} of ${rows} rows`);
}

/**
 * Throws when `levels` has none on a day within [start, end) that SEPA gives a mean for. A reply's count of rows is of
 * those it sent, so it can't show a stretch SEPA left out, and a stored month would be replaced by what came.
 */
function refuseMissingDays(
  { id, source_id }: Station,
  replies: Reply[],
  levels: Observation[],
  start: number,
  end: number,
): void {
  const daily = replies.find((r) => r.station_no === source_id && r.ts_shortname === DAILY);
  if (!daily) throw new Error(`SEPA sent no daily means for ${id}`);
  refuseCut(id, daily);
  const held = new Set(levels.map(({ time }) => Math.floor((time - DAY_START_MS) / DAY_MS)));
  for (const [stamp, mean] of daily.data) {
    const from = Date.parse(stamp);
    const day = (from - DAY_START_MS) / DAY_MS;
    if (!Number.isInteger(day)) throw new Error(`${id} has a daily mean at ${stamp}`);
    if (mean !== null && from >= start && from + DAY_MS <= end && !held.has(day))
      throw new Error(`SEPA's ${id} reply has no level on the day from ${stamp}, which has a mean`);
  }
}

/** `station`'s levels over [start, end) from the reply that holds its series. */
function read(station: Station, replies: Reply[], start: Date, end: Date): Observation[] {
  const { id, source_id, ts_id } = station as SepaStation;
  const reply =
    replies.find((r) => r.ts_id === ts_id) ??
    replies.find((r) => r.station_no === source_id && r.ts_shortname === SERIES);
  if (!reply) throw new Error(`SEPA sent no reply for ${id}`);
  const wrong = Object.entries({ ...IS, station_no: source_id }).find(
    ([field, value]) => (reply as unknown as Record<string, unknown>)[field] !== value,
  );
  if (wrong)
    throw new Error(
      `SEPA's ${id} reply gives ${wrong[0]} ${(reply as unknown as Record<string, unknown>)[wrong[0]]}, not ${wrong[1]}`,
    );
  if (reply.ts_id !== ts_id)
    throw new DatumChanged(
      `${id} is now ${reissued(ts_id, reply.ts_id)}; run ingest stations`,
      DATUM,
    );
  refuseCut(id, reply);
  const out: Observation[] = [];
  for (const [stamp, level, code] of reply.data) {
    const time = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp) ? Date.parse(stamp) : NaN;
    if (Number.isNaN(time)) throw new Error(`${id} has a level at ${stamp}`);
    if (level !== null && !Number.isFinite(level))
      throw new Error(`${id}'s level at ${stamp} isn't a number: ${level}`);
    // `to` is inclusive.
    if (level === null || time < start.getTime() || time >= end.getTime()) continue;
    out.push({ time, level, flag: FLAGS[code] ?? Flag.suspect });
  }
  return out;
}

const reissued = (was: string, is: string) => `SEPA's series ${is}, not ${was}`;

function refuseDatum(station: Station): void {
  if (station.datum !== DATUM)
    throw new Error(`${station.id} is on ${DATUM}, asked in ${station.datum}`);
}

async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  refuseDatum(station);
  const { source_id, series_from } = station as SepaStation;
  // A request costs credits by the time it spans, whether SEPA holds values there or not.
  const from = Math.max(start.getTime(), Date.parse(series_from));
  const to = Math.min(end.getTime(), Math.floor(Date.now() / 1000) * 1000);
  if (from >= to) return [];
  const replies = await ask<Reply[]>(
    {
      ...VALUES,
      ts_path: [SERIES, DAILY].map((name) => `1/${source_id}/${PARAMETER}/${name}`).join(","),
      from: isoSecond(from),
      to: isoSecond(to),
    },
    { fresh: end.getUTCFullYear() >= new Date().getUTCFullYear() - REFETCH_YEARS },
  );
  const levels = read(station, replies, start, end);
  refuseMissingDays(station, replies, levels, from, to);
  return levels;
}

async function recent(
  stations: Station[],
  start: Date,
  end: Date,
): Promise<Map<string, Observation[] | Error>> {
  const out = new Map<string, Observation[] | Error>();
  if (!stations.length) return out;
  const replies = await ask<Reply[]>(
    {
      ...VALUES,
      // By path, since KiWIS refuses a whole request for one ID it no longer has.
      ts_path: `1/*/${PARAMETER}/${SERIES}`,
      from: isoSecond(start.getTime()),
      to: isoSecond(end.getTime()),
    },
    { fresh: true },
  );
  for (const station of stations) {
    try {
      refuseDatum(station);
      out.set(station.id, read(station, replies, start, end));
    } catch (error) {
      out.set(station.id, error as Error);
    }
  }
  return out;
}

export const overrides: Overrides = {
  splits: {
    "sepa/133139": [
      {
        since: "2016-06-08T10:45:00Z",
        new_offsets: true,
        note: "Rothesay's zero, as SEPA dates it, inside a gap in its levels (erratum `sepa-rothesay-zero`).",
      },
    ],
  },
};

export const source: Source = {
  metadata,
  overrides,
  stations,
  observations,
  recent,
  seriesChanged: (committed, listed) => {
    const [was, is] = [(committed as SepaStation).ts_id, (listed as SepaStation).ts_id];
    return was && is && was !== is ? reissued(was, is) : null;
  },
};
