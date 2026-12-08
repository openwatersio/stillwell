import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { decompress } from "fzstd";
import { parquetMetadata, parquetReadObjects } from "hyparquet";
import { currentEpoch, isHeld } from "../../epochs.ts";
import { Blocked, getText, HttpError } from "../../http.ts";
import { assertBatchCanAdvance, batchPath } from "../../jobs/batch-status.ts";
import type { StoredStation } from "../../schema.ts";
import {
  exists,
  readJson,
  readPublishedStations,
  readStationList,
  writeJson,
} from "../../store/parquet.ts";
import { seriesPath, stationListPath, stationsPath } from "../../store/paths.ts";
import { STORE } from "../../store/stores.ts";
import { readYears } from "../../store/years.ts";
import { listStations, metadata, source } from "./index.ts";

const STORE_URL = "https://stillwell.openwaters.io";
const HOUR = 3_600_000;
const HOURS = 24 * 7;
const SIZE = 7;
const SCAN_MS = 30 * 60_000;
const CODE = /^\d{5}$/;

type Reading = { time: number; level: number };
type BatchStation = { code: string; epoch: number; digest: string };
type Batch = { status: "pending" | "verified"; start: number; stations: BatchStation[] };
type State = { after: string | null; batch: Batch | null };

const date = (time: number) => new Date(time).toISOString().slice(0, 10);

function weekAt(start: number) {
  const end = start + HOURS * HOUR;
  const years = [
    ...new Set([new Date(start).getUTCFullYear(), new Date(end - 1).getUTCFullYear()]),
  ];
  return { start, end, years };
}

export function batchWeek(now: number) {
  const midnight = Math.floor(now / (24 * HOUR)) * 24 * HOUR;
  const daysSinceMonday = (new Date(midnight).getUTCDay() + 6) % 7;
  return weekAt(midnight - (daysSinceMonday * 24 + HOURS) * HOUR);
}

