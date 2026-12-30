import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  flaggedSpan,
  impossibleDropped,
  medianGap,
  published,
  utcDay,
  type Erratum,
  type StoreReader,
} from "../src/errata.ts";
import { Flag, type Observation, type StoredStation } from "../src/schema.ts";
import {
  checkPublishedErrata,
  errataReader,
  MatchesChangedError,
  StoreReadError,
} from "../src/store/errata-reader.ts";
import {
  writeJsonArray,
  writeObservations,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import { errataPath, seriesPath, stationListPath, stationsPath } from "../src/store/paths.ts";
import {
  MATCHES_DIGEST,
  matchesDigest,
  readMatches,
  writeMatches,
  type DataMatch,
} from "../src/matches.ts";
import { writeYears } from "../src/store/years.ts";

const at = (iso: string) => Date.parse(`${iso}Z`);
const epoch = (id: number, since: string | null, until: string | null) => ({
  id,
  datum: "STND",
  since,
  until,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: 0,
  state: until ? "closed" : "open",
});

describe("errataReader", () => {
  it("reads a station's levels across its epochs and years, in the span only", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    await writeStationList(stationListPath(store, "coops"), [
      {
        id: "coops/1",
        source: "coops",
        source_id: "1",
        datum: "STND",
        products: ["levels"],
        status: "active",
        live: false,
        interval_s: 3600,
        kind: "coastal",
        commercial_use: true,
        epochs: [epoch(1, null, "2021-01-01T00:00:00Z"), epoch(2, "2021-01-01T00:00:00Z", null)],
      } as unknown as StoredStation,
    ]);
    const rows = (times: string[], level: number): Observation[] =>
      times.map((t) => ({ time: at(t), level, flag: Flag.good }));
    await writeObservations(
      seriesPath(store, "levels", "coops", "1", 2020, 1),
      rows(["2020-12-30T23:00", "2020-12-31T12:00"], 1),
      "STND",
    );
    // Left in epoch 1's files past its end, as a split leaves them until `ingest misplaced` runs.
    await writeObservations(
      seriesPath(store, "levels", "coops", "1", 2021, 1),
      rows(["2021-01-01T03:00"], 9),
      "STND",
    );
    await writeObservations(
      seriesPath(store, "levels", "coops", "1", 2021, 2),
      rows(["2021-01-01T06:00", "2021-01-02T00:00"], 2),
      "STND",
    );
    const reader = errataReader(() => store, store);
    const read = await reader.levels("coops/1", "2020-12-31", "2021-01-02");
    assert.deepEqual(
      read.map((o) => [new Date(o.time).toISOString().slice(0, 16), o.level, o.epoch]),
      [
        ["2020-12-31T12:00", 1, 1],
        ["2021-01-01T06:00", 2, 2],
      ],
    );
    assert.equal((await reader.station("coops/1"))?.source_id, "1");
    assert.equal(await reader.station("coops/2"), null);
    await assert.rejects(reader.levels("coops/2", "2021-01-01", "2021-01-02"), /doesn't list/);
    await assert.rejects(reader.levels("coops/1", "2021-01-02", "2021-01-01"), /span/);
    await assert.rejects(reader.station("coops"), /station ID/);

    const entry: Erratum = {
      id: "coops-test",
      source: "coops",
      stations: ["coops/1"],
      since: null,
      until: null,
      handling: "kept",
      error: "A test erratum",
      response: "Keep the first epoch",
      evidence: null,
      reported: null,
      report: null,
      async check(publicReader) {
        const observations = await publicReader.levels("coops/1", "2021-01-01", "2021-01-02");
        assert.deepEqual(
          observations.map((o) => o.level),
          [9],
        );
      },
    };
    const [row] = published([entry]);
    const station = (await reader.station("coops/1"))!;
    const publishedStation = {
      ...station,
      errata: [entry.id],
      epochs: [epoch(1, null, null)],
    } as StoredStation;
    await writeStations(stationsPath(store), [publishedStation]);
    await writeJsonArray(errataPath(store), [{ ...row, evidence: "old" }, row!]);
    await assert.rejects(checkPublishedErrata(store, [entry]), /one current coops-test/);
    await writeJsonArray(errataPath(store), [{ ...row, evidence: "old" }]);
    await assert.rejects(checkPublishedErrata(store, [entry]), /one current coops-test/);
    await writeJsonArray(errataPath(store), [row!, { ...row, id: "coops-unrelated" }]);
    await writeStations(stationsPath(store), [{ ...publishedStation, id: "coops/2", errata: [] }]);
    await assert.rejects(checkPublishedErrata(store, [entry]), /must list coops\/1/);
    await writeStations(stationsPath(store), [publishedStation]);
    await checkPublishedErrata(store, [entry]);
    await writeStations(stationsPath(store), [
      publishedStation,
      { ...publishedStation, id: "coops/2" },
    ]);
    await assert.rejects(checkPublishedErrata(store, [entry]), /unexpected station/);
    const sourceWide = { ...entry, stations: null };
    await writeJsonArray(errataPath(store), published([sourceWide]));
    await assert.rejects(checkPublishedErrata(store, [sourceWide]), /unexpected station/);
    await writeStations(stationsPath(store), [publishedStation]);
    await checkPublishedErrata(store, [sourceWide]);
  });

  it("reads a rejected epoch's files as the epoch before's, which wins a time they share", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    await writeStationList(stationListPath(store, "usgs"), [
      {
        id: "usgs/1",
        source: "usgs",
        source_id: "1",
        datum: "GAGE",
        products: ["levels"],
        status: "active",
        live: false,
        interval_s: 900,
        kind: "river",
        commercial_use: true,
        epochs: [
          { ...epoch(1, null, null), state: "open" },
          { ...epoch(2, "2021-01-01T00:00:00Z", null), state: "rejected" },
        ],
      } as unknown as StoredStation,
    ]);
    const rows = (times: string[], level: number): Observation[] =>
      times.map((t) => ({ time: at(t), level, flag: Flag.good }));
    await writeObservations(
      seriesPath(store, "levels", "usgs", "1", 2021, 1),
      rows(["2021-01-01T03:00", "2021-01-01T06:00"], 1),
      "GAGE",
    );
    await writeObservations(
      seriesPath(store, "levels", "usgs", "1", 2021, 2),
      rows(["2021-01-01T06:00", "2021-01-02T00:00"], 2),
      "GAGE",
    );
    const read = await errataReader(() => store, store).levels(
      "usgs/1",
      "2021-01-01",
      "2021-01-03",
    );
    assert.deepEqual(
      read.map((o) => [new Date(o.time).toISOString().slice(0, 16), o.level, o.epoch]),
      [
        ["2021-01-01T03:00", 1, 1],
        ["2021-01-01T06:00", 1, 1],
        ["2021-01-02T00:00", 2, 2],
      ],
    );
  });

  it("gives a source's counted files by station of stations.parquet, in its published epochs, a rejected one's in its own span", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    const reader = errataReader(() => store, store);
    const station = (id: string, epochs: object[], errata: string[] = []) =>
      ({
        id,
        source: id.split("/")[0],
        source_id: id.split("/")[1],
        datum: "GAGE",
        products: ["levels"],
        status: "active",
        live: false,
        interval_s: 900,
        kind: "river",
        commercial_use: true,
        epochs,
        errata,
      }) as unknown as StoredStation;
    // The list has a split at June that publish hasn't taken yet, the station waiting on its new files.
    await writeStationList(stationListPath(store, "usgs"), [
      station("usgs/1", [
        epoch(1, null, "2021-06-01T00:00:00Z"),
        epoch(3, "2021-06-01T00:00:00Z", null),
      ]),
    ]);
    await writeStations(`${store}/stations.parquet`, [
      station(
        "usgs/1",
        [
          { ...epoch(1, null, null), state: "open" },
          { ...epoch(2, "2021-01-01T00:00:00Z", null), state: "rejected" },
        ],
        ["usgs-fill-values"],
      ),
      station("coops/1", [epoch(1, null, null)]),
    ]);
    // No inventory, so nothing is counted.
    assert.equal(await reader.spanFiles("usgs"), null);
    const counts = Array.from({ length: 12 }, () => 1);
    await writeYears(
      store,
      "usgs",
      [1, 2].map((epoch) => ({
        id: "usgs/1",
        epoch,
        year: 2021,
        hours: 1,
        flags: [1, 0, 0, 0, 0],
        version: "x",
        below_span: counts,
        above_span: counts,
      })),
    );
    const read = await reader.spanFiles("usgs");
    assert.deepEqual(
      read?.files,
      new Map([
        [
          "usgs/1",
          [
            {
              year: 2021,
              window: [-Infinity, Infinity],
              rejected: false,
              below_span: counts,
              above_span: counts,
            },
            {
              year: 2021,
              window: [Date.UTC(2021, 0, 1), Infinity],
              rejected: true,
              below_span: counts,
              above_span: counts,
            },
          ],
        ],
      ]),
    );
    assert.deepEqual(read?.errata, new Map([["usgs/1", ["usgs-fill-values"]]]));
    assert.ok(read!.written > 0 && read!.published > 0);
  });

  it("marks a store it can't read, and reads a missing file as empty", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    mkdirSync(join(store, "coops"), { recursive: true });
    writeFileSync(stationListPath(store, "coops"), "not parquet");
    const reader = errataReader(() => store, store);
    await assert.rejects(reader.station("coops/1"), StoreReadError);
    assert.deepEqual(await reader.rows("missing.parquet"), []);
  });

  it("finds relays on another clock only from the matches.parquet that stations.parquet's publish read", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    const station = (id: string, other: string) =>
      ({ id, source: id.slice(0, id.indexOf("/")), same_as: [other], epochs: [] }) as never;
    const stations = [station("usace/R", "usgs/1"), station("usgs/1", "usace/R")];
    const pair = (confirmed: number): DataMatch => ({
      a: "usace/R",
      b: "usgs/1",
      since: "2024-01-01T00:00:00.000Z",
      until: "2027-01-01T00:00:00.000Z",
      months: 30,
      hours: 20000,
      rms_m: 0.02,
      lag_h: 0,
      lag_rms_m: 0.02,
      reading_months: 30,
      reading_confirmed: confirmed,
      reading_on_time: 0,
    });
    const publish = async () =>
      writeStations(stationsPath(store), stations, {
        [MATCHES_DIGEST]: matchesDigest(await readMatches(store)),
      });
    const reader = errataReader(() => store, store);
    await writeMatches(store, [pair(12)]);
    await publish();
    const read = await reader.relaysOffset();
    assert.deepEqual(
      read.rows.map((r) => r.id),
      ["usace/R", "usgs/1"],
    );
    assert.deepEqual([...read.offsets], [["usace/R", true]]);
    // matches wrote another file since the publish, or the publish recorded none: no judging this run.
    await writeMatches(store, [pair(2)]);
    await assert.rejects(
      reader.relaysOffset(),
      (e) => e instanceof MatchesChangedError && /^matches.parquet isn.t the file/.test(e.message),
    );
    await writeStations(stationsPath(store), stations);
    await assert.rejects(reader.relaysOffset(), MatchesChangedError);
    await publish();
    assert.deepEqual([...(await reader.relaysOffset()).offsets], []);
  });

  it("reads a source's list afresh with its write time, not as an earlier check cached it", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-errata-"));
    const write = (name: string) =>
      writeStationList(stationListPath(store, "coops"), [
        { id: "coops/1", source: "coops", source_id: "1", name, epochs: [] } as never,
      ]);
    await write("before");
    const reader = errataReader(() => store, store);
    assert.equal((await reader.station("coops/1"))!.name, "before");
    await write("after");
    const list = (await reader.list("coops"))!;
    assert.equal(list.stations[0]!.name, "after");
    assert.ok(list.written > 0);
    assert.equal(await reader.list("other"), null);
  });
});

