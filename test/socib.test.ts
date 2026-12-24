import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag, type Observation } from "../src/schema.ts";
import { readMonth } from "../src/sources/socib/month.ts";
import { observed, readRelease, type Layout } from "../src/sources/socib/release.ts";

const read = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url));

/** Rows of the Sa Ràpita release, stored as the release stores them. */
const release = read("socib-release-sarapita.nc");
const layout: Layout = {
  rows: 24,
  TIME: [
    [2048, 90],
    [2138, 102],
  ],
  SLEV: [
    [2240, 99],
    [2339, 111],
  ],
  SLEV_QC: [[2450, 17]],
};

const shown = (rows: Observation[]) =>
  rows.map(({ time, level, flag }) => [new Date(time).toISOString().slice(0, 16), level, flag]);

test("the SOCIB release's days since 1950 read as UTC minutes, in metres, with its flags", () => {
  const rows = observed(readRelease(release, layout));
  assert.deepEqual(shown(rows).slice(0, 7), [
    ["2015-07-10T05:11", -1.5702, Flag.bad],
    ["2015-07-10T05:12", -1.5731, Flag.bad],
    ["2015-07-10T05:13", -1.5752, Flag.bad],
    ["2015-07-10T23:57", -1.5482, Flag.bad],
    ["2015-07-10T23:58", -1.5478, Flag.bad],
    ["2015-07-10T23:59", -1.5506, Flag.bad],
    ["2015-11-12T12:37", -0.155, Flag.good],
  ]);
  assert.deepEqual(shown(rows).at(-1), ["2025-12-11T11:39", 0.054, Flag.good]);
  assert.ok(rows.every(({ time }) => time % 60_000 === 0));
});

test("the SOCIB release's fill values are gaps, though it flags them good", () => {
  const series = readRelease(release, layout);
  assert.equal(series.time.length, 24);
  assert.equal(observed(series).length, 18);
  assert.equal(series.qc[0], 1);
});

test("the SOCIB release is refused when a flag, a time or a size isn't what it holds", () => {
  const series = readRelease(release, layout);
  const flagged = { ...series, qc: series.qc.with(5, 8) };
  assert.throws(() => observed(flagged), /flag 8/);
  const lost = { ...series, qc: series.qc.subarray(0, 10) };
  assert.throws(() => observed(lost), /10 flags/);
  const shifted = { ...series, time: series.time.map((t) => t + 1234) };
  assert.throws(() => observed(shifted), /whole minute/);
  const back = { ...series, time: series.time.with(3, series.time[2]!) };
  assert.throws(() => observed(back), /order/);
  assert.throws(() => readRelease(release, { ...layout, rows: 60 }), /rows/);
});

test("SOCIB's monthly netCDF-3 files read as UTC minutes, in metres, with its flags", () => {
  const month = readMonth(read("socib-portocristo-2026-08.nc"));
  assert.deepEqual([month.lat, month.lon], [39.53918, 3.33509]);
  const rows = shown(observed(month));
  assert.equal(rows.length, 19);
  assert.deepEqual(rows.slice(0, 3), [
    ["2026-08-04T00:42", 2.4825, Flag.bad],
    ["2026-08-04T00:43", 1.8114, Flag.good],
    ["2026-08-04T00:44", 1.7265, Flag.bad],
  ]);
  assert.deepEqual(rows.at(-1), ["2026-08-27T18:04", 42.6142, Flag.bad]);
});

test("a monthly SOCIB file whose times are a fixed dimension reads too", () => {
  const file = read("socib-pollensa-2012-03.nc");
  assert.deepEqual(shown(observed(readMonth(file))), [
    ["2012-03-12T00:00", -0.2716, Flag.good],
    ["2012-03-12T00:01", -0.268, Flag.good],
    ["2012-03-12T00:02", -0.2676, Flag.good],
    ["2012-03-12T00:03", -0.2694, Flag.good],
    ["2012-03-19T05:01", -0.0531, Flag.good],
    ["2012-03-19T05:02", 286.0278, Flag.bad],
    ["2012-03-19T05:03", -0.0518, Flag.good],
  ]);
  assert.throws(() => readMonth(file.subarray(0, -8)), /bytes/);
});

