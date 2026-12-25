import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test, type TestContext } from "node:test";
import { fetchText, setTransport } from "../src/http.ts";
import { Flag, type Observation } from "../src/schema.ts";
import { readMonth } from "../src/sources/socib/month.ts";
import { observed, readRelease, whole, type Layout } from "../src/sources/socib/release.ts";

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
  assert.throws(() => whole(lost), /10 flags/);
  const shifted = { ...series, time: series.time.map((t) => t + 1234) };
  assert.throws(() => whole(shifted), /whole minute/);
  const back = { ...series, time: series.time.with(3, series.time[2]!) };
  assert.throws(() => whole(back), /order/);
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

/** `file` with each double of `values`, a time in seconds or a level, written over by its new one. */
function rewritten(file: Buffer, values: [from: number, to: number][]): Buffer {
  const out = Buffer.from(file);
  for (const [from, to] of values) {
    const was = Buffer.alloc(8);
    was.writeDoubleBE(from);
    const at = file.indexOf(was);
    assert.ok(at > 0 && file.indexOf(was, at + 1) < 0);
    out.writeDoubleBE(to, at);
  }
  return out;
}

test("a monthly SOCIB file with one bad time is refused, whatever reading is beside it", () => {
  const file = read("socib-pollensa-2012-03.nc");
  const month = readMonth(file);
  const levels = observed(month).map((o) => o.time);
  const gap = month.time.findIndex((t, i) => i > 0 && !levels.includes(t));
  assert.ok(gap > 0);
  for (const at of [gap, month.time.length - 1]) {
    const [before, time] = [month.time[at - 1]! / 1000, month.time[at]! / 1000];
    for (const bad of [NaN, Infinity, before, time + 1])
      assert.throws(() => readMonth(rewritten(file, [[time, bad]])), /whole minute|order/);
  }
});

