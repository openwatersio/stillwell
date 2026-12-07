import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Flag, type Epoch, type StoredStation } from "../src/schema.ts";
import { writeObservations, writtenAt } from "../src/store/parquet.ts";
import { seriesPath, yearsPath } from "../src/store/paths.ts";
import { SOME_DAYS, unwrittenSplits } from "../src/store/splits.ts";

const epoch = (
  id: number,
  since: string | null,
  until: string | null,
  state: Epoch["state"],
): Epoch =>
  ({
    id,
    datum: "NAP",
    since,
    until,
    state,
    reference: null,
    reference_since: null,
    datums: {},
    to_current: null,
    seen: null,
  }) as Epoch;

const hourly = (from: string, to: string) => {
  const rows = [];
  for (let t = Date.parse(from); t < Date.parse(to); t += 3_600_000)
    rows.push({ time: t, level: 1, flag: Flag.good });
  return rows;
};

let store: string;
beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "splits-"));
});
afterEach(() => rm(store, { recursive: true, force: true }));

// Epoch 2 opened in 2020 and was rejected, so epoch 1 read on; a split in June 2026 then opens epoch 3.
const published = [
  epoch(1, null, null, "open"),
  epoch(2, "2020-01-01T00:00:00Z", null, "rejected"),
];
const station = {
  id: "rws/a",
  source: "rws",
  source_id: "a",
  epochs: [
    epoch(1, null, "2026-06-01T00:00:00Z", "closed"),
    published[1]!,
    epoch(3, "2026-06-01T00:00:00Z", null, "open"),
  ],
} as unknown as StoredStation;
const file = (epoch: number) => seriesPath(store, "levels", "rws", "a", 2026, epoch);

describe("unwrittenSplits", () => {
  it("looks for moved values only in epochs that take values, never a rejected one", async () => {
    await writeObservations(file(1), hourly("2026-01-01", "2026-11-01"), "NAP");
    await writeObservations(file(3), hourly("2026-06-01", "2026-11-01"), "NAP");
    const now = Date.parse("2026-12-01T00:00:00Z");
    const waiting = await unwrittenSplits(
      store,
      "rws",
      [station],
      new Map([["rws/a", published]]),
      now,
    );
    assert.deepEqual([...waiting], []);
  });

  it("keeps a station as published while a month between the new file's ends is empty", async () => {
    await writeObservations(file(1), hourly("2026-01-01", "2026-11-01"), "NAP");
    await writeObservations(
      file(3),
      [...hourly("2026-06-01", "2026-07-01"), ...hourly("2026-10-31", "2026-11-01")],
      "NAP",
    );
    const waiting = await unwrittenSplits(
      store,
      "rws",
      [station],
      new Map([["rws/a", published]]),
      Date.parse("2026-12-01T00:00:00Z"),
    );
    assert.match(waiting.get("rws/a") ?? "", /holds nothing in 2026-07/);
  });

  it("lets through a month the earlier file holds on fewer than three days, and no more", async () => {
    const waiting = async (septemberDays: number) => {
      const end = `2026-09-${String(1 + septemberDays).padStart(2, "0")}`;
      const before = [...hourly("2026-01-01", "2026-09-01"), ...hourly("2026-09-01", end)];
      await writeObservations(file(1), [...before, ...hourly("2026-10-01", "2026-11-01")], "NAP");
      await writeObservations(
        file(3),
        [...hourly("2026-06-01", "2026-09-01"), ...hourly("2026-10-01", "2026-11-01")],
        "NAP",
      );
      const out = await unwrittenSplits(
        store,
        "rws",
        [station],
        new Map([["rws/a", published]]),
        Date.parse("2026-12-01T00:00:00Z"),
      );
      return out.get("rws/a") ?? null;
    };
    assert.equal(await waiting(SOME_DAYS - 1), null);
    assert.match((await waiting(SOME_DAYS))!, /holds nothing in 2026-09/);
  });

  it("asks nothing of the new file for days the source has withdrawn", async () => {
    await writeObservations(file(1), hourly("2026-01-01", "2026-11-01"), "NAP");
    await writeObservations(
      file(3),
      [...hourly("2026-06-01", "2026-08-30"), ...hourly("2026-10-02", "2026-11-01")],
      "NAP",
    );
    const waiting = async (withdrawn?: Record<string, [string, string][]>) =>
      (
        await unwrittenSplits(
          store,
          "rws",
          [station],
          new Map([["rws/a", published]]),
          Date.parse("2026-12-01T00:00:00Z"),
          withdrawn,
        )
      ).get("rws/a") ?? null;
    assert.match((await waiting())!, /holds nothing in 2026-09/);
    assert.match(
      (await waiting({ "rws/b": [["2026-08-30", "2026-10-02"]] }))!,
      /holds nothing in 2026-09/,
    );
    assert.equal(await waiting({ "rws/a": [["2026-08-30", "2026-10-02"]] }), null);
    // A value the new file holds inside a withdrawn span fills no month for readings outside it.
    await writeObservations(
      file(3),
      [
        ...hourly("2026-06-01", "2026-08-30"),
        ...hourly("2026-09-20", "2026-09-21"),
        ...hourly("2026-10-02", "2026-11-01"),
      ],
      "NAP",
    );
    assert.match((await waiting({ "rws/a": [["2026-09-10", "2026-10-02"]] }))!, /in 2026-09/);
  });

  it("keeps a source's changed stations as published when a file it reads can't be read", async () => {
    await mkdir(dirname(yearsPath(store, "rws")), { recursive: true });
    await writeFile(yearsPath(store, "rws"), "not parquet");
    const waiting = await unwrittenSplits(store, "rws", [station], new Map([["rws/a", published]]));
    assert.match(waiting.get("rws/a") ?? "", /couldn't check its new epochs/);
  });
});

describe("writtenAt", () => {
  it("refuses a store that gives no last-modified time", () => {
    assert.equal(writtenAt("stations.parquet", 1_796_309_106_000n), 1_796_309_106_000);
    for (const value of [null, undefined, 0, "x"])
      assert.throws(() => writtenAt("stations.parquet", value), /no last-modified time/);
  });
});
