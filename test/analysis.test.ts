import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  JUDGE,
  RULES,
  RULES_HISTORY,
  reaches,
  analyze,
  standingLevel,
  judge,
  markRequalified,
  modalStep,
  pending,
  readAnalysis,
  requalifiedMarks,
  withAnalysis,
  writeAnalysis,
} from "../src/store/analysis.ts";
import {
  readJsonArray,
  writeObservations,
  writeRows,
  writeStationBounds,
} from "../src/store/parquet.ts";
import { analysisHistoryPath, analysisPath, boundsPath, seriesPath } from "../src/store/paths.ts";
import { FLATLINE_M, qcFor } from "../src/store/recent.ts";
import {
  Flag,
  Unjudged,
  type StoredStation,
  type Observation,
  type Source,
} from "../src/schema.ts";
import { DRAINS_RUNS, TIDE_M, drains } from "../src/tidal.ts";
import { sources } from "../src/sources/index.ts";
import { fromSource, qc } from "../src/qc.ts";

const QUARTER = 900_000;
const M2_H = 12.4206012;

const river = (source_id: string, extra: Partial<StoredStation> = {}) =>
  ({
    id: `test/${source_id}`,
    source: "test",
    source_id,
    datum: "NAVD88",
    datums: {},
    kind: "river",
    epochs: [{ id: 1, datum: "NAVD88", state: "open" }],
    ...extra,
  }) as unknown as StoredStation;

const source = { metadata: { id: "test" }, stations: async () => [] } as unknown as Source;

/** 15-minute levels over `days` of 2026 from `level(hour)`, as the source sent them. */
function series(days: number, level: (h: number) => number): Observation[] {
  return Array.from({ length: days * 96 }, (_, i) => ({
    time: Date.UTC(2026, 0, 1) + i * QUARTER,
    level: Math.round(level(i / 4) * 1000) / 1000,
    flag: Flag.good,
    source_flag: Flag.good,
  }));
}
const tide = (amplitude: number) => (h: number) => amplitude * Math.cos((2 * Math.PI * h) / M2_H);
/** A pooled river: 30 cm, drifting 5 cm over ten days, with a three-week flood of two meters. */
const pooled = (h: number) =>
  0.3 + 0.05 * Math.sin((2 * Math.PI * h) / 240) + (h > 1000 && h < 1500 ? 2 : 0);

