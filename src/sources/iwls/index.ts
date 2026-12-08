import { parseInstant } from "../../api/levels.ts";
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
import { DAY_MS } from "../canary.ts";
import { firstOfMonth } from "../schedule.ts";

const API = "https://api-iwls.dfo-mpo.gc.ca/api/v1";
const SITE = "https://www.tides.gc.ca/en";
const OBSERVED = "wlo";
const OWNER = "CHS-SHC";
const ID = /^[a-f0-9]{24}$/;
const CODE = /^\d{5}$/;
const DATUM = "CD";
const CHART_DATUM_STATEMENT =
  "The information contained in this product is established under the CD datum.";
const CHUNK_MS = 30 * DAY_MS;

export const metadata: SourceMetadata = {
  id: "iwls",
  name: "Canadian Hydrographic Service Integrated Water Level System",
  url: `${SITE}/web-services-offered-canadian-hydrographic-service`,
  license: {
    id: "LicenseRef-CHS-IWLS",
    name: "Canadian Hydrographic Service Tides, Currents and Water Levels Licence Agreement",
    url: "https://tides.gc.ca/en/licence-agreement",
    commercial_use: false,
    // Stillwell applies section 10 to its non-commercial research distribution.
    redistribution: true,
  },
  attribution:
    "Canadian Hydrographic Service, Fisheries and Oceans Canada, Integrated Water Level System. Crown copyright.",
  // The CHS web services page publishes this address for IWLS inquiries.
  contact: { email: "chsinfo@dfo-mpo.gc.ca" },
  prominent_notice: true,
  freeform_query: false,
  terms: [
    "This product is not to be used for navigation.",
    "This product was made by or for the User Open Waters and contains intellectual property (Data) of the Canadian Hydrographic Service of the Department of Fisheries and Oceans.",
    "The copyrights in the Data are and remain the property of His Majesty the King in Right of Canada and shall not be sold, licensed, leased, assigned or given to a third party.",
    "The incorporation of the Data in this product does not constitute an endorsement or an approval of this product by the Canadian Hydrographic Service, the Department of Fisheries and Oceans or His Majesty the King in Right of Canada",
  ].join("\n\n"),
  chart_datum: DATUM,
  hourly: false,
  finalizes: true,
};

interface Series {
  id: string;
  code: string;
  owner: string;
}

interface CatalogStation {
  id: string;
  code: string;
  officialName: string;
  latitude: number;
  longitude: number;
  operating: boolean;
  provinceCode?: string;
  timeSeries?: Series[];
}

interface Details extends CatalogStation {
  isTidal?: boolean;
  waterBody?: string;
  datums?: { code: string; offset: number }[];
}

interface Holding {
  timeSeriesId: string;
  dataHoldings: { dateStart: string; dateEnd: string }[];
}

interface Reading {
  eventDate: string;
  timeSeriesId: string;
  qcFlagCode?: string;
  reviewed?: boolean;
  value?: number | null;
}

type IwlsStation = ListedStation & { iwls_id: string; series_id: string };

const KINDS = new Map<string, Kind>([
  ["LAKE", "lake"],
  ["RIVER", "river"],
  ["BAY", "coastal"],
  ["STRAIT", "coastal"],
  ["GULF", "coastal"],
  ["INLET", "coastal"],
]);

let nextRequest = 0;
async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextRequest);
  nextRequest = slot + 2100;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

const request = { pace, fresh: true, timeout: 30 };
const observed = (station: CatalogStation) =>
  station.timeSeries?.find((series) => series.code === OBSERVED && series.owner === OWNER);