test("a monthly SOCIB file cut short, on another epoch or without its flags is refused", () => {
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

const SEA = "https://thredds.socib.es/thredds/catalog/mooring/sea_level";
const TIDE = "https://thredds.socib.es/thredds/catalog/mooring/tide_gauge";

/** `run`'s warnings. */
async function warnings(t: TestContext, run: () => Promise<unknown>): Promise<string> {
  const warn = t.mock.method(console, "warn", () => {});
  await run();
  warn.mock.restore();
  return warn.mock.calls.map((c) => c.arguments.join(" ")).join("\n");
}

test("a newer SOCIB release, a new gauge directory or a missing one is reported", async () => {
  const reviews = async (replies: Record<string, string>) =>
    (await (await adapter(replies)).source.stations()).flatMap((s) => s.review ?? []).join();
  assert.match(
    await reviews({ [DATACITE]: catalogs[DATACITE]!.replace("zenodo.19466980", "zenodo.2") }),
    /zenodo\.2\b/,
  );
  for (const [parent, gauge] of [
    [SEA, "station_sarapita"],
    [TIDE, "station_santantoni-scb_wlog001"],
  ]) {
    const url = `${parent}/catalog.xml`;
    const found = await reviews({
      [url]: catalogs[url]!.replaceAll(`name="${gauge}"`, 'name="station_ciutadella"'),
    });
    assert.match(found, /new directory \w+\/station_ciutadella/);
    assert.match(found, new RegExp(`no longer lists \\w+/${gauge}`));
  }
});

test("a SOCIB watch that can't be read is a warning in the list refresh and an error to the canary", async (t) => {
  const { news } = await import("../src/sources/socib/index.ts");
  for (const [url, reply] of [
    [DATACITE, "<html>maintenance</html>"],
    [DATACITE, "{}"],
    [`${SEA}/catalog.xml`, "<html>maintenance</html>"],
    [`${TIDE}/catalog.xml`, "<html>maintenance</html>"],
  ] as const) {
    const { source } = await adapter({ [url]: reply });
    const said = await warnings(t, async () => {
      const stations = await source.stations();
      assert.equal(stations.length, 6);
      assert.ok(stations.every((s) => s.review === undefined));
    });
    assert.match(said, /weren't all checked/);
    await adapter({ [url]: reply });
    await assert.rejects(
      news((error) => {
        throw error;
      }),
    );
  }
});

test("a SOCIB gauge isn't inactive by a date that can't be read or a list with no files", async () => {
  const url = `${SEA}/station_andratx-scb_vrs20002/L1/catalog.xml`;
  const list = catalogs[url]!;
  const stations = async (reply: string) => (await adapter({ [url]: reply })).source.stations();
  for (const date of ["unknown", "2026-02-31T00:00:00.000Z", ""])
    await assert.rejects(
      stations(list.replace(/(<date type="modified">)[^<]+/, `$1${date}`)),
      /can't read/,
    );
  await assert.rejects(
    stations(list.replace(/<dataset [^>]*urlPath[^]*?<\/dataset>/g, "")),
    /no files/,
  );
});

test("the scheduled SOCIB backfill reads silent gauges again too", async () => {
  const { source } = await adapter();
  assert.deepEqual(source.schedule!.lists!(new Date("2027-03-02Z")), [
    ["all", "2026", "2027-04-01", "--refetch", "--with-inactive"],
  ]);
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

test("a SOCIB list is refused where an entry lacks its date, and read whatever its attributes' order", async () => {
  const url = `${SEA}/station_portocristo/L1/2025/catalog.xml`;
  const load = async (list: string) => {
    const { source, asked } = await adapter({
      [url]: list,
    });
    const station = { ...(await source.stations())[3]!, datum: "geoid" };
    asked.length = 0;
    await source.observations!(station, new Date("2025-04-01Z"), new Date("2025-05-01Z")).catch(
      (error: Error) => {
        if (!/Not recorded/.test(error.message)) throw error;
      },
    );
    return asked.filter((a) => a.includes("fileServer"));
  };
  const list = catalogs[url]!;
  await assert.rejects(load(list.replace(/<date type="modified">[^<]+<\/date>/, "")), /can't read/);
  await assert.rejects(load(list.replace(/ urlPath="[^"]+"/, "")), /can't read/);
  await assert.rejects(load(list.replaceAll("L1_2025-10.nc", "L1_2025-13.nc")), /2025-13/);
  await assert.rejects(load(list.replaceAll("L1_2025-10.nc", "L1_2025-00.nc")), /2025-00/);
  const asked = await load(list);
  assert.equal(asked.length, 1);
  assert.deepEqual(await load(list.replace(/( urlPath="[^"]+")/g, '$1 harvest="true"')), asked);
});

test("a SOCIB file that holds another month's times is refused", async () => {
  const { source } = await adapter();
  const station = { ...(await source.stations())[3]!, datum: "geoid" };
  const file = read("socib-portocristo-2026-08.nc").toString("base64");
  const kept: (boolean | undefined)[] = [];
  setTransport(async (url, options) => {
    if (url.includes("/catalog/")) return catalogs[url]!;
    kept.push(await options.keep?.(file));
    return file;
  });
  const load = (from: string, to: string) =>
    source.observations!(station, new Date(from), new Date(to));
  assert.equal((await load("2026-08-01Z", "2026-09-01Z")).length, 19);
  await assert.rejects(load("2026-09-01Z", "2026-10-01Z"), /2026-09\.nc holds times from 2026-08/);
  assert.deepEqual(kept, [true, false]);
});

test("where two SOCIB deployments share a minute, the one that runs later stands in either order", async () => {
  const url = `${SEA}/station_portocristo/L1/2025/catalog.xml`;
  const { source } = await adapter();
  const station = { ...(await source.stations())[3]!, datum: "geoid" };
  const base = read("socib-portocristo-2026-08.nc");
  const month = readMonth(base);
  const times = [...month.time].map((t) => t / 1000);
  const shift = Date.UTC(2025, 3, 1) / 1000 - Date.UTC(2026, 7, 1) / 1000;
  const april = (extra: number, levels: [number, number][] = []) =>
    rewritten(base, [
      ...times.map((t, i): [number, number] => [t, t + shift + (i === 18 ? extra : 0)]),
      ...levels,
    ]);
  const [ended, went] = [april(0), april(60, [[month.level[1]!, 0.5]])];
  const load = async (old: Buffer, next: Buffer, list = catalogs[url]!) => {
    const { source } = await adapter({ [url]: list });
    setTransport(async (asked) =>
      asked.includes("/catalog/")
        ? asked === url
          ? list
          : catalogs[asked]!
        : (asked.includes("dep20220217") ? old : next).toString("base64"),
    );
    return source.observations!(station, new Date("2025-04-01Z"), new Date("2025-05-01Z"));
  };
  const rows = await load(ended, went);
  assert.deepEqual([rows.length, rows[1]!.level], [20, 0.5]);
  assert.deepEqual(await load(went, ended), rows);
  const touched = catalogs[url]!.replace("2025-04-22T09:11:08.690Z", "2026-12-01T00:00:00.000Z");
  assert.deepEqual(await load(ended, went, touched), rows);
  assert.equal((await load(ended, ended)).length, 19);
  await assert.rejects(load(ended, april(0, [[month.level[1]!, 0.5]])), /differ at 2025-04/);
});

test("the SOCIB file with no sea level is passed over, and read once it has one", async () => {
  const { source } = await adapter();
  const file = read("socib-pollensa-2012-03.nc");
  const shift = (Date.UTC(2022, 5, 1) - Date.UTC(2012, 2, 1)) / 1000;
  const corrected = rewritten(
    file,
    [...readMonth(file).time].map((t) => [t / 1000, t / 1000 + shift]),
  );
  const bare = Buffer.from(corrected.toString("latin1").replaceAll("SLEV", "XLEV"), "latin1");
  const url = `${SEA}/station_pollensa/L1/2022/catalog.xml`;
  const listed = catalogs[`${SEA}/station_sarapita/L1/2025/catalog.xml`]!;
  const first = /<dataset [^>]*urlPath[^]*?<\/dataset>\s*/.exec(listed)![0];
  const months = (...names: string[]) =>
    listed.replace(
      /(<\/metadata>\s*)[^]*(<\/dataset>\s*<\/catalog>)/,
      (_, a: string, b: string) =>
        a +
        names
          .map((n) =>
            first
              .replaceAll("sarapita/L1/2025", "pollensa/L1/2022")
              .replaceAll("dep20110505_station-sarapita_L1_2025-12", n),
          )
          .join("") +
        b,
    );
  const load = (list: string, reply: Buffer) => {
    setTransport(async (asked) =>
      asked === url
        ? list
        : asked.endsWith("/2022/catalog.xml")
          ? months()
          : asked.includes("/catalog/")
            ? catalogs[asked]!
            : reply.toString("base64"),
    );
    const station = { source_id: "Station_Pollensa", datum: "geoid" } as Parameters<
      NonNullable<typeof source.observations>
    >[0];
    return source.observations!(station, new Date("2022-01-01Z"), new Date("2023-01-01Z"));
  };
  const june = months("dep20110701_station-pollensa_L1_2022-06");
  assert.equal((await load(june, bare)).length, 0);
  await adapter();
  assert.equal((await load(june, corrected)).length, 7);
  await adapter();
  await assert.rejects(load(months("dep20110701_station-pollensa_L1_2022-05"), bare), /no SLEV/);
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

test("a SOCIB month wrong in another way than its length is asked for once", async () => {
  const { source } = await adapter();
  let asked = 0;
  setTransport(async (url) => {
    if (url.includes("/catalog/")) return catalogs[url]!;
    asked++;
    return Buffer.from("<html>maintenance</html>").toString("base64");
  });
  const station = { source_id: "Station_SaRapita", datum: "geoid" } as Parameters<
    NonNullable<typeof source.observations>
  >[0];
  await assert.rejects(
    source.observations!(station, new Date("2025-12-20Z"), new Date("2026-01-01Z")),
    /classic/,
  );
  assert.equal(asked, 1);
});

test("a SOCIB month cut short isn't cached", async () => {
  const { source } = await adapter();
  const kept: (boolean | undefined)[] = [];
  setTransport(async (url, options) => {
    if (url.includes("/catalog/")) return catalogs[url]!;
    const file = read("socib-sarapita-2025-12.nc");
    for (const f of [file, file.subarray(0, -56)])
      kept.push(await options.keep?.(f.toString("base64")));
    return file.toString("base64");
  });
  const station = { source_id: "Station_SaRapita", datum: "geoid" } as Parameters<
    NonNullable<typeof source.observations>
  >[0];
  await source.observations!(station, new Date("2025-12-20Z"), new Date("2026-01-01Z"));
  assert.deepEqual(kept, [true, false]);
});

test("the SOCIB canary fails with no usable recent level or one that isn't a number", async () => {
  const { sound } = await import("../src/sources/socib/canary.ts");
  const newest = [{ time: NOW, level: 0.1, flag: Flag.good }];
  assert.equal(sound(newest), newest);
  assert.throws(() => sound([]), /empty/);
  assert.throws(() => sound([{ ...newest[0]!, flag: Flag.bad }]), /empty/);
  assert.throws(() => sound([...newest, { ...newest[0]!, level: NaN }]), /number/);
});
