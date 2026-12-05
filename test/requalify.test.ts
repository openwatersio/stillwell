import { Dropped } from "../src/span.ts";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  readObservationFile,
  readObservations,
  setConnections,
  settled,
  writeObservations,
} from "../src/store/parquet.ts";
import { seriesPath } from "../src/store/paths.ts";
import { emptySummary, poolUntil, qcFor, refreshStation } from "../src/store/recent.ts";
import { judgeFetched, requalify, requalifyInWorker } from "../src/store/requalify.ts";
import { sourceOf } from "../src/sources/index.ts";
import { fromSource, qc, withSourceFlag } from "../src/qc.ts";
import { source as gesla } from "../src/sources/gesla/index.ts";
import {
  Flag,
  Unjudged,
  type StoredStation,
  type Observation,
  type Source,
} from "../src/schema.ts";

const HOUR = 3_600_000;
const NEW_YEAR = Date.UTC(2025, 0, 1);

const station = {
  id: "test/1",
  source: "test",
  source_id: "1",
  datum: "NAP",
  kind: "coastal",
  products: ["levels"],
  status: "active",
  live: true,
  interval_s: 3600,
  epochs: [
    {
      id: 1,
      datum: "NAP",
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

function source(extra: Partial<Source> = {}): Source {
  return { metadata: { id: "test" } as Source["metadata"], stations: async () => [], ...extra };
}

/** Hourly tide over [from, to), with a still stretch at 0.5 m over [stillFrom, stillTo). */
function hourly(from: number, to: number, still: [number, number] = [0, 0]): Observation[] {
  const rows: Observation[] = [];
  for (let t = from; t < to; t += HOUR)
    rows.push({
      time: t,
      level: t >= still[0] && t < still[1] ? 0.5 : Math.sin((2 * Math.PI * t) / (12.42 * HOUR)),
      flag: Flag.good,
    });
  return rows;
}

describe("fromSource", () => {
  it("starts a flag over from the source's, and fills in the source's where it's sure", () => {
    const rows: Observation[] = [
      { time: 0, level: 1, flag: Flag.suspect, source_flag: Flag.good }, // QC's mark
      { time: 1, level: 1, flag: Flag.preliminary }, // before source_flag: QC never sets preliminary
      { time: 2, level: 1, flag: Flag.suspect }, // before source_flag: QC's or the source's
      { time: 3, level: 1, flag: Flag.good, source_flag: Flag.good }, // in an erratum's span
    ];
    assert.deepEqual(
      fromSource(rows, [[3, 4]]).map((r) => [r.flag, r.source_flag]),
      [
        [Flag.good, Flag.good],
        [Flag.preliminary, Flag.preliminary],
        [Flag.suspect, undefined],
        [Flag.suspect, Flag.good],
      ],
    );
  });
});

describe("qc with context", () => {
  it("judges a flatline across New Year whole, and returns only its own rows", () => {
    // 4 hours still on each side of midnight: 8 hours in all, past the 6-hour rule.
    const all = hourly(NEW_YEAR - 10 * 24 * HOUR, NEW_YEAR + 10 * 24 * HOUR, [
      NEW_YEAR - 4 * HOUR,
      NEW_YEAR + 4 * HOUR,
    ]);
    const after = all.filter((r) => r.time >= NEW_YEAR);
    const before = all.filter((r) => r.time < NEW_YEAR);
    assert.equal(qc(after)[0]!.flag, Flag.good);
    const judged = qc(after, {}, before);
    assert.equal(judged.length, after.length);
    assert.deepEqual(
      judged.slice(0, 5).map((r) => r.flag),
      [Flag.suspect, Flag.suspect, Flag.suspect, Flag.suspect, Flag.good],
    );
  });
});

describe("requalify", () => {
  it("changes flags only inside a requested time window", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-window-"));
    const path = seriesPath(root, "levels", "test", "1", 2025);
    const rows = withSourceFlag(hourly(NEW_YEAR, NEW_YEAR + 72 * HOUR));
    rows[23]!.flag = Flag.suspect;
    rows[24]!.flag = Flag.suspect;
    rows[48]!.flag = Flag.suspect;
    await writeObservations(path, rows, "NAP");
    await requalify(source(), station, root, 2025, 2026, new Map(), {
      window: [NEW_YEAR + 24 * HOUR, NEW_YEAR + 48 * HOUR],
    });
    const { rows: updated } = await readObservationFile(path);
    assert.deepEqual(
      [23, 24, 48].map((i) => updated[i]!.flag),
      [Flag.suspect, Flag.good, Flag.suspect],
    );
  });

  it("drops stored levels outside the span, and writes nothing once they're gone", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    const path = seriesPath(root, "levels", "test", "1", 2024);
    const rows = withSourceFlag(hourly(Date.UTC(2024, 0, 1), NEW_YEAR));
    // USACE's 99,999 ft placeholder and CDEC's −7,999 ft, flagged bad as QC left them.
    rows[100] = { ...rows[100]!, level: 30479.695, flag: Flag.bad };
    rows[200] = { ...rows[200]!, level: -2438.095, flag: Flag.bad };
    await writeObservations(path, qc(rows), "NAP");
    const result = await requalify(source(), station, root, 2024, 2025);
    assert.deepEqual([result.files, result.dropped.count], [1, 2]);
    assert.deepEqual([result.dropped.above, result.dropped.below], [1, 1]);
    assert.deepEqual(
      [...result.dropped.values.keys()].sort((a, b) => a - b),
      [-2438.095, 30479.6953],
    );
    const after = await readObservations(path);
    assert.equal(after.length, rows.length - 2);
    assert.ok(after.every((r) => Math.abs(r.level) < 500));
    assert.deepEqual((await requalify(source(), station, root, 2024, 2025)).files, 0);
    // A year of nothing but placeholders, as USACE's Carthage has, keeps its file with a warning.
    const fills = hourly(Date.UTC(2023, 0, 1), Date.UTC(2023, 0, 2)).map((r) => ({
      ...r,
      level: 30479.695,
      flag: Flag.bad,
    }));
    await writeObservations(seriesPath(root, "levels", "test", "1", 2023), fills, "NAP");
    const kept = await requalify(source(), station, root, 2023, 2024);
    assert.deepEqual([kept.files, kept.dropped.count], [0, 0]);
    assert.match(
      kept.warnings.join(),
      /2023 holds only 24 levels outside −500 to 9,000 m \(24 above; 30,479.695 ×24\), so its file is kept/,
    );
    assert.equal(
      (await readObservations(seriesPath(root, "levels", "test", "1", 2023))).length,
      24,
    );
  });

  it("clears what a stricter rule flagged once the rule loosens, without fetching", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    const path = (year: number) => seriesPath(root, "levels", "test", "1", year);
    // 10 hours still in mid-2024, which a 6-hour rule flags and a 48-hour one doesn't.
    const still: [number, number] = [Date.UTC(2024, 5, 1), Date.UTC(2024, 5, 1, 10)];
    const rows = hourly(Date.UTC(2024, 0, 1), NEW_YEAR, still);
    const strict = qc(withSourceFlag(rows), { flatline_s: 6 * 3600 });
    // A value from before source_flag was kept, which QC marked: it can't be told from the source's.
    const legacy = strict.findIndex((r) => r.time === still[0]);
    delete strict[legacy]!.source_flag;
    await writeObservations(path(2024), strict, "NAP");
    assert.equal(strict.filter((r) => r.flag === Flag.suspect).length, 10);

    // A pooled river gets 48 hours.
    const pooled = { ...station, kind: "river" as const, tidal: false };
    assert.deepEqual(await requalify(source(), pooled, root, 2024, 2025), {
      files: 1,
      changed: 9,
      dropped: new Dropped(),
      warnings: [],
    });
    const after = await readObservations(path(2024));
    assert.deepEqual(
      after.filter((r) => r.flag !== Flag.good).map((r) => r.time),
      [still[0]],
    );
    // Nothing changes on a second run, so nothing is written.
    assert.deepEqual(await requalify(source(), pooled, root, 2024, 2025), {
      files: 0,
      changed: 0,
      dropped: new Dropped(),
      warnings: [],
    });
    // A stricter rule again flags them, and an erratum's span comes back from the source.
    const span: [number, number] = [Date.UTC(2024, 2, 1), Date.UTC(2024, 2, 2)];
    const errata = source({ suspect: async () => [span] });
    await requalify(errata, station, root, 2024, 2025);
    const flagged = (await readObservations(path(2024))).filter((r) => r.flag === Flag.suspect);
    assert.equal(flagged.length, 10 + 24);
    assert.ok(flagged.every((r) => r.source_flag !== Flag.suspect));
    // A source that can't judge the record still gives its errata's span, with a warning.
    const partial = source({
      suspect: async () => {
        throw new Unjudged("the store holds part of the record", [span]);
      },
    });
    // A value the source flagged when it was fetched, as GESLA flags a datum jump from its whole file.
    const jump = Date.UTC(2024, 8, 1);
    await writeObservations(
      path(2024),
      (await readObservations(path(2024))).map((r) =>
        r.time === jump ? { ...r, flag: Flag.suspect, source_flag: Flag.good } : r,
      ),
      "NAP",
    );
    const { warnings } = await requalify(partial, station, root, 2024, 2025);
    assert.deepEqual(warnings, ["epoch 1: the store holds part of the record; its flags are kept"]);
    const kept = await readObservations(path(2024));
    assert.equal(kept.filter((r) => r.flag === Flag.suspect).length, 10 + 24 + 1);
    assert.equal(kept.find((r) => r.time === jump)!.flag, Flag.suspect);
    // Any other error stops the station.
    const broken = source({
      suspect: async () => {
        throw new Error("unreadable");
      },
    });
    await assert.rejects(requalify(broken, station, root, 2024, 2025), /unreadable/);
  });

  it("judges a year with the years either side", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    const path = (year: number) => seriesPath(root, "levels", "test", "1", year);
    const all = withSourceFlag(
      hourly(Date.UTC(2024, 11, 1), Date.UTC(2025, 1, 1), [
        NEW_YEAR - 4 * HOUR,
        NEW_YEAR + 4 * HOUR,
      ]),
    );
    await writeObservations(
      path(2024),
      all.filter((r) => r.time < NEW_YEAR),
      "NAP",
    );
    await writeObservations(
      path(2025),
      all.filter((r) => r.time >= NEW_YEAR),
      "NAP",
    );
    await requalify(source(), station, root, 2025, 2026);
    const flags = (await readObservations(path(2025))).slice(0, 5).map((r) => r.flag);
    assert.deepEqual(flags, [Flag.suspect, Flag.suspect, Flag.suspect, Flag.suspect, Flag.good]);
  });

  it("judges each of several years as QC does with the whole years either side", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    const path = (year: number) => seriesPath(root, "levels", "test", "1", year);
    const years = [2023, 2024, 2025, 2026];
    // 4 hours still either side of each New Year, a flatline only with the years either side.
    const NEW_YEARS = years.slice(1).map((y) => Date.UTC(y, 0, 1));
    const all = withSourceFlag(hourly(Date.UTC(2023, 0, 1), Date.UTC(2027, 0, 1))).map((r) =>
      NEW_YEARS.some((t) => Math.abs(r.time - t) <= 4 * HOUR) ? { ...r, level: 0.5 } : r,
    );
    const of = (year: number) => all.filter((r) => new Date(r.time).getUTCFullYear() === year);
    for (const year of years) await writeObservations(path(year), of(year), "NAP");
    // A tidal river: a 6-hour flatline, and no residual-jump fit to slow the test.
    const river = { ...station, kind: "river" as const, tidal: true, tide_m: 1 };
    await requalify(source(), river, root, 2023, 2027);
    const opts = qcFor(river);
    for (const year of years) {
      const expected = qc(fromSource(of(year)), opts, [...of(year - 1), ...of(year + 1)]);
      assert.deepEqual(
        (await readObservations(path(year))).map((r) => r.flag),
        expected.map((r) => r.flag),
        `${year}`,
      );
    }
    assert.equal((await readObservations(path(2025)))[0]!.flag, Flag.suspect);
  });

  it("writes the same in a worker as here", async () => {
    // A real source, since the worker finds it by its ID.
    const real = { ...station, id: "pegelonline/1", source: "pegelonline", kind: "river" as const };
    const [here, there] = ["here", "there"].map((name) =>
      mkdtempSync(join(tmpdir(), `stillwell-requalify-${name}-`)),
    );
    const path = (root: string, year: number) =>
      seriesPath(root, "levels", "pegelonline", "1", year);
    const all = qc(
      withSourceFlag(
        hourly(Date.UTC(2024, 0, 1), Date.UTC(2026, 0, 1), [
          NEW_YEAR - 15 * HOUR,
          NEW_YEAR + 15 * HOUR,
        ]),
      ),
      { flatline_s: 6 * 3600 },
    );
    for (const root of [here!, there!])
      for (const year of [2024, 2025])
        await writeObservations(
          path(root, year),
          all.filter((r) => new Date(r.time).getUTCFullYear() === year),
          "PNP",
        );
    const pegelonline = sourceOf("pegelonline");
    const written = [new Map(), new Map()];
    const local = await requalify(pegelonline, real, here!, 2024, 2026, written[0]);
    assert.deepEqual(
      await requalifyInWorker("pegelonline", real, there!, 2024, 2026, written[1]),
      local,
    );
    assert.equal(local.files, 2);
    assert.deepEqual([...written[1]!.values()], [...written[0]!.values()]);
    for (const year of [2024, 2025])
      assert.deepEqual(
        await readObservations(path(there!, year)),
        await readObservations(path(here!, year)),
      );
  });

  it("fails a station whose worker throws, and keeps the pool working", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    await assert.rejects(
      requalifyInWorker("nowhere", { ...station, source: "nowhere" }, root, 2024, 2025),
      /nowhere/,
    );
    assert.deepEqual(
      await requalifyInWorker(
        "pegelonline",
        { ...station, id: "pegelonline/2", source: "pegelonline" },
        root,
        2024,
        2025,
      ),
      {
        files: 0,
        changed: 0,
        dropped: new Dropped(),
        warnings: [],
      },
    );
  });
});

