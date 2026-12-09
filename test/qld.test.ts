import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { parseArchive } from "../src/sources/qld/archive.ts";
import { CATALOGUE_URL, datasets } from "../src/sources/qld/catalogue.ts";
import { source } from "../src/sources/qld/index.ts";
import { FEED_URL } from "../src/sources/qld/feed.ts";
import { NAMES, SITES } from "../src/sources/qld/sites.ts";
import { Flag, type Station } from "../src/schema.ts";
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

test("parseArchive reads a header whose lines end in commas", async () => {
  // As in the 2024 files: every line ends ",,", the height is "0", and days have one digit.
  const text = (await fixture("qld-tangalooma-2025.csv"))
    .split("\r\n")
    .map((line) => (line.includes("=,") ? `${line.replace(/,\s*$/, "")},,` : line))
    .join("\r\n")
    .replace("=,0.000 ,,,", "=,0,,")
    .replace("01/01/2025 , 00:00 ,  9 ,   1.244", "1/01/2025, 00:00 ,9,1.244");
  const archive = parseArchive(text);
  assert.equal(archive.number, "101023");
  assert.deepEqual(archive.rows[0], { time: Date.parse("2024-12-31T14:00:00Z"), level: 1.244 });
  assert.equal(archive.rows.length, 25);
});

test("parseArchive reads a height given as above the station datum", async () => {
  // As in the 2020 to 2022 files.
  const text = (await fixture("qld-tangalooma-2025.csv")).replace("=,0.000 ,", "=,0.000 ,ABOVE");
  assert.equal(parseArchive(text).rows.length, 25);
});

test("parseArchive keeps the ten-minute readings of a one-minute file", async () => {
  // As in Mackay's 2020 file.
  const text = (await fixture("qld-tangalooma-2025.csv"))
    .replace(/(fixed interval minutes\s*=,)10/, "$11")
    .replace(/(Number of valid readings\s*=,)25/, "$126")
    .replace(
      "01/01/2025 , 00:10 ,  9 ,",
      "01/01/2025 , 00:01 ,  9 ,   1.240\r\n01/01/2025 , 00:10 ,  9 ,",
    );
  const archive = parseArchive(text);
  assert.equal(archive.rows.length, 25);
  assert.equal(archive.rows[1]!.time, Date.parse("2024-12-31T14:10:00Z"));
});

test("parseArchive refuses an interval that isn't a divisor of ten minutes", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    /(fixed interval minutes\s*=,)10/,
    "$115",
  );
  assert.throws(() => parseArchive(text), /15/);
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
  assert.deepEqual(
    [...tangalooma.years.keys()].sort(),
    [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  );
  for (const url of tangalooma.years.values())
    assert.match(url, /^https:\/\/www\.data\.qld\.gov\.au\/.*\/download\//);
  assert.equal(tangalooma.blocked.size, 0);
});

test("datasets separates tmr-hosted years", async (t) => {
  const bundaberg = (await catalogue(t)).get("bundaberg")!;
  assert.deepEqual([...bundaberg.years.keys()].sort(), [2020, 2021, 2022, 2023, 2024, 2025]);
  const blocked = [...bundaberg.blocked.keys()].sort((a, b) => a - b);
  assert.deepEqual(
    blocked,
    Array.from({ length: 24 }, (_, i) => 1996 + i),
  );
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
  assert.equal(
    SITES.tangalooma?.dataset,
    "tangalooma-jetty-tide-gauge-archived-interval-recordings",
  );
  assert.equal(SITES.tangalooma?.number, "101023");
});

test("SITES leaves storm-tide-only sites out", () => {
  for (const site of ["bananabank", "birkdale", "rabybay", "dalbay"])
    assert.equal(SITES[site], undefined);
});

test("NAMES names every feed site", async () => {
  for (const site of parseFeed(await fixture("qld-feed.csv")).keys()) assert.ok(NAMES[site], site);
  assert.equal(NAMES.bananabank, "Banana Bank");
});

