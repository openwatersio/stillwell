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
const HEADERS = {
  /**
   * SEPA asks a caller with no key for a unique value here, and counts its daily credits by the host of a URL, so one on
   * a shared host shares them: https://timeseriesdoc.sepa.org.uk/api-documentation/register-for-an-api-access-key/
   */
  referer: "https://stillwell.openwaters.io/",
  /** SEPA labels a compressed refusal with an empty encoding beside `gzip`, which fetch leaves compressed. */
  "accept-encoding": "identity",
};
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
  // SEPA checks its recent months by hand and replaces the unchecked values and codes.
  finalizes: true,
  // No gauge but Rothesay (`overrides`) shows a step at the date SEPA gives its zero.
  archive: "current",
};

/** A station with the series its levels are read from. */
export type SepaStation = ListedStation & {
  /** The first time SEPA's catalogue gives for that series. */
  series_from: string;
};

/** The error for a request SEPA refused with `body`. */
function refusal(message: string, body: string): Error {
  const text = `${message}: ${body.slice(0, 300)}`;
  // The credits last a day, so every later request of the run would be refused too.
  return /credit/i.test(body) ? new Blocked(text) : new Error(text);
}

/** The JSON answer to a KiWIS request, which is an object, and not a list, when SEPA refuses it. */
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
    text = await getText(`${API}?${query}`, { ...options, headers: HEADERS });
  } catch (error) {
    if (!(error instanceof HttpError) || !error.body) throw error;
    throw refusal(error.message, error.body);
  }
  // SEPA words some refusals in XML, whatever the format asked for.
  if (text.trimStart().startsWith("<")) throw refusal("SEPA's answer isn't JSON", text);
  const answer: unknown = JSON.parse(text);
  if (!Array.isArray(answer)) throw refusal("SEPA's answer isn't a list", text);
  return answer as T;
}

/** The time SEPA's `stamp` gives, or NaN where it isn't in its form or names no real time. */
function timeOf(stamp: string): number {
  const time = Date.parse(stamp);
  return Number.isFinite(time) && new Date(time).toISOString() === stamp ? time : NaN;
}

