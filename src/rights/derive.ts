import type { Rule, Terms } from "./terms.ts";
import { INCLUDED_IN, PURPOSES } from "./vocabulary.ts";
import type { Action } from "./vocabulary.ts";

/**
 * One derived field: its value, and the kind of record that makes it true. `terms` is the
 * provider's published permission alone, and `decision` means Stillwell's own position is needed
 * as well. A false value rests on nothing, so its basis is `none`.
 */
export interface Derived {
  value: boolean;
  basis: "terms" | "decision" | "none";
}

/** A source's two licence fields as its records give them (`SourceMetadata.license` in `src/schema.ts`). */
export interface DerivedLicense {
  redistribution: Derived;
  commercial_use: Derived;
}

/** How one side of a comparison stands to the other: the same, part of it, or neither. */
type Within = "same" | "part" | "no";

/** Whether a list is within another, where an absent list covers everything. */
function listWithin(a: readonly string[] | undefined, b: readonly string[] | undefined): Within {
  if (b === undefined) return a === undefined ? "same" : "part";
  if (a === undefined || !a.every((value) => b.includes(value))) return "no";
  return a.length === b.length ? "same" : "part";
}

/** Whether an action is within another: itself, or the ODRL action that includes it. */
function actionWithin(a: Action, b: Action): Within {
  if (a === b) return "same";
  return INCLUDED_IN[a] === b ? "part" : "no";
}

/** How rule `a`'s target stands to `b`'s in each of stations, products and origin. */
function targetWithin(a: Rule, b: Rule): Within[] {
  return [
    listWithin(a.target.stations, b.target.stations),
    listWithin(a.target.products, b.target.products),
    listWithin(a.target.origin && [a.target.origin], b.target.origin && [b.target.origin]),
  ];
}

/** Whether rule `a` is narrower than `b`: within it in action and target, and less than it in one. */
function narrower(a: Rule, b: Rule): boolean {
  const each = [actionWithin(a.action, b.action), ...targetWithin(a, b)];
  return !each.includes("no") && each.includes("part");
}

/**
 * Whether rule `a`, which speaks to the levels asked about, names fewer levels than `b` does:
 * some of `b`'s stations, or some deployments or observations where `b` names none, whatever
 * stations each lists. Products and origin are left out, since a rule that speaks to the supplied
 * levels names the same levels with or without them.
 */
function fewerLevels(a: Rule, b: Rule): boolean {
  return listWithin(a.target.stations, b.target.stations) === "part" || (!whole(a) && whole(b));
}

/** A rule's action and target as one string, the same however its lists are ordered. */
function scope(rule: Rule): string {
  const { stations, deployments, products, origin, observed } = rule.target;
  const sorted = (list?: readonly string[]) => list && [...list].sort();
  return JSON.stringify([
    rule.action,
    sorted(stations),
    sorted(deployments),
    sorted(products),
    origin,
    observed,
  ]);
}

/** Whether a rule's authorized span has started. One that has not is no part of the terms yet. */
function begun(rule: Rule, at: Date): boolean {
  return rule.authorized.from === undefined || at >= rule.authorized.from;
}

/** Whether a time is in a rule's authorized span. */
function inForce(rule: Rule, at: Date): boolean {
  const { from, to } = rule.authorized;
  return (from === undefined || at >= from) && (to === undefined || at < to);
}

/**
 * Whether a rule speaks to `action` on the levels the source supplies, at `station` or as the
 * source's default. A rule that names stations is an exception to the default, never part of it.
 */
function speaks(rule: Rule, action: Action, station: string | undefined): boolean {
  const { target } = rule;
  if (actionWithin(action, rule.action) === "no") return false;
  if (target.origin === "computed") return false;
  if (target.products !== undefined && !target.products.includes("levels")) return false;
  if (target.stations === undefined) return true;
  return station !== undefined && target.stations.includes(station);
}

/** Whether a rule covers every level it speaks to, not some deployments or some years of them. */
function whole(rule: Rule): boolean {
  return rule.target.deployments === undefined && rule.target.observed === undefined;
}

/**
 * The purposes a permission lets anyone keep the data in a public archive for, at a time. None
 * while it is not authorized, where it is limited to some territories or a number of stations, or
 * where it owes a fee, the provider's consent first, or deleting what was received.
 */
