import { isGrant } from "./grant.ts";
import type { Grant, Interval, Rule, Target } from "./grant.ts";
import { DERIVED, INCLUDED_IN, STILLWELL } from "./vocabulary.ts";
import type { Action } from "./vocabulary.ts";

/** Whether action `a` is `b` or an ancestor of `b` through INCLUDED_IN. */
export function actionCovers(a: Action, b: Action): boolean {
  for (let current: Action | undefined = b; current; current = INCLUDED_IN[current])
    if (current === a) return true;
  return false;
}

/** Whether interval `a` contains interval `b`; an absent bound is unlimited. */
export function intervalContains(a: Interval, b: Interval): boolean {
  if (a.from && !(b.from && b.from >= a.from)) return false;
  if (a.to && !(b.to && b.to <= a.to)) return false;
  return true;
}

/** Whether two half-open intervals share an instant. */
export function intervalsOverlap(a: Interval, b: Interval): boolean {
  const from = a.from && b.from ? (a.from > b.from ? a.from : b.from) : (a.from ?? b.from);
  const to = a.to && b.to ? (a.to < b.to ? a.to : b.to) : (a.to ?? b.to);
  return !from || !to || from < to;
}

/** Whether limit `a` holds every item of limit `b`; an absent limit is unlimited. */
function listContains(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (!a) return true;
  return b !== undefined && b.every((item) => a.includes(item));
}

/** Whether two limits share an item; an absent limit shares with everything. */
function listsOverlap(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  return !a || !b || a.some((item) => b.includes(item));
}

/** Whether target `a` holds all of target `b`. */
function targetContains(a: Target, b: Target): boolean {
  return (
    a.source === b.source &&
    listContains(a.stations, b.stations) &&
    listContains(a.deployments, b.deployments) &&
    listContains(a.products, b.products) &&
    intervalContains(a.observed ?? {}, b.observed ?? {})
  );
}

/** Whether two targets can name the same observations. */
function targetsOverlap(a: Target, b: Target): boolean {
  return (
    a.source === b.source &&
    listsOverlap(a.stations, b.stations) &&
    listsOverlap(a.deployments, b.deployments) &&
    listsOverlap(a.products, b.products) &&
    intervalsOverlap(a.observed ?? {}, b.observed ?? {})
  );
}

/** Whether `a` is at least as wide as `b` in target, period, purposes and territories, whatever the actions. */
function reaches(a: Rule, b: Rule): boolean {
  return (
    targetContains(a.target, b.target) &&
    intervalContains(a.authorized, b.authorized) &&
    listContains(a.purposes, b.purposes) &&
    listContains(a.territories, b.territories)
  );
}

/** Whether a covers b: same or broader action, target, authorized period, purposes and territories. */
export function covers(a: Rule, b: Rule): boolean {
  return actionCovers(a.action, b.action) && reaches(a, b);
}

/** Whether an action lets Stillwell pass rights on to a customer: `grantUse` or `distribute`. */
export function sublicenses(action: Action): boolean {
  return action === "grantUse" || action === "distribute";
}

/** Whether a prohibition's action relates to the rule's and the two can apply to the same use. */
function overlaps(prohibition: Rule, rule: Rule): boolean {
  return (
    (actionCovers(prohibition.action, rule.action) ||
      actionCovers(rule.action, prohibition.action)) &&
    reachesOverlap(prohibition, rule)
  );
}

/** Whether two rules can apply to the same use, whatever their actions. */
function reachesOverlap(prohibition: Rule, rule: Rule): boolean {
  return (
    targetsOverlap(prohibition.target, rule.target) &&
    intervalsOverlap(prohibition.authorized, rule.authorized) &&
    listsOverlap(prohibition.purposes, rule.purposes) &&
    listsOverlap(prohibition.territories, rule.territories)
  );
}

/** Whether every duty of `upstream` appears in `duties`, compared by action, text and within. */
function dutiesCarried(upstream: Rule, duties: Rule["duties"]): boolean {
  return upstream.duties.every((needed) =>
    duties.some(
      (duty) =>
        duty.action === needed.action && duty.text === needed.text && duty.within === needed.within,
    ),
  );
}

/**
 * The part of a permission that is a computed product, as a `fit` of those products, or undefined
 * when it names only observed products. A permission with no product list names every product.
 */
function computedPart(rule: Rule): Rule | undefined {
  const products = (rule.target.products ?? [...DERIVED]).filter((product) => DERIVED.has(product));
  if (products.length === 0) return undefined;
  return { ...rule, action: "fit", target: { ...rule.target, products } };
}

