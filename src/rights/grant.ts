import { isTerms, parseTerms } from "./terms.ts";
import type { Rule } from "./terms.ts";
import { PROFILE, STILLWELL } from "./vocabulary.ts";

/** A rule of a customer grant: a rule of the record grammar with no evidence and no parties of its own. */
export type GrantRule = Omit<Rule, "evidence" | "holder" | "by">;

/** The classes of API key a grant may name as its recipient. The anonymous class is never one. */
export type KeyClass = "research" | "commercial";

/** The assignee that names every key of a class. */
export const KEY_CLASS_PARTY: Readonly<Record<KeyClass, string>> = {
  research: "urn:openwaters:keys:research",
  commercial: "urn:openwaters:keys:commercial",
};

/** The purposes a class grant's permission may name: a research key's use is research, a commercial key's is commercial. */
export const CLASS_PURPOSES: Readonly<Record<KeyClass, readonly string[]>> = {
  research: ["research", "education"],
  commercial: ["commercial"],
};

/** A customer grant read from JSON: Stillwell's grant to one account or one class of keys, the records it rests on, and its rules. */
export interface Grant {
  uid: string;
  assigner: typeof STILLWELL;
  assignee: string;
  /** The class an assignee of a class of keys names; absent for a grant to one account. */
  keyClass?: KeyClass;
  restsOn: string[];
  permissions: GrantRule[];
  prohibitions: GrantRule[];
}

const CONTEXT = ["http://www.w3.org/ns/odrl.jsonld", `${PROFILE}.jsonld`];
const ACCOUNT_PREFIX = "urn:openwaters:account:";
const ACCOUNT = /^urn:openwaters:account:[A-Za-z0-9_-]+$/;
const ANONYMOUS = "urn:openwaters:keys:anonymous";
/** A customer grant id: `urn:stillwell:grant:<slug>:<version>`. */
const UID = /^urn:stillwell:grant:[a-z0-9]+(?:-[a-z0-9]+)*:[1-9][0-9]*$/;
/** The id of a record a grant may rest on: published terms or a finding, `urn:stillwell:<kind>:<slug>:<version>`. */
const UPSTREAM_UID = /^urn:stillwell:(terms|finding):[a-z0-9]+(?:-[a-z0-9]+)*:[1-9][0-9]*$/;
/** The id of a decision record, which no grant rests on. */
const DECISION_UID = /^urn:stillwell:decision:/;

const GRANT_KEYS = new Set([
  "@context",
  "@type",
  "uid",
  "profile",
  "assigner",
  "assignee",
  "restsOn",
  "permission",
  "prohibition",
]);
/** Keys a record's rule takes, or other profiles' rules take, that a grant's rule does not. */
const TERMS_ONLY_RULE_KEYS = ["evidence", "assignee", "assigner"];

/**
 * The evidence a grant's rule is read with inside its envelope, since a record's rule needs some,
 * and taken off again: a grant is its own record and its rules carry none.
 */
const WRAPPED_EVIDENCE = [{ url: `${PROFILE}`, readOn: "2026-01-01" }];

/** The envelope a grant's rule is read in, so it follows the terms grammar exactly. */
const ENVELOPE = {
  "@context": CONTEXT,
  "@type": "Set",
  uid: "urn:stillwell:terms:grant-rule:1",
  profile: PROFILE,
  assigner: "urn:stillwell:party:grant-rule",
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A value quoted for an error message; a value JSON cannot hold is named by its type. */
function q(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "undefined";
  } catch {
    return `a ${typeof value} JSON cannot hold`;
  }
}

/**
 * Reads a customer grant, an ODRL `Agreement` in Stillwell's rights profile from Stillwell to one
 * account or one class of keys. Its rules follow the grammar of a source's terms, without evidence
 * or parties of their own. Anything the profile does not define is refused by name, errors are
 * collected across the whole grant, and it never throws.
 */
