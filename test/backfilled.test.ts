import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addRange,
  backfillStatus,
  missingYears,
  readBackfilled,
  recordWalk,
  wholeYears,
  writeBackfilled,
  type Backfilled,
  statedYears,
} from "../src/backfilled.ts";
import { writeYears } from "../src/store/years.ts";
import type { Epoch, Source } from "../src/schema.ts";

const NOW = Date.UTC(2026, 10, 15);
const at = (iso: string) => new Date(iso);
/** The years [from, to). */
const span = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

it("keeps disproved cache entries separate across stations and compaction rewrites", async () => {
  const root = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
  const at = Date.now();
  const invalidated = new Map([
    ["test/a levels 1 2001", { id: "test/a", epoch: 1, at }],
    ["test/b extremes 1 2002", { id: "test/b", epoch: 1, at }],
  ]);
  let record: Backfilled = new Map([["test/a", new Map([[1, [[2002, 2003]]]])]]);
  record.invalidated = new Map(invalidated);
  record.invalidated.set("test/b levels 1 2001", {
    id: "test/b",
    epoch: 1,
    at: at - 31 * 86_400_000,
  });
  for (let i = 0; i < 2; i++) {
    await writeBackfilled(root, "test", record);
    record = await readBackfilled(root, "test");
    assert.deepEqual(record.invalidated, invalidated);
    assert.equal(record.has("test/b"), false);
    assert.deepEqual(record.get("test/a")?.get(1), [[2002, 2003]]);
  }
});

describe("wholeYears", () => {
  it("takes the whole years a run asks for, and the current year when it reaches now", () => {
    assert.deepEqual(wholeYears(at("1986-01-01"), at("2026-01-01"), NOW), [1986, 2026]);
    assert.deepEqual(wholeYears(at("2026-01-01"), at("2027-01-01"), NOW), [2026, 2027]);
    // Not a year it starts or ends partway through, unless that end is now.
    assert.deepEqual(wholeYears(at("2023-05-01"), at("2025-03-01"), NOW), [2024, 2025]);
    assert.deepEqual(wholeYears(at("2025-01-01"), at("2026-12-01"), NOW), [2025, 2027]);
    // Never past this year, and null for no whole year.
    assert.deepEqual(wholeYears(at("2026-01-01"), at("2028-01-01"), NOW), [2026, 2027]);
    assert.equal(wholeYears(at("2024-02-01"), at("2024-11-01"), NOW), null);
  });
});

describe("addRange", () => {
  it("merges ranges that touch or overlap, in order", () => {
    assert.deepEqual(addRange([], 2020, 2023), [[2020, 2023]]);
    assert.deepEqual(addRange([[2020, 2023]], 2023, 2025), [[2020, 2025]]);
    assert.deepEqual(addRange([[2020, 2023]], 2010, 2012), [
      [2010, 2012],
      [2020, 2023],
    ]);
    assert.deepEqual(
      addRange(
        [
          [2010, 2012],
          [2020, 2023],
        ],
        2011,
        2021,
      ),
      [[2010, 2023]],
    );
  });
});

describe("recordWalk", () => {
  it("records each whole year an epoch's span reaches into, under that epoch, less failed ones", () => {
    const record: Backfilled = new Map();
    const span = (id: number, from: string, to: string) => ({
      epoch: { id },
      from: at(from),
      to: at(to),
    });
    recordWalk(
      record,
      { id: "test/a", live: true },
      [span(1, "1990-01-01", "2010-06-01"), span(2, "2010-06-01", "2027-01-01")],
      at("1990-01-01"),
      at("2027-01-01"),
      NOW,
      // 2010 failed in epoch 1 alone, so epoch 2 still has it.
      new Set(["1 2000", "1 2010"]),
    );
    assert.deepEqual(
      [...record.get("test/a")!],
      [
        [
          1,
          [
            [1990, 2000],
            [2001, 2010],
          ],
        ],
        [2, [[2010, 2027]]],
      ],
    );
    // A station that isn't live doesn't get the current year, whose later months would go unasked.
    recordWalk(
      record,
      { id: "test/c", live: false },
      [span(1, "2025-01-01", "2027-01-01")],
      at("2025-01-01"),
      at("2027-01-01"),
      NOW,
    );
    assert.deepEqual([...record.get("test/c")!], [[1, [[2025, 2026]]]]);
    // A walk that starts partway through a year, as a `preliminary` refetch does, records from the next.
    recordWalk(
      record,
      { id: "test/b", live: true },
      [span(1, "2025-06-01", "2027-01-01")],
      at("2025-06-01"),
      at("2027-01-01"),
      NOW,
    );
    assert.deepEqual([...record.get("test/b")!], [[1, [[2026, 2027]]]]);
  });
});