describe("judge", () => {
  it("finds a tidal river, and a pooled one", () => {
    const tidal = judge(river("1"), series(90, tide(0.5)));
    assert.equal(tidal.tidal, true);
    assert.ok(Math.abs(tidal.tide_m! - 0.5) < 0.05);
    assert.equal(tidal.days, 90);
    assert.equal(judge(river("2"), series(90, pooled)).tidal, false);
  });

  it("measures the middle level of the last year's usable values", () => {
    const raised = (h: number) => 2.4 + tide(0.5)(h);
    assert.ok(Math.abs(judge(river("1"), series(90, raised)).level_m! - 2.4) < 0.05);
    // Too few days to say, as for the verdict.
    assert.equal(judge(river("1"), series(20, raised)).level_m, null);
  });

  it("measures the most common step between the last year's values", () => {
    const tidal = judge(river("1"), series(90, tide(0.5)));
    assert.equal(tidal.step_s, 900);
    // Even where the values can't say whether the water is tidal.
    assert.equal(judge(river("1"), series(20, tide(0.5))).step_s, 900);
    // Whatever the flags, even those from before source_flag was kept, which judging leaves out.
    const flagged = series(90, tide(0.5)).map((r, i) =>
      i % 2 ? { time: r.time, level: r.level, flag: Flag.suspect } : r,
    );
    assert.equal(judge(river("1"), flagged).step_s, 900);
    // The year to the last stored value, though its tail is all suspect.
    const tail = series(60, tide(0.5))
      .filter((_, i) => i % 4 === 0)
      .map((r) => ({ time: r.time + 400 * 86_400_000, level: r.level, flag: Flag.suspect }));
    assert.equal(judge(river("1"), [...series(90, tide(0.5)), ...tail]).step_s, 3600);
  });

  it("can't say under 30 days, and keeps out water high above the sea", () => {
    assert.equal(judge(river("1"), series(20, tide(0.5))).tidal, null);
    // A gage whose zero is 600 m up, as at a mountain tailwater.
    const high = river("3", { datum: "GAGE", datums: { NAVD88: 600 } });
    const verdict = judge(high, series(90, tide(TIDE_M * 2)));
    assert.equal(verdict.tidal, false);
    assert.ok(verdict.tide_m! >= TIDE_M);
    // With no offset, ground well above the sea keeps it out too, and ground near it doesn't.
    const gage = { datum: "GAGE", datums: {} };
    assert.equal(
      judge({ ...river("14", gage), ground_m: 248 }, series(90, tide(0.5))).tidal,
      false,
    );
    assert.equal(judge({ ...river("15", gage), ground_m: 8 }, series(90, tide(0.5))).tidal, true);
  });

  it("leaves water that drains between tides still", () => {
    // Held at its low level for 8 hours every week: a creek drained to a sill.
    const level = (h: number) => (h % 168 < 8 ? -0.5 : tide(0.5)(h));
    const verdict = judge(river("4"), series(90, level));
    assert.ok(verdict.drains! > DRAINS_RUNS);
    assert.equal(verdict.tidal, false);
    // A hold that wavers by a millimeter counts too, as tidal QC takes it for a flatline.
    const dithering = (h: number) =>
      h % 168 < 8 ? -0.5 + ((Math.round(h * 4) % 3) - 1) * 0.001 : tide(0.5)(h);
    assert.equal(judge(river("11"), series(90, dithering)).tidal, false);
    // Elsewhere only an exact hold counts, so a coastal gauge of no kind left dry stays tidal for QC to flag.
    assert.equal(judge(river("12", { kind: "estuary" }), series(90, dithering)).tidal, true);
    assert.equal(judge(river("13", { kind: null }), series(90, dithering)).tidal, true);
    // On the coast those runs are a stuck or dry gauge, for QC to flag, not still water.
    const coast = judge(river("5", { kind: "coastal" }), series(90, level));
    assert.equal(coast.tidal, true);
  });

  it("judges Wangerooge West tidal once its erratum flags its failed sensor", async () => {
    // PEGELONLINE's minutes from October to 14 November 2026, in cm, one a line, empty where
    // none: from 25 October its sensor reads -2.40 m whenever the water falls below about 7.1 m.
    const start = Date.UTC(2026, 9, 1);
    const minutes = gunzipSync(
      readFileSync(new URL("fixtures/pegelonline-9420040-2026.gz", import.meta.url)),
    )
      .toString()
      .replace(/\n$/, "")
      .split("\n");
    // One line a minute, so a lost line can't shift the times after it.
    assert.equal(minutes.length, 45 * 1440);
    const rows = minutes.flatMap((cm, i) =>
      cm === ""
        ? []
        : [
            {
              time: start + i * 60_000,
              level: Number(cm) / 100,
              flag: Flag.preliminary,
              source_flag: Flag.preliminary,
            } as Observation,
          ],
    );
    const station = {
      ...river("9420040", { kind: "estuary", datum: "PNP" }),
      id: "pegelonline/9420040",
    };
    const failed = judge(station, rows);
    assert.ok(failed.drains! > DRAINS_RUNS);
    assert.equal(failed.tidal, false);
    const spans = await sources.pegelonline!.suspect!(station, async function* () {
      yield rows;
    });
    const verdict = judge(station, rows, spans);
    // The hold from 20:28 on 25 October, before the erratum's first day, is the one left.
    assert.equal(verdict.drains, 1);
    assert.equal(verdict.tidal, true);
    assert.ok(verdict.tide_m! > 1);
  });

  it("doesn't count holds that a small whole-centimeter tide's rules let stand", () => {
    // A 12 cm tide held at its low water for 8 hours every week, as at Werkendam.
    const held = (h: number) => (h % 168 < 8 ? -0.12 : tide(0.12)(h));
    const whole = series(90, (h) => Math.round(held(h) * 100) / 100);
    const verdict = judge(river("8"), whole);
    assert.equal(verdict.drains, 0);
    assert.equal(verdict.tidal, true);
    // A plain six-hour limit would have counted each hold.
    const start = fromSource(whole);
    const still = qc(start, { flatline_s: 48 * 3600, outliers: false });
    assert.ok(drains(still, qc(start, { outliers: false })) > DRAINS_RUNS);
    // Where a tidal verdict would turn the outlier check on, the holds still count.
    const unlabeled = judge(river("10", { kind: null }), whole);
    assert.ok(unlabeled.drains! > DRAINS_RUNS);
    assert.equal(unlabeled.tidal, false);
    // In millimeters QC gives the same tide six hours, so the holds still count.
    const fine = judge(river("9"), series(90, held));
    assert.ok(fine.drains! > DRAINS_RUNS);
    assert.equal(fine.tidal, false);
  });

  it("measures every year from its last usable value", () => {
    // 90 days of tide, then 300 days the source flagged bad: the year is still the tide's.
    const rows = series(390, tide(0.5)).map((r, i) =>
      i >= 90 * 96 ? { ...r, flag: Flag.bad, source_flag: Flag.bad } : r,
    );
    const verdict = judge(river("7"), rows);
    assert.equal(verdict.days, 90);
    assert.equal(verdict.tidal, true);
  });

  it("counts held levels, not outliers, against a tide", () => {
    // An estuary's week-long surge of 1.06 m on a 10 cm tide: its high waters cross the
    // outlier rule's line, about 1.05 m, and its low waters don't, 14 times.
    const surge = (h: number) => tide(0.1)(h) + (h > 1000 && h < 1168 ? 1.06 : 0);
    const verdict = judge(river("6", { kind: "estuary" }), series(90, surge));
    assert.equal(verdict.drains, 0);
    assert.equal(verdict.tidal, true);
  });
});

