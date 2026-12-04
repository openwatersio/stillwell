import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sources } from "../src/sources/index.ts";
import { ROUTED, ROUTED_PREFIXES, sourceIdProblem } from "../src/sources/ids.ts";
import { storeRoot } from "../src/store/stores.ts";
import { isStationDir, sourceSeriesFiles, stationDir } from "../src/store/paths.ts";

describe("source IDs", () => {
  it("are every registered source's", () => {
    for (const id of Object.keys(sources)) assert.equal(sourceIdProblem(id), null, id);
  });

  it("refuse a path the site's Worker takes, a root file's name and an ID of another shape", () => {
    for (const id of [
      "sources",
      "data",
      "reports",
      "pagefind",
      "docs",
      "docsxyz",
      "query2",
      "sitemaps",
    ])
      assert.match(sourceIdProblem(id)!, /site's Worker/, id);
    for (const id of ["stations", "offsets", "links", "matches", "errata", "datapackage"])
      assert.match(sourceIdProblem(id)!, /store's root/, id);
    for (const id of [".state", "", "Rws", "1abc", "a_b", "a/b", "a.b"])
      assert.match(sourceIdProblem(id)!, /lowercase/, JSON.stringify(id));
    assert.equal(sourceIdProblem("marine-institute"), null);
  });

  it("cover every route the site's Worker takes", () => {
    const config = readFileSync("site/wrangler.jsonc", "utf8");
    const patterns = [...config.matchAll(/"pattern":\s*"stillwell\.openwaters\.io\/([^"]*)"/g)].map(
      (m) => m[1]!,
    );
    assert.ok(patterns.length > 0, "no routes read from site/wrangler.jsonc");
    for (const pattern of patterns) {
      if (pattern === "") continue;
      const folder = /^([^/*]+)\/\*$/.exec(pattern)?.[1];
      const prefix = /^([^/*]+)\*$/.exec(pattern)?.[1];
      if (folder) assert.ok(ROUTED.includes(folder), `${pattern}: add "${folder}" to ROUTED`);
      else if (prefix)
        assert.ok(
          ROUTED_PREFIXES.includes(prefix),
          `${pattern}: add "${prefix}" to ROUTED_PREFIXES`,
        );
      else assert.fail(`${pattern}: a route of a shape the check doesn't read`);
    }
  });
});

describe("storeRoot", () => {
  it("refuses an s3: URL with no bucket, as an unset bucket variable gives", () => {
    for (const value of ["s3://", "s3:///", "s3:/", "s3:", "s3:///x"])
      assert.throws(() => storeRoot(value), /names no bucket/, value);
    assert.equal(storeRoot("s3://stillwell/"), "s3://stillwell");
    assert.equal(storeRoot("s3://stillwell"), "s3://stillwell");
    assert.equal(storeRoot("data/"), "data");
  });
});

describe("station directories", () => {
  it("never name a source's own files or folders", () => {
    for (const id of ["recent", ".state", ".x", "x.parquet", "x.json"])
      assert.equal(isStationDir(id), false, id);
    for (const id of [
      "9447130",
      "LRH.Adamsville",
      "recently",
      "x.parquet2",
      "durban-181-zaf-uhslc_fd",
    ])
      assert.equal(isStationDir(id), true, id);
  });

  it("start with the station's id, so its files' keys do too", () => {
    assert.equal(stationDir("", "levels", "coops", "9447130"), "coops/9447130/levels");
    assert.equal(
      sourceSeriesFiles("", "predicted_extremes", "bsh"),
      "bsh/*/predicted-extremes/*/*.parquet",
    );
  });
});
