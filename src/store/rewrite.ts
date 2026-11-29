// Reading again a store file the store rewrote mid-read, for every reader: the scripts and jobs through DuckDB
// (parquet.ts and the scripts with connections of their own), and the site's build and Worker.
import type { DuckDBConnection } from "@duckdb/node-api";

// DuckDB sends each range request with If-Match on the ETag it opened the file with, so a file replaced mid-read, at
// any size, fails the query with the first message. The site's hyparquet reads do the same (site/src/lib/live.ts) and
// fail with HTTP 412.
const REWRITTEN = /ETag on reading file .* changed after it was opened|failed 412\b/;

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
 * The connection, with each statement run again as `retryRewrite` runs a read. DuckDB's other query methods, such as
 * `runAndReadAll`, go through `run`; `stream` and prepared statements don't. A statement that fails changes nothing,
 * so running it again is safe; a transaction left open around it would not be.
 */
export function rereading(db: DuckDBConnection): DuckDBConnection {
  const run = db.run.bind(db);
  db.run = (...args) => retryRewrite(() => run(...args));
  return db;
}
