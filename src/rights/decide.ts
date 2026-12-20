import { actionCovers, checkAuthority, intervalContains, intervalsOverlap } from "./authority.ts";
import type { Duty, Grant, Interval, Rule, Target } from "./grant.ts";
import { DERIVED, STILLWELL } from "./vocabulary.ts";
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

/** What one subject's match used: grant uids, rules, and instants a prohibition begins. */
interface Use {
  uids: string[];
  rules: Rule[];
  starts: Date[];
}

const OPEN_REASON = "no private grant bears on this request; the public rules answer it";

/** Decides a recipient's request from the grants behind it; anything unclear is denied. */
export function decide(request: Request, registry: Registry, now: Date): Decision {
  const byUid = new Map<string, Grant>();
  for (const grant of registry.grants) {
    if (byUid.has(grant.uid))
      throw new Error(`grant ${grant.uid} appears more than once in the registry`);
    byUid.set(grant.uid, grant);
  }

  if (request.subjects.length === 0) return deny(["the request names no station"]);
  const withheld = request.subjects.filter((subject) => subject.withheld === true);
  if (withheld.length > 0) return deny(withheld.map((subject) => `${named(subject)} is withheld`));

  const { observed } = request;
  if (!valid(now)) return deny(["the decision has no valid time"]);
  if (!valid(observed.from) || !valid(observed.to) || observed.from >= observed.to)
    return deny(["the observed range is not a range"]);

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
      const why = unusableBecause(grant, byUid, revoked, registry.grants);
      if (why) unusable.push({ grant, why });
      else chains.push({ grant, upstreams: grant.restsOn.map((uid) => byUid.get(uid)!) });
    }

  const uses: Use[] = [];
  const unmatched: { subject: Subject; misses: string[] }[] = [];
  for (const subject of request.subjects) {
    const result = evaluate(request, subject, chains, unusable, now);
    if ("use" in result) uses.push(result.use);
    else unmatched.push({ subject, misses: result.misses });
  }

  if (unmatched.length === 0) return permit(uses, chains, revokedAt, now);

  const refused = unmatched.filter(({ subject }) => subject.restricted);
  if (refused.length === 0)
    return { effect: "open", grants: [], duties: [], reasons: [OPEN_REASON] };
  return deny(
    refused.map(({ subject, misses }) => {
      const why =
        misses.length > 0
          ? misses.join("; ")
          : `no grant permits ${request.action} of ${request.product}`;
      return `${named(subject)}: ${why}`;
    }),
  );
}

/** A denial with its reasons. */
function deny(reasons: string[]): Decision {
  return { effect: "deny", grants: [], duties: [], reasons };
}

