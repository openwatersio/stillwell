import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseFeed } from "../src/sources/qld/feed.ts";

const fixture = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url), "utf8");

test("parseFeed reads sites in UTC", async () => {
  const mooloolaba = parseFeed(await fixture("qld-feed.csv")).get("mooloolaba")!;
  assert.deepEqual(mooloolaba.rows[0], { time: Date.parse("2026-12-01T14:00:00Z"), level: 1.056 });
  assert.equal(mooloolaba.lat, -26.6843);
  assert.equal(mooloolaba.lon, 153.1334);
});

test("parseFeed drops missing values", async () => {
  const goldcoast = parseFeed(await fixture("qld-feed.csv")).get("goldcoast");
  assert.ok(goldcoast);
  assert.equal(goldcoast.rows.length, 0);
});

test("parseFeed collapses identical repeats", async () => {
  const sites = parseFeed(await fixture("qld-feed.csv"));
  const karumba = sites.get("karumba")!;
  assert.equal(karumba.repeated, false);
  assert.equal(karumba.rows.length, 144);
  assert.equal(sites.get("mooloolaba")!.repeated, false);
});

test("parseFeed marks repeats whose values differ", async () => {
  const text = (await fixture("qld-feed.csv")).replace(
    "karumba,1796133600,2026-12-02T00:00,3.774",
    "karumba,1796133600,2026-12-02T00:00,3.775",
  );
  assert.equal(parseFeed(text).get("karumba")!.repeated, true);
});

test("parseFeed refuses another header", async () => {
  const text = (await fixture("qld-feed.csv")).replace(
    "Prediction, Residual",
    "Residual, Prediction",
  );
  assert.throws(() => parseFeed(text), /header/);
});
