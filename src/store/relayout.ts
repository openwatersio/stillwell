/**
 * The move of a store laid out by type (`obs/<source>/…`, `stations/<source>.parquet`, `fits/…`) to the
 * layout by source in paths.ts: where each old key goes, the check that every key has a place and no two
 * meet, the comparison of a copy with its source, and the signed S3 requests scripts/relayout.ts copies
 * with on R2.
 */
import { createHash, createHmac } from "node:crypto";
import { SOURCE_ID } from "../sources/ids.ts";
import { isStationDir } from "./paths.ts";

/** The type-first folders of series files, by their folder in a source's. */
const SERIES: Record<string, string> = {
  obs: "levels",
  extremes: "extremes",
  predictions: "predictions",
  "predicted-extremes": "predicted-extremes",
};

/** Store-wide files that keep their key. */
const KEPT = new Set([
  "stations.parquet",
  "sources.json",
  "errata.json",
  "datapackage.json",
  "sources.schema.json",
  "errata.schema.json",
]);

const source = (id: string, key: string): string => {
  if (!SOURCE_ID.test(id)) throw new Error(`${key}: "${id}" isn't a source ID`);
  return id;
};

/** A key of the type-first layout, at its key in the source-first one; throws for a key of any other shape. */
export function relayoutKey(key: string): string {
  if (KEPT.has(key)) return key;
  const parts = key.split("/");
  const [top, a, b, c, d] = parts;
  const n = parts.length;
  if (top === "migrations.json" && n === 1) return ".state/migrations.json";
  if (top === "stations") {
    if (n === 2) {
      const root = /^(offsets|links|matches)\.parquet$/.exec(a!);
      if (root) return a!;
      const list = /^(.+)\.parquet$/.exec(a!);
      if (list) return `${source(list[1]!, key)}/stations.parquet`;
    }
    if (n === 3) {
      const file = /^(.+)\.(parquet|json)$/.exec(b!);
      const name = file && `${source(file[1]!, key)}`;
      if (a === "years" && file?.[2] === "parquet") return `${name}/inventory.parquet`;
      if (a === "analysis" && file?.[2] === "parquet") return `${name}/analysis.parquet`;
      if (a === "bounds" && file?.[2] === "parquet") return `${name}/.state/bounds.parquet`;
      if (["empty", "backfilled", "requalify"].includes(a!) && file?.[2] === "json")
        return `${name}/.state/${a}.json`;
    }
  }
  if (top === "history" && n === 4 && (a === "stations" || a === "analysis") && c)
    return `${source(b!, key)}/.state/history/${a}/${c}`;
  if (top === "fits") {
    const file = /^(.+)\.parquet$/.exec((n === 2 ? a : b) ?? "");
    if (file && n === 2) return `${source(file[1]!, key)}/fits.parquet`;
    if (file && n === 3 && a === "references") return `${source(file[1]!, key)}/references.parquet`;
    if (file && n === 3 && a === "datums") return `${source(file[1]!, key)}/datums.parquet`;
  }
  if (top === "constituents" && n === 2) {
    const file = /^(.+)\.parquet$/.exec(a!);
    if (file) return `${source(file[1]!, key)}/constituents.parquet`;
  }
  if (top === "recent" && n === 3 && /^\d{4}-\d{2}-\d{2}\.parquet$/.test(b!))
    return `${source(a!, key)}/recent/${b}`;
  if (top === "site" && a === "reports" && n === 3 && b!.endsWith(".json"))
    return `.state/reports/${b}`;
  if (top === "applied" && n === 2 && a!.endsWith(".json"))
    return a === "baseline.json"
      ? ".state/applied-baseline.json"
      : `${source(a!.replace(/\.json$/, ""), key)}/.state/applied.json`;
  const folder = Object.hasOwn(SERIES, top!) ? SERIES[top!] : undefined;
  if (folder && b && !isStationDir(b))
    throw new Error(`${key}: station ${b} would name one of its source's own files or folders`);
  if (folder) {
    const year = /^\d{4}\.parquet$/;
    // Epoch 1's files sit in the station's directory; a later epoch's in a numbered one.
    if (n === 4 && year.test(c!) && b) return `${source(a!, key)}/${b}/${folder}/1/${c}`;
    // The type-first layout had no folder for epoch 1, so a `1` here isn't one of its keys.
    if (n === 5 && /^([2-9]|[1-9]\d+)$/.test(c!) && year.test(d!) && b)
      return `${source(a!, key)}/${b}/${folder}/${c}/${d}`;
  }
  throw new Error(`${key}: not a key of the type-first layout`);
}

export type Entry = { key: string; to: string; size: number; etag: string };

/** Map every listed object, refusing any key `relayoutKey` doesn't know (less those `leave` matches) and two keys that meet. */
export function plan(
  objects: { key: string; size: number; etag: string }[],
  leave?: RegExp,
): { entries: Entry[]; left: string[] } {
  if (!objects.length) throw new Error("the store to copy lists no keys");
  const entries: Entry[] = [];
  const left: string[] = [];
  const unknown: string[] = [];
  for (const o of objects) {
    if (leave?.test(o.key)) {
      left.push(o.key);
      continue;
    }
    try {
      entries.push({ ...o, to: relayoutKey(o.key) });
    } catch (error) {
      unknown.push((error as Error).message);
    }
  }
  if (unknown.length)
    throw new Error(
      `${unknown.length} keys have no place in the new layout:\n${unknown.slice(0, 50).join("\n")}`,
    );
  const seen = new Map<string, string>();
  for (const e of entries) {
    const other = seen.get(e.to);
    if (other) throw new Error(`${other} and ${e.key} both go to ${e.to}`);
    seen.set(e.to, e.key);
  }
  return { entries, left };
}

