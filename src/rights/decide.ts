import {
  actionCovers,
  checkAuthority,
  intervalContains,
  intervalsOverlap,
  sublicenses,
} from "./authority.ts";
import type { Duty, Grant, Interval, Rule, Target } from "./grant.ts";
import { ACTIONS, DERIVED, PRODUCTS, PURPOSES, STILLWELL, TERRITORIES } from "./vocabulary.ts";
import type { Action, Product } from "./vocabulary.ts";

/** A grant's revocation, in force from `at`. */
export interface Revocation {
  grant: string;
  at: Date;
}

/** Every grant and revocation `decide` reads. */
export interface Registry {
  grants: Grant[];
  revocations: Revocation[];
}

/** One station, or one deployment of it, that a request asks for. */
export interface Subject {
  source: string;
  id: string;
  deployment?: string;
  /** The source bars republishing (license.redistribution is false). */
  restricted: boolean;
  withheld?: boolean;
}

/** A recipient's use of a product for some stations over an observed range, with its stated purpose and territory. */
export interface Request {
  recipient?: string;
  action: Action;
  product: Product;
  subjects: Subject[];
  /**
   * The observations the use reads. For a computed product this is the range of observations the
   * product was computed from, which the caller supplies; never the times the product describes.
   */
  observed: { from: Date; to: Date };
  purpose?: string;
  territory?: string;
}

/** The answer to a request: its effect, the grants and duties behind it, when it stops holding, and why. */
export interface Decision {
  /** open: no private grant bears on it, and today's public rules answer. */
  effect: "permit" | "deny" | "open";
  grants: string[];
  duties: Duty[];
  until?: Date;
  reasons: string[];
}

/** A customer grant that can be used, with the upstream grants it rests on. */
interface Chain {
  grant: Grant;
  upstreams: Grant[];
}

/** What one subject's match used: grant uids and rules. */
interface Use {
  uids: string[];
  rules: Rule[];
}

const OPEN_REASON = "no private grant bears on this request; the public rules answer it";

/** Decides a recipient's request from the grants behind it; anything unclear is denied. */
export function decide(request: Request, registry: Registry, now: Date): Decision {
  const byUid = new Map<string, Grant>();
  for (const grant of registry.grants) {
    if (byUid.has(grant.uid))
      return deny([`grant ${grant.uid} appears more than once in the registry`]);
    byUid.set(grant.uid, grant);
  }

  const invalid = invalidRequest(request, now);
  if (invalid.length > 0) return deny(invalid);

  const revokedAt = new Map<string, Date>();
  for (const revocation of registry.revocations) {
    if (!byUid.has(revocation.grant)) continue;
    const at = valid(revocation.at) ? revocation.at : new Date(-8.64e15);
    const earlier = revokedAt.get(revocation.grant);
    if (!earlier || at < earlier) revokedAt.set(revocation.grant, at);
  }
  const revoked = (uid: string) => {
    const at = revokedAt.get(uid);
    return at !== undefined && at <= now;
  };

  const held: Grant[] = [];
  const chains: Chain[] = [];
  const unusable: { grant: Grant; why: string }[] = [];
  if (request.recipient !== undefined)
    for (const grant of registry.grants) {
      if (
        grant.type !== "Agreement" ||
        grant.assigner !== STILLWELL ||
        grant.assignee !== request.recipient
      )
        continue;
      held.push(grant);
      const why = unusableBecause(grant, byUid, revoked, registry.grants);
      if (why) unusable.push({ grant, why });
      else chains.push({ grant, upstreams: grant.restsOn.map((uid) => byUid.get(uid)!) });
    }
  const inForce = held.filter((grant) => !revoked(grant.uid));

  const uses: Use[] = [];
  const unmatched: { subject: Subject; misses: string[] }[] = [];
  for (const subject of request.subjects) {
    const result = evaluate(request, subject, chains, inForce, unusable, now);
    if ("use" in result) uses.push(result.use);
    else unmatched.push({ subject, misses: result.misses });
  }

  if (unmatched.length === 0) {
    const read = [
      ...held,
      ...held.flatMap((grant) => grant.restsOn.flatMap((uid) => byUid.get(uid) ?? [])),
    ];
    return permit(uses, chains, untilOf(request, read, revokedAt, now));
  }

  const reasons = unmatched
    .filter(({ subject }) => subject.restricted)
    .map(({ subject, misses }) => {
      const why =
        misses.length > 0
          ? misses.join("; ")
          : `no grant permits ${request.action} of ${request.product}`;
      return `${named(subject)}: ${why}`;
    });
  const open = unmatched.filter(({ subject }) => !subject.restricted);
  if (uses.length > 0 && open.length > 0)
    reasons.push(
      `${open.map(({ subject }) => named(subject)).join(", ")} ${open.length === 1 ? "has" : "have"} no grant for this use; ask for ${open.length === 1 ? "it" : "them"} in a separate request`,
    );
  if (reasons.length === 0)
    return { effect: "open", grants: [], duties: [], reasons: [OPEN_REASON] };
  return deny(reasons);
}

