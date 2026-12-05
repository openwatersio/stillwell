import type { Kind } from "../schema.ts";
import { SOURCE_ID } from "../sources/ids.ts";
import type { Catalog, CatalogStation } from "./catalog.ts";
import { NOTICE, type ParamError } from "./levels.ts";

/** The list's response: its stations, the credits they ask for, and the notice every data response carries. */
export interface StationList {
  stations: StationSummary[];
  attribution: string[];
  notice: string;
}

/** A station as the list gives it. */
export interface StationSummary {
  id: string;
  source: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  country_code: string | null;
  kind: Kind | null;
  status: "active" | "inactive" | null;
  live: boolean;
  interval_s: number | null;
  first: string | null;
  last: string | null;
  tide_station: string | null;
}

const KINDS: readonly string[] = ["coastal", "estuary", "lake", "river"] satisfies Kind[];
/** The filters the list answers. */
const SERVED = ["kind", "live", "maxResults", "source", "status", "tide_station"];
/** The filters the list refuses until it serves them. */
const UNSERVED = ["bbox", "latitude", "longitude", "maxDistance", "query"];
/** Every parameter the list knows. */
const KNOWN: readonly string[] = [...SERVED, ...UNSERVED];

/** How long a list is cached for, in seconds: as long as a recent range of levels at most. */
export const STATIONS_MAX_AGE_S = 300;

const DEFAULT_RESULTS = 10;
const MAX_RESULTS = 100;
/** The longest `source` or `tide_station` taken, which bounds the keys a cache can be made to hold. */
const MAX_ID_LENGTH = 100;
/** A slackwater-database station's ID: its source, a slash, and the source's ID for it. */
const TIDE_STATION = /^[^\s/]+\/[^\s/]+$/;

/** A list request's filters, checked. */
export interface StationsQuery {
  tideStation: string | undefined;
  source: string | undefined;
  kind: Kind | undefined;
  /** Only stations polled in real time. */
  live: boolean;
  /** Inactive stations too. */
  all: boolean;
  maxResults: number;
}

/** The filters of a list request, or what's wrong with them. */
export function parseStations(
  params: URLSearchParams,
): { query: StationsQuery } | { errors: ParamError[] } {
  const errors: ParamError[] = [];
  const one = (name: string): string | undefined => {
    const all = params.getAll(name);
    if (all.length > 1) errors.push({ path: name, message: `${name} must be given once` });
    return all[0] === "" ? undefined : all[0];
  };

  // Refused, not ignored: a list that left a filter out would read as the answer to it.
  for (const name of [...new Set(params.keys())].sort())
    if (!KNOWN.includes(name))
      errors.push({ path: name, message: `${name} isn't a parameter of the station list` });
  for (const name of UNSERVED)
    if (params.getAll(name).some(Boolean))
      errors.push({ path: name, message: `${name} isn't served yet` });

  const kind = one("kind");
  if (kind !== undefined && !KINDS.includes(kind))
    errors.push({ path: "kind", message: `kind must be one of ${KINDS.join(", ")}` });

  const live = one("live") ?? "false";
  if (live !== "true" && live !== "false")
    errors.push({ path: "live", message: "live must be true or false" });

  const status = one("status") ?? "active";
  if (status !== "active" && status !== "all")
    errors.push({ path: "status", message: "status must be active or all" });

  const max = one("maxResults");
  const maxResults = max === undefined ? DEFAULT_RESULTS : /^\d+$/.test(max) ? Number(max) : NaN;
  if (!(maxResults >= 1 && maxResults <= MAX_RESULTS))
    errors.push({
      path: "maxResults",
      message: `maxResults must be a whole number from 1 to ${MAX_RESULTS}`,
    });

  const source = one("source");
  if (source !== undefined && (source.length > MAX_ID_LENGTH || !SOURCE_ID.test(source)))
    errors.push({
      path: "source",
      message: `source must be a source ID, such as coops, of at most ${MAX_ID_LENGTH} characters`,
    });

  const tideStation = one("tide_station");
  if (
    tideStation !== undefined &&
    (tideStation.length > MAX_ID_LENGTH || !TIDE_STATION.test(tideStation))
  )
    errors.push({
      path: "tide_station",
      message: `tide_station must be a source and an ID, such as noaa/9447130, of at most ${MAX_ID_LENGTH} characters`,
    });

  if (errors.length) return { errors };
  return {
    query: {
      tideStation,
      source,
      kind: kind as Kind | undefined,
      live: live === "true",
      all: status === "all",
      maxResults,
    },
  };
}

/**
 * A checked request as parameters in one order, with every default left out,
 * so every client asking for the same list shares a cache key, and
 * `parseStations` reads it back as the same request.
 */
export function stationsKey(query: StationsQuery): string {
  const out = new URLSearchParams();
  if (query.kind !== undefined) out.set("kind", query.kind);
  if (query.live) out.set("live", "true");
  if (query.maxResults !== DEFAULT_RESULTS) out.set("maxResults", String(query.maxResults));
  if (query.source !== undefined) out.set("source", query.source);
  if (query.all) out.set("status", "all");
  if (query.tideStation !== undefined) out.set("tide_station", query.tideStation);
  return out.toString();
}

/**
 * The stations `levels` serves and that hold values, matching the request's
 * filters, or what's wrong with them: the series its gauge prefers first,
 * then live ones, then by ID. `tide_station` matches every series of each
 * gauge that has a series naming it: the series of one gauge can name
 * different records, and the preferred one may name another.
 */
export function listStations(
  catalog: Catalog,
  params: URLSearchParams,
): StationList | { errors: ParamError[] } {
  const parsed = parseStations(params);
  if ("errors" in parsed) return parsed;
  const { tideStation, source, kind, live, all, maxResults } = parsed.query;

  // With a tide station, the series of its gauges and which of them each gauge prefers.
  const members = new Set<string>();
  const preferred = new Set<string>();
  if (tideStation !== undefined)
    for (const seed of catalog.values()) {
      if (seed.tide_station !== tideStation) continue;
      for (const id of [seed.id, ...seed.same_as]) members.add(id);
      members.add(seed.preferred ?? seed.id);
      preferred.add(seed.preferred ?? seed.id);
    }
  const first = (s: CatalogStation) =>
    tideStation === undefined ? s.preferred === s.id : preferred.has(s.id);

  const matched: CatalogStation[] = [];
  for (const station of catalog.values()) {
    if (tideStation !== undefined && !members.has(station.id)) continue;
    // What `levels` answers for: one it refuses is no use to a client that then asks for its levels.
    if (!station.commercial_use || !station.levels) continue;
    // A station can name levels among its products before the store holds any.
    if (station.first === null) continue;
    if (!all && station.status !== "active") continue;
    if (live && !station.live) continue;
    if (kind !== undefined && station.kind !== kind) continue;
    if (source !== undefined && station.source !== source) continue;
    matched.push(station);
  }
  matched.sort(
    (a, b) =>
      Number(first(b)) - Number(first(a)) ||
      Number(b.live) - Number(a.live) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const listed = matched.slice(0, maxResults);
  return {
    stations: listed.map(summary),
    attribution: [...new Set(listed.map((s) => s.attribution).filter(Boolean))],
    notice: NOTICE,
  };
}

function summary(station: CatalogStation): StationSummary {
  return {
    id: station.id,
    source: station.source,
    name: station.name,
    latitude: station.latitude,
    longitude: station.longitude,
    country_code: station.country_code,
    kind: station.kind,
    status: station.status,
    live: station.live,
    interval_s: station.interval_s,
    first: station.first,
    last: station.last,
    tide_station: station.tide_station,
  };
}
