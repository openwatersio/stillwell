import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { DatumChanged } from "../src/epochs.ts";
import { Blocked, fetchText, HttpError, setTransport, type RequestOptions } from "../src/http.ts";
import { Flag, type ListedStation, type Station } from "../src/schema.ts";
import * as sepa from "../src/sources/sepa/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

/** SEPA's 15-minute tidal series, every one it lists, and all 20 series it lists at Kirkwall. */
const SERIES = JSON.parse(fixture("sepa-series.json")) as string[][];
const KIRKWALL_SERIES = JSON.parse(fixture("sepa-kirkwall-series.json")) as string[][];
/** Two hours of Kirkwall and Stromness, 1 December 2026. */
const VALUES = JSON.parse(fixture("sepa-values.json")) as Reply[];

interface Reply {
  ts_id: string;
  station_no: string;
  rows: string;
  data: [string, number | null, number][];
  [field: string]: unknown;
}

/** `reply` with the daily means SEPA sends beside it, on the days that start at 09:00 UTC on each of `days`. */
const withDays = (reply: object, days: string[] = []) => [
  reply,
  {
    ...VALUES[0],
    ts_id: "61107010",
    ts_shortname: "HDay.Mean",
    ts_spacing: "P1D",
    rows: `${days.length}`,
    data: days.map((day) => [`${day}T09:00:00.000Z`, 1, 50]),
  },
];

let requests: { url: URL; options: RequestOptions }[] = [];

/** Answers the series list with `series` and a request for values with `values`, or its text. */
function serve(series: unknown, values: unknown = VALUES): void {
  requests = [];
  setTransport(async (url, options) => {
    requests.push({ url: new URL(url), options });
    const answer = url.includes("getTimeseriesList") ? series : values;
    if (answer instanceof Error) throw answer;
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  });
}

const asked = (name: string) => requests.map(({ url }) => url.searchParams.get(name));

/** The series list with the station's row changed. */
function changed(station: string, fields: Record<string, string>): string[][] {
  const [header, ...rows] = SERIES;
  return [
    header!,
    ...rows.map((row) =>
      row[0] === station ? row.map((v, i) => fields[header![i]!] ?? v) : [...row],
    ),
  ];
}

async function listed(id: string, series: unknown = SERIES): Promise<Station> {
  serve(series);
  const station = (await sepa.source.stations()).find((s) => s.id === id);
  assert.ok(station, id);
  requests = [];
  return station as Station;
}

const from = new Date("2026-12-01T00:00:00Z");
const to = new Date("2026-12-01T02:00:00Z");

afterEach(() => setTransport(fetchText));

describe("sepa stations", () => {
  it("lists every gauge with a 15-minute tidal series, Tide Gauge in its name or not", async () => {
    serve(SERIES);
    const stations = await sepa.source.stations();
    assert.deepEqual(
      stations.map((s) => `${s.source_id} ${s.name}`),
      [
        "116009 Buckie",
        "116037 Tarbert",
        "133137 Girvan",
        "133138 Renfrew",
        "133139 Rothesay",
        "14914 Newport",
        "234184 Clachnaharry",
        "234187 Corpach",
        "336675 Arbroath",
        "341339 Musselburgh",
        "363624 Gourock",
        "490749 Oban",
        "492364 Cromarty",
        "494728 Kingairloch",
        "503411 Kingston",
        "506171 Kirkcudbright Bay",
        "511674 Eriskay",
        "511675 Berneray",
        "525180 Eyemouth",
        "536544 Stromness",
        "536545 Kirkwall",
        "557485 Stranraer",
      ],
    );
    const gourock = stations.find((s) => s.id === "sepa/363624") as sepa.SepaStation;
    assert.equal(gourock.ts_id, "59507010");
    assert.equal(gourock.series_from, "2014-09-12T10:45:00.000Z");
    assert.equal(gourock.datum, "GZ");
    assert.equal(gourock.interval_s, 900);
    assert.deepEqual([gourock.lat, gourock.lon], [55.96030471, -4.814267835]);
    assert.equal(gourock.license, "OGL-UK-3.0");
    assert.match(gourock.attribution, /SEPA/);
  });

  it("identifies itself in the Referer header, as SEPA asks of a caller without a key", async () => {
    serve(SERIES);
    await sepa.source.stations();
    assert.deepEqual(requests[0]!.options.headers, {
      referer: "https://github.com/openwatersio/stillwell",
    });
    assert.equal(requests[0]!.options.fresh, true);
  });

  it("retires a gauge whose series ended over a year ago", async () => {
    serve(SERIES);
    const stations = await sepa.source.stations();
    assert.deepEqual(
      stations.filter((s) => s.status === "inactive" || !s.live).map((s) => s.id),
      ["sepa/363624"],
    );
  });

  it("picks the 15-minute series among a gauge's others, in any order", async () => {
    const [header, ...rows] = KIRKWALL_SERIES;
    assert.equal(rows.length, 20);
    for (const order of [rows, rows.toReversed()]) {
      const station = (await listed("sepa/536545", [header, ...order])) as sepa.SepaStation;
      assert.equal(station.ts_id, "61102010");
    }
  });

  it("leaves out a gauge with no 15-minute series, and refuses a list with none", async () => {
    const [header, ...rows] = KIRKWALL_SERIES;
    const others = rows.filter((r) => !r.includes("15m.Cmd"));
    serve([...SERIES.filter((r) => r[0] !== "536545"), ...others]);
    const stations = await sepa.source.stations();
    assert.equal(stations.length, 21);
    serve([header, ...others]);
    await assert.rejects(sepa.source.stations(), /no 15-minute tidal series/);
  });

  it("refuses two 15-minute series at one gauge", async () => {
    const kirkwall = SERIES.find((r) => r[0] === "536545")!;
    serve([...SERIES, kirkwall.map((v) => (v === "61102010" ? "61102011" : v))]);
    await assert.rejects(sepa.source.stations(), /two 15-minute tidal series.*536545/i);
  });

  it("refuses a series in another unit or at another spacing", async () => {
    serve(changed("536545", { ts_unitsymbol: "mm" }));
    await assert.rejects(sepa.source.stations(), /536545.*mm/);
    serve(changed("536545", { ts_spacing: "PT5M" }));
    await assert.rejects(sepa.source.stations(), /536545.*PT5M/);
  });

  it("refuses a list missing a field it needs", async () => {
    serve(SERIES.map((r) => r.filter((_, i) => SERIES[0]![i] !== "station_gauge_datum")));
    await assert.rejects(sepa.source.stations(), /station_gauge_datum/);
  });

  it("refuses a gauge with no position", async () => {
    serve(changed("536545", { station_latitude: "" }));
    await assert.rejects(sepa.source.stations(), /536545.*position/);
  });
});