describe("missingYears", () => {
  const station = (
    files: number[],
    ranges: [number, number][],
    {
      stored = files,
      reachable = (_: number): boolean => true,
      closed = true,
      compacted = true,
    } = {},
  ) => ({
    files: new Set(files),
    stored: new Set(stored),
    asked: (y: number) => ranges.some(([a, b]) => y >= a && y < b),
    reachable,
    closed,
    compacted,
  });

  it("takes an empty year as sure outside the station's record, or where the source says so", () => {
    // 2000 is before the record, 2002 within it, 2004 and 2005 after it, and 2006 never asked for.
    // After an active station's record, the source may not have published yet.
    assert.deepEqual(
      missingYears(station([2001, 2003], [[2000, 2006]], { closed: false }), false, 2000, 2006),
      [2002, 2004, 2005, 2006],
    );
    const s = station([2001, 2003], [[2000, 2006]]);
    assert.deepEqual(missingYears(s, false, 2000, 2006), [2002, 2006]);
    assert.deepEqual(missingYears(s, true, 2000, 2006), [2006]);
    // A station with nothing stored may only have met an outage.
    assert.deepEqual(
      missingYears(station([], [[2000, 2003]]), false, 2000, 2002),
      span(2000, 2003),
    );
    assert.deepEqual(missingYears(station([], [[2000, 2003]]), true, 2000, 2002), []);
  });

  it("counts a year no backfill can reach as had, and a file outside its epoch's span as not", () => {
    const s = station([2003, 2004], [[2000, 2007]], {
      stored: [2003, 2004, 2005],
      reachable: (y) => y >= 2001,
    });
    assert.deepEqual(missingYears(s, false, 1998, 2006), [2005]);
  });

  it("doesn't count a file that holds only a neighbouring local year's first hours", () => {
    const s = { ...station([2001, 2002, 2003], [[2000, 2004]]), thin: new Set([2002]) };
    assert.deepEqual(missingYears(s, false, 2000, 2003), [2002]);
  });

  it("counts a file from compaction's first year on only where a range covers it", () => {
    const files = [2025, 2026, 2027];
    assert.deepEqual(missingYears(station(files, [[2020, 2026]]), false, 2020, 2027), [2026, 2027]);
    // A station that isn't live has its files from backfill alone.
    assert.deepEqual(missingYears(station(files, [], { compacted: false }), false, 2025, 2027), []);
    // A station compaction carried from January 1, 2027 has that year recorded.
    assert.deepEqual(missingYears(station(files, [[2020, 2028]]), false, 2020, 2027), []);
  });
});

