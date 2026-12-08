import assert from "node:assert/strict";
import { test } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { queryWithRecovery } from "../site/src/lib/query-recovery.ts";
import { queryDataPath, querySourceIds } from "../site/src/lib/query-data.ts";
import { queryPath } from "../site/src/lib/paths.ts";

const sources = [
  { id: "legacy" },
  { id: "rws", freeform_query: true },
  { id: "gesla", freeform_query: true },
  { id: "coops", freeform_query: true },
  { id: "iwls", freeform_query: false },
];

test("the query tool admits only eligible sources and observation files", () => {
  const ids = querySourceIds(sources);
  assert.deepEqual(ids, ["rws", "gesla", "coops"]);
  const underscore = "gesla/hinkley_point-hin-gbr-bodc/levels/1/2024.parquet";
  assert.equal(queryDataPath(underscore, ids), underscore);
  assert.equal(
    queryDataPath("rws/hoekvanholland/levels/1/2024.parquet", ids),
    "rws/hoekvanholland/levels/1/2024.parquet",
  );
  for (const path of [
    "iwls/07120/levels/1/2026.parquet",
    "unknown/07120/levels/1/2026.parquet",
    "legacy/07120/levels/1/2026.parquet",
    "https://stillwell.openwaters.io/rws/hoekvanholland/levels/1/2024.parquet",
    "rws/../levels/1/2024.parquet",
    "rws/%2e%2e/levels/1/2024.parquet",
    "rws/hoekvanholland/levels/1/2024.parquet?x=1",
    "stations.parquet",
  ])
    assert.throws(() => queryDataPath(path, ids));
});

test("the policy manifest refuses malformed entries", () => {
  for (const manifest of [
    null,
    [{}],
    [{ id: "rws", freeform_query: "false" }],
    [{ id: "iwls" }, { id: "iwls", freeform_query: false }],
  ])
    assert.throws(() => querySourceIds(manifest), /catalogue/);
});

test("query links carry the approved path outside the SQL", () => {
  const path = "rws/hoekvanholland/levels/1/2024.parquet";
  const link = queryPath(" SELECT * FROM observations ", path);
  const hash = new URL(link, "https://stillwell.openwaters.io").hash.slice(1);
  const fields = new URLSearchParams(hash);
  assert.equal(fields.get("file"), path);
  assert.equal(fields.get("q"), "SELECT * FROM observations");
});

test("an aborted query transaction rolls back and the next query uses the same database", async (t) => {
  const db = await (await DuckDBInstance.create(":memory:")).connect();
  t.after(() => db.closeSync());
  const sql = { query: (text: string) => db.runAndReadAll(text) };
  const discard = () => assert.fail("DuckDB should recover with a rollback");
  await sql.query("CREATE TEMP TABLE scratch (id INTEGER PRIMARY KEY)");
  await sql.query("BEGIN; INSERT INTO scratch VALUES (1)");
  await assert.rejects(
    queryWithRecovery(sql, "INSERT INTO scratch VALUES (1)", discard),
    /duplicate key/i,
  );
  const rows = await queryWithRecovery(sql, "SELECT id FROM scratch", discard);
  assert.deepEqual(rows.getRows(), []);
});

test("an ordinary SQL error preserves the connection and its temporary data", async (t) => {
  const db = await (await DuckDBInstance.create(":memory:")).connect();
  t.after(() => db.closeSync());
  const sql = { query: (text: string) => db.runAndReadAll(text) };
  const discard = () => assert.fail("The connection should remain usable");
  await sql.query("CREATE TEMP TABLE scratch (id INTEGER)");
  await sql.query("INSERT INTO scratch VALUES (2)");
  await assert.rejects(queryWithRecovery(sql, "SELEC 1", discard), /parser error/i);
  assert.deepEqual((await sql.query("SELECT id FROM scratch")).getRows(), [[2]]);
});