describe("qcFor", () => {
  it("gives tidal water six hours and still water two days, by verdict, then by kind", () => {
    const still = { flatline_s: 48 * 3600, outliers: false, held: false };
    assert.deepEqual(qcFor(river("1", { tidal: true, tide_m: 0.5 })), {
      flatline_m: FLATLINE_M,
      outliers: false,
    });
    assert.deepEqual(qcFor(river("2", { tidal: false })), still);
    // A tide under 30 cm can sit on one centimeter for hours; one of 30 cm or more can't.
    assert.equal(qcFor(river("5", { tidal: true, tide_m: 0.3 })).centimeter_flatline_s, undefined);
    assert.equal(qcFor(river("3", { tidal: true, tide_m: 0.09 })).centimeter_flatline_s, 48 * 3600);
    // A tidal river floods, so only it and a lake drop the outlier check, and the
    // residual jumps, since a river's tide is too far from harmonic.
    const tidal = { flatline_m: FLATLINE_M, jumps: true };
    assert.deepEqual(qcFor({ kind: "coastal", tidal: true, tide_m: 1 }), tidal);
    assert.deepEqual(qcFor({ kind: "estuary", tidal: true, tide_m: 1 }), tidal);
    assert.deepEqual(qcFor({ kind: null, tidal: true, tide_m: 1 }), tidal);
    // A sea without a tide holds a centimeter for a day, but not a millimeter.
    assert.deepEqual(qcFor({ kind: "coastal", tidal: false }), {
      centimeter_flatline_s: 48 * 3600,
      outliers: false,
      held: false,
    });
    // With no verdict: a river or lake as still, anything else, water of no kind included, as tidal.
    assert.deepEqual(qcFor({ kind: "coastal", tidal: null }), tidal);
    assert.deepEqual(qcFor({ kind: "estuary", tidal: null }), tidal);
    assert.deepEqual(qcFor({ kind: null, tidal: null }), tidal);
    assert.deepEqual(qcFor(river("4", { tidal: null })), still);
  });
});

