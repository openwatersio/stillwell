/**
 * Compare a sample of a store's files with their definitions in
 * src/store/files.ts: `sources.json` and `errata.json` with their JSON
 * Schemas; `stations.parquet`, the offsets and links; each source's list,
 * years, analysis and yesterday's daily file where it has them; one year file of
 * observed levels per source, the latest its inventory lists; and the
 * examples of the other series. It also compares each source's constituent rows
 * with the counts and digests its fits name. Prints what differs and exits 1 if anything
 * does. The weekly bucket check runs it against the public store.
 *
 *   node scripts/check-files.ts [https://stillwell.openwaters.io]
 */
import { setTimeout as sleep } from "node:timers/promises";
import { inventoryProblems } from "../src/fit/store.ts";
import { USER_AGENT } from "../src/http.ts";
import { FILES, JSON_FILES, jsonProblems, type ParquetFile } from "../src/store/files.ts";
import { checkFile, isMissing, readRows } from "../src/store/parquet.ts";
import {
  analysisPath,
  constituentsPath,
  daysPath,
  fitDatumsPath,
  fitsPath,
  recentDayPath,
  recentDays,
  referencesPath,
  seriesPath,
  stationListPath,
  stepsPath,
  yearsPath,
} from "../src/store/paths.ts";

const base = process.argv[2] ?? "https://stillwell.openwaters.io";
// The JSON files are fetched, so only an HTTP(S) store can be checked.
if (!/^https?:\/\//.test(base)) throw new Error(`${base}: only an HTTP(S) store can be checked`);
let failed = false;
const report = (path: string, problems: string[]) => {
  console.log(`${problems.length ? "✗" : "✓"} ${path}`);
  for (const p of problems.slice(0, 20)) console.log(`    ${p}`);
  if (problems.length > 20) console.log(`    and ${problems.length - 20} more`);
  if (problems.length) failed = true;
};

const json: Record<string, unknown> = {};
for (const [path, schema] of Object.entries(JSON_FILES)) {
  const response = await fetch(`${base}/${path}`, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) report(path, [`HTTP ${response.status}`]);
  else report(path, jsonProblems(schema, (json[path] = await response.json())));
}
// The per-source files are found through sources.json, so without any there's nothing to sample.
const sources = ((json["sources.json"] ?? []) as { id: string }[]).map((s) => s.id);
if (!sources.length) report("sources.json", ["no sources"]);

/** Check a file; one a source doesn't have yet, such as a daily file, is skipped when `optional`. */
async function check(path: string, file: ParquetFile, optional = false): Promise<void> {
  try {
    report(path, await checkFile(`${base}/${path}`, file));
  } catch (error) {
    if (optional && isMissing(error)) console.log(`- ${path}: none`);
    else report(path, [String(error)]);
  }
}

/** The sources whose constituent rows weren't the ones their fits name, and what differed. */
const mismatched = new Map<string, string[]>();

/** Compare a source's constituent rows with its fits, and report it unless a second read has to settle it. */
async function checkInventory(source: string, first?: string[]): Promise<void> {
  const path = `${constituentsPath("", source)} against ${fitsPath("", source)}`;
  try {
    const problems = await inventoryProblems(base, source);
    if (first) {
      const before = new Set(first);
      report(
        path,
        problems.filter((p) => before.has(p)),
      );
    } else if (problems.length) {
      mismatched.set(source, problems);
      console.log(`? ${path}: differs at ${problems.length} stations, to be read again`);
      for (const p of problems.slice(0, 5)) console.log(`    ${p}`);
    } else report(path, []);
  } catch (error) {
    report(path, [String(error)]);
  }
}

for (const f of [FILES.stations, FILES.offsets, FILES.links, FILES.checks]) await check(f.path, f);
await check(FILES.matches.path, FILES.matches, true);
// A store has none until a publish keeps it.
await check(FILES["checks-history"].path, FILES["checks-history"], true);
for (const f of [FILES.extremes, FILES.predictions, FILES["predicted-extremes"]])
  await check(f.example, f);
for (const source of sources) {
  await check(stationListPath("", source), FILES.lists);
  await check(analysisPath("", source), FILES.analysis, true);
  await check(fitsPath("", source), FILES.fits, true);
  await check(constituentsPath("", source), FILES.constituents, true);
  await checkInventory(source);
  await check(referencesPath("", source), FILES.references, true);
  await check(fitDatumsPath("", source), FILES["fit-datums"], true);
  await check(daysPath("", source), FILES.days, true);
  await check(stepsPath("", source), FILES.steps, true);
  // Yesterday's, which the poller has written whole.
  await check(recentDayPath("", source, recentDays(Date.now(), 2)[0]!), FILES.recent, true);
  const years = yearsPath("", source);
  await check(years, FILES.inventory, true);
  // A missing inventory has no rows; one that can't be read fails the check.
  const rows = await readRows(`${base}/${years}`).catch((error: unknown) => {
    report(years, [String(error)]);
    return [];
  });
  const latest = rows
    .filter((r) => r.year !== null)
    .sort((a, b) => Number(b.year) - Number(a.year) || String(a.id).localeCompare(String(b.id)))[0];
  if (latest) {
    const id = String(latest.id);
    const path = seriesPath(
      "",
      "levels",
      source,
      id.slice(source.length + 1),
      Number(latest.year),
      Number(latest.epoch),
    );
    await check(path, FILES.levels);
  }
}

// A run writes the two files one after the other, so only what two reads some minutes apart both
// find is a problem. One wait serves every source, so a fault in
// many still ends within the bucket check's time limit.
if (mismatched.size) {
  console.log(`reading again in 5 minutes: ${[...mismatched.keys()].join(", ")}`);
  await sleep(5 * 60_000);
  for (const [source, first] of mismatched) await checkInventory(source, first);
}

process.exit(failed ? 1 : 0);
