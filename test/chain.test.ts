import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeCounts, chainOutputs, fitCounts, requalifyCounts } from "../src/jobs/chain.ts";

describe("a budgeted run's counts", () => {
  const fit: Parameters<typeof fitCounts>[0] = {
    fitted: [],
    none: [],
    rescored: [],
    waiting: [],
    failed: [],
    left: 0,
  };
  const datums: Parameters<typeof fitCounts>[1] = { reduced: [], waiting: [], left: 0 };

  it("leave a fit's unstarted work, and not its failures or the stations being written, which wait", () => {
    assert.deepEqual(fitCounts(fit, datums), { left: 0, done: 0, waiting: 0 });
    assert.deepEqual(
      fitCounts(
        { ...fit, left: 28, waiting: ["s/a", "s/b"], failed: ["s/c: threw"] },
        { ...datums, left: 3, waiting: ["s/d"] },
      ),
      { left: 31, done: 0, waiting: 3 },
    );
    // A station set aside by the fit and by its datums waits once.
    assert.deepEqual(
      fitCounts({ ...fit, waiting: ["s/a", "s/b"] }, { ...datums, waiting: ["s/b", "s/a"] }),
      { left: 0, done: 0, waiting: 2 },
    );
  });

  it("count as done every fit, fit without constants, rescoring and reduction", () => {
    assert.deepEqual(
      fitCounts(
        {
          ...fit,
          fitted: ["s/a", "s/b"],
          none: [{ id: "s/c", reason: "short" }],
          rescored: ["s/d"],
          left: 21,
        },
        { ...datums, reduced: ["s/a", "s/b", "s/e"] },
      ),
      { left: 21, done: 7, waiting: 0 },
    );
  });

  it("includes the new fits' pending reductions until the datums report replaces the checkpoint", () => {
    const saved = { ...fit, left: 858, fitted: ["s/a", "s/b"], waiting: ["s/c"] };
    assert.deepEqual(fitCounts(saved), { left: 860, done: 2, waiting: 1 });
    assert.deepEqual(fitCounts(saved, { ...datums, reduced: saved.fitted }), {
      left: 858,
      done: 4,
      waiting: 1,
    });
  });

  it("count a requalified station done only once it is marked", () => {
    assert.deepEqual(requalifyCounts(40, 60, 0), { left: 40, done: 60, waiting: 0 });
    assert.deepEqual(requalifyCounts(40, 60, 60), { left: 100, done: 0, waiting: 0 });
    assert.deepEqual(requalifyCounts(0, 5, 2), { left: 2, done: 3, waiting: 0 });
  });

  it("counts a station left unjudged as left and one given a verdict as done", () => {
    // Judging used the whole budget: nothing requalified, and the chain still goes on.
    assert.deepEqual(analyzeCounts(1874, 4494, requalifyCounts(300, 0, 0)), {
      left: 2174,
      done: 4494,
      waiting: 0,
    });
    // A run that only judged stations with no verdict finished none, so its chain stops.
    assert.deepEqual(analyzeCounts(10, 0, requalifyCounts(300, 0, 0)), {
      left: 310,
      done: 0,
      waiting: 0,
    });
    assert.deepEqual(analyzeCounts(0, 0, requalifyCounts(40, 60, 0)), {
      left: 40,
      done: 60,
      waiting: 0,
    });
  });

  it("are written as the outputs the workflows read", () => {
    assert.equal(chainOutputs({ left: 21, done: 11, waiting: 4 }), "left=21\ndone=11\nwaiting=4\n");
  });
});
