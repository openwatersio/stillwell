import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StoredStation, ListedStation, Station } from "../src/schema.ts";
import { seriesPath } from "../src/store/paths.ts";
import { mergeStationList } from "../src/stations.ts";
import * as usgs from "../src/sources/usgs/index.ts";

const base = {
  source: "rws",
  name: "",
  lat: 0,
  lon: 0,
  country_code: "NL",
  kind: null,
  interval_s: 600,
  datum: "NAP",
  datums: {},
  products: ["levels"],
  first: null,
  last: null,
  license: "CC0-1.0",
  commercial_use: true,
  attribution: "",
  tide_station: null,
  same_as: [],
  status: "active",
  live: true,
  min_interval_s: 300,
  source_url: null,
} satisfies Omit<Station, "id" | "source_id">;

const station = (id: string, fields: Partial<Station> = {}): Station => ({
  ...base,
  id: `rws/${id}`,
  source_id: id,
  ...fields,
});

/** A station as the store holds it, with one open epoch in its datum. */
const held = (id: string, fields: Partial<StoredStation> = {}): StoredStation => {
  const s = station(id, fields);
  return {
    ...s,
    epochs: [
      {
        id: 1,
        datum: s.datum,
        since: null,
        until: null,
        seen: "2026-01-01T00:00:00Z",
        reference: null,
        reference_since: null,
        datums: s.datums,
        to_current: 0,
        state: "open",
      },
    ],
    ...fields,
  };
};

const options = {
  now: "2026-06-01T00:00:00Z",
  offsets: [0, 0] as [number, number],
  decisions: {},
};

