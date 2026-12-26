import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { sources } from "../src/sources/index.ts";
import { sourcesFor } from "../src/sources/jobs.ts";
import type { Source } from "../src/schema.ts";
import { writeStationList } from "../src/store/parquet.ts";
import type { StoredStation } from "../src/schema.ts";
import { stationListPath } from "../src/store/paths.ts";

describe("sourcesFor", () => {
  it("picks each job's sources from the adapters' metadata", () => {
    assert.deepEqual(sourcesFor("compact"), [
      "bodc",
      "bom",
      "cco",
      "cdec",
      "cmems",
      "coops",
      "crms",
      "dmi",
      "dwr",
      "ea",
      "eccc",
      "eccc-wateroffice",
      "gesla",
      "imas-tasmania",
      "imgw",
      "ispra",
      "iwls",
      "jma",
      "jodc",
      "kartverket",
      "keskkonnaagentuur",
      "linz",
      "marine-institute",
      "meds",
      "pegelonline",
      "qld",
      "refmar",
      "rws",
      "sepa",
      "sfwmd",
      "smhi",
      "socib",
      "uhslc",
      "unam",
      "usace",
      "usgs",
    ]);
    assert.deepEqual(sourcesFor("lists"), Object.keys(sources).sort());
    assert.deepEqual(sourcesFor("refetch"), [
      "bodc",
      "bom",
      "cco",
      "cmems",
      "coops",
      "crms",
      "dwr",
      "eccc-wateroffice",
      "iwls",
      "jma",
      "keskkonnaagentuur",
      "linz",
      "marine-institute",
      "qld",
      "refmar",
      "rws",
      "sepa",
      "sfwmd",
      "smhi",
      "uhslc",
      "usace",
      "usgs",
    ]);
  });

  it("keeps to the sources named, and refuses one that isn't registered", () => {
    assert.deepEqual(sourcesFor("refetch", ["usgs", "pegelonline", "coops"]), ["coops", "usgs"]);
    assert.deepEqual(sourcesFor("refetch", ["pegelonline"]), []);
    assert.throws(() => sourcesFor("lists", ["nope"]), /Unknown source nope/);
  });

  it("polls hourly only sources that can fetch observed levels", () => {
    for (const [id, source] of Object.entries(sources))
      if (source.metadata.hourly)
        assert.ok(source.observations || source.recent, `${id} is hourly with nothing to fetch`);
  });

  it("schedules only sources that may be redistributed, and compacts every hourly one", () => {
    const base = sources.usgs!;
    const fake = (redistribution: boolean, extra: Partial<Source>): Source => ({
      metadata: {
        ...base.metadata,
        id: "zz",
        hourly: true,
        finalizes: true,
        license: { ...base.metadata.license, redistribution },
      },
      stations: base.stations,
      ...extra,
    });
    try {
      sources.zz = fake(false, { observations: base.observations });
      for (const job of ["compact", "lists", "refetch"] as const)
        assert.ok(!sourcesFor(job).includes("zz"), job);
      // A source whose only fetch is a sweep of recent values is still folded.
      sources.zz = fake(true, { recent: base.recent });
      assert.ok(sourcesFor("compact").includes("zz"));
    } finally {
      delete sources.zz;
    }
  });

  it("refetches only sources that compaction keeps bounds for", () => {
    const compacted = new Set(sourcesFor("compact"));
    for (const id of sourcesFor("refetch")) assert.ok(compacted.has(id), id);
  });
});

describe("scripts/sources.ts", () => {
  const run = (...args: string[]) =>
    execFileSync(process.execPath, ["scripts/sources.ts", ...args], { encoding: "utf8" });

  it("prints a job's sources as a JSON array for a workflow matrix", () => {
    assert.deepEqual(JSON.parse(run("compact")), sourcesFor("compact"));
    assert.deepEqual(JSON.parse(run("refetch", "coops", "pegelonline")), ["coops"]);
  });

  it("fails when none of the sources named runs the job, or one is unknown", () => {
    assert.throws(() => run("refetch", "pegelonline"), /None of pegelonline runs refetch/);
    assert.throws(() => run("lists", "nope"), /Unknown source nope/);
    assert.throws(() => run("weekly"), /usage/);
  });
});

