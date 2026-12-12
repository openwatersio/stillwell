import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { parseErrata, published, type Erratum, type StoreReader } from "../src/errata.ts";
import {
  checkReleased,
  fromJson,
  settled,
  toJson,
  unpublished,
  withPending,
  FIRST_YEAR,
  hold,
  OUTSIDE_LIMIT,
  overLimit,
  planSource,
  reachOf,
  releasedSpans,
  specsOf,
  verified,
  workOf,
  type Applied,
  type Spec,
} from "../src/jobs/errata.ts";
import { begin, loadMigrations, unfinished, type Migration } from "../src/jobs/migrations.ts";
import { withSourceFlag } from "../src/qc.ts";
import {
  Flag,
  Unjudged,
  type Observation,
  type Source,
  type StoredStation,
} from "../src/schema.ts";
import { readObservationFile, writeObservations, writeStationList } from "../src/store/parquet.ts";
import { writeYears } from "../src/store/years.ts";
import {
  appliedBaselinePath,
  appliedPath,
  migrationsPath,
  seriesPath,
  stationListPath,
} from "../src/store/paths.ts";
import { requalify } from "../src/store/requalify.ts";
import { errata as registered, sourceOf } from "../src/sources/index.ts";

const HOUR = 3_600_000;
const day = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Errata as a source's file has them, parsed as the registry does. */
function errataOf(source: string, entries: object[]): Erratum[] {
  const check = async () => {};
  return parseErrata(source, {
    errata: entries.map((e) => ({
      handling: "flagged",
      error: "e",
      response: "r",
      check,
      ...e,
    })),
    retired: [],
  }).errata;
}

const record = (source: string, errata: Spec[], published = ""): Applied => ({
  source,
  errata,
  pending: [],
  published,
  time: "2026-12-01T00:00:00.000Z",
  outside: [],
  held: null,
});

describe("the plan", () => {
  const petten = errataOf("rws", [
    {
      id: "rws-petten",
      stations: ["rws/petten", "gesla/petten-copy"],
      since: "2012-10-22",
      until: "2012-12-14",
    },
  ]);

  it("lists a copy in another source in that source's specs only", () => {
    assert.deepEqual(
      specsOf("rws", petten).map((s) => s.stations),
      [["rws/petten"]],
    );
    assert.deepEqual(
      specsOf("gesla", petten).map((s) => s.stations),
      [["gesla/petten-copy"]],
    );
    assert.deepEqual(specsOf("refmar", petten), []);
  });

  it("applies a new erratum over its years, and nothing once the record has it", () => {
    const found = planSource("rws", record("rws", []), petten, new Map())!;
    assert.deepEqual(
      found.work.map((w) => [w.id, w.old, !!w.new]),
      [["rws-petten", [], true]],
    );
    const { stations } = reachOf(found.work, ["rws/petten", "rws/other"], 2026);
    assert.deepEqual(stations, [
      {
        id: "rws/petten",
        ranges: [[2012, 2013]],
        spans: [[day("2012-10-22"), day("2012-12-14")]],
      },
    ]);
    assert.equal(
      planSource("rws", verified(null, found, []), petten, new Map()),
      null,
      "applied: nothing to do",
    );
  });

  it("requalifies the union of an edit's old and new years, shrinking or growing, and a rollback alike", () => {
    const old: Spec = {
      id: "rws-petten",
      stations: ["rws/petten"],
      since: "2010-05-01",
      until: "2011-02-01",
    };
    for (const [since, until, years] of [
      // Shrinks into the old span's last year, grows past it, and rolls back to an older span.
      ["2010-12-01", "2011-01-15", [[2010, 2012]]],
      ["2010-05-01", "2013-01-01", [[2010, 2013]]],
      ["2012-10-22", "2012-12-14", [[2010, 2013]]],
    ] as const) {
      const now = errataOf("rws", [{ id: "rws-petten", stations: ["rws/petten"], since, until }]);
      const found = planSource("rws", record("rws", [old]), now, new Map())!;
      assert.equal(found.work.length, 1);
      const { stations } = reachOf(found.work, ["rws/petten"], 2026);
      assert.deepEqual(stations[0]!.ranges, years, `${since} to ${until}`);
      // Changes in either span count as inside.
      assert.equal(stations[0]!.spans.length, 2);
    }
  });

  it("requalifies a retired erratum's old span, and one whose handling leaves flagged", () => {
    const old: Spec = {
      id: "rws-gone",
      stations: ["rws/petten"],
      since: "2001-03-01",
      until: "2001-03-05",
    };
    const kept = errataOf("rws", [
      {
        id: "rws-gone",
        stations: ["rws/petten"],
        since: "2001-03-01",
        until: "2001-03-05",
        handling: "kept",
      },
    ]);
    for (const errata of [[], kept]) {
      const found = planSource("rws", record("rws", [old]), errata, new Map())!;
      assert.deepEqual(found.work, [{ id: "rws-gone", old: [old], new: null }]);
      assert.deepEqual(reachOf(found.work, ["rws/petten"], 2026).stations[0]!.ranges, [
        [2001, 2002],
      ]);
      assert.deepEqual(verified(null, found, []).errata, [], "dropped from the record");
    }
  });

  it("reaches back from the first year for an open start, and through this year for an open end", () => {
    const now = errataOf("rws", [
      { id: "rws-open-start", stations: ["rws/a"], until: "1999-01-01" },
      { id: "rws-open-end", stations: ["rws/b"], since: "2024-12-31" },
    ]);
    const found = planSource("rws", record("rws", []), now, new Map())!;
    const { stations } = reachOf(found.work, ["rws/a", "rws/b"], 2026);
    assert.deepEqual(
      reachOf(found.work, ["rws/a"], 2026, new Map([["rws/a", 1699]])).stations[0]!.ranges,
      [[1699, 1999]],
    );
    assert.deepEqual(
      stations.map((s) => [s.id, s.ranges]),
      [
        ["rws/a", [[FIRST_YEAR, 1999]]],
        ["rws/b", [[2024, 2027]]],
      ],
    );
  });

  it("reaches every listed station of the erratum's own source for `every station`, and names an unlisted one", () => {
    const now = errataOf("rws", [
      { id: "rws-all", stations: "every station", since: "2020-01-01", until: "2020-02-01" },
      { id: "rws-gone-station", stations: ["rws/gone"], since: "2020-01-01", until: "2020-02-01" },
    ]);
    assert.deepEqual(specsOf("gesla", now), [], "not another source's");
    const found = planSource("rws", record("rws", []), now, new Map())!;
    const { stations, unlisted } = reachOf(found.work, ["rws/a", "rws/b"], 2026);
    assert.deepEqual(
      stations.map((s) => s.id),
      ["rws/a", "rws/b"],
    );
    assert.deepEqual(unlisted, ["rws/gone"]);
  });

  it("publishes a change to an erratum's text alone, with nothing to requalify", () => {
    const applied = planSource("rws", record("rws", []), petten, new Map())!;
    const reworded = errataOf("rws", [
      {
        id: "rws-petten",
        stations: ["rws/petten", "gesla/petten-copy"],
        since: "2012-10-22",
        until: "2012-12-14",
        response: "reworded",
      },
    ]);
    const found = planSource("rws", verified(null, applied, []), reworded, new Map());
    assert.deepEqual(found?.work, [], "planned, with nothing to requalify");
    // A `kept` erratum never changes flags, but `stations.parquet` and `errata.json` list it.
    const kept = [
      ...petten,
      ...errataOf("rws", [{ id: "rws-note", stations: ["rws/petten"], handling: "kept" }]),
    ];
    assert.deepEqual(planSource("rws", verified(null, applied, []), kept, new Map())!.work, []);
  });

  it("finds no difference in errata the record lists in another order", () => {
    assert.deepEqual(workOf(specsOf("rws", petten), [], [...specsOf("rws", petten)].reverse()), []);
  });
});

