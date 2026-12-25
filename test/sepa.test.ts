import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import type { StoreReader } from "../src/errata.ts";
import { Blocked, fetchText, HttpError, setTransport, type RequestOptions } from "../src/http.ts";
import { Flag, type ListedStation, type Station } from "../src/schema.ts";
import firstLoad from "../src/migrations/20261224-sepa-first-load.ts";
import { errata } from "../src/sources/index.ts";
import * as sepa from "../src/sources/sepa/index.ts";
import { mergeStationList } from "../src/stations.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

/** SEPA's 15-minute tidal series, every one it lists, and all 20 series it lists at Kirkwall. */
const SERIES = JSON.parse(fixture("sepa-series.json")) as string[][];
const KIRKWALL_SERIES = JSON.parse(fixture("sepa-kirkwall-series.json")) as string[][];
/** Two hours of Kirkwall and Stromness, 1 December 2026. */
const VALUES = JSON.parse(fixture("sepa-values.json")) as Reply[];
/** Kirkcudbright Bay's levels and daily means, 8 to 16 October 2018, most of them a gap, with SEPA's own rows for it. */
const GAP = JSON.parse(fixture("sepa-gap.json")) as Reply[];
/** When the series list was recorded. */
const RECORDED = Date.parse("2026-12-24T14:30:00Z");

interface Reply {
  station_no: string;
  rows: string;
  data: [string, number | null, number][];
  [field: string]: unknown;
}

type Row = Reply["data"][number];

const DAILY = { ts_shortname: "HDay.Mean", ts_spacing: "P1D" };

/** `reply` with the daily means SEPA sends beside it, on the days that start at 09:00 UTC on each of `days`. */
const withDays = (reply: object, days: string[] = []) => [
  reply,
  {
    ...VALUES[0],
    ...DAILY,
    rows: `${days.length}`,
    data: days.map((day) => [`${day}T09:00:00.000Z`, 1, 50]),
  },
];

/** Every quarter hour from `start` to `end`, as SEPA fills a span: `level` at each, or a gap. */
function quarters(start: string, end: string, level: (stamp: string) => number | null): Row[] {
  const rows: Row[] = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += 900_000) {
    const stamp = new Date(t).toISOString();
    const value = level(stamp);
    rows.push([stamp, value, value === null ? -1 : 50]);
  }
  return rows;
}

const holding = (data: unknown[]) => ({ ...VALUES[0], rows: `${data.length}`, data });

/** Answers a request with a gap for the whole of its span. */
const empty = (url: URL) => {
  const [start, end] = ["from", "to"].map((name) => url.searchParams.get(name)!);
  return withDays(holding(quarters(start!, end!, () => null)));
};

let requests: { url: URL; options: RequestOptions }[] = [];

