import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, beforeEach, test } from "node:test";
import { DatumChanged } from "../src/epochs.ts";
import { fetchText, setTransport, type RequestOptions } from "../src/http.ts";
import { Flag, type Station, type StoredStation } from "../src/schema.ts";
import { forgetMonths, pacing, parseRows, recent, stations } from "../src/sources/imgw/index.ts";
import { probes } from "../src/sources/imgw/canary.ts";
import { sourceOf } from "../src/sources/index.ts";
import { mergeStationList } from "../src/stations.ts";

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
type Row = Record<string, string | null>;
const LIVE = JSON.parse(await readFile(fixture("imgw-hydro.json"), "utf8")) as Row[];
const ZIPS: Record<string, string> = {};
for (const month of ["2008-01", "2024-06"])
  ZIPS[month] = await readFile(fixture(`imgw-${month}.zip`), "base64");
/** What the archive answers, with a 200, for a month it doesn't hold. */
const NOT_FOUND = Buffer.from(await readFile(fixture("imgw-not-found.html"))).toString("base64");

const imgw = sourceOf("imgw");
const calls: { url: string; options: RequestOptions }[] = [];

/** Serve `live` and `zips`, and the archive's not-found page for any other month. */
function serve(live: Row[] = LIVE, zips = ZIPS): void {
  setTransport(async (url, options) => {
    calls.push({ url, options });
    if (url === "https://danepubliczne.imgw.pl/api/data/hydro") return JSON.stringify(live);
    const month = /\/Hydro\/(\d{4})\/Hydro_\1-(\d\d)\.zip$/.exec(url);
    if (!month) throw new Error(`Unexpected request ${url}`);
    return zips[`${month[1]}-${month[2]}`] ?? NOT_FOUND;
  });
}

const changed = (id: string, fields: Row) =>
  LIVE.map((r) => (r.id_stacji === id ? { ...r, ...fields } : r));
const listed = async (previous?: Station[]) =>
  (await stations(previous)) as unknown as (Station & { gauge_zero_m: number })[];

beforeEach(() => {
  pacing.requestMs = 0;
  calls.length = 0;
  forgetMonths();
  serve();
});

after(() => setTransport(fetchText));

test("lists the coastal and lagoon gauges alone, each on its own zero with the zero IMGW publishes", async () => {
  const list = await listed();
  assert.equal(list.length, LIVE.length - 2, "the two river gauges in the reply aren't listed");
  const gdynia = list.find((s) => s.id === "imgw/154180120")!;
  assert.deepEqual(
    [gdynia.name, gdynia.lat, gdynia.lon, gdynia.country_code, gdynia.interval_s],
    ["Gdynia", 54.5178, 18.5553, "PL", 600],
  );
  assert.equal(gdynia.datum, "ZERO");
  assert.deepEqual(gdynia.datums, {}, "the zero's reference surface isn't published");
  assert.equal(gdynia.gauge_zero_m, -4.913);
  assert.deepEqual((gdynia as { reference?: unknown }).reference, {
    id: "gauge zero at -4.913 m",
    since: null,
  });
  const lebsko = list.find((s) => s.id === "imgw/154170330")!;
  assert.equal(lebsko.gauge_zero_m, null);
  assert.equal((lebsko as { reference?: unknown }).reference, null);
});

const without = (id: string) => LIVE.filter((r) => r.id_stacji !== id);
/** Replies that say too little of Gdynia to confirm its zero. */
const UNCONFIRMED: [string, Row[]][] = [
  ["left out", without("154180120")],
  ["at 0, 0", changed("154180120", { lat: "0", lon: "0" })],
  ["with no zero", changed("154180120", { rzedna_zerawodowskazu: null })],
  ["with a zero it can't read", changed("154180120", { rzedna_zerawodowskazu: "-4,913" })],
  ["with a zero past any number", changed("154180120", { rzedna_zerawodowskazu: "9".repeat(310) })],
  ["with a level that has no stamp", changed("154180120", { stan_wody_data_pomiaru: null })],
];

test("a gauge whose zero a reply doesn't confirm keeps its entry, and the other gauges refresh", async () => {
  const before = await listed();
  for (const [what, live] of UNCONFIRMED) {
    serve(live);
    const after = await listed(before);
    const others = (list: Station[]) => list.filter((s) => s.id !== "imgw/154180120");
    assert.deepEqual(others(after), others(before), what);
    const gdynia = after.find((s) => s.id === "imgw/154180120")!;
    assert.deepEqual([gdynia.datum, gdynia.gauge_zero_m], [null, -4.913], what);
  }
  serve([]);
  await assert.rejects(stations(before), /no stations/);
});

