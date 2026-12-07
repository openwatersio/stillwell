import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { checkRows } from "../src/checks.ts";
import {
  DIFFERS_FROM_FIT_M,
  describeComparison,
  fitDatumGaps,
  fitLats,
  readSourceFits,
  unread,
  type FitDatumGap,
  type SourceFits,
} from "../src/fit/datum-checks.ts";
import { differsFromFit } from "../src/fit/datum-rule.ts";
import {
  datumsDigest,
  datumsVersion,
  mapOf,
  readFitDatums,
  writeFitDatums,
  type FitDatums,
} from "../src/fit/datums.ts";
import { engineVersion, type Fit } from "../src/fit/fit.ts";
import { emptyInputs } from "../src/fit/series.ts";
import { writeFits } from "../src/fit/store.ts";
import type { StoredStation } from "../src/schema.ts";
import { FILES } from "../src/store/files.ts";
import { readRows, readTogether, writeRows } from "../src/store/parquet.ts";
import { fitDatumsPath, fitsPath } from "../src/store/paths.ts";

const NOW = "2026-11-25T00:00:00.000Z";
const EPOCHS = [
  { id: 1, datum: "STND", since: null, until: null, to_current: 0, state: "open" as const },
];
const MOVED = [
  { ...EPOCHS[0]!, until: "2020-01-01T00:00:00.000Z", state: "closed" as const },
  { ...EPOCHS[0]!, id: 2, since: "2020-01-01T00:00:00.000Z" },
];
const inputs = (epochs: object[] = EPOCHS) =>
  JSON.stringify({
    ...emptyInputs(),
    epochs: epochs.map(({ id, since, until, to_current, state }: any) => ({
      id,
      since,
      until,
      to_current,
      state,
    })),
    digest: "d",
  });

// A station whose offsets each stand 0.3 m from its fit's: LAT 1.2 m and MSL and MLLW 2 and 1.5 m
// above its zero, against offsets that put them 1.5, 2.3 and 1.8 m above it.
const station = (id: string, fields: Partial<StoredStation> = {}): StoredStation =>
  ({
    id: `test/${id}`,
    source: "test",
    source_id: id,
    datum: "STND",
    datums: { LAT: -1.5, MSL: -2.3, MLLW: -1.8, MHW: -9 },
    datums_source: {
      LAT: "slackwater-database",
      MSL: "computed",
      MLLW: "source",
      MHW: "source",
    },
    tidal: true,
    epochs: EPOCHS,
    ...fields,
  }) as unknown as StoredStation;
const fitOf = (id: string, fields: Partial<Fit> = {}): Fit =>
  ({
    id: `test/${id}`,
    fitted: NOW,
    reason: null,
    version: "v1",
    since: "2006-01-01T00:00:00.000Z",
    until: "2025-01-01T00:00:00.000Z",
    z0_m: 2,
    engine: engineVersion(),
    held_out: 2025,
    held_out_rms_m: 0.05,
    inputs: inputs(),
    ...fields,
  }) as Fit;
const rowOf = (id: string, fields: Partial<FitDatums> = {}): FitDatums => ({
  id: `test/${id}`,
  version: "v1",
  fitted: NOW,
  reduced: NOW,
  reason: null,
  datum: "STND",
  epoch: 1,
  since: "2006-01-01T00:00:00.000Z",
  until: "2025-01-01T00:00:00.000Z",
  months: 228,
  observed_hours: 166_000,
  inferred_hours: 0,
  observed: { MSL: 2, MLLW: 1.5, MHW: 2.5 },
  predicted_since: "2007-01-01T00:00:00.000Z",
  predicted_until: "2026-01-01T00:00:00.000Z",
  predicted: { LAT: 1.2, MSL: 1.9, MLLW: 1.4, HAT: 2.8 },
  ignored: [],
  package: datumsVersion(),
  digest: datumsDigest(datumsVersion()),
  ...fields,
});
const fitsOf = (fits: Fit[], rows: FitDatums[]): SourceFits => ({
  fits: new Map(fits.map((f) => [f.id, f])),
  datums: new Map(rows.map((r) => [r.id, r])),
});
const gapsAt = (gaps: FitDatumGap[]) => gaps.map((g) => `${g.station} ${g.datum}`);
const gapsOf = (stations: StoredStation[], fits: SourceFits) =>
  fitDatumGaps("test", stations, fits).gaps;

