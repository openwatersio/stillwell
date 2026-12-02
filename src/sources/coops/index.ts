import type { ConstituentDefinition } from "@slackwater/engine";
import type { Period } from "../../datums.ts";
import { Blocked, getJson, getText } from "../../http.ts";
import { inSpan, possible } from "../../span.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type PublishedExtreme,
  type Source,
  type SourceMetadata,
  type Station,
} from "../../schema.ts";

/**
 * NOAA CO-OPS, the US National Water Level Observation Network and the
 * historical stations before it, through the metadata API (mdapi) and the data
 * API (datagetter).
 *
 * Levels are in station datum (STND), the gauge's own fixed zero, rather than
 * MLLW: MLLW moves against the gauge with each new tidal epoch, and a file must
 * stay in one datum. `datums` gives MLLW, MSL, NAVD88 and the rest from STND. On
 * the Great Lakes STND is IGLD 1985.
 */
const MDAPI = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi";
const DATA = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";
const INVENTORY = "https://opendap.co-ops.nos.noaa.gov/axis/webservices/datainventory/response.jsp";

export const metadata: SourceMetadata = {
  id: "coops",
  name: "NOAA Center for Operational Oceanographic Products and Services (CO-OPS)",
  url: "https://tidesandcurrents.noaa.gov/",
  license: {
    id: "US-Government-Works",
    name: "U.S. Government work, public domain",
    url: "https://tidesandcurrents.noaa.gov/disclaimers.html",
    commercial_use: true,
    redistribution: true,
  },
  attribution: "NOAA National Ocean Service, CO-OPS",
  // The Stakeholder Services Branch, which the contact page (`url`) names for oceanographic data
  // requests. CO-OPS publishes no channel for data errors as such.
  contact: {
    email: "Tide.Predictions@noaa.gov",
    url: "https://tidesandcurrents.noaa.gov/contact.html",
  },
  chart_datum: "MLLW",
  // Preliminary 6-minute values are verified a month or two later.
  hourly: true,
  finalizes: true,
  // `rowsOf` returns nothing only for "No data was found", and the inventory only where it lists no period; any other error body or status throws.
  empty_means_none: true,
};

const DATUM = "STND";

interface ApiStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  state: string | null;
  tidal: boolean;
  greatlakes: boolean;
  /** "Great Lakes" on every Great Lakes station, and on Point Aux Frenes, which `greatlakes` misses. */
  tideType?: string;
  details?: { established?: string; removed?: string };
}

interface ApiDatums {
  error?: { message?: string };
  datums: { name: string; value: number }[] | null;
  LAT?: number | null;
  HAT?: number | null;
  /** The spans the tidal datums were reduced over, `MM/DD/YYYY - MM/DD/YYYY`. */
  DatumAnalysisPeriod?: string[] | null;
  /** The tidal epoch the datums are on, `YYYY-YYYY`. */
  epoch?: string | null;
}

/**
 * Why a station is withheld from the store, or null. CO-OPS lists "GPS Buoy,
 * San Francisco Bay" with its water levels, but its values are not levels
 * above STND (erratum `coops-gps-buoy-9414796`).
 */
export function withheld(sourceId: string): string | null {
  return sourceId === "9414796"
    ? "a GPS buoy, whose values are probably not levels above STND"
    : null;
}

/**
 * Every station with water levels, current or historical. Stations on the
 * current network are live; the rest are listed for their history.
 */
export async function stations(previous: Station[] = []): Promise<ListedStation[]> {
  const before = new Map(previous.map((s) => [s.id, s as CoopsStation]));
  const all = await metadataOf<{ stations: ApiStation[] }>(
    "stations.json?type=historicwl&expand=details",
    true,
  );
  const current = await metadataOf<{ stations: ApiStation[] }>(
    "stations.json?type=waterlevels",
    true,
  );
  // An empty list is a broken response; taken at its word, it would end every live feed.
  if (!current.stations?.length || !all.stations?.length)
    throw new Error("CO-OPS listed no water-level stations");
  // The refresh's own guard counts only active stations, which here are the current network.
  if (previous.length >= 20 && all.stations.length < previous.length / 2)
    throw new Error(
      `CO-OPS listed ${all.stations.length} historical stations, down from ${previous.length}`,
    );
  const live = new Set(current.stations.map((s) => s.id));
  const listed = new Map(all.stations.map((s) => [s.id, s]));
  // A few current stations aren't on the historical list yet.
  for (const s of current.stations) if (!listed.has(s.id)) listed.set(s.id, s);
  for (const id of [...listed.keys()]) if (withheld(id)) listed.delete(id);
  const stations: CoopsStation[] = [];
  const failed: string[] = [];
  let inARow = 0;
  // A slow API that never quite fails mustn't run past the job's timeout.
  const deadline = Date.now() + pacing.refreshBudgetMs;
  for (const s of listed.values()) {
    if (Date.now() > deadline)
      throw new Error(`CO-OPS datums took longer than ${pacing.refreshBudgetMs / 60_000} minutes`);
    let heights: Record<string, number> | null = null;
    let period: Period | null | undefined;
    let epoch: string | null | undefined;
    try {
      ({ heights, period, epoch } = await datums(s.id));
      inARow = 0;
    } catch (error) {
      // No offsets this time; the station keeps the ones it had.
      failed.push(`${s.id}: ${error instanceof Error ? error.message : error}`);
      // A few stations failing is the station's problem; several in a row, or
      // many in all, means the API is, and waiting out each one would take hours.
      if (++inARow >= 5 || failed.length > Math.max(10, listed.size / 10))
        throw new Error(`CO-OPS datums failed for ${failed.length} stations, e.g. ${failed[0]}`);
    }
    // A refresh keeps a station's offsets when none arrive, so it keeps their period too.
    if (heights === null || !Object.keys(heights).length) {
      period = before.get(`coops/${s.id}`)?.datums_period ?? null;
      epoch = before.get(`coops/${s.id}`)?.datums_tidal_epoch ?? null;
    }
    stations.push({
      ...toStation(s, live.has(s.id), heights),
      datums_period: period,
      datums_tidal_epoch: epoch,
    });
  }
  for (const f of failed) console.error(`  coops ${f}`);
  return stations.sort((a, b) => a.id.localeCompare(b.id));
}

