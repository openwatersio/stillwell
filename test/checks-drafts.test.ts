import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkRows, recipient, type CheckRow } from "../src/checks.ts";
import { checksDrafts, draftsSummary, monthOf, type Agency } from "../src/checks-drafts.ts";
import type { DatumReport } from "../src/datums.ts";
import type { DataMatch } from "../src/matches.ts";
import type { LinkReport } from "../src/same-as.ts";
import type { Station } from "../src/schema.ts";
import { readChecks, writeChecks } from "../src/store/parquet.ts";

const station = (id: string, fields: Partial<Station> & { contributor?: string } = {}) =>
  ({
    id,
    source: id.slice(0, id.indexOf("/")),
    source_id: id.slice(id.indexOf("/") + 1),
    name: `Name of ${id}`,
    lat: 40.5,
    lon: -70.25,
    same_as: [],
    errata: [],
    ...fields,
  }) as unknown as Station;

const STATIONS = new Map(
  [
    // GESLA's copy of a CO-OPS gauge, linked by the ID GESLA gives.
    station("gesla/copy-1-usa-noaa", { same_as: ["coops/1"], errata: ["gesla-known"] }),
    station("coops/1", { same_as: ["gesla/copy-1-usa-noaa"] }),
    // A USACE relay of a USGS gauge, linked, and a USGS gauge nearby, not linked.
    station("usace/relay", { same_as: ["usgs/2"] }),
    station("usgs/2", { same_as: ["usace/relay"] }),
    station("usgs/3"),
    // Two originators linked by ID: neither is a copy.
    station("bsh/4", { same_as: ["pegelonline/4"] }),
    station("pegelonline/4", { same_as: ["bsh/4"] }),
    // UHSLC's copy of a JODC gauge, by its contributor.
    station("uhslc/5", { same_as: ["jodc/5"], contributor: "Japan Oceanographic Data Center" }),
    station("jodc/5", { same_as: ["uhslc/5"] }),
    station("coops/far", { lat: 41.5 }),
  ].map((s) => [s.id, s]),
);
const lookup = (id: string) => STATIONS.get(id);

const AGENCIES: Record<string, Agency> = {
  gesla: { name: "GESLA", contact: { email: "gesla@example.org" } },
  usace: { name: "USACE", contact: { email: "usace@example.org" } },
  uhslc: { name: "UHSLC", contact: { url: "https://example.org/uhslc" } },
  coops: { name: "CO-OPS", contact: { email: "coops@example.org" } },
  nocontact: { name: "Nobody", contact: {} },
};
const agency = (source: string) => AGENCIES[source];

const match = (a: string, b: string, fields: Partial<DataMatch> = {}): DataMatch => ({
  a,
  b,
  since: "2023-01-01T00:00:00Z",
  until: "2026-01-01T00:00:00Z",
  months: 24,
  hours: 17000,
  rms_m: 0.08,
  lag_h: 0,
  lag_rms_m: 0.08,
  ...fields,
});

const LINKS: LinkReport = {
  pairs: {},
  dropped: [
    { from: "gesla/copy-1-usa-noaa", to: "coops/far", reason: "111 km apart", km: 111.2 },
    { from: "gesla/copy-1-usa-noaa", to: "coops/gone", reason: "no such station" },
    { from: "coops/1", to: "coops/1", reason: "PREFER names no such station" },
  ],
  skipped: [{ a: "coops/1", b: "usgs/3", how: "near", reason: "would join coops and usgs" }],
  wide: [["coops/1", "gesla/copy-1-usa-noaa"]],
  disagree: [
    { ...match("coops/1", "gesla/copy-1-usa-noaa"), how: "id" },
    { ...match("bsh/4", "pegelonline/4"), how: "id" },
    { ...match("jodc/5", "uhslc/5", { rms_m: 0.09 }), how: "id" },
    { ...match("usace/relay", "usgs/2"), how: "near" },
  ],
  shifted: [
    match("usace/relay", "usgs/2", { rms_m: 0.02, lag_h: -1, lag_rms_m: 0.004 }),
    match("usace/relay", "usgs/3", { rms_m: 0.02, lag_h: 1, lag_rms_m: 0.006 }),
  ],
};
const DATUMS: DatumReport = {
  joined: 0,
  fromTide: 0,
  computed: 0,
  far: [
    { station: "gesla/copy-1-usa-noaa", record: "ticon/copy-1-usa-noaa", km: 25.04 },
    { station: "coops/1", record: "noaa/1", km: NaN },
  ],
  disagree: [{ station: "coops/1", datum: "MSL", source_m: 1.2, record: "noaa/1", record_m: 1.31 }],
};
const HELD = new Set(["gesla", "coops", "usace", "usgs", "bsh", "pegelonline", "uhslc", "jodc"]);
const ROWS = checkRows(LINKS, DATUMS, HELD).rows;
const to = (row: CheckRow) => {
  const r = recipient(row, lookup);
  return "none" in r ? null : r.about;
};
const find = (finding: string, station: string, other: string | null = null) =>
  ROWS.find((r) => r.finding === finding && r.station === station && r.other === other)!;

