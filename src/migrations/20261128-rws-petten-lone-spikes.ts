import { Flag } from "../schema.ts";
import { errataReader } from "../store/errata-reader.ts";
import type { Migration } from "../jobs/migrations.ts";

const STATION = "rws/petten.meetraai3";
/** The values between the spikes of 19 December 2012 19:45 and 20 December 08:05 UTC. */
const BETWEEN = [Date.parse("2012-12-19T19:55:00Z"), Date.parse("2012-12-20T07:55:00Z")] as const;
const SPIKES = ["2012-12-19T19:45:00Z", "2012-12-20T08:05:00Z"].map((t) => Date.parse(t));

export default {
  description: "Stop flagging the water between two spikes at Petten meetraai 03",
  steps: [
    { ingest: "requalify rws petten.meetraai3 2012 2014" },
    {
      check: "the values between the two spikes are released, and the spikes stay suspect",
      async verify(store) {
        const rows = await errataReader(() => store, store).levels(
          STATION,
          "2012-12-19",
          "2012-12-21",
        );
        const between = rows.filter((o) => o.time >= BETWEEN[0] && o.time <= BETWEEN[1]);
        if (between.length < 60)
          throw new Error(`only ${between.length} values between the spikes at ${STATION}`);
        const suspect = between.filter((o) => o.flag >= Flag.suspect).length;
        if (suspect) throw new Error(`${suspect} values between the spikes are still suspect`);
        for (const time of SPIKES)
          if (!((rows.find((o) => o.time === time)?.flag ?? 0) >= Flag.suspect))
            throw new Error(`the spike at ${new Date(time).toISOString()} isn't suspect`);
      },
    },
  ],
} satisfies Migration;