describe("analyze", () => {
  it("requalifies under new rules only the stations whose options use a rule changed since", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    // Both tidal, but a river's QC leaves the outlier check off and the coast's leaves it on.
    const stations = [river("1"), river("2", { kind: "coastal" })];
    const last = new Date(Date.UTC(2026, 2, 31)).toISOString();
    for (const id of ["1", "2"])
      await writeObservations(
        seriesPath(store, "levels", "test", id, 2026),
        series(90, tide(0.5)),
        "NAVD88",
      );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    await analyze(store, source, stations, { now });
    await markRequalified(store, "test", ["test/1", "test/2"], now);
    await writeAnalysis(
      store,
      "test",
      [...(await readAnalysis(store, "test")).values()].map((a) => ({ ...a, rules: "span-1" })),
    );
    await analyze(store, source, stations, { now });
    const after = await readAnalysis(store, "test");
    assert.deepEqual(
      [...after.values()].map((a) => [a.id, a.tidal, a.rules]),
      [
        ["test/1", true, RULES],
        ["test/2", true, RULES],
      ],
    );
    // Only outliers-1 and jumps-2 came after span-1, and neither reaches a river's options; a
    // version added since that does puts test/1 here too.
    assert.deepEqual(pending(after), ["test/2"]);
  });

  it("starts no station after its deadline, and leaves it due", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    const stations = [river("1"), river("2")];
    const last = new Date(Date.UTC(2026, 2, 31)).toISOString();
    for (const id of ["1", "2"])
      await writeObservations(
        seriesPath(store, "levels", "test", id, 2026),
        series(90, tide(0.5)),
        "NAVD88",
      );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    // A deadline already past: nothing is judged, and both are counted as left.
    const late = await analyze(store, source, stations, { now, until: Date.now() - 1 });
    assert.deepEqual([late.judged, late.settled, late.left, late.failed], [0, 0, 2, []]);
    assert.equal((await readAnalysis(store, "test")).size, 0);
    // The next run, within its deadline, judges them.
    const next = await analyze(store, source, stations, { now, until: Date.now() + 60_000 });
    assert.deepEqual([next.judged, next.settled, next.left], [2, 2, 0]);
    assert.equal((await readAnalysis(store, "test")).size, 2);
  });

  it("stops starting stations when the deadline passes partway through a batch", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    const stations = [river("1"), river("2")];
    const last = new Date(Date.UTC(2026, 2, 31)).toISOString();
    for (const id of ["1", "2"])
      await writeObservations(
        seriesPath(store, "levels", "test", id, 2026),
        series(90, tide(0.5)),
        "NAVD88",
      );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last },
    ]);
    const until = Date.now() + 3_600_000;
    const clock = Date.now;
    // The deadline passes while the first station is judged.
    const slow = {
      ...source,
      suspect: async () => {
        Date.now = () => until + 1;
        return [];
      },
    };
    try {
      const report = await analyze(store, slow, stations, {
        now: new Date(Date.UTC(2026, 3, 1)),
        until,
        concurrency: 1,
      });
      assert.deepEqual([report.judged, report.settled, report.left], [1, 1, 1]);
    } finally {
      Date.now = clock;
    }
    // What it judged is written, and the other station has no row.
    assert.deepEqual([...(await readAnalysis(store, "test")).keys()], ["test/1"]);
  });

  it("counts a station whose values can't say as judged and not settled, run after run", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    const stations = [river("1"), river("2")];
    // test/1 has 20 days, too few for a verdict; test/2 has 90.
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026),
      series(20, tide(0.5)),
      "NAVD88",
    );
    await writeObservations(
      seriesPath(store, "levels", "test", "2", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-01-20T23:45:00Z" },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last: "2026-03-31T23:45:00Z" },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    const first = await analyze(store, source, stations, { now });
    assert.deepEqual([first.judged, first.settled], [2, 1]);
    // test/1 is due again at once, and judging it again settles nothing.
    const second = await analyze(store, source, stations, { now });
    assert.deepEqual([second.judged, second.settled, second.left], [1, 0, 0]);
    // A station already found unable to say goes after one not yet reached, so a deadline
    // doesn't spend a run on it again: test/1 is listed first and left, test/3 is judged.
    await writeObservations(
      seriesPath(store, "levels", "test", "3", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-01-20T23:45:00Z" },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last: "2026-03-31T23:45:00Z" },
      { id: "test/3", first: "2026-01-01T00:00:00Z", last: "2026-03-31T23:45:00Z" },
    ]);
    const until = Date.now() + 3_600_000;
    const clock = Date.now;
    const slow = {
      ...source,
      suspect: async () => {
        Date.now = () => until + 1;
        return [];
      },
    };
    try {
      const third = await analyze(store, slow, [...stations, river("3")], {
        now,
        until,
        concurrency: 1,
      });
      assert.deepEqual([third.judged, third.settled, third.left], [1, 1, 1]);
    } finally {
      Date.now = clock;
    }
    assert.equal((await readAnalysis(store, "test")).get("test/3")?.tidal, true);
  });

  it("writes each station's verdict, lists those whose QC changes, and skips those not due", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    const stations = [river("1"), river("2"), river("3")];
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeObservations(
      seriesPath(store, "levels", "test", "2", 2026),
      series(90, pooled),
      "NAVD88",
    );
    // Station 3 has no values, so no bounds, and isn't judged.
    const last = new Date(Date.UTC(2026, 2, 31)).toISOString();
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last },
      { id: "test/2", first: "2026-01-01T00:00:00Z", last },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    const report = await analyze(store, source, stations, { now });
    assert.equal(report.judged, 2);
    assert.deepEqual(report.failed, []);
    // A river with no verdict is judged still, so only the tidal one changes its rules.
    assert.deepEqual(
      report.changed.map((c) => [c.id, c.from, c.to]),
      [["test/1", null, true]],
    );
    const analysis = await readAnalysis(store, "test");
    assert.equal(analysis.get("test/1")!.tidal, true);
    assert.equal(analysis.get("test/2")!.tidal, false);
    assert.equal(analysis.get("test/1")!.rules, RULES);
    assert.ok(!analysis.has("test/3"));
    const history = await readJsonArray(analysisHistoryPath(store, "test", now.toISOString()));
    assert.deepEqual(history, [{ rules: RULES, judge: JUDGE, changed: report.changed }]);
    const [first] = await withAnalysis(store, "test", stations);
    assert.equal(first!.tidal, true);
    // Both wait for requalify: their stored years may be under rules no build has now.
    assert.deepEqual(pending(analysis), ["test/1", "test/2"]);
    await markRequalified(store, "test", ["test/1", "test/2"], now);
    assert.deepEqual(pending(await readAnalysis(store, "test")), []);

    // A month later nothing is due.
    const later = await analyze(store, source, stations, { now: new Date(Date.UTC(2026, 4, 1)) });
    assert.equal(later.judged, 0);
    assert.equal((await readAnalysis(store, "test")).size, 2);
    // A station whose list now gives another sea-level input is judged again,
    // such as one whose offsets a refresh cleared, leaving its ground.
    assert.equal((await readAnalysis(store, "test")).get("test/1")!.sea_level, "datum 0");
    const cleared = [{ ...river("1", { datum: "GAGE", datums: {} }), ground_m: 300 }, river("2")];
    const rejudged1 = await analyze(store, source, cleared, {
      now: new Date(Date.UTC(2026, 4, 2)),
    });
    assert.equal(rejudged1.judged, 1);
    assert.deepEqual(
      rejudged1.changed.map((c) => [c.id, c.from, c.to]),
      [["test/1", true, false]],
    );
    assert.equal((await readAnalysis(store, "test")).get("test/1")!.sea_level, "ground 300");
    await markRequalified(store, "test", ["test/1"], now);
    await analyze(store, source, stations, { now: new Date(Date.UTC(2026, 4, 3)) });
    await markRequalified(store, "test", ["test/1"], now);
    // `all` judges every station again, and nothing changes.
    const all = await analyze(store, source, stations, { now, all: true });
    assert.equal(all.judged, 2);
    assert.deepEqual(all.changed, []);
    assert.deepEqual(pending(await readAnalysis(store, "test")), []);
    // New rules requalify every station, though no verdict changes.
    const rules = await readAnalysis(store, "test");
    await writeAnalysis(
      store,
      "test",
      [...rules.values()].map((a) => ({ ...a, rules: "older" })),
    );
    const rejudged = await analyze(store, source, stations, { now });
    assert.deepEqual(rejudged.changed, []);
    assert.deepEqual(pending(await readAnalysis(store, "test")), ["test/1", "test/2"]);
    // A version since theirs whose rule a river's options don't use leaves it requalified, under the new rules.
    await markRequalified(store, "test", ["test/1", "test/2"], now);
    const since = RULES_HISTORY.at(-2)!.rules;
    await writeAnalysis(
      store,
      "test",
      [...(await readAnalysis(store, "test")).values()].map((a) => ({ ...a, rules: since })),
    );
    await analyze(store, source, stations, { now });
    const scoped = await readAnalysis(store, "test");
    assert.deepEqual(
      [...scoped.values()].map((a) => a.rules),
      [RULES, RULES],
    );
    // Neither river's options use the outlier check or the jump rule, which is all that has changed.
    assert.deepEqual(pending(scoped), []);
    // A new judge judges every station again, and requalifies only those whose QC changes.
    await markRequalified(store, "test", ["test/1", "test/2"], now);
    const judged = await readAnalysis(store, "test");
    await writeAnalysis(
      store,
      "test",
      [...judged.values()].map((a) =>
        a.id === "test/1" ? { ...a, judge: "older", tidal: false } : { ...a, judge: "older" },
      ),
    );
    const rejudged2 = await analyze(store, source, stations, { now });
    assert.equal(rejudged2.judged, 2);
    assert.deepEqual(
      rejudged2.changed.map((c) => c.id),
      ["test/1"],
    );
    assert.deepEqual(pending(await readAnalysis(store, "test")), ["test/1"]);
  });

  it("judges every station again from a file written before `judge` was kept", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-03-31T00:00:00Z" },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    // As the first build wrote it: no `judge` column.
    await writeRows(
      analysisPath(store, "test"),
      [
        {
          id: "test/1",
          analyzed: now.toISOString(),
          rules: RULES,
          tidal: true,
          tide_m: 0.5,
          days: 90,
          drains: 0,
          requalified: now.toISOString(),
        },
      ],
      {
        id: "VARCHAR",
        analyzed: "TIMESTAMPTZ",
        rules: "VARCHAR",
        tidal: "BOOLEAN",
        tide_m: "DOUBLE",
        days: "INTEGER",
        drains: "INTEGER",
        requalified: "TIMESTAMPTZ",
      },
      "id",
    );
    assert.equal((await readAnalysis(store, "test")).get("test/1")!.judge, null);
    const report = await analyze(store, source, [river("1")], { now });
    assert.equal(report.judged, 1);
    const row = (await readAnalysis(store, "test")).get("test/1")!;
    assert.equal(row.judge, JUDGE);
    // Its verdict and so its QC are unchanged, so it isn't requalified.
    assert.equal(row.requalified, now.toISOString());
  });

  it("judges a station its source can't judge with the spans it gives, with a warning, and fails on other errors", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-03-31T00:00:00Z" },
    ]);
    const refusing = {
      ...source,
      suspect: async () => {
        throw new Unjudged("not its whole record");
      },
    } as Source;
    const report = await analyze(store, refusing, [river("1")], {
      now: new Date(Date.UTC(2026, 3, 1)),
    });
    assert.deepEqual(report.failed, []);
    assert.equal(report.warned.length, 1);
    assert.equal((await readAnalysis(store, "test")).get("test/1")!.tidal, true);
    const broken = {
      ...source,
      suspect: async () => {
        throw new Error("unreadable");
      },
    } as Source;
    const failed = await analyze(store, broken, [river("1")], {
      now: new Date(Date.UTC(2026, 3, 1)),
      all: true,
    });
    assert.equal(failed.failed.length, 1);
  });

  it("keeps a verdict its latest values can't give, and leaves out flags it can't start over", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    const stations = [river("1")];
    const path = seriesPath(store, "levels", "test", "1", 2026);
    // A suspect value from before source_flag was kept.
    const rows = series(90, tide(0.5));
    rows[100] = { time: rows[100]!.time, level: 9, flag: Flag.suspect };
    await writeObservations(path, rows, "NAVD88");
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-03-31T00:00:00Z" },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    const first = await analyze(store, source, stations, { now });
    assert.deepEqual(first.failed, []);
    const measured = (await readAnalysis(store, "test")).get("test/1")!;
    assert.equal(measured.tidal, true);
    // The level is kept with the epoch it was measured in.
    assert.ok(measured.level_m !== null);
    assert.equal(measured.level_epoch, 1);
    // A year later its values span 20 days, too few to say, and come hourly.
    await writeObservations(
      path,
      series(20, tide(0.5)).filter((_, i) => i % 4 === 0),
      "NAVD88",
    );
    const later = await analyze(store, source, stations, { now: new Date(Date.UTC(2027, 3, 2)) });
    assert.equal(later.judged, 1);
    assert.deepEqual(later.changed, []);
    const kept = (await readAnalysis(store, "test")).get("test/1")!;
    assert.equal(kept.tidal, true);
    assert.equal(kept.analyzed, now.toISOString());
    // The step is measured whatever the values say about the tide.
    assert.equal(kept.step_s, 3600);
    // The last level that could be measured stands, with its epoch.
    assert.equal(kept.level_m, measured.level_m);
    assert.equal(kept.level_epoch, 1);
    // New rules its options don't use leave it requalified under the verdict it keeps: a tidal river's QC leaves outliers off.
    await writeAnalysis(store, "test", [
      { ...kept, rules: RULES_HISTORY.at(-2)!.rules, requalified: now.toISOString() },
    ]);
    await analyze(store, source, stations, { now: new Date(Date.UTC(2027, 3, 3)) });
    const unreached = (await readAnalysis(store, "test")).get("test/1")!;
    assert.equal(unreached.rules, RULES);
    assert.equal(
      unreached.requalified,
      // Kept: a tidal river's options leave off the outlier check and the jump rule.
      now.toISOString(),
    );
    // New rules still requalify it under the verdict it keeps.
    await markRequalified(store, "test", ["test/1"], now);
    await writeAnalysis(store, "test", [
      { ...kept, rules: "older", requalified: now.toISOString() },
    ]);
    await analyze(store, source, stations, { now: new Date(Date.UTC(2027, 3, 3)) });
    const bumped = (await readAnalysis(store, "test")).get("test/1")!;
    assert.deepEqual([bumped.tidal, bumped.rules, bumped.requalified], [true, RULES, null]);
  });
});

