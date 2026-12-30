import { DuckDBConnection } from "@duckdb/node-api";

Date.now = () => Date.UTC(2027, 0, 2);

// Hide the target from series directory listings while keeping exact reads intact.
const read = DuckDBConnection.prototype.runAndReadAll;
DuckDBConnection.prototype.runAndReadAll = async function (sql, ...args) {
  if (sql.startsWith("SELECT file FROM glob(")) sql += " WHERE false";
  return read.call(this, sql, ...args);
};
