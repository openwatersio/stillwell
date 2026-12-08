import type { CheckRow } from "../checks.ts";
import {
  MIN_MONTHS,
  oneWay,
  readingsOf,
  readMatches,
  shiftedByData,
  UNMEASURED,
  type DataMatch,
} from "../matches.ts";
import { MAX_LAG_MIN } from "../reading-lag.ts";
import { lastWritten, readChecks } from "../store/parquet.ts";
import { checksPath, matchesPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** The pair the `usace-relay-clock-offsets` erratum measured by hand: Tendal equals its USGS gauge an hour later. */
export const KNOWN = { a: "usace/MVK.Tendal", b: "usgs/07369500", lag_min: -60 };

/**
 * The pairs the hourly comparison calls shifted whose readings weren't
 * compared: a row `matches` kept from before they were, as it keeps one where
 * a level file or an inventory year is missing, or one whose level file
 * changed between the hourly read and the readings read.
 */
export const uncompared = (matches: DataMatch[]) =>
  matches.filter((m) => shiftedByData(m) && m.reading_months == null).map((m) => `${m.a} ${m.b}`);

/**
 * What's wrong with the `reading_*` columns of `matches`: a pair compared
 * without a reason none was measured, a malformed value, or lags that aren't
 * one offset, and the known pair not confirmed at its lag. A shifted pair not
 * compared yet is one `uncompared` lists; a linked pair of which one copies
 * the other has them too, which this can't tell without the links. A row
 * kept from a build without `reading_on_time` has it null, and a row not
 * compared has every column null.
 */
export function readingProblems(matches: DataMatch[]): string[] {
  const wrong: string[] = [];
  for (const m of matches) {
    const pair = `${m.a} ${m.b}`;
    const r = readingsOf(m);
    if (r.reading_months === null) {
      if (Object.values(r).some((v) => v !== null))
        wrong.push(`${pair} has reading columns with no months measured`);
      continue;
    }
    const count = (n: number | null) => n === null || (Number.isInteger(n) && n >= 0);
    if (!count(r.reading_months) || !count(r.reading_confirmed) || !count(r.reading_on_time))
      wrong.push(
        `${pair} counts ${r.reading_months} months, ${r.reading_confirmed} confirming and ${r.reading_on_time} on time, not whole numbers from 0`,
      );
    if (
      (r.reading_months === 0) !== (r.reading_unmeasured !== null) ||
      (r.reading_unmeasured !== null && !(r.reading_unmeasured in UNMEASURED))
    )
      wrong.push(
        `${pair} has ${r.reading_months} months measured and reason ${r.reading_unmeasured}`,
      );
    const confirmed = r.reading_confirmed ?? 0;
    if (
      r.reading_months === 0
        ? r.reading_confirmed !== null
        : r.reading_confirmed === null || confirmed > r.reading_months
    )
      wrong.push(`${pair} confirms ${r.reading_confirmed} of ${r.reading_months} months`);
    const lags = r.reading_lags;
    if (
      !confirmed !== (lags === null) ||
      !confirmed !== (r.reading_slots_of === null) ||
      !confirmed !== (r.reading_share === null) ||
      !confirmed !== (r.reading_share_zero === null)
    )
      wrong.push(
        `${pair} confirms ${confirmed} months and has lags, minutes or shares only in part`,
      );
    if (r.reading_slots_of !== null && r.reading_slots_of !== m.a && r.reading_slots_of !== m.b)
      wrong.push(`${pair} gives slots of ${r.reading_slots_of}`);
    for (const share of [r.reading_share, r.reading_share_zero])
      if (share !== null && !(share >= 0 && share <= 1))
        wrong.push(`${pair} has a share of ${share}`);
    lags?.forEach(({ slot_min, lag_min }, i) => {
      const ordered =
        Number.isInteger(slot_min) &&
        slot_min >= 0 &&
        slot_min < 60 &&
        (i === 0 || slot_min > lags[i - 1]!.slot_min);
      const lag = Number.isInteger(lag_min) && Math.abs(lag_min) <= MAX_LAG_MIN;
      if (!ordered || !lag) wrong.push(`${pair} has a slot :${slot_min} at ${lag_min} min`);
    });
    const onTime = r.reading_on_time;
    if (
      onTime !== null &&
      (r.reading_months === 0 || !count(onTime) || onTime + confirmed > r.reading_months)
    )
      wrong.push(
        `${pair} is on time in ${onTime} and confirms ${confirmed} of ${r.reading_months} months`,
      );
    if (lags && !oneWay(lags.map((l) => l.lag_min)))
      wrong.push(`${pair} has lags ${lags.map((l) => l.lag_min).join(", ")}, not one offset`);
  }
  const known = matches.find((m) => m.a === KNOWN.a && m.b === KNOWN.b);
  if (!known) wrong.push(`${KNOWN.a} and ${KNOWN.b} weren't compared`);
  else if (
    (known.reading_confirmed ?? 0) < MIN_MONTHS ||
    !known.reading_lags?.every((l) => l.lag_min === KNOWN.lag_min)
  )
    wrong.push(
      `${KNOWN.a} confirms ${known.reading_confirmed} months at ${JSON.stringify(known.reading_lags)}, not ${MIN_MONTHS} at ${KNOWN.lag_min} min`,
    );
  return wrong;
}

/** What's wrong with the `reading_*` columns of `checks`, both ways against `matches`, which they were published from. */
export function checkProblems(checks: CheckRow[], matches: DataMatch[]): string[] {
  const wrong: string[] = [];
  const byPair = new Map(matches.map((m) => [`${m.a} ${m.b}`, m]));
  const blank = readingsOf({} as DataMatch);
  for (const row of checks) {
    const pair = `${row.station} ${row.other}`;
    const m = byPair.get(pair);
    const want = row.finding === "levels_shifted" && m ? readingsOf(m) : blank;
    for (const [key, value] of Object.entries(want))
      if (JSON.stringify(row[key as keyof CheckRow] ?? null) !== JSON.stringify(value))
        wrong.push(
          `${row.finding} ${pair} has ${key} ${JSON.stringify(row[key as keyof CheckRow])}, not ${JSON.stringify(value)}`,
        );
    if (row.finding === "levels_shifted" && !m)
      wrong.push(`levels_shifted ${pair} isn't in matches.parquet`);
  }
  if (
    !checks.some(
      (row) =>
        row.finding === "levels_shifted" &&
        row.station === KNOWN.a &&
        row.other === KNOWN.b &&
        (row.reading_confirmed ?? 0) >= MIN_MONTHS,
    )
  )
    wrong.push(`checks.parquet has no confirmed levels_shifted row for ${KNOWN.a} and ${KNOWN.b}`);
  return wrong;
}

const fail = (file: string, wrong: string[]) => {
  if (wrong.length)
    throw new Error(
      `${wrong.length} problems in ${file}, such as: ${wrong.slice(0, 5).join("; ")}`,
    );
};

// A shifted pair's readings are compared by `matches`, which Monthly runs, and publish carries them to its
// levels_shifted row. This measures every pair again now and publishes, so the check reads both files this build wrote.
export default {
  description:
    "Compare the readings of pairs whose levels agree only at a shift of hours, slot by slot of the hour",
  touches: ["matches"],
  steps: [
    { ingest: "matches --concurrency 16", timeout: 300 },
    { ingest: "publish" },
    {
      check:
        "every shifted pair compared has its readings measured or a reason they couldn't be, and one whose readings weren't compared is listed, each lag is well formed and the lags of a pair one offset, Tendal confirms at -60 min, and checks.parquet carries the same values",
      async verify(store) {
        const matches = await readMatches(store);
        fail("matches.parquet", readingProblems(matches));
        // A pair whose readings weren't compared waits for a run that reads its files. Tendal confirming
        // shows this run compared them.
        const kept = uncompared(matches);
        if (kept.length)
          console.log(
            `Readings not compared for ${kept.length} shifted pairs, which wait for a run that reads their files, such as ${kept.slice(0, 5).join("; ")}`,
          );
        // Monthly rewrites matches.parquet in its own lane, and checks.parquet carries it only from the next publish.
        if ((await lastWritten(matchesPath(store))) > (await lastWritten(checksPath(store)))) {
          console.log(
            "matches.parquet is newer than checks.parquet: the levels_shifted rows wait for the next publish",
          );
          return;
        }
        fail("checks.parquet", checkProblems(await readChecks(checksPath(store)), matches));
      },
    },
  ],
} satisfies Migration;
