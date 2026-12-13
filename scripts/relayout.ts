/**
 * Copy a store laid out by type (`obs/<source>/…`, `stations/<source>.parquet`, `fits/…`) into a new
 * store laid out by source (src/store/paths.ts), and check the copy. Each key's bytes are copied to its
 * new key, so the inventory's versions still match their files; a key `relayoutKey` doesn't know stops
 * the run before anything is copied.
 *
 * A copied inventory lacks the `path` column this layout's inventory has. Once the last `copy` and
 * `verify` have passed, run `node scripts/ingest.ts inventory <source>` on `<to>` for each source with an
 * inventory: it keeps each row whose version still matches, so it only lists and rewrites. A `copy` or
 * `verify` after that sees each rewritten inventory as differing, and a `copy` would put the old one back.
 *
 *   node scripts/relayout.ts plan   <from> <to> <manifest>   map every key, write the manifest, copy nothing
 *   node scripts/relayout.ts copy   <from> <to> <manifest>   map, copy each key whose copy is missing or differs, then verify
 *   node scripts/relayout.ts verify <from> <to> <manifest>   compare every key in both stores
 *
 * `<from>` and `<to>` are both `s3://<bucket>` or both local directories. For R2 the `S3_*` variables
 * name an account endpoint and a token that reads `<from>` and writes `<to>`; the copy runs on R2
 * (`CopyObject`, only while the source still has the ETag it was listed with), so no bytes pass
 * through this machine. The manifest is a TSV of old key, new key, size and ETag. `copy` appends each
 * key it copied, with the ETag it copied it at, to `<manifest>.copied`, which tells a later run that
 * a multipart object's copy is current: its ETag isn't its MD5 and needn't survive the copy, so the
 * journal holds the ETag the copy got, and a key whose ETag has changed since is copied again. `--hash`
 * compares the bytes of each multipart object instead, downloading both, so `verify` on another
 * machine needs no journal. `--leave <regex>` leaves out
 * keys that match, which the plan lists, for files nothing reads.
 *
 * Keep both stores offline during copy and verification. No other job may write either store: a key rewritten after its copy is copied again by the next
 * `copy`, but `verify` is only as good as the moment it lists.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { appendFile, copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import {
  differences,
  encode,
  isMultipart,
  type Journal,
  journalLine,
  plan,
  readJournal,
  signedRequest,
  stale,
} from "../src/store/relayout.ts";

type Listed = { key: string; size: number; etag: string };

/** A store the script reads or writes: an R2 bucket or a local directory. */
interface Store {
  list(): Promise<Listed[]>;
  /**
   * Copy `key` of `from`, a store of the same kind, to `to` here, refusing a source no longer at `etag`;
   * returns the copy's ETag.
   */
  copyFrom(from: Store, key: string, to: string, etag: string): Promise<string>;
  /** The MD5 of a key's bytes. */
  md5(key: string): Promise<string>;
  readonly name: string;
}

/** A source object that changed between the listing and its copy, which a later `copy` takes up. */
class Changed extends Error {}

function localStore(dir: string): Store {
  const md5 = async (path: string) => {
    const hash = createHash("md5");
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    return hash.digest("hex");
  };
  return {
    name: dir,
    async list() {
      const out: Listed[] = [];
      // A directory that can't be read fails the listing, rather than list as empty.
      const walk = async (at: string): Promise<void> => {
        for (const entry of await readdir(at, { withFileTypes: true })) {
          const path = join(at, entry.name);
          if (entry.isDirectory()) await walk(path);
          else if (!entry.isFile()) throw new Error(`${path} is neither a file nor a directory`);
          else {
            const body = await readFile(path);
            out.push({
              key: relative(dir, path).split("\\").join("/"),
              size: body.length,
              etag: createHash("md5").update(body).digest("hex"),
            });
          }
        }
      };
      await walk(dir);
      return out;
    },
    async copyFrom(from, key, to, etag) {
      const source = join(from.name, key);
      if (!existsSync(source) || (await md5(source)) !== etag)
        throw new Changed(`${key} changed since it was listed`);
      const path = join(dir, to);
      await mkdir(dirname(path), { recursive: true });
      await copyFile(source, path);
      return md5(path);
    },
    md5: (key) => md5(join(dir, key)),
  };
}