/** A permit built from every subject's use: sorted uids, de-duplicated duties, the earliest end. */
function permit(uses: Use[], chains: Chain[], revokedAt: Map<string, Date>, now: Date): Decision {
  const uids = [...new Set(uses.flatMap((use) => use.uids))].sort();
  const duties: Duty[] = [];
  const seen = new Set<string>();
  const ends: Date[] = [];
  for (const use of uses) {
    for (const rule of use.rules) {
      if (rule.authorized.to) ends.push(rule.authorized.to);
      for (const duty of rule.duties) {
        const key = JSON.stringify([duty.action, duty.text ?? null, duty.within ?? null]);
        if (seen.has(key)) continue;
        seen.add(key);
        duties.push(duty);
      }
    }
    ends.push(...use.starts);
  }
  for (const uid of uids) {
    const at = revokedAt.get(uid);
    if (at && at > now) ends.push(at);
  }
  const customers = chains.map((chain) => chain.grant.uid).filter((uid) => uids.includes(uid));
  const decision: Decision = {
    effect: "permit",
    grants: uids,
    duties,
    reasons: customers.map((uid) => `permitted under grant ${uid}`),
  };
  if (ends.length > 0)
    decision.until = ends.reduce((earliest, end) => (end < earliest ? end : earliest));
  return decision;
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

/** One subject's use under the recipient's grants, or the reasons it has none. */
function evaluate(
  request: Request,
  subject: Subject,
  chains: Chain[],
  unusable: { grant: Grant; why: string }[],
  now: Date,
): { use: Use } | { misses: string[] } {
  const misses: string[] = [];
  const starts: Date[] = [];
  const derived = DERIVED.has(request.product);

  for (const chain of chains) {
    const prohibitions = [
      ...chain.grant.prohibitions.map((rule) => ({
        rule,
        uid: chain.grant.uid,
        action: request.action,
      })),
      ...chain.upstreams.flatMap((grant) =>
        grant.prohibitions.map((rule) => ({ rule, uid: grant.uid, action: request.action })),
      ),
      ...(derived
        ? chain.upstreams.flatMap((grant) =>
            grant.prohibitions.map((rule) => ({ rule, uid: grant.uid, action: "fit" as Action })),
          )
        : []),
    ];
    for (const { rule, uid, action } of prohibitions) {
      if (!prohibits(rule, action, request, subject)) continue;
      if (within(now, rule.authorized))
        return {
          misses: [`a prohibition in grant ${uid} forbids ${action} of ${request.product}`],
        };
      if (rule.authorized.from && rule.authorized.from > now) starts.push(rule.authorized.from);
    }
  }

  const uids: string[] = [];
  const rules: Rule[] = [];
  for (const chain of chains) {
    const uid = chain.grant.uid;
    const mine = chain.grant.permissions.filter((rule) =>
      bears(rule, request.action, request.product, subject),
    );
    for (const rule of mine) {
      const miss = mismatch(rule, uid, request, now, true);
      if (miss) {
        misses.push(miss);
        continue;
      }
      const behind: Rule[] = [];
      const behindMisses: string[] = [];
      for (const grant of chain.upstreams)
        for (const up of grant.permissions) {
          if (!bears(up, request.action, request.product, subject)) continue;
          const upMiss = mismatch(up, grant.uid, request, now, true);
          if (upMiss) behindMisses.push(upMiss);
          else behind.push(up);
        }
      if (behind.length === 0) {
        misses.push(
          ...(behindMisses.length > 0
            ? behindMisses
            : [`the grants behind ${uid} do not permit ${request.action} of ${request.product}`]),
        );
        continue;
      }
      const fits: Rule[] = [];
      if (derived) {
        for (const grant of chain.upstreams)
          for (const up of grant.permissions)
            if (
              actionCovers(up.action, "fit") &&
              holds(up.target, subject) &&
              (!up.target.products || up.target.products.includes(request.product)) &&
              !mismatch(up, grant.uid, request, now, false)
            )
              fits.push(up);
        if (fits.length === 0) {
          misses.push(`the grants behind ${uid} do not permit fitting this station`);
          continue;
        }
      }
      uids.push(uid, ...chain.grant.restsOn);
      rules.push(rule, ...behind, ...fits);
    }
  }
  if (rules.length > 0) return { use: { uids, rules, starts } };

  for (const { grant, why } of unusable)
    if (grant.permissions.some((rule) => bears(rule, request.action, request.product, subject)))
      misses.push(why);
  return { misses };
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

/** Why a permission that bears on the subject does not fit the request now, or undefined when it does. */
function mismatch(
  rule: Rule,
  uid: string,
  request: Request,
  now: Date,
  limits: boolean,
): string | undefined {
  if (!within(now, rule.authorized))
    return `grant ${uid} authorizes ${rule.action} only ${span(rule.authorized)}`;
  if (!intervalContains(rule.target.observed ?? {}, request.observed))
    return `grant ${uid} covers observations only ${span(rule.target.observed ?? {})}`;
  if (!limits) return undefined;
  if (rule.purposes && !(request.purpose && rule.purposes.includes(request.purpose)))
    return `grant ${uid} limits ${rule.action} to the purposes ${rule.purposes.join(", ")}`;
  if (rule.territories && !(request.territory && rule.territories.includes(request.territory)))
    return `grant ${uid} limits ${rule.action} to the territories ${rule.territories.join(", ")}`;
  return undefined;
}

/** Whether a prohibition reaches this use of the subject, whatever its authorized period. */
function prohibits(rule: Rule, action: Action, request: Request, subject: Subject): boolean {
  const target = rule.target;
  return (
    (actionCovers(rule.action, action) || actionCovers(action, rule.action)) &&
    target.source === subject.source &&
    (!target.stations || target.stations.includes(subject.id)) &&
    (!target.deployments ||
      subject.deployment === undefined ||
      target.deployments.includes(subject.deployment)) &&
    (!target.products || target.products.includes(request.product)) &&
    intervalsOverlap(target.observed ?? {}, request.observed) &&
    (!rule.purposes ||
      (request.purpose !== undefined && rule.purposes.includes(request.purpose))) &&
    (!rule.territories ||
      (request.territory !== undefined && rule.territories.includes(request.territory)))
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
