import { isGrant } from "./grant.ts";
import type { Grant, GrantRule } from "./grant.ts";
import { isTerms } from "./terms.ts";
import type { Duty, Interval, Target, Terms } from "./terms.ts";
import { DERIVED, INCLUDED_IN } from "./vocabulary.ts";
import type { Action, Origin } from "./vocabulary.ts";

/** The parts of a rule the authority check and the decision read: a grant's rule or a terms rule. */
export type RuleLike = GrantRule;

const DURATION =
  /^P(?!$)(?:(\d{1,9})Y)?(?:(\d{1,9})M)?(?:(\d{1,9})W)?(?:(\d{1,9})D)?(?:T(?=\d)(?:(\d{1,9})H)?(?:(\d{1,9})M)?(?:(\d{1,9})S)?)?$/;

/**
 * A duration in milliseconds, counting a year as 365 days and a month as 30, as the terms reader
 * does; undefined if malformed.
 */
export function durationMs(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const m = DURATION.exec(value);
  if (!m) return undefined;
  const [years, months, weeks, days, hours, minutes, seconds] = m
    .slice(1)
    .map((s) => (s ? Number(s) : 0));
  const day = 86_400_000;
  const ms =
    years! * 365 * day +
    months! * 30 * day +
    weeks! * 7 * day +
    days! * day +
    hours! * 3_600_000 +
    minutes! * 60_000 +
    seconds! * 1000;
  return Number.isFinite(ms) ? ms : undefined;
}

/** Whether action `a` is `b` or an ancestor of `b` through INCLUDED_IN. */
export function actionCovers(a: Action, b: Action): boolean {
  for (let current: Action | undefined = b; current; current = INCLUDED_IN[current])
    if (current === a) return true;
  return false;
}

/** Whether one action is, includes or is included in the other. */
export function relates(a: Action, b: Action): boolean {
  return actionCovers(a, b) || actionCovers(b, a);
}

