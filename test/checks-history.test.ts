import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FINDINGS, type CheckRow, type Finding } from "../src/checks.ts";
import {
  changes,
  keyOf,
  track,
  type Identity,
  type PastRow,
  type SeenRow,
} from "../src/checks-history.ts";

const EMPTY = {
  other: null,
  stations: null,
  how: null,
  months: null,
  hours: null,
  rms_m: null,
  lag_h: null,
  lag_rms_m: null,
  reading_months: null,
  reading_unmeasured: null,
  reading_confirmed: null,
  reading_on_time: null,
  reading_lags: null,
  reading_slots_of: null,
  reading_share: null,
  reading_share_zero: null,
  km: null,
  record: null,
  datum: null,
  offset_m: null,
  above_m: null,
  fit_offset_m: null,
  offset_source: null,
  count: null,
  below: null,
  above: null,
  years: null,
} as const;

const row = (finding: Finding, station: string, more: Partial<CheckRow> = {}): CheckRow => ({
  ...EMPTY,
  finding,
  station,
  detail: `${finding} at ${station}`,
  ...more,
});

const [T1, T2, T3, T4, T5] = [1, 2, 3, 4, 5].map((d) => `2026-12-0${d}T00:00:00.000Z`) as [
  string,
  string,
  string,
  string,
  string,
];
const NONE = { rows: [], past: [] };

describe("keyOf", () => {
  it("keeps a finding the same one whatever it measured, and tells apart what it is about", () => {
    const pair = row("levels_differ", "test/a", { other: "test/b", rms_m: 0.05, how: "id" });
    const moved: CheckRow = { ...pair, rms_m: 0.09, how: "group", detail: "other words" };
    assert.equal(keyOf(pair), keyOf(moved));
    assert.notEqual(keyOf(pair), keyOf({ ...pair, other: "test/c" }));
    assert.notEqual(keyOf(pair), keyOf({ ...pair, finding: "levels_shifted" }));
    const gap = row("datum_differs_from_fit", "test/a", { datum: "LAT", offset_m: 1 });
    const changed: CheckRow = { ...gap, offset_m: 2 };
    assert.equal(keyOf(gap), keyOf(changed));
    assert.notEqual(keyOf(gap), keyOf({ ...gap, datum: "MSL" }));
    const skipped = row("link_skipped", "test/a", { other: "test/b", how: "near" });
    assert.notEqual(keyOf(skipped), keyOf({ ...skipped, how: "data" }));
    const far = row("datum_join_far", "test/a", { record: "ticon/a" });
    assert.notEqual(keyOf(far), keyOf({ ...far, record: "ticon/b" }));
  });

  it("takes a group by all its stations and an unread inventory by its source", () => {
    const group = row("group_wide", "test/a", { stations: ["test/a", "test/b"] });
    assert.notEqual(keyOf(group), keyOf({ ...group, stations: ["test/a", "test/b", "test/c"] }));
    const unread = row("inventory_unread", "test/a", { stations: ["test/a", "test/b"] });
    assert.equal(keyOf(unread), keyOf({ ...unread, station: "test/0", stations: ["test/0"] }));
    assert.notEqual(keyOf(unread), keyOf({ ...unread, station: "other/a" }));
  });

  it("has a key for every finding, and for a kind another build wrote", () => {
    for (const finding of FINDINGS) assert.ok(keyOf(row(finding, "test/a")).includes(finding));
    const retired = { ...row("out_of_span", "test/a", { datum: "MSL" }), finding: "datums_differ" };
    const key = keyOf(retired as unknown as CheckRow);
    assert.ok(key.includes("datums_differ") && key.includes("MSL"));
    assert.notEqual(key, keyOf({ ...retired, datum: "LAT" } as unknown as CheckRow));
  });
});

