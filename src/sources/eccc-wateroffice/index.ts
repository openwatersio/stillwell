import { getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type Station,
} from "../../schema.ts";
import { add, csvRows, source as datamart } from "../eccc/index.ts";
import {
  BACKFILL_START,
  COVERAGE_MIGRATION,
  HANDOFF,
  verifyWaterofficeCoverage,
} from "./coverage.ts";

export { BACKFILL_START, HANDOFF } from "./coverage.ts";

export const ALLISTON = "02ED101";
export const WATEROFFICE_DATUMS: ReadonlyMap<string, string> = new Map([
  [ALLISTON, "GAGE"],
  ["02ED003", "GAGE"],
  ["02HA013", "INTERNATIONAL GREAT LAKES DATUM (1955)"],
  ["05TF004", "CHURCHILL RIVER DATUM (MANITOBA HYDRO)"],
]);
const OFFICE = "https://wateroffice.ec.gc.ca";
const DAY_MS = 86_400_000;

export const metadata: Source["metadata"] = {
  id: "eccc-wateroffice",
  name: "Environment and Climate Change Canada Wateroffice",
  url: OFFICE,
  license: {
    id: "ECCC-Wateroffice",
    name: "Wateroffice Disclaimer for Hydrometric Information",
    url: `${OFFICE}/disclaimer_info_e.html`,
    commercial_use: false,
    redistribution: true,
  },
  attribution: "Environment Canada (Wateroffice)",
  // The Wateroffice disclaimer links to the MSC hydrometric contact form.
  contact: datamart.metadata.contact,
  terms:
    "Credit Environment Canada and the named contributor. Wateroffice prohibits bundling and reselling raw data and permits charging for value-added services.",
  hourly: false,
  finalizes: true,
};

function verifiedStation(catalog: ListedStation[], id: string, datum: string): ListedStation {
  const station = catalog.find(({ source_id }) => source_id === id);
  if (station?.datum !== datum)
    throw new Error(`Wateroffice ${id} backfill requires the verified ${datum} datum`);
  return station;
}

async function stations() {
  const catalog = await datamart.stations();
  for (const [id, datum] of WATEROFFICE_DATUMS) {
    const reported = catalog.find(({ source_id }) => source_id === id)?.datum;
    if (reported !== datum)
      console.warn(
        `Wateroffice ${id}: expected ${datum}, GeoMet reported ${reported ?? "no datum for a live gauge"}`,
      );
  }
  return catalog
    .filter((station) => WATEROFFICE_DATUMS.get(station.source_id) === station.datum)
    .map((station) => ({
      ...station,
      ...stationDefaults(metadata),
      id: `${metadata.id}/${station.source_id}`,
      attribution: `${metadata.attribution}; ${station.attribution}`,
      live: false,
      min_interval_s: null,
      status: "inactive" as const,
      same_as: [station.id],
    }));
}

const dateParam = (time: number) => new Date(time).toISOString().slice(0, 19).replace("T", " ");

function waterofficeFlag(approval: string, grade: string, qualified: boolean): Flag {
  if (grade === "-2") return Flag.bad;
  if (qualified || /^(10|20|30|40)$/.test(grade)) return Flag.suspect;
  if (grade && !["-1", "0", "50"].includes(grade)) return Flag.preliminary;
  return /^(Final|Approved)(?:\/|$)/.test(approval) ? Flag.good : Flag.preliminary;
}

export async function waterofficeStages(
  stationId: string,
  start: Date,
  end: Date,
): Promise<Observation[]> {
  const from = start.getTime();
  const until = end.getTime();
  const rows = new Map<number, Observation>();
  for (let cursor = from; cursor < until;) {
    const next = Math.min(cursor + 31 * DAY_MS, until);
    const query = new URLSearchParams({
      "stations[]": stationId,
      "parameters[]": "46",
      start_date: dateParam(cursor),
      end_date: dateParam(next),
    });
    const csv = await getText(`${OFFICE}/services/real_time_data/csv/inline?${query}`, {
      fresh: true,
      timeout: 45,
    });
    const before = rows.size;
    for (const [
      id,
      time,
      parameter,
      value,
      qualifier,
      symbol,
      approval,
      grade,
      qualifiers,
    ] of csvRows(
      csv,
      "ID,Date,Parameter/Paramètre,Value/Valeur,Qualifier/Qualificatif,Symbol/Symbole,Approval/Approbation,Grade/Classification,Qualifiers/Qualificatifs",
    )) {
      if (id !== stationId || parameter !== "46")
        throw new Error(`Unexpected ECCC Wateroffice series ${id}/${parameter}`);
      const flag = waterofficeFlag(
        approval!.trim(),
        grade!.trim(),
        !!(qualifier?.trim() || symbol?.trim() || qualifiers?.trim()),
      );
      add(rows, time, value, flag, cursor, next, true);
    }
    if (next - cursor >= DAY_MS && rows.size === before)
      throw new Error(`Wateroffice returned no ${stationId} stages from ${dateParam(cursor)}`);
    cursor = next;
  }
  return [...rows.values()].sort((a, b) => a.time - b.time);
}

export function waterofficeWindowStart() {
  const now = new Date(Date.now());
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() - 18;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Math.max(
    Date.parse(BACKFILL_START),
    Date.UTC(year, month, Math.min(now.getUTCDate(), lastDay) + 1),
  );
}

async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  const datum = WATEROFFICE_DATUMS.get(station.source_id);
  if (datum === undefined)
    throw new Error(`Wateroffice backfill is not configured for ${station.source_id}`);
  if (station.datum !== datum)
    throw new Error(
      `Wateroffice ${station.source_id} backfill requires the verified ${datum} datum`,
    );
  const from = Math.max(start.getTime(), waterofficeWindowStart());
  const until = Math.min(end.getTime(), HANDOFF);
  if (from >= until) return [];
  verifiedStation(await datamart.stations(), station.source_id, datum);
  const rows = await waterofficeStages(station.source_id, new Date(from), new Date(until));
  // Refetches merge later source revisions even when Wateroffice omits previously served rows.
  if (process.env.STILLWELL_MIGRATION === COVERAGE_MIGRATION)
    verifyWaterofficeCoverage(station.source_id, from, until, rows);
  return rows;
}

export const source: Source = {
  metadata,
  stations,
  observations,
  keepsStored: true,
  recordSpan: () => ({ first: BACKFILL_START, last: new Date(HANDOFF - 1).toISOString() }),
};