describe("recipient", () => {
  it("reports an ID that names a listed gauge too far away to the source that gives it", () => {
    assert.equal(
      to(find("link_dropped", "gesla/copy-1-usa-noaa", "coops/far")),
      "gesla/copy-1-usa-noaa",
    );
  });

  it("reports no ID naming a station no list has, and no decision of the store's", () => {
    assert.equal(to(find("link_dropped", "gesla/copy-1-usa-noaa", "coops/gone")), null);
    assert.equal(to(find("link_dropped", "coops/1")), null);
  });

  it("reports none of the store's own rules or groups", () => {
    assert.equal(to(find("link_skipped", "coops/1", "usgs/3")), null);
    assert.equal(to(find("group_wide", "coops/1")), null);
  });

  it("reports levels that differ to the copy's source, for a link by ID only", () => {
    assert.equal(
      to(find("levels_differ", "coops/1", "gesla/copy-1-usa-noaa")),
      "gesla/copy-1-usa-noaa",
    );
    // By contributor: UHSLC's record of another agency's gauge is the copy.
    assert.equal(to(find("levels_differ", "jodc/5", "uhslc/5")), "uhslc/5");
    // Two originators, and a link the store inferred.
    assert.equal(to(find("levels_differ", "bsh/4", "pegelonline/4")), null);
    assert.equal(to(find("levels_differ", "usace/relay", "usgs/2")), null);
  });

  it("reports a clock shift to the copy's source, only where the store links the two", () => {
    assert.equal(to(find("levels_shifted", "usace/relay", "usgs/2")), "usace/relay");
    assert.equal(to(find("levels_shifted", "usace/relay", "usgs/3")), null);
  });

  it("reports a position or offset to the station's source, unless there's no distance", () => {
    assert.equal(to(find("datum_join_far", "gesla/copy-1-usa-noaa")), "gesla/copy-1-usa-noaa");
    // No position on one side: no distance.
    assert.equal(to(find("datum_join_far", "coops/1")), null);
    assert.equal(to(find("datums_differ", "coops/1")), "coops/1");
  });

  it("says why for every finding no agency hears of", () => {
    for (const row of ROWS) {
      const r = recipient(row, lookup);
      if ("none" in r) assert.ok(r.none.length > 10, row.detail);
    }
  });
});

