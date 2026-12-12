import { DuckDBConnection } from "@duckdb/node-api";

// Fail before the first levels file reaches the store.
const run = DuckDBConnection.prototype.run;
DuckDBConnection.prototype.run = async function (sql, ...args) {
  if (sql.startsWith("COPY ") && sql.includes("/levels/")) {
    DuckDBConnection.prototype.run = run;
    throw new Error("failed before year COPY");
  }
  return run.call(this, sql, ...args);
};