test("a reply that doesn't confirm a gauge's zero doesn't stretch its epoch past the last that did", async () => {
  const refresh = async (previous: StoredStation[], live: Row[], now: string) => {
    serve(live);
    return mergeStationList(previous, await stations(previous), {
      now,
      offsets: [0, 0],
      decisions: {},
      archive: "previous",
    });
  };
  const moved = changed("154180120", { rzedna_zerawodowskazu: "-5.080" });
  const gdynia = (list: { stations: StoredStation[] }) =>
    list.stations.find((s) => s.id === "imgw/154180120")!;
  for (const [what, live] of UNCONFIRMED) {
    const january = await refresh([], LIVE, "2027-01-02T00:00:00.000Z");
    const february = await refresh(january.stations, live, "2027-02-02T00:00:00.000Z");
    assert.deepEqual(february.changes, [], what);
    assert.equal((gdynia(february) as { gauge_zero_m?: number }).gauge_zero_m, -4.913, what);
    assert.equal(gdynia(february).datum, "ZERO", what);
    const march = await refresh(february.stations, moved, "2027-03-02T00:00:00.000Z");
    assert.deepEqual(
      gdynia(march).epochs.map((e) => [e.since, e.until]),
      [
        [null, "2027-01-02T00:00:00Z"],
        ["2027-03-02T00:00:00Z", null],
      ],
      what,
    );
  }
});

test("a first list, and so the canary, fails on a reply short of a gauge", async () => {
  for (const live of [
    LIVE.filter((r) => r.id_stacji === "154180120"),
    without("154190050"),
    changed("154180120", { lat: "0", lon: "0" }),
    changed("153180120", { rzedna_zerawodowskazu: null }),
  ]) {
    serve(live);
    await assert.rejects(stations(), /no usable entry for/);
    const day = [new Date("2026-12-24T00:00Z"), new Date("2026-12-24T14:00Z")] as const;
    await assert.rejects(async () => probes.imgw!.run(...day), /no usable entry for/);
  }
});

test("reads the live level in meters at its UTC stamp, once for every station", async () => {
  const list = await listed();
  calls.length = 0;
  const got = await recent(list, new Date("2026-12-24T00:00Z"), new Date("2026-12-24T14:30Z"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.options.fresh, true);
  assert.equal(got.size, list.length);
  assert.deepEqual(got.get("imgw/154180120"), [
    { time: Date.parse("2026-12-24T13:50:00Z"), level: 5.18, flag: Flag.preliminary },
  ]);
  const later = await recent(list, new Date("2026-12-24T14:00Z"), new Date("2026-12-24T14:30Z"));
  assert.deepEqual(later.get("imgw/154180120"), [], "a level from before the span isn't returned");
});

test("a missing live level is a gap, never a level", async () => {
  const list = await listed();
  const span = [new Date("2026-12-24T00:00Z"), new Date("2026-12-24T14:30Z")] as const;
  for (const stan_wody of ["999", "999.0", "-999", null]) {
    serve(changed("154180120", { stan_wody }));
    assert.deepEqual((await recent(list, ...span)).get("imgw/154180120"), []);
  }
  serve(changed("154180120", { stan_wody: null, stan_wody_data_pomiaru: null }));
  assert.deepEqual((await recent(list, ...span)).get("imgw/154180120"), []);
});

test("a live level or stamp it can't read fails that station alone", async () => {
  const list = await listed();
  const span = [new Date("2026-12-24T00:00Z"), new Date("2026-12-24T14:30Z")] as const;
  const unreadable: Row[] = [
    { stan_wody: "" },
    { stan_wody: "5,18 m" },
    { stan_wody_data_pomiaru: "2026-02-30 13:50:00" },
    { stan_wody_data_pomiaru: "2026-12-24T13:50:00+01:00" },
    { stan_wody_data_pomiaru: null },
  ];
  for (const fields of unreadable) {
    serve(changed("154180120", fields));
    const got = await recent(list, ...span);
    assert.ok(got.get("imgw/154180120") instanceof Error, JSON.stringify(fields));
    assert.equal((got.get("imgw/153180120") as unknown[]).length, 1);
  }
  serve(LIVE.filter((r) => r.id_stacji !== "154180120"));
  assert.ok((await recent(list, ...span)).get("imgw/154180120") instanceof Error);
});

test("a moved gauge zero stops the live levels until a refresh opens an epoch", async () => {
  const list = await listed();
  const span = [new Date("2026-12-24T00:00Z"), new Date("2026-12-24T14:30Z")] as const;
  serve(changed("154180120", { rzedna_zerawodowskazu: "-5.080" }));
  const error = (await recent(list, ...span)).get("imgw/154180120");
  assert.ok(error instanceof DatumChanged);
  assert.equal(error.reference, "gauge zero at -5.08 m");
  serve(changed("154180120", { rzedna_zerawodowskazu: null }));
  assert.match(String((await recent(list, ...span)).get("imgw/154180120")), /no gauge zero/);
});

test("reads both layouts of the archive's monthly files", async () => {
  const gdynia = (await listed()).find((s) => s.id === "imgw/154180120")!;
  const old = await imgw.observations!(
    gdynia,
    new Date("2008-01-01T00:00Z"),
    new Date("2008-01-01T00:30Z"),
  );
  assert.deepEqual(old, [
    { time: Date.parse("2008-01-01T00:00Z"), level: 5.368, flag: Flag.preliminary },
    ...old.slice(1),
  ]);
  assert.equal(old.length, 3);
  const point = await imgw.observations!(
    gdynia,
    new Date("2024-06-01T00:00Z"),
    new Date("2024-06-01T00:20Z"),
  );
  assert.deepEqual(
    point.map((o) => new Date(o.time).toISOString().slice(11, 16)),
    ["00:00", "00:10"],
  );
  assert.ok(point.every((o) => o.level > 4 && o.level < 6));
});

test("downloads a month once for every station, and again after a failure", async () => {
  const list = await listed();
  const span = [new Date("2024-06-01T00:00Z"), new Date("2024-06-02T00:00Z")] as const;
  const zips = () => calls.filter((c) => c.url.endsWith(".zip")).length;
  serve(LIVE, { "2024-06": Buffer.from("PK\u0003\u0004 cut short").toString("base64") });
  await assert.rejects(imgw.observations!(list[0]!, ...span));
  serve();
  calls.length = 0;
  await Promise.all(list.map((s) => imgw.observations!(s, ...span)));
  assert.equal(zips(), 1);
});

test("a month the archive should hold fails when it answers that it doesn't", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00Z"));
  const gdynia = (await listed()).find((s) => s.id === "imgw/154180120")!;
  const read = (from: string, to: string) =>
    imgw.observations!(gdynia, new Date(from), new Date(to));
  await assert.rejects(read("2015-06-01", "2015-07-01"), /2015-06/);
  assert.deepEqual(await read("2026-11-01", "2027-01-01"), [], "not yet published");
  calls.length = 0;
  assert.deepEqual(await read("2007-01-01", "2008-01-01"), [], "before the archive starts");
  assert.deepEqual(await read("2027-01-01", "2027-02-01"), [], "not begun");
  assert.equal(calls.length, 0);
  serve(LIVE, { "2026-11": Buffer.from("<html>Service unavailable</html>").toString("base64") });
  forgetMonths();
  await assert.rejects(read("2026-11-01", "2026-12-01"), /2026-11/);
});

