import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import {
  analysisHistoryPath,
  analysisPath,
  appliedBaselinePath,
  appliedPath,
  backfilledPath,
  boundsPath,
  constituentsPath,
  emptyYearsPath,
  fitDatumsPath,
  fitsPath,
  historyPath,
  linksPath,
  matchesPath,
  migrationsPath,
  offsetsPath,
  recentDayPath,
  referencesPath,
  requalifyLeftPath,
  seriesPath,
  siteReportPath,
  stationListPath,
  stationsPath,
  yearsPath,
} from "../src/store/paths.ts";
import {
  differences,
  type Journal,
  journalLine,
  plan,
  readJournal,
  relayoutKey,
  signedRequest,
  stale,
} from "../src/store/relayout.ts";

describe("relayoutKey", () => {
  it("puts each old key where the path functions now say it is", () => {
    const cases: [string, string][] = [
      ["stations.parquet", stationsPath("")],
      ["sources.json", "sources.json"],
      ["datapackage.json", "datapackage.json"],
      ["errata.schema.json", "errata.schema.json"],
      ["stations/offsets.parquet", offsetsPath("")],
      ["stations/links.parquet", linksPath("")],
      ["stations/matches.parquet", matchesPath("")],
      ["stations/rws.parquet", stationListPath("", "rws")],
      ["stations/marine-institute.parquet", stationListPath("", "marine-institute")],
      ["stations/years/rws.parquet", yearsPath("", "rws")],
      ["stations/analysis/rws.parquet", analysisPath("", "rws")],
      ["stations/bounds/rws.parquet", boundsPath("", "rws")],
      ["stations/empty/rws.json", emptyYearsPath("", "rws")],
      ["stations/backfilled/rws.json", backfilledPath("", "rws")],
      ["stations/requalify/rws.json", requalifyLeftPath("", "rws")],
      [
        "history/stations/rws/2026-11-01T000000.000Z.parquet",
        historyPath("", "rws", "2026-11-01T00:00:00.000Z", "parquet"),
      ],
      [
        "history/stations/rws/2026-11-01T000000.000Z.json",
        historyPath("", "rws", "2026-11-01T00:00:00.000Z", "json"),
      ],
      [
        "history/analysis/rws/2026-11-01T000000Z.json",
        analysisHistoryPath("", "rws", "2026-11-01T00:00:00.000Z"),
      ],
      ["fits/smhi.parquet", fitsPath("", "smhi")],
      ["fits/references/smhi.parquet", referencesPath("", "smhi")],
      ["fits/datums/smhi.parquet", fitDatumsPath("", "smhi")],
      ["constituents/smhi.parquet", constituentsPath("", "smhi")],
      ["recent/rws/2026-11-19.parquet", recentDayPath("", "rws", "2026-11-19")],
      ["site/reports/ticon-inventory.json", siteReportPath("", "ticon-inventory")],
      ["migrations.json", migrationsPath("")],
      ["applied/baseline.json", appliedBaselinePath("")],
      ["applied/rws.json", appliedPath("", "rws")],
      [
        "obs/rws/hoekvanholland/2024.parquet",
        seriesPath("", "levels", "rws", "hoekvanholland", 2024),
      ],
      ["obs/refmar/495/2/2021.parquet", seriesPath("", "levels", "refmar", "495", 2021, 2)],
      ["obs/coops/9414290/2024.parquet", seriesPath("", "levels", "coops", "9414290", 2024)],
      ["obs/test/a%2Fb/2024.parquet", seriesPath("", "levels", "test", "a/b", 2024)],
      ["extremes/rws/x/2024.parquet", seriesPath("", "extremes", "rws", "x", 2024)],
      ["predictions/rws/x/3/2024.parquet", seriesPath("", "predictions", "rws", "x", 2024, 3)],
      [
        "predicted-extremes/bsh/506P/2026.parquet",
        seriesPath("", "predicted_extremes", "bsh", "506P", 2026),
      ],
    ];
    for (const [old, now] of cases) assert.equal(relayoutKey(old), now, old);
  });

  it("refuses a key of any other shape, and one whose source isn't an ID", () => {
    for (const key of [
      "stray.txt",
      "stations/x/y/z.parquet",
      "stations/years/rws.json",
      "fits/other/smhi.parquet",
      "obs/rws/x/2024.csv",
      "obs/rws/x/0/2024.parquet",
      "obs/rws/x/y/z/2024.parquet",
      "recent/rws/today.parquet",
      "obs/RWS/x/2024.parquet",
      "obs/rws/x/1/2024.parquet",
      "constructor/rws/x/2024.parquet",
      "toString/rws/x/2/2024.parquet",
      "stations/.state.parquet",
    ])
      assert.throws(() => relayoutKey(key), /not a key|isn't a source ID/, key);
  });

  it("refuses a station that would name one of its source's own files or folders", () => {
    for (const key of [
      "obs/rws/recent/2024.parquet",
      "obs/rws/.state/2024.parquet",
      "extremes/rws/x.parquet/2/2024.parquet",
      "predictions/rws/x.json/2024.parquet",
    ])
      assert.throws(() => relayoutKey(key), /own files or folders/, key);
    assert.equal(
      relayoutKey("obs/usace/LRH.Adamsville/2024.parquet"),
      "usace/LRH.Adamsville/levels/1/2024.parquet",
    );
  });
});

describe("plan", () => {
  it("lists every key it can't place, and leaves out what --leave matches", () => {
    const o = (key: string) => ({ key, size: 1, etag: "e" });
    assert.throws(
      () => plan([o("stations.parquet"), o("stray.txt"), o("other/x")]),
      /2 keys have no place/,
    );
    const { entries, left } = plan([o("stations.parquet"), o("stray.txt")], /^stray/);
    assert.deepEqual(left, ["stray.txt"]);
    assert.deepEqual(
      entries.map((e) => e.to),
      ["stations.parquet"],
    );
  });
});

describe("stale", () => {
  it("copies a key missing, of another size or ETag, and a multipart one the journal doesn't have as it is", () => {
    const e = (key: string, etag: string, size = 1) => ({ key, to: `new/${key}`, size, etag });
    const entries = [
      e("same", "a"),
      e("gone", "a"),
      e("grown", "a"),
      e("edited", "a"),
      e("parts", "a-2"),
      e("copied parts", "c-3"),
      e("rewritten parts", "d-3"),
      e("overwritten parts", "f-3"),
    ];
    const copied = [
      { key: "new/same", size: 1, etag: "a" },
      { key: "new/grown", size: 2, etag: "a" },
      { key: "new/edited", size: 1, etag: "b" },
      { key: "new/parts", size: 1, etag: "a-2" },
      { key: "new/copied parts", size: 1, etag: "md5" },
      { key: "new/rewritten parts", size: 1, etag: "md5" },
      { key: "new/overwritten parts", size: 1, etag: "other" },
    ];
    // The source rewritten since its copy, and the copy overwritten since, are copied again.
    const journal: Journal = new Map([
      ["new/copied parts", { from: "c-3", copied: "md5" }],
      ["new/rewritten parts", { from: "old-3", copied: "md5" }],
      ["new/overwritten parts", { from: "f-3", copied: "md5" }],
    ]);
    assert.deepEqual(
      stale(entries, copied, journal).map((x) => x.key),
      ["gone", "grown", "edited", "parts", "rewritten parts", "overwritten parts"],
    );
  });
});

describe("the journal", () => {
  it("reads back what copy writes, the last line for a key winning, and passes over a line cut short", () => {
    const e = { key: "fits/smhi.parquet", etag: "def-2", to: "smhi/fits.parquet" };
    const text =
      journalLine(e, "first") +
      journalLine({ ...e, etag: "ghi-3" }, "second") +
      journalLine(
        { key: "obs/rws/x/2024.parquet", etag: "abc", to: "rws/x/levels/1/2024.parquet" },
        "abc",
      ) +
      "constituents/smhi.parquet\tjkl-2\tsmhi/constit";
    assert.deepEqual(
      [...readJournal(text)],
      [
        ["smhi/fits.parquet", { from: "ghi-3", copied: "second" }],
        ["rws/x/levels/1/2024.parquet", { from: "abc", copied: "abc" }],
      ],
    );
  });
});

describe("plan of an empty store", () => {
  it("is refused", () => assert.throws(() => plan([]), /lists no keys/));
});

describe("differences", () => {
  const entries = [
    { key: "obs/rws/x/2024.parquet", to: "rws/x/levels/1/2024.parquet", size: 10, etag: "abc" },
    { key: "fits/smhi.parquet", to: "smhi/fits.parquet", size: 20, etag: "def-2" },
  ];

  it("passes a copy with every key's size, its ETag where it's an MD5, and the journal's version where it's multipart", () => {
    const copied = [
      { key: "rws/x/levels/1/2024.parquet", size: 10, etag: "abc" },
      { key: "smhi/fits.parquet", size: 20, etag: "other" },
    ];
    const journal = readJournal(journalLine(entries[1]!, "other"));
    assert.deepEqual(differences(entries, copied, journal), []);
    assert.deepEqual(differences(entries, copied, new Map()), [
      "smhi/fits.parquet: not copied from fits/smhi.parquet at def-2",
    ]);
  });

  it("names a key missing, of another size or ETag, or not from the old store", () => {
    assert.deepEqual(
      differences(
        entries,
        [
          { key: "rws/x/levels/1/2024.parquet", size: 10, etag: "abd" },
          { key: "stray", size: 1, etag: "x" },
        ],
        new Map(),
      ),
      [
        "rws/x/levels/1/2024.parquet: ETag abd, obs/rws/x/2024.parquet has abc",
        "smhi/fits.parquet: missing (from fits/smhi.parquet)",
        "stray: in the new store but not from the old",
      ],
    );
    assert.match(
      differences(
        entries.slice(0, 1),
        [{ key: "rws/x/levels/1/2024.parquet", size: 9, etag: "abc" }],
        new Map(),
      )[0]!,
      /9 bytes/,
    );
  });
});

describe("signedRequest", () => {
  it("signs as AWS's Signature Version 4 example for GET Object does", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html, Example: GET Object
    const { headers } = signedRequest(
      "GET",
      "/test.txt",
      {},
      { Range: "bytes=0-9" },
      {
        endpoint: "https://examplebucket.s3.amazonaws.com",
        key: "AKIAIOSFODNN7EXAMPLE",
        secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region: "us-east-1",
      },
      new Date("2013-05-24T00:00:00Z"),
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    assert.equal(
      headers.authorization,
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });
});

describe("scripts/relayout.ts", () => {
  it("refuses a local store holding anything but files and directories", () => {
    const root = mkdtempSync(join(tmpdir(), "relayout-"));
    const from = join(root, "old");
    mkdirSync(join(from, "obs/rws/x"), { recursive: true });
    writeFileSync(join(from, "stations.parquet"), "s");
    // A link the walk would otherwise pass over, leaving its file out of the copy and the check.
    symlinkSync(join(from, "stations.parquet"), join(from, "obs/rws/x/2024.parquet"));
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ["scripts/relayout.ts", "plan", from, join(root, "new"), join(root, "manifest.tsv")],
          { stdio: "pipe" },
        ),
      /neither a file nor a directory/,
    );
  });

  it("copies a local store to the new layout and checks it", () => {
    const root = mkdtempSync(join(tmpdir(), "relayout-"));
    const [from, to] = [join(root, "old"), join(root, "new")];
    const files: Record<string, string> = {
      "stations.parquet": "s",
      "stations/rws.parquet": "list",
      "stations/bounds/rws.parquet": "bounds",
      "obs/rws/x/2024.parquet": "one",
      "obs/rws/x/2/2025.parquet": "two",
      "migrations.json": "[]",
    };
    for (const [key, body] of Object.entries(files)) {
      mkdirSync(dirname(join(from, key)), { recursive: true });
      writeFileSync(join(from, key), body);
    }
    const run = (command: string) =>
      execFileSync(
        process.execPath,
        ["scripts/relayout.ts", command, from, to, join(root, "manifest.tsv")],
        { encoding: "utf8" },
      );
    assert.match(run("plan"), /6 keys mapped/);
    assert.match(run("copy"), /every one of 6 keys matches/);
    // The journal names each key with the ETag it was copied at.
    assert.equal(
      readFileSync(join(root, "manifest.tsv.copied"), "utf8").trim().split("\n").length,
      6,
    );
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          [
            "scripts/relayout.ts",
            "verify",
            from,
            to,
            join(root, "manifest.tsv"),
            "--concurrency",
            "0",
          ],
          { stdio: "pipe" },
        ),
      /isn't a whole number from 1/,
    );
    assert.equal(readFileSync(join(to, "rws/x/levels/1/2024.parquet"), "utf8"), "one");
    assert.equal(readFileSync(join(to, "rws/x/levels/2/2025.parquet"), "utf8"), "two");
    assert.equal(readFileSync(join(to, "rws/.state/bounds.parquet"), "utf8"), "bounds");
    assert.equal(readFileSync(join(to, ".state/migrations.json"), "utf8"), "[]");
    assert.match(run("copy"), /0 to copy, 6 already there/);
    writeFileSync(join(to, "rws/stations.parquet"), "changed");
    assert.throws(() => run("verify"), /1 keys differ/);
    // A key rewritten at either end is copied again.
    writeFileSync(join(from, "obs/rws/x/2024.parquet"), "revised");
    assert.match(run("copy"), /2 to copy, 4 already there/);
    assert.equal(readFileSync(join(to, "rws/x/levels/1/2024.parquet"), "utf8"), "revised");
    assert.equal(readFileSync(join(to, "rws/stations.parquet"), "utf8"), "list");
    // A key only the new store has is named, and an unreadable or missing source fails.
    writeFileSync(join(to, "rws/stray.parquet"), "x");
    assert.throws(() => run("verify"), /1 keys differ/);
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ["scripts/relayout.ts", "verify", join(root, "none"), to, join(root, "m.tsv")],
          { stdio: "pipe" },
        ),
      /ENOENT/,
    );
  });
});
