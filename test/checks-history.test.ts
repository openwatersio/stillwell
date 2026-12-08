import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FINDINGS, type CheckRow, type Finding } from "../src/checks.ts";
import {
  carriedCredit,
  changes,
  findingId,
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
  epoch: null,
  since: null,
  before: null,
  step_m: null,
  threshold_m: null,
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

  it("takes a pair without a direction either way round, and a group in any order", () => {
    for (const finding of ["levels_differ", "levels_shifted", "link_skipped"] as const) {
      const pair = row(finding, "test/a", { other: "test/b", how: "near" });
      assert.equal(keyOf(pair), keyOf({ ...pair, station: "test/b", other: "test/a" }));
    }
    // A dropped link runs from the station that names it.
    const dropped = row("link_dropped", "test/a", { other: "test/b" });
    assert.notEqual(keyOf(dropped), keyOf({ ...dropped, station: "test/b", other: "test/a" }));
    const group = row("group_wide", "test/a", { stations: ["test/a", "test/b", "test/c"] });
    assert.equal(
      keyOf(group),
      keyOf({ ...group, station: "test/c", stations: ["test/c", "test/a", "test/b"] }),
    );
  });

  it("gives a finding an ID that stays as it is", () => {
    const pair = row("levels_differ", "test/a", { other: "test/b", rms_m: 0.05 });
    // Pinned: a change to the identity rule must raise IDENTITY_VERSION, and changes every ID.
    assert.equal(findingId(pair), "c46e7957b2e328fb");
    assert.equal(
      findingId({ ...pair, station: "test/b", other: "test/a", rms_m: 0.2 } as CheckRow),
      "c46e7957b2e328fb",
    );
    assert.match(findingId(row("out_of_span", "test/a")), /^[0-9a-f]{16}$/);
    assert.notEqual(
      findingId(row("out_of_span", "test/a")),
      findingId(row("out_of_span", "test/b")),
    );
  });

  it("has a key for every finding, and for a kind another build wrote", () => {
    for (const finding of FINDINGS) assert.ok(keyOf(row(finding, "test/a")).includes(finding));
    const retired = { ...row("out_of_span", "test/a", { datum: "MSL" }), finding: "datums_differ" };
    const key = keyOf(retired as unknown as CheckRow);
    assert.ok(key.includes("datums_differ") && key.includes("MSL"));
    assert.notEqual(key, keyOf({ ...retired, datum: "LAT" } as unknown as CheckRow));
  });
});

describe("carriedCredit", () => {
  const gap = row("datum_differs_from_fit", "test/a", {
    datum: "LAT",
    offset_m: -1,
    offset_source: "computed",
  });
  const station = {
    datums: { LAT: -1, MSL: 0.2 },
    datums_source: { LAT: "computed", MSL: "source" },
    datums_attribution: ["Another Agency"],
  };

  it("gives the station's credits while it carries the row's offset, none owed included", () => {
    assert.deepEqual(carriedCredit(gap, station), ["Another Agency"]);
    assert.deepEqual(carriedCredit(gap, { ...station, datums_attribution: [] }), []);
  });

  it("gives none known once the station is gone, or its offset changed or comes from elsewhere", () => {
    assert.equal(carriedCredit(gap, undefined), null);
    // Its own fit's LAT now, with nothing carried: the empty list isn't this offset's credit.
    const fitted = { datums: { LAT: -1 }, datums_source: { LAT: "fit" }, datums_attribution: [] };
    assert.equal(carriedCredit(gap, fitted), null);
    // Carried again, from another series, at another value.
    assert.equal(carriedCredit(gap, { ...station, datums: { LAT: -1.3 } }), null);
    assert.equal(carriedCredit(gap, { ...station, datums: {}, datums_source: {} }), null);
    // An offset that was never carried owes none.
    assert.equal(carriedCredit({ ...gap, offset_source: "source" }, station), null);
  });
});

