/**
 * The move of a store laid out by type (`obs/<source>/…`, `stations/<source>.parquet`, `fits/…`) to the
 * layout by source in paths.ts: where each old key goes, the check that every key has a place and no two
 * meet, the comparison of a copy with its source, and the signed S3 requests scripts/relayout.ts copies
 * with on R2.
 */
import { createHash, createHmac } from "node:crypto";
import { SOURCE_ID } from "../sources/ids.ts";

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
      if (a === "years" && file?.[2] === "parquet") return `${name}/years.parquet`;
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
  if (folder) {
    const year = /^\d{4}\.parquet$/;
    // Epoch 1's files sit in the station's directory; a later epoch's in a numbered one.
    if (n === 4 && year.test(c!) && b) return `${source(a!, key)}/${folder}/${b}/1/${c}`;
    // The type-first layout had no folder for epoch 1, so a `1` here isn't one of its keys.
    if (n === 5 && /^([2-9]|[1-9]\d+)$/.test(c!) && year.test(d!) && b)
      return `${source(a!, key)}/${folder}/${b}/${c}/${d}`;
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
 * The entries to copy: each whose new key is missing, of another size, or with another ETag, and every
 * multipart one, whose copy's ETag can't say whether its bytes are the source's.
 */
export function stale(
  entries: Entry[],
  copied: { key: string; size: number; etag: string }[],
): Entry[] {
  const at = new Map(copied.map((o) => [o.key, o]));
  return entries.filter((e) => {
    const c = at.get(e.to);
    return !c || c.size !== e.size || isMultipart(e.etag) || c.etag !== e.etag;
  });
}

/**
 * The keys whose copy differs from its source, by size, or by ETag where the source's is a single part's
 * MD5; a multipart one's bytes are compared apart (`isMultipart`).
 */
export function differences(
  entries: Entry[],
  copied: { key: string; size: number; etag: string }[],
): string[] {
  const at = new Map(copied.map((o) => [o.key, o]));
  const out: string[] = [];
  for (const e of entries) {
    const c = at.get(e.to);
    if (!c) out.push(`${e.to}: missing (from ${e.key})`);
    else if (c.size !== e.size) out.push(`${e.to}: ${c.size} bytes, ${e.key} has ${e.size}`);
    // A multipart upload's ETag isn't its MD5, so a copy may carry another one; its size still has to match.
    else if (!isMultipart(e.etag) && c.etag !== e.etag)
      out.push(`${e.to}: ETag ${c.etag}, ${e.key} has ${e.etag}`);
  }
  const expected = new Set(entries.map((e) => e.to));
  for (const c of copied)
    if (!expected.has(c.key)) out.push(`${c.key}: in the new store but not from the old`);
  return out;
}
