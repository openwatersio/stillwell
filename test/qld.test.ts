import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { parseArchive, parseBare } from "../src/sources/qld/archive.ts";
import {
  CATALOGUE_URL,
  codeOf,
  datasets,
  HOURLY_YEARS,
  isHourly,
} from "../src/sources/qld/catalogue.ts";
import { MISFILED, source } from "../src/sources/qld/index.ts";
import { FEED_URL } from "../src/sources/qld/feed.ts";
import { NAMES, SITES } from "../src/sources/qld/sites.ts";
import { Flag, type Station } from "../src/schema.ts";
import { parseFeed } from "../src/sources/qld/feed.ts";
import { errata } from "../src/sources/index.ts";

const fixture = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url), "utf8");

test("Poruma's floor check fails on a repaired gauge only while its span is open", async () => {
  const entry = errata.find((e) => e.id === "qld-poruma-low-water-floor")!;
  const STEP = 600_000;
  const DAY = 86_400_000;
  // Warraber's tide, 0.9 to 2.9 m, and Poruma reading it 0.3 m higher, or its floor of 2.1 m where that's lower.
  const tide = (t: number) => 1.9 + Math.sin((2 * Math.PI * t) / (12.42 * 3_600_000));
  const series = (from: number, to: number) => {
    const times: number[] = [];
    for (let t = Math.ceil(from / STEP) * STEP; t < to; t += STEP) times.push(t);
    return times;
  };
  const times = [
    ...series(Date.UTC(2026, 11, 9), Date.UTC(2026, 11, 16)),
    ...series(Date.now() - 7 * DAY, Date.now()),
  ];
  const repairedFrom = Date.now() - 3 * DAY;
  const store = (poruma: (t: number) => number) => ({
    levels: async (id: string, since: string, until: string) =>
      times
        .filter((t) => t >= Date.parse(since) && t < Date.parse(until))
        .map((time) => ({
          time,
          level: id === "qld/poruma" ? poruma(time) : tide(time),
          flag: Flag.suspect,
          epoch: 1,
        })),
  });
  const floor = (t: number) => Math.max(2.1, tide(t) + 0.3);
  const check = (e: typeof entry, poruma: (t: number) => number) =>
    entry.check!(store(poruma) as never, e);
  await check(entry, floor);
  // One stray low reading isn't a repair.
  const stray = times.find((t) => tide(t) < 1.2 && t < Date.UTC(2026, 11, 16))!;
  await check(entry, (t) => (t === stray ? 0 : floor(t)));
  // A gauge reading its low tides again fails the check while the span is open.
  const repaired = (t: number) => (t >= repairedFrom ? tide(t) + 0.3 : floor(t));
  await assert.rejects(check(entry, repaired), /the floor this entry describes is gone/);
  // Once the entry ends before the repair, the check reads only up to its end.
  const ended = new Date(repairedFrom - DAY).toISOString().slice(0, 10);
  await check({ ...entry, until: ended }, repaired);
});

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
  assert.equal(karumba.refusal, null);
  assert.equal(karumba.rows.length, 144);
  assert.equal(sites.get("mooloolaba")!.refusal, null);
});

test("parseFeed refuses a site whose repeats differ", async () => {
  const text = (await fixture("qld-feed.csv")).replace(
    "karumba,1796133600,2026-12-02T00:00,3.774",
    "karumba,1796133600,2026-12-02T00:00,3.775",
  );
  assert.match(parseFeed(text).get("karumba")!.refusal ?? "", /two different values/);
});

/** The feed with Mooloolaba's first row edited, read: Mooloolaba's refusal, and whether Karumba still reads. */
async function withRow(edit: (fields: string[]) => string[]) {
  const text = await fixture("qld-feed.csv");
  const line = text.split("\n").find((l) => l.startsWith("mooloolaba,1796133600,"))!;
  const sites = parseFeed(text.replace(line, edit(line.split(",")).join(",")));
  return { refusal: sites.get("mooloolaba")!.refusal, karumba: sites.get("karumba")! };
}

test("parseFeed refuses a site with an empty level or position, and only that site", async () => {
  for (const i of [3, 6, 7]) {
    const { refusal, karumba } = await withRow((f) => f.map((x, j) => (j === i ? "" : x)));
    assert.match(refusal ?? "", /mooloolaba/, `field ${i}`);
    assert.equal(karumba.refusal, null);
    assert.equal(karumba.rows.length, 144);
  }
});

test("parseFeed refuses a site with a date that doesn't exist", async () => {
  const { refusal } = await withRow((f) => f.map((x, j) => (j === 2 ? "2026-11-31T00:00" : x)));
  assert.match(refusal ?? "", /2026-11-31/);
});

test("parseFeed refuses a site with a time its Seconds disagree with", async () => {
  // Seconds is the Unix time of DateTime read in AEST.
  const { refusal } = await withRow((f) => f.map((x, j) => (j === 1 ? "1796169600" : x)));
  assert.match(refusal ?? "", /1796169600/);
});

