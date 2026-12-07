import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { withDatums } from "../src/datums.ts";
import {
  byMinute,
  linkShifts,
  measure,
  measureLinks,
  MIN_HOURS,
  pairsToMeasure,
  readLinks,
  writeLinks,
  yearsToMeasure,
  type LinkOffset,
} from "../src/links.ts";
import { withoutGone } from "../src/matches.ts";
import { Flag, type Epoch, type Observation, type StoredStation } from "../src/schema.ts";
import { writeObservations } from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import { writeYears } from "../src/store/years.ts";

const HOUR_MS = 3_600_000;
const START = Date.UTC(2025, 0, 1);

const open = (datum: string, fields: Partial<Epoch> = {}): Epoch => ({
  id: 1,
  datum,
  since: null,
  until: null,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: 0,
  state: "open",
  ...fields,
});

const station = (id: string, fields: Partial<StoredStation> = {}): StoredStation => {
  const [source, source_id] = id.split("/") as [string, string];
  const datum = fields.datum ?? "ZERO";
  return {
    id,
    source,
    source_id,
    name: "",
    lat: 54,
    lon: 8,
    country_code: null,
    kind: null,
    interval_s: 3600,
    datum,
    datums: {},
    products: ["levels"],
    first: "2020-01-01T00:00:00Z",
    last: "2026-01-01T00:00:00Z",
    license: "CC0-1.0",
    commercial_use: true,
    attribution: `credit for ${id}`,
    tide_station: null,
    same_as: [],
    status: "active",
    live: true,
    min_interval_s: null,
    source_url: null,
    epochs: [open(datum)],
    ...fields,
  };
};

/** A 1.5 m semidiurnal tide. */
const tide = (time: number) => 1.5 * Math.sin((2 * Math.PI * time) / (12.42 * HOUR_MS));

/** `hours` of a tide in a zero `offset` below the other's, every `stepMs` from `from`. */
const series = (
  hours: number,
  stepMs: number,
  offset: number,
  from = START,
  flag: Flag = Flag.good,
): Observation[] =>
  Array.from({ length: (hours * HOUR_MS) / stepMs }, (_, i) => {
    const time = from + i * stepMs;
    return { time, level: tide(time) + offset, flag };
  });

describe("measure", () => {
  it("finds the offset between minute values and half-hourly ones of the same gauge", () => {
    // PEGELONLINE in PNP every minute; a copy 5 m lower, at half past each hour.
    const minutes = byMinute(series(2000, 60_000, 5), 0, Infinity);
    const halfHours = byMinute(series(2000, HOUR_MS, 0, START + HOUR_MS / 2), 0, Infinity);
    const m = measure(minutes, halfHours)!;
    assert.equal(m.hours, 2000);
    assert.equal(m.offset_m, -5);
    assert.equal(m.spread_m, 0);
  });

  it("spreads across a datum step", () => {
    const a = byMinute(series(2000, HOUR_MS, 0), 0, Infinity);
    // The second half of b's values step up 5 cm, a month and more after the first.
    const b = byMinute(
      [...series(1000, HOUR_MS, 0), ...series(1000, HOUR_MS, 0.05, START + 1000 * HOUR_MS)],
      0,
      Infinity,
    );
    assert.equal(measure(a, b)!.spread_m, 0.05);
  });

  it("needs MIN_HOURS shared hours", () => {
    const a = byMinute(series(MIN_HOURS - 1, HOUR_MS, 0), 0, Infinity);
    assert.equal(measure(a, a), null);
  });

  it("counts one value an hour from minute series, so they weigh no more than hourly ones", () => {
    // From mid-January, so the hours span two months.
    const a = byMinute(series(MIN_HOURS, 60_000, 0, Date.UTC(2025, 0, 15)), 0, Infinity);
    assert.equal(measure(a, a)!.hours, MIN_HOURS);
  });

  it("needs two months of 10 days, since one month can't show a step", () => {
    // 744 hours, every one in January.
    const a = byMinute(series(744, HOUR_MS, 0), 0, Infinity);
    assert.equal(measure(a, a), null);
  });
});

