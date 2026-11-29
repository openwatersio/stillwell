import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readRows, writeRows } from "../src/store/parquet.ts";

test("a store file rewritten while it's read is read again", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rewrite-"));
  const version = async (name: string, rows: object[]) => {
    const path = join(dir, name);
    await writeRows(path, rows, { id: "VARCHAR" }, "id");
    return { etag: `"${name}"`, bytes: await readFile(path) };
  };
  const old = await version("old.parquet", [{ id: "old" }]);
  const next = await version("new.parquet", [{ id: "new" }, { id: "newer" }]);
  let file = old;
  let refused = 0;
  // As the public bucket serves a file: ranges, an ETag, and 412 for an If-Match on another one.
  const server = createServer((request, response) => {
    const match = request.headers["if-match"];
    if (match && match !== file.etag) {
      refused++;
      response.writeHead(412).end();
      return;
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
    const rows = await readRows(`http://127.0.0.1:${port}/years.parquet`);
    assert.ok(refused > 0, "the read never saw the file change");
    assert.deepEqual(
      rows.map((r) => r.id),
      ["new", "newer"],
    );
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