test("recent gives a refused site an error and the others their values", async (t) => {
  await upstream(
    t,
    [],
    (text) => text,
    (text) =>
      text.replace(
        "mooloolaba,1796133600,2026-12-02T00:00,",
        "mooloolaba,1796133600,2026-11-31T00:00,",
      ),
  );
  const ids = ["qld/mooloolaba", "qld/bananabank"];
  const stations = await Promise.all(ids.map(station));
  const got = await source.recent!(
    stations,
    new Date("2026-12-01T14:00Z"),
    new Date("2026-12-02T14:00Z"),
  );
  assert.ok(got.get("qld/mooloolaba") instanceof Error);
  assert.ok((got.get("qld/bananabank") as unknown[]).length > 100);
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

/** The Tangalooma fixture cut to its readings on the hour, with a 60-minute interval, as an hourly file's header gives. */
async function hourlyFixture() {
  const text = (await fixture("qld-tangalooma-2025.csv"))
    .replace(/(fixed interval minutes\s*=,)10/, "$160")
    .split(/\r?\n/)
    .filter((l) => !/^\d{1,2}\/\d{2}\/\d{4}\s*,\s*\d{2}:[1-5]\d/.test(l.trim()))
    .join("\r\n");
  const rows = (text.match(/^\d{1,2}\/\d{2}\/\d{4}\s*,/gm) ?? []).length;
  return text.replace(/(Number of valid readings\s*=,)\s*\d+/, `$1${rows}`);
}

test("parseArchive reads every reading of an hourly file", async () => {
  const text = await hourlyFixture();
  const readings = text.match(/^\d{1,2}\/\d{2}\/\d{4}\s*,\s*\d{2}:00\s*,\s*9\s*,/gm)!.length;
  const archive = parseArchive(text, true);
  assert.ok(readings > 1);
  assert.equal(archive.rows.length + archive.blank.length, readings);
  assert.ok(archive.rows.every((r) => new Date(r.time).getUTCMinutes() === 0));
});

test("parseArchive refuses an hourly header unless an hourly file is expected", async () => {
  const text = await hourlyFixture();
  assert.throws(() => parseArchive(text), /60, which doesn't divide 10/);
});

test("parseArchive refuses an expected hourly file at another interval", async () => {
  const text = await fixture("qld-tangalooma-2025.csv");
  assert.throws(() => parseArchive(text, true), /10, not 60/);
  assert.throws(
    () => parseArchive(text.replace(/(fixed interval minutes\s*=,)10/, "$1120"), true),
    /120, not 60/,
  );
});

test("parseArchive refuses an hourly reading off the hour", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    /(fixed interval minutes\s*=,)10/,
    "$160",
  );
  assert.throws(() => parseArchive(text, true), /off its 60-minute interval/);
});

test("parseArchive refuses an interval that isn't a divisor of ten minutes", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    /(fixed interval minutes\s*=,)10/,
    "$115",
  );
  assert.throws(() => parseArchive(text), /15/);
});

test("parseArchive refuses a date that doesn't exist", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,",
    "31/11/2025 , 00:10 ,",
  );
  assert.throws(() => parseArchive(text), /31\/11\/2025/);
});

test("parseArchive collapses a time listed twice with one value", async () => {
  // As Townsville's 2020 file lists 2 October twice; the count includes both.
  const text = (await fixture("qld-tangalooma-2025.csv"))
    .replace(/(Number of valid readings\s*=,)25/, "$126")
    .replace(
      "01/01/2025 , 00:10 ,  9 ,   1.178\r\n",
      "01/01/2025 , 00:10 ,  9 ,   1.178\r\n01/01/2025 , 00:10 ,  9 ,   1.178\r\n",
    );
  assert.equal(parseArchive(text).rows.length, 25);
});

test("parseArchive refuses a time listed twice with two values", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv"))
    .replace(/(Number of valid readings\s*=,)25/, "$126")
    .replace(
      "01/01/2025 , 00:10 ,  9 ,   1.178\r\n",
      "01/01/2025 , 00:10 ,  9 ,   1.178\r\n01/01/2025 , 00:10 ,  9 ,   1.179\r\n",
    );
  assert.throws(() => parseArchive(text), /twice/);
});

test("parseArchive checks the count", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,   1.178\r\n",
    "",
  );
  assert.throws(() => parseArchive(text), /valid readings/);
});

async function catalogue(
  t: { after: (fn: () => void) => void },
  edit: (json: { result: { results: any[] } }) => void = () => {},
) {
  const parsed = JSON.parse(await fixture("qld-package-search.json"));
  edit(parsed);
  const json = JSON.stringify(parsed);
  t.after(() => setTransport(fetchText));
  setTransport(async (url) => {
    if (url === CATALOGUE_URL) return json;
    throw new Error(`Unexpected request ${url}`);
  });
  return new Map((await datasets()).map((d) => [d.slug, d]));
}

test("datasets prefer the catalogue's own copy of a year listed on both hosts", async (t) => {
  const bundaberg = (
    await catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("bundaberg"));
      const r2020 = p.resources.find((r: { name: string }) => r.name.startsWith("2020"));
      p.resources.push({
        ...r2020,
        name: "2019—Bundaberg copy",
        url: r2020.url.replace("2020", "2019"),
      });
    })
  ).get("bundaberg")!;
  assert.match(bundaberg.years.get(2019)!, /www\.data\.qld\.gov\.au/);
});

test("datasets read a year named with a hyphen or an en dash", async (t) => {
  const tangalooma = (
    await catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("tangalooma"));
      for (const r of p.resources) {
        if (r.name.startsWith("2025")) r.name = r.name.replace("—", "-");
        if (r.name.startsWith("2024")) r.name = r.name.replace("—", "–");
      }
    })
  ).get("tangalooma-jetty")!;
  assert.ok(tangalooma.years.has(2025));
  assert.ok(tangalooma.years.has(2024));
});