describe("track", () => {
  const a = row("out_of_span", "test/a", { count: 3 });
  const b = row("out_of_span", "test/b", { count: 1 });
  const id = (r: CheckRow): Identity => ({
    finding: r.finding,
    station: r.station,
    other: r.other,
    stations: r.stations,
    how: r.how,
    record: r.record,
    datum: r.datum,
  });

  it("gives a finding the time of the publish that first finds it, and keeps it", () => {
    const first = track([a], NONE, T1);
    assert.deepEqual(first.rows, [{ ...a, first_seen: T1, returned: null }]);
    assert.deepEqual([first.past, first.interim], [[], []]);
    const second = track([{ ...a, count: 9 }, b], first, T2);
    assert.deepEqual(second.rows, [
      { ...a, count: 9, first_seen: T1, returned: null },
      { ...b, first_seen: T2, returned: null },
    ]);
    assert.deepEqual(changes(second, T2), { fresh: 1, returned: 0, cleared: 0 });
  });

  it("leaves a finding of a file written before the times were kept without one", () => {
    const tracked = track([a, b], { rows: [a], past: [] }, T2);
    assert.deepEqual(
      tracked.rows.map((r) => [r.station, r.first_seen]),
      [
        ["test/a", null],
        ["test/b", T2],
      ],
    );
    // One that then clears keeps none either.
    const cleared = track([b], tracked, T3);
    assert.deepEqual(cleared.past, [{ ...id(a), first_seen: null, returned: null, cleared: T3 }]);
  });

  it("moves a finding no longer found to the history with what it is about and no more, and back when it returns", () => {
    const first = track([a, b], NONE, T1);
    const second = track([b], first, T2);
    assert.deepEqual(second.past, [{ ...id(a), first_seen: T1, returned: null, cleared: T2 }]);
    assert.deepEqual(second.interim, second.past);
    assert.deepEqual(changes(second, T2), { fresh: 0, returned: 0, cleared: 1 });
    // Still gone: nothing changes.
    const third = track([b], second, T3);
    assert.deepEqual(third.past, second.past);
    assert.deepEqual(changes(third, T3), { fresh: 0, returned: 0, cleared: 0 });
    const fourth = track([{ ...a, count: 5 }, b], third, T4);
    assert.deepEqual(fourth.rows[0], { ...a, count: 5, first_seen: T1, returned: T4 });
    assert.deepEqual(fourth.past, []);
    // The history written before checks.parquet still holds the one that returns.
    assert.deepEqual(fourth.interim, third.past);
    assert.deepEqual(changes(fourth, T4), { fresh: 0, returned: 1, cleared: 0 });
    // A second clearing keeps when it last returned.
    assert.deepEqual(track([b], fourth, T5).past, [
      { ...id(a), first_seen: T1, returned: T4, cleared: T5 },
    ]);
  });

  it("doesn't clear a finding it couldn't look for, until a publish can", () => {
    const first = track([a, b], NONE, T1);
    const unchecked = (r: Identity) => r.station === "test/a";
    const second = track([b], first, T2, { unchecked });
    assert.deepEqual(second.past, [{ ...id(a), first_seen: T1, returned: null, cleared: null }]);
    assert.deepEqual(changes(second, T2), { fresh: 0, returned: 0, cleared: 0 });
    // Still unchecked, then checked and found: it comes back as if it never left.
    const third = track([b], second, T3, { unchecked });
    assert.deepEqual(third.past, second.past);
    const found = track([a, b], third, T4);
    assert.deepEqual(found.rows[0], { ...a, first_seen: T1, returned: null });
    assert.deepEqual(found.past, []);
    // Checked and not found: cleared at that publish.
    const gone = track([b], third, T4);
    assert.deepEqual(gone.past, [{ ...id(a), first_seen: T1, returned: null, cleared: T4 }]);
  });

  it("keeps out of the history a finding that names a station the store no longer shows", () => {
    const first = track([a, b], NONE, T1);
    const second = track([], first, T2, { ours: (r) => r.station !== "test/a" });
    assert.deepEqual(
      [second.past, second.interim].map((rows) => rows.map((r) => r.station)),
      [["test/b"], ["test/b"]],
    );
    // And drops one already there.
    const third = track([], second, T3, { ours: () => false });
    assert.deepEqual([third.past, third.interim], [[], []]);
  });

  it("loses no finding to a publish that stopped after it wrote the history and before checks.parquet", () => {
    const first = track([a, b], NONE, T1);
    // At T2 `a` was gone: the history says so, and checks.parquet is still T1's.
    const stopped = { rows: first.rows, past: track([b], first, T2).interim };
    assert.deepEqual(track([b], stopped, T3).past, [
      { ...id(a), first_seen: T1, returned: null, cleared: T2 },
    ]);
    // Found after all: it never left.
    const back = track([a, b], stopped, T3);
    assert.deepEqual(back.rows[0], { ...a, first_seen: T1, returned: null });
    assert.deepEqual(back.past, []);
  });

  it("loses no finding to a publish that stopped after checks.parquet and before the last history", () => {
    const first = track([a, b], NONE, T1);
    const second = track([b], first, T2);
    // At T3 `a` returned and `b` cleared: checks.parquet is T3's, the history the one written before it.
    const third = track([a], second, T3);
    const stopped = { rows: third.rows, past: third.interim };
    assert.deepEqual(stopped.past.map((r) => [r.station, r.cleared]).sort(), [
      ["test/a", T2],
      ["test/b", T3],
    ]);
    // Still found: its times stand, and the history drops its earlier row.
    const still = track([a], stopped, T4);
    assert.deepEqual(still.rows, [{ ...a, first_seen: T1, returned: T3 }]);
    assert.deepEqual(still.past, [{ ...id(b), first_seen: T1, returned: null, cleared: T3 }]);
    // Gone again: cleared now, after it returned, not when the earlier row says.
    const gone = track([], stopped, T4);
    assert.deepEqual(
      gone.past.find((r) => r.station === "test/a"),
      { ...id(a), first_seen: T1, returned: T3, cleared: T4 },
    );
  });

  it("takes checks.parquet's word over the history's where a build that keeps no times wrote it", () => {
    const past: PastRow[] = [{ ...id(a), first_seen: T1, returned: null, cleared: T2 }];
    // Found again by that build, and gone now: cleared now, not when the history says.
    assert.deepEqual(track([], { rows: [a], past }, T4, { untimed: true }).past, [
      { ...id(a), first_seen: T1, returned: null, cleared: T4 },
    ]);
  });

  it("takes two rows of one key as one finding", () => {
    const dropped = (reason: string) =>
      row("link_dropped", "test/a", { other: "test/z", detail: reason });
    const first = track([dropped("a decision"), dropped("its own ID")], NONE, T1);
    assert.deepEqual(
      first.rows.map((r) => r.first_seen),
      [T1, T1],
    );
    assert.deepEqual(changes(first, T1), { fresh: 1, returned: 0, cleared: 0 });
    assert.equal(track([dropped("its own ID")], first, T2).past.length, 0);
    assert.equal(track([], first, T2).past.length, 1);
    const twice: PastRow[] = [1, 2].map(() => ({
      ...id(a),
      first_seen: T1,
      returned: null,
      cleared: T2,
    }));
    const rows: SeenRow[] = [];
    assert.equal(track([], { rows, past: twice }, T3).past.length, 1);
  });

  it("carries a kind this build doesn't have, and clears it", () => {
    const retired = { ...a, finding: "datums_differ" } as unknown as CheckRow;
    const tracked = track([b], { rows: [retired, b], past: [] }, T2);
    assert.deepEqual(
      tracked.past.map((r) => [r.finding, r.station, r.cleared]),
      [["datums_differ", "test/a", T2]],
    );
  });
});