/** An archive header for another gauge, made from Tangalooma's file. */
function headerFor(text: string, number: string, name: string, lat: string, lon: string) {
  return text
    .replace("=,101023", `=,${number}`)
    .replace("=,TANGALOOMA JETTY", `=,${name}`)
    .replace("=,-27 10", `=,${lat}`)
    .replace("=, 153 22", `=, ${lon}`);
}

async function upstream(
  t: { after: (fn: () => void) => void },
  requests: string[] = [],
  editCatalogue: (text: string) => string = (text) => text,
  editFeed: (text: string) => string = (text) => text,
) {
  const feed = editFeed(await fixture("qld-feed.csv"));
  const catalogue = editCatalogue(await fixture("qld-package-search.json"));
  const tangalooma = await fixture("qld-tangalooma-2025.csv");
  t.after(() => setTransport(fetchText));
  setTransport(async (url) => {
    requests.push(url);
    if (url === FEED_URL) return feed;
    if (url === CATALOGUE_URL) return catalogue;
    if (url.includes("r101023_tangalooma-jetty_2025")) return tangalooma;
    if (url.includes("r051011a_bundaberg-burnett-heads-port-gauge_2025"))
      return headerFor(
        tangalooma,
        "051011A",
        "BUNDABERG (BURNETT HEADS) PORT GAUGE",
        "-24 46",
        "152 23",
      );
    if (url.includes("r042002a_lizard-island_2010"))
      return headerFor(tangalooma, "042002A", "LIZARD ISLAND", "-14 40", "145 28");
    throw new Error(`Unexpected request ${url}`);
  });
}

const byId = async () => new Map((await source.stations()).map((s) => [s.id, s]));

test("stations lists feed sites and archive-only gauges", async (t) => {
  await upstream(t);
  const all = await byId();
  const mooloolaba = all.get("qld/mooloolaba")! as Station & { msq_number: string | null };
  assert.equal(mooloolaba.datum, "LAT");
  assert.equal(mooloolaba.msq_number, "011008A");
  assert.equal(mooloolaba.status, "active");
  assert.equal(mooloolaba.live, true);
  assert.equal(mooloolaba.name, "Mooloolaba");
  const bananabank = all.get("qld/bananabank")! as Station & { msq_number: string | null };
  assert.equal(bananabank.datum, "QPD");
  assert.equal(bananabank.msq_number, null);
  const lizard = all.get("qld/lizard-island")!;
  assert.equal(lizard.status, "inactive");
  assert.equal(lizard.live, false);
  assert.equal(lizard.datum, "LAT");
  assert.equal(lizard.name, "Lizard Island");
  assert.ok(Math.abs(lizard.lat - -(14 + 40 / 60)) < 1e-9);
  const goldcoast = all.get("qld/goldcoast")!;
  assert.equal(goldcoast.status, "active");
  assert.equal(goldcoast.live, true);
});

test("stations name an archive-only gauge with single spaces", async (t) => {
  // The catalogue titles Weipa's beacon "Number 2  Beacon Weipa tide gauge—…".
  await upstream(t, [], (text) =>
    text.replace('"Lizard Island tide gauge', '"Lizard  Island tide gauge'),
  );
  assert.equal((await byId()).get("qld/lizard-island")!.name, "Lizard Island");
});

test("stations give an archive named like a feed site its station number", async (t) => {
  // As Karumba's archive, which the feed's karumba doesn't match.
  await upstream(t, [], (text) =>
    text.replaceAll(
      "lizard-island-tide-gauge-archived-interval-recordings",
      "karumba-tide-gauge-archived-interval-recordings",
    ),
  );
  const all = await byId();
  assert.equal(all.get("qld/karumba")!.live, true);
  const archive = all.get("qld/karumba-042002a")!;
  assert.equal(archive.live, false);
  assert.equal(archive.datum, "LAT");
});

test("stations keep that number while the feed lacks the site", async (t) => {
  await upstream(
    t,
    [],
    (text) =>
      text.replaceAll(
        "lizard-island-tide-gauge-archived-interval-recordings",
        "karumba-tide-gauge-archived-interval-recordings",
      ),
    (text) =>
      text
        .split("\n")
        .filter((line) => !line.startsWith("karumba,"))
        .join("\n"),
  );
  const all = await byId();
  assert.equal(all.has("qld/karumba"), false);
  const archive = all.get("qld/karumba-042002a")!;
  assert.equal(archive.live, false);
  assert.equal(archive.datum, "LAT");
});