test("datasets read a range of years named with an en dash", async (t) => {
  const bundaberg = (
    await catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("bundaberg"));
      // As a plain file, since an .ashx file is left out.
      for (const r of p.resources)
        if (r.name.startsWith("2011-2014")) {
          r.name = r.name.replace("2011-2014—", "2011–2014 — ");
          r.url = r.url.replace(".ashx", ".csv");
        }
    })
  ).get("bundaberg")!;
  assert.deepEqual(
    [2011, 2012, 2013, 2014].map((y) => bundaberg.years.get(y)),
    Array(4).fill(bundaberg.years.get(2011)),
  );
  assert.match(bundaberg.years.get(2011)!, /H051011A_2011to2014\.csv$/);
});

test("datasets read a year named with a space and a digit after its dash", async (t) => {
  const tangalooma = (
    await catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("tangalooma"));
      for (const r of p.resources)
        if (r.name.startsWith("2025")) r.name = "2025 — 10 minute readings";
    })
  ).get("tangalooma-jetty")!;
  assert.ok(tangalooma.years.has(2025));
});

test("datasets refuse a year named in a way they can't read", async (t) => {
  await assert.rejects(
    catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("bundaberg"));
      for (const r of p.resources)
        if (r.name.startsWith("2001-2010")) r.name = r.name.replace("2001-2010—", "2001-10—");
    }),
    /2001-10/,
  );
});