// The workflows run scripts/sources.ts with Node but no npm ci, so nothing it
// reaches may import a package. CI installs packages before the tests, so this
// walks the imports rather than run the script.
describe("scripts/sources.ts imports", () => {
  it("reaches no package, only Node built-ins and the repo's own files", () => {
    const seen = new Set<string>();
    const packages: string[] = [];
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, "utf8");
      const specifiers = [
        ...text.matchAll(/^\s*(import|export)\s+(type\s+)?[^;]*?\sfrom\s+"([^"]+)"/gms),
      ]
        .filter((m) => !m[2])
        .map((m) => m[3]!)
        .concat([...text.matchAll(/^\s*import\s+"([^"]+)"/gm)].map((m) => m[1]!))
        .concat([...text.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]!));
      for (const specifier of specifiers) {
        if (specifier.startsWith(".")) walk(resolve(dirname(file), specifier));
        else if (!specifier.startsWith("node:")) packages.push(`${specifier} in ${file}`);
      }
    };
    walk(resolve("scripts/sources.ts"));
    assert.ok(seen.size > 5, `only ${seen.size} files walked`);
    assert.deepEqual(packages, []);
  });
});

describe("scheduled jobs for a source with no list yet", () => {
  it("skips daily export before opening the live store", () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-export-"));
    // Yesterday, always inside the live window.
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const out = spawnSync(process.execPath, ["server/export.ts", "eccc", day], {
      encoding: "utf8",
      env: { ...process.env, STILLWELL_STORE: root, STILLWELL_LIVE: "" },
    });
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stderr, /eccc: daily export waits for the station list/);
  });

  it("rejects backfill for a live-only source before touching its store", () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-poll-only-"));
    const out = spawnSync(
      process.execPath,
      ["scripts/ingest.ts", "backfill", "eccc", "all", "2025", "2026"],
      {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: root },
      },
    );
    assert.equal(out.status, 1);
    assert.match(out.stderr, /eccc has no backfill feed/);
  });

  it("skip it, saying the Monthly workflow starts its list", () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-jobs-"));
    for (const args of [["compact", "coops"]]) {
      const out = execFileSync(process.execPath, ["scripts/ingest.ts", ...args], {
        encoding: "utf8",
        env: {
          ...process.env,
          STILLWELL_STORE: join(root, "store"),
          STILLWELL_CACHE: join(root, "cache"),
        },
      });
      assert.match(out, /coops: no station list yet; the Monthly workflow starts it/);
    }
  });
});