export function readingDigest(rows: Reading[], start: number): string | undefined {
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  if (
    sorted.length !== HOURS ||
    sorted.some((r, i) => r.time !== start + i * HOUR || !Number.isFinite(r.level))
  )
    return undefined;
  return createHash("sha256")
    .update(JSON.stringify(sorted.map(({ level }) => Math.fround(level))))
    .digest("hex");
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&(quot|apos|rsquo|rdquo|#39|#34);/g, (_, entity) =>
      entity === "quot" || entity === "#34" ? '"' : entity === "rdquo" ? "”" : "'",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function paragraphs(html: string): string[] {
  return [...html.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)].map((p) => text(p[1]!));
}

export function hasGaugeNotice(html: string, terms: string): boolean {
  const heading = /<h2\b[^>]*\bid="water-levels"[^>]*>[\s\S]*?<\/h2>/i.exec(html);
  if (!heading) return false;
  const after = html.slice(heading.index + heading[0].length);
  const blocks = /^(?:\s*<p(?:\s[^>]*)?>[\s\S]*?<\/p>)+/i.exec(after)?.[0] ?? "";
  const expected = terms.split("\n\n");
  const shown = [...blocks.matchAll(/<p(\s[^>]*)?>([\s\S]*?)<\/p>/gi)].slice(0, expected.length);
  return (
    shown.every(
      (part) =>
        !/\bhidden(?:\s|=|$)|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden/i.test(
          part[1] ?? "",
        ),
    ) && shown.map((part) => text(part[2]!)).join("\n\n") === terms
  );
}

export function hasLicenceNotice(html: string, terms: string): boolean {
  return [...html.matchAll(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi)].some(
    (block) =>
      paragraphs(block[1]!)
        .join("\n\n")
        .replace(/^["“]|["”]$/g, "")
        .replace("[insert User's name or corporate name]", "Open Waters") === terms,
  );
}

async function preflight(
  station: StoredStation,
  published: StoredStation,
  start: number,
): Promise<BatchStation | undefined> {
  const { end } = weekAt(start);
  if (
    isHeld(station.epochs) ||
    !CODE.test(station.source_id) ||
    station.datum !== "CD" ||
    published.datum !== "CD" ||
    published.commercial_use !== false ||
    published.license !== metadata.license.id
  )
    return undefined;
  const epoch = currentEpoch(station.epochs);
  if (epoch.datum !== "CD" || (epoch.since && Date.parse(epoch.since) > start)) return undefined;
  const [live] = await listStations(station.source_id);
  if (
    !live ||
    live.datum !== "CD" ||
    !("iwls_id" in station) ||
    !("series_id" in station) ||
    live.iwls_id !== station.iwls_id ||
    live.series_id !== station.series_id ||
    Object.entries(station.datums).some(
      ([key, offset]) =>
        key !== "CD" && (!(key in live.datums) || Math.abs(live.datums[key]! - offset) > 0.001),
    )
  )
    return undefined;
  const page = await getText(gaugePage(station.source_id), { fresh: true, timeout: 30 });
  if (!hasGaugeNotice(page, metadata.terms!))
    throw new Error(
      gaugePage(station.source_id) + " lacks the exact CHS notice under Water levels",
    );
  const rows = await source.observations!(
    { ...station, ...live, datum: "CD" },
    new Date(start),
    new Date(end),
  );
  const digest = readingDigest(rows, start);
  return digest ? { code: station.source_id, epoch: epoch.id, digest } : undefined;
}

const gaugePage = (code: string) => STORE_URL + "/sources/iwls/" + code + "/";

export async function verifyPublished(batch: Batch, terms: string): Promise<void> {
  const { start, end, years } = weekAt(batch.start);
  for (const station of batch.stations) {
    const page = gaugePage(station.code);
    if (!hasGaugeNotice(await getText(page, { fresh: true, timeout: 30 }), terms))
      throw new Error(page + " lacks the exact CHS notice under Water levels");
    const readings: Reading[] = [];
    for (const year of years) {
      const url = seriesPath(STORE_URL, "levels", metadata.id, station.code, year, station.epoch);
      const bytes = Uint8Array.from(
        Buffer.from(await getText(url, { fresh: true, base64: true, timeout: 30 }), "base64"),
      );
      const footer = parquetMetadata(bytes);
      const fields = new Map(footer.key_value_metadata?.map(({ key, value }) => [key, value]));
      if (
        fields.get("notice") !== terms ||
        fields.get("license") !== metadata.license.url ||
        fields.get("attribution") !== metadata.attribution ||
        fields.get("commercial_use") !== "false"
      )
        throw new Error(url + " lacks the exact CHS notice or licence metadata");
      const rows = await parquetReadObjects({
        file: bytes.buffer,
        metadata: footer,
        columns: ["time", "level_m", "datum"],
        compressors: { ZSTD: (bytes) => decompress(bytes) },
      });
      for (const row of rows) {
        if (!(row.time instanceof Date) || !Number.isFinite(row.time.getTime()))
          throw new Error(url + " has a level without a UTC timestamp");
        const time = row.time.getTime();
        if (time < start || time >= end) continue;
        if (row.datum !== "CD" || typeof row.level_m !== "number")
          throw new Error(url + " has an invalid chart datum level");
        readings.push({ time, level: row.level_m });
      }
    }
    if (readingDigest(readings, start) !== station.digest)
      throw new Error(page + " Parquet readings differ from the verified CHS hours or levels");
    console.log(
      station.code +
        " verified " +
        HOURS +
        " chart datum readings and the exact CHS notice on the page and in " +
        years.join(", "),
    );
  }
}

export function savedBatch(value: unknown): Batch | null {
  if (value === null) return null;
  const batch = value as Batch;
  if (
    !batch ||
    !["pending", "verified"].includes(batch.status) ||
    !Number.isSafeInteger(batch.start) ||
    batchWeek(batch.start + HOURS * HOUR).start !== batch.start ||
    !Array.isArray(batch.stations) ||
    !batch.stations.length ||
    batch.stations.length > SIZE ||
    new Set(batch.stations.map((s) => s?.code)).size !== batch.stations.length ||
    batch.stations.some(
      (s) =>
        !s ||
        !CODE.test(s.code) ||
        !Number.isSafeInteger(s.epoch) ||
        s.epoch < 1 ||
        !/^[a-f0-9]{64}$/.test(s.digest),
    )
  )
    throw new Error("Invalid IWLS batch record");
  return batch;
}

export function orderedCodes(codes: string[], after: string | null): string[] {
  const sorted = [...codes].sort();
  if (after === null) return sorted;
  const next = sorted.findIndex((code) => code > after);
  return next > 0 ? [...sorted.slice(next), ...sorted.slice(0, next)] : sorted;
}

async function readState(path: string): Promise<State> {
  const saved = (await readJson(path)) as State | null;
  if (saved && saved.after !== null && (typeof saved.after !== "string" || !CODE.test(saved.after)))
    throw new Error("Invalid IWLS batch scan position");
  return { after: saved?.after ?? null, batch: savedBatch(saved === null ? null : saved.batch) };
}

export function stopScan(error: unknown): boolean {
  return (
    error instanceof Blocked ||
    (error instanceof HttpError && /returned (401|403|429)\b/.test(error.message))
  );
}

async function main() {
  const path = batchPath(STORE, metadata.id);
  const saved = await readState(path);
  const prior = saved.batch;
  const pending = prior?.status === "pending" ? prior : null;
  if (process.env.GITHUB_EVENT_NAME === "schedule") assertBatchCanAdvance(prior);
  const terms = metadata.terms!;
  if (!hasLicenceNotice(await getText(metadata.license.url, { fresh: true, timeout: 30 }), terms))
    throw new Error("The adapter notice differs from the notice in the live CHS licence");

  const { start, end, years } = pending ? weekAt(pending.start) : batchWeek(Date.now());
  const stations = await readStationList(stationListPath(STORE, metadata.id));
  if (!stations?.length) throw new Error("Refresh the IWLS station list before running a batch");
  const published = new Map(
    (await readPublishedStations(stationsPath(STORE_URL))).map((s) => [s.id, s]),
  );
  const indexed = new Map(stations.map((s) => [s.source_id, s]));
  const inventory = await readYears(STORE, metadata.id);
  if (!inventory) throw new Error("IWLS has no observations inventory; refresh or rebuild it");
  const hasData = new Set(
    [...inventory.values()].filter((row) => row.year !== null).map((row) => row.id),
  );
  let after = saved.after;
  const codes =
    pending?.stations.map((s) => s.code) ??
    orderedCodes(
      stations
        .filter((s) => s.status === "active" && !hasData.has(s.id) && CODE.test(s.source_id))
        .map((s) => s.source_id),
      after,
    );

  const verified: BatchStation[] = [];
  const deadline = Date.now() + SCAN_MS;
  let stationErrors = 0;
  for (const code of codes) {
    if (!pending && Date.now() >= deadline) {
      console.log("IWLS scan time reached; the next run resumes after " + after);
      break;
    }
    const station = indexed.get(code);
    const id = metadata.id + "/" + code;
    const entry = published.get(id);
    const expected = pending?.stations.find((s) => s.code === code);
    if (
      expected &&
      !station &&
      !entry &&
      !hasData.has(id) &&
      !(
        await Promise.all(
          years.map((year) =>
            exists(seriesPath(STORE, "levels", metadata.id, code, year, expected.epoch)),
          ),
        )
      ).some(Boolean)
    ) {
      console.log(code + " was withdrawn and has no remaining batch files");
      continue;
    }
    let check: BatchStation | undefined;
    try {
      if (station && entry) check = await preflight(station, entry, start);
    } catch (error) {
      if (pending) throw error;
      if (stopScan(error)) {
        await writeJson(path, { after: code, batch: prior });
        throw error;
      }
      stationErrors++;
      console.warn(code + " skipped: " + (error instanceof Error ? error.message : String(error)));
    }
    if (!pending) after = code;
    if (!check) {
      if (pending) throw new Error(code + " no longer passes the pending batch's preflight");
      console.log(
        code + " skipped: no confirmed chart datum and complete hourly coverage for " + date(start),
      );
      continue;
    }
    if (expected && check.epoch !== expected.epoch)
      throw new Error(
        code + " changed chart datum epoch; inspect the pending batch before continuing",
      );
    if (expected && check.digest !== expected.digest)
      console.log(code + " has revised CHS readings; the retry will refetch the verified week");
    console.log(code + " chart datum and " + HOURS + " live UTC hours verified");
    verified.push(check);
    if (verified.length === SIZE) break;
  }
  if (!verified.length) {
    if (pending || after !== saved.after)
      await writeJson(path, { after, batch: pending ? null : prior });
    if (stationErrors)
      throw new Error("No IWLS gauge passed preflight and some station checks failed");
    console.log("No eligible IWLS gauges in this scan for the week starting " + date(start));
    return;
  }

  const batch: Batch = { status: "pending", start, stations: verified };
  await writeJson(path, { after, batch });
  const result = spawnSync(
    process.execPath,
    [
      "scripts/ingest.ts",
      "backfill",
      metadata.id,
      verified.map((s) => s.code).join(","),
      date(start),
      date(end),
      ...(pending ? ["--refetch"] : []),
    ],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("IWLS ingest failed; the batch remains pending");
  await verifyPublished(batch, terms);
  await writeJson(path, { after, batch: { ...batch, status: "verified" } });
  console.log(
    "Verified " +
      verified.length +
      " IWLS gauges for " +
      date(start) +
      " through " +
      date(end) +
      " (exclusive)",
  );
}

if (import.meta.main) await main();
