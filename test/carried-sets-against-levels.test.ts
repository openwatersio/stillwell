import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FROM_LAST_YEAR_M } from "../src/fit/datums.ts";
import { offLevels } from "../src/migrations/20261209-carried-sets-against-levels.ts";
import type { StoredStation } from "../src/schema.ts";

const station = (id: string, msl: number | undefined, from: string, epochs = 1) =>
  ({
    id,
    datums: msl === undefined ? {} : { MSL: msl },
    datums_source: msl === undefined ? {} : { MSL: from },
    epochs: Array.from({ length: epochs }, (_, i) => ({
      id: i + 1,
      datum: "ZERO",
      state: i === epochs - 1 ? "open" : "closed",
    })),
  }) as unknown as StoredStation;

describe("the read-back of sets against levels", () => {
  it("finds a fit's or a carried mean sea level over the limit from the station's levels", () => {
    const stations = [
      station("a/fit-far", -2, "fit"),
      station("a/carried-far", -2, "computed"),
      station("a/carried-near", -2, "computed"),
      station("a/at-the-limit", -2, "fit"),
      // Not tested: its agency's own set, no set, no level, and a level from an epoch before its current one.
      station("a/source", -2, "source"),
      station("a/none", undefined, ""),
      station("a/no-level", -2, "computed"),
      station("a/old-zero", -2, "computed", 2),
    ];
    const level = (level_m: number | null, level_epoch: number | null = 1) => ({
      level_m,
      level_epoch,
    });
    const analysis = new Map([
      ["a/fit-far", level(1)],
      ["a/carried-far", level(3.2)],
      ["a/carried-near", level(1.9)],
      ["a/at-the-limit", level(2 - FROM_LAST_YEAR_M)],
      ["a/source", level(0)],
      ["a/none", level(0)],
      ["a/no-level", level(null, null)],
      ["a/old-zero", level(0)],
    ]);
    const found = offLevels(stations, analysis);
    assert.deepEqual(
      found.wrong.map((line) => line.split(":")[0]),
      ["a/fit-far", "a/carried-far"],
    );
    assert.deepEqual([found.tested, found.carried], [4, 1]);
  });
});