function granted(rule: Rule, at: Date): readonly string[] {
  const closed =
    !inForce(rule, at) ||
    rule.territories !== undefined ||
    rule.stationCount !== undefined ||
    rule.duties.some((duty) => ["compensate", "obtainConsent", "delete"].includes(duty.action));
  return closed ? [] : (rule.purposes ?? PURPOSES);
}

/**
 * The purposes the permissions let anyone do `action` for, with every level of a station or of
 * the source's default. Among the permissions that cover all of those levels the narrowest govern
 * (docs/rights.md), each for every purpose. A lapsed permission still governs what it names, and
 * one whose span has not started is left out. Permissions for the same action and target are
 * alternatives, so their purposes add up. Those that differ, and any that cover only some of the
 * levels, all apply, so only a purpose each of them allows is left.
 */
function permitted(
  permissions: Rule[],
  action: Action,
  at: Date,
  station: string | undefined,
): Set<string> {
  const matching = permissions.filter((rule) => speaks(rule, action, station) && begun(rule, at));
  const wholes = matching.filter(whole);
  const governing = wholes.filter((rule) => !wholes.some((other) => narrower(other, rule)));
  if (governing.length === 0) return new Set();
  const alternatives = new Map<string, Set<string>>();
  for (const rule of [...governing, ...matching.filter((rule) => !whole(rule))]) {
    const sum = alternatives.get(scope(rule)) ?? new Set();
    for (const purpose of granted(rule, at)) sum.add(purpose);
    alternatives.set(scope(rule), sum);
  }
  return new Set(
    PURPOSES.filter((purpose) => [...alternatives.values()].every((sum) => sum.has(purpose))),
  );
}

/**
 * The purposes a source's records let anyone do `action` for. With `decisions`, a decision
 * permission adds a purpose the terms leave open: one that no terms permission speaking to the
 * same levels names, lapsed or owing a fee though it be. A terms permission whose span has not
 * started names nothing yet. A decision permission is not read at all where a terms permission
 * names fewer of the levels than it does, such as one station of a source-wide decision or some
 * years of a station, since the terms have then spoken for that part. A prohibition in force, of
 * either kind, removes its purposes last, with or without `decisions`.
 */
function purposes(
  records: Terms[],
  decisions: boolean,
  action: Action,
  at: Date,
  station: string | undefined,
): Set<string> {
  const of = (kind: string, rules: "permissions" | "prohibitions") =>
    records.filter((record) => record.kind === kind).flatMap((record) => record[rules]);
  const terms = of("terms", "permissions");
  const allowed = new Set<string>(permitted(terms, action, at, station));
  if (decisions) {
    const speaking = terms.filter((rule) => speaks(rule, action, station) && begun(rule, at));
    const open = of("decision", "permissions").filter(
      (rule) => !speaking.some((other) => fewerLevels(other, rule)),
    );
    for (const purpose of permitted(open, action, at, station))
      if (!speaking.some((rule) => (rule.purposes ?? [...PURPOSES]).includes(purpose)))
        allowed.add(purpose);
  }
  for (const rule of [...of("terms", "prohibitions"), ...of("decision", "prohibitions")])
    if (speaks(rule, action, station) && inForce(rule, at))
      for (const purpose of rule.purposes ?? PURPOSES) allowed.delete(purpose);
  return allowed;
}

/**
 * Derives a source's `redistribution` and `commercial_use` from its records, at a time, for one
 * station or for the source's default. `redistribution` is whether anyone may put the levels in a
 * public archive for some purpose, so a non-commercial licence leaves it true. `commercial_use` is
 * whether anyone may both publish them and deliver them through an API for a commercial purpose.
 *
 * Each field is read from the provider's terms records first, then with Stillwell's decision
 * records beside them. A finding record is what a provider told Stillwell alone and is never read.
 * A time that is not a real instant derives both fields as false.
 */
export function deriveLicense(records: Terms[], at: Date, station?: string): DerivedLicense {
  const none: Derived = { value: false, basis: "none" };
  if (Number.isNaN(at.getTime())) return { redistribution: none, commercial_use: none };
  const field = (holds: (allowed: (action: Action) => Set<string>) => boolean): Derived => {
    for (const basis of ["terms", "decision"] as const)
      if (holds((action) => purposes(records, basis === "decision", action, at, station)))
        return { value: true, basis };
    return none;
  };
  return {
    redistribution: field((allowed) => allowed("publish").size > 0),
    commercial_use: field(
      (allowed) => allowed("publish").has("commercial") && allowed("deliverApi").has("commercial"),
    ),
  };
}
