/**
 * Inventory slackwater-database's TICON records and the store source for each
 * one's originator, where there is one. Reads a slackwater-database checkout (TIDE_DATABASE, default
 * ../slackwater-database) and the station lists in the store (STILLWELL_STORE,
 * default the public bucket over HTTPS), and writes ticon-inventory.csv (one
 * row per record) and ticon-inventory.md (the summary) to STILLWELL_REPORTS
 * (default reports/), for the site's report page.
 *
 *   node scripts/ticon-inventory.ts
 */
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "yaml";
import { readRows, readStationList } from "../src/store/parquet.ts";
import { LINKS } from "../src/same-as.ts";
import { stationListPath, urlSafe } from "../src/store/paths.ts";
import type { Station } from "../src/schema.ts";
import { isDropped } from "../src/sources/gesla/dropped.ts";
import { withoutWithheld } from "../src/refresh.ts";
import { sources } from "../src/sources/index.ts";
import { tideStations } from "../src/datums.ts";
import {
  adoptSiblings,
  parseId,
  originatorSeries,
  type Originator,
  type Status,
  type TiconRecord,
} from "../src/ticon.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TIDE_DATABASE = resolve(ROOT, process.env.TIDE_DATABASE ?? "../slackwater-database");
const OUT = resolve(ROOT, process.env.STILLWELL_REPORTS ?? "reports");
const STATUSES: Status[] = ["ready", "planned", "to_match", "license", "unmatched", "restricted"];

interface RawRecord {
  name: string;
  country: string;
  latitude: number;
  longitude: number;
  license: { commercial_use: boolean };
  source: { id: string };
  epoch: { start: string; end: string };
}

interface StationFile {
  sources?: string[];
  computed?: { sources?: Record<string, { quality?: { accepted?: boolean } }> };
}

// slackwater-database's own provenance rules, so a UHSLC relay maps to the same
// originator there as here. Loaded at run time from that checkout.
const provenance = (await import(
  pathToFileURL(join(TIDE_DATABASE, "sources/ticon/provenance.ts")).href
)) as { declaredOriginator?: (id: string) => string | undefined };
if (typeof provenance.declaredOriginator !== "function")
  throw new Error(`${TIDE_DATABASE}/sources/ticon/provenance.ts has no declaredOriginator`);

const commit = execFileSync("git", ["-C", TIDE_DATABASE, "describe", "--tags", "--always"], {
  encoding: "utf8",
}).trim();
const listed = await listedTicon();
// The credits TICON's records owe, as the installed slackwater-database gives them.
const credits = [
  ...new Set(
    (await tideStations()).filter((t) => t.id.startsWith("ticon/")).map((t) => t.attribution),
  ),
]
  .filter(Boolean)
  .sort();
const records: TiconRecord[] = [];
const dir = join(TIDE_DATABASE, "data/ticon");
for (const file of (await readdir(dir)).filter((f) => f.endsWith(".json")).sort()) {
  const raw = JSON.parse(await readFile(join(dir, file), "utf8")) as RawRecord;
  const id = raw.source.id;
  const entry = listed.get(id);
  records.push({
    id,
    name: raw.name,
    country: raw.country,
    lat: raw.latitude,
    lon: raw.longitude,
    ...parseId(id),
    commercial_use: raw.license.commercial_use,
    epoch: raw.epoch,
    published: !!entry,
    accepted: !!entry?.accepted,
    station: entry?.station,
    declared: provenance.declaredOriginator(id),
  });
}
// A station file naming a record the data doesn't have means one of the two is stale.
const known = new Set(records.map((r) => r.id));
const missing = [...listed.keys()].filter((id) => !known.has(id));
if (missing.length)
  throw new Error(`Station files list unknown TICON records: ${missing.join(", ")}`);