test("datasets reads years", async (t) => {
  const tangalooma = (await catalogue(t)).get("tangalooma-jetty")!;
  assert.deepEqual(
    [...tangalooma.years.keys()].sort(),
    [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  );
  for (const url of tangalooma.years.values())
    assert.match(url, /^https:\/\/www\.data\.qld\.gov\.au\/.*\/download\//);
});

test("datasets read tmr's single-year files and leave its multi-year .ashx files out", async (t) => {
  const bundaberg = (await catalogue(t)).get("bundaberg")!;
  assert.deepEqual(
    [...bundaberg.years.keys()].sort(),
    [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
  );
  assert.match(bundaberg.years.get(2019)!, /www\.tmr\.qld\.gov\.au\/.*H051011A_2019\.csv$/);
  assert.match(bundaberg.years.get(2020)!, /www\.data\.qld\.gov\.au/);
});

test("parseBare reads DDMMYYYYHHMM lines in AEST", () => {
  const got = parseBare("010120190000  0.662\r\n010120190010  0.701\r\n\r\n", "061007A");
  assert.equal(got.number, "061007A");
  assert.deepEqual(got.rows, [
    { time: Date.parse("2018-12-31T14:00Z"), level: 0.662 },
    { time: Date.parse("2018-12-31T14:10Z"), level: 0.701 },
  ]);
});

test("parseBare reads 9.999 as no reading", () => {
  const got = parseBare("010120190000  9.999\n010120190010  0.701\n", "061007A");
  assert.deepEqual(
    got.rows.map((r) => r.level),
    [0.701],
  );
});

test("parseBare collapses a time listed twice with one value", () => {
  const got = parseBare("010120190000  0.662\n010120190000  0.662\n", "061007A");
  assert.equal(got.rows.length, 1);
});

test("parseBare refuses a time listed twice with two values", () => {
  assert.throws(() => parseBare("010120190000  0.662\n010120190000  0.663\n", "061007A"), /twice/);
});

test("parseBare refuses a line it can't read, a time that doesn't exist, or one off ten minutes", () => {
  assert.throws(() => parseBare("010120190000  0.662\nDate,Time\n", "061007A"), /Date,Time/);
  assert.throws(() => parseBare("300220190000  0.662\n", "061007A"), /300220190000/);
  assert.throws(() => parseBare("010120190005  0.662\n", "061007A"), /010120190005/);
});

test("parseBare refuses a file with no readings", () => {
  assert.throws(() => parseBare("\r\n", "061007A"), /no readings/);
});

test("parseBare keeps the times of 9.999 as blanks", () => {
  const got = parseBare("010120190000  9.999\n010120190010  0.701\n", "061007A");
  assert.deepEqual(got.blank, [Date.parse("2018-12-31T14:00Z")]);
});

test("parseBare refuses a level not to the millimetre, as a file cut inside its last line ends", () => {
  assert.throws(
    () => parseBare("311220192340  2.647\n311220192350  2\n", "061007A"),
    /311220192350  2$/,
  );
  assert.throws(() => parseBare(`010220190000  ${"9".repeat(309)}\n`, "061007A"), /Unreadable/);
});

test("parseBare refuses a blank line among its readings", () => {
  assert.throws(
    () => parseBare("010120190000  0.662\n\n010120190010  0.701\n", "061007A"),
    /blank line/,
  );
});

test("parseArchive refuses a level that isn't a number it can hold", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,   1.178",
    `01/01/2025 , 00:10 ,  9 ,   ${"9".repeat(309)}`,
  );
  assert.throws(() => parseArchive(text), /no level/);
});

test("parseArchive reads 9.999 as no reading, still counting its row", async () => {
  // Townsville's 2020 file holds 2,795 of them where the gauge had no reading.
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,   1.178",
    "01/01/2025 , 00:10 ,  9 ,   9.999",
  );
  const rows = parseArchive(text).rows;
  assert.equal(rows.length, parseArchive(await fixture("qld-tangalooma-2025.csv")).rows.length - 1);
  assert.ok(!rows.some((r) => r.level === 9.999));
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

test("datasets read an hourly file only for a year HOURLY_YEARS lists", async (t) => {
  // As No 2 Beacon Weipa's r070019g_no-2-beacon-weipa_2000_60min.csv, between its 1998 and 2002 ten-minute files.
  const json = (await fixture("qld-package-search.json"))
    .replace("r101023_tangalooma-jetty_2023_10min.csv", "r101023_tangalooma-jetty_2023_60min.csv")
    .replace("r101023_tangalooma-jetty_2021_10min.csv", "r101023_tangalooma-jetty_2021_60min.csv");
  HOURLY_YEARS["101023"] = [2023];
  t.after(() => {
    delete HOURLY_YEARS["101023"];
    setTransport(fetchText);
  });
  setTransport(async () => json);
  const tangalooma = (await datasets()).find((d) => d.slug === "tangalooma-jetty")!;
  assert.match(tangalooma.years.get(2023)!, /_2023_60min\.csv$/);
  // An hourly year the list doesn't name isn't read.
  assert.ok(!tangalooma.years.has(2021));
});

test("HOURLY_YEARS names No 2 Beacon Weipa's 2000 by the code its file name gives", () => {
  const url =
    "https://www.data.qld.gov.au/dataset/922a4913-9c26-4913-9ce2-cd393c6fe2b6/resource/20c44855-0701-4b82-9d2a-ae6bff0f5e16/download/r070019g_no-2-beacon-weipa_2000_60min.csv";
  assert.ok(isHourly(url));
  assert.deepEqual(HOURLY_YEARS[codeOf(url)!], [2000]);
});

test("datasets read a listed hourly year only where no ten-minute file holds it", async (t) => {
  const parsed = JSON.parse(await fixture("qld-package-search.json"));
  const p = parsed.result.results.find((x: { name: string }) => x.name.startsWith("tangalooma"));
  const r2023 = p.resources.find((r: { url: string }) => r.url.includes("_2023_10min"));
  p.resources.push({ ...r2023, url: r2023.url.replace("_2023_10min", "_2023_60min") });
  HOURLY_YEARS["101023"] = [2023];
  t.after(() => {
    delete HOURLY_YEARS["101023"];
    setTransport(fetchText);
  });
  const json = JSON.stringify(parsed);
  setTransport(async () => json);
  const tangalooma = (await datasets()).find((d) => d.slug === "tangalooma-jetty")!;
  assert.match(tangalooma.years.get(2023)!, /_2023_10min\.csv$/);
});

test("datasets refuse a listed hourly year listed twice, and leave out one on www.tmr.qld.gov.au", async (t) => {
  const edit = (twice: boolean) => {
    const parsed = JSON.parse(json0);
    const p = parsed.result.results.find((x: { name: string }) => x.name.startsWith("tangalooma"));
    const r = p.resources.find((x: { url: string }) => x.url.includes("_2023_10min"));
    r.url = r.url.replace("_2023_10min", "_2023_60min");
    p.resources.push(
      twice
        ? { ...r, url: r.url.replace("60min.csv", "60min-copy.csv") }
        : { ...r, url: "https://www.tmr.qld.gov.au/x/r101023_tangalooma-jetty_2023_60min.csv" },
    );
    if (!twice) p.resources.splice(p.resources.indexOf(r), 1);
    return JSON.stringify(parsed);
  };
  const json0 = await fixture("qld-package-search.json");
  HOURLY_YEARS["101023"] = [2023];
  t.after(() => {
    delete HOURLY_YEARS["101023"];
    setTransport(fetchText);
  });
  const twice = edit(true);
  setTransport(async () => twice);
  await assert.rejects(datasets(), /hourly 2023 twice/);
  const tmr = edit(false);
  setTransport(async () => tmr);
  const tangalooma = (await datasets()).find((d) => d.slug === "tangalooma-jetty")!;
  assert.ok(!tangalooma.years.has(2023));
});

test("datasets leave out other gauges' and hourly files before the ten-minute record", async (t) => {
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
  const transport = async (url: string): Promise<string> => {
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
      return headerFor(tangalooma, "042002A", "LIZARD ISLAND", "-14 40", "145 28").replaceAll(
        "/2025 ,",
        "/2010 ,",
      );
    throw new Error(`Unexpected request ${url}`);
  };
  setTransport(transport);
  return transport;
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

/** Bundaberg's tmr file for 2019: two readings on 1 February, AEST. */
const BUNDABERG_2019 = "010220190000  1.100\r\n010220190010  1.150\r\n";

test("observations read a tmr year's headerless file in AEST", async (t) => {
  const inner = await upstream(t);
  setTransport(async (url) => (url.endsWith("H051011A_2019.csv") ? BUNDABERG_2019 : inner(url)));
  const bundaberg = await station("qld/bundaberg");
  const rows = await source.observations!(
    bundaberg,
    new Date("2019-01-01Z"),
    new Date("2019-02-01Z"),
  );
  assert.deepEqual(rows, [
    { time: Date.parse("2019-01-31T14:00Z"), level: 1.1, flag: Flag.good },
    { time: Date.parse("2019-01-31T14:10Z"), level: 1.15, flag: Flag.good },
  ]);
});

test("observations throw for a year only an .ashx file holds, without asking for it", async (t) => {
  // So a backfill leaves the year missing, not answered empty.
  const requests: string[] = [];
  await upstream(t, requests);
  const bundaberg = await station("qld/bundaberg");
  requests.length = 0;
  await assert.rejects(
    source.observations!(bundaberg, new Date("2005-01-01Z"), new Date("2006-01-01Z")),
    /2005 .*H051011A_2001to2010\.ashx/,
  );
  assert.ok(!requests.some((u) => u.includes(".ashx")));
});

test("observations read the UTC year before an .ashx-only year without its first 10 hours", async (t) => {
  // Bundaberg's 2016 served only as an .ashx file, after a readable 2015.
  const inner = await upstream(t, [], (text) =>
    text.replace("H051011A_2016.csv", "H051011A_2016.ashx"),
  );
  setTransport(async (url) =>
    url.endsWith("H051011A_2015.csv") ? "311220152350  1.300\r\n" : inner(url),
  );
  const bundaberg = await station("qld/bundaberg");
  const rows = await source.observations!(
    bundaberg,
    new Date("2015-01-01Z"),
    new Date("2016-01-01Z"),
  );
  assert.deepEqual(rows, [{ time: Date.parse("2015-12-31T13:50Z"), level: 1.3, flag: Flag.good }]);
  await assert.rejects(
    source.observations!(bundaberg, new Date("2016-01-01Z"), new Date("2017-01-01Z")),
    /2016 .*\.ashx/,
  );
});

test("observations read a headerless file on the catalogue's own host", async (t) => {
  // As Brisbane Bar's, Port Alma's and Bowen's early files are.
  const inner = await upstream(t);
  setTransport(async (url) =>
    url.includes("r101023_tangalooma-jetty_2019_") ? "010220190000  0.900\r\n" : inner(url),
  );
  const tangalooma = await station("qld/tangalooma");
  const rows = await source.observations!(
    tangalooma,
    new Date("2019-01-01Z"),
    new Date("2019-02-01Z"),
  );
  assert.deepEqual(rows, [{ time: Date.parse("2019-01-31T14:00Z"), level: 0.9, flag: Flag.good }]);
});

test("observations read a listed hourly year's readings on the hour, and refuse one without a header", async (t) => {
  // The fixture's readings on the hour fall on 1 January 2025 AEST, UTC 2024, so they're moved to 1 June.
  const hourly = (await hourlyFixture()).replaceAll("01/01/2025 ,", "01/06/2025 ,");
  const inner = await upstream(t, [], (text) =>
    text.replace(
      "r101023_tangalooma-jetty_2025_10min.csv",
      "r101023_tangalooma-jetty_2025_60min.csv",
    ),
  );
  HOURLY_YEARS["101023"] = [2025];
  t.after(() => delete HOURLY_YEARS["101023"]);
  let body = hourly;
  setTransport(async (url) => (url.includes("_2025_60min") ? body : inner(url)));
  const tangalooma = await station("qld/tangalooma");
  const year = [new Date("2025-01-01Z"), new Date("2026-01-01Z")] as const;
  const rows = await source.observations!(tangalooma, ...year);
  const expected = parseArchive(hourly, true).rows.filter(
    (r) => r.time >= year[0].getTime() && r.time < year[1].getTime(),
  );
  assert.ok(expected.length > 1);
  assert.deepEqual(
    rows.map((r) => [r.time, r.level]),
    expected.map((r) => [r.time, r.level]),
  );
  body = "010120250000  0.900\r\n";
  await assert.rejects(
    source.observations!(tangalooma, ...year),
    /hourly 2025 archive .* has no header/,
  );
});

test("observations of a poll-only station are empty, so a backfill keeps the polled values", async (t) => {
  const requests: string[] = [];
  await upstream(t, requests);
  const bananabank = await station("qld/bananabank");
  requests.length = 0;
  const rows = await source.observations!(
    bananabank,
    new Date("2026-12-01T00:00:00Z"),
    new Date("2027-01-01T00:00:00Z"),
  );
  assert.deepEqual(rows, []);
  assert.deepEqual(requests, []);
});

const december2025 = [new Date("2025-12-01T00:00:00Z"), new Date("2026-01-01T00:00:00Z")] as const;

/** December 2025's Tangalooma rows from observations, as of `now`, as `station` or as an archive-only gauge. */
async function december(
  t: Parameters<typeof upstream>[0] & { mock: any },
  now: string,
  archiveOnly = false,
) {
  await upstream(t);
  const tangalooma = await station("qld/tangalooma");
  const asked = archiveOnly ? { ...tangalooma, source_id: "tangalooma-jetty" } : tangalooma;
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  return source.observations!(asked, ...december2025);
}

test("observations leave out a UTC December whose last hours are in a year not yet archived", async (t) => {
  // Tangalooma's newest file is 2025, so 14:00 to 24:00 UTC on 31 December 2025 has no archive yet.
  assert.deepEqual(await december(t, "2026-06-01T00:00:00Z"), []);
});

test("observations hold that December back while the next year's file is late", async (t) => {
  // MSQ publishes a year's file early in the next, so 2026's may not be out in early 2027.
  assert.deepEqual(await december(t, "2027-03-01T00:00:00Z"), []);
});

test("observations hold the last December of an archive-only gauge back too", async (t) => {
  assert.deepEqual(await december(t, "2026-06-01T00:00:00Z", true), []);
});

test("observations keep the last December of a gauge whose archives stopped", async (t) => {
  assert.equal((await december(t, "2028-06-01T00:00:00Z", true)).length, 5);
});

test("observations keep the last December of a paired gauge whose archives stopped", async (t) => {
  await upstream(t);
  const tangalooma = await station("qld/tangalooma");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2028-06-01T00:00:00Z") });
  const rows = await source.observations!(tangalooma, ...december2025);
  assert.equal(rows.length, 5);
});

test("stations refuse a feed site none of whose rows read, rather than drop it", async (t) => {
  await upstream(
    t,
    [],
    (text) => text,
    (text) =>
      text
        .split("\n")
        .map((l) => (l.startsWith("bananabank,") ? l.replace(/,[^,]*,[^,]*$/, ",,") : l))
        .join("\n"),
  );
  await assert.rejects(source.stations(), /bananabank/);
});

test("observations refuse an archive that is no longer the station's gauge", async (t) => {
  await upstream(t);
  const tangalooma = { ...(await station("qld/tangalooma")), msq_number: "101024" } as Station;
  await assert.rejects(
    source.observations!(tangalooma, new Date("2024-12-31T14:00Z"), new Date("2025-01-01Z")),
    /101024/,
  );
});

test("stations refuse a paired feed site whose archive is another gauge's", async (t) => {
  // As if Bundaberg's gauge were replaced and its new files numbered 051012A.
  await upstream(
    t,
    [],
    (text) => text.replaceAll("051011a", "051012a").replaceAll("051011A", "051012A"),
    (text) => text.replaceAll("\nmooloolaba,", "\nbundaberg,"),
  );
  await assert.rejects(source.stations(), /051011A/);
});

test("stations refuse a new feed site named like an archive-only gauge", async (t) => {
  await upstream(
    t,
    [],
    (text) =>
      text.replaceAll(
        "lizard-island-tide-gauge-archived-interval-recordings",
        "newsite-tide-gauge-archived-interval-recordings",
      ),
    (text) => text.replaceAll("\ngoldcoast,", "\nnewsite,"),
  );
  await assert.rejects(source.stations(), /qld\/newsite/);
});

test("stations leave out an archive-only gauge whose newest file can't be read", async (t) => {
  const inner = await upstream(t);
  setTransport(async (url) =>
    url.includes("r042002a_lizard-island_2010") ? "not an archive" : inner(url),
  );
  const all = await byId();
  assert.equal(all.has("qld/lizard-island"), false);
  assert.ok(all.has("qld/mooloolaba"));
});

test("stations take an archive-only gauge's position from its newest file with a header", async (t) => {
  // Lizard Island's 2010 file has a header; a 2011 file on tmr's host has none.
  const inner = await upstream(t, [], (text) => {
    const edited = text.replace(
      /(\{\s*"name": "2010[^}]*"url": ")([^"]*r042002a_lizard-island_2010[^"]*)("[^}]*\})/,
      (_, open, url, close) =>
        `${open}${url}${close}, ${open.replace("2010", "2011")}http://www.tmr.qld.gov.au/x/H042002A_2011.csv${close}`,
    );
    assert.notEqual(edited, text);
    return edited;
  });
  setTransport(async (url) =>
    url.endsWith("H042002A_2011.csv") ? "010220110000  1.100\r\n" : inner(url),
  );
  const lizard = (await byId()).get("qld/lizard-island");
  assert.ok(lizard);
  assert.equal(lizard.lat, -(14 + 40 / 60));
});

test("observations read the catalogue again after a failed read", async (t) => {
  const inner = await upstream(t);
  const tangalooma = await station("qld/tangalooma");
  let failed = false;
  setTransport(async (url) => {
    if (url === CATALOGUE_URL && !failed) {
      failed = true;
      throw new Error("catalogue down");
    }
    return inner(url);
  });
  await source.stations().catch(() => {});
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-12-31T14:00Z"),
    new Date("2025-01-01Z"),
  );
  assert.equal(rows.length, 20);
});

test("observations hold a UTC December back whose local year has no file", async (t) => {
  // With 2024's file missing, December 2024 UTC would be only the first hours of 2025's file.
  await upstream(t, [], (text) => text.replace(/\{\s*"name": "2024 [^}]*\},/, ""));
  const tangalooma = await station("qld/tangalooma");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-06-01T00:00:00Z") });
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-12-01T00:00:00Z"),
    new Date("2025-01-01T00:00:00Z"),
  );
  assert.deepEqual(rows, []);
});

test("observations read a file of several years once", async (t) => {
  await upstream(t, [], (text) =>
    text.replace('"2025 \\u2014 Tangalooma', '"2025-2026 \\u2014 Tangalooma'),
  );
  const tangalooma = await station("qld/tangalooma");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-06-01T00:00:00Z") });
  const rows = await source.observations!(
    tangalooma,
    new Date("2025-01-01T00:00:00Z"),
    new Date("2026-01-01T00:00:00Z"),
  );
  assert.equal(new Set(rows.map((r) => r.time)).size, rows.length);
});

/** Tangalooma's fixture as a file of `year`, its readings moved to that year. */
const tangaloomaIn = (text: string, year: number) => text.replaceAll("2025", `${year}`);

/** A file holding the readings of both files, its count their sum. */
function joined(a: string, b: string) {
  const readings = (text: string) => text.split(/Reading\r?\n/)[1]!;
  const count = (text: string) => Number(/valid readings\s*=,(\d+)/.exec(text)![1]);
  return (a + readings(b)).replace(/(valid readings\s*=,)\d+/, `$1${count(a) + count(b)}`);
}

/** Tangalooma's archive with the given files served in place of the fixture's, by year. */
async function tangaloomaFiles(t: Parameters<typeof upstream>[0], files: Record<number, string>) {
  const inner = await upstream(t);
  setTransport(async (url) => {
    const year = /r101023_tangalooma-jetty_(\d{4})_/.exec(url)?.[1];
    return year && files[+year] !== undefined ? files[+year]! : inner(url);
  });
  return station("qld/tangalooma");
}

/** Lists Tangalooma's file for `year` as holding `years` for the test, as the erratum lists Pinkenba's or Munna Point's. */
function misfiled(t: Parameters<typeof upstream>[0], year: number, years: number[]) {
  const entry = MISFILED["101023"]!;
  const was = entry[year];
  entry[year] = years;
  t.after(() => {
    if (was) entry[year] = was;
    else delete entry[year];
  });
}

test("observations take a year from another year's file where its own is another gauge's, as an erratum says", async (t) => {
  // Tangalooma's 2020 file is Shorncliffe's (100903), and its 2021 file holds 2020; 2019's isn't read.
  const text = await fixture("qld-tangalooma-2025.csv");
  const tangalooma = await tangaloomaFiles(t, {
    2019: "not an archive",
    2020: headerFor(tangaloomaIn(text, 2020), "100903", "SHORNCLIFFE", "-27 20", "153 05"),
    2021: tangaloomaIn(text, 2020),
  });
  const rows = await source.observations!(
    tangalooma,
    new Date("2019-12-31T14:00Z"),
    new Date("2020-01-01T14:00Z"),
  );
  assert.equal(rows.length, 20);
  assert.equal(rows[0]!.time, Date.parse("2019-12-31T14:00Z"));
});

test("observations refuse a file of another gauge that no erratum names", async (t) => {
  const text = await fixture("qld-tangalooma-2025.csv");
  const tangalooma = await tangaloomaFiles(t, {
    2024: headerFor(tangaloomaIn(text, 2024), "100903", "SHORNCLIFFE", "-27 20", "153 05"),
  });
  await assert.rejects(
    source.observations!(tangalooma, new Date("2023-12-31T14:00Z"), new Date("2024-01-01T14:00Z")),
    /100903/,
  );
});

test("observations keep a listed file's copy of another year where that year's own file agrees", async (t) => {
  // As Munna Point's 2020 file holds 2020 and a copy of 2021.
  misfiled(t, 2024, [2024, 2025]);
  const text = await fixture("qld-tangalooma-2025.csv");
  const tangalooma = await tangaloomaFiles(t, { 2024: joined(tangaloomaIn(text, 2024), text) });
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-12-31T00:00Z"),
    new Date("2025-01-01T00:00Z"),
  );
  assert.equal(new Set(rows.map((r) => r.time)).size, rows.length);
  assert.ok(rows.some((r) => r.time === Date.parse("2024-12-31T13:50Z")));
  assert.ok(rows.some((r) => r.time === Date.parse("2024-12-31T14:00Z")));
});

test("observations refuse two files that hold one time at two levels", async (t) => {
  misfiled(t, 2024, [2024, 2025]);
  const text = await fixture("qld-tangalooma-2025.csv");
  const other = text.replace(
    "01/01/2025 , 00:00 ,  9 ,   1.244",
    "01/01/2025 , 00:00 ,  9 ,   1.250",
  );
  const tangalooma = await tangaloomaFiles(t, { 2024: joined(tangaloomaIn(text, 2024), other) });
  await assert.rejects(
    source.observations!(tangalooma, new Date("2024-12-31T00:00Z"), new Date("2025-01-01T00:00Z")),
    /1\.25.*1\.244|1\.244.*1\.25/,
  );
});

test("observations refuse two files where one holds a reading and the other no reading", async (t) => {
  misfiled(t, 2024, [2024, 2025]);
  const text = await fixture("qld-tangalooma-2025.csv");
  const other = text.replace(
    "01/01/2025 , 00:00 ,  9 ,   1.244",
    "01/01/2025 , 00:00 ,  9 ,   9.999",
  );
  const tangalooma = await tangaloomaFiles(t, { 2024: joined(tangaloomaIn(text, 2024), other) });
  await assert.rejects(
    source.observations!(tangalooma, new Date("2024-12-31T00:00Z"), new Date("2025-01-01T00:00Z")),
    /no reading/,
  );
});

test("observations give a year whose file is listed as another year's copy no values", async (t) => {
  // As Pinkenba's 2017 file is a copy of its 2016 file, and no other file holds 2017.
  misfiled(t, 2024, [2023]);
  const text = await fixture("qld-tangalooma-2025.csv");
  const tangalooma = await tangaloomaFiles(t, {
    2023: tangaloomaIn(text, 2023),
    2024: tangaloomaIn(text, 2023),
  });
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-01-01T00:00Z"),
    new Date("2024-02-01T00:00Z"),
  );
  assert.deepEqual(rows, []);
  const copied = await source.observations!(
    tangalooma,
    new Date("2022-12-31T14:00Z"),
    new Date("2023-01-01T00:00Z"),
  );
  assert.equal(copied.length, 20);
});

test("observations read a year from a listed file when its own is missing from the catalogue", async (t) => {
  misfiled(t, 2024, [2024, 2025]);
  const text = await fixture("qld-tangalooma-2025.csv");
  const inner = await upstream(t, [], (c) => {
    const edited = c.replace(/\{\s*"name": "2025 \\u2014 Tangalooma[^}]*\},/, "");
    assert.notEqual(edited, c);
    return edited;
  });
  setTransport(async (url) =>
    url.includes("r101023_tangalooma-jetty_2024_")
      ? joined(tangaloomaIn(text, 2024), text)
      : inner(url),
  );
  const tangalooma = await station("qld/tangalooma");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-06-01T00:00:00Z") });
  // Local 1 January 2025, which only the 2024 file holds now.
  const rows = await source.observations!(
    tangalooma,
    new Date("2024-12-31T14:00Z"),
    new Date("2025-01-01T00:00Z"),
  );
  assert.equal(rows.length, 20);
});

test("observations refuse a row outside its file's year", async (t) => {
  const inner = await upstream(t);
  const tangalooma = await station("qld/tangalooma");
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,",
    "01/01/2024 , 00:10 ,",
  );
  setTransport(async (url) => (url.includes("r101023_tangalooma-jetty_2025") ? text : inner(url)));
  await assert.rejects(
    source.observations!(tangalooma, new Date("2025-01-01Z"), new Date("2025-02-01Z")),
    /2024/,
  );
});

test("observations refuse a no-reading row outside its file's year", async (t) => {
  const inner = await upstream(t);
  const tangalooma = await station("qld/tangalooma");
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,  9 ,   1.178",
    "01/01/2024 , 00:10 ,  9 ,   9.999",
  );
  setTransport(async (url) => (url.includes("r101023_tangalooma-jetty_2025") ? text : inner(url)));
  await assert.rejects(
    source.observations!(tangalooma, new Date("2025-01-01Z"), new Date("2025-02-01Z")),
    /reading in 2024/,
  );
});

test("observations refuse a file holding only another year that no erratum lists", async (t) => {
  const text = await fixture("qld-tangalooma-2025.csv");
  const tangalooma = await tangaloomaFiles(t, { 2024: tangaloomaIn(text, 2023) });
  await assert.rejects(
    source.observations!(tangalooma, new Date("2024-01-01T00:00Z"), new Date("2024-02-01T00:00Z")),
    /reading in 2023/,
  );
});

test("parseArchive refuses a row off its file's interval", async () => {
  const text = (await fixture("qld-tangalooma-2025.csv")).replace(
    "01/01/2025 , 00:10 ,",
    "01/01/2025 , 00:11 ,",
  );
  assert.throws(() => parseArchive(text), /00:11/);
});

test("parseArchive refuses a position that isn't one", async () => {
  const text = await fixture("qld-tangalooma-2025.csv");
  assert.throws(() => parseArchive(text.replace("=,-27 10", "=,-27 99")), /-27 99/);
  assert.throws(() => parseArchive(text.replace("=, 153 22", "=, 253 22")), /253 22/);
});

test("parseFeed refuses a site with a position or level out of range", async () => {
  for (const [i, value] of [
    [6, "-91.0"],
    [7, "181.0"],
    [3, "1" + "0".repeat(310)],
  ] as const) {
    const { refusal, karumba } = await withRow((f) => f.map((x, j) => (j === i ? value : x)));
    assert.match(refusal ?? "", /mooloolaba/, `field ${i}`);
    assert.equal(karumba.refusal, null);
  }
});

test("stations read a feed site's name and pair from the tables' own entries only", async (t) => {
  await upstream(t, [], undefined, (text) => text.replaceAll("\nbananabank,", "\nconstructor,"));
  const s = (await byId()).get("qld/constructor")! as Station & { dataset: string | null };
  assert.equal(s.name, "constructor");
  assert.equal(s.datum, "QPD");
  assert.equal(s.dataset, null);
});

test("seriesChanged reports an archive that now holds another station number", () => {
  const committed = { msq_number: "042002A" } as unknown as Station;
  assert.match(
    source.seriesChanged!(committed, { msq_number: "042003A" } as never) ?? "",
    /042003A/,
  );
  assert.equal(source.seriesChanged!(committed, { msq_number: "042002A" } as never), null);
});

test("the monthly refetch reads the last two years of every archive, stopped gauges too", async () => {
  const runs = await source.schedule!.refetch!(new Date("2027-03-15T00:00:00Z"));
  // The end year is exclusive, so 2025 and 2026.
  assert.deepEqual(runs.at(-1), ["all", "2025", "2027", "--with-inactive"]);
  assert.equal(runs[0]![0], "preliminary");
});

test("datasets refuse a failed catalogue reply", async (t) => {
  await assert.rejects(
    catalogue(t, (json: any) => {
      json.success = false;
    }),
    /catalogue/,
  );
});

test("datasets refuse a catalogue with no archive", async (t) => {
  await assert.rejects(
    catalogue(t, (json) => {
      json.result.results = [];
      (json.result as any).count = 0;
    }),
    /no archive/,
  );
});

test("datasets refuse a range of years that runs backwards", async (t) => {
  await assert.rejects(
    catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("tangalooma"));
      for (const r of p.resources)
        if (r.name.startsWith("2025")) r.name = r.name.replace("2025 ", "2028-2027 ");
    }),
    /2028-2027/,
  );
});

test("datasets refuse two gauges' files for the newest year", async (t) => {
  await assert.rejects(
    catalogue(t, (json) => {
      const p = json.result.results.find((x) => x.name.startsWith("tangalooma"));
      const r2025 = p.resources.find((r: { name: string }) => r.name.startsWith("2025"));
      p.resources.push({ ...r2025, url: r2025.url.replace("r101023", "r101024") });
    }),
    /101024/,
  );
});

test("pollOnly", async (t) => {
  await upstream(t);
  assert.equal(source.pollOnly!(await station("qld/bananabank")), true);
  assert.equal(source.pollOnly!(await station("qld/tangalooma")), false);
});

test("the time Queensland's feed is swept again until is a UTC ISO time", () => {
  assert.equal(
    new Date(source.sweepAgain!).toISOString(),
    source.sweepAgain!.replace(":00Z", ":00.000Z"),
  );
});