describe("checksDrafts", () => {
  const result = checksDrafts(ROWS, lookup, agency, "December 2026");

  it("writes one draft per source with findings, grouped by kind in the order of FINDINGS", () => {
    assert.deepEqual(
      result.drafts.map((d) => [d.source, Object.fromEntries(d.counts)]),
      [
        ["coops", { datums_differ: 1 }],
        ["gesla", { link_dropped: 1, levels_differ: 1, datum_join_far: 1 }],
        ["uhslc", { levels_differ: 1 }],
        ["usace", { levels_shifted: 1 }],
      ],
    );
    const gesla = result.drafts.find((d) => d.source === "gesla")!.text;
    assert.ok(gesla.startsWith("## GESLA\n\nTo: gesla@example.org\n"));
    assert.match(gesla, /published in December 2026/);
    const headings = [...gesla.matchAll(/^### (.*)$/gm)].map((m) => m[1]);
    assert.deepEqual(headings, [
      "IDs that name a gauge far away",
      "Copies whose levels differ from the original",
      "Positions far from another record of the station",
    ]);
    assert.match(
      gesla,
      /carries the ID of `coops\/far` \(Name of coops\/far, 41\.5000°N 70\.2500°W\), 111\.2 km away\./,
    );
    assert.match(
      gesla,
      /differ by 8\.0 cm RMS in the median month, over the 24 months both hold, 17,000 shared hours\./,
    );
    assert.match(gesla, /already records erratum `gesla-known` for this record\./);
  });

  it("gives the evidence of a clock shift and an offset", () => {
    const usace = result.drafts.find((d) => d.source === "usace")!.text;
    // `lag_h` −1 moves usgs/2's times an hour earlier, so the relay's an hour later.
    assert.match(
      usace,
      /by 2\.0 cm RMS in the median month at the same hours, and by 0\.4 cm once its times are moved 1 h later/,
    );
    const coops = result.drafts.find((d) => d.source === "coops")!.text;
    assert.match(coops, /1\.200 m to MSL in your data, 1\.310 m in the record `noaa\/1`/);
  });

  it("counts what it leaves out, by finding and reason", () => {
    const left = Object.fromEntries(
      [...Map.groupBy(result.left, (l) => l.finding)].map(([f, ls]) => [
        f,
        ls.reduce((n, l) => n + l.count, 0),
      ]),
    );
    assert.deepEqual(left, {
      link_dropped: 2,
      link_skipped: 1,
      group_wide: 1,
      levels_differ: 2,
      levels_shifted: 1,
      datum_join_far: 1,
    });
    const total = result.drafts.reduce(
      (n, d) => n + [...d.counts.values()].reduce((a, b) => a + b, 0),
      0,
    );
    assert.equal(total + result.left.reduce((n, l) => n + l.count, 0), ROWS.length);
  });

  it("writes no draft for a source with no contact, and says so", () => {
    const none = checksDrafts(
      ROWS,
      lookup,
      (s) => (s === "gesla" ? AGENCIES.nocontact : agency(s)),
      "December 2026",
    );
    assert.ok(!none.drafts.some((d) => d.source === "gesla"));
    assert.deepEqual(none.noContact, [{ source: "gesla", count: 3 }]);
    const unknown = checksDrafts(
      ROWS,
      lookup,
      (s) => (s === "uhslc" ? undefined : agency(s)),
      "December 2026",
    );
    assert.deepEqual(unknown.noContact, [{ source: "uhslc", count: 1 }]);
    assert.match(
      draftsSummary(none, ROWS.length),
      /`gesla`: 3 findings, and no draft, since the source declares no contact\./,
    );
  });

  it("writes nothing for an empty file", () => {
    const empty = checksDrafts([], lookup, agency, "December 2026");
    assert.deepEqual(empty.drafts, []);
    assert.deepEqual(empty.left, []);
    assert.deepEqual(empty.noContact, []);
    assert.equal(
      draftsSummary(empty, 0),
      "# Drafts to agencies\n\nFrom `checks.parquet` as published in December 2026: 0 findings, 0 of them in 0 drafts.\n",
    );
  });

  it("gives the same bytes for the same findings in any order", () => {
    const again = checksDrafts([...ROWS].reverse(), lookup, agency, "December 2026");
    assert.deepEqual(
      again.drafts.map((d) => d.text),
      result.drafts.map((d) => d.text),
    );
    assert.equal(draftsSummary(again, ROWS.length), draftsSummary(result, ROWS.length));
  });

  it("names the month in UTC", () => {
    assert.equal(monthOf(Date.parse("2026-12-31T23:30:00-05:00")), "January 2027");
    assert.equal(monthOf(Date.parse("2026-12-02T03:00:00Z")), "December 2026");
  });
});

describe("readChecks", () => {
  it("reads back what publish writes, and fails where there's no file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "checks-drafts-"));
    try {
      await assert.rejects(readChecks(join(dir, "checks.parquet")), /no .*checks\.parquet/);
      await writeChecks(join(dir, "checks.parquet"), ROWS);
      const back = await readChecks(join(dir, "checks.parquet"));
      const key = (r: CheckRow) => JSON.stringify(Object.entries(r).sort());
      assert.deepEqual(back.map(key).sort(), ROWS.map(key).sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
