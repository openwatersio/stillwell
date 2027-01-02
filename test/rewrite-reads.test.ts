import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, open } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inventoryProblems } from "../src/fit/store.ts";
import { columnTypes, FILES } from "../src/store/files.ts";
import { limitDuckDb, readRows, writeRows, writeTable } from "../src/store/parquet.ts";

// More threads can ask for the whole file before it changes, or find the change before any rows are read.
limitDuckDb({ threads: "1" });

// The public bucket refuses the If-Match; a server or cache that ignores it answers with the new file's ETag.
for (const [answer, honorsIfMatch] of [
  ["a 412", true],
  ["the new ETag", false],
] as const)
  test(`a store file rewritten while it's read is read again, after ${answer}`, () =>
    rewritten(honorsIfMatch));

async function rewritten(honorsIfMatch: boolean): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "rewrite-"));
  const version = async (name: string, rows: object[]) => {
    const path = join(dir, name);
    await writeRows(path, rows, { id: "VARCHAR" }, "id");
    return { etag: `"${name}"`, bytes: await readFile(path) };
  };
  const old = await version("old.parquet", [{ id: "old" }]);
  const next = await version("new.parquet", [{ id: "new" }, { id: "newer" }]);
  let file = old;
  let changed = 0;
  // Ranges and an ETag, as the public bucket serves a file.
  const server = createServer((request, response) => {
    const match = request.headers["if-match"];
    if (match && match !== file.etag) {
      changed++;
      if (honorsIfMatch) {
        response.writeHead(412).end();
        return;
      }
    }
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "");
    const body = range ? file.bytes.subarray(Number(range[1]), Number(range[2]) + 1) : file.bytes;
    response.writeHead(range ? 206 : 200, {
      ETag: file.etag,
      "Accept-Ranges": "bytes",
      "Content-Length": body.length,
      ...(range && { "Content-Range": `bytes ${range[1]}-${range[2]}/${file.bytes.length}` }),
    });
    response.end(request.method === "HEAD" ? undefined : body);
    // The store replaces the file once the read has seen the old one.
    file = next;
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const rows = await readRows(`http://127.0.0.1:${port}/inventory.parquet`);
    assert.ok(changed > 0, "the read never saw the file change");
    assert.deepEqual(
      rows.map((r) => r.id),
      ["new", "newer"],
    );
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

for (const [answer, honorsIfMatch] of [
  ["a 412", true],
  ["the new ETag", false],
] as const)
  test(`the check of a source's fits starts over when its rows are rewritten meanwhile, after ${answer}`, () =>
    rewrittenInCheck(honorsIfMatch));

async function rewrittenInCheck(honorsIfMatch: boolean): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "rewrite-"));
  // Random text, so the file is large enough for DuckDB to read it a part at a time.
  const text = () => Array.from({ length: 10 }, () => randomUUID()).join(" ");
  const rows = (ids: string[]) =>
    ids.flatMap((id) =>
      Array.from({ length: 300 }, (_, i) => ({
        ...{ id, version: "v", name: `N${i}`, rank: i + 1, speed: 28.98, reason: text() },
        ...{ doodson: [2, 0, 0, 0, 0, 0, 0], kept: false, inferred: false },
      })),
    );
  const ids = Array.from({ length: 303 }, (_, i) => `test/${String(i).padStart(3, "0")}`);
  const files = { old: join(dir, "old.parquet"), new: join(dir, "new.parquet") };
  const types = columnTypes(FILES.constituents);
  await writeRows(files.old, rows(ids.slice(0, 300)), types, "id, rank");
  // Longer, so every range of the old one is in it.
  const after = ids.slice(2);
  await writeRows(files.new, rows(after), types, "id, rank");
  const fits = join(dir, "fits.parquet");
  await writeTable(fits, [], FILES.fits);
  let version: "old" | "new" = "old";
  let changed = 0;
  const server = createServer(async (request, response) => {
    const constituents = request.url!.endsWith("/constituents.parquet");
    const etag = constituents ? `"${version}"` : '"fits"';
    const match = request.headers["if-match"];
    if (match && match !== etag) {
      changed++;
      if (honorsIfMatch) return void response.writeHead(412).end();
    }
    const path = constituents ? files[version] : fits;
    const { size } = await stat(path);
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "");
    const [from, to] = range
      ? [Number(range[1]), Math.min(Number(range[2]), size - 1)]
      : [0, size - 1];
    const file = await open(path);
    const { buffer } = await file.read(Buffer.alloc(to - from + 1), 0, to - from + 1, from);
    await file.close();
    response.writeHead(range ? 206 : 200, {
      ETag: etag,
      "Accept-Ranges": "bytes",
      "Content-Length": buffer.length,
      ...(range && { "Content-Range": `bytes ${from}-${to}/${size}` }),
    });
    response.end(request.method === "HEAD" ? undefined : buffer);
    // Well into the rows, and not at the footer, which is read first.
    if (constituents && from > size * 0.7 && from < size * 0.9) version = "new";
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const problems = await inventoryProblems(`http://127.0.0.1:${port}`, "test");
    assert.ok(changed > 0, "the check never saw the file change");
    // Each station once, and none that only the file it gave up on has.
    assert.deepEqual(
      problems,
      after.map((id) => `${id}: rows of a station without a fit`),
    );
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
}