describe("differsFromFit", () => {
  it("compares the gap and the RMS at the 0.1 mm the offsets are held at", () => {
    // 0.25 m apart, against an RMS that rounds to 0.25 m: the row would carry an RMS equal to its gap.
    assert.equal(differsFromFit("LAT", -1.25, -1.0, 0.24996), false);
    assert.equal(differsFromFit("LAT", -1.25, -1.0, 0.24994), true);
    // Exactly the cutoff apart, which floating point puts on either side of it.
    assert.equal(Math.abs(-1.4 - -1.6) > DIFFERS_FROM_FIT_M, true);
    assert.equal(differsFromFit("LAT", -1.4, -1.6, 0.05), false);
    assert.equal(Math.abs(-2.6 - -2.4) > DIFFERS_FROM_FIT_M, true);
    assert.equal(differsFromFit("MSL", -2.6, -2.4, null), false);
    assert.equal(differsFromFit("MSL", -2.6001, -2.4, null), true);
  });

  it("gates only LAT, from the prediction, on the fit's held-out RMS", () => {
    assert.equal(differsFromFit("LAT", -1.5, -1.2, 0.31), false);
    assert.equal(differsFromFit("LAT", -1.5, -1.2, null), false);
    assert.equal(differsFromFit("MSL", -2.3, -2.0, 0.31), true);
    assert.equal(differsFromFit("MLLW", -1.8, -1.5, null), true);
  });

  it("is the cutoff the file definition states", () => {
    const finding = FILES.checks.columns.find((c) => c.name === "finding")!.description;
    assert.match(finding, new RegExp(`more than ${DIFFERS_FROM_FIT_M} m`));
  });
});

