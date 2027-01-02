// Preloaded into scripts/ingest.ts by test/fit-store.test.ts: logs the settings each DuckDB instance starts with.
import { DuckDBInstance } from "@duckdb/node-api";

const create = DuckDBInstance.create.bind(DuckDBInstance);
DuckDBInstance.create = (path, options) => {
  console.error(`duckdb memory_limit ${options?.memory_limit}`);
  return create(path, options);
};