describe("Monthly workflow", () => {
  type Job = {
    concurrency?: { group: string };
    steps: { run?: string; if?: string; env?: Record<string, string> }[];
  };
  const { jobs } = parse(readFileSync(".github/workflows/monthly.yml", "utf8")) as {
    jobs: Record<string, Job>;
  };

  it("requalifies last month's year in the list job, which holds the source's group", () => {
    const step = jobs.lists!.steps.find((s) => s.run?.includes("monthly.sh requalify-recent"));
    assert.ok(step, "the lists job requalifies");
    assert.equal(jobs.lists!.concurrency?.group, "store-${{ matrix.source }}");
    // A dispatched refresh of named sources, such as the poller's on a datum change, skips it.
    assert.equal(step.if, "${{ !cancelled() && !inputs.sources }}");
    // From the year two months back, since compaction refolds a month's last
    // days with the window's flags after the run, so December's are judged in
    // February; to last month's year, the end exclusive. scripts/monthly.sh
    // holds the step, which the server runs too.
    const script = readFileSync("scripts/monthly.sh", "utf8");
    assert.match(script, /from=\$\(date -u -d "\$month -2 months" \+%Y\)/);
    assert.match(script, /to=\$\(date -u -d "\$month -1 month" \+%Y\)/);
    assert.match(script, /all "\$from" "\$\(\(to \+ 1\)\)" --budget "\$budget" /);
    // After analysis, whose verdicts pick the rules it judges with, in the workflow and the script's lists.
    const index = (text: string) => jobs.lists!.steps.findIndex((s) => s.run?.includes(text));
    assert.ok(index("monthly.sh analyze") >= 0);
    assert.ok(index("monthly.sh analyze") < index("monthly.sh requalify-recent"));
    const lists = script.slice(script.indexOf("  lists)"));
    assert.ok(lists.indexOf("analyze ||") < lists.indexOf("requalify_recent ||"));
  });

  it("fits last in the list job, which holds the source's group, with a budget", () => {
    const steps = jobs.lists!.steps;
    const at = steps.findIndex((s) => s.run?.includes("monthly.sh fit"));
    // After every step that changes the levels or verdicts a fit reads, and followed only by the steps that
    // say what it left, for the job that starts the Ingest runs for those.
    assert.equal(at, steps.length - 3);
    assert.ok(steps.slice(at + 1).every((s) => !s.run?.includes("monthly.sh")));
    // A refresh of named sources, such as the poller's on a datum change, skips it, as it skips the requalify.
    assert.equal(steps[at]!.if, "${{ !cancelled() && !inputs.sources }}");
    const script = readFileSync("scripts/monthly.sh", "utf8");
    // Only a source that has fits: a source's first fit is run by hand.
    assert.match(script, /ingest fit "\$SOURCE" --budget "\$budget" --only-fitted/);
    const lists = script.slice(script.indexOf("  lists)"));
    assert.ok(lists.indexOf("backfills lists ||") < lists.indexOf("fit ||"));
    // In the script's own run of the list job, only with --full, as the workflow's step is.
    assert.match(lists, /--full "\* \]\]; then fit \|\| status=1; fi/);
  });

  it("scans for zero steps before the fit, after the steps that rewrite year files, with a budget", () => {
    const steps = jobs.lists!.steps;
    const at = steps.findIndex((s) => s.run?.includes("monthly.sh steps"));
    const index = (text: string) => steps.findIndex((s) => s.run?.includes(text));
    assert.ok(at > index("monthly.sh list-backfills") && at > index("monthly.sh requalify-recent"));
    assert.ok(at < index("monthly.sh fit"));
    // Not on a refresh of named sources, as the fit isn't.
    assert.equal(steps[at]!.if, "${{ !cancelled() && !inputs.sources }}");
    const script = readFileSync("scripts/monthly.sh", "utf8");
    // With no time left it still runs, reading nothing, so stations it can't reach are marked.
    assert.match(script, /ingest steps "\$SOURCE" --budget "\$\(\(budget < 0 \? 0 : budget\)\)"/);
    assert.doesNotMatch(script.slice(script.indexOf("steps() {")), /^\s+return 0/m);
    const lists = script.slice(script.indexOf("  lists)"));
    assert.ok(lists.indexOf("backfills lists ||") < lists.indexOf("then steps ||"));
    assert.ok(lists.indexOf("then steps ||") < lists.indexOf("then fit ||"));
  });

  it("runs every source's list backfills after its refresh, with the refresh's source keys", () => {
    const steps = jobs.lists!.steps;
    const at = steps.findIndex((s) => s.run?.includes("monthly.sh list-backfills"));
    const refresh = steps.findIndex((s) => s.run?.includes("monthly.sh refresh"));
    assert.ok(at > refresh && refresh >= 0, "list-backfills follows the refresh");
    // For every source, since a source without list backfills runs none.
    assert.equal(steps[at]!.if, "${{ !cancelled() }}");
    const keys = (env: Record<string, string> = {}) =>
      Object.keys(env).filter(
        (k) => !k.startsWith("S3_") && !["SOURCE", "STILLWELL_STORE"].includes(k),
      );
    assert.deepEqual(
      keys(steps[at]!.env),
      keys(steps[refresh]!.env).filter((k) => !k.startsWith("ACCEPT_")),
    );
  });

  it("puts no job but the lists and refetch in a source's group", () => {
    // A new job queued in a source's group waits behind every one there, such as a compaction.
    const grouped = Object.entries(jobs)
      .filter(([, job]) => job.concurrency?.group.startsWith("store-"))
      .map(([name]) => name);
    assert.deepEqual(grouped.sort(), ["lists", "refetch"]);
  });
});

describe("backfill over an empty station list", () => {
  it("fails rather than pass having read nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-jobs-"));
    const store = join(root, "store");
    mkdirSync(dirname(stationListPath(store, "crms")), { recursive: true });
    await writeStationList(stationListPath(store, "crms"), []);
    const run = spawnSync(
      process.execPath,
      [
        "scripts/ingest.ts",
        "backfill",
        "crms",
        "all",
        "2024",
        "2027",
        "--refetch",
        "--with-inactive",
      ],
      {
        encoding: "utf8",
        env: { ...process.env, STILLWELL_STORE: store, STILLWELL_CACHE: join(root, "cache") },
      },
    );
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /crms: no station to backfill/);
  });
});