test("only a settled month's zip may come from the cache", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00Z"));
  const gdynia = (await listed()).find((s) => s.id === "imgw/154180120")!;
  await imgw.observations!(gdynia, new Date("2024-06-01"), new Date("2024-07-01"));
  await imgw.observations!(gdynia, new Date("2026-11-01"), new Date("2026-12-01"));
  const [old, latest] = calls.filter((c) => c.url.endsWith(".zip"));
  assert.equal(old!.options.fresh, false);
  assert.equal(latest!.options.fresh, true);
});

const parse = async (text: string) => parseRows(new Blob([text]).stream(), "2024-06");
/** Every whole month's file ends with a gauge the store doesn't take. */
const LAST_ROW = "154230040;B00020S;2024-06-30 06:00;98.0\r\n";
const rows = (text: string) => parse(text + LAST_ROW);
const at = (hm: string, level: string, rest = "", id = "154180120") =>
  `${id};B00020S;2024-06-01 ${hm};${level}${rest}\r\n`;

test("leaves out 999, which IMGW gives for a missing or wrong value", async () => {
  const got = await rows(
    at("00:00", "999") + at("00:10", "999.0") + at("00:20", "999,00", ";") + at("00:30", "998"),
  );
  assert.deepEqual(got.get("154180120")!.level, [9980]);
  assert.equal(
    (await rows(at("00:00", "-999.0") + at("00:10", "495.0"))).get("154180120")!.level.length,
    1,
  );
});

test("reads a row after a byte order mark, which one month's file has at each of its parts", async () => {
  const got = await rows(`\uFEFF${at("00:00", "495.0")}\uFEFF${at("00:10", "496.0")}`);
  assert.deepEqual(got.get("154180120")!.level, [4950, 4960]);
});

test("a row it can't read fails the month", async () => {
  const good = at("00:00", "495.0");
  for (const bad of [
    at("00:10", ""),
    at("00:10", "abc"),
    at("00:10", "495.0", ";S"),
    at("24:10", "495.0"),
    "154180120;B00020S;2024-06-31 00:10;495.0\r\n",
    "154180120;B00020S;2024-07-01 00:00;495.0\r\n",
    "154180120;B00050S;2024-06-01 00:10;495.0\r\n",
    "154180120;B00020S;2024-06-01 00:1",
    ` ${at("00:10", "495.0")}`,
  ])
    await assert.rejects(rows(good + bad), /2024-06/, bad);
});