const STORE = (process.env.STILLWELL_STORE ?? "https://stillwell.openwaters.io").replace(/\/$/, "");
// A source in the restricted store has its list only there, so it's left out.
// A public source with no list yet, such as a new adapter before its first
// refresh, leaves its records with the planned ids their codes give.
const lists: Record<string, Station[]> = {};
const unlisted: string[] = [];
// The sources stations.parquet names, whose lists have been published, so a missing one is lost, not yet to come.
const published = await readRows(`${STORE}/stations.parquet`);
const publishedSources = new Set(published.map((row) => String(row.source)));
for (const [source, adapter] of Object.entries(sources)) {
  if (!adapter.metadata.license.redistribution) continue;
  const list = await readStationList(stationListPath(STORE, source));
  // A list not refreshed since a station was withheld still has it.
  if (list) lists[source] = withoutWithheld(adapter, list);
  // GESLA's list gives every record's fallback copy, so it's always needed.
  else if (source === "gesla" || publishedSources.has(source))
    throw new Error(`No station list for ${source} in ${STORE}, though it has been published`);
  else {
    console.warn(`No station list for ${source} in ${STORE} yet; its records stay planned`);
    unlisted.push(source);
  }
}

// The links publish made, by levels among them, name a CMEMS record's gauge as `LINKS` does:
// taken from stations.parquet, not the level matches, so the rules that refuse a link apply.
const links: { a: string; b: string }[] = [...LINKS];
for (const row of published) {
  const same = (row.same_as as { items?: unknown[] } | null)?.items ?? [];
  for (const other of same) links.push({ a: String(row.id), b: String(other) });
}
const rows = adoptSiblings(
  records.map((record) => ({ record, originator: originatorSeries(record, lists, links) })),
  Object.values(lists).flat(),
);
// GESLA names its files as TICON names its records, so a record's GESLA 4.1
// copy is `gesla/<id>` where 4.1 kept the name (it renamed or dropped RWS's).
// A record that isDropped finds holds another gauge's values, so it stands in for nothing.
const gesla = new Map(lists.gesla!.filter((s) => !isDropped(s.source_id)).map((s) => [s.id, s]));
const geslaOf = (record: TiconRecord) => gesla.get(`gesla/${urlSafe(record.id)}`);
await mkdir(OUT, { recursive: true });
await writeFile(join(OUT, "ticon-inventory.csv"), csv(rows));
await writeFile(join(OUT, "ticon-inventory.md"), summary(rows));
console.log(
  `${rows.length} TICON records, ${listed.size} published, ${records.filter((r) => r.accepted).length} accepted (slackwater-database ${commit})`,
);

/** TICON ids each slackwater-database station file lists, with quality's verdict on each. */
async function listedTicon(): Promise<Map<string, { station: string; accepted: boolean }>> {
  const ids = new Map<string, { station: string; accepted: boolean }>();
  const root = join(TIDE_DATABASE, "stations/tide");
  for (const country of await readdir(root, { withFileTypes: true })) {
    if (!country.isDirectory()) continue;
    for (const file of await readdir(join(root, country.name))) {
      if (!file.endsWith(".yaml")) continue;
      const station = `${country.name}/${file.replace(/\.yaml$/, "")}`;
      const doc = parse(await readFile(join(root, country.name, file), "utf8")) as StationFile;
      for (const source of doc.sources ?? []) {
        if (!source.startsWith("ticon/")) continue;
        const id = source.slice("ticon/".length);
        const other = ids.get(id);
        if (other) throw new Error(`${id} is listed by both ${other.station} and ${station}`);
        // Only an explicit acceptance counts; a record quality hasn't judged isn't accepted.
        const accepted = doc.computed?.sources?.[source]?.quality?.accepted === true;
        ids.set(id, { station, accepted });
      }
    }
  }
  return ids;
}

type Row = { record: TiconRecord; originator: Originator };