const FIELDS = [
  "station_no",
  "station_name",
  "station_latitude",
  "station_longitude",
  "stationparameter_no",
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
function parseSeries([header = [], ...rows]: string[][]): Series[] {
  const missing = FIELDS.filter((f) => !header.includes(f));
  if (missing.length) throw new Error(`SEPA's series list has no ${missing.join(", ")}`);
  if (new Set(header).size !== header.length)
    throw new Error(`SEPA's series list repeats a column: ${header.join(", ")}`);
  return rows.map((row) => {
    const series = Object.fromEntries(FIELDS.map((f) => [f, row[header.indexOf(f)]])) as Series;
    // `stations` picks the gauges by these, so a row without one would drop its gauge unseen.
    if (
      row.length !== header.length ||
      !series.station_no ||
      !series.stationparameter_no ||
      !series.ts_shortname
    )
      throw new Error(`SEPA's series list has an incomplete row: ${JSON.stringify(row)}`);
    return series;
  });
}

/**
 * Heights above Ordnance Datum taken as given though SEPA states them as 0 or with no unit, since the levels were found
 * to agree with them. Either can also be a field nobody filled in (question `sepa-gauge-datum-zero`), so one at another
 * gauge, or another height at one of these, is left out.
 */
const CHECKED_ZEROS: Record<string, number> = {
  "133137": -1.374, // Girvan
  "14914": -2.9, // Newport
  "492364": 0, // Cromarty
  "494728": 0, // Kingairloch
  "503411": 0, // Kingston, by its high waters alone, since it dries
  "511674": 0, // Eriskay
  "511675": 0, // Berneray
  "536544": 0, // Stromness
  "536545": 0, // Kirkwall
};

/** Heights SEPA gives for a gauge's zero that its levels contradict (erratum `sepa-gauge-datum-heights`), by station number. */
export const WRONG_ZEROS = { "336675": -3.19, "116037": -1.777 };

/** The offset to Ordnance Datum from the height SEPA gives a gauge's zero. One it states and we refuse clears the stored one. */
function datumsOf({
  station_no,
  station_gauge_datum: value,
  station_gauge_datum_unit: unit,
}: Series): Pick<ListedStation, "datums" | "no_datums"> {
  const height = value.trim() === "" ? NaN : Number(value);
  if (!Number.isFinite(height)) return { datums: {} };
  const wrong = (WRONG_ZEROS as Record<string, number>)[station_no] === height;
  const blank = unit === "" || unit === "---";
  const taken =
    CHECKED_ZEROS[station_no] === height
      ? blank || unit === "AOD"
      : unit === "AOD" && height !== 0 && !wrong;
  return taken ? { datums: { AOD: height } } : { datums: {}, no_datums: true };
}

/** SEPA gives the date of a gauge's zero in milliseconds. */
function referenceOf({ station_gauge_datum_from: ms }: Series): ListedStation["reference"] {
  const date = new Date(/^-?\d+$/.test(ms) ? Number(ms) : NaN);
  if (Number.isNaN(date.getTime())) return null;
  const id = date.toISOString().replace(".000Z", "Z");
  return { id, since: id.slice(0, 10) };
}

/** Gauges inside a river's estuary: Renfrew on the Clyde, and Newport on the Firth of Tay. */
const ESTUARY = new Set(["133138", "14914"]);

/**
 * When SEPA's own checks start at the gauges with levels of 1997 to 2014 that it brought from an earlier database and
 * still codes unchecked (200), inferred from that code, which none of them has since. Nothing shows a start at another.
 */
const QC_START = "2015-01-01T00:00:00Z";
const IMPORTED = new Set([
  "116009", // Buckie
  "116037", // Tarbert
  "133137", // Girvan
  "133138", // Renfrew
  "133139", // Rothesay
  "14914", // Newport
  "234187", // Corpach
  "336675", // Arbroath
  "341339", // Musselburgh
  "494728", // Kingairloch
]);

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
          "station_no,station_name,station_latitude,station_longitude,stationparameter_no,ts_shortname,ts_unitsymbol,ts_spacing,coverage,ca_sta",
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
    const [first, last] = [timeOf(s.from), timeOf(s.to)];
    if (Number.isNaN(first) || Number.isNaN(last))
      throw new Error(`${id}'s series runs from ${s.from || "no date"} to ${s.to || "no date"}`);
    const live = last >= Date.now() - YEAR_MS;
    const imported = IMPORTED.has(s.station_no);
    return {
      ...stationDefaults(metadata),
      id,
      source_id: s.station_no,
      name: s.station_name.replace(/\s*(Tide Gauge|Tidal)$/, ""),
      lat: lat!,
      lon: lon!,
      country_code: "GB",
      // SEPA defines the parameter as the height of the sea.
      kind: ESTUARY.has(s.station_no) ? "estuary" : "coastal",
      interval_s: INTERVAL_S,
      datum: DATUM,
      ...datumsOf(s),
      reference: referenceOf(s),
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: [],
      status: live ? "active" : "inactive",
      live,
      source_qc_start: imported ? QC_START : null,
      source_qc_start_inferred: imported ? true : null,
      min_interval_s: 3600,
      source_url: null,
      series_from: s.from,
    };
  });
  return listed.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** One series of a reply to `getTimeseriesValues`, with the fields `VALUES` asks for. */
interface Reply {
  station_no: string;
  ts_shortname: string;
  rows: string;
  /** Times, values and quality codes. */
  data: [string, number | null, number][];
}

/** What every reply must say of its series. */
const IS: Record<string, string> = {
  stationparameter_no: PARAMETER,
  ts_unitsymbol: UNIT,
  ts_spacing: SPACING,
  timezone: "UTC",
  columns: "Timestamp,Value,Quality Code",
};

