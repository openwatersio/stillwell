import { errata } from "../sources/index.ts";
import { clocksGoBack, repeatedHours } from "../sources/cco/clock.ts";
import { Flag } from "../schema.ts";
import { dayAfter } from "../errata.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

/**
 * The gauges, by year, whose repeated clock-change hour the store holds in one hour and CCO's API had both hours of on
 * 2026-11-28 (erratum `cco-repeated-hour`). `cco/87` in 2013 to 2015 is read with its whole years.
 */
const FIXED: Record<number, string[]> = {
  2005: ["89"],
  2006: ["90", "92"],
  2007: ["90", "92"],
  2008: ["86", "89", "90", "92", "93"],
  2009: ["89", "90", "92", "93"],
  2010: ["87", "89", "90", "92", "93"],
  2011: ["86", "87", "89", "90", "92", "93"],
  2012: ["86", "87", "89", "90", "92", "93", "102", "106", "111"],
  2013: ["86", "88", "90", "92", "93", "102", "106", "111"],
  2014: ["90", "93", "102", "106", "111", "112"],
  2015: ["86", "89", "90", "92", "93", "102", "106", "111", "112", "117"],
  2016: ["87", "89", "90", "93", "102", "111", "112", "117"],
  2017: ["86", "87", "89", "90", "92", "93", "102", "106", "111", "112", "117"],
  2018: ["87", "88", "89", "90", "102", "111", "112", "117", "126"],
  2019: ["87", "88", "89", "90", "92", "93", "102", "106", "111", "112", "117", "126"],
  2020: ["86", "87", "88", "89", "90", "92", "102", "106", "111", "112", "117", "126"],
  2021: ["87", "88", "89", "90", "92", "93", "102", "106", "111", "112", "117", "126"],
  2022: ["86", "87", "88", "89", "90", "92", "102", "106", "111", "112", "117", "126"],
  2023: ["87", "88", "89", "90", "92", "93", "102", "106", "111", "112", "117", "126"],
  2024: ["87", "88", "89", "90", "92", "93", "102", "106", "111", "112", "117", "126"],
  2025: ["87", "88", "89", "90", "92", "93", "102", "106", "111", "112", "117", "126"],
  2026: ["88", "89", "90", "92", "93", "95", "106", "111", "112", "117", "119", "126"],
};

const day = (year: number) => new Date(clocksGoBack(year)).toISOString().slice(0, 10);

/**
 * Lymington's levels by month as CCO's answers of 2026-11-28 leave them, February 2015's being the ones the store
 * already held, since CCO sends that month no values.
 */
const LYMINGTON: Record<number, number[]> = {
  2013: [4215, 3794, 4317, 2960, 4081, 4269, 4419, 4301, 4192, 4218, 4239, 4408],
  2014: [4180, 3927, 4397, 4130, 4040, 4232, 4327, 4087, 4256, 3814, 4257, 4379],
  2015: [3671, 3834, 4407, 4218, 3696, 3218, 4404, 4398, 4075, 4401, 4217, 4409],
};
// A short answer replaces the month or day it covers. A month may fall this far under its count, and a clock-change
// day under 110 readings fails; each held 117 or more.
const MONTH_SLACK = 150;
const DAY_ROWS = 110;

export default {
  description: "Read from CCO again its corrected clock-change days and Lymington's 2013 to 2015",
  steps: [
    ...Object.keys(LYMINGTON).map((year) => ({
      ingest: `backfill cco 87 ${year} ${+year + 1} --refetch --concurrency 1`,
    })),
    ...Object.entries(FIXED).map(([year, ids]) => ({
      ingest: `backfill cco ${ids.join(",")} ${day(+year)} ${dayAfter(day(+year), 1)} --concurrency 1`,
    })),
    { ingest: "publish" },
    {
      check: "the corrected hours and Lymington's flags read back",
      async verify(store) {
        const reader = errataReader(() => store, store);
        const wrong: string[] = [];
        const hours = (rows: { time: number }[], year: number) =>
          rows.filter(
            (o) => o.time >= clocksGoBack(year) && o.time < clocksGoBack(year) + 7_200_000,
          );
        const check = (rows: { time: number }[], id: string, year: number) => {
          const change = hours(rows, year);
          if (!change.length || repeatedHours(change).length)
            wrong.push(`${id} doesn't hold both hours as ${year}'s clocks go back`);
        };
        for (const [year, ids] of Object.entries(FIXED))
          for (const id of ids) {
            const rows = await reader.levels(`cco/${id}`, day(+year), dayAfter(day(+year), 1));
            check(rows, `cco/${id}`, +year);
            if (rows.length < DAY_ROWS)
              wrong.push(`cco/${id} holds ${rows.length} levels on ${day(+year)}`);
          }
        for (const [key, months] of Object.entries(LYMINGTON)) {
          const year = +key;
          const rows = await reader.levels("cco/87", `${year}-01-01`, `${year + 1}-01-01`);
          check(rows, "cco/87", year);
          months.forEach((expected, month) => {
            const held = rows.filter((o) => new Date(o.time).getUTCMonth() === month).length;
            if (held < expected - MONTH_SLACK)
              wrong.push(
                `cco/87 holds ${held} levels in month ${month + 1} of ${year}, not ${expected}`,
              );
          });
          // CCO has checked these years, so a level it hasn't flagged is one the refetch didn't replace, but in February
          // 2015, which CCO sends with no values, so the store keeps what it held.
          const unread = rows.filter(
            (o) =>
              o.source_flag === Flag.preliminary &&
              !new Date(o.time).toISOString().startsWith("2015-02"),
          ).length;
          if (unread) wrong.push(`cco/87 holds ${unread} levels in ${year} without CCO's flags`);
        }
        if (wrong.length) throw new Error(wrong.join("; "));
        for (const id of [
          "cco-repeated-hour",
          "cco-fill-values",
          "cco-duplicate-stamps",
          "cco-west-bay-floor",
          "cco-lymington-sensor-failures",
        ]) {
          const e = errata.find((x) => x.id === id);
          if (!e?.check) throw new Error(`no erratum ${id} with a check`);
          await e.check(reader, e);
        }
      },
    },
  ],
} satisfies Migration;
