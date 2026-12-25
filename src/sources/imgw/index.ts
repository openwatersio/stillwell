import { DatumChanged } from "../../epochs.ts";
import { getJson, getText } from "../../http.ts";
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
import { zipEntries } from "../pegelonline/index.ts";
import { firstOfMonth, unsettledFrom } from "../schedule.ts";

/**
 * Water levels at Poland's Baltic coast and lagoon gauges, from the Institute
 * of Meteorology and Water Management (IMGW-PIB): the latest reading from its
 * API and 10-minute history from its monthly telemetry archive. See README.md.
 */
const API = "https://danepubliczne.imgw.pl/api/data/hydro";
const ARCHIVE = "https://danepubliczne.imgw.pl/pl/datastore/getfiledown/Arch/Telemetria/Hydro";

export const metadata: SourceMetadata = {
  id: "imgw",
  name: "Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy (IMGW-PIB)",
  url: "https://danepubliczne.imgw.pl/",
  license: {
    id: "LicenseRef-IMGW-PIB",
    name: "Regulamin udostępniania danych IMGW-PIB",
    url: "https://danepubliczne.imgw.pl/apiinfo",
    // The terms (§ 5) open high-value data to any use, and Regulation (EU) 2023/138 counts environmental information as that.
    commercial_use: true,
    redistribution: true,
  },
  attribution:
    "Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.",
  // Year and fit files carry the credit only beside `terms` that are a `prominent_notice`.
  terms:
    "Anyone who uses these levels must name IMGW-PIB as their source and say that its data has been processed, in the two Polish sentences of the credit.",
  prominent_notice: true,
  // The terms (`license.url`) take complaints about the service at this address.
  contact: { email: "reklamacje@imgw.pl" },
  // Each monthly file holds the readings as they were taken, so a moved zero shows in them.
  archive: "previous",
  hourly: true,
  // The archive's description calls its values operational, and marks none final.
  finalizes: false,
  settles_after_months: 12,
  settles_basis: "decided",
  // A month the archive should hold and doesn't is an error, as is any answer that isn't a zip.
  empty_means_none: true,
};

/** IMGW's own gauge zero. IMGW doesn't state the surface its published height is measured from. */
const DATUM = "ZERO";
/** The gauges on the open coast, its gulfs and the Szczecin and Vistula lagoons; README.md gives the rule. */
const GAUGES = new Set([
  "153140010", // Świnoujście
  "153140040", // Trzebież
  "153180120", // Hel
  "154150030", // Kołobrzeg
  "154160110", // Ustka
  "154170100", // Łeba
  "154170330", // Łebsko
  "154180090", // Puck
  "154180100", // Władysławowo
  "154180120", // Gdynia
  "154180280", // Dębki
  "154190030", // Osłonka
  "154190050", // Nowe Batorowo
  "154190070", // Krynica Morska
  "154190090", // Tolkmicko
  "154190130", // Nowa Pasłęka
  "154190180", // Nowy Świat-ujście
  "154190200", // Nowy Świat-zalew
]);

/** Łebsko, the one gauge the API gives no zero. */
const NO_ZERO = "154170330";

const DAY_MS = 86_400_000;
const FIRST_YEAR = 2008;
/** A month's file comes out around the middle of the next month, so one this long over is missing by mistake. */
const PUBLISHED_AFTER_MS = 62 * DAY_MS;
/** A month is cached once it ended this long ago. The workflows keep no cache. */
const CACHE_AFTER_MS = 365 * DAY_MS;
/** A gauge with no level for a year has stopped, as the store's other lists judge it. */
const INACTIVE_AFTER_MS = 366 * DAY_MS;

/** A station as listed, with the height of its zero in meters as IMGW publishes it, null for none. */
export type ImgwStation = ListedStation & { gauge_zero_m: number | null };

interface HydroRow {
  id_stacji: string;
  stacja: string;
  rzeka: string | null;
  lon: string | null;
  lat: string | null;
  rzedna_zerawodowskazu: string | null;
  stan_wody: string | null;
  stan_wody_data_pomiaru: string | null;
}

/** The API's reply by station ID, for the gauges the store takes. */
async function latest(): Promise<Map<string, HydroRow>> {
  const rows = await getJson<HydroRow[]>(API, { fresh: true, timeout: 60 });
  if (!Array.isArray(rows)) throw new Error("IMGW's API didn't answer with a list");
  const found = new Map<string, HydroRow>();
  for (const row of rows) {
    if (!GAUGES.has(row.id_stacji)) continue;
    if (found.has(row.id_stacji)) throw new Error(`IMGW listed ${row.id_stacji} twice`);
    found.set(row.id_stacji, row);
  }
  // Taken at its word, an empty reply would retire every station.
  if (!found.size) throw new Error("IMGW's API listed no stations the store takes");
  return found;
}

