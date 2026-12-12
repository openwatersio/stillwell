import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { checkRows, type CheckRow } from "../src/checks.ts";
import { HISTORY_KEPT, track } from "../src/checks-history.ts";
import migration, { FOUND_BEFORE } from "../src/migrations/20261208-finding-times.ts";
import { sources as registry } from "../src/sources/index.ts";
import { columnTypes, FILES } from "../src/store/files.ts";
import { writeChecks, writeChecksHistory, writeRows } from "../src/store/parquet.ts";
import { checksHistoryPath, checksPath } from "../src/store/paths.ts";

const [T1, T2, T3] = ["2026-12-01", "2026-12-02", "2026-12-03"].map(
  (d) => `${d}T00:00:00.000Z`,
) as [string, string, string];

// Findings among a public source's stations, as publish gives them.
const skipped = (...pairs: [string, string][]): CheckRow[] =>
  checkRows(
    {
      pairs: {},
      dropped: [],
      skipped: pairs.map(([a, b]) => ({ a, b, how: "near" as const, reason: "kept apart" })),
      wide: [],
      disagree: [],
      shifted: [],
      far: [],
    },
    {
      joined: 0,
      fromFit: 0,
      unused: {},
      apart: [],
      offLevels: [],
      computed: 0,
      far: [],
      above: [],
    },
    new Set(["coops"]),
  ).rows;

const verify = (store: string) => {
  const step = migration.steps[1]!;
  assert.ok("verify" in step && step.verify);
  return step.verify(store);
};

describe("20261208-finding-times", () => {
  let store: string;
  before(async () => {
    store = await mkdtemp(join(tmpdir(), "finding-times-"));
  });
  after(() => rm(store, { recursive: true }));

  // As many findings as the store held before the times were kept, and a few more.
  const old = skipped(
    ...Array.from({ length: FOUND_BEFORE + 3 }, (_, i): [string, string] => [
      "coops/0",
      `coops/${i + 1}`,
    ]),
  );
  // The first publish that keeps the times reads a file without them.
  const first = track(old, { rows: old, past: [] }, T1);

  const write = async (tracked: Pick<ReturnType<typeof track>, "rows" | "past">, kept = true) => {
    await writeChecks(checksPath(store), tracked.rows, kept ? { [HISTORY_KEPT]: "kept" } : {});
    await writeChecksHistory(checksHistoryPath(store), tracked.past);
  };

  it("passes the first publish, and later ones where findings come and go", async () => {
    await write(first);
    await verify(store);
    // More new findings than old ones left in checks.parquet: the old ones are in the history.
    const fresh = skipped(
      ...Array.from({ length: 5 }, (_, i): [string, string] => ["coops/n", `coops/n${i}`]),
    );
    const second = track([...old.slice(0, 2), ...fresh], first, T2);
    await write(second);
    await verify(store);
    await write(track(old, second, T3));
    await verify(store);
  });

  it("fails where the findings held before were read as none", async () => {
    await write(track(old, { rows: [], past: [] }, T1));
    await assert.rejects(verify(store), /0 findings have no first_seen, under the 400/);
  });

  it("fails a checks.parquet without the times or that doesn't say the history was kept, and one with no history", async () => {
    const older = {
      ...FILES.checks,
      columns: FILES.checks.columns.filter(
        (c) =>
          !["finding_id", "first_seen", "returned", "last_seen", "offset_attribution"].includes(
            c.name,
          ),
      ),
    };
    await writeRows(checksPath(store), old, columnTypes(older), older.sort.join(", "));
    await writeChecksHistory(checksHistoryPath(store), []);
    await assert.rejects(verify(store), /rows of checks.parquet lack first_seen/);
    await write(first, false);
    await assert.rejects(verify(store), /doesn't say its publish kept the history/);
    await write(first);
    await rm(checksHistoryPath(store));
    await assert.rejects(verify(store));
  });

  it("fails a finding in both files or twice in the history, a withheld or another store's station there, and a time not yet come", async () => {
    const cleared = track(old.slice(1), first, T2);
    await write({ rows: first.rows, past: cleared.past });
    await assert.rejects(verify(store), /is in both files/);
    // An ID the row's own columns don't give.
    await write({
      rows: cleared.rows,
      past: [{ ...cleared.past[0]!, finding_id: cleared.rows[0]!.finding_id }],
    });
    await assert.rejects(verify(store), /has the finding_id [0-9a-f]{16}, not [0-9a-f]{16}/);
    await write({ rows: cleared.rows, past: [cleared.past[0]!, cleared.past[0]!] });
    await assert.rejects(verify(store), /is in the history twice/);
    await write({
      rows: cleared.rows,
      past: [{ ...cleared.past[0]!, station: "elsewhere/1", other: null }],
    });
    await assert.rejects(verify(store), /names elsewhere\/1, of a source this store doesn't hold/);
    await write({
      rows: cleared.rows,
      past: [{ ...cleared.past[0]!, cleared: "2999-01-01T00:00:00.000Z" }],
    });
    await assert.rejects(verify(store), /has a cleared after the history was written/);
    // A station its source withholds.
    const coops = registry.coops!;
    const withheld = coops.withheld;
    coops.withheld = (id) => (id === "held" ? "asked" : null);
    try {
      await write({ rows: cleared.rows, past: [{ ...cleared.past[0]!, other: "coops/held" }] });
      await assert.rejects(verify(store), /names coops\/held, which is withheld/);
    } finally {
      coops.withheld = withheld;
    }
  });
});