describe("mergeStationList", () => {
  it("keeps the stored dates of offsets it keeps, as for a held epoch", () => {
    const was = { start: "1996-01-01", end: "2014-12-31" };
    const now = { start: "2012-01-01", end: "2030-12-31" };
    const dated = (datums: Record<string, number>, datums_period: typeof was | null) =>
      ({ ...station("a", { datums }), datums_period }) as ListedStation;
    const stored = held("a", { datums: { MSL: -1 } });
    const previous = { ...stored, datums_period: was } as StoredStation;
    const period = (listed: ListedStation, extra = {}) => {
      const merged = mergeStationList([previous], [listed], { ...options, ...extra });
      const s = merged.stations[0] as StoredStation & { datums_period?: typeof was | null };
      return [s.datums.MSL, s.datums_period];
    };
    assert.deepEqual(period(dated({ MSL: -1.1 }, now)), [-1.1, now]);
    // A reply with no offsets keeps the stored ones, and their dates.
    assert.deepEqual(period(dated({}, null)), [-1, was]);
    // A held epoch keeps the open one's offsets, so the fetched period isn't theirs.
    const moved = { ...dated({ MSL: -1.1 }, now), reference: { id: "later", since: "2020-01-01" } };
    const twice = {
      ...previous,
      epochs: [{ ...previous.epochs[0]!, since: "2026-05-01T00:00:00Z", reference: "first" }],
    };
    const merged = mergeStationList([twice], [moved], options);
    assert.equal(merged.changes[0]?.event, "held");
    const s = merged.stations[0] as StoredStation & { datums_period?: typeof was | null };
    assert.deepEqual([s.datums.MSL, s.datums_period], [-1, was]);
  });

  it("names the earlier epoch as the one to decide on when a station's history splits", () => {
    const listed: ListedStation = {
      ...station("a"),
      reference: { id: "NAP 2005", since: "2005-01-01" },
    };
    const { changes } = mergeStationList([held("a")], [listed], {
      ...options,
      archive: "previous",
    });
    // A to_current under this key converts the old-NAP epoch.
    assert.deepEqual(
      changes.map((c) => [c.event, c.key]),
      [["opened", "rws/a start"]],
    );
  });

  it("reports a new station's split, with the earlier epoch's key", () => {
    const { changes } = mergeStationList([], [station("a")], {
      ...options,
      splits: { "rws/a": [{ since: "2020-03-06", note: "the zero moved" }] },
    });
    assert.deepEqual(
      changes.map((c) => [c.event, c.key]),
      [["opened", "rws/a start"]],
    );
    assert.match(changes[0]!.reason!, /backfill the station from 2020-03-06/);
  });

  it("restarts a station listed in the wrong datum from the start, under a new id", () => {
    // Two NAP epochs, split at the 2005 revision, that never held a value.
    const nap = held("europlatform", {
      epochs: [
        {
          ...held("x").epochs[0]!,
          until: "2005-01-01T00:00:00Z",
          state: "closed",
          to_current: null,
        },
        {
          ...held("x").epochs[0]!,
          id: 2,
          since: "2005-01-01T00:00:00Z",
          reference: "NAP 2005",
          reference_since: "2005-01-01T00:00:00Z",
        },
      ],
    });
    const msl = station("europlatform", { datum: "MSL" });
    const restarts = { "rws/europlatform": { datum: "MSL", note: "measures against MSL" } };
    const { stations, changes } = mergeStationList([nap], [msl], {
      ...options,
      archive: "previous",
      restarts,
    });
    assert.deepEqual(
      stations[0]!.epochs.map((e) => [e.id, e.datum, e.since, e.until, e.state]),
      [[3, "MSL", null, null, "open"]],
    );
    assert.deepEqual(
      changes.map((c) => [c.event, c.from, c.to, c.key]),
      [["opened", "NAP", "MSL", "rws/europlatform start"]],
    );
    // The next refresh finds it in MSL already and changes nothing.
    const again = mergeStationList(stations, [msl], { ...options, archive: "previous", restarts });
    assert.deepEqual(again.changes, []);
    assert.deepEqual(again.stations[0]!.epochs, stations[0]!.epochs);
    // Once only: after a refresh in NAP (a rollback, say), MSL again doesn't restart the station and orphan its MSL epoch.
    const back = mergeStationList(stations, [station("europlatform")], {
      ...options,
      now: "2026-07-01T00:00:00Z",
      archive: "previous",
      restarts,
    });
    const forth = mergeStationList(back.stations, [msl], {
      ...options,
      now: "2026-08-01T00:00:00Z",
      archive: "previous",
      restarts,
    });
    assert.ok(forth.stations[0]!.epochs.some((e) => e.id === 3 && e.datum === "MSL"));
    // Without the decision, or with one for another datum, the change opens an epoch at the refresh.
    const others: Record<string, { datum: string; note: string }>[] = [
      {},
      { "rws/europlatform": { datum: "CD", note: "" } },
    ];
    for (const other of others) {
      const plain = mergeStationList([nap], [msl], {
        ...options,
        archive: "previous",
        restarts: other,
      });
      assert.equal(plain.stations[0]!.epochs.at(-1)!.since, options.now);
    }
  });

  it("keeps stations the source dropped, inactive and not live, and the committed tide_station", () => {
    const previous = [
      held("a", { tide_station: "ticon/a", live: true }),
      held("b", { live: true }),
    ];
    const { stations } = mergeStationList(previous, [station("a", { live: true })], options);
    assert.deepEqual(
      stations.map((s) => [s.id, s.status, s.live, s.tide_station]),
      [
        ["rws/a", "active", true, "ticon/a"],
        ["rws/b", "inactive", false, null],
      ],
    );
  });

  it("leaves first and last to the store", () => {
    const filled = { first: "2000-01-01T00:00:00Z", last: "2026-01-01T00:00:00Z" };
    const { stations } = mergeStationList(
      [held("a", filled), held("b", filled), held("c", filled)],
      [station("a", filled), station("b", { datum: "MSL" })],
      options,
    );
    assert.deepEqual(
      stations.map((s) => [s.id, s.first, s.last]),
      [
        ["rws/a", null, null],
        ["rws/b", null, null],
        ["rws/c", null, null],
      ],
    );
  });

  it("keeps a station active in a new epoch when its datum changes", () => {
    const previous = [held("a", { datums: { LAT: -1.2 } })];
    const moved = mergeStationList(
      previous,
      [station("a", { datum: "MSL", datums: { LAT: -1.5 } })],
      options,
    );
    assert.deepEqual(moved.changes, [
      {
        id: "rws/a",
        event: "opened",
        from: "NAP",
        to: "MSL",
        reason: undefined,
        key: `rws/a ${options.now}`,
      },
    ]);
    const [a] = moved.stations;
    assert.deepEqual([a!.datum, a!.datums, a!.status], ["MSL", { LAT: -1.5 }, "active"]);
    assert.deepEqual(
      a!.epochs.map((e) => [e.id, e.datum, e.datums, e.state]),
      [
        [1, "NAP", { LAT: -1.2 }, "closed"],
        [2, "MSL", { LAT: -1.5 }, "open"],
      ],
    );
  });

  it("opens an epoch when the source says the series moved under the same datum", () => {
    const previous = [held("a", { datums: { NAVD88: 1.2 } }), held("b")];
    const moved = (old: Station, listed: ListedStation) =>
      old.id === "rws/a" && listed.datums.NAVD88 !== old.datums.NAVD88
        ? `gage datum is now ${listed.datums.NAVD88} m above NAVD88`
        : null;
    const merged = mergeStationList(
      previous,
      [station("a", { datums: { NAVD88: 1.5 } }), station("b")],
      { ...options, seriesChanged: moved },
    );
    assert.deepEqual(merged.changes, [
      {
        id: "rws/a",
        event: "opened",
        from: "NAP",
        to: "NAP",
        reason: "gage datum is now 1.5 m above NAVD88",
        key: `rws/a ${options.now}`,
      },
    ]);
    const [a, b] = merged.stations;
    assert.deepEqual(
      a!.epochs.map((e) => [e.id, e.since, e.datums, e.state, e.to_current]),
      [
        [1, null, { NAVD88: 1.2 }, "closed", null],
        [2, options.now, { NAVD88: 1.5 }, "open", 0],
      ],
    );
    assert.equal(a!.status, "active");
    assert.equal(b!.epochs.length, 1);

    // Rejecting that change carries the station on in epoch 1, and doesn't
    // block a different move later.
    const decisions = { [`rws/a ${options.now}`]: { reject: true, note: "a misread altitude" } };
    const later = { ...options, now: "2027-06-01T00:00:00Z", decisions, seriesChanged: moved };
    const rejected = mergeStationList(
      merged.stations,
      [station("a", { datums: { NAVD88: 1.5 } })],
      later,
    );
    assert.deepEqual(
      rejected.stations[0]!.epochs.map((e) => e.state),
      ["open", "rejected"],
    );
    const again = mergeStationList(rejected.stations, [station("a", { datums: { NAVD88: 1.9 } })], {
      ...later,
      now: "2028-06-01T00:00:00Z",
    });
    assert.deepEqual(
      again.changes.map((c) => [c.event, c.reason]),
      [["opened", "gage datum is now 1.9 m above NAVD88"]],
    );
  });

  it("never gives a new datum the old one's offsets", () => {
    const { stations } = mergeStationList(
      [held("a", { datum: "PNP", datums: { NN: 5.2 } })],
      [station("a", { datum: "NN", datums: {} })],
      options,
    );
    assert.deepEqual(stations[0]!.datums, {});
    assert.deepEqual(stations[0]!.epochs[0]!.datums, { NN: 5.2 });
  });

  it("gives a moved zero under the same label only the offsets sent with it", () => {
    const { stations } = mergeStationList(
      [held("a", { datum: "GZ", datums: { NGVD29: 10 } })].map((s) => ({
        ...s,
        epochs: s.epochs.map((e) => ({ ...e, reference: "2001-01-01" })),
      })),
      [
        {
          ...station("a", { datum: "GZ", datums: {} }),
          reference: { id: "2026-01-01", since: "2026-01-01" },
        },
      ],
      options,
    );
    assert.deepEqual(
      stations[0]!.epochs.map((e) => e.datums),
      [{ NGVD29: 10 }, {}],
    );
    assert.deepEqual(stations[0]!.datums, {});
  });

  it("starts a new station's epoch where its source says the reference does", () => {
    const { stations } = mergeStationList(
      [],
      [{ ...station("a"), reference: { id: "2019-11-01", since: "2019-11-02" } }],
      options,
    );
    assert.equal(stations[0]!.epochs[0]!.since, "2019-11-02T00:00:00Z");
    assert.equal("reference" in stations[0]!, false);
  });

  it("keeps the committed datum when the source leaves it out, and skips new stations without one", () => {
    const { stations, changes } = mergeStationList(
      [held("a", { datum: "SKN", datums: { NHN: -5 } })],
      [
        { ...station("a"), datum: null, datums: {} },
        { ...station("b"), datum: null },
      ],
      options,
    );
    assert.deepEqual(changes, []);
    assert.deepEqual(
      stations.map((s) => [s.id, s.datum, s.datums, s.status]),
      [["rws/a", "SKN", { NHN: -5 }, "active"]],
    );
  });

  it("keeps committed offsets when the source sends none this time", () => {
    const { stations } = mergeStationList(
      [held("a", { datums: { MLLW: -2.4 } })],
      [station("a", { datums: {} })],
      options,
    );
    assert.deepEqual(stations[0]!.datums, { MLLW: -2.4 });
  });

  it("clears committed offsets the source marks as wrong", () => {
    const { stations, changes } = mergeStationList(
      [held("a", { datums: { MLLW: -2.4 } })],
      [{ ...station("a", { datums: {} }), no_datums: true }],
      options,
    );
    assert.deepEqual(changes, []);
    assert.deepEqual(stations[0]!.datums, {});
    assert.deepEqual(stations[0]!.epochs.at(-1)!.datums, {});
    assert.equal("no_datums" in stations[0]!, false);
  });

  it("lets a source see its own no_datums flag when it says a zero may have moved", () => {
    // A decided USGS gage whose decision USGS's new altitude sets aside.
    const stored = {
      ...held("422206071033901", { datum: "GAGE", datums: { NAVD88: -32.516 } }),
      id: "usgs/422206071033901",
      source: "usgs",
    };
    const listed = {
      ...station("422206071033901", { datum: "GAGE", datums: {} }),
      id: "usgs/422206071033901",
      source: "usgs",
      no_datums: true,
    };
    const { changes } = mergeStationList([stored], [listed], {
      ...options,
      seriesChanged: usgs.seriesChanged,
    });
    assert.deepEqual(
      changes.map((c) => [c.id, c.reason]),
      [["usgs/422206071033901", "USGS lists another altitude than GAGE_DATUMS decided against"]],
    );
  });

  it("leaves a held epoch's offsets for its decision to settle", () => {
    const stored = held("a", { datums: { MLLW: -2.4 } });
    // A change held for a decision: the open epoch carries on beside it.
    stored.epochs.push({
      ...stored.epochs[0]!,
      id: 2,
      since: "2026-11-01T00:00:00Z",
      state: "held",
    });
    const { stations } = mergeStationList(
      [stored],
      [{ ...station("a", { datums: {} }), no_datums: true }],
      options,
    );
    assert.deepEqual(
      stations[0]!.epochs.map((e) => e.datums),
      [{ MLLW: -2.4 }, { MLLW: -2.4 }],
    );
  });

  it("refuses an ID that isn't <source>/<source_id>", () => {
    assert.throws(() => mergeStationList([], [station("a", { id: "rws:a" })], options), /rws:a/);
  });

  it("refuses a source_id a URL would have to encode", () => {
    for (const code of ["a b", "a@b", "a+b", "a*", "..", "a%2Fb"])
      assert.throws(
        () => mergeStationList([], [station(code, { id: `rws/${code}` })], options),
        /a URL would have to encode/,
      );
  });
});

describe("seriesPath", () => {
  it("puts each station's files under its source code", () => {
    assert.equal(
      seriesPath("data", "levels", "rws", "hoekvanholland", 2026),
      "data/obs/rws/hoekvanholland/2026.parquet",
    );
  });
});