describe("a migration's step", () => {
  it("goes on past a store with no live station reporting, which fails the same command on its own", async () => {
    const root = mkdtempSync(join(tmpdir(), "stillwell-jobs-"));
    const store = join(root, "store");
    mkdirSync(dirname(stationListPath(store, "ea")), { recursive: true });
    const live = {
      id: "ea/E1",
      source: "ea",
      source_id: "E1",
      datum: "ODN",
      products: ["levels"],
      status: "active",
      live: true,
      interval_s: 900,
      kind: "coastal",
      commercial_use: true,
      epochs: [{ id: 1, since: null, until: null, datum: "ODN" }],
    } as unknown as StoredStation;
    await writeStationList(stationListPath(store, "ea"), [live]);
    const compact = (env: Record<string, string>) =>
      spawnSync(process.execPath, ["scripts/ingest.ts", "compact", "ea"], {
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_ACTIONS: "",
          GITHUB_STEP_SUMMARY: "",
          STILLWELL_MIGRATION: "",
          STILLWELL_STORE: store,
          STILLWELL_CACHE: join(root, "cache"),
          ...env,
        },
      });
    const scheduled = compact({});
    assert.equal(scheduled.status, 1, scheduled.stdout + scheduled.stderr);
    const step = compact({ STILLWELL_MIGRATION: "20261205-a" });
    assert.equal(step.status, 0, step.stderr);
    assert.match(step.stdout, /no live station has values in the days folded; 20261205-a goes on/);
  });
});

describe("concurrency groups", () => {
  it("queue every run that waits on the store, rather than replace the one waiting", () => {
    const files = ["ingest", "compact-daily", "monthly", "migrations", "publish"].map(
      (name) => [name, parse(readFileSync(`.github/workflows/${name}.yml`, "utf8"))] as const,
    );
    for (const [name, workflow] of files) {
      const groups = [
        ["workflow", workflow.concurrency],
        ...Object.entries(workflow.jobs as Record<string, { concurrency?: unknown }>).map(
          ([job, j]) => [job, j.concurrency] as const,
        ),
      ].filter(([, c]) => c && typeof c === "object") as [
        string,
        { group: string; queue?: string },
      ][];
      for (const [job, c] of groups)
        if (!c.group.startsWith("alert-") && !/^\$\{\{.*alert-/.test(c.group))
          assert.equal(c.queue, "max", `${name} ${job}`);
    }
  });
});