describe("sepa gauge datum", () => {
  it("is the gauge zero's height above Ordnance Datum, so what a level adds", async () => {
    assert.deepEqual((await listed("sepa/506171")).datums, { AOD: -4.142 });
    // Given with no unit, but not zero, which SEPA's blank default is.
    assert.deepEqual((await listed("sepa/133137")).datums, { AOD: -1.374 });
  });

  it("takes a zero only where SEPA gives its unit and the levels were found to bear it out", async () => {
    for (const id of ["492364", "494728", "503411", "511674", "511675", "536544", "536545"])
      assert.deepEqual((await listed(`sepa/${id}`)).datums, { AOD: 0 }, id);
    for (const id of ["116009", "234184", "234187"])
      assert.deepEqual((await listed(`sepa/${id}`)).datums, {}, id);
    const zeroed = changed("490749", { station_gauge_datum: "0.0" });
    assert.deepEqual((await listed("sepa/490749", zeroed)).datums, {});
  });

  it("leaves out the two heights the levels contradict, and takes a new one", async () => {
    for (const id of ["336675", "116037"]) {
      assert.deepEqual((await listed(`sepa/${id}`)).datums, {}, id);
      const corrected = changed(id, { station_gauge_datum: "-2.8" });
      assert.deepEqual((await listed(`sepa/${id}`, corrected)).datums, { AOD: -2.8 }, id);
    }
  });

  it("clears a contradicted height the store holds, and no other", async () => {
    const cleared = async (id: string, series?: unknown) =>
      ((await listed(id, series)) as unknown as ListedStation).no_datums;
    assert.equal(await cleared("sepa/336675"), true);
    assert.equal(await cleared("sepa/536545"), undefined);
    // A height SEPA leaves out once isn't one it withdrew.
    const none = changed("536545", { station_gauge_datum: "" });
    assert.equal(await cleared("sepa/536545", none), undefined);
  });

  it("splits Rothesay where its zero moved, with no height for the zero before", () => {
    assert.deepEqual(
      sepa.source.overrides!.splits!["sepa/133139"]!.map(({ since, new_offsets }) => [
        since,
        new_offsets,
      ]),
      [["2016-06-08T10:45:00Z", true]],
    );
  });

  it("leaves out an offset in a unit it doesn't know, or none", async () => {
    const other = changed("536545", {
      station_gauge_datum: "2.1",
      station_gauge_datum_unit: "ACD",
    });
    assert.deepEqual((await listed("sepa/536545", other)).datums, {});
    const none = changed("536545", { station_gauge_datum: "" });
    assert.deepEqual((await listed("sepa/536545", none)).datums, {});
  });

  it("names the reference by the date SEPA gives it, so a new date opens an epoch", async () => {
    const reference = async (series?: unknown) =>
      ((await listed("sepa/133139", series)) as unknown as ListedStation).reference;
    assert.deepEqual(await reference(), { id: "2016-06-08T10:45:00Z", since: "2016-06-08" });
    assert.equal(await reference(changed("133139", { station_gauge_datum_from: "" })), null);
  });
});