/** Why a request cannot be decided at all: no station, a withheld or malformed one, a value outside the vocabulary, or no valid time. */
function invalidRequest(request: Request, now: Date): string[] {
  if (!(ACTIONS as readonly string[]).includes(request.action))
    return [`the action ${JSON.stringify(request.action)} is not in the vocabulary`];
  if (!(PRODUCTS as readonly string[]).includes(request.product))
    return [`the product ${JSON.stringify(request.product)} is not in the vocabulary`];
  if (request.purpose !== undefined && !(PURPOSES as readonly string[]).includes(request.purpose))
    return [`the purpose ${JSON.stringify(request.purpose)} is not in the vocabulary`];
  if (request.territory !== undefined && !TERRITORIES.has(request.territory))
    return [`the territory ${JSON.stringify(request.territory)} is not an assigned country code`];
  if (!Array.isArray(request.subjects) || request.subjects.length === 0)
    return ["the request names no station"];
  const malformed = request.subjects.filter(
    (subject) =>
      typeof subject.restricted !== "boolean" ||
      (subject.withheld !== undefined && typeof subject.withheld !== "boolean"),
  );
  if (malformed.length > 0)
    return malformed.map((subject) => `${named(subject)} has no restricted or withheld flag`);
  const withheld = request.subjects.filter((subject) => subject.withheld === true);
  if (withheld.length > 0) return withheld.map((subject) => `${named(subject)} is withheld`);
  if (!valid(now)) return ["the decision has no valid time"];
  const { observed } = request;
  if (!valid(observed.from) || !valid(observed.to) || observed.from >= observed.to)
    return ["the observed range is not a range"];
  return [];
}

/** A denial with its reasons. */
function deny(reasons: string[]): Decision {
  return { effect: "deny", grants: [], duties: [], reasons };
}

/** A permit built from every subject's use: sorted uids, de-duplicated duties, and `until`. */
function permit(uses: Use[], chains: Chain[], until: Date | undefined): Decision {
  const uids = [...new Set(uses.flatMap((use) => use.uids))].sort();
  const duties: Duty[] = [];
  const seen = new Set<string>();
  for (const rule of uses.flatMap((use) => use.rules))
    for (const duty of rule.duties) {
      const key = JSON.stringify([duty.action, duty.text ?? null, duty.within ?? null]);
      if (seen.has(key)) continue;
      seen.add(key);
      duties.push(duty);
    }
  const customers = chains.map((chain) => chain.grant.uid).filter((uid) => uids.includes(uid));
  const decision: Decision = {
    effect: "permit",
    grants: uids,
    duties,
    reasons: customers.map((uid) => `permitted under grant ${uid}`),
  };
  if (until) decision.until = until;
  return decision;
}

/**
 * The earliest instant after now at which anything read could change the decision: a start or end
 * of any rule in the grants read that bears on a requested station and product through a related
 * action, and a revocation of any grant read. It may come earlier than the decision's real end.
 */
function untilOf(
  request: Request,
  read: Grant[],
  revokedAt: Map<string, Date>,
  now: Date,
): Date | undefined {
  const derived = DERIVED.has(request.product);
  const related = (action: Action) =>
    relates(action, request.action) || (derived && relates(action, "fit")) || sublicenses(action);
  const instants: Date[] = [];
  for (const grant of read) {
    const at = revokedAt.get(grant.uid);
    if (at && at > now) instants.push(at);
    for (const rule of [...grant.permissions, ...grant.prohibitions]) {
      if (!related(rule.action)) continue;
      if (!request.subjects.some((subject) => touches(rule.target, request.product, subject)))
        continue;
      for (const edge of [rule.authorized.from, rule.authorized.to])
        if (edge && edge > now) instants.push(edge);
    }
  }
  if (instants.length === 0) return undefined;
  return instants.reduce((earliest, at) => (at < earliest ? at : earliest));
}

