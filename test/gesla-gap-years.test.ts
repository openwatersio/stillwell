import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { writeBackfilled, type Ranges } from "../src/backfilled.ts";
import type { Migration } from "../src/jobs/migrations.ts";
import migration from "../src/migrations/20261203-gesla-gap-years.ts";
import type { StoredStation } from "../src/schema.ts";
import { writeRows, writeStationList } from "../src/store/parquet.ts";
import { stationListPath, stationsPath } from "../src/store/paths.ts";
import { writeYears } from "../src/store/years.ts";

const GAP = "pointe_a_pitre-125-fra-refmar";
// Its record states 1983, a year before the first file here, through 2026, which the step stops short of.
const ID = `gesla/${GAP}`;

const station = {
  id: ID,
  source: "gesla",
  source_id: GAP,
  datum: "ZERO",
  products: ["levels"],
  status: "active",
  live: false,
  interval_s: 3600,
  kind: "coastal",
  commercial_use: true,
  record_start: "1983-06-01T00:00:00.000Z",
  record_end: "2026-06-01T00:00:00.000Z",
  epochs: [
    {
      id: 1,
      datum: "ZERO",
      since: null,
      until: null,
      seen: null,
      reference: null,
      reference_since: null,
      datums: {},
      to_current: 0,
      state: "open",
    },
  ],
} as unknown as StoredStation;

let store: string;
beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "gesla-gap-years-"));
});
afterEach(() => rm(store, { recursive: true, force: true }));

const verify = async () => {
  const check = (migration as Migration).steps.find((s) => "check" in s)!;
  await ("verify" in check ? check.verify(store) : undefined);
};

/** The store as the steps leave it: files for 1984 and 1986 on, and every year to 2025 asked for. */
async function afterSteps({
  files = [1984, ...Array.from({ length: 40 }, (_, i) => 1986 + i)],
  asked = [[1983, 2026]] as Ranges,
  missing = [] as number[] | null,
} = {}): Promise<void> {
  await writeStationList(stationListPath(store, "gesla"), [station]);
  await writeYears(
    store,
    "gesla",
    files.map((year) => ({
      id: ID,
      epoch: 1,
      year,
      hours: 1,
      flags: [1, 0, 0, 0, 0],
      version: "1",
    })),
  );
  await writeBackfilled(store, "gesla", new Map([[ID, new Map([[1, asked]])]]));
  await writeRows(
    stationsPath(store),
    [{ id: ID, source: "gesla", missing_years: missing }],
    { id: "VARCHAR", source: "VARCHAR", missing_years: "INTEGER[]" },
    "id",
  );
}

describe("20261203-gesla-gap-years", () => {
  it("passes on a store the steps left", async () => {
    await afterSteps();
    await verify();
  });

  it("allows 2026 to stay listed", async () => {
    await afterSteps({ files: [1984, 1986], asked: [[1983, 2026]], missing: [2026] });
    await verify();
  });

  it("fails when a year before 2026 is listed", async () => {
    await afterSteps({ missing: [1985] });
    await assert.rejects(verify, /lists 1985/);
  });

  it("fails when a publish left a station's missing_years null", async () => {
    await afterSteps({ missing: null });
    await assert.rejects(verify, /has no missing_years/);
  });

  it("fails when nothing is listed but a gap was never asked for", async () => {
    await afterSteps({
      asked: [
        [1983, 1985],
        [1986, 2026],
      ],
    });
    await assert.rejects(verify, /no file for 1985, and no backfill recorded asking/);
  });

  it("fails when a year before the first file was never asked for", async () => {
    await afterSteps({ asked: [[1984, 2026]] });
    await assert.rejects(verify, /no file for 1983/);
  });

  it("fails at a station with no year file", async () => {
    await afterSteps({ files: [] });
    await assert.rejects(verify, /has no year file/);
  });

  it("fails when Pointe-à-Pitre has a file for 1985", async () => {
    await afterSteps({ files: Array.from({ length: 42 }, (_, i) => 1984 + i) });
    await assert.rejects(verify, /none for 1985/);
  });
});
