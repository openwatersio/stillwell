/**
 * Writes src/sources/meds/catalog.json: the MEDS archive gauges the adapter
 * lists, each one a GESLA 4.1 record contributed by MEDS that the archive's
 * own station page confirms. It prints each record it leaves out and why.
 *
 *   node scripts/meds-catalog.ts
 *
 * A record is kept when GESLA's overall record quality notes no issue, the
 * MEDS station list has its station number, the gauge is in Canada (its page's
 * province isn't `USA`, and it isn't in `ABROAD`), and the station page gives a
 * position within `NEAR_KM` of GESLA's and a digital period that overlaps
 * GESLA's record. A page's province that is neither `USA` nor in `PROVINCES`
 * stops the script. The page's datum is the gauge's own
 * reference; the adapter asks for chart datum and refuses a CSV that doesn't
 * give it, as GESLA's metadata gives every MEDS record.
 *
 * A gauge links its GESLA record, and a UHSLC record with the MEDS credit
 * whose documented originator is the gauge's number, or, where UHSLC documents
 * none, that is within `NEAR_KM` and has the gauge's name.
 *
 * It refuses to drop a gauge, period or link. It also stops when IWLS's list
 * lacks an active gauge or operating Victoria Harbour, two GESLA records give one
 * station number, or a page's dates or digital table can't be read. Pages are
 * read through the disk cache.
 */
import { writeFile } from "node:fs/promises";
import { format, resolveConfig } from "prettier";
import { useDiskCache } from "../src/cache.ts";
import { getText } from "../src/http.ts";
import type { Kind } from "../src/schema.ts";
import { stations as geslaStations } from "../src/sources/gesla/index.ts";
import current from "../src/sources/meds/catalog.json" with { type: "json" };
import { ABROAD } from "../src/sources/meds/decisions.ts";
import { catalogueChanges, iwlsActivity } from "../src/sources/meds/status.ts";
import { NOTICES } from "../src/sources/uhslc/notices.ts";
import { distanceKm } from "../src/stats.ts";
import { readStationList } from "../src/store/parquet.ts";
import { stationListPath } from "../src/store/paths.ts";

const INVENTORY = "https://www.meds-sdmm.dfo-mpo.gc.ca/isdm-gdsi/twl-mne/inventory-inventaire/";
const REGIONS = ["ATL", "CA", "LAU", "PAC"];
const IWLS_STATIONS = "https://api-iwls.dfo-mpo.gc.ca/api/v1/stations";
const PUBLIC_STORE = "https://stillwell.openwaters.io";
/** How far the station page's position may be from GESLA's. */
const NEAR_KM = 2;
const DAY_MS = 86_400_000;
/** The provinces and territories a station page can give, and `N/A`, which some pages give. */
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
  "N/A",
]);

interface Gauge {
  name: string;
  lat: number;
  lon: number;
  kind: Kind;
  region: string;
  active: boolean;
  links: string[];
  coverage: string[][];
}

useDiskCache();

let next = 0;
async function pace(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, next);
  next = slot + 1500;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

const text = (cell: string) =>
  cell
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const cells = (row: string) =>
  [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1]!));

/** The station number's region in MEDS's station lists. */
async function regions(): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const region of REGIONS) {
    const page = await getText(
      `${INVENTORY}list-liste-eng.asp?user=isdm-gdsi&region=${region}&tst=1`,
      {
        pace,
        timeout: 60,
      },
    );
    const rows = [...page.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .map((m) => cells(m[1]!))
      .filter((r) => r.length);
    if (!rows.length) throw new Error(`MEDS's ${region} station list has no rows`);
    for (const [id] of rows) {
      if (!id) continue;
      if (found.has(id) && found.get(id) !== region)
        throw new Error(`MEDS lists station ${id} in both ${found.get(id)} and ${region}`);
      found.set(id, region);
    }
  }
  // A list cut short would drop gauges; one MEDS really drops comes out of the catalogue by hand.
  const lost = Object.keys(current).filter((id) => !found.has(id));
  if (lost.length)
    throw new Error(`MEDS's station lists lack catalogued stations ${lost.join(", ")}`);
  return found;
}

