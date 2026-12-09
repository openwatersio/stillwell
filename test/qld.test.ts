import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { parseArchive } from "../src/sources/qld/archive.ts";
import { CATALOGUE_URL, datasets } from "../src/sources/qld/catalogue.ts";
import { SITES } from "../src/sources/qld/sites.ts";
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

async function catalogue(t: { after: (fn: () => void) => void }) {
  const json = await fixture("qld-package-search.json");
  t.after(() => setTransport(fetchText));
  setTransport(async (url) => {
    if (url === CATALOGUE_URL) return json;
    throw new Error(`Unexpected request ${url}`);
  });
  return new Map((await datasets()).map((d) => [d.slug, d]));
}

test("datasets reads years", async (t) => {
  const tangalooma = (await catalogue(t)).get("tangalooma-jetty")!;
  assert.deepEqual([...tangalooma.years.keys()].sort(), [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]);
  for (const url of tangalooma.years.values())
    assert.match(url, /^https:\/\/www\.data\.qld\.gov\.au\/.*\/download\//);
  assert.equal(tangalooma.blocked.size, 0);
});

test("datasets separates tmr-hosted years", async (t) => {
  const bundaberg = (await catalogue(t)).get("bundaberg")!;
  assert.deepEqual([...bundaberg.years.keys()].sort(), [2020, 2021, 2022, 2023, 2024, 2025]);
  const blocked = [...bundaberg.blocked.keys()].sort((a, b) => a - b);
  assert.deepEqual(blocked, Array.from({ length: 24 }, (_, i) => 1996 + i));
  assert.equal(bundaberg.blocked.get(1997), bundaberg.blocked.get(2000));
  assert.match(bundaberg.blocked.get(2019)!, /www\.tmr\.qld\.gov\.au/);
});

test("datasets keeps only TMR's datasets", async (t) => {
  const all = await catalogue(t);
  assert.equal(all.size, 3);
  assert.ok(!all.has("coastal-data-system-tide-data"));
});

test("datasets slugs", async (t) => {
  const lizard = (await catalogue(t)).get("lizard-island")!;
  assert.equal(lizard.name, "lizard-island-tide-gauge-archived-interval-recordings");
});

test("datasets name each gauge by its newest file's code", async (t) => {
  const all = await catalogue(t);
  assert.equal(all.get("tangalooma-jetty")!.code, "101023");
  assert.equal(all.get("bundaberg")!.code, "051011A");
});

test("datasets leave out other gauges' and hourly files", async (t) => {
  const json = (await fixture("qld-package-search.json"))
    .replace("r101023_tangalooma-jetty_2017_10min.csv", "r999999_tangalooma-jetty_2017_10min.csv")
    .replace("r101023_tangalooma-jetty_2018_10min.csv", "r101023_tangalooma-jetty_2018_60min.csv");
  t.after(() => setTransport(fetchText));
  setTransport(async () => json);
  const tangalooma = (await datasets()).find((d) => d.slug === "tangalooma-jetty")!;
  assert.ok(!tangalooma.years.has(2017));
  assert.ok(!tangalooma.years.has(2018));
  assert.ok(tangalooma.years.has(2019));
});

test("datasets keep archives named without the suffix", async (t) => {
  const json = (await fixture("qld-package-search.json")).replace(
    '"name": "lizard-island-tide-gauge-archived-interval-recordings"',
    '"name": "lizard-island"',
  );
  t.after(() => setTransport(fetchText));
  setTransport(async () => json);
  const lizard = (await datasets()).find((d) => d.slug === "lizard-island");
  assert.equal(lizard?.name, "lizard-island");
});

test("datasets drop a dataset that serves another gauge's files", async (t) => {
  const json = JSON.parse(await fixture("qld-package-search.json"));
  const tangalooma = json.result.results.find((p: { name: string }) =>
    p.name.startsWith("tangalooma"),
  );
  json.result.results.push({
    ...tangalooma,
    name: "st-pauls-moa-is-tide-gauge-archived-interval-recordings",
    title: "St Pauls (Moa Is) tide gauge—archived interval recordings",
  });
  t.after(() => setTransport(fetchText));
  setTransport(async () => JSON.stringify(json));
  const slugs = (await datasets()).map((d) => d.slug);
  assert.ok(slugs.includes("tangalooma-jetty"));
  assert.ok(!slugs.includes("st-pauls-moa-is"));
});

test("SITES maps each dataset once", () => {
  const names = Object.values(SITES).map((s) => s.dataset);
  assert.equal(new Set(names).size, names.length);
});

test("SITES maps Tangalooma", () => {
  assert.equal(SITES.tangalooma?.dataset, "tangalooma-jetty-tide-gauge-archived-interval-recordings");
  assert.equal(SITES.tangalooma?.number, "101023");
});

test("SITES leaves storm-tide-only sites out", () => {
  for (const site of ["bananabank", "birkdale", "rabybay", "dalbay"]) assert.equal(SITES[site], undefined);
});