/** Why a recipient's customer grant cannot be used now, or undefined when it can. */
function unusableBecause(
  grant: Grant,
  byUid: Map<string, Grant>,
  revoked: (uid: string) => boolean,
  registry: Grant[],
): string | undefined {
  if (revoked(grant.uid)) return `grant ${grant.uid} is revoked`;
  for (const uid of grant.restsOn) {
    if (!byUid.has(uid)) return `grant ${grant.uid} rests on ${uid}, which is not in the registry`;
    if (revoked(uid)) return `grant ${grant.uid} rests on ${uid}, which is revoked`;
  }
  if (checkAuthority(grant, registry).length > 0)
    return `grant ${grant.uid} exceeds the grants it rests on`;
  return undefined;
}

/**
 * One subject's use under the recipient's grants, or the reasons it has none. `inForce` is every
 * unrevoked grant the recipient holds, usable or not, whose prohibitions all apply.
 */
function evaluate(
  request: Request,
  subject: Subject,
  chains: Chain[],
  inForce: Grant[],
  unusable: { grant: Grant; why: string }[],
  now: Date,
): { use: Use } | { misses: string[] } {
  const derived = DERIVED.has(request.product);
  const uses: Action[] = derived ? [request.action, "fit"] : [request.action];

  const barring: { rule: Rule; uid: string; action: Action }[] = [];
  for (const grant of inForce)
    for (const rule of grant.prohibitions)
      for (const action of uses) barring.push({ rule, uid: grant.uid, action });
  for (const chain of chains)
    for (const grant of chain.upstreams)
      for (const rule of grant.prohibitions) {
        for (const action of uses) barring.push({ rule, uid: grant.uid, action });
        if (sublicenses(rule.action)) barring.push({ rule, uid: grant.uid, action: rule.action });
      }
  for (const { rule, uid, action } of barring)
    if (prohibits(rule, action, request, subject) && within(now, rule.authorized))
      return { misses: [`a prohibition in grant ${uid} forbids ${action} of ${request.product}`] };

  const misses: string[] = [];
  const uids: string[] = [];
  const rules: Rule[] = [];
  for (const chain of chains) {
    const uid = chain.grant.uid;
    const mine = chain.grant.permissions.filter((rule) =>
      bears(rule, request.action, request.product, subject),
    );
    for (const rule of mine) {
      const miss = mismatch(rule, uid, request, now);
      if (miss) {
        misses.push(miss);
        continue;
      }
      const behindMisses: string[] = [];
      let found = false;
      for (const upstream of chain.upstreams) {
        const supplied = supply(upstream, request, subject, now, derived);
        if ("misses" in supplied) {
          behindMisses.push(...supplied.misses);
          continue;
        }
        found = true;
        uids.push(uid, upstream.uid);
        rules.push(rule, ...supplied.rules);
      }
      if (!found)
        misses.push(
          ...(behindMisses.length > 0
            ? behindMisses
            : [`the grants behind ${uid} do not permit ${request.action} of ${request.product}`]),
        );
    }
  }
  if (rules.length > 0) return { use: { uids, rules } };

  for (const { grant, why } of unusable)
    if (grant.permissions.some((rule) => bears(rule, request.action, request.product, subject)))
      misses.push(why);
  return { misses };
}

/**
 * The permissions in one upstream grant that together allow the use of the subject: one for the
 * action, one for `grantUse` or `distribute`, and for a computed product one for `fit`. All come
 * from this grant; permissions in two grants never combine.
 */