test("a file with no level rows fails rather than read as a month with no data", async () => {
  await assert.rejects(parse(""), /2024-06/);
  await assert.rejects(parse("<html></html>"), /2024-06/);
  await assert.rejects(parse("154180120,B00020S,2024-06-01 00:00,495.0\r\n"), /2024-06/);
  assert.equal((await rows(at("00:00", "80.0", "", "149180010"))).size, 0, "no scoped station");
});

test("a month's file that stops early fails rather than replace the stored month", async () => {
  const start = at("00:00", "495.0") + at("00:10", "496.0");
  const other = (day: string, id = "154230040") => `${id};B00020S;2024-06-${day} 06:00;98.0\r\n`;
  const early = /2024-06: the file stops/;
  // Rows run by gauge and then time, so a file cut short ends within a gauge.
  await assert.rejects(parse(other("30") + start), early, "cut within a gauge the store takes");
  await assert.rejects(parse(start + other("29")), early, "issued before the month ended");
  const whole = await parse(other("30", "149180010") + start + other("04"));
  assert.equal(whole.get("154180120")!.time.length, 2, "another gauge can stop during the month");
  for (const cut of ["154230040;B00020S;2024-06-30 0", "154230040;B00020S;2024-06-30 06:00;9"])
    await assert.rejects(parse(other("30", "149180010") + start + cut), /2024-06/, "cut in a row");
});

test("any gauge's row it can't read, blank line or split block fails the month", async () => {
  const good = at("00:00", "495.0");
  const river = (hm: string) => at(hm, "80.0", "", "149180010");
  for (const text of [
    good + at("00:10", "", "", "149180010"),
    `${good}\r\n`,
    `${good}\r\n${at("00:10", "495.0")}`,
    good + river("00:00") + at("00:10", "495.0"),
    river("00:00") + good + river("00:10"),
    good + at("00:10", "9".repeat(310)),
  ])
    await assert.rejects(rows(text), /2024-06/, JSON.stringify(text.slice(0, 120)));
});

test("keeps a cached month only where it reads whole", async () => {
  const gdynia = (await listed()).find((s) => s.id === "imgw/154180120")!;
  await imgw.observations!(gdynia, new Date("2024-06-01"), new Date("2024-07-01"));
  const keep = calls.at(-1)!.options.keep!;
  assert.equal(await keep(ZIPS["2024-06"]!), true);
  assert.equal(await keep(Buffer.from("PK\u0003\u0004 cut short").toString("base64")), false);
  const damaged = Buffer.from(ZIPS["2024-06"]!, "base64");
  damaged[60]! ^= 1;
  assert.equal(await keep(damaged.toString("base64")), false);
  assert.equal(await keep(NOT_FOUND), false);
});

test("Monthly reads every gauge again, a stopped one included", () => {
  assert.deepEqual(imgw.schedule?.lists?.(new Date("2027-03-02T00:00Z")), [
    ["all", "2026", "2027-02-01", "--refetch", "--with-inactive"],
  ]);
});

test("credits IMGW with its source line and then its notice that the data is processed", async () => {
  const record = JSON.parse(
    await readFile(new URL("../src/sources/imgw/rights.jsonld", import.meta.url), "utf8"),
  ) as { permission: { action: string; duty?: { text: string }[] }[] };
  const duties = record.permission.find((p) => p.action === "deliverApi")!.duty!;
  assert.equal(imgw.metadata.attribution, `${duties.map((d) => d.text).join(". ")}.`);
});

test("a gauge is active by its latest real level, and keeps its status where it has none", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T14:00:00Z"));
  const status = async (fields: Row, previous: Station[] = []) => {
    serve(changed("154180120", fields));
    const gdynia = (await stations(previous)).find((s) => s.id === "imgw/154180120")!;
    return [gdynia.status, gdynia.live];
  };
  assert.deepEqual(await status({}), ["active", true]);
  const stopped = { stan_wody_data_pomiaru: "2025-12-20 10:00:00" };
  assert.deepEqual(await status(stopped), ["inactive", false]);
  serve();
  const before = await listed();
  // A stamp with no level beside it isn't a reading.
  assert.deepEqual(await status({ stan_wody: null }, before), ["active", true]);
  assert.deepEqual(await status({ stan_wody: "999" }), ["inactive", false]);
});

test("a time given twice is read once, and fails the month where the levels differ", async () => {
  const twice = await rows(at("00:00", "495.0") + at("00:00", "495,00", ";"));
  assert.deepEqual(twice.get("154180120")!.level, [4950]);
  await assert.rejects(rows(at("00:00", "495.0") + at("00:00", "496.0")), /2024-06/);
});
