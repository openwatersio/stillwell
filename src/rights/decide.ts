import {
  actionCovers,
  decisionsIn,
  durationMs,
  intervalContains,
  intervalsOverlap,
  originOf,
  permissionProblems,
  providerPermissions,
  relates,
  sublicenses,
} from "./authority.ts";
import type { RuleLike } from "./authority.ts";
import { KEY_CLASS_PARTY, isGrant } from "./grant.ts";
import type { Grant, KeyClass } from "./grant.ts";
import { isTerms } from "./terms.ts";
import type { Duty, Interval, Target, Terms } from "./terms.ts";
import { ACTIONS, DERIVED, ORIGINS, PRODUCTS, TERRITORIES } from "./vocabulary.ts";
import type { Action, Origin, Product, RecordKind } from "./vocabulary.ts";

/** A grant's revocation, in force from `at`. */
export interface Revocation {
  grant: string;
  at: Date;
}

/**
 * Every record, customer grant and revocation `decide` reads. `terms` holds records of every kind:
 * published terms, findings of what providers granted Stillwell, and Stillwell's decisions.
 */
export interface Registry {
  terms: Terms[];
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

/** The class of the API key a request carries. */
export type RequestKeyClass = "anonymous" | KeyClass;

/**
 * A recipient's use of a product for some stations. The purpose is never stated: it is the one the
 * key class attests.
 */
export interface Request {
  /** The account that holds the key, `urn:openwaters:account:<owner-id>`. */
  recipient?: string;
  keyClass?: RequestKeyClass;
  action: Action;
  product: Product;
  /** For a derived product, the provider's own (`supplied`) or Stillwell's (`computed`, the default). */
  origin?: Origin;
  subjects: Subject[];
  /**
   * The observations the use reads. For a computed product this is the range of observations the
   * product was computed from, which the caller supplies; never the times the product describes.
   */
  observed?: { from: Date; to: Date };
  /** The times a prediction describes. */
  predicted?: { from: Date; to: Date };
  territory?: string;
}

/** The answer to a request: its effect, the grants and terms behind it, its duties, when it stops holding, and why. */
export interface Decision {
  /** open: no private grant bears on it, and today's public rules answer. */
  effect: "permit" | "deny" | "open";
  /** The customer grants and the terms or finding records that supplied the permit. */
  grants: string[];
  duties: Duty[];
  until?: Date;
  reasons: string[];
}

/** The purpose each key class attests. An anonymous key attests none, and no grant answers it. */
export const KEY_PURPOSE: Readonly<Record<KeyClass, string>> = {
  research: "research",
  commercial: "commercial",
};

/** A request with its purpose, read from its key class, and its origin settled. */
interface Use {
  request: Request;
  purpose?: string;
  origin: Origin;
  now: Date;
}

/** A customer grant that can be used, the records it rests on, and the permissions they back. */
interface Chain {
  grant: Grant;
  upstreams: Terms[];
  backed: RuleLike[];
  unbacked: { rule: RuleLike; why: string }[];
}

/** What one subject's match used: uids and rules. */
interface Supplied {
  uids: string[];
  rules: RuleLike[];
}

/** A prohibition and the grant or record it sits in. */
interface Barrier {
  rule: RuleLike;
  uid: string;
  kind: "grant" | RecordKind;
}

const OPEN_REASON = "no private grant bears on this request; the public rules answer it";
const UNREAD_REGISTRY =
  "the registry is not a list of parsed records, grants and revocations, so no private grant was read";

/**
 * Decides a recipient's request from the grants behind it; anything unclear is denied. It returns
 * a decision for any input: a malformed request is denied, and a malformed registry is read as
 * holding no private grant.
 */
export function decide(request: Request, registry: Registry, now: Date): Decision {
  const invalid = invalidRequest(request, now);
  if (invalid.length > 0) return deny(invalid);

  const readable = wellFormed(registry);
  const terms = readable ? registry.terms : [];
  const grants = readable ? registry.grants : [];
  const revocations = readable ? registry.revocations : [];
  const notes = readable ? [] : [UNREAD_REGISTRY];

  const keyClass =
    request.keyClass === "research" || request.keyClass === "commercial"
      ? request.keyClass
      : undefined;
  const use: Use = {
    request,
    origin: request.origin ?? (DERIVED.has(request.product) ? "computed" : "supplied"),
    now,
  };
  if (keyClass) use.purpose = KEY_PURPOSE[keyClass];

  // A uid that more than one grant carries names no grant for permissions: no copy permits
  // anything. The prohibitions of every copy the decision reaches still apply, unrevoked, since a
  // revocation cannot be tied to one copy. A record's uid works the same way.
  const carriers = new Map<string, Grant[]>();
  for (const grant of grants) carriers.set(grant.uid, [...(carriers.get(grant.uid) ?? []), grant]);
  const shared = (uid: string) => (carriers.get(uid)?.length ?? 0) > 1;
  const byUid = new Map<string, Grant>();
  for (const grant of grants) if (!shared(grant.uid)) byUid.set(grant.uid, grant);
  const termsCopies = new Map<string, Terms[]>();
  for (const record of terms)
    termsCopies.set(record.uid, [...(termsCopies.get(record.uid) ?? []), record]);

  // A revocation whose instant is not a valid date ends its grant's permissions from the
  // beginning and leaves its prohibitions in force.
  const revokedAt = new Map<string, Date>();
  const validlyRevokedAt = new Map<string, Date>();
  for (const revocation of revocations) {
    if (!byUid.has(revocation.grant)) continue;
    const at = valid(revocation.at) ? revocation.at : new Date(-8.64e15);
    earliest(revokedAt, revocation.grant, at);
    if (valid(revocation.at)) earliest(validlyRevokedAt, revocation.grant, at);
  }
  const revoked = (uid: string) => {
    const at = revokedAt.get(uid);
    return at !== undefined && at <= now;
  };
  const prohibitionsRevoked = (uid: string) => {
    const at = validlyRevokedAt.get(uid);
    return at !== undefined && at <= now;
  };

  // The grants the request reaches: those to the recipient's account or to its key's class. An
  // anonymous key, or none, reaches no grant.
  const reaches = (grant: Grant) =>
    keyClass !== undefined &&
    ((request.recipient !== undefined && grant.assignee === request.recipient) ||
      grant.assignee === KEY_CLASS_PARTY[keyClass]);

  const decisions = decisionsIn(terms);
  const held: Grant[] = [];
  const copies: Grant[] = [];
  const chains: Chain[] = [];
  const unusable: { grant: Grant; why: string }[] = [];
  for (const grant of grants) {
    if (!reaches(grant)) continue;
    if (shared(grant.uid)) {
      copies.push(grant);
      unusable.push({ grant, why: `grant ${grant.uid} appears more than once in the registry` });
      continue;
    }
    held.push(grant);
    if (revoked(grant.uid)) {
      unusable.push({ grant, why: `grant ${grant.uid} is revoked` });
      continue;
    }
    const missing = grant.restsOn.flatMap((uid) => {
      const count = termsCopies.get(uid)?.length ?? 0;
      if (count > 1)
        return [`grant ${grant.uid} rests on ${uid}, which appears more than once in the registry`];
      if (count === 0) return [`grant ${grant.uid} rests on ${uid}, which is not in the registry`];
      if (termsCopies.get(uid)![0]!.kind === "decision")
        return [`grant ${grant.uid} rests on ${uid}, a decision, which backs no grant`];
      return [];
    });
    if (missing.length > 0) {
      unusable.push({ grant, why: missing[0]! });
      continue;
    }
    const upstreams = grant.restsOn.map((uid) => termsCopies.get(uid)![0]!);
    const chain: Chain = { grant, upstreams, backed: [], unbacked: [] };
    for (const rule of grant.permissions) {
      const problems = permissionProblems(grant.uid, rule, upstreams, decisions);
      if (problems.length === 0) chain.backed.push(rule);
      else
        chain.unbacked.push({
          rule,
          why: `grant ${grant.uid} exceeds the records it rests on: ${problems.join("; ")}`,
        });
    }
    chains.push(chain);
  }

  // Every grant the request reaches whose prohibitions apply, usable or not, every copy of every
  // record one of them rests on, and every decision of Stillwell's, which binds its own grants.
  const own = [...held.filter((grant) => !prohibitionsRevoked(grant.uid)), ...copies];
  const behind: Terms[] = [];
  for (const uid of new Set(own.flatMap((grant) => grant.restsOn)))
    behind.push(...(termsCopies.get(uid) ?? []));
  for (const record of decisions) if (!behind.includes(record)) behind.push(record);
  const barriers: Barrier[] = [
    ...own.flatMap((grant) =>
      grant.prohibitions.map((rule): Barrier => ({ rule, uid: grant.uid, kind: "grant" })),
    ),
    ...behind.flatMap((record) =>
      record.prohibitions.map((rule): Barrier => ({ rule, uid: record.uid, kind: record.kind })),
    ),
  ];

  const uses: Supplied[] = [];
  const unmatched: { subject: Subject; misses: string[] }[] = [];
  for (const subject of request.subjects) {
    const result = evaluate(use, subject, chains, barriers, unusable);
    if ("supplied" in result) uses.push(result.supplied);
    else unmatched.push({ subject, misses: [...new Set(result.misses)] });
  }

  if (unmatched.length === 0) {
    const read: { uid: string; rules: RuleLike[] }[] = [
      ...[...held, ...copies].map((grant) => ({
        uid: grant.uid,
        rules: [...grant.permissions, ...grant.prohibitions],
      })),
      ...[...new Set(held.flatMap((grant) => grant.restsOn))].flatMap((uid) =>
        (termsCopies.get(uid) ?? []).map((record) => ({
          uid: record.uid,
          rules: [...record.permissions, ...record.prohibitions],
        })),
      ),
      ...decisions.map((record) => ({ uid: record.uid, rules: record.prohibitions })),
    ];
    return permit(uses, chains, untilOf(use, read, validlyRevokedAt));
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
  if (uses.length > 0 && open.length > 0) {
    const listed = open.map(({ subject, misses }) =>
      misses.length > 0 ? `${named(subject)} (${misses.join("; ")})` : named(subject),
    );
    reasons.push(
      `${listed.join(", ")} ${open.length === 1 ? "has" : "have"} no grant for this use; ask for ${open.length === 1 ? "it" : "them"} in a separate request`,
    );
  }
  if (reasons.length === 0)
    return { effect: "open", grants: [], duties: [], reasons: [OPEN_REASON, ...notes] };
  return deny([...reasons, ...notes]);
}

/** Whether a registry is an object holding lists of parsed terms, parsed grants and revocations that each name a grant. */
function wellFormed(registry: unknown): registry is Registry {
  return (
    isObject(registry) &&
    Array.isArray(registry.terms) &&
    Array.from(registry.terms).every(isTerms) &&
    Array.isArray(registry.grants) &&
    Array.from(registry.grants).every(isGrant) &&
    Array.isArray(registry.revocations) &&
    Array.from(registry.revocations).every(
      (revocation) => isObject(revocation) && typeof revocation.grant === "string",
    )
  );
}

/** Whether a value is a range of two valid instants in order. */
function isRange(value: unknown): value is { from: Date; to: Date } {
  return isObject(value) && valid(value.from) && valid(value.to) && value.from < value.to;
}

/** Why a request cannot be decided at all. */
function invalidRequest(request: unknown, now: unknown): string[] {
  if (!isObject(request)) return ["the request is not an object"];
  if ("purpose" in request)
    return ["a request states no purpose; its purpose is the one its key class attests"];
  if (request.recipient !== undefined && typeof request.recipient !== "string")
    return ["the recipient is not an account id"];
  if (
    request.keyClass !== undefined &&
    !["anonymous", "research", "commercial"].includes(request.keyClass as string)
  )
    return [`the key class ${shown(request.keyClass)} is not anonymous, research or commercial`];
  if (!(ACTIONS as readonly unknown[]).includes(request.action))
    return [`the action ${shown(request.action)} is not in the vocabulary`];
  if (!(PRODUCTS as readonly unknown[]).includes(request.product))
    return [`the product ${shown(request.product)} is not in the vocabulary`];
  if (request.origin !== undefined && !(ORIGINS as readonly unknown[]).includes(request.origin))
    return [`the origin ${shown(request.origin)} is not supplied or computed`];
  if (request.origin === "computed" && !DERIVED.has(request.product as Product))
    return [`${request.product as string} is observed and cannot be computed`];
  if (
    request.territory !== undefined &&
    !(typeof request.territory === "string" && TERRITORIES.has(request.territory))
  )
    return [`the territory ${shown(request.territory)} is not an assigned country code`];
  if (!Array.isArray(request.subjects) || request.subjects.length === 0)
    return ["the request names no station"];
  const subjects = Array.from(request.subjects as unknown[]);
  const malformed = subjects.flatMap((subject, i) =>
    isSubject(subject)
      ? []
      : [
          `${isObject(subject) && typeof subject.source === "string" && typeof subject.id === "string" ? named(subject as unknown as Subject) : `station ${i + 1} of the request`} is not a station: it needs a string source and id, a boolean restricted flag, and optionally a string deployment and a boolean withheld flag`,
        ],
  );
  if (malformed.length > 0) return malformed;
  const withheld = (subjects as Subject[]).filter((subject) => subject.withheld === true);
  if (withheld.length > 0) return withheld.map((subject) => `${named(subject)} is withheld`);
  if (!valid(now)) return ["the decision has no valid time"];
  if (request.observed !== undefined && !isRange(request.observed))
    return ["the observed range is not a range"];
  if (request.predicted !== undefined && !isRange(request.predicted))
    return ["the predicted range is not a range"];
  return [];
}

/** Whether a value is a well-formed subject. */
function isSubject(value: unknown): value is Subject {
  return (
    isObject(value) &&
    typeof value.source === "string" &&
    typeof value.id === "string" &&
    (value.deployment === undefined || typeof value.deployment === "string") &&
    typeof value.restricted === "boolean" &&
    (value.withheld === undefined || typeof value.withheld === "boolean")
  );
}

/** A request value for a reason: a string quoted, anything else by its type. */
function shown(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : `of type ${typeof value}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A denial with its reasons. */
function deny(reasons: string[]): Decision {
  return { effect: "deny", grants: [], duties: [], reasons };
}

/** A permit built from every subject's use: sorted uids, de-duplicated duties, and `until`. */
function permit(uses: Supplied[], chains: Chain[], until: Date | undefined): Decision {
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
 * of any rule read that bears on a requested station and product through a related action, and a
 * revocation of any grant read. It may come earlier than the decision's real end.
 */
function untilOf(
  use: Use,
  read: { uid: string; rules: RuleLike[] }[],
  revokedAt: Map<string, Date>,
): Date | undefined {
  const { request, now } = use;
  const computed = use.origin === "computed";
  const related = (action: Action) =>
    relates(action, request.action) || (computed && relates(action, "fit")) || sublicenses(action);
  const instants: Date[] = [];
  for (const { uid, rules } of read) {
    const at = revokedAt.get(uid);
    if (at && at > now) instants.push(at);
    for (const rule of rules) {
      if (!related(rule.action)) continue;
      if (!request.subjects.some((subject) => touches(rule.target, use, subject))) continue;
      for (const edge of [rule.authorized.from, rule.authorized.to])
        if (edge && edge > now) instants.push(edge);
    }
  }
  if (instants.length === 0) return undefined;
  return instants.reduce((first, at) => (at < first ? at : first));
}

/**
 * One subject's use under the grants the request reaches, or the reasons it has none. `barriers`
 * holds every prohibition that applies: in those grants, usable or not, in the records behind
 * them, and in Stillwell's decisions.
 */
function evaluate(
  use: Use,
  subject: Subject,
  chains: Chain[],
  barriers: Barrier[],
  unusable: { grant: Grant; why: string }[],
): { supplied: Supplied } | { misses: string[] } {
  const { request, now } = use;
  const computed = use.origin === "computed";
  const actions: Action[] = computed ? [request.action, "fit"] : [request.action];

  for (const { rule, uid, kind } of barriers) {
    const upstream = kind !== "grant";
    const reached = [...actions, ...(upstream && sublicenses(rule.action) ? [rule.action] : [])];
    for (const action of reached)
      if (prohibits(rule, action, use, subject) && within(now, rule.authorized))
        return {
          misses: [`a prohibition in ${kind} ${uid} forbids ${action} of ${request.product}`],
        };
  }

  const misses: string[] = [];
  const uids: string[] = [];
  const rules: RuleLike[] = [];
  for (const chain of chains) {
    const uid = chain.grant.uid;
    for (const { rule, why } of chain.unbacked)
      if (bears(rule, request.action, use, subject)) misses.push(why);
    for (const rule of chain.backed.filter((rule) => bears(rule, request.action, use, subject))) {
      const miss = mismatch(rule, `grant ${uid}`, use);
      if (miss) {
        misses.push(miss);
        continue;
      }
      const behindMisses: string[] = [];
      let found = false;
      for (const upstream of chain.upstreams) {
        const supplied = supply(upstream, use, subject);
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
            : [`the records behind ${uid} do not permit ${request.action} of ${request.product}`]),
        );
    }
  }
  if (rules.length > 0) return { supplied: { uids, rules } };

  for (const { grant, why } of unusable)
    if (grant.permissions.some((rule) => bears(rule, request.action, use, subject)))
      misses.push(why);
  return { misses };
}

/**
 * The provider permissions in one terms record that together allow the use of the subject: one for
 * the action, one for `grantUse` or `distribute`, and for a product Stillwell computes one for
 * `fit`. All come from this record; permissions in two records never combine.
 */
function supply(
  upstream: Terms,
  use: Use,
  subject: Subject,
): { rules: RuleLike[] } | { misses: string[] } {
  const { request } = use;
  const needs: { label: string; action: Action; matches: (rule: RuleLike) => boolean }[] = [
    {
      label: `${request.action} of ${request.product}`,
      action: request.action,
      matches: (rule) => actionCovers(rule.action, request.action),
    },
    {
      label: `sublicensing ${request.product}`,
      action: request.action,
      matches: (rule) => sublicenses(rule.action),
    },
  ];
  if (use.origin === "computed")
    needs.push({
      label: "fitting this station",
      action: "fit",
      matches: (rule) => actionCovers(rule.action, "fit"),
    });

  const rules: RuleLike[] = [];
  for (const need of needs) {
    const bearing = providerPermissions(upstream).filter(
      (rule) => need.matches(rule) && touchesFor(rule.target, use, subject, need.action),
    );
    const fitting = bearing.filter(
      (rule) => !mismatch(rule, `${upstream.kind} ${upstream.uid}`, use),
    );
    if (fitting.length === 0) {
      const why = bearing.map((rule) => mismatch(rule, `${upstream.kind} ${upstream.uid}`, use)!);
      return {
        misses:
          why.length > 0 ? why : [`${upstream.kind} ${upstream.uid} does not permit ${need.label}`],
      };
    }
    rules.push(...fitting);
  }
  return { rules };
}

/**
 * Whether a permission's target holds the subject's data for the product. A `fit` permission is
 * matched to the computed product whatever origin it names, since fitting is how it is computed.
 */
function touchesFor(target: Target, use: Use, subject: Subject, action: Action): boolean {
  if (!holds(target, subject)) return false;
  if (target.products && !target.products.includes(use.request.product)) return false;
  if (action === "fit") return true;
  return originCovers(target, use);
}

/** Whether a target's origin covers the request's. */
function originCovers(target: Target, use: Use): boolean {
  const origin = originOf(target);
  return origin === undefined || origin === use.origin;
}

/** Whether a customer permission's action, target, product and origin reach the subject. */
function bears(rule: RuleLike, action: Action, use: Use, subject: Subject): boolean {
  return (
    actionCovers(rule.action, action) &&
    holds(rule.target, subject) &&
    (!rule.target.products || rule.target.products.includes(use.request.product)) &&
    originCovers(rule.target, use)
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
function touches(target: Target, use: Use, subject: Subject): boolean {
  const origin = originOf(target);
  return (
    target.source === subject.source &&
    (!target.stations || target.stations.includes(subject.id)) &&
    (!target.deployments ||
      subject.deployment === undefined ||
      target.deployments.includes(subject.deployment)) &&
    (!target.products || target.products.includes(use.request.product)) &&
    (origin === undefined || origin === use.origin)
  );
}

/** Why a permission that bears on the subject does not fit the request now, or undefined when it does. */
function mismatch(rule: RuleLike, where: string, use: Use): string | undefined {
  const { request, now, purpose } = use;
  if (!within(now, rule.authorized))
    return `${where} authorizes ${rule.action} only ${span(rule.authorized)}`;
  if (
    rule.target.observed &&
    !(request.observed && intervalContains(rule.target.observed, request.observed))
  )
    return `${where} covers observations only ${span(rule.target.observed)}`;
  if (rule.purposes && !(purpose && rule.purposes.includes(purpose)))
    return `${where} limits ${rule.action} to the purposes ${rule.purposes.join(", ")}`;
  if (rule.territories && !(request.territory && rule.territories.includes(request.territory)))
    return `${where} limits ${rule.action} to the territories ${rule.territories.join(", ")}`;
  if (rule.stationCount !== undefined && request.subjects.length > rule.stationCount)
    return `${where} limits ${rule.action} to ${rule.stationCount} stations a request`;
  const horizon = durationMs(rule.predictionHorizon);
  if (request.product === "predictions" && horizon !== undefined) {
    const limit = new Date(now.getTime() + horizon);
    if (!request.predicted || request.predicted.to > limit)
      return `${where} limits predictions to ${rule.predictionHorizon} ahead, until ${limit.toISOString()}`;
  }
  return undefined;
}

/**
 * Whether a prohibition reaches this use of the subject, whatever its authorized period. A purpose
 * or territory limit matches a request that has none as well as one with a listed value. A station
 * count narrows it to requests for no more stations than that; a prediction horizon narrows it to
 * predictions that reach no further ahead, and to a predictions request with no predicted range.
 */
function prohibits(rule: RuleLike, action: Action, use: Use, subject: Subject): boolean {
  const { request, purpose, now } = use;
  const horizon = durationMs(rule.predictionHorizon);
  return (
    (rule.stationCount === undefined || request.subjects.length <= rule.stationCount) &&
    (horizon === undefined ||
      request.product !== "predictions" ||
      !request.predicted ||
      request.predicted.to.getTime() <= now.getTime() + horizon) &&
    relates(rule.action, action) &&
    (action === "fit"
      ? touchesFit(rule.target, use, subject)
      : touches(rule.target, use, subject)) &&
    intervalsOverlap(rule.target.observed ?? {}, request.observed ?? {}) &&
    (!rule.purposes || purpose === undefined || rule.purposes.includes(purpose)) &&
    (!rule.territories ||
      request.territory === undefined ||
      rule.territories.includes(request.territory))
  );
}

/** Whether a prohibition's target reaches the fitting a computed product needs, whatever origin it names. */
function touchesFit(target: Target, use: Use, subject: Subject): boolean {
  return touches({ ...target, origin: undefined }, use, subject);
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

/** Records `at` for a uid unless an earlier instant is already recorded. */
function earliest(instants: Map<string, Date>, uid: string, at: Date): void {
  const earlier = instants.get(uid);
  if (!earlier || at < earlier) instants.set(uid, at);
}

/** Whether a value is a Date holding a real instant. */
function valid(date: unknown): date is Date {
  return date instanceof Date && !Number.isNaN(date.getTime());
}
