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
        "The adapter skips a row identical to the one before it, so each hour is stored once with the level MEDS gives it. A repeated hour with another level, or a time out of order, still fails the file.",
      evidence:
        "Every hourly CSV of the 24 catalogued gauges, requested ten years at a time on 2026-12-10, about 4.7 million rows: Alert's 46 repeats are the only ones, each next to its first copy and with the same level. GESLA's copy (`gesla/alert-3765-can-meds`) holds one level at each of these hours, and the same levels as the adapter's at all 8,388 hours of 2018 and 8,686 of 2019 the two share.",
      check: async (store, e) => {
        for (const [since, until] of e.days ?? []) {
          const rows = await store.levels("meds/3765", since, until);
          if (!rows.length)
            throw new Error(`the store holds no meds/3765 levels from ${since} to ${until}`);
          const repeated = rows.filter((o, i) => i && o.time <= rows[i - 1]!.time);
          if (repeated.length)
            throw new Error(
              `the store holds meds/3765 at ${new Date(repeated[0]!.time).toISOString()} more than once`,
            );
        }
        const hour = (
          await store.levels("meds/3765", "2019-08-23", dayAfter("2019-08-23", 1))
        ).filter((o) => o.time === Date.parse("2019-08-23T06:00:00Z"));
        if (hour.length !== 1 || Math.abs(hour[0]!.level - 0.57) > 0.0001)
          throw new Error(
            `meds/3765 at 2019-08-23 06:00 is ${hour.map((o) => o.level).join(", ") || "missing"}, not 0.57 m once`,
          );
      },
    },
  ],
  retired: [],
} satisfies ErrataFile;
