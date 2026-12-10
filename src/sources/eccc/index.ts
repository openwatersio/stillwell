import { parseInstant } from "../../api/levels.ts";
import { csvFields } from "../../csv.ts";
import { DatumChanged } from "../../epochs.ts";
import { getJson, getText } from "../../http.ts";
import {
  Flag,
  stationDefaults,
  type Kind,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
  type Station,
} from "../../schema.ts";
import { possible } from "../../span.ts";

const GEOMET = "https://api.weather.gc.ca/collections/hydrometric-stations/items";
const OFFICE = "https://wateroffice.ec.gc.ca";
const DATAMART = "https://dd.weather.gc.ca/today/hydrometric/csv";
const STATION_ID = /^\d{2}[A-Z]{2}[A-Z0-9]\d{2}$/;
const PROVINCES = new Set([
  "AB",
  "BC",
  "MB",
  "NB",
  "NL",
  "NS",
  "NT",
  "NU",
  "ON",
  "PE",
  "QC",
  "SK",
  "YT",
]);

export const metadata: SourceMetadata = {
  id: "eccc",
  name: "Environment and Climate Change Canada Hydrometric Observations",
  url: OFFICE,
  license: {
    id: "ECCC-Data-Server-End-Use",
    name: "Environment and Climate Change Canada Data Server End-use Licence",
    url: "https://eccc-msc.github.io/open-data/licence/readme_en/",
    commercial_use: true,
    redistribution: true,
  },
  attribution: "Data Source: Environment and Climate Change Canada",
  // The Datamart hydrometric format guide links to this form under Support.
  contact: { url: "https://weather.gc.ca/mainmenu/water_contact_us_e.html" },
  terms:
    "Credit Environment and Climate Change Canada and the named contributor, where applicable.",
  hourly: true,
  finalizes: false,
  settles_after_months: 1,
  settles_basis: "decided",
};

interface StationFeature {
  geometry: { type: string; coordinates: number[] } | null;
  properties: {
    STATION_NUMBER: string;
    STATION_NAME: string;
    CONTRIBUTOR_EN?: string | null;
    PROV_TERR_STATE_LOC: string;
    VERTICAL_DATUM: string | null;
    STATUS_EN: string;
    REAL_TIME: number;
  };
}

type Delivery = {
  province: string;
  reported_datum: string | null;
};

type Gauge = Pick<Station, "id" | "source_id" | "datum">;

const verticalDatum = (value: string | null) => {
  const name = value?.trim();
  if (name === "ASSUMED DATUM" || name === "ARBITRAIRE") return "GAGE";
  if (name === "INTERNATIONAL GREAT LAKES DATUM (1985)") return "IGLD";
  return name || null;
};

function stationKind(name: string): Kind | null {
  const water = name.split(/\s(?:AT|NEAR|ABOVE|BELOW|À|PRÈS DE|EN AMONT|EN AVAL)\s/i, 1)[0]!;
  if (/\b(LAKE|LAC|RESERVOIR|RÉSERVOIR)\b/i.test(water)) return "lake";
  if (/\b(RIVER|RIVIÈRE|RIVIERE|CREEK|RUISSEAU|BROOK)\b/i.test(water)) return "river";
  return null;
}

async function catalog(): Promise<StationFeature[]> {
  const data = await getJson<{ features: StationFeature[]; numberMatched: number }>(
    `${GEOMET}?limit=10000&f=json`,
    { fresh: true, timeout: 45 },
  );
  if (
    !Array.isArray(data.features) ||
    !data.features.length ||
    data.features.length !== data.numberMatched
  )
    throw new Error("ECCC did not return its complete hydrometric station catalog");
  const canadian = data.features.filter(
    ({ properties }) =>
      STATION_ID.test(properties.STATION_NUMBER) && PROVINCES.has(properties.PROV_TERR_STATE_LOC),
  );
  const ids = new Set(canadian.map(({ properties }) => properties.STATION_NUMBER));
  if (ids.size !== canadian.length) throw new Error("ECCC returned duplicate station IDs");
  return canadian;
}