const VALUES = {
  request: "getTimeseriesValues",
  metadata: "true",
  md_returnfields: "ts_shortname,ts_unitsymbol,station_no,stationparameter_no,timezone,ts_spacing",
  returnfields: "Timestamp,Value,Quality Code",
  timezone: "UTC",
  // SEPA then gives every quarter hour of the span asked for, with no value where it holds none, so a stretch left out
  // shows: https://timeseriesdoc.sepa.org.uk/api-documentation/api-function-reference/optioned-return-fields/
  gapdetection: "fillrange",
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

/** `station`'s one reply for the series `name`. */
function replyOf({ id, source_id }: Station, replies: Reply[], name: string): Reply {
  const found = replies.filter((r) => r.station_no === source_id && r.ts_shortname === name);
  if (found.length !== 1)
    throw new Error(`SEPA sent ${found.length || "no"} replies for ${id}'s ${name}`);
  const { rows, data } = found[0]!;
  if (Number(rows) !== data.length)
    throw new Error(`SEPA's ${id} ${name} reply holds ${data.length} of ${rows} rows`);
  return found[0]!;
}

/** The first and last quarter hours in [start, end], which a request asks for and its reply must hold each of. */
const quarters = (start: number, end: number) => {
  const step = INTERVAL_S * 1000;
  return { from: Math.ceil(start / step) * step, to: Math.floor(end / step) * step };
};
type Span = ReturnType<typeof quarters>;

/** `station`'s levels before `end`, from the reply to a request for `span`. */
function read(station: Station, replies: Reply[], { from, to }: Span, end: number): Observation[] {
  const { id } = station;
  const reply = replyOf(station, replies, SERIES);
  const given = reply as unknown as Record<string, unknown>;
  const wrong = Object.entries(IS).find(([field, value]) => given[field] !== value);
  if (wrong)
    throw new Error(`SEPA's ${id} reply gives ${wrong[0]} ${given[wrong[0]]}, not ${wrong[1]}`);
  const step = INTERVAL_S * 1000;
  const slots = (to - from) / step + 1;
  if (reply.data.length !== slots)
    throw new Error(`SEPA's ${id} reply holds ${reply.data.length} of ${slots} quarter hours`);
  const out: Observation[] = [];
  for (const [i, [stamp, level, code]] of reply.data.entries()) {
    const time = from + i * step;
    const due = new Date(time).toISOString();
    if (stamp !== due) throw new Error(`SEPA's ${id} reply gives ${stamp} in place of ${due}`);
    if (level !== null && !Number.isFinite(level))
      throw new Error(`${id}'s level at ${stamp} isn't a number: ${level}`);
    // SEPA's `to` is inclusive.
    if (level !== null && time < end) out.push({ time, level, flag: FLAGS[code] ?? Flag.suspect });
  }
  return out;
}

/** Throws when `levels` has none on a day within `span` that SEPA gives a mean for: it holds levels it left out. */
function refuseMissingDays(
  station: Station,
  replies: Reply[],
  levels: Observation[],
  { from, to }: Span,
): void {
  const held = new Set(levels.map(({ time }) => Math.floor((time - DAY_START_MS) / DAY_MS)));
  for (const [stamp, mean] of replyOf(station, replies, DAILY).data) {
    const start = timeOf(stamp);
    const day = (start - DAY_START_MS) / DAY_MS;
    if (!Number.isInteger(day)) throw new Error(`${station.id} has a daily mean at ${stamp}`);
    if (mean !== null && start >= from && start + DAY_MS <= to && !held.has(day))
      throw new Error(
        `SEPA's ${station.id} reply has no level on the day from ${stamp}, which has a mean`,
      );
  }
}

function refuseDatum(station: Station): void {
  if (station.datum !== DATUM)
    throw new Error(`${station.id} is on ${DATUM}, asked in ${station.datum}`);
}

async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  refuseDatum(station);
  const { source_id, series_from } = station as SepaStation;
  // A request costs credits by the time it spans, whether SEPA holds values there or not.
  const span = quarters(
    Math.max(start.getTime(), Date.parse(series_from)),
    Math.min(end.getTime(), Date.now()),
  );
  if (span.from >= span.to) return [];
  const levels = (replies: Reply[]) => {
    const rows = read(station, replies, span, end.getTime());
    refuseMissingDays(station, replies, rows, span);
    return rows;
  };
  const replies = await ask<Reply[]>(
    {
      ...VALUES,
      ts_path: [SERIES, DAILY].map((name) => `1/${source_id}/${PARAMETER}/${name}`).join(","),
      from: isoSecond(span.from),
      to: isoSecond(span.to),
    },
    {
      fresh: end.getUTCFullYear() >= new Date().getUTCFullYear() - REFETCH_YEARS,
      // A refusal or a short reply kept would fail every retry.
      keep: (text) => {
        try {
          levels(JSON.parse(text) as Reply[]);
          return true;
        } catch {
          return false;
        }
      },
    },
  );
  return levels(replies);
}

async function recent(
  stations: Station[],
  start: Date,
  end: Date,
): Promise<Map<string, Observation[] | Error>> {
  const out = new Map<string, Observation[] | Error>();
  if (!stations.length) return out;
  const span = quarters(start.getTime(), end.getTime());
  const replies = await ask<Reply[]>(
    {
      ...VALUES,
      // By path, since a series' ID can change, and KiWIS refuses a whole request for one ID it no longer has.
      ts_path: `1/*/${PARAMETER}/${SERIES}`,
      from: isoSecond(span.from),
      to: isoSecond(span.to),
    },
    { fresh: true },
  );
  for (const station of stations) {
    try {
      refuseDatum(station);
      out.set(station.id, read(station, replies, span, end.getTime()));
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

export const source: Source = { metadata, overrides, stations, observations, recent };
