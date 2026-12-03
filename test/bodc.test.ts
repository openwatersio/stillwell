import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fetchText, HttpError, setTransport } from "../src/http.ts";
import { correctPositions } from "../src/positions.ts";
import { Flag } from "../src/schema.ts";
import { checkChannels, historyChannels } from "../src/sources/bodc/history.ts";
import * as bodc from "../src/sources/bodc/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

/** Answer requests from fixtures, by the first pattern the decoded URL matches. */
function serve(routes: [RegExp, string | (() => string)][]): void {
  setTransport(async (url) => {
    const route = routes.find(([pattern]) => pattern.test(decodeURIComponent(url)));
    if (!route) throw new Error(`GET ${url} returned 404`);
    return typeof route[1] === "function" ? route[1]() : route[1];
  });
}

const datasets: [RegExp, string] = [/allDatasets/, fixture("bodc-datasets.json")];

beforeEach(() => bodc.reset());
afterEach(() => setTransport(fetchText));

describe("bodc", () => {
  bodc.pacing.requestMs = 0;

  it("lists each gauge's dataset by its port code, in chart datum with its offset to ordnance datum", async () => {
    serve([datasets]);
    const stations = await bodc.stations();
    assert.equal(stations.length, 42);
    const ler = stations.find((s) => s.id === "bodc/ler")!;
    assert.deepEqual(
      [ler.source_id, ler.name, ler.lat, ler.lon, ler.country_code, ler.datum, ler.datums],
      ["ler", "Lerwick", 60.15403, -1.14031, "GB", "CD", { AOD: -1.22 }],
    );
    assert.equal(
      ler.source_url,
      "https://erddap.bodc.ac.uk/erddap/tabledap/LER_ukcff_4109_001.html",
    );
    assert.equal(stations.find((s) => s.id === "bodc/liv")!.name, "Liverpool - Gladstone Dock");
    assert.equal(stations.find((s) => s.id === "bodc/jer")!.country_code, "JE");
    assert.deepEqual(stations.find((s) => s.id === "bodc/har")!.datums, {});
  });

  it("moves the gauges ERDDAP misplaces", async () => {
    serve([datasets]);
    const { stations, stale } = correctPositions(await bodc.stations());
    assert.deepEqual(stale, []);
    const at = (id: string) => stations.find((s) => s.id === id)!;
    assert.deepEqual([at("bodc/wor").lat, at("bodc/wor").lon], [54.650691, -3.56717]);
    assert.deepEqual([at("bodc/imm").lat, at("bodc/imm").lon], [53.63039, -0.18755]);
    assert.deepEqual([at("bodc/nha").lat, at("bodc/nha").lon], [50.781775, 0.057004]);
  });

  it("reads the processed channel, on the minute, with BODC's flags", async () => {
    serve([
      datasets,
      [/LER_ukcff_4109_001.*time>=2024-12-07/, fixture("bodc-levels-interpolated.json")],
      [/LER_ukcff_4109_001.*time>=2025-01-19/, fixture("bodc-levels-null.json")],
      [/LER_ukcff_4109_001.*time>=2024-02-29/, fixture("bodc-levels-improbable.json")],
    ]);
    const read = async (from: string, to: string) =>
      (await bodc.levels("ler", new Date(from), new Date(to))).map((o) => [
        new Date(o.time).toISOString(),
        o.level,
        o.flag,
      ]);
    assert.deepEqual(await read("2024-12-07T07:30:00Z", "2024-12-07T08:30:00Z"), [
      ["2024-12-07T07:30:00.000Z", 1.2110001, Flag.good],
      ["2024-12-07T07:45:00.000Z", 1.192, Flag.good],
      ["2024-12-07T08:00:00.000Z", 1.1842722, Flag.interpolated],
      ["2024-12-07T08:15:00.000Z", 1.159, Flag.good],
    ]);
    // The null value is dropped.
    assert.deepEqual(await read("2025-01-19T02:15:00Z", "2025-01-19T03:15:00Z"), [
      ["2025-01-19T02:15:00.000Z", 1.982, Flag.good],
      ["2025-01-19T02:30:00.000Z", 1.995, Flag.good],
      ["2025-01-19T03:00:00.000Z", 1.955, Flag.good],
    ]);
    assert.deepEqual(
      (await read("2024-03-01T00:00:00Z", "2024-03-01T00:45:00Z")).map(([, , f]) => f),
      [Flag.suspect, Flag.suspect, Flag.suspect],
    );
  });

  it("reads each gauge's processed channel over the days it holds the series", async () => {
    const asked: string[] = [];
    const answer = (channel: string, rows: [string, number][]) =>
      JSON.stringify({
        table: {
          columnNames: ["time", channel, `F${channel}`],
          rows: rows.map(([time, level]) => [time, level, "''"]),
        },
      });
    serve([
      datasets,
      [
        /HAR_ukcff_.*\.json\?time,ASLVBG02,FASLVBG02&time>=2025-08-31T22:59:30/,
        () => {
          asked.push("bubbler");
          // The second value rounds into September, which is the radar's.
          return answer("ASLVBG02", [
            ["2025-08-31T23:45:00Z", 1.684],
            ["2025-08-31T23:59:59.973Z", 1.763],
          ]);
        },
      ],
      [
        /HAR_ukcff_.*\.json\?time,ASLVRADR,FASLVRADR&time>=2025-08-31T23:59:30/,
        () => {
          asked.push("radar");
          return answer("ASLVRADR", [["2025-08-31T23:59:59.973Z", 1.697]]);
        },
      ],
    ]);
    const levels = await bodc.levels(
      "har",
      new Date("2025-08-31T23:00:00Z"),
      new Date("2025-09-01T00:30:00Z"),
    );
    assert.deepEqual(asked, ["bubbler", "radar"]);
    assert.deepEqual(
      levels.map((o) => [new Date(o.time).toISOString(), o.level]),
      [
        ["2025-08-31T23:45:00.000Z", 1.684],
        ["2025-09-01T00:00:00.000Z", 1.697],
      ],
    );
  });

  it("reads Hinkley Point's tide gauge and radar channels in turn", async () => {
    const asked: string[] = [];
    setTransport(async (url) => {
      const query = decodeURIComponent(url);
      if (query.includes("allDatasets")) return fixture("bodc-datasets.json");
      asked.push(`${/time,(ASLV\w+),/.exec(query)![1]} ${/time>=(\d{4}-\d\d)/.exec(query)![1]}`);
      return JSON.stringify({ table: { columnNames: [], rows: [] } });
    });
    await bodc.levels("hin", new Date("2022-01-01T00:00Z"), new Date("2026-01-01T00:00Z"));
    assert.deepEqual(asked, [
      "ASLVTD01 2021-12",
      "ASLVRADR 2022-12",
      "ASLVRADR 2023-12",
      "ASLVTD01 2024-12",
      "ASLVRADR 2025-06",
    ]);
  });

  it("asks for a reading that rounds to a minute before an end between minutes", async () => {
    const asked: string[] = [];
    setTransport(async (url) => {
      const query = decodeURIComponent(url);
      if (query.includes("allDatasets")) return fixture("bodc-datasets.json");
      asked.push(/time<([^&]+)/.exec(query)![1]!);
      return JSON.stringify({ table: { columnNames: [], rows: [] } });
    });
    await bodc.levels("abe", new Date("2025-08-31T23:59:45Z"), new Date("2025-09-01T00:00:15Z"));
    assert.deepEqual(asked, ["2025-09-01T00:00:30.000Z"]);
  });

  it("reads each switched gauge's channels from the days its processed series moved", () => {
    const radar = "- ASLVBG02, 2025-09-01 ASLVRADR";
    const other = "- ASLVBG02, 2025-09-01 ASLVBG01";
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(bodc.CHANNELS).map(([code, periods]) => [
          code,
          periods.map((p) => `${p.since ?? "-"} ${p.channel}`).join(", "),
        ]),
      ),
      {
        BAR: radar,
        BOU: radar,
        CRO: radar,
        FIS: radar,
        HAR: radar,
        HIN: "- ASLVTD01, 2023-01-01 ASLVRADR, 2025-01-01 ASLVTD01, 2025-07-01 ASLVRADR",
        HOL: other,
        IMM: radar,
        KIN: radar,
        LEI: "- ASLVBG01, 2025-09-01 ASLVBG02",
        NPO: radar,
        PTB: radar,
        SHE: other,
        TOB: other,
        ULL: "- ASLVBG02, 2026-05-01 ASLVRADR",
        WEY: other,
      },
    );
    assert.deepEqual(bodc.channelsIn("ull", 2026), ["ASLVBG02", "ASLVRADR"]);
    assert.deepEqual(bodc.channelsIn("lei", 2026), ["ASLVBG02"]);
    assert.deepEqual(bodc.channelsIn("abe", 2014), ["ASLVBG02"]);
  });

  it("reads the latest year's channels from a site history, refusing a row it can't read", () => {
    const table = (rows: string[][]) =>
      `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
    const head = ["Period", "Parameters", "Completeness index (%)", "Sample interval"];
    const page = (...rows: string[][]) =>
      table([["Station Name", "Harwich"]]) + table([head, ...rows]);
    const moved = ["2025", "ASLVBG02<br/>ASLVRADR", "January - August<br/>September - December"];
    assert.deepEqual(historyChannels(page(["2024", "ASLVBG02"], moved)), {
      year: 2025,
      channels: ["ASLVBG02", "ASLVRADR"],
    });
    assert.deepEqual(historyChannels(page(moved, ["2026", "ASLVRADR"], ["2026", "ASLVRADR"])), {
      year: 2026,
      channels: ["ASLVRADR"],
    });
    assert.throws(() => historyChannels(page(moved, ["2026-2027", "ASLVBG01"])), /2026-2027/);
    assert.throws(() => historyChannels(page(moved, ["2026", "radar"])), /radar/);
    assert.deepEqual(historyChannels(page(["2004", "N/A"], moved))?.year, 2025);
    assert.throws(() => historyChannels(page(moved, ["2026", "N/A"])), /no channel for 2026/);
    assert.equal(historyChannels(table([["Station Name", "Mumbles"]])), null);
  });

  it("names every gauge whose site history it can't read or doesn't match", async () => {
    const head = "<tr><td>Period</td><td>Parameters</td></tr>";
    const histories: Record<string, string> = {
      ABE: `<table>${head}<tr><td>2026</td><td>ASLVBG02</td></tr></table>`,
      HAR: `<table>${head}<tr><td>2026</td><td>ASLVBG02</td></tr></table>`,
      LER: `<table>${head}<tr><td>2026</td><td>radar</td></tr></table>`,
      WEY: "<p>No table</p>",
    };
    setTransport(async (url) => {
      const query = decodeURIComponent(url);
      if (query.includes("allDatasets"))
        return JSON.stringify({
          table: {
            columnNames: ["datasetID"],
            rows: Object.keys(histories).map((code) => [`${code}_ukcff_1_001`]),
          },
        });
      const info = /info\/(\w{3})_ukcff/.exec(query);
      if (info)
        return JSON.stringify({
          table: {
            rows: [
              [
                "attribute",
                "NC_GLOBAL",
                "tide_gauge_station_benchmark",
                "String",
                `See http://www.bodc.ac.uk/data/documents/nodb/${Object.keys(histories).indexOf(info[1]!)}/`,
              ],
            ],
          },
        });
      return Object.values(histories)[Number(/nodb\/(\d+)/.exec(query)![1])]!;
    });
    await assert.rejects(checkChannels(), (error: Error) => {
      assert.match(error.message, /HAR: ASLVBG02 in 2026, where the adapter reads ASLVRADR/);
      assert.match(error.message, /LER: a site history row reads "2026" and "radar"/);
      assert.match(error.message, /WEY: its site history has no table/);
      assert.doesNotMatch(error.message, /ABE/);
      return true;
    });
  });

  it("marks bad the zeros BODC flags improbable, as at Portbury", async () => {
    serve([
      datasets,
      [
        /LER_ukcff_4109_001/,
        JSON.stringify({
          table: {
            columnNames: ["time", "ASLVBG02", "FASLVBG02"],
            rows: [
              ["2024-03-06T00:00:00Z", 0, "'M'"],
              ["2024-03-06T00:15:00Z", -0.001, "'M'"],
              ["2024-03-06T00:30:00Z", 0, "''"],
              ["2024-03-06T00:45:00Z", -0.002, "'M'"],
              ["2024-03-06T01:00:00Z", 0, "'L'"],
            ],
          },
        }),
      ],
    ]);
    assert.deepEqual(
      (await bodc.levels("ler", new Date("2024-03-06T00:00Z"), new Date("2024-03-06T02:00Z"))).map(
        (o) => [o.level, o.flag],
      ),
      [
        [0, Flag.bad],
        [-0.001, Flag.bad],
        [0, Flag.good],
        [-0.002, Flag.suspect],
        // Another letter isn't BODC's placeholder.
        [0, Flag.suspect],
      ],
    );
  });

  it("answers a span with no values with none, and refuses another datum", async () => {
    serve([
      datasets,
      [
        /LER_ukcff_4109_001/,
        () => {
          throw new HttpError(
            "404",
            'Error {\n code=404;\n message="Not Found: Your query produced no matching results. (nRows = 0)";\n}',
          );
        },
      ],
    ]);
    assert.deepEqual(
      await bodc.levels("ler", new Date("2022-06-01T00:00Z"), new Date("2022-06-01T01:00Z")),
      [],
    );
    await assert.rejects(
      bodc.levels("ler", new Date("2022-06-01T00:00Z"), new Date("2022-06-01T01:00Z"), "AOD"),
      /measured from CD/,
    );
    await assert.rejects(bodc.levels("xyz", new Date(0), new Date(1)), /no dataset for xyz/);
  });

  it("puts a value stamped just off New Year in the year it rounds into, once", async () => {
    const table = (rows: (string | number)[][]) =>
      JSON.stringify({ table: { columnNames: ["time", "ASLVBG02", "FASLVBG02"], rows } });
    serve([
      datasets,
      // Each year's query starts half a minute early, so both answers hold the edge.
      [/time>=2024-12-31T23:59:30/, table([["2024-12-31T23:59:59.998Z", 1.5, "''"]])],
      [
        /time>=2023-12-31T23:59:30/,
        table([
          ["2024-12-31T23:44:59.999Z", 1.4, "''"],
          ["2024-12-31T23:59:59.998Z", 1.5, "''"],
        ]),
      ],
    ]);
    const values = await bodc.levels(
      "ler",
      new Date("2024-01-01T00:00Z"),
      new Date("2025-01-01T01:00Z"),
    );
    assert.deepEqual(
      values.map((o) => new Date(o.time).toISOString()),
      ["2024-12-31T23:45:00.000Z", "2025-01-01T00:00:00.000Z"],
    );
  });

  it("asks for the dataset list again after a failed lookup", async () => {
    let fail = true;
    serve([
      [
        /allDatasets/,
        () => {
          if (fail) throw new Error("GET allDatasets returned 503");
          return fixture("bodc-datasets.json");
        },
      ],
      [/LER_ukcff_4109_001/, fixture("bodc-levels-null.json")],
    ]);
    const span = [new Date("2025-01-19T02:15:00Z"), new Date("2025-01-19T03:15:00Z")] as const;
    await assert.rejects(bodc.levels("ler", ...span), /503/);
    fail = false;
    assert.equal((await bodc.levels("ler", ...span)).length, 3);
  });

  it("refuses two datasets for one port code", async () => {
    const body = JSON.parse(fixture("bodc-datasets.json"));
    const ler = body.table.rows.find((r: string[]) => r[0] === "LER_ukcff_4109_001");
    body.table.rows.push(["LER_ukcff_4109_002", ...ler.slice(1)]);
    serve([[/allDatasets/, JSON.stringify(body)]]);
    await assert.rejects(bodc.stations(), /two datasets for LER/);
  });

  it("maps BODC's qualifiers", () => {
    assert.equal(bodc.flagOf("''"), Flag.good);
    assert.equal(bodc.flagOf("'M'"), Flag.suspect);
    assert.equal(bodc.flagOf("'T'"), Flag.interpolated);
    assert.equal(bodc.flagOf("'N'"), null);
    assert.equal(bodc.flagOf("'L'"), Flag.suspect);
  });
});