describe("sepa levels", () => {
  it("reads one gauge's levels in meters with UTC times, the end left out", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES, withDays(VALUES[0]!));
    const rows = await sepa.source.observations!(station, from, to);
    assert.equal(rows.length, 8);
    assert.deepEqual(rows[0], { time: from.getTime(), level: 0.444, flag: Flag.preliminary });
    assert.equal(rows.at(-1)!.time, Date.parse("2026-12-01T01:45:00Z"));
    assert.deepEqual(asked("ts_path"), ["1/536545/TL/15m.Cmd,1/536545/TL/HDay.Mean"]);
    assert.deepEqual(asked("from"), ["2026-12-01T00:00:00Z"]);
    assert.deepEqual(asked("to"), ["2026-12-01T02:00:00Z"]);
    assert.deepEqual(asked("timezone"), ["UTC"]);
  });

  it("maps SEPA's quality codes", async () => {
    const station = await listed("sepa/536545");
    const codes = [50, 100, 140, 150, 200, 254, 77];
    const data = codes.map((q, i) => [VALUES[0]!.data[i]![0], 1, q]);
    serve(SERIES, withDays({ ...VALUES[0], rows: `${data.length}`, data }));
    const rows = await sepa.source.observations!(station, from, to);
    assert.deepEqual(
      rows.map((r) => r.flag),
      [
        Flag.good,
        Flag.interpolated,
        Flag.preliminary,
        Flag.suspect,
        Flag.preliminary,
        Flag.preliminary,
        Flag.suspect,
      ],
    );
  });

  it("leaves out a time with no value", async () => {
    const station = await listed("sepa/536545");
    const data = VALUES[0]!.data.map((r, i) => (i === 3 ? [r[0], null, 254] : r));
    serve(SERIES, withDays({ ...VALUES[0], data }));
    assert.equal((await sepa.source.observations!(station, from, to)).length, 7);
  });

  it("asks nothing for years before the series starts", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES);
    const rows = await sepa.source.observations!(
      station,
      new Date("2016-01-01Z"),
      new Date("2017-01-01Z"),
    );
    assert.deepEqual([rows, requests], [[], []]);
  });

  it("asks a year in one request, under SEPA's limit on values, and caches only settled ones", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES, withDays({ ...VALUES[0], rows: "0", data: [] }));
    const year = new Date().getUTCFullYear();
    for (const y of [2018, year - 1])
      await sepa.source.observations!(
        station,
        new Date(`${y}-01-01Z`),
        new Date(`${y + 1}-01-01Z`),
      );
    assert.deepEqual(
      requests.map((r) => r.options.fresh),
      [false, true],
    );
  });

  it("asks for no time to come, which would cost credits and hold nothing", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES, withDays({ ...VALUES[0], rows: "0", data: [] }));
    const year = new Date().getUTCFullYear();
    const span = (y: number) => [new Date(`${y}-01-01Z`), new Date(`${y + 1}-01-01Z`)] as const;
    assert.deepEqual(await sepa.source.observations!(station, ...span(year + 1)), []);
    assert.equal(requests.length, 0);
    const before = Date.now();
    await sepa.source.observations!(station, ...span(year));
    const asks = Date.parse(asked("to")[0]!);
    assert.ok(asks >= before - 1000 && asks <= Date.now(), asked("to")[0]!);
  });

  it("refuses a reply without a day SEPA gives a mean for, whatever its count of rows says", async () => {
    const station = await listed("sepa/536545");
    const read = (levels: string[], days: string[]) => {
      const data = levels.map((time) => [`${time}:00.000Z`, 1, 50]);
      serve(SERIES, withDays({ ...VALUES[0], rows: `${data.length}`, data }, days));
      const [start, end] = [new Date("2026-12-01Z"), new Date("2026-12-05Z")];
      return sepa.source.observations!(station, start, end);
    };
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    assert.equal(
      (await read(["2026-12-01T09:00", "2026-12-03T08:45", "2026-12-03T09:00"], days)).length,
      3,
    );
    await assert.rejects(
      read(["2026-12-01T09:00", "2026-12-03T09:00"], days),
      /536545.*2026-12-02T09:00/,
    );
    // The last day runs past the end asked for, and a gap has no mean.
    assert.equal((await read(["2026-12-01T09:00"], ["2026-12-01", "2026-12-04"])).length, 1);
    serve(SERIES, [VALUES[0]]);
    await assert.rejects(sepa.source.observations!(station, from, to), /daily means/);
  });

  it("refuses a level that isn't a number", async () => {
    const station = await listed("sepa/536545");
    for (const level of ["0.444", "NaN", {}]) {
      const data = VALUES[0]!.data.with(0, [VALUES[0]!.data[0]![0], level as never, 50]);
      serve(SERIES, [{ ...VALUES[0], data }]);
      const swept = await sepa.source.recent!([station], from, to);
      assert.match(String(swept.get("sepa/536545")), /isn't a number/, String(level));
    }
  });

  it("refuses a reply cut short, or of another series, unit or time zone", async () => {
    const station = await listed("sepa/536545");
    const refused = async (reply: unknown, message: RegExp) => {
      serve(SERIES, reply);
      await assert.rejects(sepa.source.observations!(station, from, to), message);
    };
    await refused([{ ...VALUES[0], data: VALUES[0]!.data.slice(1) }], /8 of 9 rows/);
    await refused([VALUES[1]], /no reply for sepa\/536545/i);
    await refused([], /no reply for sepa\/536545/i);
    await refused([{ ...VALUES[0], station_no: "1" }], /station_no/);
    await refused([{ ...VALUES[0], ts_unitsymbol: "mm" }], /ts_unitsymbol/);
    await refused([{ ...VALUES[0], ts_shortname: "HDay.Mean" }], /ts_shortname/);
    await refused([{ ...VALUES[0], timezone: "GMT+1" }], /timezone/);
    await refused([{ ...VALUES[0], columns: "Timestamp,Quality Code,Value" }], /columns/);
    await refused({ type: "error", message: "no" }, /isn't a list/);
    const bad = VALUES[0]!.data.with(0, ["2026-12-01 00:00", 1, 50]);
    await refused([{ ...VALUES[0], data: bad }], /2026-12-01 00:00/);
  });

  it("refuses another datum", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES);
    await assert.rejects(
      sepa.source.observations!({ ...station, datum: "AOD" }, from, to),
      /on GZ, asked in AOD/,
    );
  });

  it("stops the run once SEPA says the day's credits are spent", async () => {
    const station = await listed("sepa/536545");
    const body = '{"type": "error", "code": "X", "message": "Credit limit exceeded."}';
    serve(SERIES, new HttpError("GET … returned 403", body));
    await assert.rejects(sepa.source.observations!(station, from, to), Blocked);
    serve(SERIES, new HttpError("GET … returned 500", fixture("sepa-error.json")));
    await assert.rejects(
      sepa.source.observations!(station, from, to),
      (error: Error) => !(error instanceof Blocked) && /could not be found/.test(error.message),
    );
  });

  it("asks for a reissued series to be listed again", async () => {
    const was = await listed("sepa/536545");
    const is = await listed("sepa/536545", changed("536545", { ts_id: "7" }));
    assert.equal(sepa.source.seriesChanged!(was, was), null);
    assert.match(sepa.source.seriesChanged!(was, is)!, /61102010.*7|7.*61102010/);
    serve(SERIES, [{ ...VALUES[0], ts_id: "7" }]);
    const swept = await sepa.source.recent!([was], from, to);
    assert.ok(swept.get("sepa/536545") instanceof DatumChanged);
  });
});