describe("byMinute", () => {
  it("keeps only good and preliminary values inside the window", () => {
    const rows: Observation[] = [
      { time: START, level: 1, flag: Flag.good },
      { time: START + 60_000, level: 2, flag: Flag.preliminary },
      { time: START + 120_000, level: 3, flag: Flag.suspect },
      { time: START + 180_000, level: 4, flag: Flag.bad },
      { time: START + 240_000, level: 5, flag: Flag.good },
    ];
    assert.deepEqual([...byMinute(rows, START, START + 240_000).values()], [1, 2]);
  });
});

describe("pairsToMeasure", () => {
  const gesla = (fields: Partial<StoredStation> = {}) =>
    station("gesla/cux", {
      datums: { MSL: -0.2, LAT: 1.7 },
      same_as: ["pegelonline/cux"],
      ...fields,
    });
  const pegel = (fields: Partial<StoredStation> = {}) =>
    station("pegelonline/cux", {
      datum: "PNP",
      datums: { NHN: -5 },
      same_as: ["gesla/cux"],
      ...fields,
    });

  it("takes a linked pair with no shared reference where one lacks MSL", () => {
    const [pair] = pairsToMeasure([gesla(), pegel()]);
    assert.equal(pair!.a.id, "gesla/cux");
    assert.equal(pair!.b.id, "pegelonline/cux");
    assert.equal(pair!.start, Date.parse("2020-01-01T00:00:00Z"));
  });

  it("ends the window one interval past the earlier last value, so it holds that value", () => {
    const [pair] = pairsToMeasure([
      gesla({ last: "2024-12-31T23:00:00Z", interval_s: 3600 }),
      pegel({ last: "2025-06-01T00:00:00Z", interval_s: 60 }),
    ]);
    assert.equal(pair!.end, Date.parse("2025-01-01T00:00:00Z"));
  });

  it("leaves out a pair that shares a reference, since offsets carry through it", () => {
    assert.deepEqual(pairsToMeasure([gesla({ datums: { MSL: -0.2, NHN: 0 } }), pegel()]), []);
  });

  it("leaves out a pair more than a kilometer apart", () => {
    assert.deepEqual(pairsToMeasure([gesla({ lat: 54.02 }), pegel()]), []);
  });

  it("keeps a pair once publish has carried its offsets, so it's measured again", () => {
    const carried = pegel({
      datums: { NHN: -5, MSL: 4.8, LAT: 6.7 },
      datums_source: { NHN: "source", MSL: "computed", LAT: "computed" },
    });
    assert.equal(pairsToMeasure([gesla(), carried]).length, 1);
  });

  it("leaves out a pair that has the same offsets on both sides", () => {
    assert.deepEqual(pairsToMeasure([gesla(), pegel({ datums: { MSL: 5, LAT: 3 } })]), []);
  });

  it("takes a pair where one holds a fixed chart surface publish doesn't name", () => {
    // CCO's levels are in chart datum, 0.6 m above the LAT of the gauge's fit, so publish doesn't name it.
    const { stations } = withDatums(
      [
        station("cco/a", { datum: "CD", datums: { LAT: 0.6 }, same_as: ["ea/a"] }),
        station("ea/a", { datum: "STND", datums: { LAT: 2 }, same_as: ["cco/a"] }),
      ],
      [],
      new Map(),
      new Map([["cco/a", { lat_m: 0.6, rms_m: 0.1 }]]),
    );
    assert.equal(stations[0]!.chart_datum, null);
    assert.deepEqual(stations[0]!.chart_refused, ["CD"]);
    assert.equal(pairsToMeasure(stations).length, 1);
  });

  it("takes a pair where one was refused its source's surface and names a linked series' datum", () => {
    // Its source charts to CD, 0.7 m above LAT; the name it has, LAT, was carried in.
    const cco = {
      ...station("cco/a", {
        datum: "CD",
        datums: { LAT: 0.7 },
        datums_source: { LAT: "computed" },
        chart_datum: "LAT",
        same_as: ["ea/a"],
      }),
      chart_refused: ["CD"],
    };
    const ea = station("ea/a", { datum: "STND", datums: { LAT: 2 }, same_as: ["cco/a"] });
    assert.equal(pairsToMeasure([cco, ea]).length, 1);
  });

  /** A station of `id` and an unrelated one beside it, linked, built with slackwater-database's record of the first. */
  const recorded = (
    id: string,
    fields: Partial<StoredStation>,
    record: { id: string; datums: Record<string, number>; chart_datum: string },
    lat_m: number,
  ) =>
    withDatums(
      [
        station(id, { ...fields, same_as: ["test/b"] }),
        station("test/b", { datums: { MSL: -3, MLLW: -2, LAT: -1.8 }, same_as: [id] }),
      ],
      [
        {
          ...record,
          source: { id: id.slice(id.indexOf("/") + 1) },
          latitude: 54,
          longitude: 8,
          license: { commercial_use: true },
          attribution: "credit",
        },
      ],
      new Map(),
      new Map([[id, { lat_m, rms_m: 0.1 }]]),
    ).stations;

  it("takes a pair where slackwater-database names a fixed surface too high and the source's own is named", () => {
    // NOAA's record names CD, 0.7 m above the fit's LAT, so CO-OPS's own MLLW is named and CD is carried.
    const stations = recorded(
      "coops/1",
      { datum: "STND", datums: { MSL: -2, MLLW: -1 } },
      {
        id: "noaa/1",
        datums: { STND: 0, MSL: 2, MLLW: 1, LAT: 0.8, CD: 1.5 },
        chart_datum: "CD",
      },
      -0.8,
    );
    assert.equal(stations[0]!.chart_datum, "MLLW");
    assert.deepEqual(stations[0]!.chart_refused, ["CD"]);
    // CD is the only offset one holds and the other lacks.
    assert.equal(pairsToMeasure(stations).length, 1);
  });

  it("leaves out a pair whose fixed surface stands too high where slackwater-database names another datum", () => {
    // Kartverket's record names LAT, so publish never tries CD, 0.7 m above the fit's LAT, and never carries it.
    const stations = recorded(
      "kartverket/ABC",
      { datum: "CD", datums: { MSL: -1, MLLW: 0 } },
      { id: "kartverket/ABC", datums: { CD: 0, LAT: -0.7, MSL: 1 }, chart_datum: "LAT" },
      0.7,
    );
    assert.equal(stations[0]!.chart_datum, "LAT");
    assert.equal(stations[0]!.chart_refused, undefined);
    assert.deepEqual(pairsToMeasure(stations), []);
  });

  it("leaves out a pair whose only difference is a fixed surface publish doesn't carry", () => {
    // CD stands 0.2 m above LAT, and slackwater-database names LAT: CD is neither named nor refused.
    const cco = station("cco/a", {
      datum: "CD",
      datums: { LAT: 0.2 },
      chart_datum: "LAT",
      same_as: ["ea/a"],
    });
    const ea = station("ea/a", { datum: "STND", datums: { LAT: 2 }, same_as: ["cco/a"] });
    assert.deepEqual(pairsToMeasure([cco, ea]), []);
  });

  it("starts at the open epoch", () => {
    const epochs = [
      open("PNP", { state: "closed", until: "2024-03-01T00:00:00Z" }),
      open("PNP", { id: 2, since: "2024-03-01T00:00:00Z" }),
    ];
    const [pair] = pairsToMeasure([gesla(), pegel({ epochs })]);
    assert.equal(pair!.start, Date.parse("2024-03-01T00:00:00Z"));
  });
});

