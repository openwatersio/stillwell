import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkRows, type CheckRow } from "../src/checks.ts";
import { writeMatches, type DataMatch } from "../src/matches.ts";
import migration from "../src/migrations/20261206-checks-file.ts";
import type { LinkReport } from "../src/same-as.ts";
import { writeChecks, writeRows } from "../src/store/parquet.ts";
import { checksPath, stationsPath } from "../src/store/paths.ts";

let store: string;
beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "checks-file-"));
});
afterEach(() => rm(store, { recursive: true, force: true }));

const match = (a: string, b: string, fields: Partial<DataMatch> = {}): DataMatch => ({
  a,
  b,
  since: "2023-01-01T00:00:00Z",
  until: "2026-01-01T00:00:00Z",
  months: 24,
  hours: 17000,
  rms_m: 0.002,
  lag_h: 0,
  lag_rms_m: 0.002,
  ...fields,
});

// Linked a and b whose levels differ, and c and d, not linked, that agree only an hour apart.
const DIFFER = match("test/a", "test/b", { rms_m: 0.08, lag_rms_m: 0.08 });
const SHIFTED = match("test/c", "test/d", { rms_m: 0.12, lag_h: 1, lag_rms_m: 0.003 });
const MATCHES = [DIFFER, SHIFTED, match("test/a", "test/c", { rms_m: 0.2, lag_rms_m: 0.2 })];

const NO_LINKS: LinkReport = {
  pairs: {},
  dropped: [],
  skipped: [],
  wide: [],
  disagree: [],
  shifted: [],
};
const NO_DATUMS = { joined: 0, fromTide: 0, computed: 0, far: [], disagree: [] };
const REPORT: LinkReport = {
  ...NO_LINKS,
  dropped: [{ from: "test/a", to: "test/gone", reason: "no such station" }],
  disagree: [{ ...DIFFER, how: "data" }],
  shifted: [SHIFTED],
};

const writeStore = async (rows: CheckRow[]) => {
  await writeRows(
    stationsPath(store),
    ["a", "b", "c", "d"].map((code) => ({
      id: `test/${code}`,
      source: "test",
      source_id: code,
      same_as: code === "a" ? ["test/b"] : code === "b" ? ["test/a"] : [],
    })),
    { id: "VARCHAR", source: "VARCHAR", source_id: "VARCHAR", same_as: "VARCHAR[]" },
    "id",
  );
  await writeMatches(store, MATCHES);
  await writeChecks(checksPath(store), rows);
};
const rows = (links: LinkReport, held = new Set(["test"])) => checkRows(links, NO_DATUMS, held);
const verify = async () => {
  const check = migration.steps.find((s) => "check" in s)!;
  await ("verify" in check ? check.verify?.(store) : undefined);
};

describe("checkRows", () => {
  it("leaves out a finding that names a station of a source the store doesn't hold", () => {
    const links: LinkReport = {
      ...NO_LINKS,
      dropped: [
        { from: "test/a", to: "secret/x", reason: "no such station" },
        { from: "test/a", to: "test/gone", reason: "no such station" },
      ],
      wide: [["secret/y", "test/b"]],
    };
    assert.deepEqual(
      rows(links).map((r) => [r.finding, r.station, r.other, r.stations]),
      [["link_dropped", "test/a", "test/gone", null]],
    );
    assert.equal(rows(links, new Set(["test", "secret"])).length, 3);
  });

  it("carries the reports' numbers in typed columns", () => {
    const [far, differ] = checkRows(
      NO_LINKS,
      {
        ...NO_DATUMS,
        far: [{ station: "test/a", record: "ticon/a", km: NaN }],
        disagree: [
          { station: "test/a", datum: "MSL", source_m: -1, record: "noaa/a", record_m: -1.2 },
        ],
      },
      new Set(["test"]),
    );
    assert.deepEqual([far!.finding, far!.record, far!.km], ["datum_join_far", "ticon/a", null]);
    assert.match(far!.detail, /has no position/);
    assert.deepEqual(
      [differ!.datum, differ!.offset_m, differ!.record_offset_m, differ!.detail],
      ["MSL", -1, -1.2, "test/a's offset to MSL is -1 m from its source and -1.2 m from noaa/a."],
    );
  });
});

describe("20261206-checks-file", () => {
  it("passes when the file holds the store's own stations and every linked pair that differs", async () => {
    await writeStore(rows(REPORT));
    await verify();
  });

  it("fails on a pair it lacks, a pair matches.parquet doesn't support, or a station not listed", async () => {
    await writeStore(rows({ ...REPORT, disagree: [] }));
    await assert.rejects(verify, /levels_differ lacks test\/a test\/b/);
    await writeStore(rows({ ...REPORT, shifted: [] }));
    await assert.rejects(verify, /levels_shifted lacks test\/c test\/d/);
    await writeStore(
      rows({ ...REPORT, disagree: [...REPORT.disagree, { ...MATCHES[2]!, how: "group" }] }),
    );
    await assert.rejects(verify, /levels_differ names test\/a test\/c, which matches.parquet/);
    await writeStore(
      rows({ ...REPORT, skipped: [{ a: "test/a", b: "test/z", how: "near", reason: "x" }] }),
    );
    await assert.rejects(verify, /link_skipped names test\/z, which stations.parquet lacks/);
    await writeStore(
      rows(
        { ...REPORT, dropped: [{ from: "test/a", to: "secret/x", reason: "no such station" }] },
        new Set(["test", "secret"]),
      ),
    );
    await assert.rejects(verify, /names secret\/x, of a source this store doesn't hold/);
  });
});