interface Page {
  name: string;
  number: string;
  province: string;
  lat: number;
  lon: number;
  coverage: string[][];
}

/** A `YYYY/MM/DD` date as `YYYY-MM-DD`, or null for one that isn't a real day. */
function day(text: string | undefined): string | null {
  if (!/^\d{4}\/\d\d\/\d\d$/.test(text ?? "")) return null;
  const iso = text!.replaceAll("/", "-");
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? iso : null;
}

/** A station page's fields and its digital periods, joined where one starts before or the day after another ends. */
async function stationPage(id: string, region: string): Promise<Page> {
  const html = await getText(
    `${INVENTORY}sd-ds-eng.asp?user=isdm-gdsi&region=${region}&tst=1&no=${id}`,
    {
      pace,
      timeout: 60,
    },
  );
  const field = (label: string) => {
    const m = new RegExp(`${label}:\\s*</[^>]+>\\s*<[^>]+>([\\s\\S]*?)</`, "i").exec(html);
    if (!m) throw new Error(`MEDS station ${id}'s page has no ${label}`);
    return text(m[1]!);
  };
  const degrees = (value: string, negative: string) => {
    // The degree sign is in the page's own encoding, so anything but a digit stands for it.
    const m = /^(-?\d+(?:\.\d+)?)[^\d\s]?\s*([NSEW])$/.exec(value);
    if (!m) throw new Error(`MEDS station ${id}'s page gives the position ${value}`);
    return Number(m[1]) * (m[2] === negative ? -1 : 1);
  };
  const table = /id="digital"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(html)?.[1];
  if (table === undefined) throw new Error(`MEDS station ${id}'s page has no digital data table`);
  const periods = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((m) => cells(m[1]!))
    .filter((r) => r.length)
    .map(([, start, end]) => {
      const [from, to] = [day(start), day(end)];
      if (!from || !to || to < from)
        throw new Error(`MEDS station ${id}'s digital data has the row ${start} to ${end}`);
      return [from, to];
    })
    .sort(([a], [b]) => a!.localeCompare(b!));
  const coverage: string[][] = [];
  for (const [start, end] of periods) {
    const last = coverage.at(-1);
    if (last && Date.parse(start!) <= Date.parse(last[1]!) + DAY_MS) {
      if (end! > last[1]!) last[1] = end!;
    } else coverage.push([start!, end!]);
  }
  return {
    name: field("Station name"),
    number: field("Station number"),
    province: field("Province"),
    lat: degrees(field("Latitude decimal degrees"), "S"),
    lon: degrees(field("Longitude decimal degrees"), "W"),
    coverage,
  };
}

const gesla = (await geslaStations()).filter((s) => s.contributor === "MEDS");
const listed = await regions();
const active = iwlsActivity(
  JSON.parse(await getText(IWLS_STATIONS, { fresh: true, timeout: 60 })),
  current,
);
const relays = ((await readStationList(stationListPath(PUBLIC_STORE, "uhslc"))) ?? []).filter((s) =>
  s.attribution.includes(NOTICES.meds!.credit!),
);
if (!relays.length) throw new Error("The public store lists no UHSLC station with the MEDS credit");

