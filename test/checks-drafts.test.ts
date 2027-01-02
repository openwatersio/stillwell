import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, utimes, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkRows, recipient, type CheckRow, type Stations } from "../src/checks.ts";
import { findingId } from "../src/checks-history.ts";
import {
  checksDrafts,
  draftsSummary,
  monthOf,
  readingShift,
  shift,
  type Agency,
} from "../src/checks-drafts.ts";
import type { DatumReport } from "../src/datums.ts";
import { AGAINST_HOURS, againstHours, type DataMatch } from "../src/matches.ts";
import publishIdMigration from "../src/migrations/20270102-publish-id.ts";
import type { LinkReport } from "../src/same-as.ts";
import type { Station, StoredStation } from "../src/schema.ts";
import { sources } from "../src/sources/index.ts";
import {
  PUBLISH_ID,
  readChecks,
  readOnePublish,
  writeChecks,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import { checksPath, stationListPath, stationsPath } from "../src/store/paths.ts";

type Fields = Partial<Station> & { contributor?: string; originator?: string };

const station = (id: string, fields: Fields = {}) =>
  ({
    id,
    source: id.slice(0, id.indexOf("/")),
    source_id: id.slice(id.indexOf("/") + 1),
    name: `Name of ${id}`,
    lat: 40.5,
    lon: -70.25,
    same_as: [],
    errata: [],
    attribution: `Credit for ${id.slice(0, id.indexOf("/"))}`,
    ...fields,
  }) as unknown as Station;

/** Each station as its source's list has it, with the adapter's own `same_as`. */
const LISTED = [
  // GESLA's copy of a CO-OPS gauge, which GESLA's site code names, and one whose code names a gauge far away.
  station("gesla/copy-1-usa-noaa", {
    contributor: "NOAA",
    same_as: ["coops/1"],
    errata: ["gesla-known"],
  }),
  station("gesla/away-far-usa-noaa", { contributor: "NOAA", same_as: ["coops/far"] }),
  station("coops/1"),
  station("coops/far", { lat: 41.5 }),
  // GESLA's CMEMS record, which the store matches to CMEMS's platform by file name.
  station("gesla/kihnu-kih-est-cmems", { contributor: "CMEMS" }),
  station("cmems/Kihnu", { lat: 40.6 }),
  // GESLA's TTW record, which the store matches to LINZ's gauge by the code in its file name.
  station("gesla/devonport-auct-nzl-ttw", { contributor: "TTW" }),
  station("linz/AUCT", { lat: 40.7 }),
  // GESLA's ISPRA record, whose link the store reads from the file name.
  station("gesla/porto-por-ita-ispra", { contributor: "ISPRA", same_as: ["ispra/porto"] }),
  station("ispra/porto"),
  // A USACE relay of a USGS gauge, and a USGS gauge nearby.
  station("usace/relay"),
  station("usgs/2"),
  station("usgs/3"),
  // Two originators linked by ID: neither is a copy.
  station("bsh/4", { same_as: ["pegelonline/4"] }),
  station("pegelonline/4"),
  // UHSLC's copy of a JODC gauge, by its contributor and the originator's number.
  station("uhslc/005", {
    contributor: "Japan Oceanographic Data Center",
    originator: "HD05",
    same_as: ["jodc/HD05"],
  }),
  station("jodc/HD05"),
  // A station published where POSITIONS moves it.
  station("gesla/sciacca-sci-ita-ispra", { contributor: "ISPRA", lat: 37.50454, lon: 13.07646 }),
];
/** As `stations.parquet` has them: each group's `same_as`, and a credit for offsets no draft quotes. */
const GROUPS = [
  ["gesla/copy-1-usa-noaa", "coops/1"],
  ["usace/relay", "usgs/2"],
  ["bsh/4", "pegelonline/4"],
  ["uhslc/005", "jodc/HD05"],
  ["gesla/porto-por-ita-ispra", "ispra/porto"],
];
const PUBLISHED = new Map(
  LISTED.map((s) => {
    const group = GROUPS.find((g) => g.includes(s.id)) ?? [];
    const { contributor: _, originator: __, ...fields } = s as Station & Record<string, unknown>;
    return [
      s.id,
      {
        ...fields,
        same_as: group.filter((id) => id !== s.id),
        datums_attribution: s.id === "coops/1" ? ["Credit for noaa/1's datums"] : [],
      } as unknown as Station,
    ];
  }),
);
const BY_ID = new Map(LISTED.map((s) => [s.id, s]));
const STATIONS: Stations = {
  station(id) {
    const s = PUBLISHED.get(id);
    if (!s) throw new Error(`no ${id}`);
    return { ...BY_ID.get(id), ...s } as Station;
  },
  inRecord: (id, other) =>
    sources[BY_ID.get(id)!.source]?.linkInRecord?.(BY_ID.get(id)!, other) ?? false,
};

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
const lagged = { rms_m: 0.02, lag_rms_m: 0.004 };

const LINKS: LinkReport = {
  pairs: {},
  dropped: [
    { from: "gesla/away-far-usa-noaa", to: "coops/far", reason: "111 km apart", km: 111.2 },
    { from: "gesla/kihnu-kih-est-cmems", to: "cmems/Kihnu", reason: "11 km apart", km: 11.1 },
    { from: "gesla/sciacca-sci-ita-ispra", to: "ispra/porto", reason: "31 km apart", km: 31.5 },
    { from: "gesla/copy-1-usa-noaa", to: "coops/gone", reason: "no such station" },
    { from: "coops/1", to: "coops/1", reason: "PREFER names no such station" },
  ],
  skipped: [{ a: "coops/1", b: "usgs/3", how: "near", reason: "would join coops and usgs" }],
  wide: [["coops/1", "gesla/copy-1-usa-noaa"]],
  disagree: [
    { ...match("coops/1", "gesla/copy-1-usa-noaa"), how: "id" },
    { ...match("bsh/4", "pegelonline/4"), how: "id" },
    { ...match("jodc/HD05", "uhslc/005", { rms_m: 0.09 }), how: "id" },
    { ...match("gesla/porto-por-ita-ispra", "ispra/porto"), how: "id" },
    { ...match("usace/relay", "usgs/2"), how: "near" },
  ],
  shifted: [
    { ...match("usace/relay", "usgs/2", { ...lagged, lag_h: -1 }), how: "near" },
    { ...match("usace/relay", "usgs/3", { ...lagged, lag_h: 1 }), how: null },
    { ...match("bsh/4", "usace/relay", { ...lagged, lag_h: 1 }), how: "group" },
    // The copy is `b`: its times move by `lag_h`.
    { ...match("coops/1", "gesla/copy-1-usa-noaa", { ...lagged, lag_h: 2 }), how: "id" },
  ],
  far: [],
};
const DATUMS: DatumReport = {
  joined: 0,
  fromFit: 0,
  unused: {},
  apart: [],
  computed: 0,
  far: [
    { station: "gesla/copy-1-usa-noaa", record: "ticon/copy-1-usa-noaa", km: 25.04 },
    { station: "gesla/sciacca-sci-ita-ispra", record: "ticon/sciacca-sci-ita-ispra", km: 31.5 },
    { station: "coops/1", record: "noaa/1", km: NaN },
  ],
  above: [],
};
const HELD = new Set(LISTED.map((s) => s.source));
const ROWS = checkRows(LINKS, DATUMS, HELD).rows;
const reason = (row: CheckRow) => {
  const r = recipient(row, STATIONS);
  return "none" in r ? r.none : null;
};
const to = (row: CheckRow) => {
  const r = recipient(row, STATIONS);
  return "none" in r ? null : r.about;
};
const find = (finding: string, station: string, other: string | null = null) => {
  const row = ROWS.find((r) => r.finding === finding && r.station === station && r.other === other);
  assert.ok(row, `${finding} ${station} ${other}`);
  return row;
};

describe("recipient", () => {
  it("reports an ID the source's own record holds, naming a listed gauge too far away, to that source", () => {
    assert.equal(
      to(find("link_dropped", "gesla/away-far-usa-noaa", "coops/far")),
      "gesla/away-far-usa-noaa",
    );
  });

  it("reports no ID the store matched itself, none naming a station no list has, and no decision", () => {
    assert.match(
      reason(find("link_dropped", "gesla/kihnu-kih-est-cmems", "cmems/Kihnu"))!,
      /store's/,
    );
    // `geslaLinz` matches a TTW record's file name to LINZ's gauge code, which GESLA's record doesn't hold.
    const linz = {
      ...find("link_dropped", "gesla/kihnu-kih-est-cmems", "cmems/Kihnu"),
      station: "gesla/devonport-auct-nzl-ttw",
      other: "linz/AUCT",
    };
    assert.match(reason(linz)!, /store's/);
    assert.equal(to(find("link_dropped", "gesla/copy-1-usa-noaa", "coops/gone")), null);
    assert.equal(to(find("link_dropped", "coops/1")), null);
  });

  it("reports no position POSITIONS moves", () => {
    assert.match(
      reason(find("link_dropped", "gesla/sciacca-sci-ita-ispra", "ispra/porto"))!,
      /POSITIONS/,
    );
  });

  it("reads the position of a station its source has moved since POSITIONS named it as the source's", () => {
    // The entry isn't applied, so the published position is the source's own, and the next rule decides.
    const stale: Stations = {
      ...STATIONS,
      station: (id) =>
        id === "gesla/sciacca-sci-ita-ispra"
          ? ({ ...STATIONS.station(id), lat: 38.2, lon: 13.3 } as Station)
          : STATIONS.station(id),
    };
    const dropped = recipient(
      find("link_dropped", "gesla/sciacca-sci-ita-ispra", "ispra/porto"),
      stale,
    );
    assert.ok("none" in dropped);
    assert.match(dropped.none, /store's, not one the source's own record holds/);
  });

  it("reports none of the store's own rules or groups", () => {
    assert.equal(to(find("link_skipped", "coops/1", "usgs/3")), null);
    assert.equal(to(find("group_wide", "coops/1")), null);
  });

  it("reports levels that differ to the copy's source, only for a link by the ID the copy's record holds", () => {
    assert.equal(
      to(find("levels_differ", "coops/1", "gesla/copy-1-usa-noaa")),
      "gesla/copy-1-usa-noaa",
    );
    // By contributor: UHSLC's record of another agency's gauge is the copy.
    assert.equal(to(find("levels_differ", "jodc/HD05", "uhslc/005")), "uhslc/005");
    assert.match(
      reason(find("levels_differ", "bsh/4", "pegelonline/4"))!,
      /Both stations are copies, or neither/,
    );
    assert.match(
      reason(find("levels_differ", "gesla/porto-por-ita-ispra", "ispra/porto"))!,
      /copy's own record/,
    );
    assert.match(reason(find("levels_differ", "usace/relay", "usgs/2"))!, /inferred or decided/);
  });

  it("reports a clock shift to the copy's source, only over a direct link of the copy's or a relay's", () => {
    assert.equal(to(find("levels_shifted", "usace/relay", "usgs/2")), "usace/relay");
    assert.equal(
      to(find("levels_shifted", "coops/1", "gesla/copy-1-usa-noaa")),
      "gesla/copy-1-usa-noaa",
    );
    assert.match(reason(find("levels_shifted", "usace/relay", "usgs/3"))!, /directly/);
    assert.match(reason(find("levels_shifted", "bsh/4", "usace/relay"))!, /directly/);
  });

  it("reports no position that differs from slackwater-database's record", () => {
    const rows = ROWS.filter((r) => r.finding === "datum_join_far");
    assert.equal(rows.length, 3);
    for (const row of rows)
      assert.equal(
        reason(row),
        "The other record is a derived database's, which may itself be what's wrong.",
        `${row.finding} ${row.station}`,
      );
    assert.deepEqual(checksDrafts(rows, STATIONS, agency, "December 2026").drafts, []);
  });

  it("reports nothing the store's own fits say or refuse", () => {
    const empty = { ...LINKS, dropped: [], skipped: [], wide: [], disagree: [], shifted: [] };
    const above = {
      station: "coops/1",
      datum: "CD",
      above_m: 0.9,
      offset_m: -2,
      lat_m: -1.1,
      rms_m: 0.05,
      source: "computed" as const,
    };
    const { rows } = checkRows(empty, { ...DATUMS, far: [], above: [above] }, HELD, () => false, {
      gaps: [
        {
          station: "coops/1",
          datum: "MSL",
          offset_m: 1.2,
          fit_offset_m: 1.31,
          offset_source: "source",
          held_out_rms_m: 0.004,
        },
      ],
    });
    assert.deepEqual(
      rows.map((r) => [r.finding, reason(r)]),
      [
        [
          "chart_datum_above_lat",
          "The LAT it stands above is the store's own fit, which may itself be what's wrong.",
        ],
        [
          "datum_differs_from_fit",
          "The other offset is the store's own fit, which may itself be what's wrong.",
        ],
      ],
    );
    assert.deepEqual(checksDrafts(rows, STATIONS, agency, "December 2026").drafts, []);
  });
});

describe("levels outside the span", () => {
  it("reports neither the levels a source sent outside the span nor an inventory the store couldn't read", () => {
    const empty = { ...LINKS, dropped: [], skipped: [], wide: [], disagree: [], shifted: [] };
    const { rows } = checkRows(
      empty,
      { ...DATUMS, far: [] },
      HELD,
      () => false,
      { gaps: [] },
      {
        spans: new Map([["coops/1", { below: 3, above: 0, years: [2005] }]]),
        unread: new Map([["usgs", ["usgs/2", "usgs/3"]]]),
      },
    );
    assert.deepEqual(
      rows.map((r) => [r.finding, reason(r)]),
      [
        [
          "out_of_span",
          "The levels are the agency's own placeholders, which the store leaves out; they contradict nothing it publishes.",
        ],
        [
          "inventory_unread",
          "The store couldn't read its own inventory; it says nothing of the agency's data.",
        ],
      ],
    );
    assert.deepEqual(checksDrafts(rows, STATIONS, agency, "December 2026").drafts, []);
  });
});

describe("linkInRecord", () => {
  const holds = (s: Station, id: string) => sources[s.source]!.linkInRecord?.(s, id) ?? false;

  it("counts an ID from GESLA's site code, but not one from a file name or the store's choice", () => {
    assert.ok(holds(BY_ID.get("gesla/copy-1-usa-noaa")!, "coops/1"));
    assert.ok(!holds(BY_ID.get("gesla/copy-1-usa-noaa")!, "coops/2"));
    assert.ok(!holds(BY_ID.get("gesla/porto-por-ita-ispra")!, "ispra/porto"));
    const rq = station("gesla/x-001a-usa-uhslc_rq", {
      contributor: "UHSLC_RQ",
      same_as: ["gesla/x-001-usa-uhslc_fd"],
    });
    assert.ok(!holds(rq, "gesla/x-001-usa-uhslc_fd"));
  });

  it("counts no ID the GESLA adapter builds from the site code", () => {
    const usgs = station("gesla/site-1234567-usa-usgs", {
      contributor: "USGS",
      same_as: ["usgs/01234567"],
    });
    assert.ok(!holds(usgs, "usgs/01234567"));
    const whole = station("gesla/site-12345678-usa-usgs", {
      contributor: "USGS",
      same_as: ["usgs/12345678"],
    });
    assert.ok(holds(whole, "usgs/12345678"));
    const crms = station("gesla/site-crms0001-usa-crms", {
      contributor: "CRMS",
      same_as: ["crms/CRMS0001-H01"],
    });
    assert.ok(!holds(crms, "crms/CRMS0001-H01"));
    const bodc = station("gesla/site-ABE-gbr-bodc", { contributor: "BODC", same_as: ["bodc/abe"] });
    assert.ok(holds(bodc, "bodc/abe"));
  });

  it("counts UHSLC's originator number and BSH's PEGELONLINE gauge", () => {
    assert.ok(holds(BY_ID.get("uhslc/005")!, "jodc/HD05"));
    assert.ok(!holds(station("uhslc/005b", { same_as: ["uhslc/005"] }), "uhslc/005"));
    assert.ok(holds(BY_ID.get("bsh/4")!, "pegelonline/4"));
  });

  it("counts nothing for an adapter whose links come from its own tables", () => {
    for (const id of ["bom", "cco", "crms", "ea", "rws", "usgs"])
      assert.equal(sources[id]!.linkInRecord, undefined, id);
  });
});

describe("shift", () => {
  it("moves `b`'s times by `lag_h` and `a`'s the other way", () => {
    const row = find("levels_shifted", "coops/1", "gesla/copy-1-usa-noaa");
    assert.equal(shift(row, "gesla/copy-1-usa-noaa"), "2 h later");
    assert.equal(shift(row, "coops/1"), "2 h earlier");
  });
});

describe("readingShift", () => {
  const base = find("levels_shifted", "usace/relay", "usgs/2");
  // A relay 105 minutes early at :00 and 120 at :30, by its readings.
  const row: CheckRow = {
    ...base,
    reading_months: 30,
    reading_confirmed: 24,
    reading_lags: [
      { slot_min: 0, lag_min: -105 },
      { slot_min: 30, lag_min: -120 },
    ],
    reading_slots_of: "usace/relay",
    reading_share: 0.99,
    reading_share_zero: 0.25,
  };

  it("moves each slot of `a`'s hour by its lag, and `b`'s readings the other way, at their own minutes", () => {
    assert.equal(
      readingShift(row, "usace/relay"),
      "105 min later for its readings at :00 and 120 min later for those at :30",
    );
    assert.equal(
      readingShift(row, "usgs/2"),
      "105 min earlier for the readings `usace/relay` stamps at :00 and 120 min earlier for those it stamps at :30",
    );
    assert.equal(
      readingShift({ ...row, reading_lags: [{ slot_min: 0, lag_min: -60 }] }, "usace/relay"),
      "60 min later",
    );
    // Four slots that share one lag state it once.
    const quarters = [0, 15, 30, 45].map((slot_min) => ({ slot_min, lag_min: -60 }));
    assert.equal(readingShift({ ...row, reading_lags: quarters }, "usgs/2"), "60 min earlier");
  });

  it("says where the readings move a clock the other way from the hourly levels", () => {
    const flipped = {
      ...row,
      reading_lags: row.reading_lags!.map((l) => ({ ...l, lag_min: -Math.sign(base.lag_h!) * 45 })),
    };
    const text = (r: CheckRow) =>
      checksDrafts(
        ROWS.map((x) => (x === base ? r : x)),
        STATIONS,
        agency,
        "December 2026",
      ).drafts.find((d) => d.source === "usace")!.text;
    assert.ok(againstHours(flipped));
    assert.ok(text(flipped).includes(AGAINST_HOURS));
    const same = {
      ...flipped,
      reading_lags: [{ slot_min: 0, lag_min: Math.sign(base.lag_h!) * 45 }],
    };
    assert.ok(!againstHours(same));
    assert.ok(!text(same).includes(AGAINST_HOURS));
  });

  it("gives the lags a pair's readings confirm in its draft, and none where they don't", () => {
    const drafted = checksDrafts(
      ROWS.map((r) => (r === base ? row : r)),
      STATIONS,
      agency,
      "December 2026",
    );
    assert.match(
      drafted.drafts.find((d) => d.source === "usace")!.text,
      /Its readings equal the other's once moved 105 min later for its readings at :00 and 120 min later for those at :30: 99% of those compared in the median month of the 24 that show it, of 30 months measured, against 25% at the same times\./,
    );
    const unconfirmed = checksDrafts(
      ROWS.map((r) => (r === base ? { ...row, reading_confirmed: 5 } : r)),
      STATIONS,
      agency,
      "December 2026",
    );
    assert.doesNotMatch(
      unconfirmed.drafts.find((d) => d.source === "usace")!.text,
      /Its readings equal/,
    );
  });
});

describe("checksDrafts", () => {
  const result = checksDrafts(ROWS, STATIONS, agency, "December 2026");
  const text = (source: string) => result.drafts.find((d) => d.source === source)!.text;

  it("writes one draft per source with findings, grouped by kind in the order of FINDINGS", () => {
    assert.deepEqual(
      result.drafts.map((d) => [d.source, Object.fromEntries(d.counts)]),
      [
        ["gesla", { link_dropped: 1, levels_differ: 1, levels_shifted: 1 }],
        ["uhslc", { levels_differ: 1 }],
        ["usace", { levels_shifted: 1 }],
      ],
    );
    const gesla = text("gesla");
    assert.ok(gesla.startsWith("## GESLA\n\nTo: gesla@example.org\n"));
    assert.match(gesla, /published in December 2026/);
    assert.deepEqual(
      [...gesla.matchAll(/^### (.*)$/gm)].map((m) => m[1]),
      [
        "IDs that name a gauge far away",
        "Copies whose levels differ from the original",
        "Copies that agree with the original only at a shift of hours",
        "Credits",
      ],
    );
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

  it("gives the evidence of a clock shift, with the counts at the same hours", () => {
    assert.match(
      text("usace"),
      /by 2\.0 cm RMS in the median month at the same hours, and by 0\.4 cm once its times are moved 1 h later, over the 24 months and 17,000 hours both records hold at the same time\./,
    );
    assert.match(text("gesla"), /once its times are moved 2 h later/);
  });

  it("credits every station a draft quotes, and no offsets", () => {
    assert.ok(
      text("gesla").endsWith(
        "### Credits\n\nThe station data quoted above is credited as follows.\n\n- Credit for coops\n- Credit for gesla\n",
      ),
    );
    assert.ok(!result.drafts.some((d) => d.text.includes("noaa/1's datums")));
    assert.match(text("usace"), /- Credit for usace\n- Credit for usgs\n$/);
  });

  it("counts what it leaves out, by finding and reason", () => {
    const left = Object.fromEntries(
      [...Map.groupBy(result.left, (l) => l.finding)].map(([f, ls]) => [
        f,
        ls.reduce((n, l) => n + l.count, 0),
      ]),
    );
    assert.deepEqual(left, {
      link_dropped: 4,
      link_skipped: 1,
      group_wide: 1,
      levels_differ: 3,
      levels_shifted: 2,
      datum_join_far: 3,
    });
    assert.match(
      draftsSummary(result, ROWS.length),
      /: 19 findings, 5 written as bullets in 3 drafts and 14 left out\./,
    );
  });

  it("counts the bullets written, not the rows behind them", () => {
    const twice = checksDrafts(
      [...ROWS, find("levels_differ", "jodc/HD05", "uhslc/005")],
      STATIONS,
      agency,
      "December 2026",
    );
    assert.deepEqual(
      twice.drafts.find((d) => d.source === "uhslc")!.counts,
      new Map([["levels_differ", 1]]),
    );
  });

  it("writes no draft for a source with no contact, and says so", () => {
    const none = checksDrafts(
      ROWS,
      STATIONS,
      (s) => (s === "gesla" ? AGENCIES.nocontact : agency(s)),
      "December 2026",
    );
    assert.ok(!none.drafts.some((d) => d.source === "gesla"));
    assert.deepEqual(none.noContact, [{ source: "gesla", count: 3 }]);
    const unknown = checksDrafts(
      ROWS,
      STATIONS,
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
    const empty = checksDrafts([], STATIONS, agency, "December 2026");
    assert.deepEqual(empty.drafts, []);
    assert.deepEqual(empty.left, []);
    assert.deepEqual(empty.noContact, []);
    assert.equal(
      draftsSummary(empty, 0),
      "# Drafts to agencies\n\nFrom `checks.parquet` as published in December 2026: 0 findings, 0 written as bullets in 0 drafts and 0 left out.\n",
    );
  });

  it("gives the same bytes for the same findings in any order", () => {
    const again = checksDrafts([...ROWS].reverse(), STATIONS, agency, "December 2026");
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
      // With the times publish gives each row, which read back in ISO form, and a null for one without.
      const rows = ROWS.map((r, i) => ({
        ...r,
        finding_id: findingId(r),
        first_seen: i ? "2026-12-01T00:00:00.000Z" : null,
        returned: i === 1 ? "2026-12-05T06:30:00.000Z" : null,
        last_seen: "2026-12-06T00:00:00.000Z",
        offset_attribution: i === 2 ? ["Another Agency"] : null,
      }));
      await writeChecks(join(dir, "checks.parquet"), rows);
      const back = await readChecks(join(dir, "checks.parquet"));
      const key = (r: CheckRow) => JSON.stringify(Object.entries(r).sort());
      assert.deepEqual(back.map(key).sort(), rows.map(key).sort());
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/** The footer of a file the publish `id` wrote; one before publishes had an ID, for null. */
const from = (id: string | null): Record<string, string> =>
  id === null ? {} : { [PUBLISH_ID]: id };

describe("readOnePublish", () => {
  let dir: string;
  let paths: string[];
  const checks = (id: string | null) => writeChecks(paths[0]!, ROWS, from(id));
  const stations = (id: string | null) =>
    writeStations(paths[1]!, [...PUBLISHED.values()] as StoredStation[], from(id));
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "one-publish-"));
    paths = [checksPath(dir), stationsPath(dir)];
    await checks("one");
    await stations("one");
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("gives what was read from files of one publish", async () => {
    assert.equal(await readOnePublish(paths, async () => "read"), "read");
  });

  it("reads nothing from files without one ID", async () => {
    const read = () => assert.fail("read");
    await stations("two");
    await assert.rejects(readOnePublish(paths, read), /their publish IDs differ/);
    await stations(null);
    await assert.rejects(readOnePublish(paths, read), /: stations\.parquet has no publish ID/);
    await checks(null);
    await assert.rejects(
      readOnePublish(paths, read),
      /: checks\.parquet and stations\.parquet have no publish ID/,
    );
  });

  it("refuses what it read while another publish wrote either file, or both", async () => {
    await assert.rejects(
      readOnePublish(paths, () => checks("two")),
      /another publish wrote checks\.parquet while this was reading\. Run this again once that publish is done/,
    );
    await checks("one");
    await assert.rejects(
      readOnePublish(paths, () => stations("two")),
      /another publish wrote stations\.parquet while/,
    );
    await stations("one");
    // The two are a pair again by the end, but the rows read before the second write aren't of it.
    await assert.rejects(
      readOnePublish(paths, async () => {
        await checks("two");
        await stations("two");
      }),
      /another publish wrote checks\.parquet and stations\.parquet while/,
    );
  });
});

describe("the publish ID's migration", () => {
  it("passes files of one publish only", async () => {
    const dir = await mkdtemp(join(tmpdir(), "publish-id-"));
    try {
      const step = publishIdMigration.steps.at(-1)!;
      assert.ok(step.verify);
      const { verify } = step;
      const write = async (checks: string | null, stations: string | null) => {
        await writeChecks(checksPath(dir), ROWS, from(checks));
        await writeStations(
          stationsPath(dir),
          [...PUBLISHED.values()] as StoredStation[],
          from(stations),
        );
      };
      await write("one", "one");
      await verify(dir);
      await write("one", "two");
      await assert.rejects(async () => verify(dir), /publish ID one and stations\.parquet two/);
      await write(null, null);
      await assert.rejects(async () => verify(dir), /ID none and stations\.parquet none/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("scripts/checks-drafts.ts", () => {
  let store: string;
  let out: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "checks-drafts-store-"));
    out = join(store, "drafts");
    // UHSLC's contributor and every adapter's own `same_as` are only in the lists, which a
    // publish reads before it writes stations.parquet.
    for (const [source, list] of Map.groupBy(LISTED, (s) => s.source))
      await writeStationList(
        stationListPath(store, source),
        list.map((s) => ({ ...s, epochs: [] })) as unknown as StoredStation[],
      );
    later = new Date(Date.now() + 60_000);
    await published("one");
    await found("one");
  });
  afterEach(() => rm(store, { recursive: true, force: true }));
  // Both with one time, later than the lists', so nothing but the IDs tells two publishes apart.
  let later: Date;
  const published = async (id: string | null) => {
    await writeStations(stationsPath(store), [...PUBLISHED.values()] as StoredStation[], from(id));
    await utimes(stationsPath(store), later, later);
  };
  const found = async (id: string | null, rows = ROWS) => {
    await writeChecks(checksPath(store), rows, from(id));
    await utimes(checksPath(store), later, later);
  };
  const run = () =>
    spawnSync(process.execPath, ["scripts/checks-drafts.ts", out], {
      env: { ...process.env, STILLWELL_STORE: store },
      encoding: "utf8",
    });

  it("writes a draft per source, reading the lists for what stations.parquet lacks", async () => {
    const done = run();
    assert.equal(done.status, 0, done.stderr);
    assert.deepEqual((await readdir(out)).sort(), ["gesla.md", "uhslc.md", "usace.md"]);
    // UHSLC's copy is found only by the contributor its list holds.
    assert.match(await readFile(join(out, "uhslc.md"), "utf8"), /`uhslc\/005`/);
    assert.match(done.stdout, /5 written as bullets in 3 drafts/);
  });

  for (const [what, checks, stations, why] of [
    ["from two publishes", "two", "one", /their publish IDs differ/],
    ["written before publishes had an ID", null, null, /parquet have no publish ID/],
    ["whose stations.parquet has no ID", "two", null, /: stations\.parquet has no publish ID/],
    ["whose checks.parquet has no ID", null, "two", /: checks\.parquet has no publish ID/],
  ] as const)
    it(`refuses files ${what}, says to run again, and makes no directory`, async () => {
      await found(checks);
      await published(stations);
      const done = run();
      assert.notEqual(done.status, 0);
      assert.match(done.stderr, why);
      assert.match(done.stderr, /Run this again after the next publish/);
      assert.equal(done.stdout, "");
      assert.equal(existsSync(out), false);
    });

  it("refuses a directory that isn't empty", async () => {
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "old.md"), "");
    const done = run();
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /isn't empty/);
  });

  it("fails on a list written after stations.parquet", async () => {
    const after = new Date(later.getTime() + 60_000);
    await utimes(stationListPath(store, "jodc"), after, after);
    const done = run();
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /jodc's list was written after stations\.parquet/);
  });

  it("reads only the lists the rule reads", async () => {
    // CMEMS is named only as the target of a dropped link, where the rule reads the source's record.
    await rm(stationListPath(store, "cmems"));
    assert.equal(run().status, 0);
  });

  it("fails without a list a finding needs", async () => {
    await rm(stationListPath(store, "jodc"));
    const done = run();
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /no list for jodc/);
  });

  it("fails on a finding naming a station stations.parquet lacks", async () => {
    await found("one", [
      ...ROWS,
      { ...find("link_skipped", "coops/1", "usgs/3"), other: "usgs/9" },
    ]);
    const done = run();
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /names 1 stations stations\.parquet lacks, such as usgs\/9/);
  });

  it("passes a decision naming a station no list has, and fails a far ID from one", async () => {
    const dropped = {
      ...find("link_dropped", "gesla/copy-1-usa-noaa", "coops/gone"),
      station: "coops/gone",
      other: "coops/1",
    };
    await found("one", [...ROWS, dropped]);
    assert.equal(run().status, 0);
    await rm(out, { recursive: true });
    await found("one", [...ROWS, { ...dropped, km: 12 }]);
    const done = run();
    assert.notEqual(done.status, 0);
    assert.match(done.stderr, /such as coops\/gone/);
  });
});
