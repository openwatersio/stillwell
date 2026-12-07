/**
 * The errata roundup: for each source with errata not yet reported or
 * questions not yet asked, a draft of the message to its agency (`draft`),
 * with the channel from the adapter's `metadata.contact`, and those held
 * back, whose `report` or `answer` says why. A person translates it into the
 * agency's language, approves and sends it, then records `reported` and
 * `report` on each erratum, and `asked` on each question.
 * Also checks that every erratum ID the code cites is an entry.
 *
 *   npm run errata              every source with unreported errata or unasked questions
 *   npm run errata -- refmar    one or more sources
 *
 * An erratum given by a rule whose stations the draft lists (`StationRule.listed`) names those the
 * store's `stations.parquet` lists it at, read from STILLWELL_STORE (as ingest reads it, such as
 * https://stillwell.openwaters.io); the run stops where that file can't be read.
 */
import { fileURLToPath } from "node:url";
import { citedIn } from "../src/citations.ts";
import { draft, publishedMembers } from "../src/errata.ts";
import { errata, errataProblems, questions, sources } from "../src/sources/index.ts";
import { readRows } from "../src/store/parquet.ts";
import { stationsPath } from "../src/store/paths.ts";
import { STORE } from "../src/store/stores.ts";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

for (const p of errataProblems) console.error(p);
if (errataProblems.length) process.exitCode = 1;
const ids = new Set(errata.map((e) => e.id));
const stray = [...citedIn(SRC)].filter(([id]) => !ids.has(id));
for (const [id, where] of stray)
  console.error(`${where.join(", ")} cites ${id}, which no entry holds`);
if (stray.length) process.exitCode = 1;

const asked = process.argv.slice(2);
for (const id of asked) if (!sources[id]) throw new Error(`Unknown source ${id}`);
// Read only where a draft lists such stations, so a source without one needs no store.
const listing = errata.some(
  (e) => e.rule?.listed && !e.reported && (!asked.length || asked.includes(e.source)),
);
const rows = listing ? await readRows(stationsPath(STORE)) : [];
if (listing && !rows.length)
  throw new Error(
    `${stationsPath(STORE)} lists no station, so the rule errata's stations can't be drafted; set STILLWELL_STORE, such as to https://stillwell.openwaters.io`,
  );
const drafted = publishedMembers(errata, rows);
for (const [id, { metadata }] of Object.entries(sources)) {
  if (asked.length && !asked.includes(id)) continue;
  const { text, held } = draft(id, metadata, drafted, questions);
  for (const h of held) console.error(h);
  if (text) console.log(text);
}