describe("settled", () => {
  it("waits for a read started beside one that failed", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-settled-"));
    const big = seriesPath(root, "levels", "test", "1", 2025);
    const bad = seriesPath(root, "levels", "test", "1", 2026);
    await writeObservations(big, withSourceFlag(hourly(Date.UTC(2000, 0, 1), NEW_YEAR)), "NAP");
    writeFileSync(bad, "not parquet");
    // Two lanes, so the bad read doesn't wait behind the big one.
    setConnections(2);
    let read = false;
    const reading = readObservationFile(big).then(() => (read = true));
    await assert.rejects(readObservationFile(bad));
    await settled();
    assert.ok(read);
    await reading;
    setConnections(1);
  });
});

/** A station's window after `refreshStation` merges a fetch of the last hour into `window`. */
async function refreshed(s: StoredStation, window: Observation[], now: number) {
  const { rows } = await refreshStation({
    source: source({ observations: async () => hourly(now - HOUR, now) }),
    station: s,
    previous: window.map((r) => ({ ...r, station: s.id, epoch: 1 })),
    swept: undefined,
    since: now - 2 * HOUR,
    now,
    keepFrom: now - 7 * 24 * HOUR,
    summary: emptySummary("test", 1),
  });
  return rows;
}

describe("refreshStation", () => {
  it("clears a mark an earlier hour's QC left on a stored value", async () => {
    const NOW = Date.UTC(2026, 10, 5, 12);
    const window = withSourceFlag(hourly(NOW - 48 * HOUR, NOW - HOUR));
    // The source said good; an earlier rule marked it suspect.
    window[10]!.flag = Flag.suspect;
    const after = await refreshed(station, window, NOW);
    assert.equal(after.find((r) => r.time === window[10]!.time)!.flag, Flag.good);
  });

  it("keeps a mark within a flatline's length of the window's start, where a run can't be seen whole", async () => {
    const NOW = Date.UTC(2026, 10, 5, 12);
    // The window's first 3 hours are the end of a still stretch an earlier hour saw whole.
    const window = withSourceFlag(
      hourly(NOW - 48 * HOUR, NOW - HOUR, [NOW - 48 * HOUR, NOW - 45 * HOUR]),
    );
    for (const r of window.slice(0, 3)) r.flag = Flag.suspect;
    const after = await refreshed(station, window, NOW);
    assert.deepEqual(
      after.slice(0, 4).map((r) => r.flag),
      [Flag.suspect, Flag.suspect, Flag.suspect, Flag.good],
    );
  });
});