describe("fitDatumGaps", () => {
  it("gives LAT from the prediction and MSL and MLLW from the observed datums, as offsets, with where each came from", () => {
    const gaps = gapsOf([station("a")], fitsOf([fitOf("a")], [rowOf("a")]));
    const row = (datum: string, offset_m: number, fit_offset_m: number, offset_source: string) => ({
      station: "test/a",
      datum,
      offset_m,
      fit_offset_m,
      offset_source,
      held_out_rms_m: 0.05,
    });
    assert.deepEqual(gaps, [
      row("LAT", -1.5, -1.2, "slackwater-database"),
      row("MSL", -2.3, -2, "computed"),
      row("MLLW", -1.8, -1.5, "source"),
    ]);
  });

  it("gives no row for a gap within the cutoff, and none for LAT within the fit's held-out RMS", () => {
    const near = station("near", {
      datums: { LAT: -1.2 - DIFFERS_FROM_FIT_M, MSL: -2.1, MLLW: -1.5 },
    });
    const loose = station("loose");
    const gaps = gapsOf(
      [near, loose],
      fitsOf(
        [fitOf("near"), fitOf("loose", { held_out_rms_m: 0.31 })],
        [rowOf("near"), rowOf("loose")],
      ),
    );
    // A large tidal residual says nothing about mean level, so MSL and MLLW still count.
    assert.deepEqual(gapsAt(gaps), ["test/loose MSL", "test/loose MLLW"]);
  });

  it("compares only a current fit at a tidal station published with its current epochs, and counts the rest by why", () => {
    const ids = [
      "ok",
      "flat",
      "unknown",
      "waiting",
      "refit",
      "older",
      "package",
      "moved",
      "epoch",
      "datum",
      "unscored",
      "nothing",
      "constants",
      "unfitted",
      "unreduced",
    ];
    const stations = ids.map((id) =>
      id === "flat"
        ? station(id, { tidal: false })
        : id === "unknown"
          ? station(id, { tidal: null })
          : id === "moved"
            ? station(id, { epochs: MOVED as StoredStation["epochs"] })
            : station(id),
    );
    const fits = fitsOf(
      ids
        .filter((id) => id !== "unfitted")
        .map((id) =>
          fitOf(
            id,
            id === "refit"
              ? { version: "v2" }
              : id === "older"
                ? { fitted: "2026-12-01T00:00:00.000Z" }
                : id === "unscored"
                  ? { held_out_rms_m: null }
                  : // A fit that kept no constants.
                    id === "constants"
                    ? { version: null }
                    : {},
          ),
        ),
      ids
        .filter((id) => id !== "unfitted" && id !== "unreduced")
        .map((id) =>
          rowOf(
            id,
            // A row reduced under another package or method, which datumsDue reduces again.
            id === "package"
              ? { digest: datumsDigest("@slackwater/datums@0.0.1") }
              : // Heights above another epoch's zero, or another datum's.
                id === "epoch"
                ? { epoch: 0 }
                : id === "datum"
                  ? { datum: "MSL" }
                  : id === "nothing"
                    ? { predicted: null, observed: null }
                    : // In the station's current epoch, but its fit read only the one before the split.
                      id === "moved"
                      ? { epoch: 2 }
                      : {},
          ),
        ),
    );
    // The station waits on its split's files, so it's published with the epochs it had.
    const { gaps, comparison } = fitDatumGaps(
      "test",
      stations,
      fits,
      new Map([["test/waiting", "no 2025 file"]]),
    );
    assert.deepEqual(gapsAt(gaps), [
      "test/ok LAT",
      "test/ok MSL",
      "test/ok MLLW",
      "test/unscored MSL",
      "test/unscored MLLW",
    ]);
    assert.deepEqual(comparison, {
      source: "test",
      compared: 3,
      skipped: {
        "not fitted": 2,
        "awaiting reduction": 4,
        "stale epochs": 3,
        waiting: 1,
      },
      lat_without_rms: 1,
      error: null,
    });
    assert.equal(
      describeComparison(comparison),
      "fits test: 3 compared, 2 not fitted, 4 awaiting reduction, 3 stale epochs, 1 waiting; 1 without a held-out RMS, so LAT wasn't compared",
    );
    assert.equal(
      describeComparison(unread("test", "boom")),
      "fits test: couldn't be read, so no tidal station was compared: boom",
    );
  });

  it("gives none where the station has no offset to the datum, or the fit no height", () => {
    const gaps = gapsOf(
      [station("a", { datums: { LAT: -1.5, MSL: -2.3, MLLW: null as unknown as number } })],
      fitsOf([fitOf("a")], [rowOf("a", { observed: { MLLW: 1.5 } })]),
    );
    assert.deepEqual(gapsAt(gaps), ["test/a LAT"]);
  });
});

describe("checkRows with fit gaps", () => {
  const NO_LINKS = {
    pairs: {},
    dropped: [],
    skipped: [],
    wide: [],
    disagree: [],
    shifted: [],
    far: [],
  };
  const NO_DATUMS = {
    joined: 0,
    fromFit: 0,
    computed: 0,
    far: [],
    disagree: [],
    unused: {},
    apart: [],
    above: [],
  };

  it("carries a gap in typed columns, the held-out RMS in rms_m, and where the offset came from", () => {
    const [lat, msl] = gapsOf([station("a")], fitsOf([fitOf("a")], [rowOf("a")]));
    const [row, mean] = checkRows(NO_LINKS, NO_DATUMS, new Set(["test"]), () => false, {
      gaps: [lat!, msl!],
      unread: [],
    }).rows;
    assert.deepEqual(
      [
        row!.finding,
        row!.station,
        row!.datum,
        row!.offset_m,
        row!.fit_offset_m,
        row!.offset_source,
        row!.rms_m,
        row!.record_offset_m,
      ],
      ["datum_differs_from_fit", "test/a", "LAT", -1.5, -1.2, "slackwater-database", 0.05, null],
    );
    assert.equal(
      row!.detail,
      "test/a's offset to LAT is -1.5 m, from slackwater-database, and -1.2 m from its own fit: 30.0 cm apart, more than 20.0 cm and the fit's held-out RMS of 5.0 cm.",
    );
    assert.equal(
      mean!.detail,
      "test/a's offset to MSL is -2.3 m, from a linked series, and -2 m from its own fit: 30.0 cm apart, more than 20.0 cm.",
    );
  });

  it("names a source whose fits couldn't be read, with its tidal stations", () => {
    const [row] = checkRows(NO_LINKS, NO_DATUMS, new Set(["test"]), () => false, {
      gaps: [],
      unread: [{ source: "test", stations: ["test/a", "test/b"] }],
    }).rows;
    assert.deepEqual(
      [row!.finding, row!.station, row!.stations, row!.detail],
      [
        "fits_unread",
        "test/a",
        ["test/a", "test/b"],
        "test's fits couldn't be read, so its 2 tidal stations weren't compared with them, and none of their fixed chart datums was tested against a fit's LAT.",
      ],
    );
  });
});