describe("holds", () => {
  const errata = errataOf("rws", [
    { id: "rws-petten", stations: ["rws/petten"], since: "2012-10-22", until: "2012-12-14" },
  ]);
  const tried = planSource("rws", record("rws", []), errata, new Map())!;

  it("holds a source over the limit of changes outside its spans in one station-year", () => {
    assert.equal(OUTSIDE_LIMIT, 100);
    const counts = [
      { station: "rws/petten", year: 2012, raised: 59, cleared: 41 },
      { station: "rws/petten", year: 2013, raised: 0, cleared: 101 },
    ];
    assert.deepEqual(overLimit(counts), [counts[1]]);
  });

  it("waits while held with the same specs, runs once accepted, and tries changed specs again", () => {
    const held = hold(record("rws", []), tried, "outside", "outside the spans", [
      "rws/petten 2013: 101 cleared",
    ]);
    assert.match(planSource("rws", held, errata, new Map())!.skipped!, /^held: outside the spans/);
    const accepted = { ...held, held: { ...held.held!, accepted: true } };
    const run = planSource("rws", accepted, errata, new Map())!;
    assert.equal(run.skipped, null);
    assert.equal(run.accepted, "outside");
    const edited = errataOf("rws", [
      { id: "rws-petten", stations: ["rws/petten"], since: "2012-10-23", until: "2012-12-14" },
    ]);
    const again = planSource("rws", held, edited, new Map())!;
    assert.equal(again.skipped, null);
    assert.equal(again.accepted, null, "an acceptance is for the specs it was given");
    assert.equal(planSource("rws", { ...accepted }, edited, new Map())!.accepted, null);
    // A hold for a failed check isn't one accept lets through.
    const checked = { ...held, held: { ...held.held!, kind: "check" as const, accepted: true } };
    assert.equal(planSource("rws", checked, errata, new Map())!.accepted, null);
  });

  it("keeps what the record applied while held, and clears the hold once verified", () => {
    const applied = verified(null, tried, []);
    const held = hold(applied, tried, "check", "verify failed", []);
    assert.deepEqual(held.errata, applied.errata);
    assert.equal(verified(null, tried, []).held, null);
  });
});

describe("yielding to migrations", () => {
  const step = { ingest: "requalify rws petten 2012 2013" };
  const migrations: [string, Migration][] = [
    ["20261201-a", { description: "a", steps: [step] }],
    ["20261202-b", { description: "b", touches: ["gesla"], steps: [{ ingest: "publish" }] }],
    ["20261203-c", { description: "c", steps: [{ ingest: "compact refmar" }] }],
    ["20261204-d", { description: "d", steps: [{ ingest: "compact cco" }] }],
  ];

  it("waits for a source a failed, running or unstarted migration touches, not a done one", () => {
    const record = {
      baseline: "",
      migrations: [
        { id: "20261201-a", step: 0, state: "failed" as const, error: "x", updated: "" },
        { id: "20261202-b", step: 0, state: "running" as const, error: null, updated: "" },
        { id: "20261204-d", step: 1, state: "done" as const, error: null, updated: "" },
      ],
    };
    const waits = unfinished(migrations, record);
    assert.deepEqual(Object.fromEntries(waits), {
      rws: "20261201-a",
      gesla: "20261202-b",
      refmar: "20261203-c",
    });
    const errata = errataOf("rws", [
      { id: "rws-petten", stations: ["rws/petten"], since: "2012-10-22", until: "2012-12-14" },
    ]);
    assert.equal(planSource("rws", null, errata, waits)!.skipped, "waits for migration 20261201-a");
    // With no record, no migration has run.
    assert.equal(unfinished(migrations, null).get("cco"), "20261204-d");
  });

  it("waits for a migration skipped while a run has its step, whose step goes on", () => {
    const skipped = {
      step: 0,
      state: "done" as const,
      error: "skipped",
      updated: "",
      touches: ["cco"],
      claimed: "7",
    };
    const record = {
      baseline: "",
      migrations: [
        { ...skipped, id: "20261204-d" },
        // Its file is gone.
        { ...skipped, id: "20261130-gone", touches: ["bodc"] },
        ...migrations.slice(0, 3).map(([id]) => ({ ...skipped, id, claimed: undefined })),
      ],
    };
    assert.deepEqual(Object.fromEntries(unfinished(migrations, record)), {
      cco: "20261204-d",
      bodc: "20261130-gone",
    });
  });
});