/** CO-OPS datum names, as they're kept in `datums`. */
const DATUM_NAMES: Record<string, string> = {
  MHHW: "MHHW",
  MHW: "MHW",
  DTL: "DTL",
  MTL: "MTL",
  MSL: "MSL",
  MLW: "MLW",
  MLLW: "MLLW",
  NAVD88: "NAVD88",
  NGVD29: "NGVD29",
  IGLD: "IGLD",
  GL_LWD: "LWD",
};

/**
 * Heights above STND, in meters, for the datums CO-OPS publishes at a station,
 * the span its tidal datums were reduced over: the first analysis
 * period's start to the last one's end, or null where it gives none; and the
 * tidal epoch they are on, or null where it names none as a span of years.
 */
async function datums(
  id: string,
): Promise<{ heights: Record<string, number>; period: Period | null; epoch: string | null }> {
  // Fresh, so a new tidal epoch's datums reach the next refresh.
  const d = await metadataOf<ApiDatums>(`stations/${id}/datums.json?units=metric`, true);
  // CO-OPS answers some failures with 200 and an error body; that's a failure, not "no datums".
  if (d.error) throw new Error(`CO-OPS datums ${id}: ${d.error.message ?? "error"}`);
  const heights: Record<string, number> = {};
  for (const { name, value } of d.datums ?? [])
    if (DATUM_NAMES[name] && typeof value === "number") heights[DATUM_NAMES[name]] = value;
  if (typeof d.LAT === "number") heights.LAT = d.LAT;
  if (typeof d.HAT === "number") heights.HAT = d.HAT;
  const epoch = typeof d.epoch === "string" && /^\d{4}-\d{4}$/.test(d.epoch) ? d.epoch : null;
  return { heights, period: periodOf(d.DatumAnalysisPeriod ?? []), epoch };
}

/** The span of CO-OPS's datum analysis periods, as ISO dates, or null where none parses. */
export function periodOf(spans: unknown): Period | null {
  const dates = (Array.isArray(spans) ? spans : [])
    .filter((span): span is string => typeof span === "string")
    .map((span) => /^\s*(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})\s*$/.exec(span))
    // Only a whole span counts; any other text, even with dates in it, gives none.
    .flatMap((m) => (m ? [`${m[3]}-${m[1]}-${m[2]}`, `${m[6]}-${m[4]}-${m[5]}`] : []))
    // A date that isn't one, such as a placeholder, would fail the published file's DATE column.
    .filter((date) => {
      const parsed = Date.parse(`${date}T00:00:00Z`);
      return !Number.isNaN(parsed) && new Date(parsed).toISOString().startsWith(date);
    })
    .sort();
  return dates.length >= 2 ? { start: dates[0]!, end: dates.at(-1)! } : null;
}

/**
 * A CO-OPS station as listed, with the dates it was established and removed, so
 * a backfill can skip years it wasn't there. They're kept in the store's list
 * only; `stations.parquet` doesn't carry them.
 */
export type CoopsStation = ListedStation & {
  established: string | null;
  removed: string | null;
  /** The span CO-OPS reduced the station's tidal datums over, which `datums_epoch` gives them. */
  datums_period?: Period | null;
  /** The tidal epoch CO-OPS says the station's datums are on, such as `1983-2001`, which names its chart datum (`MLLW(1983-2001)`). */
  datums_tidal_epoch?: string | null;
};

