import type { Rule, Terms } from "./terms.ts";
import type { Action } from "./vocabulary.ts";

/** What a source's terms allow everyone, in two answers; anything the terms leave unclear is false. */
export interface Summary {
  redistribution: boolean;
  commercialUse: boolean;
}

/** The actions whose permission lets anyone pass the whole source on. */
const REDISTRIBUTE: readonly Action[] = ["publish", "distribute"];

/** The actions whose permission lets a commercial user deliver the whole source to others. */
const DELIVER: readonly Action[] = ["distribute", "deliverApi"];

/**
 * Summarizes a source's terms: whether anyone may pass the whole source on for any purpose, and
 * whether a commercial user may. Both need a permission on the whole source with no limit on
 * territory, station count or prediction horizon and no fee or consent owed, and no prohibition
 * that takes it back.
 */
export function summarize(terms: Terms): Summary {
  const open = terms.permissions.filter(
    (rule) => wholeSource(rule) && unlimited(rule) && free(rule),
  );
  const redistribution =
    open.some((rule) => REDISTRIBUTE.includes(rule.action) && rule.purposes === undefined) &&
    !terms.prohibitions.some(
      (rule) => REDISTRIBUTE.includes(rule.action) && wholeSource(rule) && unconstrained(rule),
    );
  const commercialUse =
    open.some((rule) => DELIVER.includes(rule.action) && forCommercial(rule)) &&
    !terms.prohibitions.some((rule) => DELIVER.includes(rule.action) && forCommercial(rule));
  return { redistribution, commercialUse };
}

/** Whether a rule's target covers every station, product and observation the provider supplies. */
function wholeSource(rule: Rule): boolean {
  const { stations, deployments, products, observed, origin } = rule.target;
  return (
    stations === undefined &&
    deployments === undefined &&
    products === undefined &&
    observed === undefined &&
    origin !== "computed"
  );
}

/** Whether a rule sets no limit on territory, station count or prediction horizon. */
function unlimited(rule: Rule): boolean {
  return (
    rule.territories === undefined &&
    rule.stationCount === undefined &&
    rule.predictionHorizon === undefined
  );
}

/** Whether a rule owes no fee and needs no consent. */
function free(rule: Rule): boolean {
  return !rule.duties.some(
    (duty) => duty.action === "compensate" || duty.action === "obtainConsent",
  );
}

/** Whether a rule has no constraint of any kind. */
function unconstrained(rule: Rule): boolean {
  return (
    unlimited(rule) &&
    rule.purposes === undefined &&
    rule.authorized.from === undefined &&
    rule.authorized.to === undefined
  );
}

/** Whether a rule applies to commercial use: it names no purpose, or names commercial. */
function forCommercial(rule: Rule): boolean {
  return rule.purposes === undefined || rule.purposes.includes("commercial");
}
