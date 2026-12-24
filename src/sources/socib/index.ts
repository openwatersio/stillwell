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
import { CutShort, NoLevels, readMonth, type Month } from "./month.ts";
import { observed, readRelease, type Layout, type Series } from "./release.ts";

export const RELEASE = "10.5281/zenodo.19466980";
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
    // Its last reading. Each level is the monthly files' own for the same minute, with sounder flags (erratum `socib-sa-rapita-monthly-flags`).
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
  /** Its directories of monthly files, the first the one its page links to. */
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

/** SOCIB's directories of one instrument's files each, which hold its raw pressures and no sea level. */
const INSTRUMENTS = [
  "andratx-ime_sbe26001",
  "andratx-ime_sbe26003",
  "andratx-ime_sbe26004",
  "coloniasantpere-pib_sbe54004",
  "coloniasantpere-scb_sbe26002",
  "coloniasantpere-scb_sbe26003",
  "pollensa-ime_sbe26002",
  "pollensa-ime_sbe26003",
  "pollensa-ime_sbe26004",
  "pollensa-scb_sbe26002",
  "portocristo-pib_sbe54001",
  "portocristo-pib_sbe54002",
  "portocristo-pib_sbe54003",
  "portocristo-pib_sbe54006",
  "sarapita-ime_sbe26003",
  "sarapita-ime_sbe26004",
  "sarapita-scb_sbe26002",
  "sarapita-scb_sbe26003",
  "sonblanc-ime_sbe26004",
  "sonblanc-scb_sbe26001",
].map((name) => `tide_gauge/station_${name}`);

/** A month whose file has no sea level variable (erratum `socib-pollensa-2022-06-no-levels`). */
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

/** A THREDDS catalog's directories and files, or throws where it holds an entry that is neither. */
function parseCatalog(url: string, xml: string): Catalog {
  if (!/<catalog\b[^]*<\/catalog>\s*$/.test(xml))
    throw new Error(`SOCIB's answer isn't a whole THREDDS catalog: ${url}`);
  // The first dataset is the directory listed, and holds the others.
  const [listed, ...entries] = xml.split(/<(?=(?:dataset|catalogRef)\b)/).slice(1);
  if (!listed?.includes('name="DatasetScan"'))
    throw new Error(`SOCIB's catalog lists no directory: ${url}`);
  const out: Catalog = { directories: [], files: [] };
  for (const entry of entries) {
    const attribute = (name: string) =>
      new RegExp(`^[^>]*\\s${name}="([^"]+)"`).exec(entry)?.[1] ?? "";
    const [directory, path] = [attribute("name"), attribute("urlPath")];
    const modified = /<date type="modified">([^<]+)<\/date>/.exec(entry)?.[1] ?? "";
    if (entry.startsWith("catalogRef") && directory) out.directories.push(directory);
    else if (path && isTime(modified)) out.files.push({ path, modified });
    else throw new Error(`SOCIB's catalog has an entry this can't read, in ${url}: ${entry}`);
  }
  return out;
}

