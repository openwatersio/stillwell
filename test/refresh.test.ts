import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { writeSteps } from "../src/store/days.ts";
import type { StepRule } from "../src/zero-steps.ts";
import { DuckDBInstance } from "@duckdb/node-api";
import { epochKey } from "../src/epochs.ts";
import {
  checkFile,
  exists,
  publishedSources,
  readChecksHistory,
  readMetadata,
  readRows,
  readStationList,
  writeObservations,
  writeRecent,
  writeJson,
  writeRows,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import {
  boundsPath,
  errataPath,
  historyDir,
  offsetsPath,
  checksHistoryPath,
  checksPath,
  fitsPath,
  recentDayPath,
  foldsPath,
  recentDays,
  seriesPath,
  sourcesPath,
  fitDatumsPath,
  stationListPath,
  stationsPath,
  yearsPath,
  stepsPath,
} from "../src/store/paths.ts";
import { OUT_OF_SPAN, type Erratum } from "../src/errata.ts";
import { HISTORY_KEPT } from "../src/checks-history.ts";
import { KINDS } from "../src/kinds.ts";
import { POSITIONS } from "../src/positions.ts";
import { LINKS, PREFER, UNLINKS } from "../src/same-as.ts";
import { MATCHES_DIGEST, matchesDigest, readMatches, writeMatches } from "../src/matches.ts";
import { commitYears, writeYears } from "../src/store/years.ts";
import { JUDGE, RULES, writeAnalysis } from "../src/store/analysis.ts";
import { ERRATA_SCHEMA, FILES, columnTypes, dataPackage } from "../src/store/files.ts";
import {
  describeReport,
  listOf,
  needsPerson,
  publishStations,
  Refused,
  refreshSource,
  startedListOf,
  stationsToMeasure,
  toMeasure,
} from "../src/refresh.ts";
import { sources as registry } from "../src/sources/index.ts";
import { loadCatalog } from "../workers/api/store.ts";
import * as pegelonline from "../src/sources/pegelonline/index.ts";
import {
  datumsDigest,
  datumsVersion,
  FROM_LAST_YEAR_M,
  writeFitDatums,
  type FitDatums,
} from "../src/fit/datums.ts";
import { engineVersion, type Fit } from "../src/fit/fit.ts";
import { emptyInputs } from "../src/fit/series.ts";
import { writeFits } from "../src/fit/store.ts";
import type { SourceComparison } from "../src/fit/datum-checks.ts";
import {
  Flag,
  type Kind,
  type ListedStation,
  type StoredStation,
  type Overrides,
  type Source,
  type SourceMetadata,
} from "../src/schema.ts";

const metadata: SourceMetadata = {
  id: "test",
  name: "Test",
  url: "https://example.org",
  license: {
    id: "CC0-1.0",
    name: "CC0",
    url: "https://example.org",
    commercial_use: true,
    redistribution: true,
  },
  attribution: "Test",
  contact: { url: "https://example.org/contact" },
  hourly: true,
  finalizes: true,
};

const listed = (code: string, fields: Partial<ListedStation> = {}): ListedStation => ({
  id: `test/${code}`,
  source: "test",
  source_id: code,
  name: code,
  lat: 1,
  lon: 2,
  country_code: null,
  kind: null,
  interval_s: 600,
  datum: "NAP",
  datums: {},
  products: ["levels"],
  first: null,
  last: null,
  license: "CC0-1.0",
  commercial_use: true,
  attribution: "Test",
  tide_station: null,
  same_as: [],
  status: "active",
  live: true,
  min_interval_s: null,
  source_url: null,
  ...fields,
});

const sourceOf = (stations: ListedStation[], overrides?: Overrides): Source => ({
  metadata,
  overrides,
  stations: async () => stations,
});

// The real link decisions name stations these lists don't have, which would report them as dropped.
const DECISIONS = [...LINKS];
const APART = [...UNLINKS];
const PREFERRED = { ...PREFER };
before(() => {
  LINKS.splice(0);
  UNLINKS.splice(0);
  for (const id of Object.keys(PREFER)) delete PREFER[id];
});
after(() => {
  LINKS.push(...DECISIONS);
  UNLINKS.push(...APART);
  Object.assign(PREFER, PREFERRED);
});

const NOW = "2026-11-05T00:00:00Z";
const LATER = "2026-12-05T00:00:00Z";

/** Today's daily file, which a refresh reads as it runs. */
const todayFile = (root: string) => recentDayPath(root, "test", recentDays(Date.now(), 1)[0]!);

describe("refreshSource", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "store-"));
  });
  afterEach(() => rm(store, { recursive: true }));

  it("moves the stations POSITIONS names, and reports one the source has moved", async () => {
    const uhslc = (fields: Partial<ListedStation>[]): Source => ({
      metadata: { ...metadata, id: "uhslc" },
      stations: async () =>
        Object.entries(POSITIONS)
          .filter(([id]) => id.startsWith("uhslc/"))
          .map(([id, { served }], i) =>
            listed(id.slice(6), { id, source: "uhslc", ...served, ...fields[i] }),
          ),
    });
    const { stations } = await refreshSource(store, uhslc([]), { now: NOW });
    assert.deepEqual(
      stations.find((s) => s.id === "uhslc/290a")!.lat,
      POSITIONS["uhslc/290a"]!.at.lat,
    );
    const moved = await refreshSource(store, uhslc([{ lat: 0 }]), { now: LATER });
    const id = Object.keys(POSITIONS).find((k) => k.startsWith("uhslc/"))!;
    assert.equal(moved.stations.find((s) => s.id === id)!.lat, 0);
    assert.match(moved.report.positions.join(), new RegExp(`^${id} is now at 0,`));
    assert.match(describeReport(moved.report).join("\n"), /check its entry in POSITIONS/);
  });

  it("gives the stations KINDS names their kind, and reports one the source now gives another", async () => {
    const rws = (kind: Kind | null): Source => ({
      metadata: { ...metadata, id: "rws" },
      stations: async () =>
        Object.keys(KINDS)
          .filter((id) => id.startsWith("rws/"))
          .map((id) => listed(id.slice(4), { id, source: "rws", kind })),
    });
    const { stations, report } = await refreshSource(store, rws(null), { now: NOW });
    assert.equal(stations.find((s) => s.id === "rws/uithuizerwad")!.kind, "coastal");
    assert.deepEqual(report.kinds, []);
    const changed = await refreshSource(store, rws("lake"), { now: LATER });
    assert.equal(changed.stations.find((s) => s.id === "rws/uithuizerwad")!.kind, "lake");
    assert.match(changed.report.kinds.join(), /rws\/uithuizerwad is now lake by its source/);
    assert.ok(needsPerson(changed.report));
    assert.match(describeReport(changed.report).join("\n"), /remove its entry from KINDS/);
    // The source's kind stays, and stays reported, run after run.
    const again = await refreshSource(store, rws("lake"), { now: "2027-01-05T00:00:00Z" });
    assert.equal(again.stations.find((s) => s.id === "rws/uithuizerwad")!.kind, "lake");
    assert.match(again.report.kinds.join(), /rws\/uithuizerwad is now lake by its source/);
  });

  it("writes a source's first list, then snapshots it before the next", async () => {
    const first = await refreshSource(store, sourceOf([listed("a"), listed("b")]), { now: NOW });
    assert.deepEqual(first.report.added, ["test/a", "test/b"]);
    assert.equal((await readStationList(stationListPath(store, "test")))!.length, 2);

    const next = await refreshSource(store, sourceOf([listed("a", { name: "Ay" })]), {
      now: LATER,
    });
    assert.deepEqual(next.report.retired, ["test/b"]);
    assert.deepEqual(next.report.changed, [
      { id: "test/a", fields: ["name"] },
      { id: "test/b", fields: ["live", "status"] },
    ]);
    const history = (await readdir(historyDir(store, "test"))).sort();
    assert.deepEqual(history, [
      "2026-11-05T000000Z.json",
      "2026-11-05T000000Z.parquet",
      "2026-12-05T000000Z.json",
      "2026-12-05T000000Z.parquet",
    ]);
    // Each snapshot is the list as its refresh started: none, then the first.
    assert.deepEqual(await readStationList(join(historyDir(store, "test"), history[1]!)), []);
    const snapshot = await readStationList(join(historyDir(store, "test"), history[3]!));
    assert.deepEqual(
      snapshot!.map((s) => [s.id, s.name, s.status]),
      [
        ["test/a", "a", "active"],
        ["test/b", "b", "active"],
      ],
    );
  });

  it("gives a source whose history comes in today's reference first epochs with no start", async () => {
    const reference = { id: "2019-11-01", since: "2019-11-02" };
    const source = {
      ...sourceOf([listed("a", { reference })]),
      metadata: { ...metadata, archive: "current" as const },
    };
    await refreshSource(store, source, { now: NOW });
    const [epoch] = (await readStationList(stationListPath(store, "test")))![0]!.epochs;
    assert.deepEqual([epoch!.since, epoch!.reference_since], [null, "2019-11-02T00:00:00Z"]);
  });

  it("refuses to start over when the list is gone but its history isn't", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await rm(stationListPath(store, "test"));
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a")]), { now: LATER }),
      (e) => e instanceof Refused && /history for test but no list/.test(e.message),
    );
  });

  it("refuses to start a list over a daily file the store already has", async () => {
    await writeRecent(todayFile(store), [
      [{ station: "test/a", time: Date.parse(NOW), level: 1, flag: Flag.good, epoch: 1 }],
    ]);
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a")]), { now: NOW }),
      /has test series but no list or history/,
    );
  });

  it("refuses to start a list over the source's series already in the store", async () => {
    await writeObservations(
      seriesPath(store, "levels", "test", "a", 2024),
      [{ time: Date.parse(NOW), level: 1, flag: Flag.good }],
      "NAP",
    );
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a")]), { now: NOW }),
      (e) => e instanceof Refused && /has test series but no list or history/.test(e.message),
    );
  });

  it("refuses to start a list for a source the published stations name, as in a store laid out by type", async () => {
    // The published list has one key in every layout; the source's own list sits where an older layout put it.
    const { stations } = await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeStations(stationsPath(store), stations);
    await rm(dirname(stationListPath(store, "test")), { recursive: true });
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a")]), { now: LATER }),
      (e) => e instanceof Refused && /names test but there's no list/.test(e.message),
    );
  });

  it("refuses to start a list for a source whose list sits where a store laid out by type keeps it", async () => {
    // A store never published has no stations.parquet, only the source's list at its type-first key.
    await mkdir(join(store, "stations"), { recursive: true });
    await writeFile(join(store, "stations", "test.parquet"), "");
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a")]), { now: NOW }),
      (e) => e instanceof Refused && /laid out by type names test/.test(e.message),
    );
    await assert.rejects(startedListOf(store, sourceOf([])), /laid out by type names test/);
  });

  it("refuses a list that shrank sharply or came back empty", async () => {
    const many = Array.from({ length: 30 }, (_, i) => listed(String(i)));
    await refreshSource(store, sourceOf(many), { now: NOW });
    await assert.rejects(
      refreshSource(store, sourceOf(many.slice(0, 10)), { now: LATER }),
      /lists 10 stations, down from 30/,
    );
    await assert.rejects(refreshSource(store, sourceOf([]), { now: LATER }), /listed no stations/);
    // A new source's first fetch can't be empty either.
    const other = { ...sourceOf([]), metadata: { ...metadata, id: "other" } };
    await assert.rejects(refreshSource(store, other, { now: NOW }), /listed no stations/);
    // Nor one whose stations all lack the datum a new station needs.
    const nameless = {
      ...sourceOf([
        listed("a", { id: "other/a", source: "other", datum: null as unknown as string }),
      ]),
      metadata: { ...metadata, id: "other" },
    };
    await assert.rejects(refreshSource(store, nameless, { now: NOW }), /no stations with a datum/);
  });

  it("keeps the stored list when the same IDs lose most of their active gauges", async () => {
    const gauges = Array.from({ length: 60 }, (_, i) =>
      listed(String(i), { status: i < 30 ? "active" : "inactive", live: false }),
    );
    await refreshSource(store, sourceOf(gauges), { now: NOW });
    const path = stationListPath(store, "test");
    const original = await readStationList(path);
    // Newly active gauges cannot vouch for the ones that lost their status.
    for (const activateOthers of [false, true]) {
      const next = gauges.map((station, i) =>
        listed(station.source_id, {
          status: i < 10 || (activateOthers && i >= 40) ? "active" : "inactive",
          live: false,
        }),
      );
      await assert.rejects(refreshSource(store, sourceOf(next), { now: LATER }), Refused);
      assert.deepEqual(await readStationList(path), original);
    }
  });

  it("counts each previous ID once and refuses conflicting duplicates", async () => {
    const first = listed("a");
    const gauges = [first, ...Array.from({ length: 19 }, (_, i) => listed(String(i)))];
    const path = stationListPath(store, "test");
    const { stations } = await refreshSource(store, sourceOf(gauges), { now: NOW });
    await writeStationList(path, [
      ...stations,
      ...Array(19).fill(stations.find((s) => s.id === first.id)),
    ]);
    await assert.rejects(refreshSource(store, sourceOf([first]), { now: LATER }), /down from 20/);
    const duplicate = listed("a", { status: "inactive", live: false });
    await assert.rejects(
      refreshSource(store, sourceOf([...gauges, duplicate]), { now: LATER }),
      /duplicate.*test\/a/i,
    );
  });

  it("counts only the previous live gauges still active and live", async () => {
    const gauges = Array.from({ length: 60 }, (_, i) => listed(String(i), { live: i < 30 }));
    await refreshSource(store, sourceOf(gauges), { now: NOW });
    const next = gauges.map((station, i) =>
      listed(station.source_id, {
        status: i >= 10 && i < 30 ? "inactive" : "active",
        live: true,
      }),
    );
    await assert.rejects(refreshSource(store, sourceOf(next), { now: LATER }), /live stations/);
    // Keeping exactly half is within the limit.
    await refreshSource(store, sourceOf(gauges.map((s, i) => ({ ...s, live: i < 15 }))), {
      now: LATER,
    });
  });

  it("refuses a station from another source", async () => {
    await assert.rejects(
      refreshSource(store, sourceOf([listed("a", { source: "rws", id: "rws/a" })]), { now: NOW }),
      /rws\/a isn't a test station/,
    );
  });

  it("lists a station whose commercial use differs from its source's default", async () => {
    await refreshSource(store, sourceOf([listed("a", { commercial_use: false })]), { now: NOW });
    const [a] = (await readStationList(stationListPath(store, "test")))!;
    assert.equal(a!.commercial_use, false);
  });

  it("refuses many datum changes at once until --accept-epochs accepts them", async () => {
    const stations = Array.from({ length: 10 }, (_, i) => listed(String(i)));
    await refreshSource(store, sourceOf(stations), { now: NOW });
    const moved = stations.map((s) => ({ ...s, datum: "MSL" }));
    await assert.rejects(
      refreshSource(store, sourceOf(moved), { now: LATER }),
      /10 stations changed datum at once \(limit 5\)/,
    );
    const { report } = await refreshSource(store, sourceOf(moved), {
      now: LATER,
      acceptEpochs: true,
    });
    assert.equal(report.epochs.filter((e) => e.event === "opened").length, 10);
  });

  it("opens any number of the source's own splits at once", async () => {
    const stations = Array.from({ length: 10 }, (_, i) => listed(String(i)));
    const splits = Object.fromEntries(
      stations.map((s) => [s.id, [{ since: "2020-03-06", note: "the zero moved" }]]),
    );
    // A first refresh opens them too, for stations the list doesn't have yet.
    const first = await refreshSource(`${store}/new`, sourceOf(stations, { splits }), { now: NOW });
    assert.equal(first.report.epochs.length, 10);
    await refreshSource(store, sourceOf(stations), { now: NOW });
    const { report } = await refreshSource(store, sourceOf(stations, { splits }), { now: LATER });
    assert.equal(report.epochs.filter((e) => e.event === "opened").length, 10);
    // A change the source reports counts, split stations among them.
    await assert.rejects(
      refreshSource(
        store,
        sourceOf(
          stations.map((s) => ({ ...s, datum: "MSL" })),
          { splits },
        ),
        { now: "2027-01-05T00:00:00Z" },
      ),
      /10 stations changed datum at once \(limit 5\)/,
    );
  });

  it("numbers a new epoch above any epoch files already in the store", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    // Files from an epoch 3 that a restored list no longer knows about.
    await writeObservations(
      seriesPath(store, "levels", "test", "a", 2026, 3),
      [{ time: Date.parse(NOW), level: 1, flag: Flag.good }],
      "MSL",
    );
    const { stations } = await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })]), {
      now: LATER,
    });
    assert.deepEqual(
      stations[0]!.epochs.map((e) => [e.id, e.datum]),
      [
        [1, "NAP"],
        [4, "MSL"],
      ],
    );
  });

  it("counts a field a stored station leaves out as null, not a change", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    const { report } = await refreshSource(
      store,
      sourceOf([{ ...listed("a"), series_end: null } as ListedStation]),
      { now: LATER },
    );
    assert.deepEqual(report.changed, []);
  });

  it("tells a station the source retired itself from one it stopped listing", async () => {
    await refreshSource(store, sourceOf([listed("a"), listed("b")]), { now: NOW });
    const { report } = await refreshSource(store, sourceOf([listed("a", { status: "inactive" })]), {
      now: LATER,
    });
    assert.deepEqual([report.retired, report.withdrawn], [["test/a", "test/b"], ["test/a"]]);
  });

  it("doesn't count a GESLA record it drops for another gauge's values as withdrawn", async () => {
    const uddevalla = {
      id: "gesla/uddevalla-2541-swe-smhi",
      source: "gesla",
      source_id: "uddevalla-2541-swe-smhi",
    };
    const gesla = (station: ListedStation): Source => ({
      ...sourceOf([station]),
      metadata: { ...metadata, id: "gesla" },
    });
    await refreshSource(store, gesla(listed("a", uddevalla)), { now: NOW });
    const { report } = await refreshSource(
      store,
      gesla(listed("a", { ...uddevalla, status: "inactive", products: [] })),
      { now: LATER },
    );
    assert.deepEqual([report.retired, report.withdrawn], [["gesla/uddevalla-2541-swe-smhi"], []]);
  });

  it("numbers a new epoch above files for a product the station no longer lists", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeObservations(
      seriesPath(store, "predictions", "test", "a", 2026, 2),
      [{ time: Date.parse(NOW), level: 1, flag: Flag.good }],
      "NAP",
    );
    const { stations } = await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })]), {
      now: LATER,
    });
    assert.deepEqual(
      stations[0]!.epochs.map((e) => e.id),
      [1, 3],
    );
  });

  it("numbers a new epoch above an epoch only a daily file still has", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    // Rows from an epoch 2 that a restored list no longer knows about.
    await writeRecent(todayFile(store), [
      [{ station: "test/a", time: Date.parse(NOW), level: 1, flag: Flag.good, epoch: 2 }],
    ]);
    const { stations } = await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })]), {
      now: LATER,
    });
    assert.deepEqual(
      stations[0]!.epochs.map((e) => e.id),
      [1, 3],
    );
  });

  it("numbers a station new to the list above epoch files already in the store", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeObservations(
      seriesPath(store, "levels", "test", "b", 2026, 2),
      [{ time: Date.parse(NOW), level: 1, flag: Flag.good }],
      "NAP",
    );
    const { stations } = await refreshSource(store, sourceOf([listed("a"), listed("b")]), {
      now: LATER,
    });
    assert.deepEqual(
      stations.map((s) => s.epochs.map((e) => e.id)),
      [[1], [3]],
    );
  });

  it("finds epoch files for many new stations with one listing per product", async () => {
    // The source has a list, so the epoch-3 files aren't another list's lost series.
    await refreshSource(store, sourceOf([listed("x")]), { now: NOW });
    await writeObservations(
      seriesPath(store, "levels", "test", "7", 2026, 3),
      [{ time: Date.parse(NOW), level: 1, flag: Flag.good }],
      "NAP",
    );
    const many = Array.from({ length: 60 }, (_, i) => listed(String(i)));
    const { stations } = await refreshSource(store, sourceOf([listed("x"), ...many]), {
      now: LATER,
    });
    const ids = new Map(stations.map((s) => [s.source_id, s.epochs.map((e) => e.id)]));
    assert.deepEqual([ids.get("7"), ids.get("8")], [[4], [1]]);
  });

  it("applies a decision on an epoch from the source's overrides", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })]), { now: LATER });
    const overrides = {
      epochs: { [epochKey("test/a", LATER)]: { reject: true, note: "the adapter misread it" } },
    };
    const { stations } = await refreshSource(
      store,
      sourceOf([listed("a", { datum: "MSL" })], overrides),
      { now: "2027-01-05T00:00:00Z" },
    );
    assert.deepEqual(
      stations[0]!.epochs.map((e) => [e.datum, e.state]),
      [
        ["NAP", "open"],
        ["MSL", "rejected"],
      ],
    );
    assert.equal(stations[0]!.datum, "NAP");
  });

  it("keeps Wachendorf on one epoch, by PEGELONLINE's override (#72)", async () => {
    const wachendorf = (reference: { id: string; since: string } | null) =>
      listed("3500031", {
        id: "pegelonline/3500031",
        source: "pegelonline",
        datum: "PNP",
        datums: { NHN: 12.77 },
        reference,
      });
    const as = (station: ListedStation): Source => ({
      ...pegelonline.source,
      stations: async () => [station],
    });
    // The first refresh to list it didn't read the zero's date; the next one did.
    await refreshSource(store, as(wachendorf(null)), { now: "2026-11-05T14:12:26Z" });
    const { stations } = await refreshSource(
      store,
      as(wachendorf({ id: "2026-06-18", since: "2026-06-19" })),
      { now: "2026-11-06T22:10:13Z" },
    );
    assert.deepEqual(
      stations[0]!.epochs.map((e) => [e.since, e.state]),
      [
        [null, "open"],
        ["2026-06-18T23:00:00Z", "rejected"],
      ],
    );
  });
});