describe("the release check", () => {
  const station = "rws/a";
  const rows = (d: string, flags: [Flag, Flag | undefined][]): Observation[] =>
    flags.map(([flag, source_flag], i) => ({
      time: day(d) + i * HOUR,
      level: 1,
      flag,
      ...(source_flag === undefined ? {} : { source_flag }),
    }));
  const reader = (levels: Observation[]): StoreReader => ({
    levels: async (_, since, until) =>
      levels
        .filter((o) => o.time >= day(since) && o.time < day(until))
        .map((o) => ({ ...o, epoch: 1 })),
    station: async () => null,
    rows: async () => [],
    list: async () => null,
    written: async () => null,
    relaysOffset: async () => ({ rows: [], offsets: new Map() }),
    spanFiles: async () => null,
  });

  it("passes a station-day with one in ten still suspect, and fails one with more", async () => {
    const good = (n: number) => Array<[Flag, Flag]>(n).fill([Flag.good, Flag.good]);
    const suspect = (n: number) => Array<[Flag, Flag]>(n).fill([Flag.suspect, Flag.good]);
    const released: [number, number][] = [[day("2020-01-01"), day("2020-01-03")]];
    const ok = reader([
      ...rows("2020-01-01", [...good(9), ...suspect(1)]),
      // Without a source flag, whose flag it is isn't known.
      ...rows("2020-01-02", [
        ...good(5),
        ...Array<[Flag, undefined]>(5).fill([Flag.suspect, undefined]),
      ]),
    ]);
    assert.equal(await checkReleased(ok, station, released, 2020), 2);
    const stuck = reader(rows("2020-01-02", [...good(8), ...suspect(2)]));
    await assert.rejects(
      checkReleased(stuck, station, released, 2020),
      /2 of rws\/a's 10 levels on 2020-01-02/,
    );
    // A value the source itself flags suspect isn't released.
    const own = reader(rows("2020-01-01", [[Flag.suspect, Flag.suspect], ...good(1)]));
    assert.equal(await checkReleased(own, station, released, 2020), 1);
  });

  it("releases an erratum's old span less its new one and less whatever else the code flags there", () => {
    const work = [
      {
        id: "rws-x",
        old: [{ id: "rws-x", stations: [station], since: "2020-01-01", until: "2020-01-10" }],
        new: { id: "rws-x", stations: [station], since: "2020-01-03", until: "2020-01-10" },
      },
    ];
    const other = errataOf("rws", [
      { id: "rws-y", stations: [station], since: "2020-01-02", until: "2020-01-03" },
    ]);
    assert.deepEqual(releasedSpans(work, station, []), [[day("2020-01-01"), day("2020-01-03")]]);
    assert.deepEqual(releasedSpans(work, station, other), [[day("2020-01-01"), day("2020-01-02")]]);
    assert.deepEqual(releasedSpans(work, "rws/b", []), []);
  });
});

