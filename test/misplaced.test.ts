import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { CATALOG_MAX_AGE_MS } from "../src/api/catalog.ts";
import { copyFile, mkdir, mkdtemp, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Flag, type Epoch, type StoredStation } from "../src/schema.ts";
import {
  BROWSER_CACHE_MS,
  lacking,
  misplaced,
  PUBLISHED_FOR_MS,
  seriesFileKey,
} from "../src/store/misplaced.ts";
import {
  readObservations,
  writeJson,
  writeObservations,
  writeStationList,
  writeStations,
} from "../src/store/parquet.ts";
import { migrationsPath, seriesPath, stationListPath, stationsPath } from "../src/store/paths.ts";
import { readYears, writeYears } from "../src/store/years.ts";
import { removePrefixes } from "../src/withhold.ts";
import { begin, loadMigrations } from "../src/jobs/migrations.ts";

const epoch = (id: number, since: string | null, until: string | null): Epoch =>
  ({
    id,
    datum: "NAP",
    since,
    until,
    state: until ? "closed" : "open",
    reference: null,
    reference_since: null,
    datums: {},
    to_current: null,
    seen: "2026-11-06T00:00:00Z",
  }) as Epoch;

// RWS's kampen.ijssel: epoch 1 ends at the 2005 NAP revision, after compaction had put 2026-11-05 in its files.
const kampen = {
  id: "rws/kampen.ijssel",
  source: "rws",
  source_id: "kampen.ijssel",
  epochs: [epoch(1, null, "2005-01-01T00:00:00Z"), epoch(2, "2005-01-01T00:00:00Z", null)],
} as unknown as StoredStation;

const at = (iso: string, level: number) => ({
  time: Date.parse(iso),
  level,
  flag: Flag.preliminary,
});

let store: string;
beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "misplaced-"));
});
afterEach(() => rm(store, { recursive: true, force: true }));

describe("lacking", () => {
  it("looks for each time past an epoch's end in the file of the epoch that holds it", async () => {
    const twice = {
      ...kampen,
      epochs: [
        epoch(1, null, "2005-01-01T00:00:00Z"),
        epoch(2, "2005-01-01T00:00:00Z", "2005-06-01T00:00:00Z"),
        epoch(3, "2005-06-01T00:00:00Z", null),
      ],
    } as unknown as StoredStation;
    const file = (e: number) => seriesPath(store, "levels", "rws", "kampen.ijssel", 2005, e);
    const times = ["2005-02-01T00:00:00Z", "2005-07-01T00:00:00Z", "2005-08-01T00:00:00Z"];
    await writeObservations(
      file(1),
      times.map((t) => at(t, 1)),
      "NAP",
    );
    await writeObservations(file(2), [at(times[0]!, 1)], "NAP");
    await writeObservations(file(3), [at(times[1]!, 1)], "NAP");
    assert.deepEqual(await lacking(store, twice, 1, 2005), [Date.parse(times[2]!)]);
    // No reader takes a value from a held epoch, so its file holds nothing for a time in its span.
    const held = {
      ...twice,
      epochs: [...twice.epochs.slice(0, 2), { ...twice.epochs[2]!, state: "held" }],
    } as unknown as StoredStation;
    assert.deepEqual(
      await lacking(store, held, 1, 2005),
      times.slice(1).map((t) => Date.parse(t)),
    );
    // The open epoch has no end for anything to be past.
    assert.deepEqual(await lacking(store, twice, 3, 2005), []);
  });
});

