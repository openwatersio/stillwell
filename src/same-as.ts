import { zeroGap } from "./datums.ts";
import {
  differsByData,
  identicalByData,
  MATCH_KM,
  sameByData,
  shiftedByData,
  type DataMatch,
} from "./matches.ts";
import type { Station } from "./schema.ts";
import { isDropped } from "./sources/gesla/dropped.ts";
import { nameScore } from "./names.ts";
import { distanceKm as km, reportedKm } from "./stats.ts";

/**
 * Which series in the store share a gauge, and which of them to use. A link
 * comes from one of:
 *
 * - **an adapter**, from an ID the source gives: BSH names each gauge's
 *   PEGELONLINE series, UHSLC's documentation files name the originator's
 *   station number, GESLA's CMEMS file names start with the platform code
 *   CMEMS's series goes by (`geslaCmems`) and its TTW file names hold LINZ's
 *   gauge code (`geslaLinz`), and a source links its own series of one gauge (UHSLC's
 *   versions, RWS's twins, a CRMS site's series as its gauge
 *   moved). A link to a station another source lists more than
 *   `ID_KM` away is dropped and reported, as a wrong ID, unless the two
 *   stations' levels agree (`sameByData`), which shows the position is what's wrong.
 * - **nearness and name**: two stations of different sources within `NEAR_KM`
 *   whose names share an identifying word and name the same side of any dam or
 *   lock. Never name alone, never within one source, since a source's own
 *   neighbors (two sides of a lock, a gauge and its backup) are its to link,
 *   and never across a `SEPARATE` pair.
 * - **a copy's best match**: a redistributor rounds positions, so a station
 *   that copies another agency's gauge, and whose adapter didn't name the
 *   original by a link that held, is linked to the station in each other source within `COPY_KM`
 *   of the same kind (where both say) that shares the most words with it, the
 *   nearest among equals, unless an equally named one more than 100 m away,
 *   which its source doesn't link to the first, leaves it in doubt.
 * - **levels**: two stations whose hourly levels are the same over
 *   `MIN_MONTHS` months (`identicalByData`), whatever their names, sources,
 *   water or positions, among the pairs `matches` compares, since only one
 *   record held twice reads so; or two
 *   within `MATCH_KM`, on water that carries a tide, whose levels agree within
 *   `SAME_GAUGE` (`sameByData`), never across a `SEPARATE` pair, and within
 *   one source only for an `ASSEMBLED` one (`matches.parquet`, from
 *   `src/matches.ts`).
 * - **`LINKS`**, an explicit decision, for pairs whose records never overlap
 *   or that the rules above miss.
 *
 * Linked stations form a group, and each lists every other in `same_as`. A
 * link by levels, nearness or copy that would put two stations of one source in a
 * group is skipped, since one of them is likelier another gauge nearby
 * (except for an `ASSEMBLED` source). The exception is a link by identical
 * levels where each of the source's two stations is identical to one record
 * among the groups, and every compared pair across them agrees: there the
 * source lists one record under two IDs, as when a gauge is renumbered. No link but a decision joins two series that
 * place the same gauge zero more than `ZERO_M` apart (`zeroGap`), and
 * no link may join two stations listed in `UNLINKS`. All are reported.
 * `preferred` names the group's series to use for observed levels, by `rank`.
 */

/** A decision on a pair of stations, with why. */
export interface Decision {
  a: string;
  b: string;
  note: string;
}