describe("track", () => {
  const a = row("out_of_span", "test/a", { count: 3 });
  const b = row("out_of_span", "test/b", { count: 1 });
  // A row of checks.parquet, and one of the history: the finding as last found, without its sentence.
  const seen = (
    r: CheckRow,
    first_seen: string | null,
    last_seen: string,
    returned: string | null = null,
  ): SeenRow => ({
    ...r,
    finding_id: findingId(r),
    first_seen,
    returned,
    last_seen,
    offset_attribution: null,
  });
  const gone = (r: SeenRow, cleared: string | null): PastRow => {
    const { detail: _, ...rest } = r;
    return { ...rest, cleared };
  };

  it("gives a finding the time of the publish that first finds it, and keeps it", () => {
    const first = track([a], NONE, T1);
    assert.deepEqual(first.rows, [seen(a, T1, T1)]);
    assert.deepEqual([first.past, first.interim], [[], []]);
    const second = track([{ ...a, count: 9 }, b], first, T2);
    assert.deepEqual(second.rows, [seen({ ...a, count: 9 }, T1, T2), seen(b, T2, T2)]);
    assert.deepEqual(changes(second, T2), { fresh: 1, returned: 0, cleared: 0 });
  });

  it("leaves a finding of a file written before the times were kept without one, last seen when that file was written", () => {
    const tracked = track([a, b], { rows: [a], past: [] }, T2);
    assert.deepEqual(tracked.rows, [seen(a, null, T2), seen(b, T2, T2)]);
    // One that clears at the first publish that keeps the times was last seen by the file before.
    const cleared = track([b], { rows: [a, b], past: [], written: T1 }, T3);
    assert.deepEqual(cleared.past, [gone(seen(a, null, T1), T3)]);
    assert.deepEqual(track([b], { rows: [a, b], past: [] }, T3).past[0]!.last_seen, null);
  });

  it("moves a finding no longer found to the history as it was last found, without its sentence, and back when it returns", () => {
    const first = track([a, b], NONE, T1);
    const second = track([{ ...b, count: 2 }], first, T2);
    assert.deepEqual(second.past, [gone(seen(a, T1, T1), T2)]);
    assert.equal("detail" in second.past[0]!, false);
    assert.equal(second.past[0]!.count, 3);
    assert.deepEqual(second.interim, second.past);
    assert.deepEqual(changes(second, T2), { fresh: 0, returned: 0, cleared: 1 });
    // Still gone: nothing changes.
    const third = track([b], second, T3);
    assert.deepEqual(third.past, second.past);
    assert.deepEqual(changes(third, T3), { fresh: 0, returned: 0, cleared: 0 });
    const fourth = track([{ ...a, count: 5 }, b], third, T4);
    assert.deepEqual(fourth.rows[0], seen({ ...a, count: 5 }, T1, T4, T4));
    assert.deepEqual(fourth.past, []);
    // The history written before checks.parquet still holds the one that returns.
    assert.deepEqual(fourth.interim, third.past);
    assert.deepEqual(changes(fourth, T4), { fresh: 0, returned: 1, cleared: 0 });
    // A second clearing keeps when it last returned, and what it measured the last time.
    assert.deepEqual(track([b], fourth, T5).past, [gone(seen({ ...a, count: 5 }, T1, T4, T4), T5)]);
  });

  it("doesn't clear a finding it couldn't look for, until a publish can, and says when it was last found", () => {
    const first = track([a, b], NONE, T1);
    const unchecked = (r: Identity) => r.station === "test/a";
    const second = track([b], first, T2, { unchecked });
    assert.deepEqual(second.past, [gone(seen(a, T1, T1), null)]);
    assert.deepEqual(changes(second, T2), { fresh: 0, returned: 0, cleared: 0 });
    // Still unchecked, then checked and found: it comes back as if it never left.
    const third = track([b], second, T3, { unchecked });
    assert.deepEqual(third.past, second.past);
    const found = track([a, b], third, T4);
    assert.deepEqual(found.rows[0], seen(a, T1, T4));
    assert.deepEqual(found.past, []);
    // Checked and not found: cleared at that publish, last found at the first.
    const cleared = track([b], third, T4);
    assert.deepEqual(cleared.past, [gone(seen(a, T1, T1), T4)]);
  });

  it("keeps the credit for an offset carried from a linked series with the finding", () => {
    const gap = row("datum_differs_from_fit", "test/a", {
      datum: "MSL",
      offset_m: -1,
      fit_offset_m: -1.4,
      offset_source: "computed",
    });
    const credit = (r: CheckRow) => (r.offset_source === "computed" ? ["Another Agency"] : null);
    const first = track([gap, a], NONE, T1, { credit });
    assert.deepEqual(
      first.rows.map((r) => r.offset_attribution),
      [["Another Agency"], null],
    );
    // Cleared once the station no longer carries the offset: the history still has the number and its credit.
    const [past] = track([a], first, T2).past;
    assert.deepEqual(
      [past!.offset_m, past!.fit_offset_m, past!.offset_attribution],
      [-1, -1.4, ["Another Agency"]],
    );
  });

  it("takes the credit a station gives now for a carried offset from a file that kept none, or drops the offset", () => {
    const gap = (station: string) =>
      row("datum_differs_from_fit", station, {
        datum: "MSL",
        offset_m: -1,
        fit_offset_m: -1.4,
        offset_source: "computed",
      });
    const own = row("datum_differs_from_fit", "test/c", {
      datum: "MSL",
      offset_m: -2,
      offset_source: "source",
    });
    const credit = (r: CheckRow) => (r.station === "test/a" ? ["Another Agency"] : null);
    const { past } = track([], { rows: [gap("test/a"), gap("test/b"), own], past: [] }, T2, {
      credit,
    });
    assert.deepEqual(
      past.map((r) => [r.station, r.offset_m, r.fit_offset_m, r.offset_attribution]),
      [
        ["test/a", -1, -1.4, ["Another Agency"]],
        ["test/b", null, -1.4, null],
        ["test/c", -2, null, null],
      ],
    );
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
    assert.deepEqual(track([b], stopped, T3).past, [gone(seen(a, T1, T1), T2)]);
    // Found after all: it never left.
    const back = track([a, b], stopped, T3);
    assert.deepEqual(back.rows[0], seen(a, T1, T3));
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
    assert.deepEqual(still.rows, [seen(a, T1, T4, T3)]);
    assert.deepEqual(still.past, [gone(seen(b, T1, T2), T3)]);
    // Gone again: cleared now, after it returned, not when the earlier row says.
    const again = track([], stopped, T4);
    assert.deepEqual(
      again.past.find((r) => r.station === "test/a"),
      gone(seen(a, T1, T3, T3), T4),
    );
  });

  it("takes checks.parquet's word over the history's where a build that keeps no times wrote it", () => {
    const past = [gone(seen(a, T1, T1), T2)];
    // Found again by that build at T3, and gone now: cleared now, not when the history says.
    const after = track([], { rows: [a], past, written: T3 }, T4, { untimed: true });
    assert.deepEqual(after.past, [gone(seen(a, T1, T3), T4)]);
  });

  it("keeps a first_seen only the history has, and the later numbers of one that waited there", () => {
    const past = [gone(seen(a, T1, T1), T2)];
    // Found by a build that keeps no times, then by this one.
    const back = track([a], { rows: [a], past }, T4, { untimed: true });
    assert.equal(back.rows[0]!.first_seen, T1);
    // Waiting in the history from T1, found at T3 by a publish that stopped before its last write, gone at T4.
    const waiting = [gone(seen(a, null, T1), null)];
    const found = [seen({ ...a, count: 7 }, null, T3)];
    assert.deepEqual(track([], { rows: found, past: waiting }, T4).past, [
      gone(seen({ ...a, count: 7 }, null, T3), T4),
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
    const twice = [1, 2].map(() => gone(seen(a, T1, T1), T2));
    assert.equal(track([], { rows: [], past: twice }, T3).past.length, 1);
  });

  it("follows a pair a later publish gives the other way round", () => {
    const pair = row("levels_differ", "test/a", { other: "test/b" });
    const first = track([pair], NONE, T1);
    const turned = track([{ ...pair, station: "test/b", other: "test/a" }], first, T2);
    assert.deepEqual(turned.rows[0]!.first_seen, T1);
    assert.deepEqual(turned.past, []);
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
