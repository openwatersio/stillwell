import { createHash } from "node:crypto";
import { getText, sleep } from "../../http.ts";
import {
  stationDefaults,
  type ListedStation,
  type Observation,
  type Source,
  type SourceMetadata,
} from "../../schema.ts";
import { firstOfMonth, unsettledFrom } from "../schedule.ts";
import { readMonth } from "./month.ts";
import { observed, readRelease, type Layout, type Series } from "./release.ts";

const RELEASE = "10.5281/zenodo.19466980";
/** Versions of the release's concept DOI that have been read: the one used and those before it. */
const KNOWN_VERSIONS = [RELEASE, "10.5281/zenodo.18222331"];
// Zenodo's robots.txt closes its records API to crawlers, and DataCite serves the same links.
const VERSIONS = "https://api.datacite.org/dois/10.5281/zenodo.18222330";
const FILES = `https://zenodo.org/records/${RELEASE.split(".").at(-1)}/files`;
const THREDDS = "https://thredds.socib.es/thredds";
const DATUM = "geoid";
const DAY_MS = 86_400_000;

export const metadata: SourceMetadata = {
  id: "socib",
  name: "SOCIB, Balearic Islands Coastal Observing and Forecasting System",
  url: "https://www.socib.es/",
  // SOCIB's data terms and its data API's OpenAPI description give CC BY 4.0 for its data, and the Zenodo record for the release.
  license: {
    id: "CC-BY-4.0",
    name: "Creative Commons Attribution 4.0 International",
    url: "https://creativecommons.org/licenses/by/4.0/",
    commercial_use: true,
    redistribution: true,
  },
  attribution: `Data obtained from the Metocean Data Repository of the Balearic Islands Coastal Observing and Forecasting System (SOCIB). González Pérez, L., Criado-Sudau, F. F., Sánchez-García, E., Soriano-González, J., Fernandez-Mora, A., & Balearic Islands Coastal Observing and Forecasting System. (2026). Sea Level Balearic Islands (In situ) [Dataset]. Zenodo. https://doi.org/${RELEASE}`,
  // SOCIB's data files name this mailbox for its data center.
  contact: { email: "info@socib.es", url: "https://www.socib.es/" },
  terms:
    "A bibliographic reference to SOCIB's data must also give the year it was downloaded, its title and address, and the date it was consulted.",
  // SOCIB rewrites each month's whole file through the day, so an hourly poll would download megabytes a gauge for sixty values.
  hourly: false,
  finalizes: false,
  // Decided here: most files SOCIB has changed after their month, it changed within seven months of the year's end.
  settles_after_months: 12,
  settles_basis: "decided",
  empty_means_none: true,
};

interface Release {
  file: string;
  sha256: string;
  /** The last time taken from it, which the monthly files follow. */
  until: string;
  layout: Layout;
}

/** The release's file for each gauge it holds. */
export const releases: Record<string, Release> = {
  Station_SantAntoni: {
    file: "santantoni_SLEV_final_v2.nc",
    sha256: "8559ad12dba85e3211a7d26aed8c78d582f9bf95112289e762de34c08e746b02",
    // The release's later readings are on another clock (erratum `socib-sant-antoni-release-clock`).
    until: "2026-02-28T23:59:00Z",
    layout: {
      rows: 5_628_037,
      TIME: [
        [8_001, 212_978],
        [220_979, 213_207],
        [434_186, 213_041],
      ],
      SLEV: [
        [671_555, 12_601_611],
        [13_273_166, 14_330_886],
      ],
      SLEV_QC: [[27_611_124, 5_538]],
    },
  },
  Station_SaRapita: {
    file: "sarapita_SLEV_final_v2.nc",
    sha256: "5b26f89161dc00273844da5d8374a128f783f3165ae5c3a42a55cdba04b24f0e",
    until: "2025-12-11T11:39:00Z",
    layout: {
      rows: 7_608_037,
      TIME: [
        [8_001, 216_534],
        [224_535, 216_506],
        [441_041, 216_525],
        [657_566, 215_476],
      ],
      SLEV: [
        [897_365, 18_231_222],
        [19_128_587, 24_149_541],
      ],
      SLEV_QC: [[43_283_832, 7_481]],
    },
  },
};

interface Gauge {
  /** The code of SOCIB's platform, as its data API gives it. */
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Its directories of monthly files, the one whose values stand first where two overlap. */
  directories: string[];
}