const MARK = {
  station: "",
  epoch: 1 as number | null,
  rule: "scanned" as const,
  since: null,
  before: null,
  step_m: null,
  threshold_m: null,
};

describe("publishStations", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "store-"));
    // Scanned for zero steps, with none found, unless a test says otherwise.
    for (const source of ["test", "other"])
      await writeSteps(
        store,
        source,
        ["a", "b", "c", "x", "far", "3500031"].flatMap((id) =>
          [1, 2, 3].map((epoch) => ({ ...MARK, station: `${source}/${id}`, epoch })),
        ),
      );
  });
  afterEach(() => rm(store, { recursive: true }));

  it("doesn't wait for days an override lists as withdrawn", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    const path = seriesPath(store, "levels", "test", "a", 2025, 1);
    const rows = [Date.parse("2025-03-01"), Date.parse("2025-08-01")].map((time) => ({
      time,
      level: 1,
      flag: Flag.good,
    }));
    await commitYears(
      store,
      "test",
      [],
      new Map([[path, await writeObservations(path, rows, "NAP")]]),
    );
    await publishStations(store, [sourceOf([])], ["test"], []);
    const splits = { "test/a": [{ since: "2025-06-01", note: "moved" }] };
    await refreshSource(store, sourceOf([listed("a")], { splits }), { now: NOW });
    const waiting = async (withdrawn?: Record<string, [string, string][]>) => {
      const source = sourceOf([], { splits, withdrawn });
      const result = await publishStations(store, [source], ["test"], []);
      assert.ok("waiting" in result);
      return result.waiting.has("test/a");
    };
    assert.equal(await waiting(), true);
    // Its zero steps, scanned on the list's epochs, aren't those of the epochs it's published on.
    const unscanned = await publishStations(store, [sourceOf([], { splits })], ["test"], []);
    assert.ok("checks" in unscanned);
    assert.deepEqual(
      unscanned.checks.rows.filter((r) => r.finding === "steps_unscanned").map((r) => r.stations),
      [["test/a"]],
    );
    assert.equal(await waiting({ "test/a": [["2025-08-01", "2025-08-02"]] }), false);
  });

  it("keeps a station's published epochs until a backfill writes its new ones", async () => {
    await refreshSource(store, sourceOf([listed("a", { datums: { NHN: 1.2 } })]), { now: NOW });
    const file = (year: number, epoch: number) =>
      seriesPath(store, "levels", "test", "a", year, epoch);
    // Hourly values, kept in the inventory as backfill and compaction keep it.
    const write = async (year: number, epoch: number, from: string, to: string) => {
      const rows = [];
      for (let t = Date.parse(from); t < Date.parse(to); t += 3_600_000)
        rows.push({ time: t, level: 1, flag: Flag.good });
      const stats = await writeObservations(file(year, epoch), rows, "NAP");
      await commitYears(store, "test", [], new Map([[file(year, epoch), stats]]));
    };
    await write(2025, 1, "2025-01-01", "2026-01-01");
    await write(2026, 1, "2026-01-01", "2026-11-04");
    await publishStations(store, [sourceOf([])], ["test"], []);
    const published = async () => {
      const catalog = await loadCatalog({
        async get(key) {
          assert.equal(key, "stations.parquet");
          const bytes = new Uint8Array(await readFile(join(store, key)));
          return { size: bytes.length, etag: "published", arrayBuffer: async () => bytes.buffer };
        },
      });
      const station = catalog.get("test/a")!;
      const conversions = [...station.offsets].flatMap(([epoch, offsets]) =>
        [...offsets].map(([datum, offset_m]) => ({ station: station.id, epoch, datum, offset_m })),
      );
      // Compare the API's offsets with the published file on both sides of the split,
      // including while the old epochs are still the ones readers must use.
      assert.deepEqual(conversions, await readRows(offsetsPath(store)));
      const row = (await readStationList(stationsPath(store)))!.find((s) => s.id === "test/a")!;
      return {
        epochs: row.epochs.map((e) => [e.id, e.since, e.until, e.state]),
        datums: row.datums,
      };
    };
    const before = { epochs: [[1, null, null, "open"]], datums: { NHN: 1.2 } };
    assert.deepEqual(await published(), before);

    // A split from June 2025 with offsets measured on the new zero, which a refresh writes to the
    // list before any backfill.
    const split = sourceOf([listed("a", { datums: { NHN: 1.5 } })], {
      splits: { "test/a": [{ since: "2025-06-01", note: "moved", new_offsets: true }] },
    });
    await refreshSource(store, split, { now: NOW });
    const waiting = async () => {
      const result = await publishStations(store, [split], ["test"], []);
      assert.ok("waiting" in result);
      return result.waiting.get("test/a") ?? null;
    };
    // The published epoch keeps its own offsets, not the new zero's.
    assert.match((await waiting())!, /epoch 2 has no 2025 file/);
    assert.deepEqual(await published(), before);
    // Compaction's recent values in the new epoch, and a backfill that stopped after 2025.
    await write(2026, 2, "2026-10-29", "2026-11-04");
    await write(2025, 2, "2025-06-03", "2026-01-01");
    assert.match((await waiting())!, /epoch 2's 2025 file doesn't reach from 2025-06-01/);
    // Within a day of the split, as where a source leaves out the hours after a step.
    await write(2025, 2, "2025-06-01T06:00:00Z", "2026-01-01");
    assert.match((await waiting())!, /epoch 2's 2026 file doesn't reach from 2026-01-01/);
    assert.deepEqual(await published(), before);
    // The rest of 2026, as a backfill to the present writes it.
    await write(2026, 2, "2026-01-01", "2026-11-04");
    assert.equal(await waiting(), null);
    assert.deepEqual(await published(), {
      epochs: [
        [1, null, "2025-06-01T00:00:00Z", "closed"],
        [2, "2025-06-01T00:00:00Z", null, "open"],
      ],
      datums: { NHN: 1.5 },
    });
  });

  it("gives commercial_use in sources.json as true only where every station allows it", async () => {
    const published = async (stations: ListedStation[]) => {
      await refreshSource(store, sourceOf(stations), { now: NOW });
      await publishStations(store, [sourceOf([])], ["test"], []);
      const [source] = JSON.parse(await readFile(sourcesPath(store), "utf8"));
      return source;
    };
    assert.equal(
      (await published([listed("a"), listed("b", { lat: 40 })])).license.commercial_use,
      true,
    );
    const mixed = await published([listed("a"), listed("b", { commercial_use: false, lat: 40 })]);
    assert.deepEqual([mixed.license.commercial_use, mixed.license.id], [false, "CC0-1.0"]);
    // A station the source stopped listing stays in the store, with its series.
    const gone = await published([listed("a")]);
    assert.deepEqual([gone.license.commercial_use, gone.stations], [false, 1]);
    // A source whose own terms bar it stays false, whatever its stations say.
    await rm(store, { recursive: true });
    const barred = {
      ...sourceOf([listed("a")]),
      metadata: { ...metadata, license: { ...metadata.license, commercial_use: false } },
    };
    await refreshSource(store, barred, { now: NOW });
    await publishStations(store, [barred], ["test"], []);
    const [own] = JSON.parse(await readFile(sourcesPath(store), "utf8"));
    assert.equal(own.license.commercial_use, false);
  });

  it("publishes the measured step as the interval where the source gives none", async () => {
    await refreshSource(
      store,
      sourceOf([listed("a", { interval_s: null }), listed("b", { lat: 40 })]),
      { now: NOW },
    );
    const row = (id: string, step_s: number) => ({
      id,
      analyzed: NOW,
      rules: RULES,
      judge: JUDGE,
      tidal: true,
      tide_m: 1,
      days: 366,
      drains: 0,
      step_s,
      level_m: null,
      sea_level: null,
      requalified: NOW,
    });
    await writeAnalysis(store, "test", [row("test/a", 10800), row("test/b", 3600)]);
    await publishStations(store, [sourceOf([])], ["test"], []);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const rows = (
      await db.runAndReadAll(`SELECT id, interval_s FROM '${stationsPath(store)}' ORDER BY id`)
    ).getRowObjectsJson();
    // The source's own interval stands.
    assert.deepEqual(rows, [
      { id: "test/a", interval_s: 10800 },
      { id: "test/b", interval_s: 600 },
    ]);
    // The list ingest reads keeps the source's null.
    assert.equal((await listOf(store, sourceOf([])))[0]!.interval_s, null);
    // A correction can withdraw the tide estimate without losing the measured interval.
    const [a] = await listOf(store, sourceOf([]));
    await writeStations(boundsPath(store, "test"), [
      { ...a!, first: "2026-01-01T00:00:00Z", last: "2026-03-31T00:00:00Z" },
    ]);
    const flagged: Source = {
      ...sourceOf([]),
      flaggedSpans: ({ id }) => (id === "test/a" ? [[Date.UTC(2026, 0, 1), Infinity]] : []),
    };
    assert.equal((await listOf(store, flagged))[0]!.tidal, null);
    assert.equal((await startedListOf(store, flagged))![0]!.tide_m, null);
    await publishStations(store, [flagged], ["test"], []);
    const published = (
      await db.runAndReadAll(
        `SELECT id, interval_s, tidal, tide_m FROM '${stationsPath(store)}' ORDER BY id`,
      )
    ).getRowObjectsJson();
    assert.deepEqual(published, [
      { id: "test/a", interval_s: 10800, tidal: null, tide_m: null },
      { id: "test/b", interval_s: 600, tidal: true, tide_m: 1 },
    ]);
  });

  /** Writes `test/a`'s fit and its datums to the store, as the fits job leaves them. */
  const fitA = async (a: StoredStation, row: Partial<FitDatums> = {}) => {
    const fit = {
      id: a.id,
      fitted: NOW,
      reason: null,
      version: "v",
      since: "2006-01-01T00:00:00.000Z",
      until: "2024-01-01T00:00:00.000Z",
      z0_m: 1.5,
      engine: "e",
      held_out: 2024,
      inputs: JSON.stringify({
        ...emptyInputs(),
        epochs: a.epochs.map(({ id, since, until, to_current, state }) => ({
          id,
          since,
          until,
          to_current,
          state,
        })),
      }),
    } as Fit;
    await writeFits(store, "test", [fit], []);
    await writeFitDatums(store, "test", [
      {
        id: a.id,
        version: "v",
        fitted: NOW,
        reduced: NOW,
        reason: null,
        datum: a.datum,
        epoch: a.epochs.at(-1)!.id,
        since: "2006-01-01T00:00:00.000Z",
        until: "2025-01-01T00:00:00.000Z",
        months: 228,
        observed_hours: 166_000,
        inferred_hours: 0,
        observed: { MSL: 1.5, MHW: 2.5 },
        predicted_since: "2007-01-01T00:00:00.000Z",
        predicted_until: "2026-01-01T00:00:00.000Z",
        predicted: { MSL: 1.49, LAT: 0.2 },
        ignored: [],
        package: "@slackwater/datums@0.1.0",
        digest: "d",
        ...row,
      },
    ]);
  };
  const publishedDatums = async () => {
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    return (
      await db.runAndReadAll(
        `SELECT id, datums['MSL'] AS msl, datums['LAT'] AS lat, datums_source['LAT'] AS source, strftime(datums_epoch['LAT'].start, '%Y') AS since, chart_datum, frame FROM '${stationsPath(store)}' ORDER BY id`,
      )
    ).getRowObjectsJson();
  };
  const coastal = () =>
    ["a", "b"].map((code) => listed(code, { kind: "coastal", country_code: "GB" }));
  const NO_SET = { msl: null, lat: null, source: null, since: null, chart_datum: null };

  it("publishes a station's set of tidal datums from its own fit in the store", async () => {
    const { stations } = await refreshSource(store, sourceOf(coastal()), { now: NOW });
    await fitA(stations.find((s) => s.id === "test/a")!);
    const result = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("datums" in result);
    assert.equal(result.datums.fromFit, 1);
    assert.deepEqual(await publishedDatums(), [
      // LAT stands on the observed mean level and is dated by the observed years, not the 19 it was predicted over.
      {
        id: "test/a",
        msl: -1.5,
        lat: -0.21,
        source: "fit",
        since: "2006",
        chart_datum: "LAT",
        frame: "gauge",
      },
      // No fit, so no set and no chart datum.
      { id: "test/b", ...NO_SET, frame: "unknown" },
    ]);
  });

  it("publishes no set from a fit whose mean sea level stands over the limit from the last year of levels", async () => {
    const { stations } = await refreshSource(store, sourceOf(coastal()), { now: NOW });
    await fitA(stations.find((s) => s.id === "test/a")!);
    const published = async (level_m: number | null) => {
      await writeAnalysis(store, "test", [
        {
          id: "test/a",
          analyzed: NOW,
          rules: RULES,
          judge: JUDGE,
          tidal: true,
          tide_m: 1,
          days: 366,
          drains: 0,
          step_s: 600,
          level_m,
          sea_level: null,
          requalified: NOW,
        },
      ]);
      const result = await publishStations(store, [sourceOf([])], ["test"], []);
      assert.ok("datums" in result);
      return result.datums.fromFit;
    };
    // The fit's mean sea level is 1.5 m: the zero moved by a meter with no datum epoch.
    assert.equal(await published(0.5), 0);
    assert.deepEqual((await publishedDatums())[0], { id: "test/a", ...NO_SET, frame: "unknown" });
    // The limit exactly keeps the set, and so does a last year that wasn't measured.
    assert.equal(await published(1.5 - FROM_LAST_YEAR_M), 1);
    assert.equal(await published(null), 1);
  });

  it("publishes no set from a fit's datums that belong to another fit, or to a river gauge", async () => {
    const { stations } = await refreshSource(store, sourceOf(coastal()), { now: NOW });
    await fitA(
      stations.find((s) => s.id === "test/a")!,
      { version: "an earlier fit" },
    );
    let result = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("datums" in result);
    assert.deepEqual(result.datums.unused, {
      "reduced from another fit than the station has now": 1,
    });
    assert.deepEqual((await publishedDatums())[0], { id: "test/a", ...NO_SET, frame: "unknown" });

    await refreshSource(store, sourceOf([listed("a", { kind: "river", country_code: "GB" })]), {
      now: NOW,
    });
    await fitA(stations.find((s) => s.id === "test/a")!);
    result = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("datums" in result);
    assert.deepEqual(result.datums.unused, { "neither tidal nor on the coast": 1 });
    assert.deepEqual((await publishedDatums())[0], { id: "test/a", ...NO_SET, frame: "unknown" });
  });

  it("refuses to publish without a fit file it can't read, and still gives the monthly jobs their stations", async () => {
    await refreshSource(store, sourceOf(coastal()), { now: NOW });
    await mkdir(dirname(fitDatumsPath(store, "test")), { recursive: true });
    await writeFile(fitDatumsPath(store, "test"), "not a parquet file");
    // Publishing without the file would take every set of its source away.
    await assert.rejects(publishStations(store, [sourceOf([])], ["test"], []));
    // `links` and `matches` only choose pairs by it, and go on without it.
    const measured = await stationsToMeasure(store, [sourceOf([])]);
    assert.deepEqual(
      measured.map((s) => s.id),
      ["test/a", "test/b"],
    );
  });

  it("publishes every list with its bounds, epochs and links", async () => {
    const { stations } = await refreshSource(
      store,
      sourceOf([
        listed("a", {
          same_as: ["test/b"],
          source_qc_start: "2019-07-01T00:00:00Z",
          source_qc_start_inferred: true,
        }),
        listed("b"),
      ]),
      { now: NOW },
    );
    await writeStations(boundsPath(store, "test"), [
      { ...stations[0]!, first: "2001-01-01T00:00:00Z", last: "2026-11-04T00:00:00Z" },
    ]);
    assert.deepEqual(await publishStations(store, [sourceOf([])], ["test"], []), {
      count: 2,
      links: {
        pairs: { "test~test": { id: 1 } },
        dropped: [],
        skipped: [],
        wide: [],
        disagree: [],
        shifted: [],
        far: [],
      },
      datums: {
        joined: 0,
        fromFit: 0,
        computed: 0,
        far: [],
        unused: {},
        apart: [],
        above: [],
      },
      checks: {
        rows: [],
        otherSource: 0,
        withheld: 0,
        changes: { fresh: 0, returned: 0, cleared: 0 },
      },
      // No station is tidal, so no fit is read.
      fitComparisons: [],
      unknownErrata: [],
      carried: new Map(),
      waiting: new Map(),
    });
    assert.deepEqual(await publishedSources(stationsPath(store)), ["test"]);
    // sources.json carries a source's terms, not which jobs ingest runs for it.
    const [published] = JSON.parse(await readFile(sourcesPath(store), "utf8"));
    assert.equal(published.license.id, "CC0-1.0");
    assert.deepEqual(published.contact, { url: "https://example.org/contact" });
    for (const key of ["hourly", "qc", "utc_offsets", "archive"])
      assert.ok(!(key in published), key);
    // A reader tells preliminary values that will change from ones that won't by it.
    assert.equal(published.finalizes, true);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    await db.run("SET TimeZone = 'UTC'");
    const rows = (
      await db.runAndReadAll(
        `SELECT id, strftime(first, '%Y') AS first, same_as, preferred, errata, len(epochs) AS epochs, strftime(source_qc_start, '%Y-%m-%d %H:%M') AS source_qc_start, source_qc_start_inferred FROM '${stationsPath(store)}' ORDER BY id`,
      )
    ).getRowObjectsJson();
    assert.deepEqual(rows, [
      // The longer record in the store is preferred.
      {
        id: "test/a",
        first: "2001",
        same_as: ["test/b"],
        preferred: "test/a",
        errata: [],
        epochs: "1",
        // Kept through the source's list, where it rides in `extra`.
        source_qc_start: "2019-07-01 00:00",
        source_qc_start_inferred: true,
      },
      {
        id: "test/b",
        first: null,
        same_as: ["test/a"],
        preferred: "test/a",
        errata: [],
        epochs: "1",
        source_qc_start: null,
        source_qc_start_inferred: null,
      },
    ]);
    // errata.json holds the errata of the sources the store holds, here none.
    assert.deepEqual(JSON.parse(await readFile(errataPath(store), "utf8")), []);
    // With the definition of each file, which the files it wrote match.
    assert.deepEqual(
      JSON.parse(await readFile(join(store, "datapackage.json"), "utf8")),
      dataPackage(),
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(store, "errata.schema.json"), "utf8")),
      ERRATA_SCHEMA,
    );
    assert.deepEqual(await checkFile(stationsPath(store), FILES.stations), []);
    assert.deepEqual(await checkFile(offsetsPath(store), FILES.offsets), []);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });

  it("writes what linking found to checks.parquet, naming only the store's stations", async () => {
    await refreshSource(
      store,
      sourceOf([
        // An ID link to a station no list has, one to a station too far away for the same gauge, and one to a
        // station withheld at its owner's request.
        listed("a", { same_as: ["test/gone", "other/far", "test/held"] }),
        listed("b", { same_as: ["secret/x"] }),
      ]),
      { now: NOW },
    );
    const test: Source = { ...sourceOf([]), withheld: (id) => (id === "held" ? "asked" : null) };
    const other: Source = {
      ...sourceOf([listed("far", { id: "other/far", source: "other", lat: 2 })]),
      metadata: { ...metadata, id: "other" },
    };
    await refreshSource(store, other, { now: NOW });
    const result = await publishStations(store, [test, other], ["test", "other"], []);
    assert.ok("count" in result);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const rows = (
      await db.runAndReadAll(
        `SELECT finding, station, other, round(km) AS km, detail FROM '${checksPath(store)}'`,
      )
    ).getRowObjectsJson();
    // The links to a restricted source's station, which this store doesn't hold, and to a withheld one are left out.
    assert.deepEqual(rows, [
      {
        finding: "link_dropped",
        station: "test/a",
        other: "other/far",
        km: 111,
        detail: "Dropped test/a to other/far: 111 km apart.",
      },
      {
        finding: "link_dropped",
        station: "test/a",
        other: "test/gone",
        km: null,
        detail: "Dropped test/a to test/gone: no such station.",
      },
    ]);
    assert.deepEqual(
      [result.checks.rows.length, result.checks.otherSource, result.checks.withheld],
      [2, 1, 1],
    );
    assert.deepEqual(result.links.dropped.length, 4);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });

  it("keeps when each finding was first found, and the ones it no longer finds in checks-history.parquet", async () => {
    await refreshSource(store, sourceOf([listed("a"), listed("b")]), { now: NOW });
    const year = (id: string, below: number) => ({
      id,
      epoch: 1,
      year: 2009,
      hours: 1,
      flags: [1, 0, 0, 0, 0],
      version: "x",
      below_span: Array.from({ length: 12 }, (_, m) => (m === 3 ? below : null)),
      above_span: Array.from({ length: 12 }, () => null),
    });
    const at = (day: number) => `2026-12-0${day}T00:00:00.000Z`;
    const publish = async (day: number) => {
      const result = await publishStations(store, [sourceOf([])], ["test"], [], [], at(day));
      assert.ok("count" in result);
      return result.checks.changes;
    };
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const utc = (c: string) =>
      `strftime(${c} AT TIME ZONE 'UTC', '%Y-%m-%dT%H:%M:%S.000Z') AS ${c}`;
    const found = async () =>
      (
        await db.runAndReadAll(
          `SELECT finding, station, count, ${utc("first_seen")}, ${utc("returned")} FROM '${checksPath(store)}' ORDER BY finding, station`,
        )
      ).getRowObjectsJson();
    const past = async () =>
      (
        await db.runAndReadAll(
          `SELECT finding, station, ${utc("first_seen")}, ${utc("returned")}, ${utc("cleared")} FROM '${checksHistoryPath(store)}' ORDER BY finding, station`,
        )
      ).getRowObjectsJson();
    const span = (station: string, count: number, first_seen: string, returned: string | null) => ({
      finding: "out_of_span",
      station,
      count,
      first_seen,
      returned,
    });

    await writeYears(store, "test", [year("test/a", 5), year("test/b", 2)]);
    assert.deepEqual(await publish(1), { fresh: 2, returned: 0, cleared: 0 });
    assert.deepEqual(await found(), [
      span("test/a", 5, at(1), null),
      span("test/b", 2, at(1), null),
    ]);
    assert.deepEqual(await past(), []);

    // An inventory that is gone leaves its stations' counts unchecked, not cleared.
    await rm(yearsPath(store, "test"));
    assert.deepEqual(await publish(2), { fresh: 1, returned: 0, cleared: 0 });
    assert.deepEqual(await found(), [
      {
        finding: "inventory_unread",
        station: "test/a",
        count: null,
        first_seen: at(2),
        returned: null,
      },
    ]);
    assert.deepEqual(await past(), [
      {
        finding: "out_of_span",
        station: "test/a",
        first_seen: at(1),
        returned: null,
        cleared: null,
      },
      {
        finding: "out_of_span",
        station: "test/b",
        first_seen: at(1),
        returned: null,
        cleared: null,
      },
    ]);

    // Read again: one still sends them and comes back as it was, with its new count, and the other clears.
    await writeYears(store, "test", [year("test/a", 6), year("test/b", 0)]);
    assert.deepEqual(await publish(3), { fresh: 0, returned: 0, cleared: 2 });
    assert.deepEqual(await found(), [span("test/a", 6, at(1), null)]);
    assert.deepEqual(await past(), [
      {
        finding: "inventory_unread",
        station: "test/a",
        first_seen: at(2),
        returned: null,
        cleared: at(3),
      },
      {
        finding: "out_of_span",
        station: "test/b",
        first_seen: at(1),
        returned: null,
        cleared: at(3),
      },
    ]);

    // The history has the cleared one as the first publish found it, the last that did.
    const kept = (await readChecksHistory(checksHistoryPath(store))).find(
      (r) => r.station === "test/b",
    )!;
    assert.deepEqual(
      [kept.count, kept.below, kept.years, kept.last_seen, kept.finding_id?.length],
      [2, 2, [2009], at(1), 16],
    );
    assert.equal("detail" in kept, false);

    // A cleared finding found again keeps when it was first seen.
    await writeYears(store, "test", [year("test/a", 6), year("test/b", 4)]);
    assert.deepEqual(await publish(4), { fresh: 0, returned: 1, cleared: 0 });
    assert.deepEqual(await found(), [
      span("test/a", 6, at(1), null),
      span("test/b", 4, at(1), at(4)),
    ]);
    assert.deepEqual(
      (await past()).map((r) => r.finding),
      ["inventory_unread"],
    );
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
    assert.deepEqual(await checkFile(checksHistoryPath(store), FILES["checks-history"]), []);
  });

  it("takes a station since withheld out of checks-history.parquet, and warns of a history left without its file", async () => {
    await refreshSource(store, sourceOf([listed("a"), listed("b")]), { now: NOW });
    const year = (id: string, below: number) => ({
      id,
      epoch: 1,
      year: 2009,
      hours: 1,
      flags: [1, 0, 0, 0, 0],
      version: "x",
      below_span: [below, ...Array.from({ length: 11 }, () => null)],
      above_span: Array.from({ length: 12 }, () => null),
    });
    const past = async () =>
      (await readChecksHistory(checksHistoryPath(store))).map((r) => r.station);
    await writeYears(store, "test", [year("test/a", 5), year("test/b", 2)]);
    assert.ok("count" in (await publishStations(store, [sourceOf([])], ["test"], [])));
    assert.deepEqual(await readMetadata(checksPath(store)), { [HISTORY_KEPT]: "kept" });
    await writeYears(store, "test", [year("test/a", 0), year("test/b", 0)]);
    assert.ok("count" in (await publishStations(store, [sourceOf([])], ["test"], [])));
    assert.deepEqual(await past(), ["test/a", "test/b"]);
    const holding: Source = { ...sourceOf([]), withheld: (id) => (id === "b" ? "asked" : null) };
    assert.ok("count" in (await publishStations(store, [holding], ["test"], [])));
    assert.deepEqual(await past(), ["test/a"]);

    const warned: string[] = [];
    const warn = console.warn;
    console.warn = (line: string) => void warned.push(line);
    try {
      await rm(checksHistoryPath(store));
      assert.ok("count" in (await publishStations(store, [sourceOf([])], ["test"], [])));
      await rm(checksPath(store));
      assert.ok("count" in (await publishStations(store, [sourceOf([])], ["test"], [])));
    } finally {
      console.warn = warn;
    }
    const warnings = warned.filter((line) => line.startsWith("::warning::"));
    assert.equal(warnings.length, 2);
    assert.match(warnings[0]!, /checks-history\.parquet is missing/);
    assert.match(warnings[1]!, /checks\.parquet is missing beside its history/);
  });

  it("reads a checks.parquet written before the times were kept, and leaves its findings without one", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeYears(store, "test", [
      {
        id: "test/a",
        epoch: 1,
        year: 2009,
        hours: 1,
        flags: [1, 0, 0, 0, 0],
        version: "x",
        below_span: [3, ...Array.from({ length: 11 }, () => null)],
        above_span: Array.from({ length: 12 }, () => null),
      },
    ]);
    const first = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("count" in first);
    // The file as a publish before this wrote it: no time columns, and no history.
    const older = {
      ...FILES.checks,
      columns: FILES.checks.columns.filter(
        (c) =>
          !["finding_id", "first_seen", "returned", "last_seen", "offset_attribution"].includes(
            c.name,
          ),
      ),
    };
    await writeRows(
      checksPath(store),
      first.checks.rows,
      columnTypes(older),
      older.sort.join(", "),
    );
    await rm(checksHistoryPath(store));
    const second = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("count" in second);
    assert.deepEqual(second.checks.changes, { fresh: 0, returned: 0, cleared: 0 });
    assert.deepEqual(
      second.checks.rows.map((r) => [r.finding, r.station, r.first_seen, r.finding_id.length]),
      [["out_of_span", "test/a", null, 16]],
    );
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });

  it("writes the listed stations whose sources sent levels outside the span to checks.parquet", async () => {
    await refreshSource(store, sourceOf([listed("a"), listed("b"), listed("c")]), { now: NOW });
    const months = (n: number | null) => Array.from({ length: 12 }, (_, m) => (m === 3 ? n : null));
    const row = (id: string, year: number, below: number | null, above: number | null) => ({
      id,
      epoch: 1,
      year,
      hours: 1,
      flags: [1, 0, 0, 0, 0],
      version: "x",
      below_span: months(below),
      above_span: months(above),
    });
    await writeYears(store, "test", [
      row("test/a", 2008, 5, 0),
      row("test/a", 2009, 2, 1),
      // Counted, with none.
      row("test/b", 2009, 0, 0),
      // Not counted.
      { id: "test/c", epoch: 1, year: 2009, hours: 1, flags: [1, 0, 0, 0, 0], version: "x" },
      // A station no list has, and a withheld one.
      row("test/gone", 2009, 7, 0),
      row("test/held", 2009, 7, 0),
    ]);
    const test: Source = { ...sourceOf([]), withheld: (id) => (id === "held" ? "asked" : null) };
    const result = await publishStations(store, [test], ["test"], []);
    assert.ok("count" in result);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const rows = (
      await db.runAndReadAll(
        `SELECT finding, station, count, below, above, years FROM '${checksPath(store)}' WHERE finding = 'out_of_span'`,
      )
    ).getRowObjectsJson();
    assert.deepEqual(rows, [
      {
        finding: "out_of_span",
        station: "test/a",
        count: 8,
        below: 7,
        above: 1,
        years: [2008, 2009],
      },
    ]);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });

  it("lists a fill-value erratum at the stations the counts decide, and keeps the published ones they don't", async () => {
    await refreshSource(store, sourceOf(["a", "b", "c", "d"].map((c) => listed(c))), {
      now: NOW,
    });
    const erratum = (stations: string[], rule?: Erratum["rule"]): Erratum => ({
      id: "test-fill-values",
      source: "test",
      stations,
      since: "2009-01-01",
      until: null,
      error: "",
      handling: "dropped",
      response: "",
      evidence: null,
      reported: null,
      report: null,
      ...(rule ? { rule } : {}),
    });
    // April's count below the span; every other month counted with none, or, with `april`, left uncounted.
    const row = (id: string, year: number, below?: number, april = false) => ({
      id: `test/${id}`,
      epoch: 1,
      year,
      hours: 1,
      flags: [1, 0, 0, 0, 0],
      version: "x",
      ...(below === undefined
        ? {}
        : {
            below_span: Array.from({ length: 12 }, (_, m) => (m === 3 ? below : april ? null : 0)),
            above_span: Array.from({ length: 12 }, (_, m) => (m !== 3 && april ? null : 0)),
          }),
    });
    const members = async () => {
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      const ids = (
        await db.runAndReadAll(
          `SELECT id FROM '${stationsPath(store)}' WHERE list_contains(errata, 'test-fill-values') ORDER BY id`,
        )
      ).getRowObjectsJson();
      const file = JSON.parse(await readFile(errataPath(store), "utf8")) as Erratum[];
      return { column: ids.map((r) => r.id), file: file[0]!.stations };
    };
    const publish = async () => {
      const result = await publishStations(
        store,
        [sourceOf([])],
        ["test"],
        [erratum([], OUT_OF_SPAN)],
      );
      assert.ok("carried" in result);
      return result.carried.get("test-fill-values");
    };
    // Published with a list kept by hand, from an inventory with no counts.
    await writeYears(store, "test", [
      row("a", 2009),
      row("b", 2009),
      row("c", 2009),
      row("d", 2009),
    ]);
    await publishStations(store, [sourceOf([])], ["test"], [erratum(["test/c", "test/d"])]);
    // No file is counted, so the rule keeps exactly the stations the list gave.
    assert.deepEqual(await publish(), { stations: 2, carried: 2 });
    assert.deepEqual(await members(), {
      column: ["test/c", "test/d"],
      file: ["test/c", "test/d"],
    });
    await writeYears(store, "test", [
      // Fill before the erratum's span counts nothing in it, so a's 2009 of none decides.
      row("a", 2008, 5),
      row("a", 2009, 0),
      row("b", 2009, 2),
      // One file counted in April alone, as by a refetch of part of the year, leaves c as published, though
      // another counts none in every month.
      row("c", 2009, 0, true),
      row("c", 2010, 0),
      // Every month of every file counted, none outside the span: d leaves.
      row("d", 2009, 0),
    ]);
    assert.deepEqual(await publish(), { stations: 2, carried: 1 });
    assert.deepEqual(await members(), {
      column: ["test/b", "test/c"],
      file: ["test/b", "test/c"],
    });
    // An inventory that can't be read decides nothing: every station keeps what was published.
    await writeFile(yearsPath(store, "test"), "not parquet");
    assert.deepEqual(await publish(), { stations: 2, carried: 2 });
    assert.deepEqual(await members(), {
      column: ["test/b", "test/c"],
      file: ["test/b", "test/c"],
    });
  });

  it("counts each file's levels outside the span only within its epoch, as a split in the past moves them", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    const file = (year: number, epoch: number) =>
      seriesPath(store, "levels", "test", "a", year, epoch);
    // Hourly values, with the counts a backfill's fetch of each month keeps.
    const write = async (
      year: number,
      epoch: number,
      from: string,
      to: string,
      below: Record<number, number> = {},
    ) => {
      const rows = [];
      for (let t = Date.parse(from); t < Date.parse(to); t += 3_600_000)
        rows.push({ time: t, level: 1, flag: Flag.good });
      const stats = await writeObservations(file(year, epoch), rows, "NAP");
      const months = new Map<number, [number, number]>(
        Array.from({ length: 12 }, (_, m) => [m, [below[m] ?? 0, 0]]),
      );
      await commitYears(
        store,
        "test",
        [],
        new Map([[file(year, epoch), stats]]),
        new Map([[file(year, epoch), months]]),
      );
    };
    // Fill in March and September 2025, both counted in epoch 1's file.
    await write(2025, 1, "2025-01-01", "2026-01-01", { 2: 4, 8: 3 });
    await write(2026, 1, "2026-01-01", "2026-11-04");
    const counted = async (source: Source) => {
      const result = await publishStations(store, [source], ["test"], []);
      assert.ok("checks" in result);
      return result.checks.rows
        .filter((r) => r.finding === "out_of_span")
        .map((r) => [r.station, r.count, r.years]);
    };
    assert.deepEqual(await counted(sourceOf([])), [["test/a", 7, [2025]]]);

    // A split from June 2025, and a backfill of epoch 2 whose fetch of September found one.
    const split = sourceOf([listed("a")], {
      splits: { "test/a": [{ since: "2025-06-01", note: "moved" }] },
    });
    await refreshSource(store, split, { now: NOW });
    // Until epoch 2 is written, the published epochs stand, and so do their counts.
    assert.deepEqual(await counted(split), [["test/a", 7, [2025]]]);
    await write(2025, 2, "2025-06-01", "2026-01-01", { 8: 1 });
    await write(2026, 2, "2026-01-01", "2026-11-04");
    // March from epoch 1's file and September from epoch 2's; epoch 1's September is the next epoch's.
    assert.deepEqual(await counted(split), [["test/a", 5, [2025]]]);
  });

  it("counts a rejected epoch's file in its own span, where the fill-value rule takes its station from", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })]), { now: LATER });
    const overrides = {
      epochs: { [epochKey("test/a", LATER)]: { reject: true, note: "the adapter misread it" } },
    };
    await refreshSource(store, sourceOf([listed("a", { datum: "MSL" })], overrides), {
      now: "2027-01-05T00:00:00Z",
    });
    // December 2026's fill, counted only in the rejected epoch's file, which readers still serve.
    const december = (n: number) => Array.from({ length: 12 }, (_, m) => (m === 11 ? n : 0));
    await writeYears(
      store,
      "test",
      [1, 2].map((epoch) => ({
        id: "test/a",
        epoch,
        year: 2026,
        hours: 1,
        flags: [1, 0, 0, 0, 0],
        version: "x",
        below_span: december(epoch === 2 ? 3 : 0),
        above_span: december(0),
      })),
    );
    const erratum: Erratum = {
      id: "test-fill-values",
      source: "test",
      stations: [],
      since: "2026-01-01",
      until: null,
      error: "",
      handling: "dropped",
      response: "",
      evidence: null,
      reported: null,
      report: null,
      rule: OUT_OF_SPAN,
    };
    const result = await publishStations(store, [sourceOf([], overrides)], ["test"], [erratum]);
    assert.ok("checks" in result);
    // The finding and the rule agree: the station is named, and in the erratum.
    assert.deepEqual(
      result.checks.rows
        .filter((r) => r.finding === "out_of_span")
        .map((r) => [r.station, r.count, r.years]),
      [["test/a", 3, [2026]]],
    );
    assert.deepEqual(result.carried.get("test-fill-values"), { stations: 1, carried: 0 });
  });

  it("publishes a rule erratum at no station when its source's every station is withheld", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    const withheld: Source = { ...sourceOf([]), withheld: () => "asked" };
    // As a source's errata file gives it: a rule, and an empty list for publish to fill.
    const erratum: Erratum = {
      id: "test-fill-values",
      source: "test",
      stations: [],
      since: "2009-01-01",
      until: null,
      error: "",
      handling: "dropped",
      response: "",
      evidence: null,
      reported: null,
      report: null,
      rule: OUT_OF_SPAN,
    };
    const result = await publishStations(store, [withheld], ["test"], [erratum]);
    assert.ok("carried" in result);
    assert.deepEqual(result.carried.get("test-fill-values"), { stations: 0, carried: 0 });
    const file = JSON.parse(await readFile(errataPath(store), "utf8")) as Erratum[];
    assert.deepEqual(file[0]!.stations, []);
  });

  it("names a source's stations when its inventory can't be read, and publishes the rest", async () => {
    await refreshSource(store, sourceOf([listed("b"), listed("a")]), { now: NOW });
    await mkdir(dirname(yearsPath(store, "test")), { recursive: true });
    await writeFile(yearsPath(store, "test"), "not parquet");
    const result = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("count" in result);
    assert.equal(result.count, 2);
    assert.deepEqual(
      result.checks.rows.map((r) => [r.finding, r.station, r.stations]),
      [["inventory_unread", "test/a", ["test/a", "test/b"]]],
    );
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
  });

  it("names a source's stations when its inventory file is missing, and none when it's empty", async () => {
    await refreshSource(store, sourceOf([listed("b"), listed("a")]), { now: NOW });
    const rows = async () => {
      const result = await publishStations(store, [sourceOf([])], ["test"], []);
      assert.ok("count" in result);
      return result.checks.rows.map((r) => [r.finding, r.station, r.stations]);
    };
    // The refresh wrote an empty one, which is read, with nothing counted.
    assert.deepEqual(await rows(), []);
    await rm(yearsPath(store, "test"));
    assert.deepEqual(await rows(), [["inventory_unread", "test/a", ["test/a", "test/b"]]]);
  });

  it("writes the zero steps no erratum or epoch settles to checks.parquet, and names a source whose steps it can't read or didn't all scan", async () => {
    // test/c's zero moved in 2024, a split written after the scan.
    const splits = { "test/c": [{ since: "2024-06-01", note: "moved" }] };
    await refreshSource(store, sourceOf([listed("a"), listed("b"), listed("c")], { splits }), {
      now: NOW,
    });
    const step = (station: string, since: string, rule: StepRule = "level_across_gap") => ({
      station,
      epoch: 1,
      rule,
      since: `${since}T00:00:00.000Z`,
      before: "2014-09-30T00:00:00.000Z",
      step_m: -1.08,
      threshold_m: 0.5,
    });
    const unscanned = { ...MARK, station: "test/b", epoch: null, rule: "unscanned" as const };
    // test/c's new epoch has year files and no mark, since they were written after the scan;
    // test/a's epoch has both.
    await writeYears(store, "test", [
      { id: "test/a", epoch: 1, year: 2024 },
      { id: "test/c", epoch: 1, year: 2024 },
      { id: "test/c", epoch: 2, year: 2024 },
    ]);
    await writeSteps(store, "test", [
      { ...MARK, station: "test/a" },
      { ...MARK, station: "test/c" },
      step("test/a", "2023-10-05"),
      // A gap that holds an end of an erratum for the station, so settled.
      step("test/b", "2021-03-01"),
      // More than 30 days from the erratum's end, so a datum jump isn't.
      step("test/b", "2021-03-01", "datum_jump"),
      // A station the list no longer has, and an epoch the station doesn't.
      step("test/gone", "2020-01-01"),
      { ...step("test/a", "2024-06-01"), epoch: 9 },
      unscanned,
    ]);
    const errata = [
      {
        id: "test-fault",
        source: "test",
        stations: ["test/b"],
        since: "2020-06-01",
        until: "2021-01-15",
        error: "",
        handling: "flagged" as const,
        response: "",
        evidence: null,
        reported: null,
        report: null,
      },
    ];
    const found = async () => {
      const result = await publishStations(store, [sourceOf([], { splits })], ["test"], errata);
      assert.ok("count" in result);
      return result.checks.rows.map((r) => [r.finding, r.station, r.since, r.step_m, r.stations]);
    };
    assert.deepEqual(await found(), [
      ["level_across_gap", "test/a", "2023-10-05T00:00:00.000Z", -1.08, null],
      ["datum_jump", "test/b", "2021-03-01T00:00:00.000Z", -1.08, null],
      ["steps_unscanned", "test/b", null, null, ["test/b", "test/c"]],
    ]);
    assert.deepEqual(await checkFile(checksPath(store), FILES.checks), []);
    await rm(stepsPath(store, "test"));
    assert.deepEqual(await found(), [
      ["steps_unread", "test/a", null, null, ["test/a", "test/b", "test/c"]],
    ]);
    await writeFile(stepsPath(store, "test"), "not parquet");
    assert.deepEqual(await found(), [
      ["steps_unread", "test/a", null, null, ["test/a", "test/b", "test/c"]],
    ]);
  });

  it("writes a tidal station's datums that differ from its own fit's, and stops at a source's fits it can't read", async () => {
    await refreshSource(
      store,
      sourceOf([listed("a", { datums: { LAT: -1.5, MSL: -2.01 } }), listed("b", { lat: 40 })]),
      { now: NOW },
    );
    const analysis = (id: string) => ({
      id,
      analyzed: NOW,
      rules: RULES,
      judge: JUDGE,
      tidal: true,
      tide_m: 1,
      days: 366,
      drains: 0,
      step_s: 600,
      level_m: null,
      sea_level: null,
      requalified: NOW,
    });
    await writeAnalysis(store, "test", [analysis("test/a"), analysis("test/b")]);
    const first = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("count" in first);
    // A source that has never been fitted has no fit files: its stations count as not fitted.
    const counts = (c: SourceComparison) => [c.source, c.compared, c.skipped["not fitted"]];
    assert.deepEqual(first.fitComparisons.map(counts), [["test", 0, 2]]);
    const [a] = (await readStationList(stationsPath(store)))!;
    const epochs = a!.epochs.map(({ id, since, until, to_current, state }) => ({
      ...{ id, since, until, to_current, state },
    }));
    const fit = {
      id: "test/a",
      fitted: NOW,
      reason: null,
      version: "v1",
      held_out_rms_m: 0.05,
      engine: engineVersion(),
      inputs: JSON.stringify({ ...emptyInputs(), epochs, digest: "d" }),
    } as Fit;
    await writeFits(store, "test", [fit], []);
    await writeFitDatums(store, "test", [
      {
        id: "test/a",
        version: "v1",
        fitted: NOW,
        reduced: NOW,
        reason: null,
        datum: "NAP",
        epoch: 1,
        since: null,
        until: null,
        months: null,
        observed_hours: null,
        inferred_hours: null,
        observed: { MSL: 2 },
        predicted_since: null,
        predicted_until: null,
        predicted: { LAT: 1.2 },
        ignored: [],
        package: datumsVersion(),
        digest: datumsDigest(datumsVersion()),
      },
    ]);
    const fitRows = async () => {
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      return (
        await db.runAndReadAll(
          `SELECT finding, station, datum, offset_m, fit_offset_m, offset_source, rms_m, stations FROM '${checksPath(store)}' WHERE finding IN ('datum_differs_from_fit', 'fits_unread')`,
        )
      ).getRowObjectsJson();
    };
    const second = await publishStations(store, [sourceOf([])], ["test"], []);
    assert.ok("count" in second);
    assert.deepEqual(second.fitComparisons.map(counts), [["test", 1, 1]]);
    // MSL is within the limit; test/b has no fit.
    assert.deepEqual(await fitRows(), [
      {
        finding: "datum_differs_from_fit",
        station: "test/a",
        datum: "LAT",
        offset_m: -1.5,
        fit_offset_m: -1.2,
        offset_source: "source",
        rms_m: 0.05,
        stations: null,
      },
    ]);
    const stations = await readStationList(stationsPath(store));
    // A fits file that can't be read stops the publish, since going on would take every fitted
    // set of its source away, and the files stay as they were.
    const rows = await fitRows();
    await writeFile(fitsPath(store, "test"), "not parquet");
    await assert.rejects(publishStations(store, [sourceOf([])], ["test"], []), /Parquet/);
    assert.deepEqual(await fitRows(), rows);
    assert.deepEqual(await readStationList(stationsPath(store)), stations);
  });

  it("tests a fixed chart surface against the station's own fit, and stops where the fits can't be read", async () => {
    // A source that charts to SKN, so publish names it where it may.
    const source = sourceOf([listed("a", { datums: { SKN: -2, LAT: -1.9 } })]);
    const charted = { ...source, metadata: { ...metadata, chart_datum: "SKN" } };
    registry.test = charted;
    try {
      await refreshSource(store, charted, { now: NOW });
      await writeAnalysis(store, "test", [
        {
          id: "test/a",
          analyzed: NOW,
          rules: RULES,
          judge: JUDGE,
          tidal: true,
          tide_m: 1,
          days: 366,
          drains: 0,
          step_s: 600,
          level_m: null,
          sea_level: null,
          requalified: NOW,
        },
      ]);
      // With no fit, the LAT in datums, 0.1 m below SKN, doesn't test it, and the source's name stands.
      assert.ok("count" in (await publishStations(store, [charted], ["test"], [])));
      const chart = async () => (await readStationList(stationsPath(store)))![0]!.chart_datum;
      assert.equal(await chart(), "SKN");
      const [a] = (await readStationList(stationsPath(store)))!;
      const epochs = a!.epochs.map(({ id, since, until, to_current, state }) => ({
        ...{ id, since, until, to_current, state },
      }));
      await writeFits(
        store,
        "test",
        [
          {
            id: "test/a",
            fitted: NOW,
            reason: null,
            version: "v1",
            held_out_rms_m: 0.05,
            engine: engineVersion(),
            inputs: JSON.stringify({ ...emptyInputs(), epochs, digest: "d" }),
          } as Fit,
        ],
        [],
      );
      // The fit's LAT stands 1.2 m above the zero, 0.8 m below SKN.
      await writeFitDatums(store, "test", [
        {
          id: "test/a",
          version: "v1",
          fitted: NOW,
          reduced: NOW,
          reason: null,
          datum: "NAP",
          epoch: 1,
          since: null,
          until: null,
          months: null,
          observed_hours: null,
          inferred_hours: null,
          observed: { MSL: 2 },
          predicted_since: null,
          predicted_until: null,
          predicted: { LAT: 1.2 },
          ignored: [],
          package: datumsVersion(),
          digest: datumsDigest(datumsVersion()),
        },
      ]);
      const rows = async () => {
        const db = await (await DuckDBInstance.create(":memory:")).connect();
        return (
          await db.runAndReadAll(
            `SELECT finding, station, datum, offset_m, offset_source, fit_offset_m, rms_m, above_m FROM '${checksPath(store)}' WHERE finding IN ('chart_datum_above_lat', 'fits_unread')`,
          )
        ).getRowObjectsJson();
      };
      const tested = await publishStations(store, [charted], ["test"], []);
      assert.ok("count" in tested);
      assert.equal(await chart(), null);
      assert.deepEqual(await rows(), [
        {
          finding: "chart_datum_above_lat",
          station: "test/a",
          datum: "SKN",
          offset_m: -2,
          offset_source: "source",
          fit_offset_m: -1.2,
          rms_m: 0.05,
          above_m: 0.8,
        },
      ]);
      // links measures from the stations as publish builds them, with the surface refused.
      const [measured] = await stationsToMeasure(store, [charted]);
      assert.deepEqual(measured!.chart_refused, ["SKN"]);
      // matches compares levels alone, and reads no fit.
      const { stations: compared } = await toMeasure(store, [charted], { fits: false });
      assert.equal(compared[0]!.chart_refused, undefined);
      // Fits that can't be read stop the publish, since the stations' sets come from them, and
      // the published file keeps the surface as it was tested.
      await writeFile(fitsPath(store, "test"), "not parquet");
      await assert.rejects(publishStations(store, [charted], ["test"], []), /Parquet/);
      assert.equal(await chart(), null);
    } finally {
      delete registry.test;
    }
  });

  it("leaves a fixed chart surface untested at a station waiting for its new epochs, in links as at publish", async () => {
    const charted = (overrides?: Overrides) => ({
      ...sourceOf([listed("a", { datums: { SKN: -2 } })], overrides),
      metadata: { ...metadata, chart_datum: "SKN" },
    });
    registry.test = charted();
    try {
      await refreshSource(store, charted(), { now: NOW });
      await writeAnalysis(store, "test", [
        {
          id: "test/a",
          analyzed: NOW,
          rules: RULES,
          judge: JUDGE,
          tidal: true,
          tide_m: 1,
          days: 366,
          drains: 0,
          step_s: 600,
          level_m: null,
          sea_level: null,
          requalified: NOW,
        },
      ]);
      const path = seriesPath(store, "levels", "test", "a", 2025, 1);
      const levels = [Date.parse("2025-03-01"), Date.parse("2025-08-01")].map((time) => ({
        time,
        level: 1,
        flag: Flag.good,
      }));
      await commitYears(
        store,
        "test",
        [],
        new Map([[path, await writeObservations(path, levels, "NAP")]]),
      );
      assert.ok("count" in (await publishStations(store, [charted()], ["test"], [])));
      // A split a refresh lists before any backfill, and a fit that read the list's new epochs,
      // whose LAT stands 0.8 m below SKN.
      const split = charted({ splits: { "test/a": [{ since: "2025-06-01", note: "moved" }] } });
      registry.test = split;
      await refreshSource(store, split, { now: NOW });
      const [a] = (await readStationList(stationListPath(store, "test")))!;
      const epochs = a!.epochs.map(({ id, since, until, to_current, state }) => ({
        ...{ id, since, until, to_current, state },
      }));
      assert.equal(epochs.length, 2);
      await writeFits(
        store,
        "test",
        [
          {
            id: "test/a",
            fitted: NOW,
            reason: null,
            version: "v1",
            held_out_rms_m: 0.05,
            engine: engineVersion(),
            inputs: JSON.stringify({ ...emptyInputs(), epochs, digest: "d" }),
          } as Fit,
        ],
        [],
      );
      await writeFitDatums(store, "test", [
        {
          id: "test/a",
          version: "v1",
          fitted: NOW,
          reduced: NOW,
          reason: null,
          datum: "NAP",
          epoch: 2,
          since: null,
          until: null,
          months: null,
          observed_hours: null,
          inferred_hours: null,
          observed: { MSL: 2 },
          predicted_since: null,
          predicted_until: null,
          predicted: { LAT: 1.2 },
          ignored: [],
          package: datumsVersion(),
          digest: datumsDigest(datumsVersion()),
        },
      ]);
      const result = await publishStations(store, [split], ["test"], []);
      assert.ok("waiting" in result && result.waiting.has("test/a"));
      assert.equal((await readStationList(stationsPath(store)))![0]!.chart_datum, "SKN");
      const [measured] = await stationsToMeasure(store, [split]);
      assert.deepEqual([measured!.chart_datum, measured!.chart_refused], ["SKN", undefined]);
    } finally {
      delete registry.test;
    }
  });

  it("prefers a shorter record over a longer one whose values are all flagged", async () => {
    const { stations } = await refreshSource(
      store,
      sourceOf([listed("a", { same_as: ["test/b"] }), listed("b")]),
      { now: NOW },
    );
    await writeStations(boundsPath(store, "test"), [
      { ...stations[0]!, first: "2001-01-01T00:00:00Z", last: "2026-11-04T00:00:00Z" },
      { ...stations[1]!, first: "2025-01-01T00:00:00Z", last: "2026-11-04T00:00:00Z" },
    ]);
    const year = (id: string, flags: number[]) => ({
      id,
      epoch: 1,
      year: 2026,
      hours: 1,
      flags,
      version: "v",
    });
    await writeYears(store, "test", [
      year("test/a", [0, 0, 0, 5, 1]),
      year("test/b", [4, 0, 0, 0, 0]),
    ]);
    await publishStations(store, [sourceOf([])], ["test"], []);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const rows = (
      await db.runAndReadAll(`SELECT DISTINCT preferred FROM '${stationsPath(store)}'`)
    ).getRowObjectsJson();
    assert.deepEqual(rows, [{ preferred: "test/b" }]);
  });

  it("publishes without the flag counts when the inventory can't be read", async () => {
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeFile(yearsPath(store, "test"), "not parquet");
    assert.equal(
      ((await publishStations(store, [sourceOf([])], ["test"], [])) as { count: number }).count,
      1,
    );
  });

  it("tags each station with its errata, and names a listed station the store lacks", async () => {
    await refreshSource(store, sourceOf([listed("a"), listed("b")]), { now: NOW });
    const erratum = (id: string, source: string, stations: string[] | null): Erratum => ({
      id,
      source,
      stations,
      since: null,
      until: null,
      error: "",
      handling: "kept",
      response: "",
      evidence: null,
      reported: null,
      report: null,
    });
    const errata = [
      erratum("test-a", "test", ["test/a", "test/gone"]),
      erratum("test-every", "test", null),
      // Another source's isn't this store's to report or publish.
      erratum("other-x", "other", ["other/x"]),
      // Another source's that lists a copy here is, naming only this store's stations.
      erratum("other-copied", "other", ["other/x", "test/b"]),
      // A restricted source's stays out, even listing a copy here.
      erratum("secret-copied", "secret", ["secret/x", "test/b"]),
    ];
    // As publish passes only the store's own sources, a restricted one isn't among them.
    const other: Source = { ...sourceOf([]), metadata: { ...metadata, id: "other" } };
    // A question's stations are checked the same way, though questions aren't published.
    const questions = [
      { id: "test-q", stations: ["test/a", "test/typo"] },
      { id: "test-all", stations: null },
    ];
    const result = await publishStations(store, [sourceOf([]), other], ["test"], errata, questions);
    assert.deepEqual("count" in result && result.unknownErrata, [
      "test-a test/gone",
      "test-q test/typo",
    ]);
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const rows = (
      await db.runAndReadAll(`SELECT id, errata FROM '${stationsPath(store)}' ORDER BY id`)
    ).getRowObjectsJson();
    assert.deepEqual(rows, [
      { id: "test/a", errata: ["test-a", "test-every"] },
      { id: "test/b", errata: ["test-every", "other-copied"] },
    ]);
    assert.deepEqual(
      JSON.parse(await readFile(errataPath(store), "utf8")).map((e: Erratum) => [e.id, e.stations]),
      [
        ["test-a", ["test/a", "test/gone"]],
        ["test-every", null],
        ["other-copied", ["test/b"]],
      ],
    );
  });

  it("lists an erratum given by a rule at the stations the list marks, and keeps the published ones a list doesn't mark yet", async () => {
    const erratum = (stations: string[], rule?: Erratum["rule"]): Erratum => ({
      id: "test-ruled",
      source: "test",
      stations,
      since: null,
      until: null,
      error: "",
      handling: "avoided",
      response: "",
      evidence: null,
      reported: null,
      report: null,
      ...(rule ? { rule } : {}),
    });
    const rule = {
      where: "every marked station",
      test: (s: Record<string, unknown>) => (s.marked === undefined ? null : s.marked === true),
    };
    const published = async () => {
      const db = await (await DuckDBInstance.create(":memory:")).connect();
      const column = (
        await db.runAndReadAll(`SELECT id, errata FROM '${stationsPath(store)}' ORDER BY id`)
      ).getRowObjectsJson();
      const file = JSON.parse(await readFile(errataPath(store), "utf8")) as Erratum[];
      return { column, file: file.map((e) => [e.id, e.stations, "rule" in e]) };
    };
    const mark = (code: string, marked?: boolean) =>
      ({ ...listed(code), ...(marked === undefined ? {} : { marked }) }) as ListedStation;
    // A list written before the adapter marked its stations, published with a list kept by hand.
    await refreshSource(store, sourceOf([mark("a"), mark("b"), mark("c")]), { now: NOW });
    await publishStations(store, [sourceOf([])], ["test"], [erratum(["test/a", "test/c"])]);
    // The rule over that list decides nothing, so the published stations stay, and the report says so.
    const carrying = await publishStations(store, [sourceOf([])], ["test"], [erratum([], rule)]);
    assert.deepEqual("carried" in carrying && [...carrying.carried], [
      ["test-ruled", { stations: 2, carried: 2 }],
    ]);
    assert.deepEqual(await published(), {
      column: [
        { id: "test/a", errata: ["test-ruled"] },
        { id: "test/b", errata: [] },
        { id: "test/c", errata: ["test-ruled"] },
      ],
      file: [["test-ruled", ["test/a", "test/c"], false]],
    });
    // Once the list marks them, the rule decides, both ways.
    await refreshSource(store, sourceOf([mark("a", false), mark("b", true), mark("c", true)]), {
      now: NOW,
    });
    // A rule of a source the store doesn't hold isn't in the report.
    const decided = await publishStations(
      store,
      [sourceOf([])],
      ["test"],
      [erratum([], rule), { ...erratum([], rule), id: "other-ruled", source: "other" }],
    );
    assert.deepEqual("carried" in decided && [...decided.carried], [
      ["test-ruled", { stations: 2, carried: 0 }],
    ]);
    assert.deepEqual(await published(), {
      column: [
        { id: "test/a", errata: [] },
        { id: "test/b", errata: ["test-ruled"] },
        { id: "test/c", errata: ["test-ruled"] },
      ],
      file: [["test-ruled", ["test/b", "test/c"], false]],
    });
  });

  it("lists an erratum given by a rule over a copy's clock at the relays matches.parquet finds, and keeps the undecided as published", async () => {
    // A relay of each of three USGS gauges, linked by decision.
    const of = (id: string): Source => ({
      metadata: { ...metadata, id },
      stations: async () =>
        ["r", "s", "t"].map((c) => ({ ...listed(c), id: `${id}/${c}`, source: id })),
    });
    const [usace, usgs] = [of("usace"), of("usgs")];
    for (const source of [usace, usgs]) await refreshSource(store, source, { now: NOW });
    const pairs = ["r", "s", "t"].map((c) => ({ a: `usace/${c}`, b: `usgs/${c}`, note: "" }));
    LINKS.push(...pairs);
    try {
      const erratum = (stations: string[], rule?: Erratum["rule"]): Erratum => ({
        id: "usace-relays",
        source: "usace",
        stations,
        since: null,
        until: null,
        error: "",
        handling: "kept",
        response: "",
        evidence: null,
        reported: null,
        report: null,
        ...(rule ? { rule } : {}),
      });
      const rule = {
        where: "every relay on another clock",
        test: (s: Record<string, unknown>) =>
          typeof s.relays_offset === "boolean" ? s.relays_offset : null,
      };
      const read = (a: string, months: number, confirmed: number, onTime?: number) => ({
        a,
        b: a.replace("usace", "usgs"),
        since: "2024-01-01T00:00:00.000Z",
        until: "2027-01-01T00:00:00.000Z",
        months: 30,
        hours: 20000,
        rms_m: 0.02,
        lag_h: 0,
        lag_rms_m: 0.02,
        reading_months: months,
        reading_confirmed: confirmed,
        ...(onTime === undefined ? {} : { reading_on_time: onTime }),
      });
      // r confirms an offset, s is equal at the same times in every month measured, and t confirms in too few months.
      await writeMatches(store, [
        read("usace/r", 30, 20, 0),
        read("usace/s", 30, 0, 30),
        read("usace/t", 30, 2, 0),
      ]);
      // As listed by hand, at s and t.
      await publishStations(
        store,
        [usace, usgs],
        ["usace", "usgs"],
        [erratum(["usace/s", "usace/t"])],
      );
      const ruled = await publishStations(
        store,
        [usace, usgs],
        ["usace", "usgs"],
        [erratum([], rule)],
      );
      assert.deepEqual("carried" in ruled && [...ruled.carried], [
        ["usace-relays", { stations: 2, carried: 1 }],
      ]);
      const members = async () =>
        (await readStationList(stationsPath(store)))!
          .filter((s) => s.errata?.includes("usace-relays"))
          .map((s) => s.id);
      assert.deepEqual(await members(), ["usace/r", "usace/t"]);
      // stations.parquet names the pairs its publish read, for a check to tell them from a later file's.
      assert.deepEqual(await readMetadata(stationsPath(store)), {
        [MATCHES_DIGEST]: matchesDigest(await readMatches(store)),
      });
      // Rows a build before `reading_on_time` wrote decide nothing, so every station keeps what was published.
      await writeMatches(store, [
        read("usace/r", 30, 0),
        read("usace/s", 30, 20),
        read("usace/t", 30, 20),
      ]);
      const before = await publishStations(
        store,
        [usace, usgs],
        ["usace", "usgs"],
        [erratum([], rule)],
      );
      assert.deepEqual("carried" in before && [...before.carried], [
        ["usace-relays", { stations: 2, carried: 2 }],
      ]);
      assert.deepEqual(await members(), ["usace/r", "usace/t"]);
      // A linked pair whose levels differ is a finding, which a publish can't look for while `matches` holds
      // no row for the pair, and clears once a row says they agree.
      const run = async (rows: ReturnType<typeof read>[], day: number) => {
        await writeMatches(store, rows);
        const result = await publishStations(
          store,
          [usace, usgs],
          ["usace", "usgs"],
          [erratum([], rule)],
          [],
          `2026-12-0${day}T00:00:00.000Z`,
        );
        assert.ok("count" in result);
        return {
          found: result.checks.rows
            .filter((r) => r.finding === "levels_differ")
            .map((r) => [r.station, r.other, r.first_seen]),
          past: (await readChecksHistory(checksHistoryPath(store)))
            .filter((r) => r.finding === "levels_differ")
            .map((r) => [r.station, r.other, r.first_seen, r.cleared]),
        };
      };
      const [first, third] = ["2026-12-01T00:00:00.000Z", "2026-12-03T00:00:00.000Z"];
      assert.deepEqual(await run([{ ...read("usace/r", 30, 0, 30), rms_m: 0.05 }], 1), {
        found: [["usace/r", "usgs/r", first]],
        past: [],
      });
      assert.deepEqual(await run([], 2), {
        found: [],
        past: [["usace/r", "usgs/r", first, null]],
      });
      assert.deepEqual(await run([read("usace/r", 30, 0, 30)], 3), {
        found: [],
        past: [["usace/r", "usgs/r", first, third]],
      });
    } finally {
      LINKS.splice(LINKS.length - pairs.length);
    }
  });

  it("publishes nothing while a source it should hold has no list", async () => {
    const other: Source = { ...sourceOf([]), metadata: { ...metadata, id: "other" } };
    assert.deepEqual(await publishStations(store, [sourceOf([])], ["test"], []), {
      missing: ["test"],
    });
    await writeStationList(stationListPath(store, "test"), []);
    assert.deepEqual(await publishStations(store, [sourceOf([]), other], ["test", "other"], []), {
      missing: ["other"],
    });
    assert.equal(await exists(stationsPath(store)), false);
    // Nor the definitions, which would then describe files this publish never rebuilt.
    await assert.rejects(readFile(join(store, "datapackage.json")));
    assert.deepEqual(await publishedSources(stationsPath(store)), []);
    // A new source with no list yet doesn't hold up the others.
    assert.deepEqual(await publishStations(store, [sourceOf([]), other], ["test"], []), {
      count: 0,
      links: { pairs: {}, dropped: [], skipped: [], wide: [], disagree: [], shifted: [], far: [] },
      datums: {
        joined: 0,
        fromFit: 0,
        computed: 0,
        far: [],
        unused: {},
        apart: [],
        above: [],
      },
      checks: {
        rows: [],
        otherSource: 0,
        withheld: 0,
        changes: { fresh: 0, returned: 0, cleared: 0 },
      },
      // No station is tidal, so no fit is read.
      fitComparisons: [],
      unknownErrata: [],
      carried: new Map(),
      waiting: new Map(),
    });
  });
});