export async function listStations(
  code?: string,
  previous: Station[] = [],
): Promise<IwlsStation[]> {
  if (code !== undefined && !CODE.test(code)) throw new Error(`Invalid IWLS station code: ${code}`);
  const query = code ? `code=${code}` : `time-series-code=${OBSERVED}`;
  const candidates = await getJson<CatalogStation[]>(`${API}/stations?${query}`, request);
  if (!Array.isArray(candidates) || !candidates.length)
    throw new Error("Empty IWLS station catalogue");

  const stations: IwlsStation[] = [];
  const codes = new Set<string>();
  const known = new Set(previous.map((station) => station.source_id));
  for (const candidate of candidates) {
    const series = observed(candidate);
    if (!series || candidate.provinceCode === "USA" || (code && candidate.code !== code)) continue;
    if (
      !ID.test(candidate.id) ||
      !CODE.test(candidate.code) ||
      !ID.test(series.id) ||
      codes.has(candidate.code)
    )
      throw new Error(`Invalid or duplicate IWLS station ${candidate.code}`);
    codes.add(candidate.code);
    const details = await getJson<Details>(`${API}/stations/${candidate.id}/metadata`, request);
    if (
      details.id !== candidate.id ||
      details.code !== candidate.code ||
      observed(details)?.id !== series.id
    )
      throw new Error(`IWLS station and observation metadata disagree for ${candidate.code}`);
    const kind =
      KINDS.get(details.waterBody ?? "") ?? (details.isTidal === true ? "coastal" : null);
    if (!kind) {
      if (known.has(candidate.code))
        throw new Error(`Unknown IWLS water body for ${candidate.code}`);
      continue;
    }

    const sourceUrl = `${SITE}/stations/${candidate.code}`;
    const page = await getText(sourceUrl, request);
    if (!page.includes(CHART_DATUM_STATEMENT)) {
      if (known.has(candidate.code)) throw new Error(`Unverified IWLS datum for ${candidate.code}`);
      continue;
    }
    const { latitude, longitude, officialName } = details;
    if (
      !officialName ||
      !Number.isFinite(latitude) ||
      Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180
    )
      throw new Error(`Invalid IWLS coordinates or name for ${candidate.code}`);

    const datums = Object.fromEntries(
      (details.datums ?? [])
        .filter(
          ({ code, offset }) =>
            code !== "CD" &&
            code !== "UNKNOWN" &&
            /^[A-Z0-9_]+$/.test(code) &&
            Number.isFinite(offset),
        )
        .map(({ code, offset }) => [code, offset]),
    );
    stations.push({
      ...stationDefaults(metadata),
      id: `iwls/${candidate.code}`,
      source_id: candidate.code,
      iwls_id: candidate.id,
      series_id: series.id,
      name: officialName,
      lat: latitude,
      lon: longitude,
      country_code: "CA",
      kind,
      interval_s: 3600,
      datum: DATUM,
      datums,
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: [],
      status: details.operating ? "active" : "inactive",
      live: false,
      min_interval_s: null,
      source_url: sourceUrl,
    });
  }
  if (!stations.length) throw new Error("No IWLS station with CHS observations on chart datum");
  return stations.sort((a, b) => a.source_id.localeCompare(b.source_id));
}

function instant(value: string): number {
  const time = typeof value === "string" && value.endsWith("Z") ? parseInstant(value) : null;
  if (time === null) throw new Error(`Invalid IWLS UTC timestamp ${value}`);
  return time;
}

const checkedHoldings = new Map<string, Promise<[number, number][]>>();

function coverage(id: string, seriesId: string, code: string): Promise<[number, number][]> {
  const existing = checkedHoldings.get(seriesId);
  if (existing) return existing;
  const pending = getText(`${SITE}/stations/${code}`, request)
    .then((page) => {
      if (!page.includes(CHART_DATUM_STATEMENT))
        throw new Error(`Unverified IWLS datum for ${code}`);
      return getJson<Holding[]>(`${API}/stations/${id}/holdings`, request);
    })
    .then((entries) => {
      if (!Array.isArray(entries)) throw new Error(`Invalid IWLS holdings for ${id}`);
      const observed = entries.filter((entry) => entry.timeSeriesId === seriesId);
      if (!observed.length)
        throw new Error(`Missing IWLS holdings for observed series ${seriesId}`);
      return observed.flatMap((entry) =>
        entry.dataHoldings.map(({ dateStart, dateEnd }): [number, number] => {
          const from = instant(dateStart);
          const through = instant(dateEnd);
          if (through < from) throw new Error(`Reversed IWLS holding for ${id}`);
          return [from, through + 1];
        }),
      );
    })
    .catch((error) => {
      checkedHoldings.delete(seriesId);
      throw error;
    });
  checkedHoldings.set(seriesId, pending);
  return pending;
}