const GAUGES: Gauge[] = [
  {
    id: "Station_Andratx",
    name: "Andratx",
    lat: 39.54419,
    lon: 2.3778461,
    directories: ["sea_level/station_andratx-scb_vrs20002"],
  },
  {
    id: "Station_ColoniaSantPere",
    name: "Colonia Sant Pere",
    lat: 39.737312,
    lon: 3.273354,
    directories: ["sea_level/station_coloniasantpere"],
  },
  {
    id: "Station_Pollensa",
    name: "Pollensa",
    lat: 39.904646,
    lon: 3.088467,
    directories: ["sea_level/station_pollensa-scb_vrs20001", "sea_level/station_pollensa"],
  },
  {
    id: "Station_PortoCristo",
    name: "Porto Cristo",
    lat: 39.53918,
    lon: 3.33509,
    directories: ["sea_level/station_portocristo"],
  },
  {
    id: "Station_SantAntoni",
    name: "Sant Antoni",
    lat: 38.977089,
    lon: 1.298776,
    directories: ["tide_gauge/station_santantoni-scb_wlog001"],
  },
  {
    id: "Station_SaRapita",
    name: "Sa Rapita",
    lat: 39.360312,
    lon: 2.953257,
    directories: ["sea_level/station_sarapita"],
  },
];

/** The directory of Andratx's first gauge, whose files SOCIB has taken down (question `socib-withdrawn-months`). */
const EMPTY_DIRECTORY = "sea_level/station_andratx";

/** A month Pollença's pressure gauge sent without its pressure, so SOCIB's file has no sea level. */
const NO_LEVELS =
  "mooring/sea_level/station_pollensa/L1/2022/dep20110701_station-pollensa_L1_2022-06.nc";

/** Degrees a month's position may differ from the gauge's, about 200 m, before it reads as another gauge. */
const MOVED_DEG = 0.002;
/** A gauge whose newest file SOCIB last changed longer ago than this is inactive. */
const SILENT_MS = 90 * DAY_MS;

/** SOCIB publishes no limit; requests start a second apart. */
export const pacing = { requestMs: 1000, rewriteMs: 60_000 };
let nextSlot = 0;

async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextSlot);
  nextSlot = slot + pacing.requestMs;
  if (slot > now) await sleep(slot - now, "SOCIB's pace");
}

interface Catalog {
  directories: string[];
  files: { path: string; modified: string }[];
}

/** A THREDDS catalog's directories and files. */
function parseCatalog(url: string, xml: string): Catalog {
  if (!/<catalog\b[^]*<\/catalog>\s*$/.test(xml))
    throw new Error(`SOCIB's answer isn't a whole THREDDS catalog: ${url}`);
  return {
    directories: [...xml.matchAll(/<catalogRef\b[^>]* name="([^"]+)"/g)].map((m) => m[1]!),
    files: [
      ...xml.matchAll(
        /<dataset\b[^>]* urlPath="([^"]+)">[^]*?<date type="modified">([^<]+)<\/date>/g,
      ),
    ].map((m) => ({ path: m[1]!, modified: m[2]! })),
  };
}

const catalogs = new Map<string, Promise<Catalog>>();
const series = new Map<string, Promise<Series>>();

/** Forgets what this process has read. Exported for tests. */
export function resetReplies(): void {
  catalogs.clear();
  series.clear();
}

/** The one promise for `key`, made again after a failure. */
function once<T>(held: Map<string, Promise<T>>, key: string, get: () => Promise<T>): Promise<T> {
  const found =
    held.get(key) ??
    get().catch((error) => {
      held.delete(key);
      throw error;
    });
  held.set(key, found);
  return found;
}

function catalog(path: string): Promise<Catalog> {
  const url = `${THREDDS}/catalog/mooring/${path}/catalog.xml`;
  return once(catalogs, url, async () =>
    parseCatalog(url, await getText(url, { fresh: true, pace })),
  );
}

function releaseOf(release: Release): Promise<Series> {
  const matches = (base64: string) =>
    createHash("sha256").update(base64, "base64").digest("hex") === release.sha256;
  return once(series, release.file, async () => {
    const body = await getText(`${FILES}/${release.file}?download=1`, {
      base64: true,
      keep: matches,
    });
    if (!matches(body)) throw new Error(`Unexpected SHA-256 of SOCIB's ${release.file}`);
    return readRelease(Buffer.from(body, "base64"), release.layout);
  });
}

