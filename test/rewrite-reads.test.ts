import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readRows, writeRows } from "../src/store/parquet.ts";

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
