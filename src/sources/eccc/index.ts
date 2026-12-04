import { parseInstant } from "../../api/levels.ts";
import { csvFields } from "../../csv.ts";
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
import { inSpan, possible } from "../../span.ts";

const GEOMET = "https://api.weather.gc.ca/collections/hydrometric-stations/items";
const ARCHIVE =
  "https://collaboration.cmc.ec.gc.ca/cmc/hydrometrics/www/UnitValueData/Stage/corrected";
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
const DAY_MS = 86_400_000;

export const metadata: SourceMetadata = {
  id: "eccc",
  name: "Environment and Climate Change Canada Hydrometric Observations",
  url: OFFICE,
  license: {
    id: "ECCC-Data-Server-End-Use",
    name: "Environment and Climate Change Canada Data Server End-use Licence",
    url: "https://eccc-msc.github.io/open-data/licence/readme_en/",
    // The Datamart licence is explicit. The bulk archive's redistribution terms are unconfirmed.
    commercial_use: false,
    redistribution: false,
  },
  attribution: "Data Source: Environment and Climate Change Canada",
  // The Datamart hydrometric format guide links to this form under Support.
  contact: { url: "https://weather.gc.ca/mainmenu/water_contact_us_e.html" },
  terms:
    "The Datamart feed uses the ECCC Data Server End-use Licence. Wateroffice permits copying with credit and reserves raw-data resale. Redistribution terms for the bulk Unit Value Data archive are unconfirmed.",
  hourly: true,
  finalizes: true,
  skip_empty: true,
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
  corrected_file: string | null;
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

async function stations(): Promise<(ListedStation & Delivery)[]> {
  const data = await getJson<{ features: StationFeature[]; numberMatched: number }>(
    `${GEOMET}?limit=10000&f=json`,
    { fresh: true },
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
  const files = new Map<string, { file: string; modified: string }>();
  const basins = new Set(canadian.map(({ properties }) => properties.STATION_NUMBER.slice(0, 2)));
  await Promise.all(
    [...basins].map(async (basin) => {
      const listing = await getText(`${ARCHIVE}/${basin}/`, { fresh: true });
      // A station can have older exports with different start dates, so select by publication time.
      const entries = [
        ...listing.matchAll(
          /href="(Stage\.Working@([A-Z0-9]{7})\.\d{8}_corrected\.csv\.xz)"[^<]*<\/a><\/td><td align="right">(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/g,
        ),
      ];
      if (!entries.length || !/<\/body>\s*<\/html>\s*$/i.test(listing))
        throw new Error(
          `ECCC did not return a complete corrected stage listing for basin ${basin}`,
        );
      for (const [, file, id, modified] of entries) {
        if (!ids.has(id!)) continue;
        const existing = files.get(id!);
        if (!id!.startsWith(basin) || (existing?.modified === modified && existing?.file !== file))
          throw new Error(`Ambiguous ECCC corrected stage file for ${id}`);
        if (!existing || modified! > existing.modified)
          files.set(id!, { file: file!, modified: modified! });
      }
    }),
  );

  const listed: (ListedStation & Delivery)[] = [];
  for (const { geometry, properties: p } of canadian) {
    const id = p.STATION_NUMBER;
    const corrected_file = files.get(id)?.file ?? null;
    const live = p.REAL_TIME === 1;
    const datum = verticalDatum(p.VERTICAL_DATUM);
    if (!live && !corrected_file) continue;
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
      live: live && datum !== null,
      min_interval_s: 3600,
      source_url: `${OFFICE}/station_metadata/reference_index_e.html?stnNum=${id}`,
      province: p.PROV_TERR_STATE_LOC,
      corrected_file,
      reported_datum: datum,
    });
  }
  return listed.sort((a, b) => a.id.localeCompare(b.id));
}

function delivery(station: Gauge): Delivery {
  const { province, corrected_file, reported_datum } = station as Gauge & Delivery;
  if (!STATION_ID.test(station.source_id) || !PROVINCES.has(province))
    throw new Error(`ECCC station ${station.id} has invalid delivery metadata`);
  if (reported_datum === null) throw new Error(`ECCC ${station.id} has no current catalog datum`);
  if (station.datum !== reported_datum)
    throw new Error(`ECCC ${station.id} publishes ${reported_datum}, requested ${station.datum}`);
  return { province, corrected_file, reported_datum };
}

function* lines(text: string): IterableIterator<string> {
  for (let start = 0; start < text.length;) {
    const next = text.indexOf("\n", start);
    const end = next === -1 ? text.length : next;
    yield text.slice(start, end).trim();
    start = end + 1;
  }
}

function* csvRows(text: string, header: string | RegExp): IterableIterator<string[]> {
  const rows = lines(text);
  for (let row = rows.next(); !row.done; row = rows.next()) {
    if (row.value.startsWith("#") || !row.value) continue;
    if (!(typeof header === "string" ? row.value.startsWith(header) : header.test(row.value)))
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

const isApproved = (approval: string | undefined) => /^Approved(?:\/|$)/.test(approval ?? "");

function unitFlag(approved: boolean, grade: string | undefined): Flag {
  if (grade === "-2") return Flag.bad;
  if (grade === "10" || grade === "20" || grade === "30" || grade === "40") return Flag.suspect;
  if (grade && !["-1", "0", "50"].includes(grade)) return Flag.preliminary;
  return approved ? Flag.good : Flag.preliminary;
}

type Reading = Observation & { approved: boolean; levelFlag: Flag };

const preferQuality = (flag: Flag, previous: Flag) =>
  flag >= Flag.suspect ? flag >= previous : previous < Flag.suspect && flag <= previous;

function add(
  rows: Map<number, Reading>,
  date: string | undefined,
  value: string | undefined,
  flag: Flag,
  from: number,
  until: number,
  approved: boolean,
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
  if (!previous || (!possible(previous.level) && possible(level))) {
    if (previous) inSpan(previous.level, time, previous.flag);
    rows.set(time, { time, level, flag, approved, levelFlag: flag });
    return;
  }
  if (possible(previous.level) && !inSpan(level, time, flag)) return;

  // Approval and the level's own grade stay with the chosen level.
  const preferLevel =
    approved === previous.approved ? preferQuality(flag, previous.levelFlag) : approved;
  rows.set(time, {
    time,
    level: preferLevel ? level : previous.level,
    flag: preferQuality(flag, previous.flag) ? flag : previous.flag,
    approved: preferLevel ? approved : previous.approved,
    levelFlag: preferLevel ? flag : previous.levelFlag,
  });
}

const sorted = (rows: Map<number, Reading>): Observation[] =>
  [...rows.values()]
    .sort((a, b) => a.time - b.time)
    .map(({ time, level, flag }) => ({ time, level, flag }));

let lastArchive: { url: string; text: Promise<string> } | undefined;

async function corrected(id: string, file: string): Promise<string> {
  const match = /^Stage\.Working@([A-Z0-9]{7})\.\d{8}_corrected\.csv\.xz$/.exec(file);
  if (match?.[1] !== id) throw new Error(`Invalid ECCC archive filename for ${id}: ${file}`);
  const url = `${ARCHIVE}/${id.slice(0, 2)}/${file}`;
  if (lastArchive?.url !== url) {
    // shortcut: reuse one decompressed archive for serial backfills, revisit before enabling nationwide runs.
    const text = (async () => {
      const {
        default: { XzReadableStream },
      } = await import("xz-decompress");
      // ECCC republishes corrected exports at the same URL.
      const bytes = Uint8Array.from(
        Buffer.from(await getText(url, { base64: true, fresh: true }), "base64"),
      );
      const result = await new Response(new XzReadableStream(new Blob([bytes]).stream())).text();
      const header = result.slice(0, result.indexOf("ISO 8601 UTC,"));
      if (
        ![...lines(header)].includes(`# Time-series identifier: Stage.Working@${id}`) ||
        !/^# Value units: m\r?$/m.test(header) ||
        !/^# Interpolation type: Instantaneous Values\r?$/m.test(header)
      )
        throw new Error(`Unexpected ECCC corrected stage metadata for ${id}`);
      return result;
    })();
    lastArchive = { url, text };
    void text.catch(() => {
      if (lastArchive?.text === text) lastArchive = undefined;
    });
  }
  return lastArchive.text;
}

const dateParam = (time: number) => new Date(time).toISOString().slice(0, 19).replace("T", " ");

async function observations(station: Station, start: Date, end: Date): Promise<Observation[]> {
  const { corrected_file } = delivery(station);
  const from = start.getTime();
  const until = end.getTime();
  if (until <= from) return [];
  const rows = new Map<number, Reading>();
  if (corrected_file) {
    const text = await corrected(station.source_id, corrected_file);
    for (const [time, , value, approval, grade] of csvRows(
      text,
      /^ISO 8601 UTC,Timestamp \(UTC[+-]\d\d:\d\d\),Value,Approval Level,Grade,/,
    )) {
      const approved = isApproved(approval);
      add(rows, time, value, unitFlag(approved, grade), from, until, approved);
    }
  }

  const now = Date.now();
  const oldest = new Date(now);
  oldest.setUTCMonth(oldest.getUTCMonth() - 18);
  const stop = Math.min(until, now);
  for (let cursor = Math.max(from, oldest.getTime()); cursor < stop;) {
    const next = Math.min(cursor + 31 * DAY_MS, stop);
    const query = new URLSearchParams({
      "stations[]": station.source_id,
      "parameters[]": "46",
      start_date: dateParam(cursor),
      end_date: dateParam(next),
    });
    const csv = await getText(`${OFFICE}/services/real_time_data/csv/inline?${query}`, {
      fresh: true,
    });
    for (const [id, time, parameter, value, , , approval, grade] of csvRows(
      csv,
      "ID,Date,Parameter/Paramètre,Value/Valeur,Qualifier/Qualificatif,Symbol/Symbole,Approval/Approbation,Grade/Classification,",
    )) {
      if (id !== station.source_id || parameter !== "46")
        throw new Error(`Unexpected ECCC Wateroffice series ${id}/${parameter}`);
      const approved = isApproved(approval);
      add(rows, time, value, unitFlag(approved, grade), from, until, approved);
    }
    cursor = next;
  }
  return sorted(rows);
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
  for (const station of stations) {
    try {
      const { province } = delivery(station);
      if (!byProvince.has(province)) byProvince.set(province, []);
      byProvince.get(province)!.push(station);
    } catch (error) {
      output.set(station.id, error as Error);
    }
  }
  await Promise.all(
    [...byProvince].map(async ([province, group]) => {
      const rows = new Map(group.map((station) => [station.source_id, new Map<number, Reading>()]));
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
            const approved = quality === "4";
            add(
              values,
              time,
              level,
              approved ? Flag.good : Flag.preliminary,
              from,
              until,
              approved,
            );
          } catch (error) {
            output.set(station, error as Error);
          }
        }
        for (const station of group)
          if (!output.has(station.id)) output.set(station.id, sorted(rows.get(station.source_id)!));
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
  observations,
  recent,
  recentKeepsStored: true,
};