/** What the refresh should tell a maintainer: a release version, or a gauge's directory, this adapter doesn't know, or one gone. */
async function news(): Promise<string[]> {
  const { data } = JSON.parse(await getText(VERSIONS, { fresh: true })) as {
    data: {
      attributes: { relatedIdentifiers: { relationType: string; relatedIdentifier: string }[] };
    };
  };
  const versions = data.attributes.relatedIdentifiers
    .filter((r) => r.relationType === "HasVersion")
    .map((r) => r.relatedIdentifier);
  if (!versions.length) throw new Error("DataCite lists no version of SOCIB's release");
  const known = [...GAUGES.flatMap((g) => g.directories), EMPTY_DIRECTORY]
    .filter((d) => d.startsWith("sea_level/"))
    .map((d) => d.slice("sea_level/".length));
  const { directories } = await catalog("sea_level");
  const added = [
    ...versions.filter((v) => !KNOWN_VERSIONS.includes(v)).map((v) => `release version ${v}`),
    ...directories.filter((d) => !known.includes(d)).map((d) => `sea level directory ${d}`),
  ];
  const gone = known.filter((d) => !directories.includes(d));
  return [
    ...(added.length ? [`SOCIB has a new ${added.join(", ")}`] : []),
    ...(gone.length ? [`SOCIB no longer lists ${gone.join(", ")}`] : []),
  ];
}

async function stations(): Promise<ListedStation[]> {
  const review = (await news()).join("; ");
  const out: ListedStation[] = [];
  for (const { id, name, lat, lon, directories } of GAUGES) {
    const newest: number[] = [];
    for (const d of directories)
      for (const { modified } of (await catalog(`${d}/L1`)).files)
        newest.push(Date.parse(modified));
    const active = Math.max(...newest) > Date.now() - SILENT_MS;
    out.push({
      ...stationDefaults(metadata),
      id: `${metadata.id}/${id}`,
      source_id: id,
      name,
      lat,
      lon,
      country_code: "ES",
      kind: "coastal",
      interval_s: 60,
      datum: DATUM,
      datums: {},
      products: ["levels"],
      first: null,
      last: null,
      tide_station: null,
      same_as: [],
      status: active ? "active" : "inactive",
      live: false,
      min_interval_s: null,
      source_url: `${THREDDS}/catalog/mooring/${directories[0]}/L1/catalog.html`,
      ...(review && !out.length ? { review } : {}),
    });
  }
  return out;
}

/** Whether a reply is a whole monthly file, so one cut short isn't cached. */
function isMonth(base64: string): boolean {
  try {
    readMonth(Buffer.from(base64, "base64"));
    return true;
  } catch {
    return false;
  }
}