describe("yearsToMeasure", () => {
  it("takes the years in which both have MIN_HOURS, latest first", () => {
    const [a, b] = [station("gesla/a"), station("pegelonline/b")];
    const hours = new Map([
      ["gesla/a 1 2023", 8760],
      ["pegelonline/b 1 2023", 8760],
      ["gesla/a 1 2024", 8784],
      ["pegelonline/b 1 2024", MIN_HOURS - 1],
      ["gesla/a 1 2025", 8760],
    ]);
    hours.set("gesla/a 1 2021", 8760).set("pegelonline/b 1 2021", 8760);
    assert.deepEqual(
      yearsToMeasure(a, b, Date.UTC(2020, 0, 1), Date.UTC(2026, 0, 1), hours),
      [2023, 2021],
    );
    assert.deepEqual(yearsToMeasure(a, b, Date.UTC(2024, 0, 1), Date.UTC(2026, 0, 1), hours), []);
  });
});

const row = (fields: Partial<LinkOffset> = {}): LinkOffset => ({
  a: "gesla/cux",
  b: "pegelonline/cux",
  a_epoch: 1,
  b_epoch: 1,
  since: "2025-01-01T00:00:00.000Z",
  until: "2026-01-01T00:00:00.000Z",
  hours: 8760,
  offset_m: 5,
  spread_m: 0.004,
  ...fields,
});

