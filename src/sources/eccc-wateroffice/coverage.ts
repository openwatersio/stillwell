export const BACKFILL_START = "2025-06-08";
export const HANDOFF = Date.parse("2026-12-07T03:40:00Z");
export const COVERAGE_MIGRATION = "20261207-eccc-wateroffice-backfill";

const FIVE_MINUTES = 300_000;
// Distinct stage timestamps per UTC month in the December 7, 2026 Wateroffice capture, June 2025 first.
const MONTHLY_COUNTS = new Map<string, readonly number[]>([
  [
    "02ED003",
    [
      6624, 8924, 8928, 8640, 8928, 8640, 8928, 8922, 8064, 8928, 8640, 8928, 8640, 8925, 8928,
      8640, 8923, 8360, 1772,
    ],
  ],
  [
    "02HA013",
    [
      6621, 8928, 8928, 8640, 8928, 8628, 8928, 8928, 8055, 8928, 8640, 8926, 8632, 8928, 8928,
      8640, 8928, 8576, 1772,
    ],
  ],
  [
    "05TF004",
    [
      6624, 8928, 8927, 8640, 8928, 8640, 8928, 8927, 8052, 8904, 8624, 8916, 8605, 8724, 8923,
      8640, 8928, 8640, 1760,
    ],
  ],
]);

export function verifyWaterofficeCoverage(
  id: string,
  from: number,
  until: number,
  rows: readonly { time: number }[],
): void {
  MONTHLY_COUNTS.get(id)?.forEach((expected, month) => {
    const first = Math.max(Date.parse(BACKFILL_START), Date.UTC(2025, 5 + month));
    const last = Math.min(HANDOFF, Date.UTC(2025, 6 + month));
    const start = Math.max(first, from);
    const end = Math.min(last, until);
    if (start >= end) return;
    // Allow an hour of revisions and conservatively debit every slot outside a partial-month request.
    const outside =
      Math.ceil((start - first) / FIVE_MINUTES) + Math.ceil((last - end) / FIVE_MINUTES);
    const minimum = expected - outside - 12;
    const count = rows.filter(({ time }) => start <= time && time < end).length;
    if (count < minimum)
      throw new Error(
        `Too few Wateroffice readings for ${id} in ${new Date(start).toISOString().slice(0, 7)}: ${count}, expected at least ${minimum}`,
      );
  });
}
