/**
 * Writes a draft to each agency of the findings in the store's
 * `checks.parquet` about its own records (src/checks-drafts.ts), one file per
 * source, `<dir>/<source>.md`, and prints what it drafted and left out as
 * Markdown. It sends nothing. Exits nonzero, with no draft written, when
 * `checks.parquet`, `stations.parquet` or a source's list can't be read, when
 * the first two aren't from one publish by the ID in their footers
 * (`readOnePublish` in src/store/parquet.ts), or when a finding names a
 * station `stations.parquet` lacks.
 *
 *   STILLWELL_STORE=https://stillwell.openwaters.io npm run checks:drafts -- drafts
 *
 * The Monthly workflow's publish job runs it right after its publish.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checksDrafts, draftsSummary, monthOf } from "../src/checks-drafts.ts";
import type { Station, StoredStation } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import {
  lastWritten,
  readChecks,
  readOnePublish,
  readPublishedStations,
  readStationList,
} from "../src/store/parquet.ts";
import { checksPath, stationListPath, stationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const [dir] = process.argv.slice(2);
if (!dir) throw new Error("usage: npm run checks:drafts -- <empty directory for the drafts>");
// A draft left from another run would read as this one's.
if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} isn't empty`);

// A finding beside another publish's stations could quote an agency a name or position since corrected.
const [checks, stations] = [checksPath(STORE), stationsPath(STORE)];
const { rows, month, published, publishedAt } = await readOnePublish(
  [checks, stations],
  async () => ({
    rows: await readChecks(checks),
    month: monthOf(await lastWritten(checks)),
    published: new Map((await readPublishedStations(stations)).map((s) => [s.id, s])),
    publishedAt: await lastWritten(stations),
  }),
);
// Every station a finding names is in stations.parquet, but those of a dropped link with no
// distance: a decision or an ID that names a station no list has, at either end.
const missing = [
  ...new Set(
    rows.flatMap((r) =>
      [
        ...(r.finding === "link_dropped" && r.km === null ? [] : [r.station, r.other]),
        ...(r.stations ?? []),
      ]
        .filter((id): id is string => id !== null)
        .filter((id) => !published.has(id)),
    ),
  ),
];
if (missing.length)
  throw new Error(
    `checks.parquet names ${missing.length} stations stations.parquet lacks, such as ${missing.slice(0, 5).join(", ")}, though one publish wrote both`,
  );
// A source's list holds what its record says, which `stations.parquet` doesn't: the adapter's own
// `same_as`, and fields such as UHSLC's contributor. Only the lists `recipient` reads are read:
// the source's of a dropped link with a distance, and both of a pair linked directly.
const sourceOf = (id: string) => id.slice(0, id.indexOf("/"));
const needed = new Set(
  rows
    .flatMap((r) =>
      r.finding === "link_dropped" && r.km !== null
        ? [r.station]
        : (r.finding === "levels_differ" && r.how === "id") ||
            (r.finding === "levels_shifted" && r.how !== null && r.how !== "group")
          ? [r.station, r.other!]
          : [],
    )
    .map(sourceOf),
);
// Publish read each list before it wrote stations.parquet. A list written since isn't the one
// the findings came from, and could send a finding to the wrong agency.
const listed = new Map<string, StoredStation>();
for (const source of [...needed].sort()) {
  const listPath = stationListPath(STORE, source);
  const list = await readStationList(listPath);
  if (!list) throw new Error(`no list for ${source}, which checks.parquet names`);
  if ((await lastWritten(listPath)) > publishedAt)
    throw new Error(
      `${source}'s list was written after stations.parquet, so it isn't the one the findings came from`,
    );
  for (const s of list) listed.set(s.id, s);
}

const result = checksDrafts(
  rows,
  {
    station(id) {
      const s = published.get(id);
      if (!s) throw new Error(`stations.parquet has no ${id}`);
      return { ...listed.get(id), ...s } as Station;
    },
    inRecord(id, other) {
      const s = listed.get(id);
      if (!s) throw new Error(`${id} isn't in its source's list`);
      return sources[s.source]?.linkInRecord?.(s, other) ?? false;
    },
  },
  (source) => sources[source]?.metadata,
  month,
);
mkdirSync(dir, { recursive: true });
for (const d of result.drafts) writeFileSync(join(dir, `${d.source}.md`), d.text);
console.log(draftsSummary(result, rows.length));