async function stations(): Promise<(ListedStation & Delivery)[]> {
  const listed: (ListedStation & Delivery)[] = [];
  for (const { geometry, properties: p } of await catalog()) {
    const id = p.STATION_NUMBER;
    if (p.REAL_TIME !== 1) continue;
    const datum = verticalDatum(p.VERTICAL_DATUM);
    const [lon, lat] = geometry?.type === "Point" ? geometry.coordinates : [];
    if (
      lat === undefined ||
      lon === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      throw new Error(`ECCC station ${id} has invalid coordinates`);
    listed.push({
      ...stationDefaults(metadata),
      attribution: [metadata.attribution, p.CONTRIBUTOR_EN?.trim()].filter(Boolean).join("; "),
      id: `eccc/${id}`,
      source_id: id,
      name: p.STATION_NAME,
      lat,
      lon,
      country_code: "CA",
      kind: stationKind(p.STATION_NAME),
      interval_s: null,
      datum,
      datums: {},
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: [],
      status: p.STATUS_EN === "Active" ? "active" : "inactive",
      live: datum !== null,
      min_interval_s: 3600,
      source_url: `${OFFICE}/station_metadata/reference_index_e.html?stnNum=${id}`,
      province: p.PROV_TERR_STATE_LOC,
      reported_datum: datum,
    });
  }
  return listed.sort((a, b) => a.id.localeCompare(b.id));
}

function delivery(station: Gauge): Delivery {
  const { province, reported_datum } = station as Gauge & Delivery;
  if (!STATION_ID.test(station.source_id) || !PROVINCES.has(province))
    throw new Error(`ECCC station ${station.id} has invalid delivery metadata`);
  if (reported_datum === null) throw new Error(`ECCC ${station.id} has no current catalog datum`);
  if (station.datum !== reported_datum)
    throw new Error(`ECCC ${station.id} publishes ${reported_datum}, requested ${station.datum}`);
  return { province, reported_datum };
}

function* lines(text: string): IterableIterator<string> {
  for (let start = 0; start < text.length;) {
    const next = text.indexOf("\n", start);
    const end = next === -1 ? text.length : next;
    yield text.slice(start, end).trim();
    start = end + 1;
  }
}

export function* csvRows(text: string, header: string): IterableIterator<string[]> {
  const rows = lines(text);
  for (let row = rows.next(); !row.done; row = rows.next()) {
    if (row.value.startsWith("#") || !row.value) continue;
    if (!row.value.startsWith(header))
      throw new Error(`Unexpected ECCC CSV header: ${row.value.slice(0, 150)}`);
    const width = csvFields(row.value).length;
    for (const line of rows) {
      if (!line) continue;
      if (
        line.includes('"') &&
        !/^(?:"(?:[^"]|"")*"|[^,"]*)(?:,(?:"(?:[^"]|"")*"|[^,"]*))*$/.test(line)
      )
        throw new Error("Invalid quoted ECCC CSV row");
      const fields = csvFields(line);
      if (fields.length !== width)
        throw new Error(`ECCC CSV row has ${fields.length} fields, expected ${width}`);
      yield fields;
    }
    return;
  }
  throw new Error(`ECCC CSV is missing its ${header} header`);
}

export function add(
  rows: Map<number, Observation>,
  date: string | undefined,
  value: string | undefined,
  flag: Flag,
  from: number,
  until: number,
  rejectConflicts = false,
): void {
  const time = date && /(?:Z|[+-]\d\d:\d\d)$/.test(date) ? parseInstant(date) : null;
  if (time === null) throw new Error(`Invalid ECCC stage timestamp ${date}`);
  if (!value?.trim()) return;
  const level = Number(value);
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()) ||
    !Number.isFinite(Math.fround(level))
  )
    throw new Error(`Invalid ECCC stage value ${value}`);
  if (time < from || time >= until) return;
  const previous = rows.get(time);
  if (
    rejectConflicts &&
    previous &&
    previous.level !== level &&
    possible(previous.level) &&
    possible(level)
  )
    throw new Error(`Conflicting ECCC stage values at ${date}`);
  if (
    !previous ||
    (possible(level) !== possible(previous.level) ? possible(level) : flag <= previous.flag)
  )
    rows.set(time, { time, level, flag });
}

export async function recent(
  stations: Gauge[],
  start: Date,
  end: Date,
): Promise<Map<string, Observation[] | Error>> {
  const from = start.getTime();
  const until = end.getTime();
  const byProvince = new Map<string, Gauge[]>();
  const output = new Map<string, Observation[] | Error>();
  if (!stations.length) return output;
  const currentDatums = new Map(
    (await catalog()).map(({ properties }) => [
      properties.STATION_NUMBER,
      verticalDatum(properties.VERTICAL_DATUM),
    ]),
  );
  for (const station of stations) {
    try {
      const { province, reported_datum } = delivery(station);
      const currentDatum = currentDatums.get(station.source_id);
      if (!currentDatum) throw new Error(`ECCC ${station.id} has no current catalog datum`);
      if (currentDatum !== reported_datum)
        throw new DatumChanged(`ECCC ${station.id} now publishes ${currentDatum}`, currentDatum);
      if (!byProvince.has(province)) byProvince.set(province, []);
      byProvince.get(province)!.push(station);
    } catch (error) {
      output.set(station.id, error as Error);
    }
  }
  await Promise.all(
    [...byProvince].map(async ([province, group]) => {
      const rows = new Map(
        group.map((station) => [station.source_id, new Map<number, Observation>()]),
      );
      try {
        const csv = await getText(
          `${DATAMART}/${province}/hourly/${province}_hourly_hydrometric.csv`,
          { fresh: true, timeout: 45 },
        );
        for (const [id, time, level, , , quality] of csvRows(
          csv,
          "ID,Date,Water Level / Niveau d'eau (m),Grade,Symbol / Symbole,QA/QC,",
        )) {
          const values = rows.get(id!);
          if (!values) continue;
          // The Datamart format guide defines 4 as approved and reserves Grade and Symbol.
          const station = `eccc/${id}`;
          try {
            add(values, time, level, quality === "4" ? Flag.good : Flag.preliminary, from, until);
          } catch (error) {
            output.set(station, error as Error);
          }
        }
        for (const station of group)
          if (!output.has(station.id))
            output.set(
              station.id,
              [...rows.get(station.source_id)!.values()].sort((a, b) => a.time - b.time),
            );
      } catch (error) {
        for (const station of group) output.set(station.id, error as Error);
      }
    }),
  );
  return output;
}

export const source: Source = {
  metadata,
  stations,
  pollOnly: () => true,
  recent,
  recentKeepsStored: true,
  sweepsWhole: true,
};