test("a monthly SOCIB file cut short,on another epoch or without its flags is refused", () => {
  const file = read("socib-portocristo-2026-08.nc");
  const renamed = (from: string, to: string) =>
    Buffer.from(file.toString("latin1").replaceAll(from, to), "latin1");
  assert.throws(() => readMonth(file.subarray(0, -8)), /bytes/);
  const fewer = Buffer.from(file);
  fewer.writeInt32BE(file.readInt32BE(4) - 1, 4);
  assert.throws(() => readMonth(fewer), /bytes/);
  assert.throws(() => readMonth(renamed("seconds since 1970", "seconds since 1950")), /no time/);
  assert.throws(() => readMonth(renamed("QC_SLEV\0", "XX_SLEV\0")), /no QC_SLEV/);
  assert.throws(() => readMonth(renamed("CDF\x01", "CDF\x02")), /classic/);
});

const catalogs = JSON.parse(read("socib-catalogs.json").toString()) as Record<string, string>;
const DATACITE = "https://api.datacite.org/dois/10.5281/zenodo.18222330";

/** The adapter over recorded replies, with `replies` in place of some, and the URLs it asked for. */
async function adapter(replies: Record<string, string | Buffer> = {}) {
  const { pacing, releases, resetReplies, source } = await import("../src/sources/socib/index.ts");
  pacing.requestMs = 0;
  pacing.rewriteMs = 0;
  releases.Station_SaRapita = {
    file: "sarapita_SLEV_final_v2.nc",
    sha256: "66ab01e8149e6cbc79889f8d7c0c0b09c6831e19cde9f68ae066063dac301eed",
    until: "2025-12-11T11:39:00Z",
    layout,
  };
  resetReplies();
  const asked: string[] = [];
  setTransport(async (url, options) => {
    asked.push(url);
    const path = url.split(/[#?]/)[0]!;
    const reply =
      replies[path] ??
      catalogs[path] ??
      (path.includes("zenodo.org") ? release : undefined) ??
      (path.endsWith("station-sarapita_L1_2025-12.nc")
        ? read("socib-sarapita-2025-12.nc")
        : undefined);
    if (reply === undefined) throw new Error(`Not recorded: ${url}`);
    return Buffer.from(reply).toString(options.base64 ? "base64" : "utf8");
  });
  return { source, asked };
}
after(() => setTransport(fetchText));

const NOW = Date.parse("2026-12-24T15:00Z");

test("the SOCIB list holds the six gauges, active where SOCIB still updates their files", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const { source } = await adapter();
  const stations = await source.stations();
  assert.deepEqual(
    stations.map((s) => [s.id, s.name, s.status, s.datum, s.live]),
    [
      ["socib/Station_Andratx", "Andratx", "active", "geoid", false],
      ["socib/Station_ColoniaSantPere", "Colonia Sant Pere", "inactive", "geoid", false],
      ["socib/Station_Pollensa", "Pollensa", "inactive", "geoid", false],
      ["socib/Station_PortoCristo", "Porto Cristo", "active", "geoid", false],
      ["socib/Station_SantAntoni", "Sant Antoni", "active", "geoid", false],
      ["socib/Station_SaRapita", "Sa Rapita", "active", "geoid", false],
    ],
  );
  assert.ok(stations.every((s) => s.reference === undefined && !Object.keys(s.datums).length));
  assert.ok(stations.every((s) => s.review === undefined));
  assert.ok(stations.every((s) => s.commercial_use && /SOCIB/.test(s.attribution)));
});

test("a newer SOCIB release, a new gauge directory or a missing one is reported", async () => {
  const sea = "https://thredds.socib.es/thredds/catalog/mooring/sea_level/catalog.xml";
  const reviews = async (replies: Record<string, string>) =>
    (await (await adapter(replies)).source.stations()).flatMap((s) => s.review ?? []);
  assert.match(
    (
      await reviews({ [DATACITE]: catalogs[DATACITE]!.replace("zenodo.19466980", "zenodo.2") })
    ).join(),
    /zenodo\.2\b/,
  );
  assert.match(
    (
      await reviews({
        [sea]: catalogs[sea]!.replaceAll('name="station_sarapita"', 'name="station_ciutadella"'),
      })
    ).join(),
    /station_ciutadella.*station_sarapita/,
  );
  await assert.rejects(reviews({ [sea]: "<html>maintenance</html>" }), /catalog/);
});

test("the SOCIB release stands through its last reading, and the monthly files follow it", async () => {
  const { source, asked } = await adapter();
  const station = { ...(await source.stations())[5]!, datum: "geoid" };
  asked.length = 0;
  const rows = await source.observations!(
    station,
    new Date("2025-12-11T11:38Z"),
    new Date("2025-12-31T23:59Z"),
  );
  // The monthly file gives 0.0538 m for the release's last minute.
  assert.deepEqual(shown(rows), [
    ["2025-12-11T11:38", 0.0567, Flag.good],
    ["2025-12-11T11:39", 0.054, Flag.good],
    ["2025-12-11T11:40", 0.0476, Flag.good],
    ["2025-12-11T11:41", 0.0426, Flag.good],
    ["2025-12-31T23:58", -0.0926, Flag.good],
  ]);
  assert.equal(asked.filter((url) => url.includes("fileServer")).length, 1);
  asked.length = 0;
  await source.observations!(station, new Date("2015-01-01Z"), new Date("2016-01-01Z"));
  assert.deepEqual(asked, []);
  await assert.rejects(
    source.observations!({ ...station, datum: "ZERO" }, new Date(0), new Date()),
    /geoid/,
  );
});

test("a SOCIB release that isn't the one checked is refused", async () => {
  const { source } = await adapter({
    "https://zenodo.org/records/19466980/files/sarapita_SLEV_final_v2.nc": Buffer.from("other"),
  });
  const station = { ...(await source.stations())[5]!, datum: "geoid" };
  await assert.rejects(
    source.observations!(station, new Date("2015-01-01Z"), new Date("2016-01-01Z")),
    /SHA-256/,
  );
});

test("a SOCIB month whose gauge has moved is refused, and so is a year with an unreadable list", async () => {
  const base = "https://thredds.socib.es/thredds";
  const list = `${base}/catalog/mooring/sea_level/station_sarapita/L1/2025/catalog.xml`;
  const file = `${base}/fileServer/mooring/sea_level/station_sarapita/L1/2025/dep20110505_station-sarapita_L1_2025-12.nc`;
  const load = async (replies: Record<string, string | Buffer>) => {
    const { source } = await adapter(replies);
    const station = { ...(await source.stations())[5]!, datum: "geoid" };
    return source.observations!(station, new Date("2025-12-20Z"), new Date("2026-01-01Z"));
  };
  await assert.rejects(load({ [file]: read("socib-portocristo-2026-08.nc") }), /39\.53918/);
  await assert.rejects(load({ [list]: "" }), /catalog/);
  await assert.rejects(load({ [list]: catalogs[list]!.slice(0, -200) }), /catalog/);
  await assert.rejects(
    load({ [file]: read("socib-sarapita-2025-12.nc").subarray(0, -56) }),
    /bytes/,
  );
});

test("a SOCIB month caught while SOCIB rewrites it is asked for again", async () => {
  const { source } = await adapter();
  let asked = 0;
  setTransport(async (url) => {
    if (url.includes("/catalog/")) return catalogs[url]!;
    const file = read("socib-sarapita-2025-12.nc");
    return (asked++ ? file : file.subarray(0, -56)).toString("base64");
  });
  const station = { source_id: "Station_SaRapita", datum: "geoid" } as Parameters<
    NonNullable<typeof source.observations>
  >[0];
  const rows = await source.observations!(
    station,
    new Date("2025-12-20Z"),
    new Date("2026-01-01Z"),
  );
  assert.deepEqual([asked, rows.length], [2, 2]);
});

test("a SOCIB month cut short isn't cached", async () => {
  const { source } = await adapter();
  const kept: (boolean | undefined)[] = [];
  setTransport(async (url, options) => {
    if (url.includes("/catalog/")) return catalogs[url]!;
    const file = read("socib-sarapita-2025-12.nc");
    kept.push(...[file, file.subarray(0, -56)].map((f) => options.keep?.(f.toString("base64"))));
    return file.toString("base64");
  });
  const station = { source_id: "Station_SaRapita", datum: "geoid" } as Parameters<
    NonNullable<typeof source.observations>
  >[0];
  await source.observations!(station, new Date("2025-12-20Z"), new Date("2026-01-01Z"));
  assert.deepEqual(kept, [true, false]);
});

test("the SOCIB canary fails with no usable recent level, one that isn't a number, or a release that reads otherwise", async () => {
  const { sound } = await import("../src/sources/socib/canary.ts");
  const newest = [{ time: NOW, level: 0.1, flag: Flag.good }];
  const release = [{ time: Date.UTC(2020, 0, 1), level: -0.123, flag: Flag.good }];
  assert.equal(sound(newest, release), newest);
  assert.throws(() => sound([], release), /empty/);
  assert.throws(() => sound([{ ...newest[0]!, flag: Flag.bad }], release), /empty/);
  assert.throws(() => sound([...newest, { ...newest[0]!, level: NaN }], release), /number/);
  assert.throws(() => sound(newest, []), /release/);
  assert.throws(() => sound(newest, [{ ...release[0]!, level: NaN }]), /release/);
});
