import { DuckDBConnection } from "@duckdb/node-api";

// Fail the first year's statistics query after COPY, leaving the file in place.
// The reconcile reads the file's time column, not the staging table's time_ms.
const read = DuckDBConnection.prototype.runAndReadAll;
DuckDBConnection.prototype.runAndReadAll = async function (sql, ...args) {
  if (sql.includes("md5_number") && sql.includes("time_ms::BIGINT")) {
    DuckDBConnection.prototype.runAndReadAll = read;
    throw new Error("failed after year COPY");
  }
  return read.call(this, sql, ...args);
};