describe("flaggedSpan", () => {
  // Two levels on each day given, flagged as each day says.
  const reader = (days: Record<string, Partial<Observation>>): StoreReader => ({
    async levels(_id, since, until) {
      return Object.entries(days)
        .filter(([d]) => d >= since && d < until)
        .sort(([a], [b]) => a.localeCompare(b))
        .flatMap(([d, day]) =>
          [0, 12].map((h) => ({
            time: at(`${d}T${String(h).padStart(2, "0")}:00`),
            level: 1,
            flag: Flag.good,
            epoch: 1,
            ...day,
          })),
        );
    },
    station: async () => null,
    rows: async () => [],
    list: async () => null,
    written: async () => null,
    relaysOffset: async () => ({ rows: [], offsets: new Map() }),
    spanFiles: async () => null,
  });
  const entry = { id: "coops-x", stations: ["coops/1"], since: "2020-01-01", until: "2020-02-01" };
  const suspect = { flag: Flag.suspect };

  it("passes a span flagged at both ends and clear either side", async () => {
    await flaggedSpan(
      reader({ "2020-01-01": suspect, "2020-01-31": suspect, "2019-12-31": {}, "2020-02-01": {} }),
      entry,
    );
  });

  it("fails a level left unflagged on any day of the span", async () => {
    for (const lost of ["2020-01-02", "2020-01-16", "2020-01-30"])
      await assert.rejects(
        flaggedSpan(reader({ "2020-01-01": suspect, [lost]: {}, "2020-01-31": suspect }), entry),
        new RegExp(`2 of coops/1's 6 levels from 2020-01-01 to 2020-02-01, the first on ${lost}`),
      );
  });

  it("leaves the source's own suspect flags outside the span to the source", async () => {
    await flaggedSpan(
      reader({
        "2020-01-01": suspect,
        "2020-01-31": suspect,
        "2020-02-01": { flag: Flag.suspect, source_flag: Flag.suspect },
        // Stored before source_flag was kept.
        "2019-12-31": { flag: Flag.suspect },
      }),
      entry,
    );
  });

  it("fails an end left unflagged, a span flagged past its end, or no values at all", async () => {
    await assert.rejects(
      flaggedSpan(reader({ "2020-01-01": suspect, "2020-01-31": {} }), entry),
      /aren't suspect/,
    );
    await assert.rejects(
      flaggedSpan(
        reader({
          "2020-01-01": suspect,
          "2020-01-31": suspect,
          "2020-02-01": { flag: Flag.suspect, source_flag: Flag.good },
        }),
        entry,
      ),
      /outside the span/,
    );
    await assert.rejects(flaggedSpan(reader({}), entry), /no coops/);
    await assert.rejects(
      flaggedSpan(reader({}), { ...entry, since: null, until: null }),
      /no span/,
    );
  });
});

