import { dayAfter, type ErrataFile } from "../../errata.ts";

export default {
  errata: [
    {
      id: "meds-repeated-hours",
      stations: ["meds/3765"],
      days: [
        ["2018-11-08", "2018-11-10"],
        ["2019-08-23", "2019-08-25"],
        ["2019-08-30", "2019-08-31"],
      ],
      handling: "dropped",
      error:
        "Alert's hourly CSV gives some hours twice, on consecutive rows with the same level: 24 hours on 8 and 9 November 2018, 21 on 23 and 24 August 2019 and one on 30 August 2019. 2019-08-23 06:00 reads 0.57 m on two rows, then 07:00 reads 0.59 m on two rows.",
      response:
        "On these days at Alert, the adapter skips a row identical to the one before it, so each hour is stored once with the level MEDS gives it. A repeated hour with another level, a repeat anywhere else, or a time out of order fails the file.",
      evidence:
        "Every hourly CSV of the 24 catalogued gauges, requested ten years at a time on 2026-12-10, about 4.7 million rows: Alert's 46 repeats are the only ones, each next to its first copy and with the same level. GESLA's copy (`gesla/alert-3765-can-meds`) holds one level at each of these hours, and the same levels as the adapter's at all 8,388 hours of 2018 and 8,686 of 2019 the two share.",
      check: async (store, e) => {
        // MEDS gives a level for every hour of these days, the repeated ones included.
        for (const [since, until] of e.days ?? []) {
          const rows = await store.levels("meds/3765", since, until);
          const hours = (Date.parse(`${until}T00:00Z`) - Date.parse(`${since}T00:00Z`)) / 3_600_000;
          if (rows.length !== hours)
            throw new Error(
              `the store holds ${rows.length} meds/3765 levels from ${since} to ${until}, not one for each of ${hours} hours`,
            );
        }
        const levels = await store.levels("meds/3765", "2019-08-23", dayAfter("2019-08-23", 1));
        for (const [time, level] of [
          ["2019-08-23T06:00:00Z", 0.57],
          ["2019-08-23T07:00:00Z", 0.59],
        ] as const) {
          const stored = levels.find((o) => o.time === Date.parse(time));
          if (!stored || Math.abs(stored.level - level) > 0.0001)
            throw new Error(
              `meds/3765 at ${time} is ${stored?.level ?? "missing"}, not ${level} m`,
            );
        }
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
