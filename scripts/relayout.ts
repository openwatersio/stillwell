/**
 * Copy a store laid out by type (`obs/<source>/…`, `stations/<source>.parquet`, `fits/…`) into a new
 * store laid out by source (src/store/paths.ts), and check the copy. Every key is copied byte for byte
 * to its new key, so versions and ETags carry over; a key `relayoutKey` doesn't know stops the run
 * before anything is copied.
 *
 *   node scripts/relayout.ts plan   <from> <to> [manifest]   map every key, write the manifest, copy nothing
 *   node scripts/relayout.ts copy   <from> <to> [manifest]   map, then copy each key not yet at its new key
 *   node scripts/relayout.ts verify <from> <to> [manifest]   compare every key's size and ETag in both stores
 *
 * `<from>` and `<to>` are both `s3://<bucket>` or both local directories. For R2 the `S3_*` variables
 * name an account endpoint and a token that reads `<from>` and writes `<to>`; the copy runs on R2
 * (`CopyObject`), so nothing passes through this machine. The manifest, a TSV of old key, new key,
 * size and ETag, defaults to `relayout.tsv`. `--leave <regex>` leaves out keys that match, which the
 * plan lists, for files nothing reads.
 */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { differences, encode, plan, signedRequest } from "../src/store/relayout.ts";

/** A store the script reads or writes: an R2 bucket or a local directory. */
interface Store {
  list(): Promise<{ key: string; size: number; etag: string }[]>;
  /** Copy `key` of `from`, a store of the same kind, to `to` here. */
  copyFrom(from: Store, key: string, to: string): Promise<void>;
  readonly name: string;
}

function localStore(dir: string): Store {
  return {
    name: dir,
    async list() {
      const out: { key: string; size: number; etag: string }[] = [];
      const walk = async (at: string): Promise<void> => {
        for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
          const path = join(at, entry.name);
          if (entry.isDirectory()) await walk(path);
          else if (entry.isFile()) {
            const body = await readFile(path);
            out.push({
              key: relative(dir, path).split("\\").join("/"),
              size: (await stat(path)).size,
              etag: createHash("md5").update(body).digest("hex"),
            });
          }
        }
      };
      await walk(dir);
      return out;
    },
    async copyFrom(from, key, to) {
      const path = join(dir, to);
      await mkdir(dirname(path), { recursive: true });
      await copyFile(join(from.name, key), path);
    },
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
  const send = async (method: string, path: string, query = {}, headers = {}) => {
    for (let attempt = 1; ; attempt++) {
      const request = signedRequest(method, path, query, headers, env);
      const response = await fetch(request.url, { method, headers: request.headers });
      const body = await response.text();
      if (response.ok) return body;
      if (attempt >= 5 || (response.status < 500 && response.status !== 429))
        throw new Error(`${method} ${path}: HTTP ${response.status} ${body.slice(0, 300)}`);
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
      const out: { key: string; size: number; etag: string }[] = [];
      let token: string | undefined;
      do {
        const xml = await send("GET", `/${bucket}`, {
          "list-type": "2",
          "max-keys": "1000",
          ...(token ? { "continuation-token": token } : {}),
        });
        for (const item of tag(xml, "Contents"))
          out.push({
            key: unescape(tag(item, "Key")[0]!),
            size: Number(tag(item, "Size")[0]),
            etag: unescape(tag(item, "ETag")[0] ?? "").replaceAll('"', ""),
          });
        token =
          tag(xml, "IsTruncated")[0] === "true"
            ? unescape(tag(xml, "NextContinuationToken")[0]!)
            : undefined;
        if (out.length % 50_000 < 1000) console.error(`listed ${out.length} keys of ${bucket}`);
      } while (token);
      return out;
    },
    async copyFrom(from, key, to) {
      const fromBucket = from.name.replace(/^s3:\/\//, "");
      await send(
        "PUT",
        `/${bucket}/${to}`,
        {},
        { "x-amz-copy-source": `/${fromBucket}/${encode(key, true)}` },
      );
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
    options: { leave: { type: "string" }, concurrency: { type: "string", default: "32" } },
  });
  const [command, fromName, toName, manifest = "relayout.tsv"] = positionals;
  if (!["plan", "copy", "verify"].includes(command ?? "") || !fromName || !toName)
    throw new Error(
      "usage: node scripts/relayout.ts plan|copy|verify <from> <to> [manifest] [--leave <regex>]",
    );
  if (fromName.startsWith("s3://") !== toName.startsWith("s3://"))
    throw new Error("<from> and <to> are both s3:// buckets or both directories");
  if (fromName.replace(/\/$/, "") === toName.replace(/\/$/, ""))
    throw new Error("<from> and <to> are the same store");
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
    const there = new Set((await to.list()).map((o) => o.key));
    const todo = entries.filter((e) => !there.has(e.to));
    console.log(`${todo.length} to copy, ${entries.length - todo.length} already there`);
    let done = 0;
    await pool(todo, Number(values.concurrency), async (e) => {
      await to.copyFrom(from, e.key, e.to);
      if (++done % 10_000 === 0) console.log(`copied ${done} of ${todo.length}`);
    });
    console.log(`copied ${done}`);
  }
  const problems = differences(entries, await to.list());
  for (const p of problems.slice(0, 100)) console.log(p);
  if (problems.length)
    throw new Error(`${problems.length} keys differ between ${from.name} and ${to.name}`);
  console.log(`every one of ${entries.length} keys matches its source`);
}

await main();
