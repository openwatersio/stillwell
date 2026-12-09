import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseArchive } from "../src/sources/qld/archive.ts";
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

test("parseArchive reads the header", async () => {
  const archive = parseArchive(await fixture("qld-tangalooma-2025.csv"));
  assert.equal(archive.number, "101023");
  assert.equal(archive.name, "TANGALOOMA JETTY");
  assert.ok(Math.abs(archive.lat - -(27 + 10 / 60)) < 1e-9);
  assert.ok(Math.abs(archive.lon - (153 + 22 / 60)) < 1e-9);
});

test("parseArchive converts local time", async () => {
  const archive = parseArchive(await fixture("qld-tangalooma-2025.csv"));
  assert.deepEqual(archive.rows[0], { time: Date.parse("2024-12-31T14:00:00Z"), level: 1.244 });
  assert.equal(archive.rows.length, 25);
});

test("parseArchive keeps interval readings only", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,",
    "01/01/2025 , 00:10 ,  1 ,",
  );
  assert.equal(parseArchive(text).rows.length, 24);
});

test("parseArchive refuses another reference", async () => {
  const text = await fixture("qld-tangalooma-2025.csv");
  assert.throws(() => parseArchive(text.replace("=,0.000 ,", "=,0.150 ,")), /0\.150/);
  assert.throws(() => parseArchive(text.replace("=,1000E", "=,0930E")), /0930E/);
});

test("parseArchive checks the count", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,   1.178\r\n",
    "",
  );
  assert.throws(() => parseArchive(text), /valid readings/);
});