describe("GESLA's datum jumps over the store's copy", () => {
  // Hourly over 2000–2003, with 2001 a metre up: a datum jump GESLA flags usable.
  const rows = withSourceFlag(
    hourly(Date.UTC(2000, 0, 1), Date.UTC(2004, 0, 1)).map((r) =>
      r.time >= Date.UTC(2001, 0, 1) && r.time < Date.UTC(2002, 0, 1)
        ? { ...r, level: r.level + 1 }
        : r,
    ),
  );
  const coastal = {
    ...station,
    source_id: "x",
    record_start: "2000-01-01T00:00:00Z",
    record_end: "2003-12-31T23:00:00Z",
  } as StoredStation;
  const years = (from: number) =>
    async function* () {
      yield rows.filter((r) => r.time >= from);
    };

  it("finds them from the whole record", async () => {
    const spans = await gesla.suspect!(coastal, years(0));
    assert.equal(spans.length, 1);
    assert.ok(spans[0]![0] <= Date.UTC(2001, 0, 2) && spans[0]![1] >= Date.UTC(2001, 11, 31));
  });

  it("refuses a copy that misses an end of the record", async () => {
    await assert.rejects(
      gesla.suspect!(coastal, years(Date.UTC(2002, 0, 1))),
      (error: unknown) => error instanceof Unjudged && /whole record/.test(error.message),
    );
  });
});

