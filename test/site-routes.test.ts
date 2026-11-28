import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error: a plain .mjs script, without types.
import { routed } from "../site/scripts/check-routes.mjs";

test("routes match as Cloudflare matches them", () => {
  const patterns = ["/", "/docs*", "/sources/*"];
  assert.ok(routed(patterns, "/"));
  assert.ok(!routed(patterns, "/stations.parquet"));
  assert.ok(routed(patterns, "/docs"));
  assert.ok(routed(patterns, "/docs/getting-started/"));
  assert.ok(routed(patterns, "/sources/rws/hoekvanholland/"));
  // The store's own files beside the site's pages stay with R2.
  assert.ok(!routed(patterns, "/sources.json"));
});