export function parseGrant(json: unknown): { grant: Grant } | { errors: string[] } {
  const errors: string[] = [];
  if (!isObject(json)) return { errors: ["a grant must be a JSON object"] };

  for (const key of Object.keys(json))
    if (!GRANT_KEYS.has(key)) errors.push(`unknown key ${q(key)}`);

  const context = json["@context"];
  if (
    !Array.isArray(context) ||
    context.length !== CONTEXT.length ||
    Array.from(context).some((entry, i) => entry !== CONTEXT[i])
  )
    errors.push(`@context must be exactly ${JSON.stringify(CONTEXT)}`);

  if (json.profile !== PROFILE) errors.push(`profile ${q(json.profile)} must be ${q(PROFILE)}`);

  const type = json["@type"];
  if (type === "Set") errors.push(`@type "Set" is a rights record, not a grant`);
  else if (type !== "Agreement") errors.push(`@type ${q(type)} must be "Agreement"`);

  const uid = typeof json.uid === "string" && UID.test(json.uid) ? json.uid : "";
  if (!uid) errors.push(`uid ${q(json.uid)} must be urn:stillwell:grant:<slug>:<version>`);

  if (json.assigner !== STILLWELL)
    errors.push(`assigner ${q(json.assigner)} must be ${q(STILLWELL)}`);

  const assignee = assigneeOf(json.assignee, errors);
  const keyClass = classOf(assignee);

  if (assignee?.startsWith(ACCOUNT_PREFIX) && uid) {
    const account = bare(assignee.slice(ACCOUNT_PREFIX.length));
    // The slug followed by the version: urn:stillwell:grant:<slug>:<version> without its prefix.
    const id = bare(uid.split(":").slice(3).join(""));
    if (account.length >= 6 && id.includes(account))
      errors.push("uid of a customer grant must not contain the account id");
  }

  const restsOn = restsOnOf(json.restsOn, errors);

  if (!Array.isArray(json.permission) || json.permission.length === 0)
    errors.push("permission must be a non-empty array");
  const permissions = rulesOf(json.permission, "permission", errors);
  const prohibitions = rulesOf(json.prohibition, "prohibition", errors);

  if (keyClass)
    permissions.forEach((rule, i) => {
      const allowed = CLASS_PURPOSES[keyClass];
      const where = `permission[${i}]`;
      if (!rule.purposes)
        errors.push(
          `${where}: a grant to the ${keyClass} class needs a purpose constraint within ${allowed.join(", ")}`,
        );
      else if (rule.purposes.some((purpose) => !allowed.includes(purpose)))
        errors.push(
          `${where}: a grant to the ${keyClass} class may name only the purposes ${allowed.join(", ")}`,
        );
    });

  if (errors.length > 0 || assignee === undefined) return { errors };
  const grant: Grant = { uid, assigner: STILLWELL, assignee, restsOn, permissions, prohibitions };
  if (keyClass) grant.keyClass = keyClass;
  return { grant };
}

/** Letters and digits only, lower-cased, so ids that differ only in separators and case compare equal. */
function bare(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

/** An assignee: one account, or the research or commercial class of keys. */
function assigneeOf(value: unknown, errors: string[]): string | undefined {
  if (value === ANONYMOUS) {
    errors.push(`assignee ${q(value)}: no grant names the anonymous class of keys`);
    return undefined;
  }
  if (typeof value === "string" && (ACCOUNT.test(value) || classOf(value))) return value;
  errors.push(
    `assignee ${q(value)} must be an account, ${q(KEY_CLASS_PARTY.research)} or ${q(KEY_CLASS_PARTY.commercial)}`,
  );
  return undefined;
}

/** The key class an assignee names, or undefined for an account or anything else. */
function classOf(assignee: string | undefined): KeyClass | undefined {
  if (assignee === KEY_CLASS_PARTY.research) return "research";
  if (assignee === KEY_CLASS_PARTY.commercial) return "commercial";
  return undefined;
}

/** The records a grant rests on: a non-empty list of terms and finding ids, none repeated and no decision. */
function restsOnOf(value: unknown, errors: string[]): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push("restsOn must be a non-empty array of terms or finding record ids");
    return [];
  }
  const seen = new Set<string>();
  let ok = true;
  for (const uid of Array.from(value)) {
    if (typeof uid === "string" && DECISION_UID.test(uid)) {
      errors.push(
        `restsOn entry ${q(uid)} is a decision record, Stillwell's own position, which backs no grant`,
      );
      ok = false;
    } else if (typeof uid !== "string" || !UPSTREAM_UID.test(uid)) {
      errors.push(
        `restsOn entry ${q(uid)} must be urn:stillwell:<kind>:<slug>:<version>, with kind terms or finding`,
      );
      ok = false;
    } else if (seen.has(uid)) {
      errors.push(`restsOn names ${q(uid)} twice`);
      ok = false;
    }
    if (typeof uid === "string") seen.add(uid);
  }
  return ok ? (value as string[]) : [];
}