describe("linkShifts", () => {
  const stations = [station("gesla/cux"), station("pegelonline/cux")];

  it("gives a pair's shift both ways", () => {
    assert.deepEqual(
      [...linkShifts([row()], stations)],
      [
        ["gesla/cux pegelonline/cux", 5],
        ["pegelonline/cux gesla/cux", -5],
      ],
    );
  });

  it("drops a pair whose months spread too far", () => {
    assert.equal(linkShifts([row({ spread_m: 0.02 })], stations).size, 0);
  });

  it("drops a pair whose stations have moved more than a kilometer apart", () => {
    const moved = [station("gesla/cux"), station("pegelonline/cux", { lat: 54.02 })];
    assert.equal(linkShifts([row()], moved).size, 0);
  });

  it("drops a pair measured in an epoch that is no longer open", () => {
    assert.equal(linkShifts([row({ b_epoch: 2 })], stations).size, 0);
  });
});

describe("withDatums with measured shifts", () => {
  // GESLA's file in the gauge's zero, 5 m above PEGELONLINE's PNP, with MSL and LAT
  // from slackwater-database; PEGELONLINE's NHN shares no reference with it.
  const stations = () => [
    station("gesla/cux", {
      datums: { MSL: -0.193, LAT: 2.071 },
      same_as: ["pegelonline/cux"],
    }),
    station("pegelonline/cux", { datum: "PNP", datums: { NHN: -5.033 }, same_as: ["gesla/cux"] }),
  ];

  it("carries MSL and LAT along a measured pair", () => {
    const shifts = linkShifts([row({ offset_m: 5 })], stations());
    const pegel = withDatums(stations(), [], shifts).stations[1]!;
    // A level of 6.0 m above PNP is 1.0 m in GESLA's zero, 0.807 m above MSL.
    assert.equal(Math.round((6 + pegel.datums.MSL!) * 1e4) / 1e4, 0.807);
    assert.deepEqual(pegel.datums, { NHN: -5.033, MSL: -5.193, LAT: -2.929 });
    assert.equal(pegel.datums_source!.MSL, "computed");
    assert.deepEqual(pegel.datums_attribution, ["credit for gesla/cux"]);
  });

  it("carries through a shared reference before a measured shift", () => {
    const [gesla, pegel] = stations();
    gesla!.datums.NHN = -4.9;
    const shifts = linkShifts([row({ offset_m: 5 })], [gesla!, pegel!]);
    const out = withDatums([gesla!, pegel!], [], shifts).stations[1]!;
    assert.equal(out.datums.MSL, round(-5.033 + 4.9 - 0.193));
  });
});