describe("sepa recent", () => {
  it("reads every gauge in one request", async () => {
    const kirkwall = await listed("sepa/536545");
    const stromness = await listed("sepa/536544");
    serve(SERIES);
    const swept = await sepa.source.recent!([kirkwall, stromness], from, to);
    assert.equal(requests.length, 1);
    assert.deepEqual(asked("ts_path"), ["1/*/TL/15m.Cmd"]);
    assert.equal(requests[0]!.options.fresh, true);
    const levels = (id: string) => (swept.get(id) as { level: number }[]).map((r) => r.level);
    assert.deepEqual(levels("sepa/536545").slice(0, 2), [0.444, 0.537]);
    assert.deepEqual(levels("sepa/536544").slice(0, 2), [0.733, 0.864]);
  });

  it("fails only the gauge whose series the reply lacks or cuts short", async () => {
    const stations = [await listed("sepa/536545"), await listed("sepa/536544")];
    serve(SERIES, [VALUES[1]]);
    let swept = await sepa.source.recent!(stations, from, to);
    assert.match(String(swept.get("sepa/536545")), /no reply/i);
    assert.equal((swept.get("sepa/536544") as unknown[]).length, 8);
    serve(SERIES, [VALUES[0], { ...VALUES[1], data: [] }]);
    swept = await sepa.source.recent!(stations, from, to);
    assert.equal((swept.get("sepa/536545") as unknown[]).length, 8);
    assert.match(String(swept.get("sepa/536544")), /0 of 9 rows/);
  });

  it("asks nothing with no gauge to read", async () => {
    serve(SERIES);
    assert.equal((await sepa.source.recent!([], from, to)).size, 0);
    assert.equal(requests.length, 0);
  });
});