/** S3's encoding of a key or query value: every byte but unreserved characters, and `/` kept where `slash`. */
export function encode(text: string, slash = false): string {
  return [...new TextEncoder().encode(text)]
    .map((byte) => {
      const ch = String.fromCharCode(byte);
      if (/[A-Za-z0-9\-._~]/.test(ch) || (slash && ch === "/")) return ch;
      return `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    })
    .join("");
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const hmac = (key: Buffer | string, text: string) =>
  createHmac("sha256", key).update(text).digest();

/** A request to R2's S3 API, signed with AWS Signature Version 4. */
export function signedRequest(
  method: string,
  path: string,
  query: Record<string, string>,
  headers: Record<string, string>,
  env: { endpoint: string; key: string; secret: string; region: string },
  now = new Date(),
  payload = "UNSIGNED-PAYLOAD",
): { url: string; headers: Record<string, string> } {
  const base = new URL(
    /^https?:\/\//.test(env.endpoint) ? env.endpoint : `https://${env.endpoint}`,
  );
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encode(k)}=${encode(query[k]!)}`)
    .join("&");
  const all: Record<string, string> = {
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()])),
    host: base.host,
    "x-amz-content-sha256": payload,
    "x-amz-date": stamp,
  };
  const names = Object.keys(all).sort();
  const canonical = [
    method,
    encode(path, true),
    canonicalQuery,
    names.map((k) => `${k}:${all[k]}\n`).join(""),
    names.join(";"),
    payload,
  ].join("\n");
  const scope = `${day}/${env.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  let signingKey = hmac(`AWS4${env.secret}`, day);
  for (const part of [env.region, "s3", "aws4_request"]) signingKey = hmac(signingKey, part);
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  const { host: _host, ...sent } = all;
  void _host;
  return {
    url: `${base.origin}${encode(path, true)}${canonicalQuery ? `?${canonicalQuery}` : ""}`,
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${env.key}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
    },
  };
}

/** Whether an ETag is a multipart upload's, which isn't the object's MD5 and needn't survive a copy. */
export const isMultipart = (etag: string) => etag.includes("-");

/**
 * What a `copy` has done, by new key: the source's ETag it copied, which `CopyObject` held it to
 * (`x-amz-copy-source-if-match`), and the ETag the copy got. A later line for a key replaces an earlier.
 */
export type Journal = Map<string, { from: string; copied: string }>;

/** A journal line: old key, the source's ETag, new key and the copy's ETag. */
export const journalLine = (e: Pick<Entry, "key" | "etag" | "to">, copied: string) =>
  `${e.key}\t${e.etag}\t${e.to}\t${copied}\n`;

/** The journal `journalLine` wrote; a line cut short, as a stopped run can leave, is passed over. */
export function readJournal(text: string): Journal {
  const journal: Journal = new Map();
  for (const line of text.split("\n")) {
    const [, from, to, copied, ...rest] = line.split("\t");
    if (from && to && copied && !rest.length) journal.set(to, { from, copied });
  }
  return journal;
}

/** Why an entry's copy isn't its source's current version, or null when it is. */
function mismatch(
  e: Entry,
  c: { size: number; etag: string } | undefined,
  journal: Journal,
): string | null {
  if (!c) return `missing (from ${e.key})`;
  if (c.size !== e.size) return `${c.size} bytes, ${e.key} has ${e.size}`;
  if (!isMultipart(e.etag))
    return c.etag === e.etag ? null : `ETag ${c.etag}, ${e.key} has ${e.etag}`;
  // A multipart upload's ETag isn't its MD5 and needn't survive a copy, so the journal says which
  // version was copied, and that the key still holds that copy.
  const j = journal.get(e.to);
  return j?.from === e.etag && j.copied === c.etag ? null : `not copied from ${e.key} at ${e.etag}`;
}

/** The entries to copy: each whose new key is missing, or isn't its source's current version. */
export function stale(
  entries: Entry[],
  copied: { key: string; size: number; etag: string }[],
  journal: Journal,
): Entry[] {
  const at = new Map(copied.map((o) => [o.key, o]));
  return entries.filter((e) => mismatch(e, at.get(e.to), journal) !== null);
}

/** Each key whose copy isn't its source's current version, and each key only the new store has. */
export function differences(
  entries: Entry[],
  copied: { key: string; size: number; etag: string }[],
  journal: Journal,
): string[] {
  const at = new Map(copied.map((o) => [o.key, o]));
  const out: string[] = [];
  for (const e of entries) {
    const why = mismatch(e, at.get(e.to), journal);
    if (why) out.push(`${e.to}: ${why}`);
  }
  const expected = new Set(entries.map((e) => e.to));
  for (const c of copied)
    if (!expected.has(c.key)) out.push(`${c.key}: in the new store but not from the old`);
  return out;
}