describe("fitLats", () => {
  const read = new Map([
    ["test", fitsOf([fitOf("a"), fitOf("b", { held_out_rms_m: null })], [rowOf("a"), rowOf("b")])],
  ]);

  it("gives a tidal station's LAT from its current fit's prediction, as an offset, with the fit's RMS", () => {
    assert.deepEqual(
      [...fitLats([station("a"), station("b")], read)],
      [
        ["test/a", { lat_m: -1.2, rms_m: 0.05 }],
        ["test/b", { lat_m: -1.2, rms_m: null }],
      ],
    );
  });

  it("gives none where the fit isn't current, the station isn't tidal, or its source's fits weren't read", () => {
    assert.deepEqual(
      fitLats([station("a", { epochs: MOVED } as Partial<StoredStation>)], read).size,
      0,
    );
    assert.deepEqual(fitLats([station("a", { tidal: false })], read).size, 0);
    assert.deepEqual(fitLats([station("a")], new Map()).size, 0);
    assert.deepEqual(fitLats([station("a")], read, new Set(["test/a"])).size, 0);
  });

  it("gives a row awaiting reduction, after a package update or a refit, while it is in the station's epoch", () => {
    const due = new Map([
      [
        "test",
        fitsOf(
          [fitOf("a"), fitOf("b", { fitted: "2026-12-01T00:00:00.000Z", held_out_rms_m: 0.08 })],
          [rowOf("a", { digest: "another package" }), rowOf("b")],
        ),
      ],
    ]);
    assert.deepEqual(
      [...fitLats([station("a"), station("b")], due)],
      [
        ["test/a", { lat_m: -1.2, rms_m: 0.05 }],
        ["test/b", { lat_m: -1.2, rms_m: 0.08 }],
      ],
    );
    assert.deepEqual(fitLats([station("a", { datum: "OTHER" })], due).size, 0);
  });
});

