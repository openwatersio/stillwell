import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import migration, {
  checkYears,
  COUNTED,
  COUNTS,
} from "../src/migrations/20261224-socib-backfill.ts";
import type { StoredStation } from "../src/schema.ts";
import { metadata } from "../src/sources/socib/index.ts";
import { writeStations } from "../src/store/parquet.ts";
import { stationsPath } from "../src/store/paths.ts";

/** The inventory the counts describe. */
const stored = () =>
  Object.entries(COUNTS).flatMap(([id, epochs]) =>
    epochs.flatMap(([from, counts], i) =>
      counts.map((n, j) => ({ id: `socib/${id}`, epoch: i + 1, year: from + j, flags: [n] })),
    ),
  );
type Row = ReturnType<typeof stored>[number];
const change = (id: string, year: number, levels: (n: number) => number): Row[] =>
  stored().map((r) =>
    r.id === `socib/${id}` && r.year === year ? { ...r, flags: r.flags.map(levels) } : r,
  );
const later = (iso: string, extra: Row[] = []) =>
  checkYears([...stored(), ...extra], Date.parse(iso));
const in2027 = { id: "socib/Station_Andratx", epoch: 1, year: 2027, flags: [9000] };

test("the SOCIB migration passes the years counted, and names one missing, short, swollen or added", () => {
  checkYears(stored(), COUNTED);
  assert.throws(() => checkYears([], COUNTED), /SantAntoni 1 2015 holds 0/);
  for (const row of stored())
    assert.throws(
      () =>
        checkYears(
          stored().filter((r) => r.id + r.epoch + r.year !== row.id + row.epoch + row.year),
          COUNTED,
        ),
      new RegExp(`${row.id} ${row.epoch} ${row.year} holds 0`),
    );
  assert.throws(
    () =>
      checkYears(
        change("Station_SaRapita", 2019, (n) => n * 0.98),
        COUNTED,
      ),
    /2019/,
  );
  assert.throws(
    () =>
      checkYears(
        change("Station_SaRapita", 2019, (n) => n * 1.02),
        COUNTED,
      ),
    /2019/,
  );
  assert.throws(() => later("2026-12-24T12:00Z", [in2027]), /2027 isn't expected/);
  assert.throws(
    () => later("2026-12-24T12:00Z", [{ ...in2027, epoch: 2, year: 2024 }]),
    /isn't expected/,
  );
});

test("the SOCIB migration lets the open year grow by the minutes since the count, and no more", () => {
  const grown = (n: number) => change("Station_Andratx", 2026, (levels) => levels + n);
  const [day, count] = [1440, COUNTS.Station_Andratx![0]![1].at(-1)!];
  checkYears(grown(3 * day), COUNTED + 3 * day * 60_000);
  assert.throws(
    () => checkYears(grown(3 * day + Math.ceil(count * 0.01) + 1), COUNTED + 3 * day * 60_000),
    /Andratx 1 2026/,
  );
});

test("after New Year the SOCIB migration fails only where every gauge is silent for days", () => {
  later("2027-01-02T00:00Z");
  later("2027-02-01T00:00Z", [in2027]);
  assert.throws(() => later("2027-02-01T00:00Z"), /no gauge holds 2027/);
  assert.throws(() => later("2028-02-01T00:00Z", [in2027]), /no gauge holds 2028/);
});

test("the SOCIB migration fails on a store with no inventory", async () => {
  const store = await mkdtemp(join(tmpdir(), "socib-backfill-"));
  try {
    await writeStations(
      stationsPath(store),
      Object.keys(COUNTS).map(
        (name) =>
          ({
            id: `socib/${name}`,
            source: "socib",
            source_id: name,
            datum: "geoid",
            products: ["levels"],
            license: metadata.license.id,
            attribution: metadata.attribution,
            epochs: [],
          }) as unknown as StoredStation,
      ),
    );
    const check = migration.steps.find((s) => "verify" in s)!;
    await assert.rejects(check.verify!(store), /no inventory/);
  } finally {
    await rm(store, { recursive: true, force: true });
  }
});