describe("misplaced", () => {
  it("reads a series file's product, station, epoch and year", () => {
    assert.deepEqual(seriesFileKey("rws", `${store}/rws/kampen.ijssel/levels/1/2026.parquet`), {
      product: "levels",
      sourceId: "kampen.ijssel",
      epoch: 1,
      year: 2026,
    });
    assert.deepEqual(
      seriesFileKey("rws", `${store}/rws/kampen.ijssel/predicted-extremes/2/2026.parquet`),
      { product: "predicted_extremes", sourceId: "kampen.ijssel", epoch: 2, year: 2026 },
    );
    // A station named like its source is still read by its own directory.
    assert.deepEqual(seriesFileKey("rws", `${store}/rws/rws/levels/2/2026.parquet`), {
      product: "levels",
      sourceId: "rws",
      epoch: 2,
      year: 2026,
    });
  });

  it("drops rows a closed epoch's files hold past its end where the next epoch has them", async () => {
    const file = (year: number, e: number) =>
      seriesPath(store, "levels", "rws", "kampen.ijssel", year, e);
    // Epoch 2 has every time, one with RWS's later, revised level.
    await writeObservations(
      file(2026, 2),
      [at("2026-11-05T07:50:00Z", -0.1), at("2026-11-05T23:30:00Z", 1.05)],
      "NAP",
    );
    await writeObservations(
      file(2026, 1),
      [at("2026-11-05T07:50:00Z", -0.1), at("2026-11-05T23:30:00Z", 1.07)],
      "NAP",
    );
    // Epoch 1's own years stay as they are.
    await writeObservations(file(2004, 1), [at("2004-12-31T23:50:00Z", 0.2)], "NAP");
    await writeYears(store, "rws", []);

    const dry = await misplaced(store, "rws", [kampen], removePrefixes, { dryRun: true });
    assert.deepEqual(
      dry.files.map((f) => [f.year, f.epoch, f.dropped, f.kept.length, f.emptied]),
      [[2026, 1, 2, 0, true]],
    );
    assert.ok(existsSync(file(2026, 1)), "a dry run changes nothing");

    await writeObservations(file(2005, 1), [at("2005-01-01T00:00:00Z", 0.3)], "NAP");
    await writeObservations(file(2005, 2), [at("2005-01-01T00:00:00Z", 0.3)], "NAP");
    const { files } = await misplaced(store, "rws", [kampen], removePrefixes);
    assert.deepEqual(
      files.map((f) => [f.year, f.epoch, f.dropped, f.kept.length, f.emptied]),
      [
        [2005, 1, 1, 0, true],
        [2026, 1, 2, 0, true],
      ],
    );
    assert.ok(!existsSync(file(2026, 1)));
    assert.ok(!existsSync(file(2005, 1)));
    // Epoch 2's files and epoch 1's own years stay as they were.
    assert.deepEqual(
      (await readObservations(file(2026, 2))).map((r) => r.level),
      [-0.1, 1.05],
    );
    assert.equal((await readObservations(file(2004, 1))).length, 1);
    // The inventory follows the files.
    const years = [...(await readYears(store, "rws"))!.values()].map((r) => [r.epoch, r.year]);
    assert.ok(!years.some(([e, y]) => e === 1 && y! >= 2005), JSON.stringify(years));
  });

  it("keeps a row the right epoch lacks, and one in no epoch's span", async () => {
    const station = {
      ...kampen,
      epochs: [epoch(1, null, "2020-03-05T00:00:00Z"), epoch(2, "2020-03-06T00:00:00Z", null)],
    } as StoredStation;
    const file = (e: number) => seriesPath(store, "levels", "rws", "kampen.ijssel", 2020, e);
    await writeObservations(
      file(1),
      [
        at("2020-03-04T23:00:00Z", 0.1),
        at("2020-03-05T23:00:00Z", 0.2),
        at("2020-03-07T00:00:00Z", 0.3),
        at("2020-03-08T00:00:00Z", 0.4),
      ],
      "NAP",
    );
    await writeObservations(file(2), [at("2020-03-08T00:00:00Z", 0.4)], "NAP");
    const { files } = await misplaced(store, "rws", [station], removePrefixes);
    assert.deepEqual(
      files.map((f) => [f.dropped, f.kept.map((k) => [new Date(k.time).toISOString(), k.epoch])]),
      [
        [
          1,
          [
            ["2020-03-05T23:00:00.000Z", null],
            ["2020-03-07T00:00:00.000Z", 2],
          ],
        ],
      ],
    );
    assert.deepEqual(
      (await readObservations(file(1))).map((r) => r.level),
      [0.1, 0.2, 0.3],
    );
  });

  it("reads only a station's own files where its ID holds a glob character", async () => {
    // `a*` would glob `ab`'s file, which holds the time `a*`'s epoch 2 lacks.
    const glob = { ...kampen, id: "rws/a*", source_id: "a*" } as StoredStation;
    const sibling = { ...kampen, id: "rws/ab", source_id: "ab" } as StoredStation;
    const time = "2026-11-05T07:50:00Z";
    await writeObservations(
      seriesPath(store, "levels", "rws", "a*", 2026, 1),
      [at(time, 1)],
      "NAP",
    );
    await writeObservations(seriesPath(store, "levels", "rws", "a*", 2026, 2), [], "NAP");
    await writeObservations(
      seriesPath(store, "levels", "rws", "ab", 2026, 2),
      [at(time, 1)],
      "NAP",
    );
    const { files } = await misplaced(store, "rws", [glob, sibling], removePrefixes);
    assert.deepEqual(
      files.map((f) => [f.id, f.dropped, f.kept.length]),
      [["rws/a*", 0, 1]],
    );
    assert.equal(
      (await readObservations(seriesPath(store, "levels", "rws", "a*", 2026, 1))).length,
      1,
    );
  });

  it("keeps rows until the published epochs read them from the right files, and have stood long enough", async () => {
    const file = (e: number) => seriesPath(store, "levels", "rws", "kampen.ijssel", 2026, e);
    const rows = [at("2026-11-05T07:50:00Z", -0.1), at("2026-11-05T23:30:00Z", 1.05)];
    await writeObservations(file(1), rows, "NAP");
    await writeObservations(file(2), rows, "NAP");
    const publish = (epochs: Epoch[]) =>
      writeStations(stationsPath(store), [{ ...kampen, epochs } as StoredStation]);
    const counts = async (now?: number) =>
      (await misplaced(store, "rws", [kampen], removePrefixes, { now })).files.map((f) => [
        f.dropped,
        f.waiting,
      ]);

    // Readers of the published list still take 2026 from epoch 1's files.
    await publish([epoch(1, null, null)]);
    assert.deepEqual(await counts(Date.now() + 2 * PUBLISHED_FOR_MS), [[0, 2]]);
    // The split is published, but an API isolate may still answer from the list before it.
    await publish(kampen.epochs);
    const { settles } = await misplaced(store, "rws", [kampen], removePrefixes);
    assert.ok(settles !== null && settles > Date.now());
    assert.deepEqual(await counts(), [[0, 2]]);
    assert.equal((await readObservations(file(1))).length, 2);
    // Once it has stood longer than the API answers from an older list.
    assert.deepEqual(await counts(Date.now() + PUBLISHED_FOR_MS + 60_000), [[2, 0]]);
    assert.ok(!existsSync(file(1)));
  });

  it("waits longer than any reader goes by a list from before the publish", async () => {
    // The levels Worker's limit, and Cloudflare's hold on a station page, whose browser reads year files by its epochs.
    assert.ok(PUBLISHED_FOR_MS > CATALOG_MAX_AGE_MS);
    const config = readFileSync("site/astro.config.mjs", "utf8");
    const rule = /"\/sources\/\[source\]\/\[id\]": \{ maxAge: (\d+), swr: (\d+) \}/.exec(config);
    assert.ok(rule, "the station page's cache rule");
    // A page Cloudflare serves at the end of its time can then stay in a browser for the zone's Browser Cache TTL.
    assert.match(readFileSync("workers/api/index.ts", "utf8"), /max-age to 4 hours/);
    assert.equal(BROWSER_CACHE_MS, 4 * 3_600_000);
    assert.ok(PUBLISHED_FOR_MS > (Number(rule[1]) + Number(rule[2])) * 1000 + BROWSER_CACHE_MS);
  });

  /** A store whose first epoch's file holds a row the second's has, published just now. */
  const splitStore = async () => {
    await writeStationList(stationListPath(store, "rws"), [kampen]);
    const rows = [at("2026-11-05T07:50:00Z", -0.1)];
    for (const e of [1, 2])
      await writeObservations(
        seriesPath(store, "levels", "rws", "kampen.ijssel", 2026, e),
        rows,
        "NAP",
      );
    await writeYears(store, "rws", []);
    await writeStations(stationsPath(store), [kampen]);
    return seriesPath(store, "levels", "rws", "kampen.ijssel", 2026, 1);
  };
  const ingest = (...args: string[]) => ingestWith({}, ...args);
  const ingestWith = (env: NodeJS.ProcessEnv, ...args: string[]) =>
    spawnSync(process.execPath, ["scripts/ingest.ts", "misplaced", "rws", ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_ACTIONS: "",
        GITHUB_STEP_SUMMARY: "",
        STILLWELL_STORE: store,
        STILLWELL_CACHE: join(store, "cache"),
        ...env,
      },
    });
  /** Every migration done, and any `rows` besides. */
  const record = async (...rows: object[]) => {
    const migrations = await loadMigrations();
    const done = begin(migrations, migrations.at(-1)![0]);
    await writeJson(migrationsPath(store), { ...done, migrations: [...done.migrations, ...rows] });
  };
  const settle = () => {
    const then = new Date(Date.now() - PUBLISHED_FOR_MS - 60_000);
    return utimes(stationsPath(store), then, then);
  };

  it("fails a run that leaves rows waiting, so a step that did nothing doesn't pass", async () => {
    await splitStore();
    const run = ingest();
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /1 rows wait until stations\.parquet has stood six hours/);
  });

  it("passes an unattended run that leaves rows waiting, and drops them on a later one", async () => {
    const earlier = await splitStore();
    await record();
    const waiting = ingest("--unattended");
    assert.equal(waiting.status, 0, waiting.stdout + waiting.stderr);
    assert.match(waiting.stdout, /1 rows wait until/);
    assert.ok(existsSync(earlier));
    await settle();
    const run = ingest("--unattended");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /1 rows dropped, 1 files deleted/);
    assert.doesNotMatch(run.stdout, /--rebuild-bounds/);
    assert.ok(!existsSync(earlier));
  });

  it("leaves a source alone on an unattended run while a migration touching it is unfinished", async () => {
    const earlier = await splitStore();
    await settle();
    await record({
      id: "20991231-split",
      step: 1,
      state: "failed",
      error: "its check failed",
      updated: "2026-11-06T00:00:00Z",
      touches: ["rws"],
    });
    const run = ingest("--unattended");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /stay until 20991231-split is done/);
    assert.ok(existsSync(earlier));
  });

  it("holds a source some migration names on an unattended run of a store with no record", async () => {
    const earlier = await splitStore();
    await settle();
    const run = ingest("--unattended");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /stay until .* is done/);
    assert.ok(existsSync(earlier));
  });

  it("warns of waiting rows, and keeps unlisted files on the run's page without each file's line", async () => {
    const earlier = await splitStore();
    await record();
    const stray = seriesPath(store, "levels", "rws", "unlisted", 2026, 1);
    await mkdir(dirname(stray), { recursive: true });
    await copyFile(earlier, stray);
    const page = join(store, "summary.md");
    const run = ingestWith({ GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: page }, "--unattended");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /::warning title=Moved rows wait::rws: 1 rows left/);
    const shown = readFileSync(page, "utf8");
    assert.match(shown, /unlisted\/levels\/1\/2026\.parquet/);
    assert.doesNotMatch(shown, /kampen\.ijssel\/levels/);
  });

  it("drops nothing on an unattended run of a store with no published list", async () => {
    const earlier = await splitStore();
    await record();
    await rm(stationsPath(store));
    const run = ingest("--unattended");
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stderr, /no published .*stations\.parquet/);
    assert.ok(existsSync(earlier));
  });

  it("takes no dry run that is also unattended", async () => {
    assert.equal(ingest("--unattended", "--dry-run").status, 1);
  });

  it("drops a year of minutes from a file and keeps the rest", async () => {
    const station = {
      ...kampen,
      epochs: [epoch(1, null, "2026-07-01T00:00:00Z"), epoch(2, "2026-07-01T00:00:00Z", null)],
    } as StoredStation;
    const minutes = (from: string, to: string) => {
      const rows = [];
      for (let t = Date.parse(from); t < Date.parse(to); t += 60_000)
        rows.push({ time: t, level: 0.1, flag: Flag.good });
      return rows;
    };
    const file = (e: number) => seriesPath(store, "levels", "rws", "kampen.ijssel", 2026, e);
    await writeObservations(
      file(1),
      minutes("2026-06-01T00:00:00Z", "2026-12-01T00:00:00Z"),
      "NAP",
    );
    await writeObservations(
      file(2),
      minutes("2026-07-01T00:00:00Z", "2026-12-01T00:00:00Z"),
      "NAP",
    );
    const { files } = await misplaced(store, "rws", [station], removePrefixes);
    assert.equal(files[0]!.dropped, 220_320);
    const left = await readObservations(file(1));
    assert.equal(left.length, 43_200);
    assert.equal(new Date(left.at(-1)!.time).toISOString(), "2026-06-30T23:59:00.000Z");
  });
});