/** Pairs that share a gauge the rules below miss. */
export const LINKS: Decision[] = [
  {
    a: "gesla/degerby-deg-fin-cmems",
    b: "gesla/foglo_degerby-134252-fin-fmi",
    note: "CMEMS's copy of FMI's Föglö Degerby gauge, which CMEMS names as originator, 0.3 km apart. The cross-station checks (scripts/cross-check.ts, November 2026) find them 0.9 cm RMS apart in a usual month; on the hour, 48% of 29,924 shared hours agree within 5 mm once their 11 cm datum difference is removed, so the two are processed differently, though FMI runs no other gauge there. One source's two records, so nearness doesn't link them.",
  },
  {
    a: "bodc/ptb",
    b: "ea/E72624",
    note: "The National Tide Gauge Network's Portbury gauge, which the EA names Avonmouth Portbury and places 2 km east; its other listing of the gauge, E72623, is 70 m from BODC's position. Both are in chart datum with a mean level about 7.4 m. BODC flags its whole record improbable, so its record counts as zero length in `rank` and the EA's series is preferred, and so is the mAOD series E72639, which names E72624 as its twin and joins the group.",
  },
  {
    a: "gesla/wangeroogetg-wan-deu-cmems",
    b: "pegelonline/9420040",
    note: "CMEMS's copy of WSV's Wangerooge West gauge, though CMEMS places it 40 m from Wangerooge Nord: 302 of the 316 months both hold from December 1999 agree within 10 mm RMS, most to the millimeter, 5.05 m below PEGELONLINE's gauge zero, its NHN offset; the rest hold CMEMS's stuck readings. Nord differs by 101 mm RMS in the median month, and in all but one month by more than 10 mm. West is 5.2 km away, beyond the copy rule's 2 km. Since November 2026 West reads tidal and their levels agree within 6 mm RMS, so the levels rule links them too, but only while West's verdict holds: a failed sensor's held values, as in October 2026 (erratum `pegelonline-wangerooge-west-2026-dropout`), can make it read not tidal again and drop that link. This decision keeps the pair linked then, and keeps the TICON inventory matching the record to West rather than to Nord at CMEMS's position.",
  },
  {
    a: "cmems/IJgeulstroompaal1TG",
    b: "cmems/IJmondstroompaalTG",
    note: "CMEMS's two records of RWS's IJgeul 1 gauge: all 50 months both hold, August 2014 to November 2018, agree within 1 cm RMS, and all but 7 of their 35,325 shared hours within 5 mm. They are 139 m apart, beyond `NEAR_KM`, so two stations of one source are compared only while this links them.",
  },
  {
    a: "usace/MVK.Tendal",
    b: "usgs/07369500",
    note: "The Vicksburg District's relay of USGS's Tensas River at Tendal gauge: 95% of its 2026 readings equal USGS's an hour later (erratum `usace-relay-clock-offsets`). CWMS places it 4.4 km from USGS's position, too far for the copy rule.",
  },
];

/** Pairs that don't share a gauge, though a rule links them. */
export const UNLINKS: Decision[] = [
  {
    a: "gesla/crms0128-crms0128-usa-crms",
    b: "crms/CRMS0128-H01",
    note: "GESLA's CRMS0128 record, October 2013 to April 2025, is the site's marsh well (CRMS0128-W01) throughout, an hour early (erratum `gesla-crms0128-marsh-well`). The site's surface-water gauge, H01, ends in October 2012, 25 m away.",
  },
];

/** Stations chosen as their group's preferred series, with why. */
export const PREFER: Record<string, string> = {
  "uhslc/071":
    "LINZ's Wellington reference gauge, which LINZ's README for its tsunami gauge says to use for long-term analysis. Both sensors at the tsunami gauge (linz/WLGT) move against it by tenths of a metre, in turn (erratum `linz-wellington-drift`).",
};

/**
 * Whether a station's series is a copy of another agency's gauge, by source,
 * so the originator's own series comes first. A station carries its list's
 * own fields, such as UHSLC's `contributor`, alongside the shared ones.
 */
const REDISTRIBUTED: Record<string, (s: Station & { contributor?: string | null }) => boolean> = {
  // UHSLC runs some gauges itself; the rest it collects from their agencies.
  uhslc: (s) => s.contributor !== "University of Hawaii Sea Level Center",
  // REFMAR republishes some of UHSLC's under names ending in "UHSLC".
  refmar: (s) => /\bUHSLC\b/.test(s.name),
  // GESLA assembles other agencies' records.
  gesla: () => true,
  // Copernicus Marine's In Situ TAC relays national networks' gauges.
  cmems: () => true,
};

export function redistributed(s: Station): boolean {
  return REDISTRIBUTED[s.source]?.(s) ?? false;
}

/**
 * Sources whose series is the copy when they share a gauge with another:
 * USACE districts relay the satellite transmissions of gauges USGS runs, and
 * USGS relays a few of CRMS's gauges in real time, named for them.
 */