/** `heights` is null when the datums request failed, so the station keeps the offsets it had. */
function toStation(
  s: ApiStation,
  live: boolean,
  heights: Record<string, number> | null,
): CoopsStation {
  // On the Great Lakes, STND is IGLD 1985. A failed or empty answer adds
  // nothing, so the station keeps the offsets it had rather than IGLD alone.
  heights = heights === null || !Object.keys(heights).length ? {} : heights;
  if (s.greatlakes && Object.keys(heights).length) heights = { IGLD: 0, ...heights };
  const datums: Record<string, number> = {};
  for (const [name, height] of Object.entries(heights))
    datums[name] = Math.round(-height * 1000) / 1000 + 0; // + 0 turns -0 into 0
  return {
    ...stationDefaults(metadata),
    id: `coops/${s.id}`,
    source_id: s.id,
    name: s.name,
    lat: s.lat,
    lon: s.lng,
    country_code: countryOf(s.state),
    kind: s.greatlakes || s.tideType === "Great Lakes" ? "lake" : s.tidal ? "coastal" : null,
    // Current stations report every 6 minutes; historical ones may have only hourly heights.
    interval_s: live ? 360 : null,
    datum: DATUM,
    datums,
    // Great Lakes stations have no tide, so no high and low waters.
    products: s.tidal ? ["levels", "extremes"] : ["levels"],
    first: null,
    last: null,
    tide_station: null,
    same_as: [],
    // Removed and off the current network; a removed date before the established one is a reinstalled station.
    status:
      !live &&
      s.details?.removed &&
      (!s.details.established || isoOf(s.details.removed) >= isoOf(s.details.established))
        ? "inactive"
        : "active",
    live,
    min_interval_s: 360,
    source_url: `https://tidesandcurrents.noaa.gov/stationhome.html?id=${s.id}`,
    established: s.details?.established ? isoOf(s.details.established) : null,
    removed: s.details?.removed ? isoOf(s.details.removed) : null,
  };
}

/** US states and the District of Columbia, which CO-OPS gives as `state`. */
const STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  ),
);

/** Codes CO-OPS gives as `state` that are their own country code, and names Intl spells differently. */
const COUNTRIES: Record<string, string> = {
  PR: "PR",
  VI: "VI",
  GU: "GU",
  AS: "AS",
  MP: "MP",
  FM: "FM",
  MH: "MH",
  PW: "PW",
  UM: "UM",
  "United States of America": "US",
};

/** Country names to ISO codes, from Intl, skipping retired codes such as DD for Germany. */
const NAMED = (() => {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  const byName = new Map<string, string>();
  for (let a = 65; a <= 90; a++)
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const name = names.of(code);
      if (!name || name === code) continue;
      // A retired or alias code canonicalizes to another, e.g. und-DD to und-DE.
      if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
      byName.set(plain(name), code);
    }
  return byName;
})();

function plain(name: string): string {
  return name.replace(/&/g, "and").toLowerCase();
}

/** ISO country code from CO-OPS's `state`: a US state, a territory, or a country's name. */
export function countryOf(state: string | null): string | null {
  if (!state) return null;
  if (STATES.has(state)) return "US";
  return COUNTRIES[state] ?? NAMED.get(plain(state)) ?? null;
}

interface Row {
  t: string;
  v: string;
  f?: string;
  q?: string;
  ty?: string;
}

/**
 * Observed levels in meters above STND over [start, end): 6-minute values, a
 * calendar month per request. Before 1997, the verified hourly heights come
 * with them. They replace a preliminary 6-minute value in their hour and fill
 * every hour the 6-minute record lacks; a verified 6-minute value keeps its
 * time against an hourly height.
 */
export async function levels(
  id: string,
  start: Date,
  end: Date,
  station: Partial<Pick<CoopsStation, "live" | "established" | "removed">> = {},
): Promise<Observation[]> {
  const covers = await operated(id, start, end, station);
  const out: Observation[] = [];
  // Hourly heights go up to 365 days a request, so the first month before 1997
  // asks for the rest of its year, and later months take their share.
  let hourlyYear: number | undefined;
  let hourlyRows: Row[] = [];
  for (const [from, to] of chunks(start, end, "month")) {
    const early = from.getTime() < SIX_MINUTE_ERA;
    if (!covers(from, to)) continue;
    // Before 1997 a month's hourly heights come with its 6-minute values: they
    // replace its preliminary ones, and a month's rows replace the stored month whole.
    const hasHourly = early;
    let sixMinute = await rowsOf("water_level", id, from, to);
    // Before 1997, the verified hourly heights lead. Some stations' preliminary
    // 6-minute values sit 0.66 m to 1.9 m off the verified hours on average
    // (erratum `coops-preliminary-offset-before-1997`), so an hour with an
    // hourly height keeps no preliminary value, and the hourly heights fill
    // every hour the 6-minute record lacks. Later, a month with no 6-minute
    // values is an outage or a gap, and hourly heights would replace the
    // store's 6-minute values for that month.
    let hourly: Row[] = [];
    if (hasHourly) {
      if (hourlyYear !== from.getUTCFullYear()) {
        hourlyYear = from.getUTCFullYear();
        const until = new Date(
          Math.min(end.getTime(), Date.UTC(hourlyYear + 1, 0, 1), SIX_MINUTE_ERA),
        );
        hourlyRows = [];
        for (const [a, b] of within365([from, until]))
          hourlyRows.push(...(await rowsOf("hourly_height", id, a, b)));
      }
      hourly = hourlyRows.filter((r) => {
        // Dropped here, so a row for a level outside the span never reaches the loop below, which counts the rest.
        if (!usable(r)) {
          if (inRangeOf(r, from, to)) countImpossible(r, true);
          return false;
        }
        return timeOf(r.t) >= from.getTime() && timeOf(r.t) < to.getTime();
      });
      const covered = new Set(hourly.map((r) => Math.floor(timeOf(r.t) / HOUR_MS)));
      sixMinute = sixMinute.filter(
        (r) => r.q !== "p" || !usable(r) || !covered.has(Math.floor(timeOf(r.t) / HOUR_MS)),
      );
      // An hour with a 6-minute value keeps it; the hourly height fills only the rest.
      const held = new Set(sixMinute.filter(usable).map((r) => Math.floor(timeOf(r.t) / HOUR_MS)));
      hourly = hourly.filter((r) => !held.has(Math.floor(timeOf(r.t) / HOUR_MS)));
    }
    for (const [rows, isHourly] of [
      [sixMinute, false],
      [hourly, true],
    ] as const)
      for (const r of rows) {
        if (!usable(r)) {
          countImpossible(r, isHourly);
          continue;
        }
        out.push({ time: timeOf(r.t), level: Number(r.v), flag: flagOf(r, isHourly) });
      }
  }
  return within(dedupe(out), start, end);
}