describe("pending specs", () => {
  const wide: Spec = { id: "rws-e", stations: ["rws/a"], since: "2010-01-01", until: "2015-01-01" };
  const narrow = errataOf("rws", [
    { id: "rws-e", stations: ["rws/a"], since: "2012-01-01", until: "2013-01-01" },
  ]);
  const tried = { ...record("rws", []), pending: [wide] };

  it("still applies a spec that's pending but not yet verified", () => {
    const pending = { ...record("rws", []), pending: specsOf("rws", narrow) };
    assert.equal(planSource("rws", pending, narrow, new Map())!.work.length, 1);
  });

  it("clears what a run tried and didn't verify, once the erratum is reverted", () => {
    const found = planSource("rws", tried, [], new Map())!;
    assert.deepEqual(found.work, [{ id: "rws-e", old: [wide], new: null }]);
    assert.deepEqual(reachOf(found.work, ["rws/a"], 2026).stations[0]!.ranges, [[2010, 2015]]);
  });

  it("requalifies every span a run tried when the erratum is narrowed after a hold", () => {
    const found = planSource("rws", tried, narrow, new Map())!;
    assert.deepEqual(reachOf(found.work, ["rws/a"], 2026).stations[0]!.ranges, [[2010, 2015]]);
    assert.deepEqual(releasedSpans(found.work, "rws/a", narrow), [
      [day("2010-01-01"), day("2012-01-01")],
      [day("2013-01-01"), day("2015-01-01")],
    ]);
  });

  it("accumulates across attempts, and clears once verified", () => {
    const first = withPending(
      record("rws", []),
      planSource("rws", record("rws", []), narrow, new Map())!,
    );
    const edited = errataOf("rws", [
      { id: "rws-e", stations: ["rws/a"], since: "2011-01-01", until: "2013-01-01" },
    ]);
    const second = withPending(first, planSource("rws", first, edited, new Map())!);
    assert.deepEqual(
      second.pending.map((s) => s.since).sort(),
      ["2012-01-01", "2011-01-01"].sort(),
    );
    const plan = planSource("rws", second, edited, new Map())!;
    assert.equal(plan.work[0]!.old.length, 2);
    assert.deepEqual(verified(second, plan, []).pending, []);
  });

  it("revisits a pending removal after a rollback, including a change away from flagged", () => {
    const applied = verified(null, planSource("rws", null, narrow, new Map())!, []);
    const kept = narrow.map((e) => ({ ...e, handling: "kept" as const }));
    for (const changed of [[], kept]) {
      const remove = planSource("rws", applied, changed, new Map())!;
      const pending = withPending(applied, remove);
      // Even the old planner must see a different spec after a code rollback.
      assert.deepEqual(
        pending.pending,
        applied.errata.map((s) => ({ ...s, retired: true })),
      );
      assert.deepEqual(withPending(pending, remove), pending);
      const rollback = planSource("rws", pending, narrow, new Map());
      assert.ok(rollback);
      assert.deepEqual(
        rollback.work.map((w) => w.id),
        ["rws-e"],
      );
      const waiting = verified(pending, rollback, [], new Set(["rws-e"]));
      assert.ok(planSource("rws", waiting, narrow, new Map()));
      assert.equal(planSource("rws", verified(waiting, rollback, []), narrow, new Map()), null);
      assert.equal(planSource("rws", verified(pending, remove, []), changed, new Map()), null);
    }
  });

  it("clears a hold on a reverted change that never recorded a pending write", () => {
    const applied = verified(null, planSource("rws", record("rws", []), narrow, new Map())!, []);
    const held = hold(applied, planSource("rws", applied, [], new Map())!, "check", "x", []);
    assert.equal(planSource("rws", held, narrow, new Map()), null);
    assert.deepEqual(settled(held), { ...held, held: null, pending: [] });
  });

  it("keeps an erratum pending, not applied, while its check waits for another source", () => {
    const plan = planSource("rws", tried, narrow, new Map())!;
    const kept = verified(tried, plan, [], new Set(["rws-e"]));
    assert.deepEqual(kept.errata, []);
    assert.deepEqual(kept.pending, [wide]);
    assert.ok(planSource("rws", kept, narrow, new Map()), "planned again");
  });
});

describe("the plan file", () => {
  it("keeps an open end's infinity, which JSON would write as null", () => {
    const now = errataOf("rws", [{ id: "rws-open", stations: ["rws/a"], since: "2024-06-09" }]);
    const found = planSource("rws", record("rws", []), now, new Map())!;
    const { stations } = reachOf(found.work, ["rws/a"], 2026);
    const back = fromJson<typeof stations>(toJson(stations));
    assert.deepEqual(back[0]!.spans, [[day("2024-06-09"), Infinity]]);
    assert.equal(JSON.parse(JSON.stringify(stations))[0].spans[0][1], null, "what JSON alone does");
  });
});

describe("reading back what was published", () => {
  const errata = errataOf("rws", [
    { id: "rws-e", stations: ["rws/a", "gesla/a-copy"], since: "2012-01-01", until: "2013-01-01" },
  ]);
  const stations = [{ id: "rws/a", source: "rws", errata: ["rws-e"] }];

  it("passes the code's errata, with another source's stations left aside, and names what differs", () => {
    // A copy's station is published only once its source has a list.
    // As DuckDB writes the file, with a null for each field another entry has.
    const onlyRws = (published(errata) as Erratum[]).map((e) => ({
      ...e,
      stations: ["rws/a"],
      days: null,
    }));
    assert.deepEqual(unpublished(onlyRws, stations, "rws", errata), []);
    const reworded = errata.map((e) => ({ ...e, response: "older" }));
    assert.deepEqual(unpublished(published(reworded), stations, "rws", errata), [
      "errata.json differs on rws-e",
    ]);
    assert.deepEqual(unpublished([], [{ ...stations[0]!, errata: [] }], "rws", errata), [
      "errata.json lacks rws-e",
      "stations.parquet: rws/a lists none, not rws-e",
    ]);
  });
});

describe("reading back an erratum given by a rule", () => {
  const ruled = errataOf("rws", [
    {
      id: "rws-ruled",
      handling: "kept",
      stations: { where: "every marked gauge", test: () => true },
    },
  ]);

  it("passes where errata.json lists it at the stations stations.parquet does, and names what differs", () => {
    const stations = [
      { id: "rws/a", source: "rws", errata: ["rws-ruled"] },
      { id: "rws/b", source: "rws", errata: [] },
    ];
    const listed = (ids: string[]) =>
      (published(ruled) as Erratum[]).map((e) => ({ ...e, stations: ids }));
    assert.deepEqual(unpublished(listed(["rws/a"]), stations, "rws", ruled), []);
    assert.deepEqual(unpublished(listed(["rws/a", "rws/b"]), stations, "rws", ruled), [
      "errata.json differs on rws-ruled",
    ]);
  });
});