/** Whether `text` is a time as THREDDS writes it, which `Date.parse` alone would roll over from an impossible date. */
function isTime(text: string): boolean {
  const time = new Date(text);
  return !Number.isNaN(time.getTime()) && time.toISOString().slice(0, 19) === text.slice(0, 19);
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

/** The release's versions this adapter doesn't know. */
async function newVersions(): Promise<string[]> {
  const { data } = JSON.parse(await getText(VERSIONS, { fresh: true })) as {
    data: {
      attributes: { relatedIdentifiers: { relationType: string; relatedIdentifier: string }[] };
    };
  };
  const versions = data.attributes.relatedIdentifiers
    .filter((r) => r.relationType === "HasVersion")
    .map((r) => r.relatedIdentifier);
  if (!versions.length) throw new Error("DataCite lists no version of SOCIB's release");
  return versions
    .filter((v) => !KNOWN_VERSIONS.includes(v))
    .map((v) => `SOCIB has a new release version ${v}`);
}

/** The gauge directories under `parent` this adapter doesn't know, and those gone. */
async function movedDirectories(parent: string): Promise<string[]> {
  const known = [...GAUGES.flatMap((g) => g.directories), EMPTY_DIRECTORY, ...INSTRUMENTS].filter(
    (d) => d.startsWith(`${parent}/`),
  );
  const listed = (await catalog(parent)).directories.map((d) => `${parent}/${d}`);
  return [
    ...listed.filter((d) => !known.includes(d)).map((d) => `SOCIB has a new directory ${d}`),
    ...known.filter((d) => !listed.includes(d)).map((d) => `SOCIB no longer lists ${d}`),
  ];
}

/** What a maintainer should hear of SOCIB's releases and gauges. `failed` takes the error of each list that can't be read. */
export async function news(failed: (error: Error) => void): Promise<string[]> {
  const out: string[] = [];
  for (const watch of [
    newVersions,
    () => movedDirectories("sea_level"),
    () => movedDirectories("tide_gauge"),
  ])
    try {
      out.push(...(await watch()));
    } catch (error) {
      failed(error as Error);
    }
  return out;
}

async function stations(): Promise<ListedStation[]> {
  // A `review` would fail the refresh, and no gauge's own listing needs these.
  const warn = (error: Error) =>
    console.warn(`  socib: its releases and directories weren't all checked: ${error.message}`);
  const review = (await news(warn)).join("; ");
  const out: ListedStation[] = [];
  for (const { id, name, lat, lon, directories } of GAUGES) {
    const newest: number[] = [];
    for (const d of directories) {
      const { files } = await catalog(`${d}/L1`);
      if (!files.length) throw new Error(`SOCIB lists no files in ${d}/L1`);
      newest.push(...files.map((f) => Date.parse(f.modified)));
    }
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

interface MonthFile {
  path: string;
  modified: string;
  /** The month its name gives, as [since, until). */
  since: number;
  until: number;
}

/** A gauge's monthly file, or throws where it is another gauge's or month's. */
function monthOf(base64: string, gauge: Gauge, { path, since, until }: MonthFile): Month {
  const month = readMonth(Buffer.from(base64, "base64"));
  if (!(Math.abs(month.lat - gauge.lat) < MOVED_DEG && Math.abs(month.lon - gauge.lon) < MOVED_DEG))
    throw new Error(
      `${path} is at ${month.lat}, ${month.lon}, not ${gauge.id}'s ${gauge.lat}, ${gauge.lon}`,
    );
  const [first, last] = [month.time[0]!, month.time.at(-1)!];
  if (first < since || last >= until)
    throw new Error(
      `${path} holds times from ${new Date(first).toISOString()} to ${new Date(last).toISOString()}`,
    );
  return month;
}

async function fetchMonth(gauge: Gauge, file: MonthFile): Promise<Month> {
  const keep = (body: string) => {
    try {
      return !!monthOf(body, gauge, file);
    } catch {
      return false;
    }
  };
  for (let tries = 0; ; tries++) {
    // The fragment isn't sent. It keeps a cached month from standing for one SOCIB has since changed.
    const url = `${THREDDS}/fileServer/${file.path}#${file.modified}`;
    const body = await getText(url, { base64: true, pace, keep });
    try {
      return monthOf(body, gauge, file);
    } catch (error) {
      // Just after SOCIB adds to a file, its server can still cut it at the length it had.
      if (!(error instanceof CutShort) || tries === 3) throw error;
      await sleep(pacing.rewriteMs, "SOCIB to finish a file");
    }
  }
}

/** Every monthly file of a gauge with a day in [from, to). */
async function filesIn(gauge: Gauge, from: number, to: number): Promise<MonthFile[]> {
  const out: MonthFile[] = [];
  for (const directory of gauge.directories)
    for (const year of (await catalog(`${directory}/L1`)).directories) {
      if (!/^\d{4}$/.test(year)) throw new Error(`SOCIB lists ${year} among ${directory}'s years`);
      if (Date.UTC(Number(year) + 1, 0, 1) <= from || Date.UTC(Number(year), 0, 1) >= to) continue;
      for (const file of (await catalog(`${directory}/L1/${year}`)).files) {
        const [, y, m] = /_L1_(\d{4})-(0[1-9]|1[0-2])\.nc$/.exec(file.path) ?? [];
        if (y !== year) throw new Error(`SOCIB lists ${file.path} in ${directory}'s ${year}`);
        const [since, until] = [Date.UTC(Number(y), Number(m) - 1), Date.UTC(Number(y), Number(m))];
        if (until > from && since < to) out.push({ ...file, since, until });
      }
    }
  return out;
}

/**
 * A gauge's levels in its monthly files over [from, to). Where two deployments' files share a
 * minute, the one that runs later in the month stands: it is the deployment SOCIB went on with,
 * and the other can be left without its checks. Two that end together must agree.
 */
async function monthly(gauge: Gauge, from: number, to: number): Promise<Observation[]> {
  const rows = new Map<number, { row: Observation; ends: number }>();
  for (const file of await filesIn(gauge, from, to)) {
    let month: Month;
    try {
      month = await fetchMonth(gauge, file);
    } catch (error) {
      if (error instanceof NoLevels && file.path === NO_LEVELS) continue;
      throw error;
    }
    const ends = month.time.at(-1)!;
    for (const row of observed(month, from, to)) {
      const held = rows.get(row.time);
      if (held?.ends === ends && (held.row.level !== row.level || held.row.flag !== row.flag))
        throw new Error(
          `${file.path} and another file that ends with it differ at ${new Date(row.time).toISOString()}`,
        );
      if (!held || ends > held.ends) rows.set(row.time, { row, ends });
    }
  }
  return [...rows.values()].map(({ row }) => row).sort((a, b) => a.time - b.time);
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
  // Nothing else fetches SOCIB, and it changes months it has published, a silent gauge's too, so
  // each list refresh reads the unsettled years and this month again.
  schedule: {
    lists: (today) => [
      [
        "all",
        `${unsettledFrom(metadata.settles_after_months!, today)}`,
        firstOfMonth(today, 1),
        "--refetch",
        "--with-inactive",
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