export const source: Source = {
  metadata,
  stations: (previous) => listStations(undefined, previous),
  // The preliminary job can't add new gauges or years. Fetch the recent closed
  // months for active gauges, then look farther back for changes to earlier flags.
  schedule: {
    refetch: (today) => [
      ["all", firstOfMonth(today, -2), firstOfMonth(today), "--refetch"],
      [
        "preliminary",
        firstOfMonth(today, -36),
        firstOfMonth(today, -2),
        "--shard",
        `${(today.getUTCMonth() % 3) + 1}/3`,
      ],
    ],
  },
  seriesChanged(previous, listed) {
    const was = previous as Partial<IwlsStation>;
    const now = listed as Partial<IwlsStation>;
    if (was.iwls_id && was.iwls_id !== now.iwls_id)
      return `IWLS station identifier changed from ${was.iwls_id} to ${now.iwls_id}`;
    if (was.series_id && was.series_id !== now.series_id)
      return `IWLS observed series changed from ${was.series_id} to ${now.series_id}`;
    for (const datum of ["CGVD28", "CGVD2013", "IGLD85", "IGLD1955"]) {
      const before = previous.datums[datum];
      const after = listed.datums[datum];
      if (
        before !== undefined &&
        after !== undefined &&
        Math.round(Math.abs(after - before) * 1000) > 10
      )
        return `IWLS ${datum} offset changed from ${before} m to ${after} m`;
    }
    return null;
  },
  // A clipped holding or a partial answer is not evidence CHS withdrew earlier values.
  keepsStored: true,
  async observations(station, start, end) {
    const { iwls_id: id, series_id: seriesId } = station as Partial<IwlsStation>;
    if (
      !id ||
      !ID.test(id) ||
      !seriesId ||
      !ID.test(seriesId) ||
      !CODE.test(station.source_id) ||
      station.datum !== DATUM
    )
      throw new Error(`Unverified IWLS station, observed series or datum: ${station.id}`);

    const rows = new Map<number, Observation>();
    let nullCount = 0;
    let firstNull: string | undefined;
    for (const [since, through] of await coverage(id, seriesId, station.source_id)) {
      const until = Math.min(end.getTime(), through);
      for (let from = Math.max(start.getTime(), since); from < until;) {
        const to = Math.min(from + CHUNK_MS, until);
        const query = new URLSearchParams({
          "time-series-code": OBSERVED,
          resolution: "SIXTY_MINUTES",
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
        });
        const readings = await getJson<Reading[]>(`${API}/stations/${id}/data?${query}`, request);
        if (!Array.isArray(readings)) throw new Error(`Invalid IWLS response for ${station.id}`);
        for (const reading of readings) {
          const time = instant(reading.eventDate);
          if (reading.timeSeriesId !== seriesId)
            throw new Error(`Unexpected IWLS series at ${station.id}`);
          if (time < from || time >= to) continue;
          if (reading.value === null) {
            nullCount++;
            firstNull ??= reading.eventDate;
            continue;
          }
          if (typeof reading.value !== "number" || !Number.isFinite(Math.fround(reading.value)))
            throw new Error(`Invalid IWLS level at ${reading.eventDate}`);
          const flag =
            reading.qcFlagCode === "3"
              ? Flag.suspect
              : reading.qcFlagCode === "1"
                ? reading.reviewed === true
                  ? Flag.good
                  : Flag.preliminary
                : reading.qcFlagCode === "2"
                  ? Flag.preliminary
                  : Flag.bad;
          const previous = rows.get(time);
          if (previous && previous.level !== reading.value)
            throw new Error(`Conflicting IWLS levels at ${reading.eventDate}`);
          rows.set(time, {
            time,
            level: reading.value,
            flag: Math.max(previous?.flag ?? flag, flag) as Flag,
          });
        }
        from = to;
      }
    }
    if (firstNull)
      console.warn(
        `IWLS skipped ${nullCount} null readings for ${station.id}, first at ${firstNull}`,
      );
    return [...rows.values()].sort((a, b) => a.time - b.time);
  },
};