/**
 * A grant's rules, each read by `parseTerms` inside a one-rule envelope so the grant follows the
 * terms grammar exactly, and errors renamed to the rule's place in the grant.
 */
function rulesOf(
  value: unknown,
  field: "permission" | "prohibition",
  errors: string[],
): GrantRule[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    if (field === "prohibition") errors.push(`${field} must be an array`);
    return [];
  }
  const rules: GrantRule[] = [];
  Array.from(value).forEach((entry, i) => {
    const at = `${field}[${i}]`;
    let inner: unknown = entry;
    if (isObject(entry)) {
      const kept: Json = {};
      for (const [key, item] of Object.entries(entry)) {
        if (TERMS_ONLY_RULE_KEYS.includes(key))
          errors.push(`${at}: ${q(key)} belongs to a rights record, not a grant`);
        else kept[key] = item;
      }
      inner = { ...kept, evidence: WRAPPED_EVIDENCE };
    }
    const result = parseTerms({ ...ENVELOPE, [field]: [inner] });
    if ("errors" in result) {
      const prefix = `${field}[0]`;
      for (const error of result.errors)
        errors.push(error.startsWith(prefix) ? `${at}${error.slice(prefix.length)}` : error);
      return;
    }
    const rule = (field === "permission" ? result.terms.permissions : result.terms.prohibitions)[0];
    if (!rule) return;
    const { evidence: _evidence, holder: _holder, by: _by, ...plain } = rule;
    const requested = plain.duties.findIndex((duty) => duty.requested);
    if (requested >= 0) {
      errors.push(
        `${at}.duty[${requested}]: a grant's duty is a condition of use, never only requested`,
      );
      return;
    }
    rules.push(plain);
  });
  return rules;
}

/** Whether a value has the shape of a rule `parseGrant` returns. */
function isGrantRule(value: unknown): boolean {
  if (!isObject(value) || "evidence" in value || "holder" in value || "by" in value) return false;
  const target = value.target;
  const source = isObject(target) ? target.source : undefined;
  const duties = Array.isArray(value.duties) ? Array.from(value.duties) : [];
  if (duties.some((duty) => isObject(duty) && "requested" in duty)) return false;
  return isTerms({
    kind: "terms",
    uid: ENVELOPE.uid,
    assigner: ENVELOPE.assigner,
    source,
    permissions: [{ ...value, evidence: WRAPPED_EVIDENCE, holder: "everyone", by: "provider" }],
    prohibitions: [],
  });
}

/**
 * Whether a value has the shape of the grant `parseGrant` returns, down to every rule, target, date
 * and duty, so the code that reads grants can read it without throwing.
 */
export function isGrant(value: unknown): value is Grant {
  return (
    isObject(value) &&
    typeof value.uid === "string" &&
    value.assigner === STILLWELL &&
    typeof value.assignee === "string" &&
    (value.keyClass === undefined || value.keyClass === classOf(value.assignee)) &&
    (value.keyClass !== undefined || classOf(value.assignee) === undefined) &&
    Array.isArray(value.restsOn) &&
    Array.from(value.restsOn).every((uid) => typeof uid === "string") &&
    Array.isArray(value.permissions) &&
    Array.from(value.permissions).every(isGrantRule) &&
    Array.isArray(value.prohibitions) &&
    Array.from(value.prohibitions).every(isGrantRule)
  );
}
