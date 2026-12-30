import { getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
} from "../../schema.ts";
import { firstOfMonth, REFETCH_YEARS, yearOf } from "../schedule.ts";

/**
 * The Estonian Environment Agency's (Keskkonnaagentuur) coastal gauges: hourly
 * mean sea levels from its open hydrological data service. See README.md.
 */
const SERVICE = "https://keskkonnaandmed.envir.ee/f_hydroseire";

export const metadata: SourceMetadata = {
  id: "keskkonnaagentuur",
  name: "Estonian Environment Agency (Keskkonnaagentuur), coastal stations",
  url: "https://keskkonnaportaal.ee/et/avaandmed/hudroloogilise-seire-andmestik",
  // The dataset's page on the Estonian environment portal licenses it, the hourly service included.
  license: {
    id: "CC-BY-4.0",
    name: "Creative Commons Attribution 4.0 International",
    url: "https://creativecommons.org/licenses/by/4.0/",
    commercial_use: true,
    redistribution: true,
  },
  attribution: "Keskkonnaagentuur",
  // Both are on https://www.ilmateenistus.ee/meist/kontakt/.
  contact: {
    email: "klienditugi@envir.ee",
    url: "https://www.ilmateenistus.ee/meist/tagasiside/",
  },
  // The service is updated once a day, which the poller's window would read as an outage.
  hourly: false,
  finalizes: true,
  // `levels` asks whether the service holds any coastal values before it takes an empty answer as none.
  empty_means_none: true,
};

const DATUM = "EH2000";
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SERIES = "WL avg";

/** No station has values before this. */
const RECORD_START = Date.parse("2012-01-01T00:00:00Z");

/**
 * The last UTC year the agency has replaced with checked data. The service
 * doesn't say which years are, so the canary fails once the next one is.
 */
export const checked = { through: 2024 };

/**
 * Each station's code and Copernicus's relay of the same gauge. The Tallinn
 * University of Technology has gauges of its own at some of the harbors, which
 * Copernicus names without the 2.
 */
const RELAYS: Record<string, string> = {
  "26045": "Kunda",
  "26115": "Ristna",
  "26120": "Heltermaa2",
  "26128": "Virtsu2",
  "26215": "Roomassaare",
  "26227": "Ruhnu",
  "41801": "NarvaJoesuu2",
  "41803": "Parnu",
  "86031": "Haademeeste",
  "86087": "Loksa",
  "86094": "Pirita",
  "86100": "Paldiski2",
  "86101": "Dirhami",
  "86110": "Haapsalu",
  "86120": "Montu",
};

/** The service's requests start this far apart; it states no rate limit. */
export const pacing = { requestMs: 1000 };
let nextSlot = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + pacing.requestMs;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

/** `2024-12-31T18:00:00`, the service's form of a UTC time. */
const stamp = (time: number) => new Date(time).toISOString().slice(0, 19);

/** The service cuts a long answer at a row limit and calls it a success, so a `whole` one is counted, which nearly doubles its time. */
async function query(
  filters: [string, string][],
  { whole = true } = {},
): Promise<Record<string, unknown>[]> {
  const params = new URLSearchParams([["aegrida_nimi", `eq.${SERIES}`], ...filters]);
  // Checked data replaces a past year's values at the same address, so none is read from the cache.
  const text = await getText(`${SERVICE}?${params}`, {
    fresh: true,
    pace,
    whole,
    headers: { Accept: "application/json", ...(whole && { Prefer: "count=exact" }) },
  });
  return list(text);
}

/** The service answers by station code in seconds, and times out on any other filter over a span of days. */
const COASTAL: [string, string] = ["jaam_kood", `in.(${Object.keys(RELAYS).join(",")})`];
/** Hours a station had no value for are rows too. */
const WITH_VALUE: [string, string] = ["vaartus", "not.is.null"];

function list(text: string): Record<string, unknown>[] {
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) throw new Error("The agency's answer isn't a list of rows");
  return rows as Record<string, unknown>[];
}

const TALLINN = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Tallinn",
  dateStyle: "short",
  timeStyle: "medium",
});
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:00:00$/;

/** The service's UTC time, or NaN where it isn't a real hour. */
function timeOf(utc: unknown): number {
  const time = typeof utc === "string" && TIME.test(utc) ? Date.parse(`${utc}Z`) : NaN;
  return Number.isFinite(time) && stamp(time) === utc ? time : NaN;
}

/** An hour's start and its mean, in centimeters above the gauge zero. */
interface Hour {
  time: number;
  cm: number;
}