describe("withSourceFlag", () => {
  it("rounds levels to what the store reads back, so a fetched value equals its stored copy", () => {
    assert.equal(withSourceFlag([{ time: 0, level: 57 * 0.01, flag: Flag.good }])[0]!.level, 0.57);
  });
});

describe("judgeFetched", () => {
  it("QCs a partial fetch with the whole year and its neighbors, leaving what it didn't fetch", () => {
    const year = hourly(NEW_YEAR, Date.UTC(2025, 2, 1));
    // An old mark on a value the fetch doesn't cover stays; requalify clears it.
    const existing = withSourceFlag(year).map((r, i) =>
      i === 100 ? { ...r, flag: Flag.suspect } : r,
    );
    // February fetched again, now 3 hours still at its start, after 4 still hours that end January.
    const still: [number, number] = [Date.UTC(2025, 0, 31, 20), Date.UTC(2025, 1, 1, 3)];
    const fetched = hourly(Date.UTC(2025, 1, 1), Date.UTC(2025, 2, 1), still);
    const january = existing.map((r) =>
      r.time >= still[0] && r.time < still[1] ? { ...r, level: 0.5 } : r,
    );
    const judged = judgeFetched(
      january,
      fetched,
      Date.UTC(2025, 1, 1),
      Date.UTC(2025, 2, 1),
      {},
      [],
    );
    assert.equal(judged.length, year.length);
    assert.equal(judged[100]!.flag, Flag.suspect);
    // The run is judged whole across the fetch's edge, and only what it fetched starts over.
    const feb = judged.filter((r) => r.time >= Date.UTC(2025, 1, 1) && r.time < still[1]);
    assert.deepEqual(
      feb.map((r) => r.flag),
      [Flag.suspect, Flag.suspect, Flag.suspect],
    );
    // January's half of the run wasn't fetched, so it keeps its flag until requalify.
    const jan = judged.filter((r) => r.time >= still[0] && r.time < Date.UTC(2025, 1, 1));
    assert.ok(jan.length === 4 && jan.every((r) => r.flag === Flag.good));
    assert.ok(feb.every((r) => r.source_flag === Flag.good));
  });
});