describe("a level and its epoch", () => {
  const split = [
    { id: 1, datum: "NAVD88", state: "closed" },
    { id: 2, datum: "NAVD88", state: "open" },
  ];

  it("lets a level stand only on the zero it was measured on", () => {
    const row = (level_epoch: number | null) => ({ level_m: 1.5, level_epoch });
    assert.equal(standingLevel(row(1), river("1")), 1.5);
    assert.equal(standingLevel(row(1), river("1", { epochs: split } as never)), null);
    assert.equal(standingLevel(row(2), river("1", { epochs: split } as never)), 1.5);
    // A row that names no epoch stands at a station that has had only one.
    assert.equal(standingLevel(row(null), river("1")), 1.5);
    assert.equal(standingLevel(row(null), river("1", { epochs: split } as never)), null);
    assert.equal(standingLevel({ level_m: null, level_epoch: null }, river("1")), null);
    assert.equal(standingLevel(undefined, river("1")), null);
  });

  it("judges a station again once its epoch changes, and keeps no level from the old zero", async () => {
    const store = mkdtempSync(join(tmpdir(), "stillwell-analysis-"));
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026),
      series(90, tide(0.5)),
      "NAVD88",
    );
    await writeStationBounds(boundsPath(store, "test"), [
      { id: "test/1", first: "2026-01-01T00:00:00Z", last: "2026-03-31T00:00:00Z" },
    ]);
    const now = new Date(Date.UTC(2026, 3, 1));
    await analyze(store, source, [river("1")], { now });
    const first = (await readAnalysis(store, "test")).get("test/1")!;
    assert.deepEqual([first.tidal, first.level_epoch], [true, 1]);
    // Nothing is due the next day.
    const next = new Date(Date.UTC(2026, 3, 2));
    assert.equal((await analyze(store, source, [river("1")], { now: next })).judged, 0);
    // A new epoch with 20 days of values can't say, so the verdict stands and the level doesn't.
    const moved = river("1", { epochs: split } as never);
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026, 2),
      series(20, tide(0.5)),
      "NAVD88",
    );
    assert.equal((await analyze(store, source, [moved], { now: next })).judged, 1);
    const kept = (await readAnalysis(store, "test")).get("test/1")!;
    assert.deepEqual([kept.tidal, kept.level_m, kept.level_epoch], [true, null, null]);
    // With 90 days the level is the new epoch's.
    await writeObservations(
      seriesPath(store, "levels", "test", "1", 2026, 2),
      series(90, (h) => 3 + tide(0.5)(h)),
      "NAVD88",
    );
    await analyze(store, source, [moved], { now: next });
    const measured = (await readAnalysis(store, "test")).get("test/1")!;
    assert.equal(measured.level_epoch, 2);
    assert.ok(Math.abs(measured.level_m! - 3) < 0.1);
  });
});