/** Whether an action lets Stillwell pass rights on to a customer: `grantUse` or `distribute`. */
export function sublicenses(action: Action): boolean {
  return action === "grantUse" || action === "distribute";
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

/**
 * Where a target's data comes from: observed products only are always supplied, and otherwise
 * the target's own `origin`, undefined when it covers both.
 */
export function originOf(target: Target): Origin | undefined {
  if (target.products && target.products.every((product) => !DERIVED.has(product)))
    return "supplied";
  return target.origin;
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

/** Whether target `a` holds all of target `b`, origin included. */
function targetContains(a: Target, b: Target): boolean {
  const origin = originOf(a);
  return (
    a.source === b.source &&
    listContains(a.stations, b.stations) &&
    listContains(a.deployments, b.deployments) &&
    listContains(a.products, b.products) &&
    (origin === undefined || originOf(b) === origin) &&
    intervalContains(a.observed ?? {}, b.observed ?? {})
  );
}

/** Whether two targets can name the same data. */
function targetsOverlap(a: Target, b: Target): boolean {
  const [x, y] = [originOf(a), originOf(b)];
  return (
    a.source === b.source &&
    listsOverlap(a.stations, b.stations) &&
    listsOverlap(a.deployments, b.deployments) &&
    listsOverlap(a.products, b.products) &&
    (x === undefined || y === undefined || x === y) &&
    intervalsOverlap(a.observed ?? {}, b.observed ?? {})
  );
}

/** Whether a rule's target can hold predictions. */
function holdsPredictions(rule: RuleLike): boolean {
  return !rule.target.products || rule.target.products.includes("predictions");
}

/**
 * Whether `a` is at least as wide as `b` in target, authorized period, purposes, territories,
 * prediction horizon and station count, whatever the actions. A horizon or station count on `a`
 * covers only a `b` that has one no larger; a horizon matters only where `b` can hold predictions.
 */
function reaches(a: RuleLike, b: RuleLike): boolean {
  const horizon = durationMs(a.predictionHorizon);
  const own = durationMs(b.predictionHorizon);
  return (
    targetContains(a.target, b.target) &&
    intervalContains(a.authorized, b.authorized) &&
    listContains(a.purposes, b.purposes) &&
    listContains(a.territories, b.territories) &&
    (horizon === undefined || !holdsPredictions(b) || (own !== undefined && own <= horizon)) &&
    (a.stationCount === undefined ||
      (b.stationCount !== undefined && b.stationCount <= a.stationCount))
  );
}

/** Whether a covers b: same or broader action, and at least as wide in everything else. */
export function covers(a: RuleLike, b: RuleLike): boolean {
  return actionCovers(a.action, b.action) && reaches(a, b);
}

/** Whether two rules can apply to the same use, whatever their actions. */
function reachesOverlap(a: RuleLike, b: RuleLike): boolean {
  return (
    targetsOverlap(a.target, b.target) &&
    intervalsOverlap(a.authorized, b.authorized) &&
    listsOverlap(a.purposes, b.purposes) &&
    listsOverlap(a.territories, b.territories)
  );
}

/** Whether a prohibition's action relates to the rule's and the two can apply to the same use. */
function overlaps(prohibition: RuleLike, rule: RuleLike): boolean {
  return relates(prohibition.action, rule.action) && reachesOverlap(prohibition, rule);
}

/**
 * Whether `duties` carry one upstream duty: `attribute`, `notice` and `obtainConsent` with the same
 * text, `delete` and `refresh` within no longer than upstream's, and the others present.
 */
function carries(needed: Duty, duties: readonly Duty[]): boolean {
  return duties.some((duty) => {
    if (duty.action !== needed.action) return false;
    if (needed.action === "attribute" || needed.action === "notice")
      return duty.text === needed.text;
    if (needed.action === "obtainConsent")
      return needed.text === undefined || duty.text === needed.text;
    if (needed.action === "delete" || needed.action === "refresh") {
      const limit = durationMs(needed.within);
      if (limit === undefined) return true;
      const own = durationMs(duty.within);
      return own !== undefined && own <= limit;
    }
    return true;
  });
}

/** Whether every required duty of an upstream rule is carried by `duties`; a `requested` one need not be. */
export function dutiesCarried(upstream: RuleLike, duties: readonly Duty[]): boolean {
  return upstream.duties.every((needed) => needed.requested === true || carries(needed, duties));
}

/**
 * The part of a permission that Stillwell computes, as a `fit` of its derived products, or
 * undefined when it names only observed products or only the provider's own supplied ones. A
 * permission with no product list names every product, and one with no origin names both.
 */
export function computedPart(rule: RuleLike): RuleLike | undefined {
  if (rule.target.origin === "supplied") return undefined;
  const products = (rule.target.products ?? [...DERIVED]).filter((product) => DERIVED.has(product));
  if (products.length === 0) return undefined;
  return { ...rule, action: "fit", target: { ...rule.target, products, origin: "computed" } };
}

/**
 * The permissions of a record that can supply authority: the provider's, in its published terms or
 * in a finding of what it granted Stillwell. A decision record supplies none.
 */
export function providerPermissions(record: Terms): RuleLike[] {
  if (record.kind === "decision") return [];
  return record.permissions.filter((rule) => rule.by === "provider");
}

/** The decision records in a registry: Stillwell's own positions, whose prohibitions bind its grants. */
export function decisionsIn(registry: Terms[]): Terms[] {
  return registry.filter((record) => record.kind === "decision");
}

/**
 * Why one customer permission is not backed by the records it can rest on; empty when one record
 * backs it. That record, published terms or a finding, must permit the action on a covering target
 * with constraints at least as wide, permit `grantUse` or `distribute` as widely, and for a product
 * Stillwell computes permit `fit` or `derive` of it, each carrying its required duties into the
 * customer's. Permissions from two records never combine, and a decision never backs a customer. A
 * prohibition that overlaps the permission defeats it, whether it sits in a record the grant rests
 * on or in one of Stillwell's `decisions`.
 */
export function permissionProblems(
  grantUid: string,
  rule: RuleLike,
  upstreams: Terms[],
  decisions: Terms[] = [],
): string[] {
  const where = `permission ${rule.action} of ${grantUid}`;
  const names = upstreams.map((upstream) => upstream.uid).join(", ") || "no record";
  const computed = computedPart(rule);
  const reasons: string[] = [];

  const covering = upstreams.filter((upstream) =>
    providerPermissions(upstream).some((permission) => covers(permission, rule)),
  );
  const carrying = covering.filter((upstream) =>
    providerPermissions(upstream).some(
      (permission) => covers(permission, rule) && dutiesCarried(permission, rule.duties),
    ),
  );
  const sublicensing = carrying.filter((upstream) =>
    providerPermissions(upstream).some(
      (permission) => sublicenses(permission.action) && reaches(permission, rule),
    ),
  );
  const inside = sublicensing.filter((upstream) =>
    providerPermissions(upstream).some(
      (permission) =>
        sublicenses(permission.action) &&
        reaches(permission, rule) &&
        dutiesCarried(permission, rule.duties),
    ),
  );
  const fitting = computed
    ? inside.filter((upstream) =>
        providerPermissions(upstream).some(
          (permission) => covers(permission, computed) && dutiesCarried(permission, rule.duties),
        ),
      )
    : inside;

  if (covering.length === 0)
    reasons.push(`${where} is not covered by the provider's rules in ${names}`);
  else if (carrying.length === 0) reasons.push(`${where} drops a duty required by ${names}`);
  else if (sublicensing.length === 0)
    reasons.push(
      `${where} is not covered by a grantUse or distribute permission in the record that covers it, ${carrying.map((upstream) => upstream.uid).join(", ")}`,
    );
  else if (inside.length === 0)
    reasons.push(
      `${where} drops a duty required by a grantUse or distribute permission in ${sublicensing.map((upstream) => upstream.uid).join(", ")}`,
    );
  else if (fitting.length === 0)
    reasons.push(
      `${where} has no fit or derive permission for computing ${computed!.target.products!.join(", ")} in the record that covers it, ${inside.map((upstream) => upstream.uid).join(", ")}`,
    );

  const records = [...upstreams, ...decisions.filter((record) => !upstreams.includes(record))];
  const barring = (test: (prohibition: RuleLike) => boolean) =>
    records
      .filter((record) => record.prohibitions.some(test))
      .map((record) => record.uid)
      .join(", ");
  const overlapping = barring(
    (prohibition) =>
      overlaps(prohibition, rule) || (computed !== undefined && overlaps(prohibition, computed)),
  );
  const unsublicensable = barring(
    (prohibition) => sublicenses(prohibition.action) && reachesOverlap(prohibition, rule),
  );
  if (overlapping) reasons.push(`${where} overlaps a prohibition in ${overlapping}`);
  else if (unsublicensable)
    reasons.push(`${where} overlaps a prohibition on grantUse or distribute in ${unsublicensable}`);
  return reasons;
}

/**
 * The records a grant rests on, found once each in `registry`, and a reason for each it names that is
 * missing, appears more than once, or is a decision.
 */
export function upstreamsOf(
  grant: Grant,
  registry: Terms[],
): { upstreams: Terms[]; reasons: string[] } {
  const upstreams: Terms[] = [];
  const reasons: string[] = [];
  for (const uid of grant.restsOn) {
    const matches = registry.filter((candidate) => candidate.uid === uid);
    if (matches.length > 1)
      reasons.push(
        `grant ${grant.uid} rests on ${uid}, which appears more than once in the registry`,
      );
    else if (matches.length === 0)
      reasons.push(`grant ${grant.uid} rests on ${uid}, which is not in the registry`);
    else if (matches[0]!.kind === "decision")
      reasons.push(`grant ${grant.uid} rests on ${uid}, a decision, which backs no grant`);
    else upstreams.push(matches[0]!);
  }
  return { upstreams, reasons };
}

/**
 * Why a customer grant exceeds the records it rests on; empty when it does not. Each customer
 * permission rests on one terms or finding record named in `restsOn`, and no prohibition in those
 * records or in the registry's decisions may overlap it, as `permissionProblems` sets out. It never
 * throws: a grant or registry of the wrong shape gets a reason.
 */
export function checkAuthority(grant: Grant, records: Terms[]): string[] {
  if (!isGrant(grant)) return ["the grant checked is not a parsed grant"];
  if (!Array.isArray(records) || !Array.from(records).every(isTerms))
    return [
      `grant ${grant.uid} is checked against a registry that is not a list of parsed records`,
    ];
  if (grant.restsOn.length === 0) return [`grant ${grant.uid} rests on no record`];
  const { upstreams, reasons } = upstreamsOf(grant, records);
  if (upstreams.length === 0) return reasons;
  const decisions = decisionsIn(records);
  for (const rule of grant.permissions)
    reasons.push(...permissionProblems(grant.uid, rule, upstreams, decisions));
  return reasons;
}