/** CO-OPS's verified high and low waters over [start, end), in meters above STND, up to a calendar year per request. */
export async function extremes(
  id: string,
  start: Date,
  end: Date,
  station: Partial<Pick<CoopsStation, "live" | "established" | "removed">> = {},
): Promise<PublishedExtreme[]> {
  const covers = await operated(id, start, end, station);
  const out: PublishedExtreme[] = [];
  for (const [from, to] of [...chunks(start, end, "year")].flatMap(within365)) {
    if (!covers(from, to)) continue;
    for (const r of await rowsOf("high_low", id, from, to)) {
      // A level outside the store's span or a time that isn't a real date is left out, as in `levels`.
      if (!usable(r)) countImpossible(r);
      if (!usable(r) || !r.ty) continue;
      out.push({
        time: timeOf(r.t),
        level: Number(r.v),
        type: r.ty.trim().startsWith("H") ? "high" : "low",
        flag: flagOf(r),
      });
    }
  }
  return within(dedupe(out), start, end);
}

/**
 * Flags from the row. `q` is `v` once verified and `p` while preliminary;
 * hourly heights and high and low waters are verified products and carry no
 * `q`. `f` is a list of 0/1 flags. For preliminary 6-minute values it is too
 * many outliers (O), flat (F), rate of change (R) and limit (L); O counts
 * rejected samples rather than flagging the value, so it's left out. For
 * verified 6-minute values the first is inferred (I) instead, followed by F, R
 * and a limit (T). For hourly heights and extremes it is I and L.
 *
 * F, R and the limit are checks CO-OPS runs as the data arrives, before an
 * analyst reviews each month: a verified 6-minute value isn't suspect for any
 * of them, and one it inferred is at least interpolated. Nor is an hourly
 * height suspect for L, which is left from limits that are stale at some
 * stations (erratum `coops-stale-limit-flag`). High and low waters keep L as
 * suspect, since nothing shows their L is stale too.
 */
export function flagOf(row: Pick<Row, "f" | "q">, hourly = false): Flag {
  const f = (row.f ?? "").split(",").map(Number);
  let flag: Flag = row.q === "p" ? Flag.preliminary : Flag.good;
  if (f.length === 4) {
    if (row.q !== "v") {
      if (f[1] || f[2] || f[3]) flag = Flag.suspect;
    } else if (f[0]) flag = Flag.interpolated;
  } else if (f.length === 2) {
    if (f[1] && !hourly) flag = Flag.suspect;
    else if (f[0]) flag = Math.max(flag, Flag.interpolated) as Flag;
  }
  return flag;
}

async function rowsOf(product: string, id: string, from: Date, to: Date): Promise<Row[]> {
  const params = new URLSearchParams({
    product,
    station: id,
    datum: DATUM,
    units: "metric",
    time_zone: "gmt",
    format: "json",
    application: "openwaters",
    begin_date: stamp(from),
    // end_date is inclusive and to the minute: the last whole minute before `to`.
    end_date: stamp(new Date(Math.ceil(to.getTime() / MINUTE_MS) * MINUTE_MS - MINUTE_MS)),
  });
  const body = await dataOf<{ data?: Row[]; error?: { message: string } }>(
    `${DATA}?${params}`,
    fresh(to),
  );
  if (body.error) {
    if (/No data was found/i.test(body.error.message)) return [];
    throw new Error(`CO-OPS ${product} ${id}: ${body.error.message.trim()}`);
  }
  // Only "No data was found" means none (`empty_means_none`); a body with
  // neither data nor an error, as a gateway might send, is an outage.
  if (!Array.isArray(body.data)) throw new Error(`CO-OPS ${product} ${id}: no data in the answer`);
  return body.data;
}

/** Whether a request for [from, to) is sent. */
type Covers = (from: Date, to: Date) => boolean;

const everything: Covers = () => true;

/**
 * From here a backfill asks for every month of a station's dates. The data
 * inventory leaves out preliminary 6-minute values CO-OPS serves: of the
 * 16,312 station-years the store held on 2026-11-21 at the stations whose
 * inventory lists parameters, 10 at 8 stations fall outside
 * every period the inventory lists for 6-minute or hourly values, and every one
 * is in 2001 or later. Before 2001 the omission seen (Chuuk, November 1994)
 * lies after the station's first listed period. 2001 is where the evidence
 * stops, not where CO-OPS's preliminary archive starts.
 */