describe("reaches", () => {
  const history = [
    { rules: "a", rule: null },
    { rules: "b", rule: "outliers" },
    { rules: "c", rule: "jumps" },
  ] as const;
  const still = qcFor({ kind: "river", tidal: false });
  const coast = qcFor({ kind: "coastal", tidal: true, tide_m: 1 });
  const tidalRiver = qcFor({ kind: "river", tidal: true, tide_m: 1 });
  it("reaches the stations whose options use a rule changed since", () => {
    // `b` changed the outlier check, which only the coast's options leave on; `c` the jump check, also the coast's.
    assert.deepEqual(
      [still, coast, tidalRiver].map((o) => reaches("a", o, history)),
      [false, true, false],
    );
    assert.deepEqual(
      [still, coast, tidalRiver].map((o) => reaches("b", o, history)),
      [false, true, false],
    );
  });
  it("reaches every station from before a version that reaches any, or an unknown one", () => {
    const older = [{ rules: "z", rule: null }, ...history] as const;
    assert.ok(reaches("z", still, older));
    assert.ok(reaches("older", still, history));
  });
  it("reaches none under the current version", () => {
    assert.ok(![still, coast, tidalRiver].some((o) => reaches("c", o, history)));
    assert.ok(!reaches(RULES, coast));
  });
});

