import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { withDatums } from "../src/datums.ts";
import { writeFitDatums, type FitDatums } from "../src/fit/datums.ts";
import { emptyInputs } from "../src/fit/series.ts";
import { writeFits } from "../src/fit/store.ts";
import type { Fit } from "../src/fit/fit.ts";
import { problems } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261206-chart-datum-against-lat.ts";
import type { Epoch, StoredStation } from "../src/schema.ts";
import { writeAnalysis } from "../src/store/analysis.ts";
import { writeStationList, writeStations } from "../src/store/parquet.ts";
import { stationListPath, stationsPath } from "../src/store/paths.ts";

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

/** A BSH series in PNP with SKN `skn` m and LAT `lat` m below the zero, as offsets; no LAT where it's undefined. */
const series = (number: number, skn: number, lat?: number): StoredStation => ({
  id: `bsh/${number}`,
  source: "bsh",
  source_id: String(number),
  name: "",
  lat: 54,
  lon: number,
  country_code: null,
  kind: null,
  interval_s: 60,
  datum: "PNP",
  datums: { SKN: skn, ...(lat === undefined ? {} : { LAT: lat }) },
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
});

const check = migration.steps.find((s) => "check" in s);

describe("the chart datum migration", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "chart-datum-"));
  });
  afterEach(() => rm(store, { recursive: true, force: true }));

  /** Writes the list and `stations.parquet` as publish would, with `edit` applied to the published stations. */
  const publish = async (
    list: StoredStation[],
    lats: Map<string, number> = new Map(),
    edit: (s: StoredStation) => StoredStation = (s) => s,
  ) => {
    await writeStationList(stationListPath(store, "bsh"), list);
    const { stations } = withDatums(list, [], new Map(), lats);
    await writeStations(stationsPath(store), stations.map(edit));
  };
  const verify = () => {
    assert.ok(check && "verify" in check);
    return check.verify!(store);
  };
  // SKN 1.83 m above LAT; 0.13 m above it; no LAT.
  const LIST = [series(1, -5.03, -3.2), series(2, -5.03, -4.9), series(3, -5.03)];

  it("is a migration the workflow can run", () => {
    assert.deepEqual(problems(migration), []);
  });

  it("passes a store published under the rule", async () => {
    await publish(LIST);
    await verify();
  });

  it("fails a station that names a surface too far above its LAT", async () => {
    await publish(LIST, new Map(), (s) => (s.id === "bsh/1" ? { ...s, chart_datum: "SKN" } : s));
    await assert.rejects(verify, /bsh\/1 names SKN, 1.83 m above its LAT/);
  });

  it("fails a station whose source charts to a surface within the limit that doesn't name it", async () => {
    await publish(LIST, new Map(), (s) => (s.id === "bsh/2" ? { ...s, chart_datum: null } : s));
    await assert.rejects(verify, /bsh\/2 doesn't name SKN, 0.13 m above its LAT/);
  });

  it("fails a station with no LAT that doesn't name its source's surface", async () => {
    await publish(LIST, new Map(), (s) => (s.id === "bsh/3" ? { ...s, chart_datum: null } : s));
    await assert.rejects(verify, /bsh\/3 doesn't name SKN, with no LAT to test it/);
  });

  it("tests against a station's own fit where `datums` has no LAT", async () => {
    const fit = {
      id: "bsh/3",
      fitted: "2026-11-25T00:00:00.000Z",
      reason: null,
      version: "v1",
      variance_explained: 0.95,
      engine: "e",
      inputs: JSON.stringify({ ...emptyInputs(), epochs: [EPOCH] }),
    } as unknown as Fit;
    await writeFits(store, "bsh", [fit], []);
    await writeFitDatums(store, "bsh", [
      {
        id: "bsh/3",
        version: "v1",
        fitted: fit.fitted,
        reduced: fit.fitted,
        reason: null,
        datum: "PNP",
        epoch: 1,
        since: null,
        until: null,
        months: null,
        observed_hours: null,
        inferred_hours: null,
        observed: null,
        predicted_since: null,
        predicted_until: null,
        predicted: { LAT: 3.2 },
        ignored: [],
        package: "p",
        digest: "d",
      } satisfies FitDatums,
    ]);
    await writeAnalysis(store, "bsh", [
      {
        id: "bsh/3",
        analyzed: "2026-11-01T00:00:00Z",
        rules: "r",
        judge: "j",
        tidal: true,
        tide_m: 1.4,
        days: 365,
        drains: 0,
        step_s: 60,
        sea_level: null,
        requalified: null,
      },
    ]);
    const lats = new Map([["bsh/3", -3.2]]);
    await publish(LIST, lats);
    await verify();
    // The fit puts SKN 1.83 m above the lowest tide, which a station naming it fails.
    await publish(LIST, lats, (s) => (s.id === "bsh/3" ? { ...s, chart_datum: "SKN" } : s));
    await assert.rejects(verify, /bsh\/3 names SKN, 1.83 m above its LAT/);
  });

  it("fails a store it can't read", async () => {
    await assert.rejects(verify);
    await publish(LIST);
    await rm(stationListPath(store, "bsh"));
    await assert.rejects(verify, /bsh has stations published and no list/);
  });
});