function supply(
  upstream: Grant,
  request: Request,
  subject: Subject,
  now: Date,
  derived: boolean,
): { rules: Rule[] } | { misses: string[] } {
  const needs: { label: string; matches: (rule: Rule) => boolean }[] = [
    {
      label: `${request.action} of ${request.product}`,
      matches: (rule) => actionCovers(rule.action, request.action),
    },
    { label: `sublicensing ${request.product}`, matches: (rule) => sublicenses(rule.action) },
  ];
  if (derived)
    needs.push({
      label: "fitting this station",
      matches: (rule) => actionCovers(rule.action, "fit"),
    });

  const rules: Rule[] = [];
  for (const need of needs) {
    const bearing = upstream.permissions.filter(
      (rule) =>
        need.matches(rule) &&
        holds(rule.target, subject) &&
        (!rule.target.products || rule.target.products.includes(request.product)),
    );
    const fitting = bearing.filter((rule) => !mismatch(rule, upstream.uid, request, now));
    if (fitting.length === 0) {
      const why = bearing.map((rule) => mismatch(rule, upstream.uid, request, now)!);
      return {
        misses: why.length > 0 ? why : [`the grant ${upstream.uid} does not permit ${need.label}`],
      };
    }
    rules.push(...fitting);
  }
  return { rules };
}

/** Whether a permission's action, target and product reach the subject. */
function bears(rule: Rule, action: Action, product: Product, subject: Subject): boolean {
  return (
    actionCovers(rule.action, action) &&
    holds(rule.target, subject) &&
    (!rule.target.products || rule.target.products.includes(product))
  );
}

/** Whether a permission's target holds the subject's source, station and deployment. */
function holds(target: Target, subject: Subject): boolean {
  return (
    target.source === subject.source &&
    (!target.stations || target.stations.includes(subject.id)) &&
    (!target.deployments ||
      (subject.deployment !== undefined && target.deployments.includes(subject.deployment)))
  );
}

/** Whether a target can name the subject's data for the product: a deployment limit matches a request for the whole station. */
function touches(target: Target, product: Product, subject: Subject): boolean {
  return (
    target.source === subject.source &&
    (!target.stations || target.stations.includes(subject.id)) &&
    (!target.deployments ||
      subject.deployment === undefined ||
      target.deployments.includes(subject.deployment)) &&
    (!target.products || target.products.includes(product))
  );
}

/** Whether one action is, includes or is included in the other. */
function relates(a: Action, b: Action): boolean {
  return actionCovers(a, b) || actionCovers(b, a);
}

/** Why a permission that bears on the subject does not fit the request now, or undefined when it does. */
function mismatch(rule: Rule, uid: string, request: Request, now: Date): string | undefined {
  if (!within(now, rule.authorized))
    return `grant ${uid} authorizes ${rule.action} only ${span(rule.authorized)}`;
  if (!intervalContains(rule.target.observed ?? {}, request.observed))
    return `grant ${uid} covers observations only ${span(rule.target.observed ?? {})}`;
  if (rule.purposes && !(request.purpose && rule.purposes.includes(request.purpose)))
    return `grant ${uid} limits ${rule.action} to the purposes ${rule.purposes.join(", ")}`;
  if (rule.territories && !(request.territory && rule.territories.includes(request.territory)))
    return `grant ${uid} limits ${rule.action} to the territories ${rule.territories.join(", ")}`;
  return undefined;
}

/**
 * Whether a prohibition reaches this use of the subject, whatever its authorized period. A purpose
 * or territory limit matches a request that states none as well as one that states a listed value.
 */
function prohibits(rule: Rule, action: Action, request: Request, subject: Subject): boolean {
  return (
    relates(rule.action, action) &&
    touches(rule.target, request.product, subject) &&
    intervalsOverlap(rule.target.observed ?? {}, request.observed) &&
    (!rule.purposes || request.purpose === undefined || rule.purposes.includes(request.purpose)) &&
    (!rule.territories ||
      request.territory === undefined ||
      rule.territories.includes(request.territory))
  );
}

/** Whether an instant falls in a half-open interval. */
function within(at: Date, interval: Interval): boolean {
  return (!interval.from || interval.from <= at) && (!interval.to || at < interval.to);
}

/** An interval in words for a reason. */
function span(interval: Interval): string {
  const from = interval.from ? interval.from.toISOString() : "the beginning";
  const to = interval.to ? interval.to.toISOString() : "no end";
  return `from ${from} until ${to}`;
}

/** A subject named for a reason by source, station and deployment. */
function named(subject: Subject): string {
  const station = `${subject.source} station ${subject.id}`;
  return subject.deployment === undefined ? station : `${station} deployment ${subject.deployment}`;
}

/** Whether a value is a Date holding a real instant. */
function valid(date: Date): boolean {
  return date instanceof Date && !Number.isNaN(date.getTime());
}