describe("requalifiedMarks", () => {
  it("writes one at a time and keeps a failed write's stations for the next", async () => {
    const writes: string[][] = [];
    let writing = false;
    let fail = true;
    const marks = requalifiedMarks(async (ids) => {
      assert.ok(!writing, "writes overlap");
      writing = true;
      await new Promise((resolve) => setTimeout(resolve, 5));
      writing = false;
      if (fail) {
        fail = false;
        throw new Error("transient");
      }
      writes.push(ids);
    }, 0);
    await Promise.all([marks.add("a"), marks.add("b")]);
    assert.deepEqual(await marks.flush(), []);
    assert.deepEqual(writes.flat().sort(), ["a", "b"]);
  });

  it("holds stations until the interval passes, and returns those a last write failed", async () => {
    const writes: string[][] = [];
    const held = requalifiedMarks(async (ids) => void writes.push(ids), 60_000);
    await held.add("a");
    assert.deepEqual(writes, []);
    assert.deepEqual(await held.flush(), []);
    assert.deepEqual(writes, [["a"]]);
    const failing = requalifiedMarks(() => Promise.reject(new Error("down")), 60_000);
    await failing.add("c");
    assert.deepEqual(await failing.flush(), ["c"]);
  });
});

describe("modalStep", () => {
  const H = 3_600_000;
  it("takes the most common step, the shorter on a tie, whatever the gaps", () => {
    // Three-hourly with a gap: coarser than hourly, as some records are.
    assert.equal(modalStep([0, 3, 6, 9, 30, 33].map((h) => h * H)), 10800);
    // A year that switched from hourly to ten minutes keeps the more common.
    const switched = [
      ...Array.from({ length: 10 }, (_, i) => i * H),
      ...Array.from({ length: 30 }, (_, i) => 10 * H + i * 600_000),
    ];
    assert.equal(modalStep(switched), 600);
    assert.equal(modalStep([0, H, 2 * H, 2.5 * H, 3 * H]), 1800);
    assert.equal(modalStep([0]), null);
  });
});
