import { readFileSync } from "node:fs";

/**
 * Which datum charts use at a station where no agency's own chart datum
 * reaches it: the choice is a country's, with one exception that is a sea's.
 *
 * - A country's hydrographic office charts to its own low-water datum where it
 *   has one (`CHART_DATUMS`), and to lowest astronomical tide otherwise, as the
 *   IHO recommends.
 * - Around the Baltic and in Denmark's inner waters, charts are to Baltic Sea
 *   Chart Datum 2000, which each country realizes as its national height
 *   system (`BALTIC_DATUMS`), whatever datum the country charts its other
 *   coasts to: the tide there is a few centimeters. Germany's and Denmark's
 *   coasts lie on both sides of that line, so it is drawn by sea area
 *   (`isBaltic`), not by country.
 *
 * A station takes a datum from this rule only where it has an offset to it,
 * and has no chart datum otherwise: no other datum stands in for the one its
 * waters are charted to. `README.md` has the survey behind both tables.
 */

/**
 * The chart datum of each country that doesn't chart to LAT, by ISO 3166-1
 * alpha-2 code. From the IHO's resolution on chart datum and its Tides, Water
 * Level and Current Working Group's list of the vertical datums member states
 * use (2021), except where a comment names another source:
 * https://iho.int/uploads/user/Services%20and%20Standards/TWCWG/MISC/TWCWG_Vertical_Datums_v1.0.pdf
 */
export const CHART_DATUMS: Readonly<Record<string, string>> = {
  // Mean lower low water: the United States with its territories, which NOAA charts, the Pacific
  // states of the former Trust Territory, and the Philippines (NAMRIA's survey standards).
  US: "MLLW",
  PR: "MLLW",
  VI: "MLLW",
  GU: "MLLW",
  AS: "MLLW",
  MP: "MLLW",
  UM: "MLLW",
  PH: "MLLW",
  MH: "MLLW",
  PW: "MLLW",
  FM: "MLLW",
  // Lower low water, large tide (Canadian Hydrographic Service).
  CA: "LLWLT",
  // Nearly and approximate lowest low water, both close to Indian spring low water.
  JP: "NLLW",
  KR: "ALLW",
  // Theoretical lowest tide (GB 12327-2022).
  CN: "TLT",
  // Mean low water springs.
  BR: "MLWS",
  IT: "MLWS",
  // Kartverket's chart datum, which is LAT lowered by 20 cm from the Swedish border to Utsira
  // and by 30 cm in the inner Oslofjord (Den norske los, volume 1).
  NO: "CD",
  // Lowest low water springs, the lowest spring low water at perigee by SHOA's definition, which
  // no set holds, so a Chilean station has no chart datum.
  CL: "LLWS",
  // Sweden charts every coast to BSCD2000, the Skagerrak's included.
  SE: "RH2000",
};

/** The datum of a country with none of its own. */
export const DEFAULT_CHART_DATUM = "LAT";

/**
 * Each country's realization of Baltic Sea Chart Datum 2000 that a source in
 * the store gives levels or an offset in, by the name the store keeps it
 * under. A country around the Baltic that isn't here has a realization no
 * station has an offset to, so its stations there have no chart datum.
 */
export const BALTIC_DATUMS: Readonly<Record<string, string>> = {
  SE: "RH2000",
  DK: "DVR90",
  DE: "NHN",
};

type Ring = readonly (readonly [number, number])[];

/**
 * The sea areas charted to Baltic Sea Chart Datum 2000: the Baltic Sea, the Gulfs of
 * Bothnia, Finland and Riga, and the Kattegat, as the IHO's sea areas (S-23)
 * bound them, from Marine Regions (Flanders Marine Institute, CC BY 4.0;
 * `README.md` beside the file has how it was made). Outer rings only, so a
 * gauge on an island is classed by the sea around it. The Skagerrak is not
 * among them: the low-water datums start there.
 */
const SEAS = JSON.parse(
  readFileSync(new URL("./baltic-sea.geo.json", import.meta.url), "utf8"),
) as { features: { geometry: { coordinates: Ring[] } }[] };

/**
 * The Limfjord is inner Danish water, taken as charted to DVR90 with the Kattegat it opens on, and no sea area of
 * S-23. A box over its middle and east (Struer, Nykøbing Mors, Løgstør,
 * Aalborg, Hals) that stays clear of the North Sea coast: Thyborøn and Lemvig
 * are west of 8.55°E and Hanstholm north of 57.08°N.
 */
const LIMFJORD: Ring = [
  [8.55, 56.45],
  [10.45, 56.45],
  [10.45, 57.08],
  [8.55, 57.08],
];

const REGIONS = [...SEAS.features.map((f) => f.geometry.coordinates[0]!), LIMFJORD].map((ring) => ({
  ring,
  // Bounds let most of the world skip the tests against each vertex.
  box: [
    Math.min(...ring.map(([lon]) => lon)),
    Math.min(...ring.map(([, lat]) => lat)),
    Math.max(...ring.map(([lon]) => lon)),
    Math.max(...ring.map(([, lat]) => lat)),
  ] as const,
}));

/**
 * How near a sea area's edge counts as in it, in degrees: about 2 km. A harbor
 * gauge sits on a coastline the polygons simplify, and two areas leave a
 * sliver between them where they meet, as the Kattegat and the Baltic do in
 * the Öresund.
 */
const NEAR_DEG = 0.02;

/** Whether a point is inside a ring of `[lon, lat]` vertices, by ray casting, with longitude and latitude as plane coordinates. */
function inside(lon: number, lat: number, ring: Ring): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** The least distance from a point to a ring, in degrees of latitude, with longitude scaled by the cosine of the latitude. */
function distance(lon: number, lat: number, ring: Ring): number {
  const kx = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    const [dx, dy, px, py] = [(xj - xi) * kx, yj - yi, (lon - xi) * kx, lat - yi];
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length));
    best = Math.min(best, Math.hypot(px - t * dx, py - t * dy));
  }
  return best;
}

/** Whether a position is in the seas charted to Baltic Sea Chart Datum 2000, or within `NEAR_DEG` of them. */
export function isBaltic(lat: number, lon: number): boolean {
  const pad = NEAR_DEG / Math.cos((lat * Math.PI) / 180);
  return REGIONS.some(
    ({ ring, box: [west, south, east, north] }) =>
      lon >= west - pad &&
      lon <= east + pad &&
      lat >= south - NEAR_DEG &&
      lat <= north + NEAR_DEG &&
      (inside(lon, lat, ring) || distance(lon, lat, ring) < NEAR_DEG),
  );
}

/**
 * The chart datum of a station at `lat`, `lon` in `country`, among the datums
 * it has an offset to (`available`): its country's realization of BSCD2000 in
 * the Baltic's seas, and its country's chart datum elsewhere, or LAT where the
 * country has none of its own. Null where the station has no offset to that
 * datum, or its country isn't known.
 */
export function chartDatum(
  country: string | null | undefined,
  available: ReadonlySet<string>,
  lat: number,
  lon: number,
): string | null {
  const baltic = Number.isFinite(lat) && Number.isFinite(lon) && isBaltic(lat, lon);
  // A country's rule applies to no station whose country isn't known.
  if (!country) return null;
  const datum = baltic ? BALTIC_DATUMS[country] : (CHART_DATUMS[country] ?? DEFAULT_CHART_DATUM);
  return datum !== undefined && available.has(datum) ? datum : null;
}