const COPIES: Record<string, string> = { usace: "usgs", usgs: "crms" };

/**
 * Whether `a`'s series is a copy of `b`'s gauge, as `rank` reads a pair: a
 * redistributor's record beside one that isn't, or a relay of `b`'s source
 * (`COPIES`).
 */
export function isCopyOf(a: Station, b: Station): boolean {
  return relays(a, b) || (redistributed(a) && !redistributed(b));
}

/** Whether `a`'s source relays the gauges of `b`'s (`COPIES`). */
export function relays(a: Pick<Station, "source">, b: Pick<Station, "source">): boolean {
  return COPIES[a.source] === b.source;
}

/** The stations in a group that copy another member's gauge, by `COPIES`. */
function copiesIn(group: Station[]): Set<string> {
  const sources = new Set(group.map((s) => s.source));
  return new Set(group.filter((s) => sources.has(COPIES[s.source] ?? "")).map((s) => s.id));
}

/**
 * Sources that assemble other agencies' records, often several of one gauge
 * (GESLA has NOAA's, UHSLC's and CMEMS's copies of many), so two of their
 * stations in a group are two copies, not two gauges, and don't keep groups apart.
 * Two CMEMS stations are two gauges, but for a few gauges it lists twice, which `LINKS` joins.
 */
const ASSEMBLED = new Set(["gesla"]);

/**
 * Source pairs whose agencies each run their own gauges, so two of their
 * stations at one pier are separate instruments that check each other, never
 * one gauge. Only an ID or an entry in `LINKS` joins them.
 */
const SEPARATE = new Set(["coops~usgs", "coops~usace", "jma~jodc"]);

function separate(a: Pick<Station, "source">, b: Pick<Station, "source">): boolean {
  return a.source === b.source || SEPARATE.has([a.source, b.source].sort().join("~"));
}

/** Whether two stations' levels may link them: not `separate`, but for two of an `ASSEMBLED` source. */
export function comparable(a: Pick<Station, "source">, b: Pick<Station, "source">): boolean {
  return !separate(a, b) || (a.source === b.source && ASSEMBLED.has(a.source));
}

/** Farthest apart two stations matched by nearness and name can be. */
export const NEAR_KM = 0.1;

/** Farthest a copy's station can be from the original's, since redistributors round positions. */
export const COPY_KM = 2;

/** Farthest apart two stations an ID links across sources can be before the ID is taken as wrong. */
export const ID_KM = 10;

/** Farthest apart, in meters, two series of one gauge can place the zero both name. */
export const ZERO_M = 0.05;

/** A series still reporting has a value within this long. */
const REPORTING_MS = 366 * 86_400_000;

export type How = "id" | "data" | "near" | "copy" | "manual";

export interface LinkReport {
  /** Links made, by `<source>~<source>` (sorted) and how. */
  pairs: Record<string, Partial<Record<How, number>>>;
  /** Links and decisions dropped: to a station no list has, or too far away, with how far (NaN where either has no position). */
  dropped: { from: string; to: string; reason: string; km?: number }[];
  /** Links found but not made, since they'd join what the rules keep apart. */
  skipped: { a: string; b: string; how: How; reason: string }[];
  /**
   * Groups with two stations more than `ID_KM` apart, or one without a position:
   * likelier links chained across two gauges than one gauge, worth a look. A
   * source's own link and a `LINKS` decision have no distance limit, so one alone can do it.
   */
  wide: string[][];
  /** Pairs in one group whose levels say two gauges (`differsByData`), with how they're linked: directly, or through the group. */
  disagree: (DataMatch & { how: How | "group" })[];
  /**
   * Pairs whose levels agree only with one clock moved by whole hours (`shiftedByData`): a likely erratum.
   * `how` is the pair's own link, `group` where only other links join them, and null where they're in no group together.
   */
  shifted: (DataMatch & { how: How | "group" | null })[];
  /** Each pair an ID names more than `ID_KM` apart, linked or not, which `matches` compares so levels can vouch for the ID. */
  far: [string, string][];
}