describe("released spans", () => {
  const work = [
    {
      id: "rws-x",
      old: [{ id: "rws-x", stations: ["rws/a"], since: "2020-01-01", until: "2020-01-10" }],
      new: null,
    },
  ];

  it("leaves out the adapter's own spans, and another source's every-station errata", () => {
    const adapter: [number, number][] = [[day("2020-01-05"), day("2020-01-06")]];
    assert.deepEqual(releasedSpans(work, "rws/a", [], adapter), [
      [day("2020-01-01"), day("2020-01-05")],
      [day("2020-01-06"), day("2020-01-10")],
    ]);
    const elsewhere = errataOf("cco", [
      { id: "cco-all", stations: "every station", since: "2020-01-01", until: "2020-01-10" },
    ]);
    assert.deepEqual(releasedSpans(work, "rws/a", elsewhere), [
      [day("2020-01-01"), day("2020-01-10")],
    ]);
  });
});

describe("the record's text", () => {
  it("leaves out URLs, such as a store endpoint in a read error", () => {
    const held = hold(
      null,
      planSource("rws", null, [], new Map()) ?? {
        source: "rws",
        specs: [],
        published: "",
        hash: "h",
        work: [],
        skipped: null,
        accepted: null,
      },
      "failed",
      "IO Error: s3://stillwell/x/y/levels/1/2025.parquet at https://abc.r2.example.com/x",
      ["GET https://abc.r2.example.com/y failed"],
    );
    assert.equal(held.held!.reason, "IO Error: <url> at <url>");
    assert.deepEqual(held.held!.report, ["GET <url> failed"]);
  });
});

const epoch = {
  id: 1,
  datum: "NGVD29",
  since: null,
  until: null,
  seen: null,
  reference: null,
  reference_since: null,
  datums: {},
  to_current: 0,
  state: "open",
};
const stationOf = (source: string, id: string) =>
  ({
    id: `${source}/${id}`,
    source,
    source_id: id,
    name: id,
    lat: 25.2,
    lon: -80.4,
    country_code: "US",
    datum: "NGVD29",
    datums: {},
    license: "public domain",
    attribution: "SFWMD",
    tide_station: null,
    same_as: [],
    first: null,
    last: null,
    products: ["levels"],
    status: "active",
    live: false,
    interval_s: 3600,
    kind: "coastal",
    commercial_use: true,
    epochs: [epoch],
  }) as unknown as StoredStation;

