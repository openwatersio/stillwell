import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { withDatums } from "../src/datums.ts";
import { problems } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261206-chart-datum-against-lat.ts";
import type { Epoch, StoredStation } from "../src/schema.ts";
import { writeStations } from "../src/store/parquet.ts";
import { stationsPath } from "../src/store/paths.ts";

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

/** A series in PNP at `id`, with `datums` as offsets. */
const series = (
  id: string,
  datums: Record<string, number>,
  fields: Partial<StoredStation> = {},
): StoredStation => {
  const [source, source_id] = id.split("/") as [string, string];
  return {
    id,
    source,
    source_id,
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
    ...fields,
  };
};

// SKN 1.83 m above LAT, which isn't named; 0.13 m above it, which is.
const ABOVE = series("bsh/1", { SKN: -5.03, LAT: -3.2 });
const WITHIN = series("bsh/2", { SKN: -5.03, LAT: -4.9 });

const check = migration.steps.find((s) => "check" in s);

describe("the chart datum migration", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "chart-datum-"));
  });
  afterEach(() => rm(store, { recursive: true, force: true }));

  /** Writes `stations.parquet` as publish would, with `edit` applied to the published stations. */
  const publish = async (
    list: StoredStation[],
    edit: (s: StoredStation) => StoredStation = (s) => s,
  ) => {
    const { stations } = withDatums(list, []);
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
    await publish([ABOVE, WITHIN]);
    await verify();
  });

  it("passes a series that received a surface from one that may not name it", async () => {
    // Linked 3 km apart through NHN, so SKN is carried and LAT isn't; one has a LAT of its own within the limit.
    const at = { same_as: ["pegelonline/1", "pegelonline/2"], lon: 8 };
    const far = (id: string, datums: Record<string, number>) =>
      series(id, { NHN: -5.03, ...datums }, { same_as: ["bsh/1"], lon: 8.05 });
    const stations = await publish([
      series("bsh/1", { NHN: -5.03, SKN: -5.03, LAT: -3.2 }, at),
      far("pegelonline/1", {}),
      far("pegelonline/2", { LAT: -4.9 }),
      WITHIN,
    ]);
    const byId = (id: string) => stations.find((x) => x.id === id)!;
    for (const id of ["pegelonline/1", "pegelonline/2"])
      assert.equal(byId(id).datums.SKN, -5.03, id);
    // Its own LAT puts SKN within the limit, and its source charts to SKN.
    assert.equal(byId("pegelonline/2").chart_datum, "SKN");
    // With no LAT of its own, it takes no name from a series that may not hold it.
    assert.equal(byId("pegelonline/1").chart_datum, null);
    await verify();
  });

  it("fails a station that names a surface too far above its LAT", async () => {
    await publish([ABOVE, WITHIN], (s) => (s.id === "bsh/1" ? { ...s, chart_datum: "SKN" } : s));
    await assert.rejects(verify, /bsh\/1 names SKN, 1.83 m above its LAT/);
  });

  it("fails a store where no station names a surface within the limit", async () => {
    await publish([ABOVE]);
    await assert.rejects(verify, /0 stations name SKN or CD within/);
  });

  it("fails a station that names nothing where its source's surface is within the limit", async () => {
    await publish([ABOVE, WITHIN], (s) => (s.id === "bsh/2" ? { ...s, chart_datum: null } : s));
    await assert.rejects(verify, /bsh\/2 doesn't name SKN, 0.13 m above its LAT/);
  });

  it("passes a station that names another datum where its source's surface is within the limit", async () => {
    const other = series("bsh/3", { SKN: -5.03, LAT: -4.9 });
    await publish([ABOVE, WITHIN, other], (s) =>
      s.id === "bsh/3" ? { ...s, chart_datum: "LAT" } : s,
    );
    await verify();
  });

  it("fails a store where no station holds its source's surface above the limit without the name", async () => {
    await publish([WITHIN]);
    await assert.rejects(verify, /and 0 hold one/);
  });

  it("fails a store it can't read", async () => {
    await assert.rejects(verify);
  });
});