describe("backfillStatus", () => {
  const source = (empty_means_none = false) =>
    ({ metadata: { id: "test", empty_means_none, hourly: true } }) as unknown as Pick<
      Source,
      "metadata" | "overrides" | "recordSpan" | "pollOnly"
    >;
  const epoch = (id: number, datum: string, since: string | null, until: string | null) =>
    ({ id, datum, since, until, state: until ? "closed" : "open" }) as Epoch;
  const station = (id: string, live = false, epochs = [epoch(1, "A", null, null)]) => ({
    id,
    live,
    status: live ? ("active" as const) : ("inactive" as const),
    epochs,
    products: ["levels" as const],
  });
  const row = (id: string, year: number, epoch = 1) => ({
    id,
    epoch,
    year,
    hours: 1,
    flags: [1, 0, 0, 0, 0],
    version: "v",
  });

  it("requires both reachable epochs of a split year", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    const s = source(true);
    s.metadata.archive = "previous";
    const split = "2005-02-05T00:00:00Z";
    const site = station("test/t", false, [
      epoch(1, "A", null, split),
      { ...epoch(2, "A", split, null), reference_since: null },
    ]);
    await writeYears(store, "test", [row(site.id, 2005)]);
    const check = async () =>
      (await backfillStatus(store, s, [site], NOW))?.missing.get(site.id)?.includes(2005);
    await writeBackfilled(store, "test", new Map([[site.id, new Map([[1, [[2005, 2006]]]])]]));
    assert.equal(await check(), true);
    await writeBackfilled(store, "test", new Map([[site.id, new Map([[2, [[2005, 2006]]]])]]));
    assert.equal(await check(), false);
    s.metadata.empty_means_none = false;
    assert.equal(await check(), false, "a file with the other side walked");
  });

  it("keeps spillover years missing even beside an unfinished split", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    const s = source();
    s.metadata.archive = "previous";
    s.metadata.utc_offsets = [10, 10];
    const split = "2019-02-05T00:00:00Z";
    const t = station("test/t", false, [
      epoch(1, "A", null, split),
      { ...epoch(2, "A", split, null), reference_since: null },
    ]);
    await writeYears(store, "test", [
      { ...row(t.id, 2019), hours: 700 },
      { ...row(t.id, 2020, 2), hours: 10 },
      { ...row(t.id, 2021, 2), hours: 8000 },
    ]);
    const missing = (await backfillStatus(store, s, [t], NOW))?.missing.get(t.id);
    assert.ok(missing?.includes(2019));
    assert.ok(missing?.includes(2020));
    s.metadata.utc_offsets = [-10, -10];
    const end = "2021-02-05T00:00:00Z";
    const last = station(t.id, false, [
      epoch(1, "A", null, end),
      { ...epoch(2, "A", end, null), reference_since: null },
    ]);
    await writeYears(store, "test", [
      { ...row(t.id, 2019), hours: 8000 },
      { ...row(t.id, 2020), hours: 10 },
      { ...row(t.id, 2021), hours: 700 },
    ]);
    const reversed = (await backfillStatus(store, s, [last], NOW))?.missing.get(t.id);
    assert.ok(reversed?.includes(2020));
    assert.ok(reversed?.includes(2021));
  });

  it("lists a year whose file holds no more hours than a local-time source's offset, after the first", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    const hours = (r: ReturnType<typeof row>, h: number) => ({ ...r, hours: h });
    await writeYears(store, "test", [
      // 2018 holds only 2019's first 10 local hours, as the start of the record does.
      hours(row("test/t", 2018), 10),
      ...[2019, 2020, 2022, 2023].map((y) => hours(row("test/t", y), 8000)),
      // 2021's local year has no file, so its UTC year holds 2022's first 10 hours.
      hours(row("test/t", 2021), 10),
    ]);
    await writeBackfilled(store, "test", new Map([["test/t", new Map([[1, [[2018, 2025]]]])]]));
    const local = { ...source(), metadata: { ...source().metadata, utc_offsets: [10, 10] } };
    const status = await backfillStatus(store, local as never, [station("test/t")], NOW);
    assert.deepEqual(status?.missing.get("test/t"), [2021]);
    // As does the last, whose few hours, behind UTC, are the record's end.
    await writeYears(store, "test", [
      ...[2019, 2020, 2022].map((y) => hours(row("test/t", y), 8000)),
      hours(row("test/t", 2021), 6),
      hours(row("test/t", 2023), 6),
    ]);
    const behind = { ...source(), metadata: { ...source().metadata, utc_offsets: [-6, -6] } };
    const end = await backfillStatus(store, behind as never, [station("test/t")], NOW);
    assert.deepEqual(end?.missing.get("test/t"), [2021]);
    // A file outside the station's series, an epoch it no longer has, adds no hours to the year's.
    await writeYears(store, "test", [
      ...[2019, 2020, 2022].map((y) => hours(row("test/t", y), 8000)),
      hours(row("test/t", 2021), 6),
      hours(row("test/t", 2021, 2), 8000),
      hours(row("test/t", 2023), 6),
    ]);
    const outside = await backfillStatus(store, behind as never, [station("test/t")], NOW);
    assert.deepEqual(outside?.missing.get("test/t"), [2021]);
    // A file outside the series doesn't move its first year, whose few hours are its record's end.
    await writeYears(store, "test", [
      hours(row("test/t", 2015, 2), 8000),
      hours(row("test/t", 2021), 6),
      ...[2022, 2023].map((y) => hours(row("test/t", y), 8000)),
    ]);
    const first = await backfillStatus(store, behind as never, [station("test/t")], NOW);
    assert.ok(!first?.missing.get("test/t")?.includes(2021), "2021 starts the series");
    // An hour more than the offset is the year's own.
    await writeYears(store, "test", [
      ...[2019, 2020, 2022].map((y) => hours(row("test/t", y), 8000)),
      hours(row("test/t", 2021), 7),
      hours(row("test/t", 2023), 6),
    ]);
    const over = await backfillStatus(store, behind as never, [station("test/t")], NOW);
    assert.deepEqual(over?.missing.get("test/t"), []);
    // A source whose empty answer is sure counts what it sent.
    const sure = { ...source(true), metadata: { ...source(true).metadata, utc_offsets: [10, 10] } };
    assert.deepEqual(
      (await backfillStatus(store, sure as never, [station("test/t")], NOW))?.missing.get("test/t"),
      [],
    );
    // A source on UTC counts every file, even one with no hours.
    await writeYears(store, "test", [
      ...[2019, 2020, 2022, 2023].map((y) => hours(row("test/t", y), 8000)),
      hours(row("test/t", 2021), 0),
    ]);
    const utc = await backfillStatus(store, source(), [station("test/t")], NOW);
    assert.deepEqual(utc?.missing.get("test/t"), []);
  });

  it("judges each station with levels from the source's first year", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    await writeYears(store, "test", [
      row("test/a", 1990),
      row("test/a", 1991),
      row("test/b", 2025),
      row("test/b", 2026),
      // A marked station's rows may be out of date, so it isn't judged.
      row("test/e", 2000),
      { id: "test/e", epoch: null, year: null },
      // Epoch 1's files from before its datum changed in 2005, two now outside its span.
      ...[2003, 2004, 2005, 2006].map((y) => row("test/f", y)),
      // A run cut short in 1996, having written 1990 to 1995.
      ...span(1990, 1996).map((y) => row("test/g", y)),
      // Nor does a station no longer listed set `since`.
      row("test/gone", 1900),
    ]);
    const all: [number, number][] = [[1986, 2027]];
    await writeBackfilled(
      store,
      "test",
      new Map([
        ["test/a", new Map([[1, all]])],
        ["test/c", new Map([[1, all]])],
        // Recorded before the datum change; epoch 2 has no years of its own.
        ["test/f", new Map([[1, all]])],
        ["test/g", new Map([[1, [[1986, 1992]] as [number, number][]]])],
        ["test/gone", new Map([[1, [[1850, 2027]] as [number, number][]]])],
      ]),
    );
    const status = await backfillStatus(
      store,
      source(),
      [
        // Its record is 1990 and 1991; every other year was asked for and found empty.
        station("test/a"),
        // Live, with only compaction's years.
        station("test/b", true),
        // Asked for every year, and found nothing, which may be an outage.
        station("test/c"),
        station("test/e"),
        station("test/f", false, [
          epoch(1, "A", null, "2005-01-01T00:00:00Z"),
          epoch(2, "B", "2005-01-01T00:00:00Z", null),
        ]),
        station("test/g"),
        // With no open epoch it has no span, and is left out rather than failing the source.
        station("test/h", false, [epoch(1, "A", null, "2020-01-01T00:00:00Z")]),
        { ...station("test/d"), products: ["predictions" as const] },
      ],
      NOW,
    );
    assert.equal(status?.since, 1990);
    assert.deepEqual(status?.missing.get("test/a"), []);
    assert.deepEqual(status?.missing.get("test/b"), span(1990, 2025).concat(2026));
    // Not live, so judged to last year.
    assert.deepEqual(status?.missing.get("test/c"), span(1990, 2026));
    // Before epoch 2 no backfill can ask, since the source serves only the current datum.
    assert.deepEqual(status?.missing.get("test/f"), span(2005, 2026));
    // It shows the year after its last stored one, not complete.
    assert.deepEqual(status?.missing.get("test/g"), [1996]);
    assert.equal(status?.missing.has("test/d"), false);
    assert.equal(status?.missing.has("test/e"), false);
    assert.equal(status?.missing.has("test/h"), false);
    // The record round-trips by epoch.
    assert.deepEqual(
      [...(await readBackfilled(store, "test")).get("test/g")!],
      [[1, [[1986, 1992]]]],
    );
  });

  it("leaves a source's empty years in its record missing unless its empty answer is sure", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    await writeYears(store, "test", [row("test/k", 1990), row("test/k", 1992)]);
    await writeBackfilled(store, "test", new Map([["test/k", new Map([[1, [[1986, 2027]]]])]]));
    const judged = async (metadata: object) =>
      (
        await backfillStatus(
          store,
          { metadata: { ...source().metadata, ...metadata } } as ReturnType<typeof source>,
          [station("test/k")],
          NOW,
        )
      )?.missing.get("test/k");
    // One that only skips them in a campaign keeps the gap inside the record.
    assert.deepEqual(await judged({ skip_empty: true }), [1991]);
    assert.deepEqual(await judged({ empty_means_none: true }), []);
  });

  it("takes an empty answer as sure from a source that says so", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    await writeYears(store, "test", [row("test/x", 2000)]);
    await writeBackfilled(
      store,
      "test",
      new Map([["test/c", new Map([[1, [[1986, 2027]] as [number, number][]]])]]),
    );
    const status = await backfillStatus(
      store,
      source(true),
      [station("test/c"), station("test/x")],
      NOW,
    );
    assert.deepEqual(status?.missing.get("test/c"), []);
  });

  it("counts a retired station's compacted year only once a backfill covered it", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    // Polled hourly from November 2026, retired in 2027, so compaction wrote only 2026's last weeks.
    await writeYears(
      store,
      "test",
      span(2020, 2027).map((y) => row("test/r", y)),
    );
    await writeBackfilled(
      store,
      "test",
      new Map([["test/r", new Map([[1, [[2020, 2026]] as [number, number][]]])]]),
    );
    const status = await backfillStatus(store, source(), [station("test/r")], Date.UTC(2027, 5, 1));
    assert.deepEqual(status?.missing.get("test/r"), [2026]);
  });

  it("judges a station with nothing stored at least through the source's first year", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    // The source's only files are this year's, and the station's only walk found nothing before them.
    await writeYears(store, "test", [row("test/x", 2026)]);
    await writeBackfilled(
      store,
      "test",
      new Map([["test/n", new Map([[1, [[1980, 1990]] as [number, number][]]])]]),
    );
    const status = await backfillStatus(
      store,
      source(),
      [station("test/n"), station("test/x", true)],
      NOW,
    );
    assert.deepEqual(status?.missing.get("test/n"), [2026]);
  });

  it("judges only the years of the record a source states for a station", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    await writeYears(store, "test", [
      row("test/old", 1800),
      // A record from 2006, whole, then one that starts and ends mid-year with a gap in 2010.
      ...span(2006, 2027).map((y) => row("test/whole", y)),
      ...[2006, 2007, 2008, 2009, 2011].map((y) => row("test/gap", y)),
    ]);
    const records: Record<string, { first: string | null; last: string | null }> = {
      "test/old": { first: "1800-01-01T00:00:00Z", last: "1800-12-31T23:00:00Z" },
      "test/whole": { first: "2006-01-01T01:00:00Z", last: "2026-05-31T23:00:00Z" },
      "test/gap": { first: "2006-07-01T00:00:00Z", last: "2013-03-01T00:00:00Z" },
      "test/none": { first: "2001-04-01T00:00:00Z", last: "2002-04-01T00:00:00Z" },
      "test/open": { first: "2024-04-01T00:00:00Z", last: null },
    };
    const stations = Object.keys(records).map((id) => ({
      ...station(id),
      status: "active" as const,
    }));
    const status = await backfillStatus(
      store,
      { ...source(), recordSpan: (s) => records[s.id]! },
      stations,
      NOW,
    );
    assert.deepEqual(status?.missing.get("test/old"), []);
    assert.deepEqual(status?.missing.get("test/whole"), []);
    // Through the record's end, past the year after its last file.
    assert.deepEqual(status?.missing.get("test/gap"), [2010, 2012, 2013]);
    assert.deepEqual(status?.missing.get("test/none"), [2001, 2002]);
    assert.deepEqual(status?.missing.get("test/open"), [2024, 2025]);
  });

  it("leaves a station unjudged when its stated record ends before the source's first year", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    await writeYears(store, "test", [row("test/x", 1990)]);
    const recordSpan = (s: { id: string }) =>
      s.id === "test/n"
        ? { first: "1900-01-01T00:00:00Z", last: "1950-01-01T00:00:00Z" }
        : { first: null, last: null };
    const status = await backfillStatus(
      store,
      { ...source(), recordSpan },
      [station("test/n"), station("test/x")],
      NOW,
    );
    assert.equal(status?.missing.has("test/n"), false);
  });

  it("judges no year missing at a station its source serves only its last days of", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    // Both first polled in 2025, with nothing asked of a backfill; one more with nothing stored.
    await writeYears(store, "test", [
      row("test/window", 2025),
      row("test/window", 2026),
      row("test/archive", 2025),
      row("test/archive", 2026),
    ]);
    const polled = { ...source(), pollOnly: (s: { id: string }) => s.id !== "test/archive" };
    const stations = [
      station("test/window", true),
      station("test/archive", true),
      station("test/new", true),
      station("test/gone"),
    ];
    const status = await backfillStatus(store, polled, stations, NOW);
    assert.deepEqual(status?.missing.get("test/window"), []);
    assert.deepEqual(status?.missing.get("test/archive"), [2026]);
    // Nothing polled yet, so nothing says this year is whole, but no backfill can add a year before it.
    assert.deepEqual(status?.missing.get("test/new"), [2026]);
    // One no longer polled, with nothing stored, has nothing it can gain.
    assert.deepEqual(status?.missing.get("test/gone"), []);
    // Early in a year, the source still serves last year's last days.
    const january = await backfillStatus(store, polled, stations, Date.UTC(2027, 0, 10));
    assert.deepEqual(january?.missing.get("test/new"), [2026, 2027]);
    // On the 31st day of the year, 31 days back is still last year; on the 32nd it isn't.
    const lastDay = await backfillStatus(store, polled, stations, Date.UTC(2027, 0, 31, 12));
    assert.deepEqual(lastDay?.missing.get("test/new"), [2026, 2027]);
    const firstOut = await backfillStatus(store, polled, stations, Date.UTC(2027, 1, 1, 12));
    assert.deepEqual(firstOut?.missing.get("test/new"), [2027]);
    const february = await backfillStatus(store, polled, stations, Date.UTC(2027, 1, 10));
    assert.deepEqual(february?.missing.get("test/new"), [2027]);
  });

  it("is null for a source with no inventory", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-backfilled-"));
    assert.equal(await backfillStatus(store, source(), [], NOW), null);
  });
});

describe("statedYears", () => {
  const station = {} as Parameters<typeof statedYears>[1];

  it("gives the years a stated record starts and ends in", () => {
    const recordSpan = () => ({
      first: "1983-12-31T23:00:00.000Z",
      last: "2026-01-01T00:00:00.000Z",
    });
    assert.deepEqual(statedYears({ recordSpan }, station), [1983, 2026]);
  });

  it("leaves an end open where the source states none", () => {
    assert.deepEqual(statedYears({}, station), [-Infinity, Infinity]);
    const recordSpan = () => ({ first: null, last: "2006-06-01T00:00:00.000Z" });
    assert.deepEqual(statedYears({ recordSpan }, station), [-Infinity, 2006]);
  });
});
