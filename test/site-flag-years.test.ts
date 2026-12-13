import assert from "node:assert/strict";
import { it } from "node:test";
import { flagTotals } from "../site/src/lib/flag-years.ts";

it("shows a pending year's totals as unknown across stations and epochs, preserving real zeros", () => {
  const known = { year: 2023, good: 40, interpolated: 0, preliminary: 0, suspect: 0, bad: 0 };
  const pending = { ...known, good: null };
  const zero = { ...known, year: 2024, good: 0 };
  assert.deepEqual(flagTotals([[known, zero], [pending]]), { totals: [zero], pending: [2023] });
  assert.deepEqual(flagTotals([[pending, known]]), { totals: [], pending: [2023] });
  assert.deepEqual(flagTotals([[zero, known], [known]]), {
    totals: [{ ...known, good: 80 }, zero],
    pending: [],
  });
});