const PRELIMINARY_ERA = Date.UTC(2001, 0, 1);

// When the station has data, so a backfill doesn't ask for decades it has
// none for. Before 2001, from the first period of any level product in CO-OPS's
// data inventory; from 2001 on, from the station's dates, since preliminary
// values come outside the inventory's periods. The dates come from the store's
// list when it has them, else from the station's details, and are all there is
// for a station the inventory has no record of. A live station's last month
// needs neither.
const inventories = new Map<string, Promise<number | null>>();
/** Inventory requests failing in a row; at `INVENTORY_FAILURES` the rest of the process uses dates. */
let inventoryFailures = 0;
const INVENTORY_FAILURES = 3;

async function operated(
  id: string,
  start: Date,
  end: Date,
  station: Partial<Pick<CoopsStation, "live" | "established" | "removed">>,
): Promise<Covers> {
  const recent = Date.now() - 31 * DAY_MS;
  // A live station's last month needs no lookup.
  if (station.live && start.getTime() > recent) return everything;
  const first = await inventoryStart(id);
  const window = await windowFor(id, station);
  const inWindow: Covers = (from, to) => overlaps(window, from, to);
  const covers: Covers =
    first === null
      ? inWindow
      : (from, to) =>
          // Before 2001 the station's removed date still ends the months asked.
          (from.getTime() < PRELIMINARY_ERA &&
            to.getTime() > first &&
            from.getTime() <= window[1]) ||
          (to.getTime() > PRELIMINARY_ERA && inWindow(from, to));
  if (!station.live) return covers;
  // Whatever the inventory says, a live station has values in its last month.
  return (from, to) => to.getTime() > recent || covers(from, to);
}

/**
 * When a station's first level period starts (Infinity if it lists none), or
 * null where CO-OPS has no inventory for it or it can't be read. An answer
 * that fails is not remembered, so the next call asks again, until
 * `INVENTORY_FAILURES` fail in a row.
 */
async function inventoryStart(id: string): Promise<number | null> {
  let first = inventories.get(id);
  if (!first) {
    if (inventoryFailures >= INVENTORY_FAILURES) {
      if (inventoryFailures++ === INVENTORY_FAILURES)
        console.warn(
          `CO-OPS inventory failed ${INVENTORY_FAILURES} times in a row; using station dates`,
        );
      return null;
    }
    // Counted where the request is made, so callers sharing it count it once.
    first = inventoryOf(id).then(
      (found) => {
        inventoryFailures = 0;
        return found;
      },
      (error) => {
        if (!(error instanceof Blocked || error instanceof InventoryDates)) inventoryFailures++;
        inventories.delete(id);
        throw error;
      },
    );
    inventories.set(id, first);
  }
  try {
    return await first;
  } catch (error) {
    if (error instanceof Blocked || error instanceof InventoryDates) throw error;
    console.warn(
      `CO-OPS ${id} inventory: ${error instanceof Error ? error.message : error}; using its dates`,
    );
    return null;
  }
}

/** An inventory date that isn't a real GMT time, which fails the backfill rather than moving a period's edge. */
class InventoryDates extends Error {}

/** A GMT time, `YYYY-MM-DD HH:MM`, as an epoch; throws on one that isn't a real time. */
function inventoryTime(id: string, text: string): number {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(text.trim());
  const time = match ? Date.parse(`${match[1]}T${match[2]}:00Z`) : NaN;
  if (
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 16) !== `${match![1]}T${match![2]}`
  )
    throw new InventoryDates(`CO-OPS ${id} inventory has an unreadable date: ${text}`);
  return time;
}

/**
 * The periods CO-OPS's data inventory gives for each product, in GMT (the
 * latest preliminary period of Anchorage, 9455920, ended at 16:06 at about
 * 16:10 UTC on 2026-11-21), or null when it has no record of the station (its
 * answer is a SOAP fault). A period is a first and last time, and a product
 * lists one for each stretch between its gaps. Preliminary 6-minute periods
 * are an envelope, so a month in one may hold none, and the inventory omits
 * some of them before 1997 (erratum `coops-inventory-omits-preliminary-before-1997`).
 * A page that isn't whole throws, and one that lists no parameters is read as
 * no record of the station: some stations with data list none.
 */
function inventoryOf(id: string): Promise<number | null> {
  return paced(async () => {
    const text = await getText(
      `${INVENTORY}?stationId=${encodeURIComponent(id)}&format=xml&Submit=Submit`,
      { fresh: true, timeout: 60 },
    );
    if (!/<station[\s>]/.test(text)) {
      if (/<(\w+:)?Fault\b/.test(text)) return null;
      throw new Error("the inventory is not a station's");
    }
    if (!text.includes("</station>")) throw new Error("the inventory ends before the station does");
    const tags = [...text.matchAll(/<parameter\b([^>]*)>/g)];
    // Some stations with data list none, so an empty list says nothing.
    if (!tags.length) return null;
    let earliest = Infinity;
    for (const [, attributes] of tags) {
      const attribute = (name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attributes!)?.[1];
      const [first, last, name] = [attribute("first"), attribute("last"), attribute("name")];
      if (first === undefined || last === undefined || name === undefined)
        throw new Error(`the inventory has a parameter this reads no period from: ${attributes}`);
      const level = /(6-Minute|Hourly Height|High\/Low) Water Level/.test(name);
      if (!level) {
        // Daily and monthly means, and other measurements, are not requested; a water level named another way is not understood.
        if (/Water Level/.test(name) && !/(Daily|Monthly) Mean Water Level/.test(name))
          throw new Error(`the inventory has a water-level parameter this does not know: ${name}`);
        continue;
      }
      const period: [number, number] = [inventoryTime(id, first), inventoryTime(id, last)];
      if (period[0] > period[1])
        throw new InventoryDates(
          `CO-OPS ${id} inventory has a period that ends before it starts: ${first}, ${last}`,
        );
      earliest = Math.min(earliest, period[0]);
    }
    return earliest;
  });
}