describe("startedListOf", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "store-"));
  });
  afterEach(() => rm(store, { recursive: true }));

  it("is null for a source whose list was never started, and fails for one that's lost", async () => {
    assert.equal(await startedListOf(store, sourceOf([])), null);
    await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    assert.equal((await startedListOf(store, sourceOf([])))!.length, 1);
    await rm(stationListPath(store, "test"));
    await assert.rejects(startedListOf(store, sourceOf([])), /history for test but no list/);
  });

  it("fails for a source the published stations name with no list where this build reads it", async () => {
    const { stations } = await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
    await writeStations(stationsPath(store), stations);
    await rm(dirname(stationListPath(store, "test")), { recursive: true });
    await assert.rejects(startedListOf(store, sourceOf([])), /names test but there's no list/);
  });

  it("fails for a store with the source's series but no list or history", async () => {
    await writeRecent(todayFile(store), []);
    await assert.rejects(startedListOf(store, sourceOf([])), /test series but no list or history/);
  });

  it("reads a store over HTTP, which can't list its history", async () => {
    const server = createServer((request, response) =>
      readFile(join(store, request.url!)).then(
        (body) => response.end(body),
        () => ((response.statusCode = 404), response.end()),
      ),
    ).listen(0, "127.0.0.1");
    await once(server, "listening");
    const http = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      // A wrong store URL has no stations.parquet.
      await assert.rejects(
        startedListOf(`${http}/x`, sourceOf([])),
        /no http:.*\/x\/stations\.parquet/,
      );
      await writeStations(stationsPath(store), []);
      assert.equal(await startedListOf(http, sourceOf([])), null);
      await writeRecent(todayFile(store), []);
      await assert.rejects(startedListOf(http, sourceOf([])), /test series but no list/);
      await rm(todayFile(store));
      const old = "2020-01-01";
      await writeRecent(recentDayPath(store, "test", old), []);
      await writeJson(foldsPath(store, "test"), { folded: {}, pending: [old] });
      await assert.rejects(startedListOf(http, sourceOf([])), /test series but no list/);
      await rm(recentDayPath(store, "test", old));
      await refreshSource(store, sourceOf([listed("a")]), { now: NOW });
      await publishStations(store, [sourceOf([])], ["test"], []);
      assert.equal((await startedListOf(http, sourceOf([])))!.length, 1);
      await rm(stationListPath(store, "test"));
      await assert.rejects(startedListOf(http, sourceOf([])), /history for test but no list/);
    } finally {
      server.close();
    }
  });
});