test("SITES leaves out pairs whose levels disagree", () => {
  for (const site of ["karumba", "thursdayisland", "weipanx", "tewantinmb", "goldcoast"])
    assert.equal(SITES[site], undefined);
});

test("stations list a paired gauge the feed lacks under its feed name", async (t) => {
  await upstream(t);
  const all = await byId();
  const tangalooma = all.get("qld/tangalooma")!;
  assert.equal(tangalooma.datum, "LAT");
  assert.equal(tangalooma.live, false);
  assert.ok(!all.has("qld/tangalooma-jetty"));
});

test("stations refuse an archive whose number isn't the pair's", async (t) => {
  await upstream(t);
  const real = SITES.tangalooma!.number;
  SITES.tangalooma!.number = "999999";
  t.after(() => (SITES.tangalooma!.number = real));
  await assert.rejects(source.stations(), /999999/);
});

async function station(id: string) {
  const s = (await byId()).get(id)!;
  return { ...s, datum: s.datum! } as Station;
}

test("recent returns each site's window", async (t) => {
  await upstream(t);
  const ids = ["qld/mooloolaba", "qld/goldcoast", "qld/karumba"];
  const stations = await Promise.all(ids.map(station));
  const text = (await fixture("qld-feed.csv")).replace(
    "karumba,1796133600,2026-12-02T00:00,3.774",
    "karumba,1796133600,2026-12-02T00:00,3.775",
  );
  setTransport(async (url) => {
    if (url === FEED_URL) return text;
    throw new Error(`Unexpected request ${url}`);
  });
  const start = new Date("2026-12-01T14:00:00Z");
  const end = new Date("2026-12-02T14:00:00Z");
  const got = await source.recent!(stations, start, end);
  const mooloolaba = got.get("qld/mooloolaba") as { time: number; flag: number }[];
  assert.equal(mooloolaba.length, parseFeed(text).get("mooloolaba")!.rows.length);
  assert.ok(mooloolaba.length > 100);
  for (const r of mooloolaba) {
    assert.equal(r.flag, Flag.preliminary);
    assert.ok(r.time >= start.getTime() && r.time < end.getTime());
  }
  assert.deepEqual(got.get("qld/goldcoast"), []);
  assert.ok(got.get("qld/karumba") instanceof Error);
});

test("observations reads archive years", async (t) => {
  const requests: string[] = [];
  await upstream(t, requests);
  const tangalooma = await station("qld/tangalooma");
  requests.length = 0;
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-12-31T14:00:00Z"),
    new Date("2025-01-01T00:00:00Z"),
  );
  assert.ok(requests.some((u) => u.includes("r101023_tangalooma-jetty_2025")));
  assert.ok(!requests.some((u) => u.includes("_2024_")));
  assert.equal(rows.length, 20);
  for (const r of rows) assert.equal(r.flag, Flag.good);
  assert.equal(rows[0]!.time, Date.parse("2024-12-31T14:00:00Z"));
});

test("observations refuses tmr-hosted years", async (t) => {
  await upstream(t);
  const bundaberg = { ...(await station("qld/bundaberg")) };
  await assert.rejects(
    source.observations!(bundaberg, new Date("2019-01-01Z"), new Date("2019-02-01Z")),
    /www\.tmr\.qld\.gov\.au/,
  );
});

test("observations of a poll-only station come from the feed", async (t) => {
  await upstream(t);
  const bananabank = await station("qld/bananabank");
  const rows = await source.observations!(
    bananabank,
    new Date("2026-12-01T14:00:00Z"),
    new Date("2026-12-02T14:00:00Z"),
  );
  assert.equal(rows.length, 144);
  assert.equal(rows[0]!.flag, Flag.preliminary);
});

test("pollOnly", async (t) => {
  await upstream(t);
  assert.equal(source.pollOnly!(await station("qld/bananabank")), true);
  assert.equal(source.pollOnly!(await station("qld/tangalooma")), false);
});