/** The [established, removed] window, from the store's list when it has the dates, else from the station's details. */
function windowFor(
  id: string,
  { live, established, removed }: Partial<Pick<CoopsStation, "live" | "established" | "removed">>,
): Promise<[number, number]> {
  // A live station is running, whatever an old removed date says.
  const open = ([from, to]: [number, number]): [number, number] => [from, live ? Infinity : to];
  // Only dates the list actually gave count; a missing one is looked up.
  if (typeof established === "string" || typeof removed === "string")
    return Promise.resolve(open(windowOf(established ?? null, removed ?? null, id)));
  let window = windows.get(id);
  if (!window) {
    window = metadataOf<{ established?: string; removed?: string }>(
      `stations/${id}/details.json`,
      true,
    ).then((d) =>
      windowOf(
        d.established ? isoOf(d.established) : null,
        d.removed ? isoOf(d.removed) : null,
        id,
      ),
    );
    // A failed lookup is tried again next time rather than remembered.
    window.catch(() => windows.delete(id));
    windows.set(id, window);
  }
  return window.then(open);
}

const windows = new Map<string, Promise<[number, number]>>();

/** The [established, removed] window, refusing a date that doesn't parse rather than skipping every year. */
function windowOf(
  established: string | null,
  removed: string | null,
  id: string,
): [number, number] {
  const from = established ? Date.parse(established) : -Infinity;
  const to = removed ? Date.parse(removed) : Infinity;
  if (Number.isNaN(from) || Number.isNaN(to))
    throw new Error(
      `CO-OPS ${id} has unreadable dates: established ${established}, removed ${removed}`,
    );
  // Removed before it was established means it was reinstalled; don't skip anything.
  return from <= to ? [from, to] : [-Infinity, Infinity];
}

function overlaps([from, to]: [number, number], start: Date, end: Date): boolean {
  return from < end.getTime() && to >= start.getTime();
}

/** A CO-OPS GMT time, `YYYY-MM-DD HH:MM[:SS]`, as an epoch; NaN if it isn't one. */
function timeOf(t: string): number {
  return Date.parse(isoOf(t));
}

/** A CO-OPS GMT time as ISO 8601 UTC. */
function isoOf(t: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?/.exec(t.trim());
  return match ? `${match[1]}T${match[2]}${match[3] ?? ":00"}Z` : t;
}

/** A row with a level within `SPAN_M` and a time that is a real date, which `Date.parse` would roll over; for 6-minute values, hourly heights and high and low waters. */
function usable(r: Row): boolean {
  if (typeof r.v !== "string" || r.v.trim() === "" || !possible(Number(r.v))) return false;
  return validTime(r);
}

/** Whether the row's whole time text is a real date; the match takes a valid prefix of `12:00junk` otherwise. */
function validTime(r: Row): boolean {
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(r.t.trim())) return false;
  const time = timeOf(r.t);
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 16) === isoOf(r.t).slice(0, 16)
  );
}

/** Counts a row left out for a level outside `SPAN_M`, if its time is a real date and its level isn't blank. */
function countImpossible(r: Row, hourly = false): void {
  if (typeof r.v !== "string" || r.v.trim() === "" || !validTime(r)) return;
  inSpan(Number(r.v), timeOf(r.t), flagOf(r, hourly));
}

/** Whether the row's time is a real date in [from, to). */
function inRangeOf(r: Row, from: Date, to: Date): boolean {
  return validTime(r) && timeOf(r.t) >= from.getTime() && timeOf(r.t) < to.getTime();
}

function stamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)} ${iso.slice(11, 16)}`;
}

/** CO-OPS's 6-minute record starts between 1994 and 1996, depending on the station. */
const SIX_MINUTE_ERA = Date.UTC(1997, 0, 1);
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** [start, end) split at UTC calendar months or years. */
function* chunks(start: Date, end: Date, unit: "month" | "year"): Generator<[Date, Date]> {
  for (let t = start.getTime(); t < end.getTime();) {
    const d = new Date(t);
    const next =
      unit === "month"
        ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
        : Date.UTC(d.getUTCFullYear() + 1, 0, 1);
    yield [new Date(t), new Date(Math.min(next, end.getTime()))];
    t = next;
  }
}

/** CO-OPS refuses an hourly-height or high/low request over 365 days, so a leap year goes in two halves. */
function within365([from, to]: [Date, Date]): [Date, Date][] {
  if (to.getTime() - from.getTime() <= 365 * DAY_MS) return [[from, to]];
  const mid = new Date(Date.UTC(from.getUTCFullYear(), 6, 1));
  return [
    [from, mid],
    [mid, to],
  ];
}

function dedupe<T extends { time: number }>(rows: T[]): T[] {
  rows.sort((a, b) => a.time - b.time);
  return rows.filter((r, i) => i === 0 || r.time !== rows[i - 1]!.time);
}

function within<T extends { time: number }>(rows: T[], start: Date, end: Date): T[] {
  return rows.filter((r) => r.time >= start.getTime() && r.time < end.getTime());
}

/** Recent values change as CO-OPS verifies them, so they're never cached. */
function fresh(end: Date): boolean {
  return end.getTime() > Date.now() - 120 * DAY_MS;
}

/**
 * Both APIs block a client for a few minutes once it passes a rate limit,
 * answering 403 from their gateway: the data API did after about 16 seconds of
 * a backfill asking for four stations' months at once with no pause. So
 * metadata requests start at least a second apart, data requests `dataMs`
 * apart. A metadata 403 waits `blockedMs`, then twice that. A data 403 holds
 * every data request for `blockedMs`, the next for twice that, and a third
 * hold in a row throws `Blocked`: every data request
 * after it fails at once without going out, for the life of the process, so a
 * run stops instead of sending thousands of requests into the block. The
 * realtime server runs each pass in a process of its own (server/pass.ts), so
 * there it lasts one pass. Tests shrink the waits.
 */
export const pacing = {
  metadataMs: 1000,
  dataMs: 1000,
  blockedMs: 150_000,
  refreshBudgetMs: 120 * 60_000,
};
let metadataQueue: Promise<unknown> = Promise.resolve();
let lastMetadata = 0;

/**
 * Metadata requests go one at a time. A station refresh skips a station whose
 * request still fails and stops on its own after several in a row, so a 403
 * here fails only its request.
 */
function metadataOf<T>(path: string, fresh = false): Promise<T> {
  return paced(() => getJson<T>(`${MDAPI}/${path}`, { fresh }));
}

/** A station's harmonic constants as the metadata API gives them, in meters. */
export interface HarmonicConstants {
  units?: string;
  HarmonicConstituents?: {
    name: string;
    amplitude: number;
    /** Greenwich phase lag in UTC, in degrees. */
    phase_GMT: number;
    /** How NOAA made the constants, the years analyzed among it. */
    comments?: string;
  }[];
}

/**
 * NOAA's published harmonic constants for a station, asked for afresh in the
 * metadata queue, so a calibration compares with what NOAA publishes now.
 */
export function harmonicConstants(id: string): Promise<HarmonicConstants> {
  return metadataOf<HarmonicConstants>(`stations/${id}/harcon.json?units=metric`, true);
}

/** CO-OPS's answer to a request for a year of hourly predictions. */
export interface PredictionsAnswer {
  predictions?: { t: string; v: string }[];
  error?: { message: string };
}

/**
 * A year of NOAA's hourly predictions from CO-OPS's answer: one for each
 * hour of the UTC year, in order, in meters. Throws on an error, and on an
 * answer that isn't exactly those hours, such as one cut short, with an hour
 * twice or with a date that isn't one, so no part of a year is read as the
 * year.
 */
export function yearOfPredictions(
  id: string,
  year: number,
  body: PredictionsAnswer,
): { time: number; level: number }[] {
  if (body.error) throw new Error(`CO-OPS predictions ${id}: ${body.error.message.trim()}`);
  const rows = body.predictions;
  const hours = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 3_600_000;
  if (!Array.isArray(rows) || rows.length !== hours)
    throw new Error(
      `CO-OPS predictions ${id}: ${Array.isArray(rows) ? rows.length : "no"} predictions for ${year}, which has ${hours} hours`,
    );
  return rows.map(({ t, v }, i) => {
    const time = Date.UTC(year, 0, 1) + i * 3_600_000;
    // As CO-OPS writes the hour, so a date that isn't one, or an hour out of place, fails.
    const expected = new Date(time).toISOString().slice(0, 16).replace("T", " ");
    const level = typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (t !== expected || !Number.isFinite(level))
      throw new Error(
        `CO-OPS predictions ${id}: read "${t}" "${v}" where ${expected} was expected`,
      );
    return { time, level };
  });
}

/**
 * NOAA's own hourly predictions for a station over a UTC year, in meters
 * about mean sea level, asked for afresh. They are NOAA's curve from its
 * published constants, so they show what NOAA's software means by each. The
 * store holds none of them.
 */
export async function hourlyPredictions(
  id: string,
  year: number,
): Promise<{ time: number; level: number }[]> {
  const params = new URLSearchParams({
    product: "predictions",
    station: id,
    datum: "MSL",
    units: "metric",
    time_zone: "gmt",
    interval: "h",
    format: "json",
    application: "openwaters",
    begin_date: `${year}0101`,
    end_date: `${year}1231`,
  });
  return yearOfPredictions(id, year, await dataOf<PredictionsAnswer>(`${DATA}?${params}`, true));
}

/**
 * The constituents of NOAA's constants that NOAA defines otherwise than
 * `@slackwater/engine`'s catalog defines the name, as the engine takes
 * definitions. The fit calibration fits and predicts NOAA's constituents
 * with them, so each name means there what NOAA's analysis meant by it.
 *
 * SIGMA1 has the catalog's sigma1 line with O1's nodal correction applied
 * twice, where the catalog applies it once. No NOAA document says so. The
 * calibration (docs/results/fit-calibration.md) shows it two ways at
 * Anchorage (9455920), the one of its stations NOAA publishes SIGMA1 for:
 * NOAA's method on the store's values gives NOAA's constant under this
 * definition, and NOAA's own hourly predictions hold the line at NOAA's
 * published constant under it.
 */
export const HARMONIC_DEFINITIONS: ConstituentDefinition[] = [
  {
    name: "SIGMA1",
    speed: 12.9271398,
    coefficients: [1, -3, 2, 0, 0, 0, 1],
    members: [["O1", 2]],
  },
];

/** Runs a metadata-side request in the queue, a second after the last, waiting out a 403. */
function paced<T>(request: () => Promise<T>): Promise<T> {
  const next = metadataQueue.then(async () => {
    for (let attempt = 1; ; attempt++) {
      await sleep(lastMetadata + pacing.metadataMs - Date.now());
      lastMetadata = Date.now();
      try {
        return await request();
      } catch (error) {
        if (attempt >= 3 || !String(error).includes("returned 403")) throw error;
        await sleep(pacing.blockedMs * attempt);
      }
    }
  });
  metadataQueue = next.catch(() => undefined);
  return next as Promise<T>;
}

let blocked: Blocked | undefined;
let nextData = 0;
let dataHeldUntil = 0;
// Holds in a row, and which one is current: a request knows the hold that was
// current when it went out.
let dataHolds = 0;
let holdGeneration = 0;

/**
 * Holds each data request that goes out to its slot, `dataMs` after the last
 * one's. One that wakes inside a hold a 403 started since it took its slot
 * takes a new slot after the hold.
 */
async function paceData(): Promise<void> {
  do {
    if (blocked) throw blocked;
    const now = Date.now();
    const slot = Math.max(now, nextData, dataHeldUntil);
    nextData = slot + pacing.dataMs;
    await sleep(slot - now);
  } while (Date.now() < dataHeldUntil);
  if (blocked) throw blocked;
}

/**
 * Only answers that went over the network count, never cache hits, and only
 * for requests that went out after the current hold began: a 403 for one sent
 * before it is the same block, and a 200 for one is no sign it has lifted. An
 * answer resets the count. Only a request's first try starts a hold; its
 * retries wait out the current one and then fail that request alone. So a URL
 * CO-OPS refuses on its own costs one hold, and a block stops the run once
 * three requests in turn, each after the last one's hold, are refused.
 */
async function dataOf<T>(url: string, fresh: boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    if (blocked) throw blocked;
    let sent: number | undefined;
    const pace = async () => {
      await paceData();
      sent = holdGeneration;
    };
    try {
      const body = await getJson<T>(url, { fresh, pace });
      if (sent === holdGeneration) dataHolds = 0;
      return body;
    } catch (error) {
      if (error instanceof Blocked || !String(error).includes("returned 403")) throw error;
      // Only a first try starts a hold, so a URL refused on its own costs one
      // hold, and a block is known by different requests refused in turn.
      if (attempt === 1 && sent === holdGeneration) {
        if (dataHolds + 1 >= 3) throw block(error);
        dataHolds++;
        holdGeneration++;
        dataHeldUntil = Date.now() + pacing.blockedMs * dataHolds;
      } else if (attempt >= 3) throw error;
      await sleep(dataHeldUntil - Date.now());
    }
  }
}

function block(error: unknown): Blocked {
  blocked ??= new Blocked(
    `CO-OPS's data API is still refusing requests after ${(3 * pacing.blockedMs) / 60_000} minutes of waiting (${error instanceof Error ? error.message : error}); stopping`,
  );
  return blocked;
}

