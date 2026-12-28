// Run with node scripts/deception-pass.ts. Local observation audit only.
// See docs/plans/current-observations.md for the separate fit checks.
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { hash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdtemp, lstat, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { dataOf, metadata, metadataOf } from "../src/sources/coops/index.ts";
import { readRows, writeRows } from "../src/store/parquet.ts";

const blocks = [
  [
    "20170420",
    "20170519",
    6656,
    "f670bfd041f5ff7c253b5eaf1ca1122313963207a404b1e9db02c44699e9be72",
  ],
  [
    "20170520",
    "20170618",
    7146,
    "4d924c8af2c4769929f61d2c5381e31a5313700e0cafe8dc189cbe4d94ac3251",
  ],
  [
    "20170619",
    "20170718",
    7168,
    "a557292b76457d2d30aefdb648264e2961acbaab7d5df1637b35f2912486bad1",
  ],
  [
    "20170719",
    "20170817",
    7125,
    "6485508d5e30157cb03bdde100ffb13954f61ca634e0eb8ca90cfbc1c8b2046e",
  ],
  [
    "20170818",
    "20170908",
    4763,
    "03bc9414434ed72845f8c8e7ad2cbb76b8d6e01e9baef1523eb138c183bdc2ba",
  ],
] as const;

// CO-OPS Technical Report 093, introduction (NCOP collection) and §6.8
// (mount movement). These bounds describe position, not cell acceptance.
// Pin the same survey evidence as the observations. A revised good interval
// or deployment geometry requires a new audit even if velocities are unchanged.
const evidence = {
  deployments: "05442f229eac675d09d0d2b34d4a14b68661fb866377db8e6c4e3f2023e3a226",
  bins: "f22923fe3241b1cf99b55878996955d3c76602e6160b1e8a44a3a4d191fac08d",
};
const report =
  "https://tidesandcurrents.noaa.gov/publications/CO-OPS_tecrpt_93_PugetSound_Tech_Report_Final.pdf";
const first = "2017-04-26 17:18";
const last = "2017-05-27 17:59";
const file = "PUG1701-33.parquet";
const columns = {
  utc: "VARCHAR",
  speed_cm_s: "DOUBLE",
  direction_deg: "INTEGER",
  bin: "INTEGER",
  echo1: "INTEGER",
  echo2: "INTEGER",
  echo3: "INTEGER",
  echo4: "INTEGER",
  corr1: "INTEGER",
  corr2: "INTEGER",
  corr3: "INTEGER",
  corr4: "INTEGER",
};
const fields = ["t", "s", "d", "b", ...Object.keys(columns).slice(4)];

export function observation(row: Record<string, string>) {
  checkedMinute(row.t);
  if (
    Object.keys(row).length !== fields.length ||
    row.b !== "33" ||
    !Number.isFinite(Number(row.s)) ||
    Number(row.d) > 360 ||
    fields.slice(2).some((k) => !/^\d+$/.test(row[k]) || Number(row[k]) > 2147483647) ||
    !fields.slice(1).every((k) => typeof row[k] === "string" && /^\d+(\.\d+)?$/.test(row[k]))
  )
    throw new Error("Unexpected PUG1701 bin or incomplete detailed observation at " + row.t);
  return Object.fromEntries(
    Object.keys(columns).map((key, i) => [key, i === 0 ? row.t : Number(row[fields[i]])]),
  );
}

export function checkedMinute(utc: string) {
  if (typeof utc !== "string") throw Error("Invalid PUG1701 clock");
  const time = Date.parse(utc.replace(" ", "T") + ":00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 16).replace("T", " ") !== utc)
    throw Error("Invalid PUG1701 clock");
  return time;
}

export function inWindow(utc: string) {
  return first <= utc && utc <= last;
}

// Report 093 pp. 13–14 gives the survey design. Neither the upper bound on
// pings nor the API's ping_int field proves a particular ensemble's ping count.
export function samplingEvidence(rows: Record<string, unknown>[]) {
  const grids: { firstUtc: string; lastUtc: string; offsetSeconds: number; rows: number }[] = [];
  for (const row of rows) {
    const utc = String(row.utc);
    if (!inWindow(utc)) continue;
    const offsetSeconds = (checkedMinute(utc) / 1000) % 360;
    const prev = grids.at(-1);
    if (!Number.isInteger(offsetSeconds) || (prev && utc <= prev.lastUtc))
      throw Error("Invalid PUG1701 clock");
    if (!prev || prev.offsetSeconds !== offsetSeconds) {
      grids.push({ firstUtc: utc, lastUtc: utc, offsetSeconds, rows: 1 });
    } else {
      prev.lastUtc = utc;
      prev.rows++;
    }
  }
  if (!grids.length) throw Error("Missing PUG1701 clock");
  return {
    surveyDesign: {
      report,
      pages: [13, 14],
      reportSha256: "5ac92380fc792afccf35e8f28d7498c4d8b9904f185745605d198d8873ce26e8",
      cadenceSeconds: 360,
      averagingSeconds: 360,
      statistic: "velocity-ensemble",
      timestampReference: "center",
      maximumPings: 360,
    },
    verifiedPingCount: null,
    verifiedClockCorrectionSeconds: null,
    publishedGridsInStableInterval: grids,
  };
}

export function verifySampling(version: number, stored: unknown, rows: Record<string, unknown>[]) {
  const evidence = samplingEvidence(rows);
  if (
    !(version === 1 && stored === undefined) &&
    !(version === 2 && isDeepStrictEqual(stored, evidence))
  )
    throw Error("Unexpected PUG1701 sampling evidence");
  return evidence;
}

// Pin the audited values, including all eight diagnostics. Counts alone
// cannot catch a duplicate replacing a missing minute or a NOAA revision.
function verify(rows: Record<string, unknown>[]) {
  const values = rows.map((row) => Object.keys(columns).map((k) => row[k]));
  const digest = hash("sha256", JSON.stringify(values));
  if (digest !== "420e05174e8dda1c6da15dfb33c493256f01976d628f9a67cb18deb7700cec3f")
    throw new Error(
      "PUG1701 differs from the audited bin 33 series. Reconcile changes before use.",
    );
  return digest;
}

function canonical(path: string): string {
  if (path.split(sep).includes(".."))
    throw Error("Use an absolute store path without parent segments");
  path = resolve(path);
  try {
    return realpathSync.native(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    // A store can be absent below an existing alias such as /var on macOS.
    return join(canonical(dirname(path)), basename(path));
  }
}

export function checkDirectory(path: string, stores: string[]) {
  if (/[*?[\]]/.test(path)) throw new Error("Parquet path must be literal");
  const a = join(canonical(path), sep);
  for (const store of stores) {
    if (store.startsWith("s3://")) continue;
    const b = join(canonical(store), sep);
    if (a.startsWith(b) || b.startsWith(a)) throw new Error("Pilot overlaps a level store");
  }
}

export function levelStores() {
  return [process.env.STILLWELL_STORE ?? "data", process.env.STILLWELL_RESTRICTED_STORE].filter(
    (s): s is string => s !== undefined,
  );
}

// Check the parent before making a directory. A sibling store below the
// temporary root is fine. Check the chosen child separately before writing.
export async function temporaryRoot(stores: string[]) {
  const root = await realpath(tmpdir());
  for (const store of stores)
    if (!store.startsWith("s3://") && join(root, sep).startsWith(join(canonical(store), sep)))
      throw Error("Pilot overlaps a level store");
  return root;
}

// Pin the reviewed CO-OPS fit, offline use and derivative terms, including
// their attribution and notice. Stop for review if the record changes.
export function checkRights(
  license: typeof metadata.license,
  record = readFileSync(new URL("../src/sources/coops/rights.jsonld", import.meta.url)),
) {
  if (
    hash("sha256", record) !== "f74a2ae2ac06e7e640d44e907fec03c0fa714089b3d8606dbccdb05a001ff3f8" ||
    license.id !== "US-Government-Works" ||
    license.redistribution !== true ||
    license.commercial_use !== true ||
    license.url !== "https://tidesandcurrents.noaa.gov/disclaimers.html"
  )
    throw Error("Recheck CO-OPS terms before using PUG1701");
}

export function validRequest(
  index: number,
  request: { url: string; count: number; jsonSha256: string; retrieved: string },
) {
  const [begin, end, count, digest] = blocks[index];
  const t = Date.parse(request?.retrieved);
  return (
    request?.url === requestURL(begin, end) &&
    request.count === count &&
    request.jsonSha256 === digest &&
    Number.isFinite(t) &&
    new Date(t).toISOString() === request.retrieved
  );
}

export async function readBack(directory: string) {
  checkRights(metadata.license);
  directory = await realpath(directory);
  checkDirectory(directory, levelStores());
  const path = join(directory, file);
  const header = join(directory, "manifest.json");
  for (const file of [header, path]) {
    const info = await lstat(file);
    // The audited Parquet is under 1 MiB. Leave room for other encodings.
    if (!info.isFile() || info.size > 8 * 1024 * 1024)
      throw Error("Observation files must be local to the pilot directory");
  }
  const manifest = JSON.parse(await readFile(header, "utf8"));
  if (
    (manifest.version !== 1 && manifest.version !== 2) ||
    manifest.report !== report ||
    manifest.station !== "PUG1701" ||
    manifest.bin !== 33 ||
    manifest.sample_qc !== null ||
    manifest.source !== metadata.attribution ||
    manifest.terms !== metadata.license.url ||
    manifest.fit !== "unassessed" ||
    JSON.stringify(manifest.stableUtcInclusive) !== JSON.stringify([first, last]) ||
    !Array.isArray(manifest.requests) ||
    manifest.requests.length !== blocks.length ||
    !blocks.every((_, i) => validRequest(i, manifest.requests[i]))
  )
    throw new Error("Unexpected PUG1701 observation manifest");
  for (const [name, expected] of Object.entries(evidence)) {
    if (hash("sha256", JSON.stringify(manifest.survey[name])) !== expected)
      throw new Error("Unexpected survey metadata");
  }
  if (manifest.file !== file || hash("sha256", await readFile(path)) !== manifest.fileSha256)
    throw new Error("PUG1701 file does not match manifest");
  const rows = await readRows(path);
  if (verify(rows) !== manifest.seriesSha256) throw new Error("Series does not match manifest");
  if (manifest.survey.bins.bins[32].num !== manifest.bin) throw Error("Unexpected bin geometry");
  const sampling = verifySampling(manifest.version, manifest.sampling, rows);
  return { rows, manifest, sampling };
}

function requestURL(begin: string, end: string) {
  return `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents&station=PUG1701&begin_date=${begin}&end_date=${end}&bin=33&expand=detailed&units=metric&time_zone=gmt&format=json&application=Stillwell`;
}

export async function writePilot<T>(
  root: string,
  prefix: string,
  write: (directory: string) => Promise<T>,
) {
  const directory = await mkdtemp(join(root, prefix));
  try {
    checkDirectory(directory, levelStores());
    return await write(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function run() {
  checkRights(metadata.license);
  const root = await temporaryRoot(levelStores());
  const survey: Record<string, unknown> = {};
  for (const [name, expected] of Object.entries(evidence)) {
    const result = await metadataOf("stations/PUG1701/" + name + ".json", true);
    if (hash("sha256", JSON.stringify(result)) !== expected)
      throw new Error("Recheck PUG1701 " + name + " against the survey");
    survey[name] = result;
  }
  const rows: ReturnType<typeof observation>[] = [];
  const requests: Parameters<typeof validRequest>[1][] = [];
  for (const [begin, end, count] of blocks) {
    const url = requestURL(begin, end);
    const response = await dataOf<{
      metadata?: { id: string };
      data?: Record<string, string>[];
      error?: { message: string };
    }>(url, true);
    if (response.error) throw new Error(`${begin}: ${response.error.message}`);
    if (
      response.metadata?.id !== "PUG1701" ||
      !Array.isArray(response.data) ||
      response.data.length !== count
    )
      throw new Error(`Unexpected PUG1701 response for ${begin}, expected ${count} observations`);
    requests.push({
      url,
      retrieved: new Date().toISOString(),
      count,
      jsonSha256: hash("sha256", JSON.stringify(response)),
    });
    if (!validRequest(requests.length - 1, requests.at(-1)!))
      throw Error("Recheck PUG1701 response for " + begin);
    rows.push(...response.data.map(observation));
  }
  const seriesSha256 = verify(rows);
  await writePilot(root, "stillwell-deception-", async (directory) => {
    const path = join(directory, file);
    await writeRows(path, rows, columns, "utc");
    const manifest = {
      version: 2,
      sampling: samplingEvidence(rows),
      file,
      fileSha256: hash("sha256", await readFile(path)),
      seriesSha256,
      requests,
      source: metadata.attribution,
      terms: metadata.license.url,
      report,
      survey,
      station: "PUG1701",
      bin: 33,
      sample_qc: null,
      stableUtcInclusive: [first, last],
      fit: "unassessed",
    };
    await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    const { rows: stored } = await readBack(directory);
    const candidates = stored.filter((row) => inWindow(String(row.utc)));
    console.log({
      directory,
      observed: stored.length,
      insideStableWindow: candidates.length,
      outsideStableWindow: stored.length - candidates.length,
      fit: manifest.fit,
    });
  });
}

// Node 24.0 and 24.1 lack import.meta.main. Resolve aliases in the fallback.
export function isPilotMain(meta: ImportMeta) {
  const entry = process.argv[1];
  return (
    meta.main ??
    Boolean(
      entry && existsSync(entry) && meta.url === pathToFileURL(realpathSync.native(entry)).href,
    )
  );
}

if (isPilotMain(import.meta)) {
  // This process writes only local files. Avoid DuckDB's remote extension setup.
  delete process.env.S3_ENDPOINT;
  await run();
}