describe("measureLinks", () => {
  // GESLA's hourly file and PEGELONLINE's six-minute one, 5 m apart, in a local store.
  const pair = () => [
    station("gesla/cux", { datums: { MSL: -0.2 }, same_as: ["pegelonline/cux"] }),
    station("pegelonline/cux", { datum: "PNP", datums: { NHN: -5 }, same_as: ["gesla/cux"] }),
  ];
  const write = async (dir: string, id: string, year: number, rows: Observation[]) => {
    const [source, sourceId] = id.split("/") as [string, string];
    await writeObservations(seriesPath(dir, "levels", source, sourceId, year), rows, "ZERO");
  };
  const years = async (dir: string, rows: [string, number | null, number][]) => {
    for (const source of ["gesla", "pegelonline"])
      await writeYears(
        dir,
        source,
        rows
          .filter(([id]) => id.startsWith(source))
          .map(([id, year, hours]) => ({ id, epoch: year && 1, year, hours, version: "v" })),
      );
  };

  it("measures the latest year that measures, falling back past one that doesn't", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      const y2024 = Date.UTC(2024, 0, 1);
      await write(dir, "gesla/cux", 2024, series(2000, HOUR_MS, 0, y2024));
      await write(dir, "pegelonline/cux", 2024, series(2000, 360_000, 5, y2024));
      // 2025's values are all suspect, so it has hours but doesn't measure.
      const y2025 = Date.UTC(2025, 0, 1);
      await write(dir, "gesla/cux", 2025, series(2000, HOUR_MS, 0, y2025, Flag.suspect));
      await write(dir, "pegelonline/cux", 2025, series(2000, 360_000, 5, y2025));
      await years(dir, [
        ["gesla/cux", 2024, 2000],
        ["pegelonline/cux", 2024, 2000],
        ["gesla/cux", 2025, 2000],
        ["pegelonline/cux", 2025, 2000],
      ]);
      const [row] = (await measureLinks(dir, pair(), 2)).rows;
      assert.equal(row!.since, "2024-01-01T00:00:00.000Z");
      assert.equal(row!.offset_m, 5);
      assert.equal(row!.spread_m, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("passes over years since flagged, however many, to one it can measure", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      const y2022 = Date.UTC(2022, 0, 1);
      await write(dir, "gesla/cux", 2022, series(2000, HOUR_MS, 0, y2022));
      await write(dir, "pegelonline/cux", 2022, series(2000, 360_000, 5, y2022));
      // Three later years all flagged at one station, as an open-ended erratum leaves them.
      for (const y of [2023, 2024, 2025]) {
        await write(dir, "gesla/cux", y, series(2000, HOUR_MS, 0, Date.UTC(y, 0, 1)));
        await write(
          dir,
          "pegelonline/cux",
          y,
          series(2000, 360_000, 5, Date.UTC(y, 0, 1), Flag.suspect),
        );
      }
      for (const [source, flags] of [
        ["gesla", () => [2000, 0, 0, 0, 0]],
        ["pegelonline", (y: number) => (y === 2022 ? [20000, 0, 0, 0, 0] : [0, 0, 0, 20000, 0])],
      ] as const)
        await writeYears(
          dir,
          source,
          [2022, 2023, 2024, 2025].map((year) => ({
            id: `${source}/cux`,
            epoch: 1,
            year,
            hours: 2000,
            flags: flags(year),
            version: "v",
          })),
        );
      const [measured] = (await measureLinks(dir, pair(), 1, [row()])).rows;
      assert.equal(measured?.since, "2022-01-01T00:00:00.000Z");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("counts no try for a year whose usable values are too few, though its counts allow them", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      const y2022 = Date.UTC(2022, 0, 1);
      await write(dir, "gesla/cux", 2022, series(2000, HOUR_MS, 0, y2022));
      await write(dir, "pegelonline/cux", 2022, series(2000, 360_000, 5, y2022));
      // 100 good hours of six-minute values, then flagged: 1,000 good values, over MIN_HOURS in count only.
      for (const y of [2024, 2025]) {
        const from = Date.UTC(y, 0, 1);
        await write(dir, "gesla/cux", y, series(2000, HOUR_MS, 0, from));
        await write(dir, "pegelonline/cux", y, [
          ...series(100, 360_000, 5, from),
          ...series(1900, 360_000, 5, from + 100 * HOUR_MS, Flag.suspect),
        ]);
      }
      await years(
        dir,
        [2022, 2024, 2025].flatMap((y) => [
          ["gesla/cux", y, 2000],
          ["pegelonline/cux", y, 2000],
        ]),
      );
      const [measured] = (await measureLinks(dir, pair(), 1)).rows;
      assert.equal(measured?.since, "2022-01-01T00:00:00.000Z");
      // A third short year, and the pair waits: the years before aren't all read.
      const y2023 = Date.UTC(2023, 0, 1);
      await write(dir, "gesla/cux", 2023, series(2000, HOUR_MS, 0, y2023));
      await write(dir, "pegelonline/cux", 2023, [
        ...series(100, 360_000, 5, y2023),
        ...series(1900, 360_000, 5, y2023 + 100 * HOUR_MS, Flag.suspect),
      ]);
      await years(
        dir,
        [2022, 2023, 2024, 2025].flatMap((y) => [
          ["gesla/cux", y, 2000],
          ["pegelonline/cux", y, 2000],
        ]),
      );
      assert.deepEqual((await measureLinks(dir, pair(), 1)).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("drops last month's row when the counts leave no year to measure", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      const y2025 = Date.UTC(2025, 0, 1);
      await write(dir, "gesla/cux", 2025, series(2000, HOUR_MS, 0, y2025, Flag.suspect));
      await write(dir, "pegelonline/cux", 2025, series(2000, 360_000, 5, y2025));
      for (const [source, flags] of [
        ["gesla", [0, 0, 0, 2000, 0]],
        ["pegelonline", [20000, 0, 0, 0, 0]],
      ] as const)
        await writeYears(dir, source, [
          {
            id: `${source}/cux`,
            epoch: 1,
            year: 2025,
            hours: 2000,
            flags: [...flags],
            version: "v",
          },
        ]);
      assert.deepEqual((await measureLinks(dir, pair(), 1, [row()])).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row for a pair whose files are being rewritten", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      await years(dir, [
        ["gesla/cux", null, 0],
        ["pegelonline/cux", 2025, 8760],
      ]);
      assert.deepEqual(await measureLinks(dir, pair(), 1, [row()]), { rows: [row()], failed: 0 });
      // Nor once its stations are no longer linked.
      const apart = pair().map((s) => ({ ...s, same_as: [] }));
      assert.deepEqual((await measureLinks(dir, apart, 1, [row()])).rows, []);
      // Not once a station has opened a new epoch.
      assert.deepEqual((await measureLinks(dir, pair(), 1, [row({ b_epoch: 2 })])).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps a withheld station's row, which withoutGone takes out", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      // A withheld station leaves its list, so the run can't tell it from one whose list is missing.
      const listed = pair().filter((s) => s.id !== "pegelonline/cux");
      assert.deepEqual((await measureLinks(dir, listed, 1, [row()])).rows, [row()]);
      const shown = (id: string) => id !== "pegelonline/cux";
      assert.deepEqual(withoutGone([row()], listed, shown), []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row when the store has no inventory or list for it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      assert.deepEqual((await measureLinks(dir, pair(), 1, [row()])).rows, [row()]);
      assert.deepEqual((await measureLinks(dir, [], 1, [row()])).rows, [row()]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("keeps last month's row for a pair whose file is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      // The inventories count 2025, but neither file is there.
      await years(dir, [
        ["gesla/cux", 2025, 8760],
        ["pegelonline/cux", 2025, 8760],
      ]);
      assert.deepEqual((await measureLinks(dir, pair(), 1, [row()])).rows, [row()]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("drops last month's row for a pair whose values were read but don't measure", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      const y2025 = Date.UTC(2025, 0, 1);
      await write(dir, "gesla/cux", 2025, series(2000, HOUR_MS, 0, y2025, Flag.suspect));
      await write(dir, "pegelonline/cux", 2025, series(2000, 360_000, 5, y2025));
      await years(dir, [
        ["gesla/cux", 2025, 2000],
        ["pegelonline/cux", 2025, 2000],
      ]);
      assert.deepEqual((await measureLinks(dir, pair(), 1, [row()])).rows, []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the links file", () => {
  it("writes and reads back", async () => {
    const dir = await mkdtemp(join(tmpdir(), "links-"));
    try {
      await writeLinks(dir, [row()]);
      const [back] = await readLinks(dir);
      assert.deepEqual(back, row());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
    assert.deepEqual(await readLinks(join(tmpdir(), "no-such-store")), []);
  });
});

const round = (m: number) => Math.round(m * 1e4) / 1e4;
