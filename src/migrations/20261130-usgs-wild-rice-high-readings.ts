import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

// usgs/05051530 holds ten readings of 399.5075 m, from 16:00 to 18:15 UTC on 12 November 2026, that USGS has
// withdrawn. A backfill replaces every stored reading in a month it fetches, so one of 2026 leaves what USGS serves.
// The station's 2026 readings start on 1 October. On 30 November USGS served every one but the ten, 5,721 up to the
// 29th, so far fewer means a short reply: dispatch the backfill again before retrying, which reruns only the check.
export default {
  description: "Remove the ten readings USGS withdrew at the Red River near Wild Rice",
  steps: [
    { ingest: "backfill usgs 05051530 2026 2027 --refetch" },
    {
      check:
        "usgs/05051530 holds no level from 16:00 to 18:15 on 12 November 2026, and its other readings",
      async verify(store) {
        const levels = await errataReader(() => store, store).levels(
          "usgs/05051530",
          "2026-10-01",
          "2026-11-30",
        );
        const [from, to] = [Date.parse("2026-11-12T16:00:00Z"), Date.parse("2026-11-12T18:30:00Z")];
        const inside = levels.filter((o) => o.time >= from && o.time < to);
        if (inside.length)
          throw new Error(`usgs/05051530 still holds ${inside.length} of the ten readings' times`);
        if (levels.length < 5700)
          throw new Error(
            `usgs/05051530 holds ${levels.length} levels from 1 October to 29 November, not at least 5700`,
          );
      },
    },
    { ingest: "publish" },
  ],
} satisfies Migration;