/** A year of hourly tide, the source's flag kept, with `suspect` over [from, to) and at `extra` other hours. */
function year(y: number, suspect: [number, number] = [0, 0], extra = 0): Observation[] {
  const rows = withSourceFlag(
    Array.from({ length: (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / HOUR }, (_, i) => {
      const time = Date.UTC(y, 0, 1) + i * HOUR;
      return { time, level: Math.sin((2 * Math.PI * time) / (12.42 * HOUR)), flag: Flag.good };
    }),
  );
  return rows.map((r, i) =>
    (r.time >= suspect[0] && r.time < suspect[1]) || i < extra ? { ...r, flag: Flag.suspect } : r,
  );
}

describe("the dry run", () => {
  it("counts what the write changes, inside and outside the spans, and writes nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-apply-"));
    try {
      const station = stationOf("test", "1");
      const span: [number, number] = [day("2024-03-01"), day("2024-03-05")];
      const path = seriesPath(root, "levels", "test", "1", 2024);
      // 30 hours QC has no reason to flag, outside the span: drift a requalify clears.
      await writeObservations(path, year(2024, [0, 0], 30), "NGVD29");
      const before = readFileSync(path);
      const source = {
        metadata: { id: "test" },
        stations: async () => [],
        suspect: async () => [span],
      } as unknown as Source;
      const dry = await requalify(source, station, root, 2024, 2025, undefined, {
        dryRun: true,
        spans: [span],
      });
      assert.deepEqual(readFileSync(path), before, "the dry run wrote nothing");
      assert.deepEqual(dry.years, [{ year: 2024, inside: 96, raised: 0, cleared: 30 }]);
      const written = await requalify(source, station, root, 2024, 2025, undefined, {
        spans: [span],
      });
      assert.deepEqual(written.years, dry.years);
      assert.equal(written.changed, dry.changed);
      const { rows } = await readObservationFile(path);
      assert.equal(rows.filter((r) => r.flag === Flag.suspect).length, 96);
      const again = await requalify(source, station, root, 2024, 2025, undefined, {
        dryRun: true,
        spans: [span],
      });
      assert.deepEqual(again.years, []);
      assert.deepEqual(again.suspect, [span], "the adapter's spans, for the release check");
      assert.equal(again.unjudged, false);
      // A record the source can't judge keeps its flags, so the release check passes it over.
      const unjudged = await requalify(
        { ...source, suspect: async () => Promise.reject(new Unjudged("no", [span])) },
        station,
        root,
        2024,
        2025,
        undefined,
        { dryRun: true, spans: [span] },
      );
      assert.equal(unjudged.unjudged, true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("apply-errata.ts on a local store", () => {
  // sfwmd-tpts-2001-offset flags 28 March to 21 June 2001 at TPTS; its check is `flaggedSpan`.
  const TPTS = "TPTS";
  const run = (root: string, ...args: string[]) =>
    spawnSync(process.execPath, ["scripts/apply-errata.ts", ...args], {
      env: { ...process.env, STILLWELL_STORE: root, GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" },
      encoding: "utf8",
    });
  const recordOf = (root: string): Applied =>
    JSON.parse(readFileSync(appliedPath(root, "sfwmd"), "utf8"));
  const flags = async (root: string, y: number, from: string, until: string) =>
    (await readObservationFile(seriesPath(root, "levels", "sfwmd", TPTS, y))).rows
      .filter((r) => r.time >= day(from) && r.time < day(until))
      .map((r) => r.flag);

  /**
   * A store baselined with the code's errata, then set back to before the TPTS
   * erratum and with a retired one applied: from 1 February 2000 for two days, or
   * with `openEnd` for good. `drift` hours of 2001 read suspect for no reason,
   * `before` cuts 2001 short, and `flat` holds the retired days level, which QC
   * flags. MBTS, which sfwmd-mbts-1992-datum names, isn't listed, so `publish` exits 1.
   */
  async function store({
    drift = 0,
    before = Infinity,
    flat = false,
    openEnd = false,
  } = {}): Promise<string> {
    const root = mkdtempSync(join(tmpdir(), "stillwell-apply-"));
    await writeStationList(
      stationListPath(root, "sfwmd"),
      [TPTS].map((id) => stationOf("sfwmd", id)),
    );
    const retired: [number, number] = [day("2000-02-01"), openEnd ? Infinity : day("2000-02-03")];
    await writeObservations(
      seriesPath(root, "levels", "sfwmd", TPTS, 2000),
      year(2000, retired).map((r) =>
        flat && r.time >= retired[0] && r.time < retired[1] ? { ...r, level: 0.5 } : r,
      ),
      "NGVD29",
    );
    await writeObservations(
      seriesPath(root, "levels", "sfwmd", TPTS, 2001),
      year(2001, [0, 0], drift).filter((r) => r.time < before),
      "NGVD29",
    );
    await writeObservations(seriesPath(root, "levels", "sfwmd", TPTS, 2002), year(2002), "NGVD29");
    const all = await loadMigrations();
    mkdirSync(dirname(migrationsPath(root)), { recursive: true });
    writeFileSync(migrationsPath(root), JSON.stringify(begin(all, all.at(-1)![0])));
    const base = run(root, "baseline");
    assert.equal(base.status, 0, base.stderr);
    // dwr's errata read as new, and it has no list.
    rmSync(appliedPath(root, "dwr"));
    const applied = recordOf(root);
    applied.errata = [
      ...applied.errata.filter((e) => e.id !== "sfwmd-tpts-2001-offset"),
      {
        id: "sfwmd-zz-retired",
        stations: [`sfwmd/${TPTS}`],
        since: "2000-02-01",
        until: openEnd ? null : "2000-02-03",
      },
    ];
    writeFileSync(appliedPath(root, "sfwmd"), JSON.stringify(applied));
    return root;
  }

  it("releases an inventoried file before 1700 and retains the retired span", async () => {
    const root = await store();
    try {
      const prior = recordOf(root);
      const old = prior.errata.find((e) => e.id === "sfwmd-zz-retired")!;
      old.since = null;
      writeFileSync(appliedPath(root, "sfwmd"), JSON.stringify(prior));
      await writeObservations(
        seriesPath(root, "levels", "sfwmd", TPTS, 1699),
        year(1699, [-Infinity, Infinity]),
        "NGVD29",
      );
      await writeYears(root, "sfwmd", [{ id: "sfwmd/TPTS", epoch: null, year: null }]);
      const held = run(root, "run");
      assert.equal(held.status, 1);
      assert.match(
        held.stdout + held.stderr,
        /not verified, inventory unavailable.*reconcile the inventory/,
      );
      await writeYears(root, "sfwmd", [{ id: "sfwmd/TPTS", epoch: 1, year: 1699 }]);
      const result = run(root, "run");
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const read = await flags(root, 1699, "1699-01-01", "1700-01-01");
      assert.ok(read.length > 0 && read.every((f) => f === Flag.good));
      assert.deepEqual(recordOf(root).released, [old]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("requalifies, publishes and verifies, then has nothing left to do", async () => {
    const root = await store();
    try {
      const first = run(root, "run");
      assert.equal(first.status, 0, first.stdout + first.stderr);
      assert.match(
        first.stdout,
        /sfwmd: sfwmd-tpts-2001-offset new, sfwmd-zz-retired retired; 1 stations to requalify/,
      );
      assert.match(first.stdout, /sfwmd-tpts-2001-offset: its check passed/);
      assert.match(first.stdout, /- sfwmd: applied/);
      // An erratum listing a station the store lacks fails the publish, which holds up no source.
      assert.match(first.stderr, /publish exited nonzero/);
      // A source that can't be planned, with no list, doesn't stop the others.
      assert.match(first.stdout, /- dwr: not planned, no station list yet/);
      assert.ok(
        (await flags(root, 2001, "2001-03-28", "2001-06-22")).every((f) => f === Flag.suspect),
      );
      assert.ok(
        (await flags(root, 2000, "2000-02-01", "2000-02-03")).every((f) => f === Flag.good),
      );
      const applied = recordOf(root);
      assert.equal(applied.held, null);
      assert.ok(applied.errata.some((e) => e.id === "sfwmd-tpts-2001-offset"));
      assert.ok(!applied.errata.some((e) => e.id === "sfwmd-zz-retired"));
      const second = run(root, "run");
      assert.equal(second.status, 0, second.stderr);
      assert.doesNotMatch(second.stdout, /- sfwmd:/, "nothing left for sfwmd");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("restores suspect flags when a retirement wrote the year but never verified", async () => {
    const root = await store();
    try {
      const first = run(root, "run");
      assert.equal(first.status, 0, first.stdout + first.stderr);
      const id = "sfwmd-tpts-2001-offset";
      const applied = recordOf(root);
      const retire = planSource(
        "sfwmd",
        applied,
        registered.filter((e) => e.id !== id),
        new Map(),
      )!;
      const window = () => flags(root, 2001, "2001-03-28", "2001-06-22");
      const before = await window();
      assert.ok(before.length && before.every((f) => f === Flag.suspect));
      // The retiring build saves its plan and clears the span, then stops before verification.
      writeFileSync(appliedPath(root, "sfwmd"), JSON.stringify(withPending(applied, retire)));
      const source = { ...sourceOf("sfwmd"), suspect: async () => [] };
      await requalify(source, stationOf("sfwmd", TPTS), root, 2001, 2002);
      assert.deepEqual(
        await window(),
        before.map(() => Flag.good),
      );
      const rollback = run(root, "run");
      assert.equal(rollback.status, 0, rollback.stdout + rollback.stderr);
      assert.match(rollback.stdout, /sfwmd-tpts-2001-offset: its check passed/);
      assert.deepEqual(await window(), before);
      const restored = recordOf(root);
      assert.deepEqual(restored.pending, []);
      assert.equal(planSource("sfwmd", restored, registered, new Map()), null);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails the run over a source it can't plan, and applies the others", async () => {
    const root = await store();
    try {
      writeFileSync(appliedPath(root, "rws"), "not json");
      const done = run(root, "run");
      assert.equal(done.status, 1, done.stdout + done.stderr);
      assert.match(done.stdout, /- rws: not planned, /);
      assert.match(done.stdout, /- sfwmd: applied/);
      const held = run(root, "held");
      assert.equal(held.status, 0, held.stderr);
      assert.match(held.stdout, /rws: its record can't be read/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("holds a source that would change too much outside its spans, writing nothing, until accepted", async () => {
    const root = await store({ drift: OUTSIDE_LIMIT + 1 });
    try {
      const held = run(root, "run");
      assert.equal(held.status, 1, held.stdout + held.stderr);
      assert.match(held.stdout, /sfwmd\/TPTS 2001: 0 raised, 101 cleared outside the spans/);
      assert.match(held.stdout, /- sfwmd: held, 1 station-years change more than the limit/);
      assert.ok(
        (await flags(root, 2001, "2001-03-28", "2001-06-22")).every((f) => f === Flag.good),
        "nothing written",
      );
      assert.equal(recordOf(root).held?.report.length, 1);
      const pending = recordOf(root).pending;
      assert.ok(
        pending.some((s) => s.retired),
        "other jobs can still write flags",
      );
      assert.match(run(root, "run").stdout, /- sfwmd: held: 1 station-years/, "not tried again");
      assert.deepEqual(recordOf(root).pending, pending, "a skipped plan preserves earlier work");
      assert.match(run(root, "held").stdout, /^held=sfwmd since .*: 1 station-years/m);
      assert.equal(run(root, "accept", "sfwmd").status, 0);
      const accepted = run(root, "run");
      assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
      assert.match(accepted.stdout, /- sfwmd: applied/);
      assert.deepEqual(recordOf(root).outside, [
        { station: "sfwmd/TPTS", year: 2001, raised: 0, cleared: 101 },
      ]);
      assert.match(run(root, "held").stdout, /^held=$/m);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("holds a source whose erratum's check fails, keeping what it last applied", async () => {
    // No levels in the span, so `flaggedSpan` has nothing to read.
    const root = await store({ before: day("2001-03-01") });
    try {
      const held = run(root, "run");
      assert.equal(held.status, 1, held.stdout + held.stderr);
      assert.match(
        held.stdout,
        /- sfwmd: held, sfwmd-tpts-2001-offset's check failed: the store holds no sfwmd\/TPTS levels/,
      );
      const applied = recordOf(root);
      assert.ok(!applied.errata.some((e) => e.id === "sfwmd-tpts-2001-offset"));
      assert.match(applied.held!.reason, /check failed/);
      assert.ok(
        applied.pending.some((e) => e.id === "sfwmd-tpts-2001-offset"),
        "tried, so pending",
      );
      assert.notEqual(run(root, "accept", "sfwmd").status, 0, "accept doesn't pass a failed check");
      assert.equal(run(root, "retry", "sfwmd").status, 0);
      assert.equal(recordOf(root).held, null);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("holds a source whose released values stay suspect, until accepted", async () => {
    const root = await store({ flat: true });
    try {
      const held = run(root, "run");
      assert.equal(held.status, 1, held.stdout + held.stderr);
      assert.match(
        held.stdout,
        /- sfwmd: held, release check: \d+ of sfwmd\/TPTS's \d+ levels on 2000-02-01/,
      );
      assert.equal(recordOf(root).held?.kind, "release");
      assert.equal(run(root, "accept", "sfwmd").status, 0);
      const accepted = run(root, "run");
      assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
      assert.match(accepted.stdout, /release check accepted/);
      assert.match(accepted.stdout, /- sfwmd: applied/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks a release before the first listed year even after reconciliation clears the mark", async () => {
    const root = await store({ flat: true });
    const plan = join(root, "plan.json");
    const outcomes = join(root, "outcome");
    try {
      assert.equal(run(root, "plan", "--out", plan).status, 0);
      const applied = run(
        root,
        "apply",
        "sfwmd",
        "--plan",
        plan,
        "--out",
        join(outcomes, "sfwmd.json"),
      );
      assert.equal(applied.status, 0, applied.stderr);
      spawnSync(process.execPath, ["scripts/ingest.ts", "publish"], {
        env: { ...process.env, STILLWELL_STORE: root },
      });
      // A short listing missed the earlier file, which is still there.
      await writeObservations(
        seriesPath(root, "levels", "sfwmd", TPTS, 2023),
        year(2023),
        "NGVD29",
      );
      await writeYears(root, "sfwmd", [{ id: "sfwmd/TPTS", epoch: 1, year: 2023 }]);
      const verified = run(root, "verify", "--plan", plan, "--outcomes", outcomes);
      assert.equal(verified.status, 1, verified.stdout + verified.stderr);
      assert.match(verified.stdout, /release check: .*2000-02-01/);
      assert.equal(recordOf(root).held?.kind, "release");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("hands an open end from the plan to the apply and verify jobs, and leaves an unfinished job unverified", async () => {
    const root = await store({ openEnd: true });
    const plan = join(root, "plan.json");
    const outcomes = join(root, "outcome");
    try {
      assert.equal(run(root, "plan", "--out", plan).status, 0);
      // With no outcome, as from a job cancelled or a download that failed, nothing moves and nothing is held.
      const missing = run(root, "verify", "--plan", plan, "--outcomes", join(root, "none"));
      assert.equal(missing.status, 1);
      assert.match(missing.stdout, /- sfwmd: not verified, its apply job left no outcome/);
      assert.equal(recordOf(root).held, null);
      assert.ok(recordOf(root).pending.some((s) => s.retired));
      // A plan made before a refresh listed the station: apply works its stations out again.
      const stale = JSON.parse(readFileSync(plan, "utf8"));
      for (const s of stale.sources) if (s.source === "sfwmd") s.reach[0].id = "sfwmd/gone";
      writeFileSync(plan, JSON.stringify(stale));
      const applied = run(
        root,
        "apply",
        "sfwmd",
        "--plan",
        plan,
        "--out",
        join(outcomes, "sfwmd.json"),
      );
      assert.equal(applied.status, 0, applied.stderr);
      // Every value released from February 2000 on counts inside the old open-ended span.
      assert.match(applied.stdout, /0 station-years change outside them/);
      assert.deepEqual(
        recordOf(root).pending.map((spec) => spec.id),
        ["sfwmd-tpts-2001-offset", "sfwmd-zz-retired"],
      );
      spawnSync(process.execPath, ["scripts/ingest.ts", "publish"], {
        env: { ...process.env, STILLWELL_STORE: root },
      });
      const verified = run(root, "verify", "--plan", plan, "--outcomes", outcomes);
      assert.equal(verified.status, 0, verified.stdout + verified.stderr);
      assert.match(verified.stdout, /- sfwmd: applied/);
      assert.deepEqual(recordOf(root).pending, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("verifies a change to errata text alone, with no outcomes, from the published files", async () => {
    const root = await store();
    const plan = join(root, "plan.json");
    try {
      assert.equal(run(root, "run").status, 0);
      // The record as before a change to the text of the source's errata.
      writeFileSync(
        appliedPath(root, "sfwmd"),
        JSON.stringify({ ...recordOf(root), published: "older" }),
      );
      const planned = run(root, "plan", "--out", plan);
      assert.match(planned.stdout, /- sfwmd: errata text only; 0 stations to requalify/);
      assert.match(planned.stdout, /^sources=\[\]$/m);
      const verified = run(root, "verify", "--plan", plan, "--outcomes", join(root, "none"));
      assert.equal(verified.status, 0, verified.stdout + verified.stderr);
      assert.match(verified.stdout, /- sfwmd: applied/);
      assert.notEqual(recordOf(root).published, "older");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("records a retirement before reading a broken list, since a backfill can still clear flags", async () => {
    const root = await store();
    try {
      writeFileSync(stationListPath(root, "sfwmd"), "bad parquet");
      const plan = run(root, "plan");
      assert.match(plan.stdout, /sfwmd: not planned/);
      assert.ok(recordOf(root).pending.some((s) => s.id === "sfwmd-zz-retired" && s.retired));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("waits for a migration that starts after the plan, and refuses a baseline while one isn't done", async () => {
    const root = await store();
    const plan = join(root, "plan.json");
    try {
      const original = recordOf(root);
      assert.equal(run(root, "plan", "--out", plan).status, 0);
      const record = JSON.parse(readFileSync(migrationsPath(root), "utf8"));
      record.migrations.push({
        id: "20991231-elsewhere",
        step: 0,
        state: "failed",
        error: "x",
        updated: "",
        touches: ["sfwmd"],
      });
      writeFileSync(migrationsPath(root), JSON.stringify(record));
      const out = join(root, "outcome", "sfwmd.json");
      assert.equal(run(root, "apply", "sfwmd", "--plan", plan, "--out", out).status, 0);
      assert.match(readFileSync(out, "utf8"), /"status":"waiting"/);
      // The migration was already running before a fresh plan.
      writeFileSync(appliedPath(root, "sfwmd"), JSON.stringify(original));
      assert.match(run(root, "plan").stdout, /sfwmd: waits for migration/);
      // Its backfill can clear a retired flag and set a new one. If both
      // changes revert before the migration finishes, restore both spans.
      const pending = recordOf(root).pending;
      assert.deepEqual(
        workOf(original.errata, pending, original.errata).map((w) => w.id),
        ["sfwmd-tpts-2001-offset", "sfwmd-zz-retired"],
      );
      assert.ok(pending.some((s) => s.id === "sfwmd-zz-retired" && s.retired));
      assert.match(run(root, "plan").stdout, /sfwmd: waits for migration/);
      assert.deepEqual(recordOf(root).pending, pending);
      rmSync(appliedBaselinePath(root));
      const baseline = run(root, "baseline");
      assert.notEqual(baseline.status, 0);
      assert.match(baseline.stderr, /migrations aren't done: 20991231-elsewhere/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does nothing without a baseline, and says so", () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-apply-"));
    try {
      const found = run(root, "plan");
      assert.equal(found.status, 0, found.stderr);
      assert.match(
        found.stdout,
        /No baseline at .*\.state\/applied-baseline\.json, so no errata are applied/,
      );
      assert.match(found.stdout, /^sources=\[\]$/m);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