/** A station's hours that have a value, in order. Exported for tests. */
export function parse(rows: Record<string, unknown>[], code: string): Hour[] {
  const out: Hour[] = [];
  let last = -Infinity;
  for (const row of rows) {
    const said = JSON.stringify(row);
    if (String(row.jaam_kood) !== code || row.aegrida_nimi !== SERIES)
      throw new Error(`The agency sent ${code} a row of another station or series: ${said}`);
    const { timeline_ts_utc: utc, timeline_ts_local: local, vaartus: cm } = row;
    const time = timeOf(utc);
    if (!Number.isFinite(time) || (cm !== null && (typeof cm !== "number" || !Number.isFinite(cm))))
      throw new Error(`The agency sent ${code} a row this adapter can't read: ${said}`);
    if (time <= last) throw new Error(`The agency sent ${code} a time out of order: ${said}`);
    last = time;
    if (TALLINN.format(time).replace(" ", "T") !== local)
      throw new Error(
        `The agency sent ${code} a local time that isn't Estonia's local time: ${said}`,
      );
    if (cm !== null) out.push({ time, cm: cm as number });
  }
  return out;
}

/** The fewest hours inside a straight line that the sea doesn't draw itself. */
const LINE_HOURS = 10;
/** Both ends and the hour between them can each be rounded by 0.05 cm. */
const ROUNDING_CM = 0.11;
/** A flatter run is as likely a still sea or a stuck gauge, which the store's checks judge. */
const LINE_RISE_CM = 1;
/** Longer than any straight line in the record, so a window sees the whole of one at its edge. */
const CONTEXT_MS = 2 * DAY_MS;

/** The times inside a straight line between two hours: values filled in, not measured. */
function filled(hours: Hour[]): Set<number> {
  const inside = new Set<number>();
  for (let i = 0; i < hours.length;) {
    let low = -Infinity;
    let high = Infinity;
    let end = i;
    for (let j = i + 1; j < hours.length; j++) {
      if (hours[j]!.time - hours[j - 1]!.time !== HOUR_MS) break;
      const rise = hours[j]!.cm - hours[i]!.cm;
      const slope = rise / (j - i);
      if (slope < low || slope > high) break;
      end = j;
      low = Math.max(low, (rise - ROUNDING_CM) / (j - i));
      high = Math.min(high, (rise + ROUNDING_CM) / (j - i));
    }
    if (end - i - 1 >= LINE_HOURS && Math.abs(hours[end]!.cm - hours[i]!.cm) >= LINE_RISE_CM) {
      for (let k = i + 1; k < end; k++) inside.add(hours[k]!.time);
      i = end;
    } else i++;
  }
  return inside;
}

/** The start of the first hour whose middle is at or after `time`. */
const firstHour = (time: Date) => Math.ceil(time.getTime() / HOUR_MS - 0.5) * HOUR_MS;

/** Hourly means over [start, end) in meters in EH2000, each at the middle of its hour. */
export async function levels(code: string, start: Date, end: Date): Promise<Observation[]> {
  // The service stamps an hour with its start (erratum `keskkonnaagentuur-hours-stamped-at-start`).
  const from = Math.max(firstHour(start), RECORD_START);
  const to = Math.min(firstHour(end), Date.now());
  const out: Observation[] = [];
  for (let a = from; a < to;) {
    const b = Math.min(to, Date.UTC(new Date(a).getUTCFullYear() + 1, 0, 1));
    const hours = parse(
      await query([
        ["select", "jaam_kood,aegrida_nimi,timeline_ts_utc,timeline_ts_local,vaartus"],
        ["jaam_kood", `eq.${code}`],
        ["timeline_ts_utc", `gte.${stamp(a - CONTEXT_MS)}`],
        ["timeline_ts_utc", `lt.${stamp(b + CONTEXT_MS)}`],
        ["order", "timeline_ts_utc"],
      ]),
      code,
    );
    const inside = hours.filter(({ time }) => time >= a && time < b);
    if (!inside.length) await confirmEmpty(a, b);
    const lines = filled(hours);
    for (const { time, cm } of inside) {
      const replaced = new Date(time).getUTCFullYear() <= checked.through;
      out.push({
        time: time + HOUR_MS / 2,
        level: Math.round(cm * 10 - 5000) / 1000,
        // A filled hour the agency hasn't checked stays preliminary, so the refetch reads it again.
        flag: Math.max(
          replaced ? Flag.good : Flag.preliminary,
          lines.has(time) ? Flag.interpolated : Flag.good,
        ) as Flag,
      });
    }
    a = b;
  }
  return out;
}

/** How far behind the service can run before an empty answer is an outage. */
const LATE_MS = 5 * DAY_MS;

/** Throws where the service holds no coastal station's values over [a, b), since it then lost them all. */
async function confirmEmpty(a: number, b: number): Promise<void> {
  if (a > Date.now() - LATE_MS) return;
  const others = await query(
    [
      ["select", "jaam_kood,timeline_ts_utc"],
      COASTAL,
      WITH_VALUE,
      ["timeline_ts_utc", `gte.${stamp(a)}`],
      ["timeline_ts_utc", `lt.${stamp(b)}`],
      ["limit", "1"],
    ],
    { whole: false },
  );
  if (!others.length)
    throw new Error(`The agency's service has no coastal levels at all from ${stamp(a)}`);
}