/** Why an ID link was dropped as too far, with the distance, NaN where either station has no position. */
function tooFar(a: Station, b: Station): { reason: string; km: number } {
  const d = reportedKm(a, b);
  return {
    reason: Number.isFinite(d) ? `${Math.round(d)} km apart` : "one has no position",
    km: d,
  };
}

/** The order links join groups in: `LINKS` first, inferred ones last. */
const ORDER: How[] = ["manual", "id", "data", "near", "copy"];

/**
 * Whether a pair's levels link it: the same values, or levels that agree where the two
 * are `comparable` and within `MATCH_KM` now, as when compared, so a station that moved
 * away isn't linked by levels that only agree, and neither measures non-tidal, since on a
 * pool or a lake two gauges can agree within 1 cm.
 */
export function linkedByLevels(m: DataMatch, a: Station, b: Station): boolean {
  return (
    identicalByData(m) ||
    (sameByData(m) &&
      comparable(a, b) &&
      km(a, b) <= MATCH_KM &&
      a.tidal !== false &&
      b.tidal !== false)
  );
}

/** Whether a station joins no group: a GESLA record whose values are another gauge's (`isDropped`). */
export const joinsNoGroup = (s: Pick<Station, "source" | "source_id">): boolean =>
  s.source === "gesla" && isDropped(s.source_id);

/**
 * Link every station to the others sharing its gauge, and name each group's
 * preferred series. A station with no links is its own preferred series.
 */
