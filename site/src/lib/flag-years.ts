export const FLAGS = ["good", "interpolated", "preliminary", "suspect", "bad"];

/** One missing count makes the whole year's total unknown, across stations and epochs. */
export function flagTotals(groups: Iterable<Record<string, any>[]>) {
  const years = new Map<number, Record<string, number>>();
  const unknown = new Set<number>();
  for (const rows of groups)
    for (const row of rows) {
      const year = Number(row.year);
      if (FLAGS.some((flag) => row[flag] == null)) {
        unknown.add(year);
        continue;
      }
      const total: Record<string, number> = years.get(year) ?? { year };
      for (const flag of FLAGS) total[flag] = (total[flag] ?? 0) + Number(row[flag]);
      years.set(year, total);
    }
  return {
    totals: [...years]
      .filter(([year]) => !unknown.has(year))
      .sort(([a], [b]) => a - b)
      .map(([, row]) => row),
    pending: [...unknown].sort((a, b) => a - b),
  };
}
