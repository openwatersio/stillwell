import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countedIn,
  Dropped,
  inSpan,
  leaveOut,
  leaveOutInto,
  sentOutsideSpan,
  storable,
  tallying,
  type SpanFile,
} from "../src/span.ts";

describe("Dropped", () => {
  it("counts each side of the span and names the values behind the count", () => {
    const d = new Dropped();
    for (let i = 0; i < 1200; i++) d.add(-9999);
    d.add(30479.695, 34);
    d.add(Number.NaN);
    assert.deepEqual([d.count, d.below, d.above, d.nan], [1235, 1200, 34, 1]);
    assert.equal(
      d.describe(),
      "1,235 levels outside −500 to 9,000 m (1,200 below, 34 above, 1 not a number; −9,999 ×1,200, 30,479.695 ×34, NaN ×1)",
    );
    assert.equal(new Dropped().describe(), "");
  });

  it("names a bounded number of distinct values and counts the rest", () => {
    const d = new Dropped();
    for (let i = 0; i < 100; i++) d.add(10_000 + i);
    assert.equal(d.count, 100);
    assert.equal(d.values.size, 50);
  });

  it("merges tallies", () => {
    const a = new Dropped();
    a.add(-9999, 2);
    const b = new Dropped();
    b.add(-9999);
    b.add(99999);
    assert.deepEqual(JSON.parse(JSON.stringify(a.merge(b))), {
      count: 4,
      below: 3,
      above: 1,
      nan: 0,
      values: { "-9999": 3, "99999": 1 },
    });
  });
});

describe("tallying", () => {
  it("collects the levels inSpan and leaveOut leave out, down the awaits", async () => {
    const rows = [0, 1, -9999, 9000.5, 2].map((level, time) => ({ time, level }));
    const {
      result,
      dropped,
      rows: left,
    } = await tallying(async () => {
      await Promise.resolve();
      return leaveOut(rows);
    }, true);
    assert.deepEqual(
      result.map((r) => r.level),
      [0, 1, 2],
    );
    assert.deepEqual(left, [
      { time: 2, level: -9999 },
      { time: 3, level: 9000.5 },
    ]);
    assert.equal(dropped.count, 2);
  });

  it("keeps rows only when asked, and keeps concurrent calls apart", async () => {
    const [a, b] = await Promise.all([
      tallying(async () => {
        await new Promise((r) => setTimeout(r, 5));
        inSpan(-9999, 1);
        return 1;
      }),
      tallying(async () => {
        inSpan(1e6, 2);
        inSpan(1e6, 3);
        return 2;
      }, true),
    ]);
    assert.deepEqual([a.dropped.count, a.rows], [1, []]);
    assert.deepEqual([b.dropped.count, b.rows.length], [2, 2]);
  });

  it("keeps rows for levels on either side of the span, with the source's flag, and says which a file can hold", async () => {
    const { rows, dropped } = await tallying(async () => {
      inSpan(Number.NaN, 1, 0);
      inSpan(Number.POSITIVE_INFINITY, 2, 0);
      inSpan(-9999, 3, 2);
      inSpan(1e300, 4, 0);
      return 0;
    }, true);
    // Not a number is on neither side, so it's counted and not kept.
    assert.equal(dropped.count, 4);
    assert.deepEqual(rows, [
      { time: 2, level: Number.POSITIVE_INFINITY, flag: 0 },
      { time: 3, level: -9999, flag: 2 },
      { time: 4, level: 1e300, flag: 0 },
    ]);
    // Past what a FLOAT holds, so no file can.
    assert.deepEqual(
      rows.map((r) => storable(r.level)),
      [false, true, false],
    );
  });

  it("counts nothing outside a tally, and counts stored rows into the tally it's given", () => {
    assert.equal(inSpan(-9999), false);
    const d = new Dropped();
    assert.deepEqual(
      leaveOutInto([{ level: 1 }, { level: -9999 }, { level: 1e5 }], d).map((r) => r.level),
      [1],
    );
    assert.deepEqual([d.below, d.above], [1, 1]);
  });
});

describe("usableHours", () => {
  it("counts no hours for a year of nothing but bad values", async () => {
    const { usableHours } = await import("../src/store/years.ts");
    assert.equal(usableHours({ hours: 8760, flags: [0, 0, 0, 0, 8760] }), 0);
    assert.equal(usableHours({ hours: 8760, flags: [8000, 0, 0, 0, 760] }), 8000);
    // Preliminary values count, interpolated and suspect ones don't, and a count of values never raises the hours.
    assert.equal(usableHours({ hours: 8760, flags: [100, 5000, 200, 3460, 0] }), 300);
    assert.equal(usableHours({ hours: 8760, flags: [87600, 0, 0, 100, 0] }), 8760);
    assert.equal(usableHours({ hours: 5 }), 5);
  });
});