/** For tests: forget a block and the pacing state. */
export function resetPacing(): void {
  blocked = undefined;
  nextData = 0;
  dataHeldUntil = 0;
  dataHolds = 0;
  holdGeneration = 0;
  lastMetadata = 0;
  inventoryFailures = 0;
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/** Every request is in STND, so a station committed in any other datum is refused. */
function checked(station: Station): string {
  const why = withheld(station.source_id);
  if (why) throw new Error(`CO-OPS ${station.source_id} is withheld: ${why}`);
  if (station.datum !== DATUM)
    throw new Error(`${station.id} is in ${station.datum}; CO-OPS levels come in ${DATUM}`);
  return station.source_id;
}

export const source: Source = {
  metadata,
  stations,
  withheld,
  observations: (s: Station, start, end) => levels(checked(s), start, end, s as CoopsStation),
  extremes: (s: Station, start, end) => extremes(checked(s), start, end, s as CoopsStation),
  // Gauges whose zero moved with no change of datum marked, found from their
  // values (docs/stations.md, "Unreported zero moves").
  overrides: {
    splits: {
      "coops/8721147": [
        {
          since: "2022-02-05",
          new_offsets: true,
          note: "The record resumes about 1.3 m lower after a gap from April 2010 (erratum `coops-ponce-inlet-2022-zero`).",
        },
      ],
    },
  },
};