function bucketStore(bucket: string): Store {
  const endpoint = process.env.S3_ENDPOINT;
  if (!endpoint) throw new Error("An s3:// store needs S3_ENDPOINT");
  const env = {
    endpoint,
    key: process.env.S3_ACCESS_KEY_ID ?? "",
    secret: process.env.S3_SECRET_ACCESS_KEY ?? "",
    region: process.env.S3_REGION ?? "auto",
  };
  /** A request's answer, retried on a 5xx, a 429, a timeout or a body `ok` refuses, as S3 can send in a 200. */
  const send = async (
    method: string,
    path: string,
    query: Record<string, string> = {},
    headers: Record<string, string> = {},
    ok: (body: string) => boolean = () => true,
  ): Promise<string> => {
    for (let attempt = 1; ; attempt++) {
      const request = signedRequest(method, path, query, headers, env);
      let status = 0;
      let body = "";
      let threw = false;
      try {
        const response = await fetch(request.url, {
          method,
          headers: request.headers,
          signal: AbortSignal.timeout(120_000),
        });
        status = response.status;
        body = await response.text();
        if (response.ok && ok(body)) return body;
      } catch (error) {
        threw = true;
        body = String(error);
      }
      const retry = threw || status >= 500 || status === 429 || (status === 200 && !ok(body));
      if (attempt >= 5 || !retry)
        throw new Error(`${method} ${path}: HTTP ${status} ${body.slice(0, 300)}`);
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  };
  const tag = (xml: string, name: string) =>
    [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => m[1]!);
  const unescape = (text: string) =>
    text
      .replaceAll("&quot;", '"')
      .replaceAll("&apos;", "'")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
  return {
    name: `s3://${bucket}`,
    async list() {
      const out: Listed[] = [];
      let token: string | undefined;
      do {
        const xml = await send("GET", `/${bucket}`, {
          "list-type": "2",
          "max-keys": "1000",
          ...(token ? { "continuation-token": token } : {}),
        });
        // A page that isn't a whole listing fails the run, rather than list short.
        const truncated = tag(xml, "IsTruncated")[0];
        const count = Number(tag(xml, "KeyCount")[0]);
        const items = tag(xml, "Contents");
        if (
          !xml.includes("<ListBucketResult") ||
          !xml.includes("</ListBucketResult>") ||
          (truncated !== "true" && truncated !== "false") ||
          items.length !== count
        )
          throw new Error(`a listing of ${bucket} isn't whole: ${xml.slice(0, 300)}`);
        for (const item of items) {
          const [key, size, etag] = [
            tag(item, "Key")[0],
            tag(item, "Size")[0],
            tag(item, "ETag")[0],
          ];
          if (key === undefined || size === undefined || etag === undefined)
            throw new Error(`a listing of ${bucket} has an entry without a key, size or ETag`);
          out.push({
            key: unescape(key),
            size: Number(size),
            etag: unescape(etag).replaceAll('"', ""),
          });
        }
        token =
          truncated === "true" ? unescape(tag(xml, "NextContinuationToken")[0] ?? "") : undefined;
        if (truncated === "true" && !token)
          throw new Error(`a listing of ${bucket} has no next page`);
        if (out.length % 50_000 < 1000) console.error(`listed ${out.length} keys of ${bucket}`);
      } while (token);
      return out;
    },
    async copyFrom(from, key, to, etag) {
      const fromBucket = from.name.replace(/^s3:\/\//, "");
      const body = await send(
        "PUT",
        `/${bucket}/${to}`,
        {},
        {
          "x-amz-copy-source": `/${fromBucket}/${encode(key, true)}`,
          "x-amz-copy-source-if-match": `"${etag}"`,
        },
        (text) => /<CopyObjectResult[\s\S]*<ETag>/.test(text),
      ).catch((error: Error) => {
        // The source's ETag no longer matches the listing's, or it's gone: it was rewritten or expired since.
        throw / HTTP (412|404) /.test(error.message)
          ? new Changed(`${key} changed since it was listed`)
          : error;
      });
      return unescape(tag(body, "ETag")[0]!).replaceAll('"', "");
    },
    async md5(key) {
      for (let attempt = 1; ; attempt++) {
        const request = signedRequest("GET", `/${bucket}/${key}`, {}, {}, env);
        try {
          const response = await fetch(request.url, {
            headers: request.headers,
            signal: AbortSignal.timeout(600_000),
          });
          if (!response.ok || !response.body)
            throw new Error(`GET ${key}: HTTP ${response.status}`);
          const hash = createHash("md5");
          for await (const chunk of response.body) hash.update(chunk);
          return hash.digest("hex");
        } catch (error) {
          if (attempt >= 5) throw error;
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        }
      }
    },
  };
}

function storeOf(location: string): Store {
  return location.startsWith("s3://")
    ? bucketStore(location.slice(5).replace(/\/$/, ""))
    : localStore(location);
}

/** Run `task` on each item, `limit` at a time. */
async function pool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await task(items[next++]!);
    }),
  );
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      leave: { type: "string" },
      concurrency: { type: "string", default: "32" },
      hash: { type: "boolean", default: false },
    },
  });
  const [command, fromName, toName, manifest] = positionals;
  if (!["plan", "copy", "verify"].includes(command ?? "") || !fromName || !toName || !manifest)
    throw new Error(
      "usage: node scripts/relayout.ts plan|copy|verify <from> <to> <manifest> [--leave <regex>] [--concurrency <n>] [--hash]",
    );
  if (fromName.startsWith("s3://") !== toName.startsWith("s3://"))
    throw new Error("<from> and <to> are both s3:// buckets or both directories");
  if (fromName.replace(/\/$/, "") === toName.replace(/\/$/, ""))
    throw new Error("<from> and <to> are the same store");
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error(`--concurrency ${values.concurrency} isn't a whole number from 1`);
  const journalPath = `${manifest}.copied`;
  const journal = readJournal(existsSync(journalPath) ? await readFile(journalPath, "utf8") : "");
  const [from, to] = [storeOf(fromName), storeOf(toName)];
  const { entries, left } = plan(
    await from.list(),
    values.leave ? new RegExp(values.leave) : undefined,
  );
  await writeFile(
    manifest,
    ["from\tto\tsize\tetag", ...entries.map((e) => [e.key, e.to, e.size, e.etag].join("\t"))].join(
      "\n",
    ) + "\n",
  );
  console.log(`${entries.length} keys mapped, ${left.length} left out, manifest at ${manifest}`);
  for (const key of left.slice(0, 50)) console.log(`left out: ${key}`);
  if (command === "plan") return;
  if (command === "copy") {
    if (!toName.startsWith("s3://")) await mkdir(toName, { recursive: true });
    const todo = stale(entries, await to.list(), journal);
    console.log(`${todo.length} to copy, ${entries.length - todo.length} already there`);
    let done = 0;
    const changed: string[] = [];
    await pool(todo, concurrency, async (e) => {
      let copied: string;
      try {
        copied = await to.copyFrom(from, e.key, e.to, e.etag);
      } catch (error) {
        if (!(error instanceof Changed)) throw error;
        changed.push(e.key);
        return;
      }
      await appendFile(journalPath, journalLine(e, copied));
      journal.set(e.to, { from: e.etag, copied });
      if (++done % 10_000 === 0) console.log(`copied ${done} of ${todo.length}`);
    });
    console.log(`copied ${done}`);
    if (changed.length)
      throw new Error(
        `${changed.length} keys changed since they were listed, so weren't copied; run copy again:\n${changed.slice(0, 50).join("\n")}`,
      );
  }
  const listed = await to.list();
  // A multipart object's ETag isn't its MD5, so `--hash` compares its bytes, which then decide in
  // place of the journal: each copy there at the source's size whose bytes match counts as current.
  const checked: Journal = new Map(journal);
  const differ = new Set<string>();
  if (values.hash) {
    const at = new Map(listed.map((o) => [o.key, o]));
    const multipart = entries.filter((e) => isMultipart(e.etag) && at.get(e.to)?.size === e.size);
    await pool(multipart, concurrency, async (e) => {
      const [a, b] = await Promise.all([from.md5(e.key), to.md5(e.to)]);
      if (a === b) checked.set(e.to, { from: e.etag, copied: at.get(e.to)!.etag });
      else {
        checked.delete(e.to);
        differ.add(e.to);
      }
    });
  }
  const problems = differences(entries, listed, checked).map((p) => {
    const key = p.slice(0, p.indexOf(": "));
    return differ.has(key) ? `${key}: its bytes differ from its source's` : p;
  });
  for (const p of problems.slice(0, 100)) console.log(p);
  if (problems.length)
    throw new Error(`${problems.length} keys differ between ${from.name} and ${to.name}`);
  console.log(`every one of ${entries.length} keys matches its source`);
}

await main();
