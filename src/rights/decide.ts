import {
  actionCovers,
  checkAuthority,
  intervalContains,
  intervalsOverlap,
  sublicenses,
} from "./authority.ts";
import { isGrant } from "./grant.ts";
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
const UNREAD_REGISTRY =
  "the registry is not a list of parsed grants and revocations, so no private grant was read";

/**
 * Decides a recipient's request from the grants behind it; anything unclear is denied. It returns
 * a decision for any input: a malformed request is denied, and a malformed registry is read as
 * holding no private grant.
 */
export function decide(request: Request, registry: Registry, now: Date): Decision {
  const invalid = invalidRequest(request, now);
  if (invalid.length > 0) return deny(invalid);

  const readable = wellFormed(registry);
  const grants = readable ? registry.grants : [];
  const revocations = readable ? registry.revocations : [];
  const notes = readable ? [] : [UNREAD_REGISTRY];

  // A uid that more than one grant carries names no grant for permissions: no copy permits
  // anything. The prohibitions of every copy the decision reaches still apply, unrevoked, since a
  // revocation cannot be tied to one copy.
  const carriers = new Map<string, Grant[]>();
  for (const grant of grants) carriers.set(grant.uid, [...(carriers.get(grant.uid) ?? []), grant]);
  const shared = (uid: string) => (carriers.get(uid)?.length ?? 0) > 1;
  const byUid = new Map<string, Grant>();
  for (const grant of grants) if (!shared(grant.uid)) byUid.set(grant.uid, grant);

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

  const held: Grant[] = [];
  const copies: Grant[] = [];
  const chains: Chain[] = [];
  const unusable: { grant: Grant; why: string }[] = [];
  if (request.recipient !== undefined)
    for (const grant of grants) {
      if (
        grant.type !== "Agreement" ||
        grant.assigner !== STILLWELL ||
        grant.assignee !== request.recipient
      )
        continue;
      if (shared(grant.uid)) {
        copies.push(grant);
        unusable.push({ grant, why: `grant ${grant.uid} appears more than once in the registry` });
        continue;
      }
      held.push(grant);
      const why = unusableBecause(grant, byUid, shared, revoked, grants);
      if (why) unusable.push({ grant, why });
      else chains.push({ grant, upstreams: grant.restsOn.map((uid) => byUid.get(uid)!) });
    }

  // Every grant the recipient holds whose prohibitions apply, usable or not, and every grant
  // behind one of them whose prohibitions apply: present once and not revoked, or every copy of
  // a shared uid.
  const own = [...held.filter((grant) => !prohibitionsRevoked(grant.uid)), ...copies];
  const behind: Grant[] = [];
  for (const uid of new Set(own.flatMap((grant) => grant.restsOn))) {
    if (shared(uid)) behind.push(...carriers.get(uid)!);
    else {
      const upstream = byUid.get(uid);
      if (upstream && !prohibitionsRevoked(uid)) behind.push(upstream);
    }
  }

  const uses: Use[] = [];
  const unmatched: { subject: Subject; misses: string[] }[] = [];
  for (const subject of request.subjects) {
    const result = evaluate(request, subject, chains, own, behind, unusable, now);
    if ("use" in result) uses.push(result.use);
    else unmatched.push({ subject, misses: [...new Set(result.misses)] });
  }

  if (unmatched.length === 0) {
    const read = [
      ...held,
      ...copies,
      ...behind,
      ...held.flatMap((grant) => grant.restsOn.flatMap((uid) => byUid.get(uid) ?? [])),
    ];
    return permit(uses, chains, untilOf(request, read, validlyRevokedAt, now));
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

/** Whether a registry is an object holding a list of parsed grants and a list of revocations, each naming a grant. */
function wellFormed(registry: unknown): registry is Registry {
  return (
    isObject(registry) &&
    Array.isArray(registry.grants) &&
    Array.from(registry.grants).every(isGrant) &&
    Array.isArray(registry.revocations) &&
    Array.from(registry.revocations).every(
      (revocation) => isObject(revocation) && typeof revocation.grant === "string",
    )
  );
}

/** Why a request cannot be decided at all: not a request, no station, a withheld or malformed one, a value outside the vocabulary, or no valid time. */
function invalidRequest(request: unknown, now: unknown): string[] {
  if (!isObject(request)) return ["the request is not an object"];
  if (request.recipient !== undefined && typeof request.recipient !== "string")
    return ["the recipient is not an account id"];
  if (!(ACTIONS as readonly unknown[]).includes(request.action))
    return [`the action ${shown(request.action)} is not in the vocabulary`];
  if (!(PRODUCTS as readonly unknown[]).includes(request.product))
    return [`the product ${shown(request.product)} is not in the vocabulary`];
  if (request.purpose !== undefined && !(PURPOSES as readonly unknown[]).includes(request.purpose))
    return [`the purpose ${shown(request.purpose)} is not in the vocabulary`];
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
  const observed = request.observed;
  if (
    !isObject(observed) ||
    !valid(observed.from) ||
    !valid(observed.to) ||
    observed.from >= observed.to
  )
    return ["the observed range is not a range"];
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
  shared: (uid: string) => boolean,
  revoked: (uid: string) => boolean,
  registry: Grant[],
): string | undefined {
  if (revoked(grant.uid)) return `grant ${grant.uid} is revoked`;
  for (const uid of grant.restsOn) {
    if (shared(uid))
      return `grant ${grant.uid} rests on ${uid}, which appears more than once in the registry`;
    if (!byUid.has(uid)) return `grant ${grant.uid} rests on ${uid}, which is not in the registry`;
    if (revoked(uid)) return `grant ${grant.uid} rests on ${uid}, which is revoked`;
  }
  const exceeds = checkAuthority(grant, registry);
  if (exceeds.length > 0)
    return `grant ${grant.uid} exceeds the grants it rests on: ${exceeds.join("; ")}`;
  return undefined;
}

/**
 * One subject's use under the recipient's grants, or the reasons it has none. `own` is every grant
 * the recipient holds, usable or not, whose prohibitions apply, and `behind` every grant behind
 * one of them whose prohibitions apply.
 */
function evaluate(
  request: Request,
  subject: Subject,
  chains: Chain[],
  own: Grant[],
  behind: Grant[],
  unusable: { grant: Grant; why: string }[],
  now: Date,
): { use: Use } | { misses: string[] } {
  const derived = DERIVED.has(request.product);
  const uses: Action[] = derived ? [request.action, "fit"] : [request.action];

  const barring: { rule: Rule; uid: string; action: Action }[] = [];
  for (const grant of own)
    for (const rule of grant.prohibitions)
      for (const action of uses) barring.push({ rule, uid: grant.uid, action });
  for (const grant of behind)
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

/** Records `at` for a uid unless an earlier instant is already recorded. */
function earliest(instants: Map<string, Date>, uid: string, at: Date): void {
  const earlier = instants.get(uid);
  if (!earlier || at < earlier) instants.set(uid, at);
}

/** Whether a value is a Date holding a real instant. */
function valid(date: unknown): date is Date {
  return date instanceof Date && !Number.isNaN(date.getTime());
}
