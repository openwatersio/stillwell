// Reading again a store file the store rewrote mid-read, for the Node reads through DuckDB (parquet.ts and the scripts
// with connections of their own), the site's build and Worker, and the levels API's Worker.
import type { DuckDBConnection } from "@duckdb/node-api";

// DuckDB sends each range request with If-Match on the ETag it opened the file with, so a file replaced mid-read, at
// any size, fails the query: with the first message when the server refuses the request, and with the second when it
// answers with the new file's ETag instead. The site's hyparquet reads pin the ETag too (site/src/lib/live.ts) and fail
// with HTTP 412, the third, and the levels API's R2 reads (workers/api/store.ts) pin it and throw the fourth. The
// last two are matched whole so a path in another error can't pass for them.
const REWRITTEN =
  /ETag on reading file .* (changed after it was opened|was initially .* and now it returned)|^Error: fetch (head |with range )?failed 412$|^Error: \S+\.parquet changed while it was read$/;

/**
 * Run a read again when the store replaced a file while it was being read. The store replaces a file whole, so the
 * next read gets the new one; the waits get past a file rewritten several times in a row. Other errors throw at once.
 */
export async function retryRewrite<T>(
  read: () => Promise<T>,
  tries = 4,
  waitMs = 2000,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await read();
    } catch (error) {
      if (i >= tries || !REWRITTEN.test(String(error))) throw error;
      await new Promise((r) => setTimeout(r, waitMs * i));
    }
  }
}

/**
 * The connection, with each `run` run again as `retryRewrite` runs a read, and so `runAndRead`, `runAndReadAll` and
 * `runAndReadUntil`, which call it. The stream and `start` methods, prepared statements and appenders don't. A statement
 * that fails changes nothing, so running it again is safe. It wouldn't be inside an open transaction, or for a `run`
 * of several statements where one before the failed one writes.
 */
export function rereading(db: DuckDBConnection): DuckDBConnection {
  const run = db.run.bind(db);
  db.run = (...args) => retryRewrite(() => run(...args));
  return db;
}