describe("utcDay", () => {
  it("refuses a day that doesn't exist", () => {
    assert.equal(utcDay("2024-02-29"), at("2024-02-29T00:00"));
    assert.throws(() => utcDay("2023-04-31"), /isn't a UTC day/);
    assert.throws(() => utcDay("2023-4-1"), /isn't a UTC day/);
    assert.throws(() => utcDay("2023-13-01"), /isn't a UTC day/);
  });
});

describe("impossibleDropped", () => {
  const year = (levels: [number, Flag][]): StoreReader => ({
    levels: async () =>
      levels.map(([level, flag], i) => ({
        time: at("2020-01-01T00:00") + i * 3_600_000,
        level,
        flag,
        epoch: 1,
      })),
    station: async () => null,
    rows: async () => [],
    list: async () => null,
    written: async () => null,
    relaysOffset: async () => ({ rows: [], offsets: new Map() }),
    spanFiles: async () => null,
  });

  it("passes a year without impossible levels, or one of nothing else flagged bad", async () => {
    await impossibleDropped(year([[1, Flag.good]]), "cdec/DLC", 2020);
    await impossibleDropped(year([[-30479.695, Flag.bad]]), "cdec/DLC", 2020);
  });

  it("fails one kept beside possible levels, one not flagged bad, or an empty year", async () => {
    await assert.rejects(
      impossibleDropped(
        year([
          [1, Flag.good],
          [-30479.695, Flag.bad],
        ]),
        "cdec/DLC",
        2020,
      ),
      /beside possible/,
    );
    await assert.rejects(
      impossibleDropped(year([[-30479.695, Flag.good]]), "cdec/DLC", 2020),
      /not flagged bad/,
    );
    await assert.rejects(impossibleDropped(year([]), "cdec/DLC", 2020), /no cdec/);
  });
});

describe("medianGap", () => {
  // `n` hourly levels from 2020-01-01 for each station, the first `level`, the second that plus `by`.
  const reader = (n: number, by: number, step = 3_600_000): StoreReader => ({
    async levels(id) {
      return Array.from({ length: n }, (_, i) => ({
        time: at("2020-01-01T00:00") + i * step,
        level: 1 + (id === "b" ? by : 0),
        flag: Flag.good,
        epoch: 1,
      }));
    },
    station: async () => null,
    rows: async () => [],
    list: async () => null,
    written: async () => null,
    relaysOffset: async () => ({ rows: [], offsets: new Map() }),
    spanFiles: async () => null,
  });

  it("is the other station's level minus the first's", async () => {
    assert.equal(
      Math.round((await medianGap(reader(300, -0.05), "a", "b", "2020-01-01", "2020-02-01")) * 100),
      -5,
    );
  });

  it("refuses fewer than 300 shared hours", async () => {
    await assert.rejects(
      medianGap(reader(299, 0), "a", "b", "2020-01-01", "2020-02-01"),
      /share only 299 hours/,
    );
  });

  it("counts distinct UTC hours of exact matches and takes the median of all matched readings", async () => {
    const sixMinutes = 360_000;
    const compare = (r: StoreReader) => medianGap(r, "a", "b", "2020-01-01", "2020-02-01");
    await assert.rejects(compare(reader(300, 0.5, sixMinutes)), /share only 30 hours/);
    await assert.rejects(compare(reader(2990, 0.5, sixMinutes)), /share only 299 hours/);
    const mixed = reader(300, 0);
    const hourly = mixed.levels;
    mixed.levels = async (id, since, until) => {
      const rows = await hourly(id, since, until);
      // The first 40 hours also have nine pairs each with a different offset.
      return rows.flatMap((row, i) => [
        row,
        ...Array.from({ length: i < 40 ? 9 : 0 }, (_, j) => ({
          ...row,
          time: row.time + (j + 1) * sixMinutes,
          level: id === "a" ? 1 : 1.5,
        })),
      ]);
    };
    assert.equal(await compare(mixed), 0.5);
    // The final hour has a reading in both records, at different instants.
    mixed.levels = async (id, since, until) => {
      const rows = await hourly(id, since, until);
      if (id === "b") rows.at(-1)!.time += sixMinutes;
      return [...rows, ...rows];
    };
    await assert.rejects(compare(mixed), /share only 299 hours/);
  });
});