export function linkGauges<T extends Station>(
  stations: T[],
  now = new Date(),
  usable: Map<string, number> = new Map(),
  matches: DataMatch[] = [],
): { stations: (T & { preferred: string })[]; report: LinkReport } {
  const byId = new Map(stations.map((s) => [s.id, s]));
  const alone = new Set(stations.filter(joinsNoGroup).map((s) => s.id));
  const linkable = stations.filter((s) => !alone.has(s.id));
  const edges = new Map<string, How>();
  const dropped: LinkReport["dropped"] = [];
  const skipped: LinkReport["skipped"] = [];
  const add = (a: string, b: string, how: How) => {
    const key = pairKey(a, b);
    if (a !== b && !edges.has(key) && !alone.has(a) && !alone.has(b)) edges.set(key, how);
  };

  for (const { a, b } of LINKS)
    if (alone.has(a) || alone.has(b))
      dropped.push({ from: a, to: b, reason: "LINKS names a GESLA record that isDropped finds" });
    else if (byId.has(a) && byId.has(b)) add(a, b, "manual");
    else dropped.push({ from: a, to: b, reason: "LINKS names no such station" });
  for (const { a, b } of UNLINKS)
    if (!byId.has(a) || !byId.has(b))
      dropped.push({ from: a, to: b, reason: "UNLINKS names no such station" });
  for (const id of Object.keys(PREFER))
    if (!byId.has(id)) dropped.push({ from: id, to: id, reason: "PREFER names no such station" });
  const matchOf = new Map(matches.map((m) => [pairKey(m.a, m.b), m]));
  /**
   * Whether a pair's levels vouch for an ID whatever the positions say: the same values, or
   * agreement on water that carries a tide, since two gauges on one pool or lake agree too.
   */
  const vouched = (a: T, b: T) => {
    const m = matchOf.get(pairKey(a.id, b.id));
    return (
      m !== undefined &&
      (identicalByData(m) || (sameByData(m) && a.tidal !== false && b.tidal !== false))
    );
  };
  const far: LinkReport["far"] = [];
  /** Whether an ID names a station close enough, or one whose levels vouch for it; a far one is compared next. */
  const near = (from: T, to: T) => {
    const d = reportedKm(from, to);
    if (d <= ID_KM) return true;
    // Only a position that is a number, and too far: one that isn't can't be vouched for.
    if (Number.isFinite(d)) {
      far.push([from.id, to.id]);
      if (vouched(from, to)) return true;
    }
    dropped.push({ from: from.id, to: to.id, ...tooFar(from, to) });
    return false;
  };
  /** How far apart two sources' series place one gauge zero, where past `ZERO_M`: one gauge has one zero. */
  const zeros = (a: T, b: T) => {
    const gap = a.source === b.source ? undefined : zeroGap(a, b);
    return gap !== undefined && gap > ZERO_M ? gap : undefined;
  };
  const refused = (a: T, b: T, gap: number) =>
    `${a.id} and ${b.id} place the ${a.datum} zero ${gap} m apart`;
  /** The stations whose own `same_as` named another source's, by pair. */
  const namers = new Map<string, Set<string>>();
  for (const s of linkable)
    for (const other of s.same_as) {
      const target = byId.get(other);
      if (!target) dropped.push({ from: s.id, to: other, reason: "no such station" });
      else if (alone.has(other))
        dropped.push({ from: s.id, to: other, reason: "a GESLA record that isDropped finds" });
      // A position that isn't a number can't vouch for an ID either.
      else if (target.source !== s.source && !near(s, target)) continue;
      // An ID to another gauge's zero names no original, so the copy may still be matched.
      else if (zeros(s, target) !== undefined)
        skipped.push({
          a: s.id,
          b: other,
          how: "id",
          reason: refused(s, target, zeros(s, target)!),
        });
      else {
        add(s.id, other, "id");
        if (target.source !== s.source)
          (
            namers.get(pairKey(s.id, other)) ??
            namers.set(pairKey(s.id, other), new Set()).get(pairKey(s.id, other))!
          ).add(s.id);
      }
    }
  for (const [s, target] of [...geslaCmems(linkable), ...geslaLinz(linkable)])
    if (near(s, target)) add(s.id, target.id, "id");
  /** Both of a match's stations are listed and may join a group. */
  const listed = (m: DataMatch) =>
    byId.has(m.a) && byId.has(m.b) && !alone.has(m.a) && !alone.has(m.b);
  /** By pair, the RMS of a link by levels, which orders them: the best agreement joins first. */
  const agreement = new Map<string, number>();
  /** The pairs whose levels are one record's (`identicalByData`). */
  const identical = new Set<string>();
  for (const m of matches) {
    if (!listed(m)) continue;
    const [a, b] = [byId.get(m.a)!, byId.get(m.b)!];
    if (identicalByData(m)) identical.add(pairKey(m.a, m.b));
    if (linkedByLevels(m, a, b)) {
      add(m.a, m.b, "data");
      // Only for a link by levels: an ID or a decision for the pair keeps its own order.
      if (edges.get(pairKey(m.a, m.b)) === "data") agreement.set(pairKey(m.a, m.b), m.rms_m);
    }
  }
  for (const [a, b] of nearPairs(linkable)) add(a.id, b.id, "near");
  // A copy whose adapter named its original, by a link that held, needs no
  // guess. Only the station that named it: one another source's copy names,
  // as GESLA names UHSLC's series, may still be a copy to match.
  const named = new Set<string>();
  const unlinked = new Set(UNLINKS.map(({ a, b }) => pairKey(a, b)));
  for (const [key, ids] of namers) if (!unlinked.has(key)) for (const id of ids) named.add(id);
  for (const [a, b] of copyPairs(linkable, named)) add(a.id, b.id, "copy");

  // Union-find, with each group's members kept so a merge can be refused.
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const p = parent.get(id);
    if (!p || p === id) return id;
    const r = root(p);
    parent.set(id, r);
    return r;
  };
  const members = new Map<string, T[]>(stations.map((s) => [s.id, [s]]));
  const apart = UNLINKS.map(({ a, b }) => [a, b] as const);
  const pairs: LinkReport["pairs"] = {};
  const ordered = [...edges]
    .map(([key, how]) => {
      const [a, b] = key.split("\n").map((id) => byId.get(id)!) as [T, T];
      return { a, b, how, d: km(a, b), rms: agreement.get(key) ?? 0 };
    })
    // Best agreement first among links by levels, nearest first within each kind, then by ID,
    // so which of two rival links wins doesn't depend on list order.
    .sort(
      (x, y) =>
        ORDER.indexOf(x.how) - ORDER.indexOf(y.how) ||
        x.rms - y.rms ||
        x.d - y.d ||
        pairKey(x.a.id, x.b.id).localeCompare(pairKey(y.a.id, y.b.id)),
    );
  const count = (a: T, b: T, how: How) => {
    const counts = (pairs[[a.source, b.source].sort().join("~")] ??= {});
    counts[how] = (counts[how] ?? 0) + 1;
  };
  for (const { a, b, how } of ordered) {
    const ra = root(a.id);
    const rb = root(b.id);
    if (ra === rb) {
      count(a, b, how);
      continue;
    }
    const ga = members.get(ra)!;
    const gb = members.get(rb)!;
    const ids = (g: T[]) => new Set(g.map((s) => s.id));
    const [ia, ib] = [ids(ga), ids(gb)];
    const unlinked = apart.find(([x, y]) => (ia.has(x) && ib.has(y)) || (ia.has(y) && ib.has(x)));
    if (unlinked) {
      skipped.push({ a: a.id, b: b.id, how, reason: `UNLINKS ${unlinked.join(" ")}` });
      continue;
    }
    // One gauge has one zero, whatever names or IDs say. Checked across the whole of both
    // groups, as the clashes below are, so a station without offsets can't bridge two zeros.
    const split =
      how === "manual"
        ? undefined
        : ga.flatMap((x) => gb.filter((y) => zeros(x, y) !== undefined).map((y) => [x, y]))[0];
    if (split) {
      const [x, y] = split as [T, T];
      skipped.push({ a: a.id, b: b.id, how, reason: refused(x, y, zeros(x, y)!) });
      continue;
    }
    // Checked across the whole of both groups, so a third station can't bridge them.
    if (how === "data" || how === "near" || how === "copy") {
      const clashes = ga.flatMap((x) =>
        gb.filter((y) => separate(x, y) && !ASSEMBLED.has(x.source)).map((y) => [x, y]),
      );
      // One record under two of a source's IDs, as when a gauge is renumbered: identical levels
      // join the groups, each of the source's two is identical to one record among them, and no
      // pair across the groups says otherwise.
      const same = (p: T, q: T) => p === q || identical.has(pairKey(p.id, q.id));
      const twice =
        how === "data" &&
        identical.has(pairKey(a.id, b.id)) &&
        clashes.every(
          ([x, y]) =>
            x!.source === y!.source && [...ga, ...gb].some((z) => same(x!, z) && same(y!, z)),
        ) &&
        ga.every((x) =>
          gb.every((y) => {
            const m = matchOf.get(pairKey(x.id, y.id));
            return !m || sameByData(m);
          }),
        );
      const clash = twice ? undefined : clashes[0];
      if (clash) {
        const [x, y] = clash as [T, T];
        const reason =
          x.source === y.source
            ? `would join two ${x.source} stations`
            : `would join ${x.source} and ${y.source}, which run separate gauges`;
        skipped.push({ a: a.id, b: b.id, how, reason });
        continue;
      }
    }
    parent.set(rb, ra);
    members.set(ra, [...ga, ...gb]);
    members.delete(rb);
    count(a, b, how);
  }
  const preferredOf = new Map<string, string>();
  const wide: string[][] = [];
  for (const [r, group] of members) {
    const copies = copiesIn(group);
    preferredOf.set(
      r,
      group.reduce((best, s) => (rank(s, best, now, copies, usable) < 0 ? s : best)).id,
    );
    const placed = (s: T) => Number.isFinite(s.lat) && Number.isFinite(s.lon);
    if (
      !group.every(placed) ||
      group.some((a, i) => group.slice(i + 1).some((b) => km(a, b) > ID_KM))
    )
      wide.push(group.map((s) => s.id).sort());
  }
  return {
    stations: stations.map((s) => ({
      ...s,
      same_as: members
        .get(root(s.id))!
        .map((o) => o.id)
        .filter((id) => id !== s.id)
        .sort(),
      preferred: preferredOf.get(root(s.id))!,
    })),
    report: {
      pairs,
      dropped,
      skipped,
      wide,
      disagree: matches
        .filter((m) => differsByData(m) && listed(m) && root(m.a) === root(m.b))
        .map((m) => ({ ...m, how: edges.get(pairKey(m.a, m.b)) ?? "group" })),
      shifted: matches
        .filter((m) => shiftedByData(m) && listed(m))
        .map((m) => ({
          ...m,
          how: root(m.a) === root(m.b) ? (edges.get(pairKey(m.a, m.b)) ?? "group") : null,
        })),
      far,
    },
  };
}