describe("readObservations", () => {
  it("reads a station ID with a glob character from its own file alone", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-requalify-"));
    const rows = (level: number) => [{ time: NEW_YEAR, level, flag: Flag.good }];
    await writeObservations(seriesPath(root, "levels", "test", "a*", 2025), rows(1), "NAP");
    await writeObservations(seriesPath(root, "levels", "test", "ab", 2025), rows(2), "NAP");
    const own = await readObservations(seriesPath(root, "levels", "test", "a*", 2025));
    assert.deepEqual(
      own.map((r) => r.level),
      [1],
    );
  });
});

describe("refreshStation with a whole-centimeter flatline rule", () => {
  it("keeps marks within that rule's length of the window's start", async () => {
    const NOW = Date.UTC(2026, 10, 5, 12);
    const window = withSourceFlag(hourly(NOW - 72 * HOUR, NOW - HOUR));
    // 20 hours in: past the 6-hour rule's edge, inside the 48-hour one's.
    window[20]!.flag = Flag.suspect;
    // A small tide, which gets the whole-centimeter rule.
    const after = await refreshed({ ...station, tidal: true, tide_m: 0.1 }, window, NOW);
    assert.equal(after.find((r) => r.time === window[20]!.time)!.flag, Flag.suspect);
  });
});

describe("poolUntil", () => {
  it("starts no item after the deadline, and returns those it left in order", async () => {
    let clock = 0;
    const started: number[] = [];
    // Each item moves the clock on 5, so the deadline passes while the second pair runs.
    const left = await poolUntil(
      [1, 2, 3, 4, 5, 6],
      2,
      15,
      async (item) => {
        started.push(item);
        await Promise.resolve();
        clock += 5;
      },
      () => clock,
    );
    assert.deepEqual(started, [1, 2, 3, 4]);
    assert.deepEqual(left, [5, 6]);
  });
});
