import assert from "node:assert/strict";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkRows, type CheckRow } from "../src/checks.ts";
import { offsetRows, withDatums } from "../src/datums.ts";
import { fitLats } from "../src/fit/datum-checks.ts";
import { datumsDigest, datumsVersion, writeFitDatums, type FitDatums } from "../src/fit/datums.ts";
import { engineVersion, type Fit } from "../src/fit/fit.ts";
import { emptyInputs } from "../src/fit/series.ts";
import { writeFits } from "../src/fit/store.ts";
import { problems } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261206-chart-datum-against-lat.ts";
import type { Epoch, StoredStation } from "../src/schema.ts";
import {
  writeChecks,
  writeOffsets,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import {
  checksPath,
  fitDatumsPath,
  fitsPath,
  offsetsPath,
  stationListPath,
  stationsPath,
} from "../src/store/paths.ts";

const NOW = "2026-11-25T00:00:00.000Z";

const EPOCH: Epoch = {
  id: 1,
  datum: "PNP",
  since: null,
  until: null,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: 0,
  state: "open",
};

/** A tidal PEGELONLINE series in PNP at `id`, whose source charts to SKN, with `datums` as offsets. */
const series = (
  id: string,
  datums: Record<string, number>,
  fields: Partial<StoredStation> = {},
): StoredStation => ({
  id: `pegelonline/${id}`,
  source: "pegelonline",
  source_id: id,
  name: "",
  lat: 54,
  lon: 8,
  country_code: null,
  kind: null,
  interval_s: 60,
  datum: "PNP",
  datums,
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
  min_interval_s: null,
  source_url: null,
  epochs: [EPOCH],
  tidal: true,
  ...fields,
});

/** A current fit of `pegelonline/<id>` whose LAT stands `lat` m above the zero. */
const fitOf = (id: string): Fit =>
  ({
    id: `pegelonline/${id}`,
    fitted: NOW,
    reason: null,
    version: "v1",
    since: "2006-01-01T00:00:00.000Z",
    until: "2025-01-01T00:00:00.000Z",
    z0_m: 5,
    engine: engineVersion(),
    held_out: 2025,
    held_out_rms_m: 0.15,
    inputs: JSON.stringify({
      ...emptyInputs(),
      epochs: [{ id: 1, since: null, until: null, to_current: 0, state: "open" }],
      digest: "d",
    }),
  }) as Fit;
const rowOf = (id: string, lat: number): FitDatums => ({
  id: `pegelonline/${id}`,
  version: "v1",
  fitted: NOW,
  reduced: NOW,
  reason: null,
  datum: "PNP",
  epoch: 1,
  since: "2006-01-01T00:00:00.000Z",
  until: "2025-01-01T00:00:00.000Z",
  months: 228,
  observed_hours: 166_000,
  inferred_hours: 0,
  observed: { MSL: 6 },
  predicted_since: "2007-01-01T00:00:00.000Z",
  predicted_until: "2026-01-01T00:00:00.000Z",
  predicted: { LAT: lat },
  ignored: [],
  package: datumsVersion(),
  digest: datumsDigest(datumsVersion()),
});

// SKN 5.03 m above the zero: 1.83 m above one fit's LAT, which isn't named; 0.13 m above another's, which is.
// Each also holds the LAT of a record 0.2 m below SKN, which the rule doesn't read.
const ABOVE = series("1", { SKN: -5.03, LAT: -4.83 });
const WITHIN = series("2", { SKN: -5.03, LAT: -4.83 });
const LATS = { "1": 3.2, "2": 4.9 } as Record<string, number>;

const check = migration.steps.find((s) => "check" in s);
/** The checks of a publish that named station 1 SKN without testing it, so it has no row. */
const untested = (rows: CheckRow[]) => rows.filter((r) => r.finding !== "chart_datum_above_lat");

describe("the chart datum migration", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "chart-datum-"));
  });
  afterEach(() => rm(store, { recursive: true, force: true }));

  /**
   * Writes the source's list and fits, then `offsets.parquet`, `checks.parquet` and
   * `stations.parquet` as publish would, with `edit` applied to the published stations and `rows`
   * to the checks.
   */
  const publish = async (
    list: StoredStation[],
    edit: (s: StoredStation) => StoredStation = (s) => s,
    rows: (r: CheckRow[]) => CheckRow[] = (r) => r,
  ) => {
    await writeStationList(stationListPath(store, "pegelonline"), list);
    const ids = list.map((s) => s.source_id).filter((id) => id in LATS);
    const fits = ids.map(fitOf);
    const reduced = ids.map((id) => rowOf(id, LATS[id]!));
    await writeFits(store, "pegelonline", fits, []);
    await writeFitDatums(store, "pegelonline", reduced);
    const read = {
      fits: new Map(fits.map((f) => [f.id, f])),
      datums: new Map(reduced.map((r) => [r.id, r])),
    };
    const { stations, report } = withDatums(
      list,
      [],
      new Map(),
      new Map(),
      fitLats(list, new Map([["pegelonline", read]])),
    );
    const links = {
      pairs: {},
      dropped: [],
      skipped: [],
      wide: [],
      disagree: [],
      shifted: [],
      far: [],
    };
    await writeOffsets(offsetsPath(store), stations.flatMap(offsetRows));
    await writeChecks(
      checksPath(store),
      rows(checkRows(links, report, new Set(["pegelonline"])).rows),
    );
    await writeStations(stationsPath(store), stations.map(edit));
    return stations;
  };
  const verify = () => {
    assert.ok(check && "verify" in check);
    return check.verify!(store);
  };

  it("is a migration the workflow can run", () => {
    assert.deepEqual(problems(migration), []);
  });

  it("passes a store published under the rule", async () => {
    const stations = await publish([ABOVE, WITHIN]);
    assert.deepEqual(
      stations.map((s) => s.chart_datum),
      [null, "SKN"],
    );
    await verify();
  });

  it("fails a station that names a surface too far above its fit's LAT", async () => {
    await publish([ABOVE, WITHIN], (s) => (s.source_id === "1" ? { ...s, chart_datum: "SKN" } : s));
    await assert.rejects(verify, /pegelonline\/1 names SKN, 1.83 m above its fit's LAT/);
  });

  it("fails a station that names nothing where its source's surface is within the limit", async () => {
    await publish([ABOVE, WITHIN], (s) => (s.source_id === "2" ? { ...s, chart_datum: null } : s));
    await assert.rejects(verify, /pegelonline\/2 doesn't name SKN, 0.13 m above its fit's LAT/);
  });

  it("passes a station that names another datum where its source's surface is within the limit", async () => {
    await publish([ABOVE, WITHIN], (s) => (s.source_id === "2" ? { ...s, chart_datum: "LAT" } : s));
    await assert.rejects(verify, /0 stations name SKN or CD within/);
    const other = series("3", { SKN: -5.03 });
    LATS["3"] = 4.9;
    try {
      await publish([ABOVE, WITHIN, other], (s) =>
        s.source_id === "3" ? { ...s, chart_datum: "LAT" } : s,
      );
      await verify();
    } finally {
      delete LATS["3"];
    }
  });

  it("fails a store where no station names a surface within the limit", async () => {
    await publish([ABOVE]);
    await assert.rejects(verify, /0 stations name SKN or CD within/);
  });

  it("fails a store where no row holds a refusal", async () => {
    await publish([WITHIN]);
    await assert.rejects(verify, /and 0 chart_datum_above_lat rows/);
  });

  it("fails a station that holds its source's surface above the limit unnamed with no row", async () => {
    await publish([ABOVE, WITHIN], undefined, (rows) =>
      rows.filter((r) => r.finding !== "chart_datum_above_lat"),
    );
    await assert.rejects(verify, /pegelonline\/1 holds SKN 1.83 m above its fit's LAT with no row/);
  });

  it("fails a row for a surface its station names, or with another offset or source", async () => {
    await publish([ABOVE, WITHIN], undefined, (rows) => [
      ...rows.map((r) =>
        r.finding === "chart_datum_above_lat" ? { ...r, offset_m: -5, offset_source: null } : r,
      ),
      ...rows
        .filter((r) => r.finding === "chart_datum_above_lat")
        .map((r) => ({ ...r, station: "pegelonline/2" })),
    ]);
    await assert.rejects(verify, (error: Error) => {
      assert.match(error.message, /pegelonline\/1 SKN: offset_m is -5, datums has -5.03/);
      assert.match(
        error.message,
        /pegelonline\/1 SKN: offset_source is null, datums_source has source/,
      );
      assert.match(error.message, /pegelonline\/2 SKN: the station names it/);
      return true;
    });
  });

  it("fails where publish couldn't read a source's fits", async () => {
    await publish([ABOVE, WITHIN], undefined, (rows) => [
      ...rows,
      { ...rows[0]!, finding: "fits_unread" as never, datum: null, stations: ["pegelonline/1"] },
    ]);
    await assert.rejects(verify, /couldn't read the fits of pegelonline/);
  });

  it("tests nothing against a source's fits rewritten after the publish read them", async () => {
    await publish(
      [ABOVE, WITHIN],
      (s) => (s.source_id === "1" ? { ...s, chart_datum: "SKN" } : s),
      untested,
    );
    // Older than stations.parquet, newer than offsets.parquet, which publish writes after reading the fits.
    const [offsets, later] = [new Date(Date.now() - 60_000), new Date(Date.now() - 30_000)];
    await utimes(offsetsPath(store), offsets, offsets);
    await utimes(fitsPath(store, "pegelonline"), later, later);
    await assert.rejects(verify, /0 stations name .* left out pegelonline, refitted since/);
  });

  it("leaves out a station whose row gives another LAT than its fit, as one refitted while publish ran", async () => {
    await publish([ABOVE, WITHIN], undefined, (rows) =>
      rows.map((r) =>
        r.finding === "chart_datum_above_lat" ? { ...r, fit_offset_m: -3.1, above_m: 1.93 } : r,
      ),
    );
    await assert.rejects(
      verify,
      /0 chart_datum_above_lat rows hold a refusal; left out 1 stations whose fit changed/,
    );
  });

  it("fails a row whose station has no LAT from the fits publish read, beside a row it can judge", async () => {
    const other = series("3", { SKN: -5.03 });
    LATS["3"] = 3.2;
    try {
      await publish([ABOVE, WITHIN, other]);
      // The datums row of station 1 gone, in a file no newer than the publish; that of station 3 still matches.
      await writeFitDatums(
        store,
        "pegelonline",
        ["2", "3"].map((id) => rowOf(id, LATS[id]!)),
      );
      const earlier = new Date(Date.now() - 60_000);
      await utimes(offsetsPath(store), earlier, earlier);
      for (const path of [fitsPath(store, "pegelonline"), fitDatumsPath(store, "pegelonline")])
        await utimes(path, new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
      await assert.rejects(
        verify,
        /^Error: 1 problems with chart datums, such as: pegelonline\/1 SKN: the fits publish read give the station no LAT here$/,
      );
    } finally {
      delete LATS["3"];
    }
  });

  it("counts the rows of a source refitted since the publish as unjudged", async () => {
    await publish([ABOVE, WITHIN]);
    const later = new Date(Date.now() + 60_000);
    await utimes(fitsPath(store, "pegelonline"), later, later);
    await assert.rejects(
      verify,
      /left out pegelonline, refitted since; left out 1 chart_datum_above_lat rows whose station has no LAT/,
    );
  });

  it("leaves out a station publish kept on its published epochs, which it didn't test", async () => {
    // Its list has a split whose files aren't written; publish kept the earlier epoch and its SKN.
    await publish(
      [ABOVE, WITHIN],
      (s) => (s.source_id === "1" ? { ...s, chart_datum: "SKN" } : s),
      untested,
    );
    const split: Epoch[] = [
      { ...EPOCH, until: "2025-06-01T00:00:00.000Z", state: "closed" },
      { ...EPOCH, id: 2, since: "2025-06-01T00:00:00.000Z" },
    ];
    await writeStationList(stationListPath(store, "pegelonline"), [
      { ...ABOVE, epochs: split },
      WITHIN,
    ]);
    await assert.rejects(verify, /left out 1 stations waiting for their new epochs/);
  });

  it("fails a store it can't read", async () => {
    await assert.rejects(verify);
  });
});