/**
 * GESLA's CMEMS records paired with CMEMS's station of the same platform:
 * GESLA names each record's file for the platform code, CMEMS's station ID,
 * with SHOM's `_<n>minute` where the record is one interval's file.
 */
export function geslaCmems<T extends Station>(stations: T[]): [T, T][] {
  const byCode = new Map(
    stations.filter((s) => s.source === "cmems").map((s) => [s.source_id.toLowerCase(), s]),
  );
  return stations.flatMap((s): [T, T][] => {
    const code = /^gesla\/(.+)-[^-]+-[a-z]{3}-cmems$/.exec(s.id)?.[1]?.replace(/_\d+minute$/, "");
    const target = code === undefined ? undefined : byCode.get(code);
    return target ? [[s, target]] : [];
  });
}

/**
 * GESLA's TTW records paired with LINZ's gauge of the same code: GESLA names
 * each record's file for the code LINZ's gauge goes by, in lower case.
 */
export function geslaLinz<T extends Station>(stations: T[]): [T, T][] {
  const byCode = new Map(
    stations.filter((s) => s.source === "linz").map((s) => [s.source_id.toLowerCase(), s]),
  );
  return stations.flatMap((s): [T, T][] => {
    const code = /^gesla\/.+-([^-]+)-nzl-ttw$/.exec(s.id)?.[1];
    const target = code === undefined ? undefined : byCode.get(code);
    return target ? [[s, target]] : [];
  });
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

/**
 * Negative when `a` is the better series for the gauge's observed levels: a
 * choice in `PREFER`; one with levels; one with a record in the store, from the
 * bounds' `first` and `last` or a row in the inventory (`usable`), so a station
 * that lists levels but holds none never outranks one that does; one whose
 * terms allow commercial use, so the API can serve it before tokens exist; one not from an assembled
 * collection (`ASSEMBLED`), which is the fallback; one still reporting; the
 * originator's over a copy (a redistributor's, or one of `copies`, the
 * group's `COPIES` stations); the longer record in the store, its span from `first` to
 * `last` times its share of values not flagged suspect or bad (`usable`, by ID,
 * from the inventory, or whole where unknown); the finer interval; then the
 * lower ID, so equals always break the same way.
 */
export function rank(
  a: Station,
  b: Station,
  now = new Date(),
  copies: Set<string> = new Set(),
  usable: Map<string, number> = new Map(),
): number {
  const copy = (s: Station) => redistributed(s) || copies.has(s.id);
  const levels = (s: Station) => s.products.includes("levels");
  // The bounds lag a first backfill until compaction, which the inventory doesn't. A station whose files hold only
  // values flagged bad, as a year of fill is, holds no record.
  const stored = (s: Station) =>
    (Number.isFinite(Date.parse(s.first ?? "")) && Number.isFinite(Date.parse(s.last ?? ""))) ||
    (usable.get(s.id) ?? 0) > 0;
  const reporting = (s: Station) =>
    s.status === "active" && s.last !== null && now.getTime() - Date.parse(s.last) < REPORTING_MS;
  const span = (s: Station) => {
    const ms = s.first && s.last ? Date.parse(s.last) - Date.parse(s.first) : 0;
    return Number.isFinite(ms) ? ms * (usable.get(s.id) ?? 1) : 0;
  };
  const tests: [boolean | number, boolean | number][] = [
    [a.id in PREFER, b.id in PREFER],
    [levels(a), levels(b)],
    [stored(a), stored(b)],
    [a.commercial_use, b.commercial_use],
    [!ASSEMBLED.has(a.source), !ASSEMBLED.has(b.source)],
    [reporting(a), reporting(b)],
    [!copy(a), !copy(b)],
    [span(a), span(b)],
    [-(a.interval_s ?? Infinity), -(b.interval_s ?? Infinity)],
  ];
  for (const [x, y] of tests) if (x !== y) return Number(y) - Number(x) < 0 ? -1 : 1;
  return a.id.localeCompare(b.id);
}

/**
 * Words that say which side of a dam, lock, weir or barrier a gauge reads: two
 * gauges there sit meters apart at different levels, so their names must
 * agree. PEGELONLINE's `OP` and `UP` are Oberpegel and Unterpegel, upstream
 * and downstream; its `BP` and `AP` the inner and outer gauge of a barrier.
 */
const SIDES: Record<string, string> = Object.fromEntries(
  Object.entries({
    up: "upper above abv headwater hw pool inflow oberwasser ow op oberpegel boven bovenstrooms",
    down: "lower below blw bl tailwater tw outflow outlet unterwasser uw up unterpegel beneden benedenstrooms",
    in: "binnen binnenpegel bp innen",
    out: "aussen aussenpegel ap buiten",
  }).flatMap(([side, words]) => words.split(" ").map((w) => [w, side])),
);

/** Compass words, which name a side only as a name's last word, as in "Control Structure - West". */
const COMPASS: Record<string, string> = {
  north: "n",
  nth: "n",
  nord: "n",
  south: "s",
  sth: "s",
  sud: "s",
  east: "e",
  ost: "e",
  west: "w",
};

function sides(name: string): string {
  const words = name
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    // A trailing code such as "(76010)" isn't the name's last word.
    .replace(/\(\d+\)\s*$/, "")
    .split(/[^a-z]+/)
    .filter(Boolean);
  const found = new Set(words.map((w) => SIDES[w]).filter(Boolean));
  const last = COMPASS[words.at(-1) ?? ""];
  if (last) found.add(last);
  return [...found].sort().join();
}

/** Pairs of stations from different sources close enough, and named alike, to be one gauge. */
export function nearPairs<T extends Station>(stations: T[]): [T, T][] {
  // Sorted by latitude, a station need only be checked against those just after it.
  const located = stations
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .sort((a, b) => a.lat - b.lat);
  const window = NEAR_KM / 111;
  const pairs: [T, T][] = [];
  for (let i = 0; i < located.length; i++) {
    const a = located[i]!;
    for (let j = i + 1; j < located.length && located[j]!.lat - a.lat <= window; j++) {
      const b = located[j]!;
      if (!separate(a, b) && km(a, b) <= NEAR_KM && alike(a, b)) pairs.push([a, b]);
    }
  }
  return pairs;
}

/** Whether two names share an identifying word and name the same side of any structure. */
function alike(a: Station, b: Station): boolean {
  return nameScore(a.name, b.name).identifying > 0 && sides(a.name) === sides(b.name);
}

/** Each copied station with its original's best match in every other source (see the top). */
export function copyPairs<T extends Station>(
  stations: T[],
  named: Set<string> = new Set(),
): [T, T][] {
  const pairs: [T, T][] = [];
  const window = COPY_KM / 111;
  for (const copy of stations.filter((s) => redistributed(s) && !named.has(s.id))) {
    const candidates = stations
      .filter((s) => !separate(copy, s) && Math.abs(s.lat - copy.lat) <= window)
      .map((s) => ({ s, d: km(copy, s) }))
      .filter(
        // A town's name is shared by its streams, so a coastal copy matches no river.
        (c) =>
          c.d <= COPY_KM && alike(copy, c.s) && !(copy.kind && c.s.kind && copy.kind !== c.s.kind),
      )
      .map((c) => ({ ...c, words: nameScore(copy.name, c.s.name).total }));
    for (const [, matches] of Map.groupBy(candidates, (c) => c.s.source)) {
      matches.sort((x, y) => y.words - x.words || x.d - y.d || x.s.id.localeCompare(y.s.id));
      const [best, ...rest] = matches as [(typeof matches)[0], ...typeof matches];
      // A rival the source already links to the best match is the same gauge.
      const linked = (r: (typeof rest)[0]) =>
        r.s.same_as.includes(best.s.id) || best.s.same_as.includes(r.s.id);
      if (rest.some((r) => r.words === best.words && km(r.s, best.s) > 0.1 && !linked(r))) continue;
      pairs.push([copy, best.s]);
    }
  }
  return pairs;
}