/** Bounded, since a longer run of digits can read as Infinity. */
const NUMBER = /^-?\d{1,6}(\.\d{1,6})?$/;

/** A gauge zero's height in meters, or null where IMGW gives none. */
function zeroOf(row: HydroRow): number | null {
  const text = row.rzedna_zerawodowskazu;
  if (text === null) return null;
  if (!NUMBER.test(text)) throw new Error(`IMGW ${row.id_stacji}: "${text}" isn't a gauge zero`);
  return Number(text);
}

const referenceOf = (zero: number) => `gauge zero at ${zero} m`;

/** A coordinate, or null: the API writes 0 where it has none. */
function coordinate(text: string | null, max: number): number | null {
  const value = Number(text ?? "");
  return value && Math.abs(value) <= max ? value : null;
}

/** One gauge's entry from its row, which fails where the row leaves out or garbles any of it. */
function entryOf(id: string, row: HydroRow | undefined, was?: ImgwStation): ImgwStation {
  if (!row) throw new Error("not in the reply");
  const lat = coordinate(row.lat, 90);
  const lon = coordinate(row.lon, 180);
  if (!row.stacja || lat === null || lon === null) throw new Error("no name or position");
  const zero = zeroOf(row);
  // Listed without its zero, a gauge's live levels would go unchecked against it.
  if (zero === null && (was ? (was.gauge_zero_m ?? null) !== null : id !== NO_ZERO))
    throw new Error("no gauge zero");
  const newest = reading(row)?.time;
  const status =
    newest === undefined
      ? (was?.status ?? "inactive")
      : newest > Date.now() - INACTIVE_AFTER_MS
        ? "active"
        : "inactive";
  return {
    ...stationDefaults(metadata),
    id: `imgw/${id}`,
    source_id: id,
    name: row.stacja,
    lat,
    lon,
    country_code: "PL",
    // `Zalew` is a lagoon, which the store has no kind for.
    kind: /^Zalew\b/.test(row.rzeka ?? "") ? null : "coastal",
    interval_s: 600,
    datum: DATUM,
    datums: {},
    reference: zero === null ? null : { id: referenceOf(zero), since: null },
    products: ["levels"],
    first: null,
    last: null,
    tide_station: null,
    same_as: [],
    status,
    live: status === "active",
    // The API brings a new reading about every half hour.
    min_interval_s: 900,
    source_url: `${API}/id/${id}`,
    gauge_zero_m: zero,
  };
}