const catalog: Record<string, Gauge> = {};
const left: string[] = [];
const seen = new Set<string>();
for (const record of gesla.sort((a, b) => a.source_id.localeCompare(b.source_id))) {
  const id = /-(\d+)-can-meds$/.exec(record.source_id)?.[1];
  const leave = (why: string) => left.push(`${record.id}: ${why}`);
  if (!id) {
    leave("no MEDS station number in the file name");
    continue;
  }
  if (seen.has(id)) throw new Error(`GESLA has two MEDS records for station ${id}`);
  seen.add(id);
  if (ABROAD[id]) {
    leave(`station ${id} is in the United States: ${ABROAD[id]}`);
    continue;
  }
  if (record.record_quality !== "No obvious issues") {
    leave(`GESLA notes "${record.record_quality}"`);
    continue;
  }
  const region = listed.get(id);
  if (!region) {
    leave(`MEDS's station lists have no station ${id}`);
    continue;
  }
  const page = await stationPage(id, region);
  if (page.number !== id) {
    leave(`station ${id}'s page is for station ${page.number}`);
    continue;
  }
  if (page.province === "USA") {
    leave(`station ${id}'s page puts it in the United States`);
    continue;
  }
  // Any other spelling of a place abroad would otherwise be catalogued as Canadian.
  if (!PROVINCES.has(page.province))
    throw new Error(`MEDS station ${id}'s page gives the province ${page.province}`);
  const km = distanceKm(page, record);
  if (km > NEAR_KM) {
    leave(`station ${id}'s page puts it ${km.toFixed(1)} km from GESLA's position`);
    continue;
  }
  if (!page.coverage.length || !record.record_start || !record.record_end) {
    leave(`station ${id} has no digital data or GESLA dates`);
    continue;
  }
  const { coverage } = page;
  const start = Date.parse(record.record_start);
  const end = Date.parse(record.record_end);
  const overlaps = coverage.some(
    ([from, to]) => start < Date.parse(to!) + DAY_MS && end > Date.parse(from!),
  );
  if (!overlaps) {
    leave(
      `station ${id}'s digital data runs ${page.coverage[0]![0]} to ${page.coverage.at(-1)![1]}, GESLA's ${record.record_start.slice(0, 10)} to ${record.record_end.slice(0, 10)}`,
    );
    continue;
  }
  if (!record.kind) {
    leave(`GESLA gives station ${id} no gauge type`);
    continue;
  }
  const relayed = relays.filter((s) => {
    // UHSLC's station list keeps the originator its documentation names (src/sources/uhslc).
    const originator = (s as { originator?: string | null }).originator;
    if (originator) return Number(originator) === Number(id);
    return (
      s.lat !== null &&
      s.lon !== null &&
      distanceKm(page, s as never) <= NEAR_KM &&
      s.name.toLowerCase() === page.name.toLowerCase()
    );
  });
  catalog[id] = {
    name: page.name,
    lat: page.lat,
    lon: page.lon,
    kind: record.kind,
    region,
    active: await active(id, async (code) =>
      JSON.parse(
        await getText(`${IWLS_STATIONS}?code=${code}`, { fresh: true, pace, timeout: 60 }),
      ),
    ),
    links: [record.id, ...relayed.map((s) => s.id).sort()],
    coverage,
  };
}

const sorted = Object.fromEntries(
  Object.entries(catalog).sort(([a], [b]) => Number(a) - Number(b)),
);
for (const line of left) console.log(`left out ${line}`);
const changes = catalogueChanges(current, sorted);
for (const [change, ids] of Object.entries(changes))
  if (ids.length) console.log(`${change} MEDS stations ${ids.join(", ")}`);
if (changes.removed.length)
  throw new Error(`Refusing to drop MEDS stations ${changes.removed.join(", ")}`);
if (changes.shortened.length)
  throw new Error(`Refusing to shorten coverage of MEDS stations ${changes.shortened.join(", ")}`);
if (changes.unlinked.length)
  throw new Error(`Refusing to drop links from MEDS stations ${changes.unlinked.join(", ")}`);
const file = new URL("../src/sources/meds/catalog.json", import.meta.url);
await writeFile(
  file,
  await format(JSON.stringify(sorted), {
    ...(await resolveConfig(file)),
    filepath: file.pathname,
  }),
);
console.log(
  `${Object.keys(sorted).length} of GESLA's ${gesla.length} MEDS records kept, ${left.length} left out`,
);