const DESCRIBED = "jaam_kood,jaam_nimi,jaam_laiuskraad,jaam_pikkuskraad,timeline_ts_utc";
const LISTED_MS = 7 * DAY_MS;
/** A station silent for longer is `inactive`. */
const ACTIVE_MS = 60 * DAY_MS;

/** Every coastal station, as its newest value describes it: the service has no station list. The canary looks for new ones. */
export async function stations(): Promise<ListedStation[]> {
  const latest = new Map<string, Record<string, unknown>>();
  const recent = await query([
    ["select", DESCRIBED],
    COASTAL,
    WITH_VALUE,
    ["timeline_ts_utc", `gte.${stamp(Date.now() - LISTED_MS)}`],
    ["order", "timeline_ts_utc.desc,jaam_kood"],
  ]);
  for (const row of recent) {
    const code = String(row.jaam_kood);
    if (!latest.has(code)) latest.set(code, row);
  }
  for (const code of Object.keys(RELAYS)) {
    if (latest.has(code)) continue;
    const [row] = await query(
      [
        ["select", DESCRIBED],
        ["jaam_kood", `eq.${code}`],
        WITH_VALUE,
        ["order", "timeline_ts_utc.desc"],
        ["limit", "1"],
      ],
      { whole: false },
    );
    if (!row) throw new Error(`The agency's service has no levels for station ${code}`);
    latest.set(code, row);
  }
  return [...latest]
    .map(([code, row]): ListedStation => {
      const { jaam_nimi: name, jaam_laiuskraad: lat, jaam_pikkuskraad: lon } = row;
      const newest = timeOf(row.timeline_ts_utc);
      const relay = RELAYS[code];
      if (
        !relay ||
        String(row.jaam_kood) !== code ||
        typeof name !== "string" ||
        typeof lat !== "number" ||
        typeof lon !== "number" ||
        !Number.isFinite(newest)
      )
        throw new Error(`The agency describes station ${code} as ${JSON.stringify(row)}`);
      return {
        ...stationDefaults(metadata),
        id: `${metadata.id}/${code}`,
        source_id: code,
        name,
        lat,
        lon,
        country_code: "EE",
        kind: "coastal",
        interval_s: HOUR_MS / 1000,
        datum: DATUM,
        datums: {},
        products: ["levels"],
        first: null,
        last: null,
        tide_station: null,
        same_as: [`cmems/${relay}`],
        status: newest > Date.now() - ACTIVE_MS ? "active" : "inactive",
        live: false,
        min_interval_s: null,
        source_url: metadata.url,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** The codes of the stations with a level at `hour` whose full names say they're coastal, as `rannikujaam` does. */
export async function coastalCodes(hour: Date): Promise<string[]> {
  const rows = await query(
    [
      ["select", "jaam_kood"],
      ["jaam_taisnimi", "ilike.*rannik*"],
      ["timeline_ts_utc", `eq.${stamp(hour.getTime())}`],
    ],
    // A search by name takes half the service's one-minute limit already, and counting doubles it.
    { whole: false },
  );
  return rows.map((row) => String(row.jaam_kood));
}

/** The fewest values, of ten days' 240, that can tell a station's telemetry from checked data. */
const SHARE_VALUES = 48;

/**
 * Each station's share of values over the first ten days of `year` given to a
 * hundredth of a centimeter, as about nine in ten telemetry values are, and at
 * some stations no checked one is.
 */
export async function telemetryShares(year: number): Promise<Map<string, number>> {
  const start = Date.UTC(year, 0, 1);
  const rows = await query([
    ["select", "jaam_kood,vaartus"],
    COASTAL,
    ["timeline_ts_utc", `gte.${stamp(start)}`],
    ["timeline_ts_utc", `lt.${stamp(start + 10 * DAY_MS)}`],
    WITH_VALUE,
  ]);
  const shares = new Map<string, number>();
  for (const [code, own] of Map.groupBy(rows, (row) => String(row.jaam_kood))) {
    const tenths = own.map((row) => Number(row.vaartus) * 10);
    const finer = tenths.filter((v) => Math.abs(v - Math.round(v)) > 1e-6);
    if (own.length >= SHARE_VALUES) shares.set(code, finer.length / own.length);
  }
  if (!shares.size)
    throw new Error(
      `The agency's service has ${rows.length} values in early ${year}: no station has enough values to tell checked data by`,
    );
  return shares;
}

export const source: Source = {
  metadata,
  // The poller doesn't read the source, so the refetch brings in every station's new months too.
  // The agency may replace the newest checked year at some stations after others, and its values,
  // stored as final, aren't in `preliminary`.
  schedule: {
    refetch: (today) => [
      ["all", firstOfMonth(today, -2), firstOfMonth(today, 1), "--with-inactive"],
      ["all", `${checked.through}`, `${checked.through + 1}`, "--refetch", "--with-inactive"],
      ["preliminary", `${yearOf(today) - REFETCH_YEARS}`, firstOfMonth(today, 1)],
    ],
  },
  stations,
  hourlyMeans: () => true,
  observations: (s, start, end) => levels(s.source_id, start, end),
};