/** The store's gauges as the API gives them. One without a usable row keeps its entry in `previous`. */
export async function stations(previous: Station[] = []): Promise<ImgwStation[]> {
  const rows = await latest();
  const known = new Map(previous.map((s) => [s.source_id, s as Station as ImgwStation]));
  const out: ImgwStation[] = [];
  const unusable: string[] = [];
  for (const id of GAUGES) {
    const was = known.get(id);
    try {
      out.push(entryOf(id, rows.get(id), was));
    } catch (error) {
      unusable.push(`${id} (${(error as Error).message})`);
      // No datum says this reply didn't confirm the zero, so the epoch isn't marked as seen now.
      if (was) out.push({ ...was, datum: null, reference: null });
    }
  }
  if (unusable.length) {
    const message = `IMGW's API gave no usable entry for ${unusable.join(", ")}`;
    if (!previous.length) throw new Error(message);
    console.warn(`  ${message}; any stored entry is kept`);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** A UTC time from its parts, or null where the calendar or clock has no such time. */
function utc(date: string, time: string): number | null {
  const at = Date.parse(`${date}T${time}Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(`${date}T${time}`) ? at : null;
}

/** 999 marks a value that is missing or wrong, as the archive's description says; some files give it as -999 (`imgw-fill-values`). */
const missing = (cm: number) => Math.abs(cm) === 999;

/** The one level the API holds for a station, or null where it has none. */
function reading(row: HydroRow): Observation | null {
  const { stan_wody: text, stan_wody_data_pomiaru: stamp } = row;
  if (text === null) return null;
  const at = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(stamp ?? "");
  const time = at && utc(at[1]!, at[2]!);
  if (time === null || !NUMBER.test(text))
    throw new Error(`IMGW ${row.id_stacji}: a level of "${text}" at ${stamp} can't be read`);
  if (missing(Number(text))) return null;
  return { time, level: Math.round(Number(text) * 10) / 1000, flag: Flag.preliminary };
}

/**
 * Each station's latest level, where it falls in [start, end). The API holds
 * no other, so readings between two polls come with the month's archive file.
 */
export async function recent(
  stations: Pick<Station, "id" | "source_id">[],
  start: Date,
  end: Date,
): Promise<Map<string, Observation[] | Error>> {
  const out = new Map<string, Observation[] | Error>();
  if (!stations.length) return out;
  const rows = await latest();
  for (const station of stations) {
    try {
      const row = rows.get(station.source_id);
      if (!row) throw new Error(`IMGW's API left out ${station.id}`);
      const { gauge_zero_m: was = null } = station as Partial<ImgwStation>;
      const zero = zeroOf(row);
      if (was !== null && zero === null) throw new Error(`IMGW gives ${station.id} no gauge zero`);
      if (was !== null && zero !== was)
        throw new DatumChanged(
          `IMGW ${station.id}'s gauge zero is at ${zero} m, not ${was} m; run ingest stations`,
          DATUM,
          referenceOf(zero!),
        );
      const value = reading(row);
      const within = value && value.time >= start.getTime() && value.time < end.getTime();
      out.set(station.id, within ? [value] : []);
    } catch (error) {
      out.set(station.id, error as Error);
    }
  }
  return out;
}

/** One station's readings in a month's file: minutes since 1970, and levels in millimeters. */
interface Series {
  time: number[];
  level: number[];
}

/** `154180120;B00020S;2008-01-01 00:00;536,8;` to May 2024, and `…;495.0` since. */
const ROW =
  /^(\d{9});B00020S;(\d{4}-\d\d-\d\d) ([01]\d|2[0-3]):([0-5]\d);(-?\d{1,6})(?:[.,](\d{1,6}))?;?$/;

/**
 * The store's gauges' levels in a month's `B00020S` file. Any row it can't
 * read fails the file. So does a gauge whose rows aren't together, since a
 * file cut short then lacks whole gauges, whose stored month a backfill keeps.
 */
export async function parseRows(
  file: ReadableStream<Uint8Array>,
  month: string,
): Promise<Map<string, Series>> {
  const out = new Map<string, Series>();
  const [year, number] = month.split("-").map(Number) as [number, number];
  const days = new Map<string, number>();
  for (let at = Date.UTC(year, number - 1, 1); at < Date.UTC(year, number, 1); at += DAY_MS)
    days.set(new Date(at).toISOString().slice(0, 10), at / 60_000);
  const lastDay = [...days.keys()].at(-1);
  const gauges = new Set<string>();
  let gauge = "";
  let ended = false;
  let series: Series | undefined;
  let seen = new Map<number, number>();
  const read = (raw: string) => {
    // A file joined from parts has a byte order mark at the start of each, seen here as Latin-1.
    const row = ROW.exec(raw.replace(/^\u00EF\u00BB\u00BF/, "").trimEnd());
    const day = row && days.get(row[2]!);
    if (!row || day === undefined || day === null)
      throw new Error(`IMGW ${month}: can't read the row "${raw.slice(0, 80)}"`);
    ended ||= row[2] === lastDay;
    const id = row[1]!;
    if (id !== gauge) {
      if (gauges.has(id)) throw new Error(`IMGW ${month}: ${id}'s rows aren't together`);
      gauges.add((gauge = id));
      series = undefined;
      seen = new Map();
    }
    if (!GAUGES.has(id)) return;
    const cm = Number(`${row[5]}.${row[6] ?? 0}`);
    if (missing(cm)) return;
    const time = day + Number(row[3]) * 60 + Number(row[4]);
    const level = Math.round(cm * 10);
    const before = seen.get(time);
    if (before !== undefined && before !== level)
      throw new Error(`IMGW ${month}: ${id} has two levels at ${row[2]} ${row[3]}:${row[4]}`);
    if (before !== undefined) return;
    if (!series) out.set(id, (series = { time: [], level: [] }));
    seen.set(time, level);
    series.time.push(time);
    series.level.push(level);
  };
  const decoder = new TextDecoder("latin1");
  let rest = "";
  for await (const chunk of file) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const line of lines) read(line);
  }
  if (!gauges.size && !rest) throw new Error(`IMGW ${month}: the file holds no water levels`);
  // Every whole file ends its last row, reaches the month's last day and ends with a gauge the store doesn't take.
  if (rest || !ended || GAUGES.has(gauge))
    throw new Error(`IMGW ${month}: the file stops early, at gauge ${gauge}`);
  return out;
}

const isZip = (base64: string) => base64.startsWith("UEsD");

async function parseZip(body: string, year: number, month: string): Promise<Map<string, Series>> {
  const member = `B00020S_${year}_${month}.csv`;
  const file = zipEntries(body).get(member);
  if (!file) throw new Error(`IMGW's zip for ${year}-${month} has no ${member}`);
  return parseRows(file(), `${year}-${month}`);
}

/** A month's levels by station, or null where IMGW hasn't published the month. */
async function readMonth(year: number, month: string): Promise<Map<string, Series> | null> {
  const ended = Date.UTC(year, Number(month), 1);
  const name = `${year}-${month}`;
  let kept: { body: string; levels: Map<string, Series> } | undefined;
  const body = await getText(`${ARCHIVE}/${year}/Hydro_${name}.zip`, {
    base64: true,
    pace,
    fresh: ended > Date.now() - CACHE_AFTER_MS,
    // A month that can't be read isn't cached, or every later run would fail on the same copy.
    keep: async (body) => {
      try {
        kept = { body, levels: await parseZip(body, year, month) };
        return true;
      } catch {
        return false;
      }
    },
  });
  if (kept?.body === body) return kept.levels;
  if (!isZip(body)) {
    // The archive answers for a month it doesn't have with a 200 and this page.
    const missing = atob(body).includes("<title>404 Not Found</title>");
    if (missing && ended > Date.now() - PUBLISHED_AFTER_MS) return null;
    throw new Error(`IMGW's archive answered for ${name} with ${missing ? "a 404" : "no zip"}`);
  }
  return parseZip(body, year, month);
}

/** Each month read, since one file holds every station and a backfill asks station by station. */
const months = new Map<string, Promise<Map<string, Series> | null>>();

/** For tests: read every month again. */
export function forgetMonths(): void {
  months.clear();
}

function monthOf(year: number, month: string): Promise<Map<string, Series> | null> {
  const key = `${year}-${month}`;
  let read = months.get(key);
  if (!read) {
    read = readMonth(year, month);
    months.set(key, read);
    // A month that failed is asked for again.
    read.catch(() => months.delete(key));
  }
  return read;
}

/** Observed 10-minute levels in meters above the gauge's zero over [start, end), from the archive. */
export async function levels(sourceId: string, start: Date, end: Date): Promise<Observation[]> {
  if (!GAUGES.has(sourceId)) throw new Error(`Not an IMGW station the store takes: ${sourceId}`);
  const from = Math.max(start.getTime(), Date.UTC(FIRST_YEAR, 0, 1));
  const to = Math.min(end.getTime(), Date.now());
  const out: Observation[] = [];
  const first = new Date(from);
  for (let i = first.getUTCMonth(); Date.UTC(first.getUTCFullYear(), i, 1) < to; i++) {
    const date = new Date(Date.UTC(first.getUTCFullYear(), i, 1));
    const file = await monthOf(
      date.getUTCFullYear(),
      String(date.getUTCMonth() + 1).padStart(2, "0"),
    );
    const series = file?.get(sourceId);
    series?.time.forEach((minute, j) => {
      const time = minute * 60_000;
      if (time >= from && time < to)
        out.push({ time, level: series.level[j]! / 1000, flag: Flag.preliminary });
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** IMGW publishes no rate limit; a month's zip is about 15 MB, so requests start two seconds apart. */
export const pacing = { requestMs: 2000 };
let nextSlot = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + pacing.requestMs;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

const overrides: Overrides = {
  splits: {
    "imgw/154180120": [
      {
        since: "2014-01-01T00:00:00Z",
        note: "Gdynia's levels fall about 6 cm against Hel, Puck and Władysławowo between 23:50 UTC on 31 December 2013 and 00:00 on 1 January 2014. Those are neighbors, not another record of the gauge, so the earlier epoch has no `to_current` (erratum `imgw-gdynia-step-2014`).",
      },
    ],
  },
};

export const source: Source = {
  metadata,
  overrides,
  // Nothing in the archive is final, so each list refresh reads the unsettled years again. It stops
  // at last month, whose last days compaction still folds from the poller's copy.
  schedule: {
    lists: (today) => [
      [
        "all",
        `${unsettledFrom(metadata.settles_after_months!, today)}`,
        firstOfMonth(today, -1),
        "--refetch",
        "--with-inactive",
      ],
    ],
  },
  stations,
  recent,
  recentKeepsStored: true,
  sweepsWhole: true,
  observations: (s, start, end) => levels(s.source_id, start, end),
};
