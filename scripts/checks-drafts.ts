/**
 * Writes a draft to each agency of the findings in the store's
 * `checks.parquet` about its own records (src/checks-drafts.ts), one file per
 * source, `<dir>/<source>.md`, and prints what it drafted and left out as
 * Markdown. It sends nothing. Exits nonzero only when `checks.parquet`,
 * `stations.parquet` or a source's list can't be read.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io npm run checks:drafts -- drafts
 *
 * The Monthly workflow runs it after each full publish.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checksDrafts, draftsSummary, monthOf } from "../src/checks-drafts.ts";
import type { StoredStation } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import {
  lastWritten,
  readChecks,
  readPublishedStations,
  readStationList,
} from "../src/store/parquet.ts";
import { checksPath, stationListPath, stationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: npm run checks:drafts -- <empty directory for the drafts>");

const path = checksPath(STORE);
const rows = await readChecks(path);
const month = monthOf(await lastWritten(path));
const published = await readPublishedStations(stationsPath(STORE));
// A source's list holds the fields `isCopyOf` reads that stations.parquet doesn't, such as
// UHSLC's contributor; read only those of sources a pair finding names.
const paired = new Set(
  rows
    .filter((r) => r.finding === "levels_differ" || r.finding === "levels_shifted")
    .flatMap((r) => [r.station, r.other!])
    .map((id) => id.slice(0, id.indexOf("/"))),
);
const listed = new Map<string, StoredStation>();
for (const source of [...paired].sort()) {
  const list = await readStationList(stationListPath(STORE, source));
  if (!list) throw new Error(`no list for ${source}, which checks.parquet names`);
  for (const s of list) listed.set(s.id, s);
}
const stations = new Map(published.map((s) => [s.id, { ...listed.get(s.id), ...s }]));

const result = checksDrafts(
  rows,
  (id) => stations.get(id),
  (source) => sources[source]?.metadata,
  month,
);
// A draft left from another run would read as this one's.
if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} isn't empty`);
mkdirSync(dir, { recursive: true });
for (const d of result.drafts) writeFileSync(join(dir, `${d.source}.md`), d.text);
console.log(draftsSummary(result, rows.length));