describe("readSourceFits", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "fit-datum-checks-"));
  });
  afterEach(() => rm(store, { recursive: true, force: true }));

  it("reads a source's fits and datum rows", async () => {
    await writeFits(store, "test", [fitOf("a")], []);
    await writeFitDatums(store, "test", [rowOf("a")]);
    const fits = await readSourceFits(store, "test");
    assert.deepEqual(gapsAt(gapsOf([station("a")], fits)), [
      "test/a LAT",
      "test/a MSL",
      "test/a MLLW",
    ]);
  });

  it("reads a source never fitted, or not yet reduced, as having none, and throws on a file it can't read", async () => {
    const none = await readSourceFits(store, "test");
    assert.deepEqual(
      fitDatumGaps("test", [station("a")], none).comparison.skipped["not fitted"],
      1,
    );
    // Fitted, with no datums.parquet yet.
    await writeFits(store, "test", [fitOf("a")], []);
    const fitted = await readSourceFits(store, "test");
    assert.deepEqual(
      fitDatumGaps("test", [station("a")], fitted).comparison.skipped["awaiting reduction"],
      1,
    );
    await writeFitDatums(store, "test", [rowOf("a")]);
    await writeFile(fitsPath(store, "test"), "not parquet");
    await assert.rejects(readSourceFits(store, "test"));
    await writeFits(store, "test", [fitOf("a")], []);
    await writeFile(fitDatumsPath(store, "test"), "not parquet");
    await assert.rejects(readSourceFits(store, "test"));
  });

  it("drops a null height in a datum map rather than read it as 0", async () => {
    await writeFitDatums(store, "test", [rowOf("a")]);
    // A row with a null entry, as a file written by other means can hold.
    const db = await (await DuckDBInstance.create(":memory:")).connect();
    const path = fitDatumsPath(store, "test");
    await db.run(
      `COPY (SELECT * REPLACE (MAP {'LAT': NULL::DOUBLE, 'HAT': 2.8} AS predicted) FROM '${path}') TO '${path}.tmp' (FORMAT parquet)`,
    );
    await db.run(`COPY (SELECT * FROM read_parquet('${path}.tmp')) TO '${path}' (FORMAT parquet)`);
    const row = (await readFitDatums(store, "test")).get("test/a")!;
    assert.deepEqual(row.predicted, { HAT: 2.8 });
    assert.deepEqual(
      mapOf({
        entries: [
          { key: "A", value: null },
          { key: "B", value: Number.NaN },
          { key: "C", value: 1.5 },
        ],
      }),
      { C: 1.5 },
    );
  });
});

describe("readTogether", () => {
  let store: string;
  beforeEach(async () => {
    store = await mkdtemp(join(tmpdir(), "read-together-"));
  });
  afterEach(() => rm(store, { recursive: true, force: true }));
  const write = (name: string) =>
    writeRows(join(store, name), [{ id: name }], { id: "VARCHAR" }, "id");

  it("reads files written in order, and throws while the later one is older", async () => {
    await write("first.parquet");
    await write("second.parquet");
    const [first, second] = [join(store, "first.parquet"), join(store, "second.parquet")];
    await utimes(first, new Date(1_000_000), new Date(1_000_000));
    await utimes(second, new Date(2_000_000), new Date(2_000_000));
    assert.deepEqual(await readTogether([first, second], { wait: 0 }), [
      [{ id: "first.parquet" }],
      [{ id: "second.parquet" }],
    ]);
    // A run that has written the first file again and not yet the second.
    await utimes(first, new Date(3_000_000), new Date(3_000_000));
    await assert.rejects(
      readTogether([first, second], { tries: 2, wait: 0 }),
      /kept changing, or weren't written in that order, over 2 reads/,
    );
  });

  it("reads again when a file is rewritten while it reads", async () => {
    const [first, second] = [join(store, "first.parquet"), join(store, "second.parquet")];
    const at = (path: string, t: number) => utimes(path, new Date(t), new Date(t));
    const put = (path: string, id: string) => writeRows(path, [{ id }], { id: "VARCHAR" }, "id");
    await put(first, "old");
    await put(second, "old");
    await at(first, 1_000_000);
    await at(second, 2_000_000);
    // Another run writes both files, in order, after the first has been read and before the second.
    let reads = 0;
    const read = async (path: string) => {
      const rows = await readRows(path);
      if (++reads === 1) {
        await put(first, "new");
        await put(second, "new");
        await at(first, 3_000_000);
        await at(second, 4_000_000);
      }
      return rows;
    };
    assert.deepEqual(await readTogether([first, second], { wait: 0, read }), [
      [{ id: "new" }],
      [{ id: "new" }],
    ]);
    assert.equal(reads, 4);
    // A file that changes during every read never settles.
    let t = 5_000_000;
    const moving = async (path: string) => {
      await at(second, (t += 1_000_000));
      return readRows(path);
    };
    await assert.rejects(
      readTogether([first, second], { tries: 2, wait: 0, read: moving }),
      /kept changing/,
    );
  });
});