/** Answers the series list with `series` and a request for values with `values`, its text, or what it gives for the URL. */
function serve(series: unknown, values: unknown = VALUES): void {
  requests = [];
  setTransport(async (url, options) => {
    requests.push({ url: new URL(url), options });
    const asked = url.includes("getTimeseriesList") ? series : values;
    const answer = typeof asked === "function" ? asked(new URL(url)) : asked;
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

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: RECORDED }));
afterEach(() => {
  mock.timers.reset();
  setTransport(fetchText);
});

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
    assert.equal(gourock.series_from, "2014-09-12T10:45:00.000Z");
    assert.equal(gourock.datum, "GZ");
    assert.equal(gourock.interval_s, 900);
    assert.deepEqual([gourock.lat, gourock.lon], [55.96030471, -4.814267835]);
    assert.equal(gourock.license, "OGL-UK-3.0");
    assert.match(gourock.attribution, /SEPA/);
  });

  it("identifies itself by a host of its own, and asks for replies it can read", async () => {
    serve(SERIES);
    await sepa.source.stations();
    assert.deepEqual(requests[0]!.options.headers, {
      referer: "https://stillwell.openwaters.io/",
      "accept-encoding": "identity",
    });
    assert.equal(requests[0]!.options.fresh, true);
  });

  it("retires a gauge whose series ended over 365 days ago", async () => {
    const inactive = async (now: number) => {
      mock.timers.setTime(now);
      serve(SERIES);
      return (await sepa.source.stations())
        .filter((s) => s.status === "inactive" || !s.live)
        .map((s) => s.id);
    };
    assert.deepEqual(await inactive(RECORDED), ["sepa/363624"]);
    const last = Date.parse("2020-05-06T23:30:00Z");
    assert.deepEqual(await inactive(last + 365 * 86_400_000), []);
    assert.deepEqual(await inactive(last + 365 * 86_400_000 + 1), ["sepa/363624"]);
  });

  it("calls the gauges within the Clyde's and the Tay's estuaries estuary ones", async () => {
    serve(SERIES);
    assert.deepEqual(
      (await sepa.source.stations()).filter((s) => s.kind !== "coastal").map((s) => [s.id, s.kind]),
      [
        ["sepa/133138", "estuary"],
        ["sepa/14914", "estuary"],
      ],
    );
  });

  it("starts SEPA's checks in 2015 at the ten gauges with levels it imported, and gives no start at another", async () => {
    const start = async (id: string) => {
      const s = await listed(id);
      return [s.source_qc_start, s.source_qc_start_inferred];
    };
    assert.deepEqual(await start("sepa/116037"), ["2015-01-01T00:00:00Z", true]);
    // Kirkwall starts in 2017. Gourock starts in 2014, with levels coded unchecked, but none imported.
    for (const id of ["sepa/536545", "sepa/363624"])
      assert.deepEqual(await start(id), [null, null], id);
    serve(SERIES);
    const started = (await sepa.source.stations()).filter((s) => s.source_qc_start);
    assert.deepEqual(
      started.map((s) => s.source_id),
      [
        ...["116009", "116037", "133137", "133138", "133139", "14914", "234187", "336675"],
        ...["341339", "494728"],
      ],
    );
  });

  it("picks the 15-minute series among a gauge's others, in any order", async () => {
    const [header, ...rows] = KIRKWALL_SERIES;
    assert.equal(rows.length, 20);
    for (const order of [rows, rows.toReversed()]) {
      const station = (await listed("sepa/536545", [header, ...order])) as sepa.SepaStation;
      assert.equal(station.series_from, "2017-05-04T20:45:00.000Z");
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

  it("refuses a list that would lose a gauge unseen", async () => {
    const refused = async (series: string[][], message: RegExp) => {
      serve(series);
      await assert.rejects(sepa.source.stations(), message);
    };
    const short = SERIES.map((r) => (r[0] === "536545" ? r.slice(0, 5) : r));
    await refused(short, /incomplete row.*536545/);
    for (const field of ["station_no", "stationparameter_no", "ts_shortname"])
      await refused(changed("536545", { [field]: "" }), /incomplete row.*Kirkwall/);
    await refused(
      SERIES.map((r, i) => [...r, i ? "" : "station_no"]),
      /repeats a column/,
    );
  });

  it("refuses a series whose dates aren't real", async () => {
    for (const [field, date] of [
      ["from", "2017-02-30T20:45:00.000Z"],
      ["to", ""],
    ] as const) {
      serve(changed("536545", { [field]: date }));
      await assert.rejects(sepa.source.stations(), /536545's series runs from/);
    }
  });

  it("refuses a gauge with no position", async () => {
    serve(changed("536545", { station_latitude: "" }));
    await assert.rejects(sepa.source.stations(), /536545.*position/);
  });
});

describe("sepa gauge datum", () => {
  it("is the gauge zero's height above Ordnance Datum, so what a level adds", async () => {
    assert.deepEqual((await listed("sepa/506171")).datums, { AOD: -4.142 });
    // Given with no unit, and found to agree with the levels.
    assert.deepEqual((await listed("sepa/133137")).datums, { AOD: -1.374 });
    assert.deepEqual((await listed("sepa/14914")).datums, { AOD: -2.9 });
  });

  it("takes a height with no unit only at a gauge where that height was checked", async () => {
    for (const [id, fields] of [
      ["133137", { station_gauge_datum: "-1.4" }],
      ["490749", { station_gauge_datum_unit: "---" }],
      ["490749", { station_gauge_datum_unit: "" }],
    ] as const) {
      const station = await listed(`sepa/${id}`, changed(id, fields));
      assert.deepEqual(station.datums, {}, id);
      assert.equal((station as unknown as ListedStation).no_datums, true, id);
    }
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

  it("clears a height the store holds once SEPA gives one that's refused, and not when it gives none", async () => {
    const cleared = async (id: string, series?: unknown) =>
      ((await listed(id, series)) as unknown as ListedStation).no_datums;
    assert.equal(await cleared("sepa/336675"), true);
    assert.equal(await cleared("sepa/536545"), undefined);
    const zeroed = changed("490749", { station_gauge_datum: "0.0" });
    assert.equal(await cleared("sepa/490749", zeroed), true);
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
    for (const ms of ["", "99999999999999999"])
      assert.equal(await reference(changed("133139", { station_gauge_datum_from: ms })), null);
  });

  it("opens an epoch at a new zero, and not when SEPA reissues a series under another ID", async () => {
    const refresh = async (previous: Parameters<typeof mergeStationList>[0], series: unknown) => {
      serve(series);
      const { stations, changes } = mergeStationList(previous, await sepa.source.stations(), {
        now: "2026-12-24T14:30:00Z",
        offsets: [0, 0],
        decisions: {},
        splits: sepa.source.overrides!.splits!,
        archive: sepa.metadata.archive,
        seriesChanged: sepa.source.seriesChanged,
      });
      return { stations, changes: changes.map((c) => `${c.event} ${c.key}`) };
    };
    const epochs = (stations: Station[]) =>
      (stations.find((s) => s.id === "sepa/536545") as { epochs?: { state: string }[] }).epochs!;
    const { stations } = await refresh([], SERIES);
    const reissued = changed("536545", { ts_id: "7" });
    const first = await refresh(stations, reissued);
    const second = await refresh(first.stations, reissued);
    assert.deepEqual([first.changes, second.changes], [[], []]);
    assert.deepEqual(epochs(second.stations), epochs(stations));

    const moved = changed("536545", {
      station_gauge_datum_from: `${Date.parse("2026-12-20T10:00:00Z")}`,
    });
    const after = await refresh(second.stations, moved);
    assert.equal(after.changes.length, 1);
    assert.equal(epochs(after.stations).length, 2);
    assert.deepEqual((await refresh(after.stations, moved)).changes, []);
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
    const data = VALUES[0]!.data.map(([stamp], i) => [stamp, 1, codes[i] ?? 50]);
    serve(SERIES, withDays({ ...VALUES[0], data }));
    const rows = await sepa.source.observations!(station, from, to);
    assert.deepEqual(
      rows.slice(0, codes.length).map((r) => r.flag),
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
    serve(SERIES, empty);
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
    serve(SERIES, empty);
    const year = new Date().getUTCFullYear();
    const span = (y: number) => [new Date(`${y}-01-01Z`), new Date(`${y + 1}-01-01Z`)] as const;
    assert.deepEqual(await sepa.source.observations!(station, ...span(year + 1)), []);
    assert.equal(requests.length, 0);
    mock.timers.setTime(RECORDED + 100_000);
    await sepa.source.observations!(station, ...span(year));
    assert.deepEqual(asked("to"), ["2026-12-24T14:30:00Z"]);
  });

  it("reads a gap from the quarter hours SEPA states it has no value for", async () => {
    const station = await listed("sepa/506171");
    serve(SERIES, GAP);
    const [start, end] = [new Date("2018-10-08Z"), new Date("2018-10-16Z")];
    const rows = await sepa.source.observations!(station, start, end);
    assert.deepEqual(asked("gapdetection"), ["fillrange"]);
    // The last quarter hour is the end asked for, which is left out.
    const held = GAP[0]!.data.slice(0, -1).filter(([, level]) => level !== null).length;
    assert.equal(rows.length, held);
    const days = new Set(rows.map((r) => new Date(r.time).toISOString().slice(0, 10)));
    assert.deepEqual([...days], ["2018-10-08", "2018-10-09", "2018-10-15"]);
  });

  it("refuses a reply that lacks any quarter hour asked for, whatever its count of rows says", async () => {
    const station = await listed("sepa/536545");
    const month = [new Date("2026-12-01Z"), new Date("2026-12-05Z")] as const;
    const data = quarters("2026-12-01Z", "2026-12-05Z", () => 1);
    const refused = async (rows: Row[], message: RegExp) => {
      serve(SERIES, withDays(holding(rows)));
      await assert.rejects(sepa.source.observations!(station, ...month), message);
      serve(SERIES, [holding(rows)]);
      const swept = await sepa.source.recent!([station], ...month);
      assert.match(String(swept.get("sepa/536545")), message);
    };
    // One reading a day has a level on each day SEPA gives a mean for.
    await refused(
      data.filter(([stamp]) => stamp.includes("T09:00")),
      /4 of 385 quarter hours/,
    );
    await refused(data.slice(0, 1), /1 of 385 quarter hours/);
    await refused(data.with(7, data[6]!), /gives 2026-12-01T01:30.* in place of 2026-12-01T01:45/);
    await refused(data.with(7, ["2026-12-01T01:40:00.000Z", 1, 50]), /T01:40/);
    await refused(data.with(7, ["2026-11-31T01:45:00.000Z", 1, 50]), /2026-11-31/);
  });

  it("refuses a gap over a day SEPA gives a mean for", async () => {
    const station = await listed("sepa/506171");
    const [start, end] = [new Date("2018-10-08Z"), new Date("2018-10-16Z")];
    // SEPA gives 9 October's mean, from 09:00, and those levels run from 14:15 to 16:15.
    const withheld = GAP[0]!.data.map((row): Row =>
      row[0].startsWith("2018-10-09") ? [row[0], null, -1] : row,
    );
    serve(SERIES, [{ ...GAP[0], data: withheld }, GAP[1]]);
    await assert.rejects(
      sepa.source.observations!(station, start, end),
      /506171.*no level on the day from 2018-10-09T09:00/,
    );
    serve(SERIES, [GAP[0]]);
    await assert.rejects(sepa.source.observations!(station, start, end), /no replies.*HDay.Mean/);
    const bad = GAP[1]!.data.with(0, ["2018-02-30T09:00:00.000Z", 1, 50]);
    serve(SERIES, [GAP[0], { ...GAP[1], data: bad }]);
    await assert.rejects(
      sepa.source.observations!(station, start, end),
      /daily mean at 2018-02-30/,
    );
  });

  it("reads a span from a series' mid-morning start, and one that runs past its end", async () => {
    const station = await listed("sepa/363624");
    const read = (start: string, end: string) =>
      sepa.source.observations!(station, new Date(start), new Date(end));
    serve(SERIES, fixture("sepa-series-start.json"));
    assert.equal((await read("2014-01-01Z", "2014-09-14Z")).length, 53 + 96);
    assert.deepEqual(asked("from"), ["2014-09-12T10:45:00Z"]);
    serve(SERIES, fixture("sepa-series-end.json"));
    const last = await read("2020-05-06Z", "2020-05-08Z");
    assert.equal(last.length, 95);
    assert.equal(last.at(-1)!.time, Date.parse("2020-05-06T23:30:00Z"));
    assert.deepEqual(asked("to"), ["2020-05-08T00:00:00Z"]);
  });

  it("leaves out the mean of a day that runs past the span", async () => {
    const station = await listed("sepa/536545");
    const data = quarters("2026-12-01Z", "2026-12-02Z", () => null);
    serve(SERIES, withDays(holding(data), ["2026-11-30", "2026-12-01"]));
    const [start, end] = [new Date("2026-12-01Z"), new Date("2026-12-02Z")];
    assert.deepEqual(await sepa.source.observations!(station, start, end), []);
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
    await refused([VALUES[1]], /no replies for sepa\/536545/);
    await refused([], /no replies for sepa\/536545/);
    await refused([VALUES[0], VALUES[0]], /2 replies for sepa\/536545/);
    await refused([{ ...VALUES[0], ts_unitsymbol: "mm" }], /ts_unitsymbol/);
    await refused(
      [{ ...VALUES[0], ts_shortname: "HDay.Mean" }],
      /no replies for sepa\/536545's 15m/,
    );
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
    // SEPA's own refusal, in XML though JSON was asked for.
    const body =
      '<?xml version="1.0" ?><ExceptionReport><Exception exceptionCode="AuthCreditLimit"><ExceptionText>Credit limit exceeded for type REFERRER and key github.com</ExceptionText></Exception></ExceptionReport>';
    serve(SERIES, new HttpError("GET … returned 429", body));
    await assert.rejects(sepa.source.observations!(station, from, to), Blocked);
    const fetched = globalThis.fetch;
    try {
      globalThis.fetch = async () => new Response(body);
      setTransport(fetchText);
      await assert.rejects(sepa.source.observations!(station, from, to), Blocked);
    } finally {
      globalThis.fetch = fetched;
    }
    serve(SERIES, new HttpError("GET … returned 500", fixture("sepa-error.json")));
    await assert.rejects(
      sepa.source.observations!(station, from, to),
      (error: Error) => !(error instanceof Blocked) && /could not be found/.test(error.message),
    );
  });

  it("stops the run on a refusal sent as an answer, and keeps none in the cache", async () => {
    const station = await listed("sepa/536545");
    const cache = mkdtempSync(join(tmpdir(), "sepa-cache-"));
    const old = process.env.STILLWELL_CACHE;
    process.env.STILLWELL_CACHE = cache;
    // Loaded anew, since the cache's folder is read when it loads.
    const { cachedText } = (await import(
      `../src/cache.ts?${"sepa"}`
    )) as typeof import("../src/cache.ts");
    if (old === undefined) delete process.env.STILLWELL_CACHE;
    else process.env.STILLWELL_CACHE = old;
    const fetched = globalThis.fetch;
    const answer = async (body: unknown) => {
      globalThis.fetch = async () => new Response(JSON.stringify(body));
      setTransport(cachedText);
      const [start, end] = [new Date("2020-01-01Z"), new Date("2020-01-02Z")];
      return sepa.source.observations!(station, start, end);
    };
    const held = () => readdirSync(cache, { recursive: true }).filter((p) => String(p).length > 40);
    try {
      const spent = { type: "error", code: "X", message: "Credit limit exceeded." };
      await assert.rejects(answer(spent), Blocked);
      assert.deepEqual(held(), []);
      await assert.rejects(
        answer({ type: "error", message: "no" }),
        (error: Error) => !(error instanceof Blocked) && /isn't a list/.test(error.message),
      );
      await assert.rejects(answer(withDays(holding([]))), /0 of 97 quarter hours/);
      assert.deepEqual(held(), []);
      const data = quarters("2020-01-01Z", "2020-01-02Z", () => 1);
      assert.equal((await answer(withDays(holding(data)))).length, 96);
      assert.equal(held().length, 1);
    } finally {
      globalThis.fetch = fetched;
      rmSync(cache, { recursive: true });
    }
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
    assert.match(String(swept.get("sepa/536545")), /no replies/);
    assert.equal((swept.get("sepa/536544") as unknown[]).length, 8);
    serve(SERIES, [VALUES[0], { ...VALUES[1], data: [] }]);
    swept = await sepa.source.recent!(stations, from, to);
    assert.equal((swept.get("sepa/536545") as unknown[]).length, 8);
    assert.match(String(swept.get("sepa/536544")), /0 of 9 rows/);
  });

  it("reads up to the last quarter hour, whenever it's asked", async () => {
    const station = await listed("sepa/536545");
    serve(SERIES);
    const swept = await sepa.source.recent!(
      [station],
      new Date("2026-11-30T23:46:10Z"),
      new Date("2026-12-01T02:07:00Z"),
    );
    assert.deepEqual(
      [asked("from"), asked("to")],
      [["2026-12-01T00:00:00Z"], ["2026-12-01T02:00:00Z"]],
    );
    assert.equal((swept.get("sepa/536545") as unknown[]).length, 9);
  });

  it("asks nothing with no gauge to read", async () => {
    serve(SERIES);
    assert.equal((await sepa.source.recent!([], from, to)).size, 0);
    assert.equal(requests.length, 0);
  });
});

describe("sepa flagged errata", () => {
  const flagged = errata.filter((e) => e.source === "sepa" && e.handling === "flagged");
  type Run = [string, string];
  /** A level at noon of each day, flagged by us over a good one, but none within `gap`. */
  const reader = (gap: Run | null, source_flag: Flag | undefined = Flag.good) =>
    ({
      levels: async (_: string, since: string, until: string) => {
        const rows = [];
        for (let t = Date.parse(since) + 12 * 3_600_000; t < Date.parse(until); t += 86_400_000)
          if (!gap || t < Date.parse(gap[0]) || t >= Date.parse(gap[1]))
            rows.push({ time: t, level: 0, flag: Flag.suspect, source_flag, epoch: 1 });
        return rows;
      },
    }) as unknown as StoreReader;
  // The days about each span aren't ours to flag, which these flag as well: only spans are read here.
  const failure = async (e: (typeof flagged)[number], store: StoreReader) =>
    String(await e.check!(store, e).catch((error: Error) => error));

  it("fail with one of their runs never loaded", async () => {
    assert.equal(flagged.length, 9);
    for (const e of flagged) {
      const runs = (e.days ?? [[e.since, e.until]]) as Run[];
      for (const [since, until] of runs) {
        const store = reader([since, until]);
        const inner = store.levels.bind(store);
        const [first, last] = [runs[0]![0], runs.at(-1)![1]];
        // No level on the days either side of the span, so `flaggedSpan` has none to judge there.
        store.levels = async (id, a, b) => (a >= last || b <= first ? [] : inner(id, a, b));
        assert.match(await failure(e, store), new RegExp(`no .* levels from ${since} to`), e.id);
      }
    }
  });

  it("fail with an open span, whose missing years they couldn't tell", async () => {
    const e = flagged.find((e) => e.id === "sepa-gourock-2014-drift")!;
    assert.match(await failure({ ...e, until: null }, reader(null)), /open span/);
  });

  it("fail where SEPA's own codes weren't kept", async () => {
    const lost = reader(null, undefined);
    lost.levels = async (_, since) => [
      { time: Date.parse(since), level: 0, flag: Flag.suspect, epoch: 1 },
    ];
    for (const e of flagged) assert.match(await failure(e, lost), /lost a source flag/, e.id);
  });
});

describe("sepa's first load", () => {
  it("reads the years from 2026 again when a step is retried", () => {
    const steps = firstLoad.steps.map((s) => ("ingest" in s && s.ingest) || "");
    const last = steps.filter((s) => s.startsWith("backfill") && Number(s.split(" ")[4]) > 2026);
    assert.deepEqual(last, ["backfill sepa all 2026 2028"]);
  });
});
