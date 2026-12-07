import { zeroGap } from "../datums.ts";
import { identicalByData, readMatches } from "../matches.ts";
import { comparable, joinsNoGroup, LINKS, UNLINKS, ZERO_M } from "../same-as.ts";
import { lastWritten, readRows } from "../store/parquet.ts";
import { matchesPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** A list or a map as DuckDB reads it from Parquet. */
const items = (value: unknown): string[] => (value as { items: unknown[] }).items.map(String);
const entries = <T>(value: unknown): [string, T][] =>
  (value as { entries: { key: string; value: T }[] }).entries.map((e) => [e.key, e.value]);

// Links are worked out at publish from the comparisons Monthly already holds, so the rules reach the store at the next
// publish. Compact daily publishes nightly; this publishes now and reads the groups back.
export default {
  description: "Link records that hold the same levels, and refuse links across two gauge zeros",
  touches: ["matches"],
  steps: [
    { ingest: "publish" },
    {
      check:
        "stations that hold the same levels share a group unless a rule keeps them apart, and no group holds two sources' heights for one gauge zero",
      async verify(store) {
        const rows = await readRows(stationsPath(store));
        if (!rows.length) throw new Error("stations.parquet has no stations");
        const byId = new Map(rows.map((r) => [String(r.id), r]));
        const group = (id: string) => [id, ...items(byId.get(id)!.same_as)];
        // Each source's own offsets, as `linkGauges` reads them: a carried one says nothing of the series' zero.
        const zero = (id: string) => {
          const r = byId.get(id)!;
          const from = new Map(entries<string>(r.datums_source));
          return {
            source: String(r.source),
            datum: String(r.datum),
            datums: Object.fromEntries(
              entries<number>(r.datums).filter(([key]) => from.get(key) === "source"),
            ),
          };
        };
        const gap = (a: string, b: string) => {
          const [x, y] = [zero(a), zero(b)];
          return x.source === y.source ? undefined : zeroGap(x, y);
        };
        const decided = new Set(LINKS.flatMap(({ a, b }) => [`${a} ${b}`, `${b} ${a}`]));
        let compared = 0;
        for (const r of rows)
          for (const other of items(r.same_as)) {
            const apart = gap(String(r.id), other);
            if (apart === undefined) continue;
            compared++;
            if (apart > ZERO_M && !decided.has(`${String(r.id)} ${other}`))
              throw new Error(`${String(r.id)} and ${other} place one zero ${apart} m apart`);
          }
        // Both ways: the rule must leave the pairs that agree linked, not unlink every pair it can test.
        if (!compared) throw new Error("no linked pair gives one gauge zero's height twice");

        // Monthly rewrites matches.parquet in its own lane. Pairs it measured after this publish
        // join at the next one, so the groups can only be read against comparisons no newer than they are.
        if ((await lastWritten(matchesPath(store))) > (await lastWritten(stationsPath(store)))) {
          console.log(
            "matches.parquet is newer than stations.parquet: the same-levels test waits for the next publish",
          );
          return;
        }
        const matches = await readMatches(store);
        if (!matches.some(identicalByData))
          throw new Error("matches.parquet holds no pair with the same levels");
        const apart = new Set(UNLINKS.flatMap(({ a, b }) => [`${a} ${b}`, `${b} ${a}`]));
        // What keeps two groups apart whatever their levels: two of a source's stations or two
        // agencies' own gauges, a decision in `UNLINKS`, or two heights for one zero.
        const kept = (a: string, b: string) =>
          group(a).some((x) =>
            group(b).some(
              (y) =>
                !comparable(zero(x), zero(y)) ||
                apart.has(`${x} ${y}`) ||
                (gap(x, y) ?? 0) > ZERO_M,
            ),
          );
        const unlinked = matches.filter((m) => {
          const [a, b] = [byId.get(m.a), byId.get(m.b)];
          if (!identicalByData(m) || !a || !b) return false;
          const alone = (r: typeof a) =>
            joinsNoGroup({ source: String(r.source), source_id: String(r.source_id) });
          return !alone(a) && !alone(b) && !group(m.a).includes(m.b) && !kept(m.a, m.b);
        });
        if (unlinked.length)
          throw new Error(
            `${unlinked.length} pairs hold the same levels and aren't linked, such as ${unlinked[0]!.a} and ${unlinked[0]!.b}`,
          );
      },
    },
  ],
} satisfies Migration;