describe("sentOutsideSpan", () => {
  const ALL: [number, number] = [-Infinity, Infinity];
  const NOW = Date.UTC(2026, 11, 6);
  // `months` gives a month's count below the span; one it leaves out is null, uncounted.
  const file = (
    year: number,
    months: Record<number, number> | null,
    window: SpanFile["window"] = ALL,
  ): SpanFile => ({
    year,
    window,
    below_span: months && Array.from({ length: 12 }, (_, m) => months[m] ?? null),
    above_span: months && Array.from({ length: 12 }, (_, m) => (m in months ? 0 : null)),
  });
  // A file every month of which is counted, with `months`' counts and none elsewhere.
  const whole = (
    year: number,
    months: Record<number, number> = {},
    window: SpanFile["window"] = ALL,
  ) =>
    file(
      year,
      { ...Object.fromEntries([...Array(12).keys()].map((m) => [m, 0])), ...months },
      window,
    );
  const from2009: [number, number] = [Date.UTC(2009, 0, 1), Infinity];
  const sent = (files: SpanFile[] | undefined, span = from2009) =>
    sentOutsideSpan(files, span, NOW);

  it("takes a station whose counted months in the span hold one, and leaves one whose every month there counts none", () => {
    assert.equal(sent([whole(2009), file(2010, { 5: 2 })]), true);
    assert.equal(sent([whole(2009), whole(2010)]), false);
    // A count above the span decides as one below does.
    const above = { ...whole(2009), above_span: Array.from({ length: 12 }, () => 1) };
    assert.equal(sent([above]), true);
  });

  it("decides nothing where a month in the span isn't counted", () => {
    // A file counted in April alone, as after a refetch of part of the year, may hold one in another month.
    assert.equal(sent([whole(2009), file(2010, { 3: 0 })]), null);
    // A month a fetch reached in part is null, whatever it held before.
    assert.equal(
      sent([file(2009, { ...Object.fromEntries([...Array(11).keys()].map((m) => [m, 0])) })]),
      null,
    );
    assert.equal(sent([file(2009, {})]), null);
    assert.equal(sent([whole(2009), file(2010, null)]), null);
    // One side counted and the other not is uncounted, unless the counted side holds one.
    assert.equal(sent([{ ...whole(2009), above_span: null }]), null);
    assert.equal(sent([{ ...whole(2009, { 4: 1 }), above_span: null }]), true);
    // An uncounted month doesn't hide one that counts some.
    assert.equal(sent([file(2009, null), file(2010, { 3: 1 })]), true);
    assert.equal(sent(undefined), null);
  });

  it("leaves a station with no file in the span, and keeps one with a file of an epoch counted nowhere", () => {
    // Its years there deleted, or never fetched: the inventory, read, holds nothing to keep it.
    assert.equal(sent([]), false);
    assert.equal(sent([file(2008, { 3: 5 })]), false);
    // A held epoch's file in the span may hold one once its epoch is decided.
    assert.equal(sent([whole(2009), whole(2010, {}, null)]), null);
    assert.equal(sent([whole(2009), whole(2008, { 3: 5 }, null)]), false);
  });

  it("judges a rejected epoch's file by what it counts, and keeps a held one's undecided", () => {
    const rejected = (f: SpanFile): SpanFile => ({ ...f, rejected: true });
    // Its only uncounted file a rejected epoch's: no fetch counts it, so the served files decide.
    assert.equal(sent([whole(2009), whole(2010), rejected(file(2010, null))]), false);
    assert.equal(sent([whole(2009), rejected(file(2010, { 2: 0 }))]), false);
    // In the present year too, since no fetch writes it again.
    const y2026: [number, number] = [Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)];
    assert.equal(sentOutsideSpan([rejected(file(2026, null))], y2026, NOW), false);
    // One it counted takes the station, as readers still serve its levels.
    assert.equal(sent([whole(2009), rejected(file(2010, { 2: 4 }))]), true);
    // A held epoch's file has no window, and keeps the station undecided.
    assert.equal(sent([whole(2009), whole(2010), whole(2010, {}, null)]), null);
    // A rejected file says nothing of what a backfill reached.
    assert.equal(countedIn([rejected(whole(2010))], from2009), false);
    assert.equal(countedIn([whole(2010)], from2009), true);
  });

  it("decides nothing from a year that hasn't ended", () => {
    const y2026: [number, number] = [Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)];
    assert.equal(sent([whole(2026)], y2026), null);
    assert.equal(sentOutsideSpan([whole(2026)], y2026, Date.UTC(2027, 0, 1)), false);
    // A count found this year still decides.
    assert.equal(sent([whole(2026, { 10: 3 })], y2026), true);
  });

  it("reads only the months in both the span and the file's epoch", () => {
    // Before the span, counted or not, it says nothing.
    assert.equal(sent([file(2008, { 3: 5 }), whole(2009)]), false);
    assert.equal(sent([file(2008, null), whole(2009)]), false);
    // A file whose epoch ends in March doesn't count May's, nor need it counted.
    const march: [number, number] = [-Infinity, Date.UTC(2009, 3, 1)];
    assert.equal(sent([file(2009, { 0: 0, 1: 0, 2: 0, 4: 5 }, march)]), false);
    assert.equal(sent([file(2009, { 2: 5 }, march)]), true);
    // A span that ends before a file's year leaves the file out.
    assert.equal(sent([file(2009, null)], [-Infinity, Date.UTC(2009, 0, 1)]), false);
  });

  it("says whether a fetch counted any month in the span (countedIn)", () => {
    assert.equal(countedIn([file(2009, { 3: 0 })], from2009), true);
    assert.equal(countedIn([file(2009, {}), file(2010, null)], from2009), false);
    // A month counted before the span doesn't count.
    assert.equal(countedIn([file(2008, { 3: 0 })], from2009), false);
  });

  it("leaves out a file whose epoch ends before the span starts in the same month", () => {
    const toJan10: [number, number] = [-Infinity, Date.UTC(2009, 0, 10)];
    const fromJan20: [number, number] = [Date.UTC(2009, 0, 20), Infinity];
    assert.equal(sent([whole(2009, { 0: 1 }, toJan10)], fromJan20), false);
    assert.equal(
      sent(
        [whole(2009, { 0: 1 }, toJan10), whole(2009, {}, [Date.UTC(2009, 0, 10), Infinity])],
        fromJan20,
      ),
      false,
    );
  });
});
