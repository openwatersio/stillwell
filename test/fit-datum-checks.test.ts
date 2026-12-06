import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkRows } from "../src/checks.ts";
import {
  DIFFERS_FROM_FIT_M,
  fitDatumGaps,
  readSourceFits,
  type FitDatumGap,
  type SourceFits,
} from "../src/fit/datum-checks.ts";
import { datumsDigest, datumsVersion, writeFitDatums, type FitDatums } from "../src/fit/datums.ts";
import { engineVersion, type Fit } from "../src/fit/fit.ts";
import { emptyInputs } from "../src/fit/series.ts";
import { writeFits } from "../src/fit/store.ts";
import type { StoredStation } from "../src/schema.ts";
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

describe("fitDatumGaps", () => {
  it("gives LAT from the prediction and MSL and MLLW from the observed datums, as offsets, with where each came from", () => {
    const gaps = fitDatumGaps([station("a")], fitsOf([fitOf("a")], [rowOf("a")]));
    assert.deepEqual(gaps, [
      {
        station: "test/a",
        datum: "LAT",
        offset_m: -1.5,
        fit_offset_m: -1.2,
        datums_source: "slackwater-database",
        held_out_rms_m: 0.05,
      },
      {
        station: "test/a",
        datum: "MSL",
        offset_m: -2.3,
        fit_offset_m: -2,
        datums_source: "computed",
        held_out_rms_m: 0.05,
      },
      {
        station: "test/a",
        datum: "MLLW",
        offset_m: -1.8,
        fit_offset_m: -1.5,
        datums_source: "source",
        held_out_rms_m: 0.05,
      },
    ]);
  });

  it("gives no row for a gap within the limit or within the fit's held-out RMS", () => {
    const near = station("near", {
      datums: { LAT: -1.2 - DIFFERS_FROM_FIT_M, MSL: -2.1, MLLW: -1.5 },
    });
    const loose = station("loose");
    const gaps = fitDatumGaps(
      [near, loose],
      fitsOf(
        [fitOf("near"), fitOf("loose", { held_out_rms_m: 0.31 })],
        [rowOf("near"), rowOf("loose")],
      ),
    );
    assert.deepEqual(gaps, []);
  });

  it("reads only a current fit, at a tidal station published with its current epochs", () => {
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
      "unfitted",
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
                  : {},
          ),
        ),
      ids
        .filter((id) => id !== "unfitted")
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
    const gaps = fitDatumGaps(stations, fits, new Map([["test/waiting", "no 2025 file"]]));
    assert.deepEqual([...new Set(gaps.map((g) => g.station))], ["test/ok"]);
  });

  it("gives none where the station has no offset to the datum, or the fit no height", () => {
    const gaps = fitDatumGaps(
      [station("a", { datums: { LAT: -1.5, MSL: -2.3 } })],
      fitsOf([fitOf("a")], [rowOf("a", { observed: { MLLW: 1.5 } })]),
    );
    assert.deepEqual(gapsAt(gaps), ["test/a LAT"]);
  });
});

describe("checkRows with fit gaps", () => {
  it("carries a gap in typed columns, the held-out RMS in rms_m, and where the offset came from", () => {
    const [gap] = fitDatumGaps([station("a")], fitsOf([fitOf("a")], [rowOf("a")]));
    const [row] = checkRows(
      { pairs: {}, dropped: [], skipped: [], wide: [], disagree: [], shifted: [] },
      { joined: 0, fromTide: 0, computed: 0, far: [], disagree: [] },
      new Set(["test"]),
      () => false,
      [gap!],
    ).rows;
    assert.deepEqual(
      [
        row!.finding,
        row!.station,
        row!.datum,
        row!.offset_m,
        row!.fit_offset_m,
        row!.datums_source,
        row!.rms_m,
        row!.record_offset_m,
      ],
      ["datum_differs_from_fit", "test/a", "LAT", -1.5, -1.2, "slackwater-database", 0.05, null],
    );
    assert.equal(
      row!.detail,
      "test/a's offset to LAT is -1.5 m, from slackwater-database, and -1.2 m from its own fit: 30.0 cm apart, more than 20.0 cm and the fit's held-out RMS of 5.0 cm.",
    );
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
    assert.deepEqual(gapsAt(fitDatumGaps([station("a")], fits)), [
      "test/a LAT",
      "test/a MSL",
      "test/a MLLW",
    ]);
  });

  it("throws, naming the file, where one is missing or can't be read", async () => {
    await writeFits(store, "test", [fitOf("a")], []);
    await assert.rejects(readSourceFits(store, "test"), (e: Error) =>
      e.message.includes(fitDatumsPath(store, "test")),
    );
    await writeFitDatums(store, "test", [rowOf("a")]);
    await writeFile(fitsPath(store, "test"), "not parquet");
    await assert.rejects(readSourceFits(store, "test"));
  });
});
