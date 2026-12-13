import { DuckDBConnection } from "@duckdb/node-api";

// Fail the first levels COPY, before writing or after the store has accepted it.
const run = DuckDBConnection.prototype.run;
let failed = false;
DuckDBConnection.prototype.run = async function (sql, ...args) {
  if (!failed && sql.startsWith("COPY ") && sql.includes("/levels/")) {
    failed = true;
    DuckDBConnection.prototype.run = run;
    if (process.env.LOSE_COPY_ACK) {
      await run.call(this, sql, ...args);
      throw new Error("lost year COPY acknowledgment");
    }
    throw new Error("failed before year COPY");
  }
  return run.call(this, sql, ...args);
};
