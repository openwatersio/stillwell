import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parse } from "yaml";
import { answersFor, loadMigrations, waitingFails } from "../src/jobs/migrations.ts";

// A gage that the USGS zero-move migration splits and that a publish keeps on its published epochs.
const WAITING = ["usgs/01029500"];

describe("a publish that keeps a station on its published epochs", () => {
  it("goes on outside a migration unless the run asks it to fail", async () => {
    assert.equal(await waitingFails(WAITING, {}), false);
    assert.equal(await waitingFails(WAITING, { STILLWELL_FAIL_ON_WAITING: "1" }), true);
    assert.equal(await waitingFails([], { STILLWELL_FAIL_ON_WAITING: "1" }), false);
  });

  it("fails a migration only over a station its own steps answer for", async () => {
    const env = (id: string) => ({ STILLWELL_MIGRATION: id, STILLWELL_FAIL_ON_WAITING: "1" });
    // Its backfill steps name the gage, so its split waits on them.
    assert.equal(await waitingFails(WAITING, env("20261203-usgs-zero-moves")), true);
    // Another source's migration, and one that writes USGS but backfills another gage, go on.
    assert.equal(await waitingFails(WAITING, env("20261204-dwr-stage-zero-epochs")), false);
    assert.equal(await waitingFails(WAITING, env("20261130-usgs-wild-rice-high-readings")), false);
    // A migration that isn't on this branch answers for nothing.
    assert.equal(await waitingFails(WAITING, env("20991231-gone")), false);
  });

  it("answers only for the stations backfill steps name", async () => {
    const answers = answersFor({
      description: "",
      steps: [
        { ingest: "backfill rws a,rws/b 2020 2027" },
        { ingest: "backfill coops all 2026 2027" },
        { ingest: "stations linz --no-publish" },
        { ingest: "requalify smhi 2130 2020 2021" },
        { ingest: "publish" },
      ],
    });
    assert.deepEqual(
      ["rws/a", "rws/b", "rws/c", "coops/8721147", "linz/WLGT", "smhi/2130"].map(answers),
      [true, true, false, false, false, false],
    );
  });

  it("answers for the stations stations.parquet listed an erratum at, for a step that takes them", async () => {
    const listed = new Map([
      ["usace/MVK.Helena", ["usace-fill-values"]],
      ["usace/LRH.HawksNest", ["other"]],
      ["usgs/01029500", ["usace-fill-values"]],
    ]);
    const answers = answersFor(
      {
        description: "",
        steps: [{ ingest: "backfill usace erratum:usace-fill-values 1982 2027 --refetch" }],
      },
      listed,
    );
    assert.deepEqual(
      ["usace/MVK.Helena", "usace/LRH.HawksNest", "usace/new", "usgs/01029500"].map(answers),
      [true, false, false, false],
    );
    // The fill-value migration's own steps: a listed USACE station waiting on them fails its publish, another doesn't.
    const env = {
      STILLWELL_MIGRATION: "20261206-count-fill-values",
      STILLWELL_FAIL_ON_WAITING: "1",
    };
    assert.equal(await waitingFails(["usace/MVK.Helena"], env, undefined, listed), true);
    assert.equal(await waitingFails(["usace/LRH.HawksNest"], env, undefined, listed), false);
    assert.equal(await waitingFails(["coops/8721147"], env, undefined, listed), false);
  });

  it("keeps both queued split migrations failing while their own splits wait", async () => {
    const migrations = new Map(await loadMigrations());
    const usgs = answersFor(migrations.get("20261203-usgs-zero-moves")!);
    const dwr = answersFor(migrations.get("20261204-dwr-stage-zero-epochs")!);
    for (const id of ["01029500", "02176603", "14354200"]) assert.ok(usgs(`usgs/${id}`), id);
    for (const id of ["A02100", "B95421", "E33510"]) assert.ok(dwr(`dwr/${id}`), id);
  });

  it("fails Compact daily's publish", () => {
    const workflow = parse(readFileSync(".github/workflows/compact-daily.yml", "utf8"));
    const steps = Object.values(workflow.jobs as Record<string, { steps?: object[] }>).flatMap(
      (job) => job.steps ?? [],
    ) as { run?: string; env?: Record<string, string> }[];
    const publish = steps.filter((s) => s.run?.includes("scripts/ingest.ts publish"));
    assert.equal(publish.length, 1);
    assert.equal(publish[0]!.env?.STILLWELL_FAIL_ON_WAITING, "1");
  });
});