/** A gauge's levels in its monthly files over [from, to). Where files overlap, the first directory's stand, then the latest changed. */
async function monthly(gauge: Gauge, from: number, to: number): Promise<Observation[]> {
  const rows = new Map<number, Observation>();
  for (const directory of gauge.directories) {
    const files: Catalog["files"] = [];
    for (const year of (await catalog(`${directory}/L1`)).directories) {
      if (Date.UTC(Number(year) + 1, 0, 1) <= from || Date.UTC(Number(year), 0, 1) >= to) continue;
      for (const file of (await catalog(`${directory}/L1/${year}`)).files) {
        const [, y, m] = /_L1_(\d{4})-(\d{2})\.nc$/.exec(file.path) ?? [];
        if (y !== year || !m) throw new Error(`SOCIB lists ${file.path} in ${directory}'s ${year}`);
        const month = Number(m) - 1;
        if (
          file.path !== NO_LEVELS &&
          Date.UTC(Number(y), month + 1, 1) > from &&
          Date.UTC(Number(y), month, 1) < to
        )
          files.push(file);
      }
    }
    files.sort((a, b) => b.modified.localeCompare(a.modified));
    for (const { path, modified } of files) {
      // The fragment isn't sent. It keeps a cached month from standing for one SOCIB has since changed.
      const ask = () =>
        getText(`${THREDDS}/fileServer/${path}#${modified}`, {
          base64: true,
          pace,
          keep: isMonth,
        });
      let body = await ask();
      // Just after SOCIB adds to a file, its server can still cut it at the length it had.
      for (let tries = 0; tries < 3 && !isMonth(body); tries++) {
        await sleep(pacing.rewriteMs, "SOCIB to finish a file");
        body = await ask();
      }
      const month = readMonth(Buffer.from(body, "base64"));
      if (!(
        Math.abs(month.lat - gauge.lat) < MOVED_DEG && Math.abs(month.lon - gauge.lon) < MOVED_DEG
      ))
        throw new Error(
          `${path} is at ${month.lat}, ${month.lon}, not ${gauge.id}'s ${gauge.lat}, ${gauge.lon}`,
        );
      for (const row of observed(month, from, to)) if (!rows.has(row.time)) rows.set(row.time, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.time - b.time);
}

export const source: Source = {
  metadata,
  // Each split is where the levels move 3 cm or more against both Alcúdia and Palma's gauges, and
  // each offset the mean of the two, but Sant Antoni's, which SOCIB's two versions of it give.
  overrides: {
    splits: {
      "socib/Station_Pollensa": [
        {
          since: "2013-08-06T13:05:00Z",
          note: "The levels return from a gap 6 cm lower (erratum `socib-pollensa-zeros`).",
        },
        {
          since: "2013-11-26T14:14:00Z",
          note: "The levels return from a gap 4 cm lower (erratum `socib-pollensa-zeros`).",
        },
        {
          since: "2016-11-17T12:12:00Z",
          note: "The levels return from a gap 4 cm lower (erratum `socib-pollensa-zeros`).",
        },
        {
          since: "2022-06-16T16:04:00Z",
          note: "A radar gauge replaces the pressure gauge, 18 cm higher (erratum `socib-pollensa-zeros`).",
        },
      ],
      "socib/Station_PortoCristo": [
        {
          since: "2026-10-08T10:46:00Z",
          note: "The levels return from a gap 11 cm below where they stood before the gauge failed (erratum `socib-porto-cristo-zero`).",
        },
      ],
      "socib/Station_SantAntoni": [
        {
          since: "2026-03-01T00:00:00Z",
          note: "The monthly files take over from the release, 2.5 cm higher (erratum `socib-sant-antoni-release-zero`).",
        },
      ],
      "socib/Station_SaRapita": [
        {
          since: "2015-11-12T12:37:00Z",
          note: "The levels return from a gap 5 cm lower (erratum `socib-sa-rapita-2015-zero`).",
        },
      ],
    },
    epochs: {
      "socib/Station_Pollensa start": {
        to_current: 0.07,
        note: "March 2012 to July 2013 against the radar gauge's record: 0.069 m by Alcúdia, 0.061 m by Palma.",
      },
      "socib/Station_Pollensa 2013-08-06T13:05:00Z": {
        to_current: 0.13,
        note: "August to November 2013 against the radar gauge's record: 0.132 m by Alcúdia, 0.128 m by Palma.",
      },
      "socib/Station_Pollensa 2013-11-26T14:14:00Z": {
        to_current: 0.17,
        note: "November 2013 to October 2016 against the radar gauge's record: 0.173 m by Alcúdia, 0.162 m by Palma.",
      },
      "socib/Station_Pollensa 2016-11-17T12:12:00Z": {
        to_current: 0.18,
        note: "November 2016 to January 2020 against the radar gauge's record: 0.184 m by Alcúdia, 0.182 m by Palma.",
      },
      "socib/Station_PortoCristo start": {
        to_current: -0.11,
        note: "September 2024 to March 2026 against October to December 2026: -0.114 m by Alcúdia, -0.101 m by Palma.",
      },
      "socib/Station_SantAntoni start": {
        to_current: 0.025,
        note: "SOCIB's monthly files give each of the release's readings 0.025 m higher.",
      },
      "socib/Station_SaRapita start": {
        to_current: -0.05,
        note: "November 2011 to July 2015 against November 2015 to December 2025: -0.044 m by Alcúdia, -0.054 m by Palma.",
      },
    },
  },
  // Nothing else fetches SOCIB, and it changes months it has published, so each list refresh reads
  // the unsettled years and this month again.
  schedule: {
    lists: (today) => [
      [
        "all",
        `${unsettledFrom(metadata.settles_after_months!, today)}`,
        firstOfMonth(today, 1),
        "--refetch",
      ],
    ],
  },
  stations,
  async observations(station, start, end) {
    if (station.datum !== DATUM)
      throw new Error(`SOCIB's levels are in ${DATUM}, got ${station.datum}`);
    const gauge = GAUGES.find((g) => g.id === station.source_id);
    if (!gauge) throw new Error(`SOCIB lists no gauge ${station.source_id}`);
    const [from, to] = [start.getTime(), end.getTime()];
    const release = releases[gauge.id];
    const after = release ? Date.parse(release.until) + 1 : -Infinity;
    return [
      ...(release && from < after
        ? observed(await releaseOf(release), from, Math.min(to, after))
        : []),
      ...(to > after ? await monthly(gauge, Math.max(from, after), to) : []),
    ];
  },
};