/**
 * Why a customer grant exceeds the provider grants it rests on; empty when it doesn't. Each customer
 * permission rests on one grant that covers it, lets Stillwell sublicense it, and for a computed
 * product lets Stillwell fit it: permissions from two grants never combine.
 */
export function checkAuthority(grant: Grant, registry: Grant[]): string[] {
  if (!isGrant(grant)) return ["the grant checked is not a parsed grant"];
  if (!Array.isArray(registry) || !Array.from(registry).every(isGrant))
    return [`grant ${grant.uid} is checked against a registry that is not a list of parsed grants`];
  if (grant.type !== "Agreement" || grant.assigner !== STILLWELL)
    return [`grant ${grant.uid} is not a customer Agreement from Stillwell`];
  if (grant.restsOn.length === 0) return [`grant ${grant.uid} rests on no provider grant`];

  const reasons: string[] = [];
  const upstreams: Grant[] = [];
  for (const uid of grant.restsOn) {
    const matches = registry.filter((candidate) => candidate.uid === uid);
    const found = matches[0];
    if (matches.length > 1)
      reasons.push(
        `grant ${grant.uid} rests on ${uid}, which appears more than once in the registry`,
      );
    else if (!found)
      reasons.push(`grant ${grant.uid} rests on ${uid}, which is not in the registry`);
    else if (
      found.type === "Agreement" &&
      found.assignee === STILLWELL &&
      found.assigner !== STILLWELL
    )
      upstreams.push(found);
    else if (found.type === "Set") upstreams.push(found);
    else reasons.push(`grant ${grant.uid} rests on ${uid}, which is not a provider grant`);
  }
  if (upstreams.length === 0) return reasons;

  const names = upstreams.map((upstream) => upstream.uid).join(", ");
  const prohibitions = upstreams.flatMap((upstream) => upstream.prohibitions);

  for (const rule of grant.permissions) {
    const where = `permission ${rule.action} of ${grant.uid}`;
    const computed = computedPart(rule);
    const covering = upstreams.filter((upstream) =>
      upstream.permissions.some((permission) => covers(permission, rule)),
    );
    const carrying = covering.filter((upstream) =>
      upstream.permissions.some(
        (permission) => covers(permission, rule) && dutiesCarried(permission, rule.duties),
      ),
    );
    const sublicensing = carrying.filter((upstream) =>
      upstream.permissions.some(
        (permission) => sublicenses(permission.action) && reaches(permission, rule),
      ),
    );
    const inside = sublicensing.filter((upstream) =>
      upstream.permissions.some(
        (permission) =>
          sublicenses(permission.action) &&
          reaches(permission, rule) &&
          dutiesCarried(permission, rule.duties),
      ),
    );
    if (covering.length === 0) reasons.push(`${where} is not covered by ${names}`);
    else if (carrying.length === 0) reasons.push(`${where} drops a duty required by ${names}`);
    else if (sublicensing.length === 0)
      reasons.push(
        `${where} is not covered by a grantUse or distribute permission in the grant that covers it, ${carrying.map((upstream) => upstream.uid).join(", ")}`,
      );
    else if (inside.length === 0)
      reasons.push(
        `${where} drops a duty required by a grantUse or distribute permission in ${sublicensing.map((upstream) => upstream.uid).join(", ")}`,
      );
    else if (
      computed &&
      !inside.some((upstream) =>
        upstream.permissions.some(
          (permission) =>
            actionCovers(permission.action, "fit") &&
            targetContains(permission.target, computed.target) &&
            intervalContains(permission.authorized, computed.authorized),
        ),
      )
    )
      reasons.push(
        `${where} has no fit or derive permission for fitting ${computed.target.products!.join(", ")} in the grant that covers it, ${inside.map((upstream) => upstream.uid).join(", ")}`,
      );

    if (
      prohibitions.some(
        (prohibition) =>
          overlaps(prohibition, rule) ||
          (computed !== undefined && overlaps(prohibition, computed)),
      )
    )
      reasons.push(`${where} overlaps a prohibition in ${names}`);
    else if (
      prohibitions.some(
        (prohibition) => sublicenses(prohibition.action) && reachesOverlap(prohibition, rule),
      )
    )
      reasons.push(`${where} overlaps a prohibition on grantUse or distribute in ${names}`);
  }
  return reasons;
}