function csv(rows: Row[]): string {
  const header = [
    "ticon_id",
    "name",
    "country",
    "contributor",
    "published",
    "accepted",
    "station",
    "commercial_use",
    "epoch_start",
    "epoch_end",
    "declared_originator",
    "originator_source",
    "originator_id",
    "distance_km",
    "status",
    "note",
    "gesla_id",
    "gesla_commercial_use",
  ];
  const lines = rows.map(({ record: r, originator: x }) =>
    [
      r.id,
      r.name,
      r.country,
      r.contributor,
      r.published,
      r.accepted,
      r.station ?? "",
      r.commercial_use,
      r.epoch.start,
      r.epoch.end,
      r.declared ?? "",
      x.source,
      x.id ?? "",
      x.distance_km ?? "",
      x.status,
      x.note ?? "",
      geslaOf(r)?.id ?? "",
      geslaOf(r)?.commercial_use ?? "",
    ]
      .map(cell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n") + "\n";
}

function cell(value: unknown): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function summary(rows: Row[]): string {
  const published = rows.filter((r) => r.record.published);
  const accepted = published.filter((r) => r.record.accepted);
  const count = (group: Row[], status: Status) =>
    group.filter((r) => r.originator.status === status).length;
  const inGesla = (group: Row[], status: Status) =>
    group.filter((r) => r.originator.status === status && geslaOf(r.record)).length;
  const acceptedInGesla = accepted.filter((r) => geslaOf(r.record)).length;
  const bySource = [...Map.groupBy(accepted, (r) => r.originator.source).entries()].sort(
    (a, b) => b[1].length - a[1].length,
  );
  const statusOf = (group: Row[]) =>
    STATUSES.filter((s) => count(group, s))
      .map((s) => `${s} ${count(group, s)}`)
      .join(", ");
  const contributors = (group: Row[]) =>
    [...new Set(group.map((r) => r.record.contributor))].sort().join(", ");
  const meaning: Record<Status, string> = {
    ready: "An adapter exists and the record matched one of its stations",
    planned: "Cleared source, adapter in the plan",
    to_match:
      "Commercial-use terms cleared, but the CMEMS copy still needs an admitted matching station; not a scientific-clearance label",
    license: "The source's terms need confirming first",
    unmatched: "An adapter exists, but no station matched, or two matched equally; check by hand",
    restricted: "The source forbids it; stays on TICON",
  };

  return `# TICON inventory

Generated by \`npm run ticon:inventory\` from slackwater-database at \`${commit}\` and the station lists in the store, by the nightly Reports workflow. The CSV has one row per TICON record. This is phase 2 of [the plan](/docs/plans/plan.md).

slackwater-database holds ${rows.length} TICON records. ${published.length} are listed in its station files, and its quality evaluation accepts ${accepted.length} of those; it still routes the rest, marked rejected. Work is ordered by accepted records.${unlisted.length ? ` The store had no station list for ${unlisted.join(", ")}, so their records show the planned ids their codes give.` : ""}

| Status | Accepted | Accepted, in GESLA | All listed | Meaning |
| --- | --- | --- | --- | --- |
${STATUSES.map((s) => `| ${s} | ${count(accepted, s)} | ${inGesla(accepted, s)} | ${count(published, s)} | ${meaning[s]} |`).join("\n")}

The status is the originator's: the aim is an adapter for every source in GESLA, which brings live values and years after GESLA's release. ${acceptedInGesla} of the ${accepted.length} accepted records have a GESLA 4.1 copy listed in the store (\`gesla_id\` in the CSV), which can stand in for the originator in a re-fit. \`gesla_commercial_use\` gives the copy's terms as the \`gesla\` source tags them, from GESLA's table and its contributor's terms where this repo knows them; where the originator's own terms are still unconfirmed (\`license\`), take the stricter until they are. GESLA 4.1 renamed or dropped RWS's records, so this name match finds no RWS copy; [the GESLA adapter's README](/src/sources/gesla/README.md) maps some of the renamed ones by hand.

## By originator source

Accepted records only, in the order to build adapters: most records first.

| Source | Records | Status | TICON contributors |
| --- | --- | --- | --- |
${bySource.map(([source, group]) => `| ${source} | ${group.length} | ${statusOf(group)} | ${contributors(group)} |`).join("\n")}

## How records are matched

- **Codes in the id.** TICON ids end in \`<code>-<country>-<contributor>\`. ISPRA records name the gauge in the id, as GESLA's do, so they map to \`ispra\` by that name. NOAA, USGS, REFMAR, Norwegian (\`nhs\`) and SMHI records carry the originator's station code, so they map to \`coops\`, \`usgs\` (with the leading zero TICON drops restored, to USGS's 8, 10 or 15 digits, or to 9 where USGS lists that site), \`kartverket\`, \`refmar\` and \`smhi\`. WSV and BfG records carry a PEGELONLINE number, used when a PEGELONLINE station with levels has it, retired or not.
- **Declared provenance.** UHSLC and JODC records use slackwater-database's [\`sources/ticon/provenance.ts\`](https://github.com/openwatersio/slackwater-database/blob/main/sources/ticon/provenance.ts), so a relay of a NOAA, Kartverket or JMA gauge goes to that originator, as slackwater-database already treats it. Other UHSLC records go to UHSLC itself, and other JODC records to JODC by the code in their id: the JHOD station numbers some declare aren't JODC's codes.
- **Position.** RWS records, WSV and BfG records without a PEGELONLINE number, Marine Institute coastal (\`mi_c\`) records, and CMEMS records in countries whose feed has a list in the store (France's once REFMAR's is there) match a station with levels, retired or not: one within 50 m outright, else the best name match within 5 km (counting shared words, including ones like "buiten" that separate an outer harbor from an inner one, or a short name all of whose words the station's has, such as "Hov" in "Hov Havn I"), else the nearest within 1 km. Two equally good stations more than 100 m apart leave the record unmatched, unless the source's \`same_as\` names them as one gauge, as the EA does an mAOD series and the chart datum series it replaced; then the active one is matched, even where the retired one is within 50 m. Never by name alone, since RWS and CMEMS spell places differently. A CMEMS record linked to a station of its national feed (\`LINKS\` in [\`src/same-as.ts\`](/src/same-as.ts), or a link in the published \`stations.parquet\`, such as one by levels) matches that station wherever CMEMS places it, or stays \`to_match\` if it isn't a station with levels; the UK's match the EA first.
- **Same station.** A record still unmatched takes the match of another record in its slackwater-database station file, since slackwater-database merges records only when they're the same gauge.
- **UK gauges.** BODC's records, and UK CMEMS ones, match an EA gauge by position, as above, once the EA's list is in the store, and BODC's own gauge once its list is. NOC's records of gauges outside the UK network stay \`restricted\`: BODC's open data is the UK network's alone.
- **CMEMS elsewhere.** CMEMS records in countries whose feed has no list in the store yet are \`to_match\`: cleared once matched to one of that feed's stations, not before.
- **Irish river gauges.** Marine Institute river (\`mi_r\`) records are \`unmatched\`: their dataset names no datum, so the adapter doesn't list them.
- **Contributor.** The rest map by contributor to a planned source, with its license status from Open Waters' internal sources research. A record's own \`commercial_use\` is TICON's terms for its copy; the originator's series comes under the originator's terms.

"Ready" means a station matched. German records' PEGELONLINE history reaches back to 2000 at most, and not at all at gauges without a download, so the rest comes from GESLA's copies (\`gesla\`). "Planned" and "license" ids are built from codes and not yet checked against the source's station list.
${
  credits.length
    ? `
## Credit

The record names, countries and dates come from TICON through slackwater-database, which asks for these credits:

${credits.map((c) => `- ${c}`).join("\n")}
`
    : ""
}`;
}
