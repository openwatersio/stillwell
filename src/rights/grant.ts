import {
  ACTIONS,
  DUTY_ACTIONS,
  OPERANDS,
  OPERATORS,
  PRODUCTS,
  PROFILE,
  PURPOSES,
  REVOCATION_WINDOW_MS,
  STILLWELL,
  TERRITORIES,
} from "./vocabulary.ts";
import type { Action, DutyAction, Product } from "./vocabulary.ts";

/** A span of UTC time, half-open `[from, to)`; a missing side is unbounded. */
export interface Interval {
  from?: Date;
  to?: Date;
}

/** What a rule covers: a source, narrowed by station, deployment, product and the observation period. */
export interface Target {
  source: string;
  stations?: string[];
  deployments?: string[];
  products?: Product[];
  observed?: Interval;
}

/** An obligation on a permission; `within` is an ISO 8601 duration and belongs to `delete` only. */
export interface Duty {
  action: DutyAction;
  text?: string;
  within?: string;
}

/** One permission or prohibition: an action on a target during `authorized`, within the purposes and territories, with its duties. */
export interface Rule {
  action: Action;
  target: Target;
  authorized: Interval;
  purposes?: string[];
  territories?: string[];
  duties: Duty[];
}

/** A grant read from JSON: who gave it, to whom, which grants it rests on, and its rules. */
export interface Grant {
  uid: string;
  type: "Agreement" | "Set";
  assigner: string;
  assignee?: string;
  restsOn: string[];
  permissions: Rule[];
  prohibitions: Rule[];
}

const CONTEXT = ["http://www.w3.org/ns/odrl.jsonld", `${PROFILE}.jsonld`];
const PROVIDER_PARTY = /^urn:stillwell:party:[a-z0-9-]+$/;
const ACCOUNT_PREFIX = "urn:openwaters:account:";
const CUSTOMER_PARTY = /^urn:openwaters:account:[A-Za-z0-9_-]+$/;
/** A grant id: `urn:stillwell:grant:<slug>:<version>` for an Agreement, `urn:stillwell:terms:<slug>:<version>` for a Set. */
const UID = /^urn:stillwell:(grant|terms):([a-z0-9]+(?:-[a-z0-9]+)*):[1-9][0-9]*$/;
const SOURCE_ID = /^[a-z0-9][a-z0-9-]*$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/;
const DURATION =
  /^P(?!$)(?:(\d{1,9})Y)?(?:(\d{1,9})M)?(?:(\d{1,9})W)?(?:(\d{1,9})D)?(?:T(?=\d)(?:(\d{1,9})H)?(?:(\d{1,9})M)?(?:(\d{1,9})S)?)?$/;

const GRANT_KEYS = new Set([
  "@context",
  "@type",
  "uid",
  "profile",
  "assigner",
  "assignee",
  "restsOn",
  "revocationWithin",
  "permission",
  "prohibition",
]);
const RULE_KEYS = new Set(["action", "target", "constraint", "duty"]);
const TARGET_KEYS = new Set(["source", "station", "deployment", "product", "observationPeriod"]);
const DUTY_KEYS = new Set(["action", "text", "within"]);

const DATE_OPERATORS = ["gteq", "gt", "lt", "lteq"];
const SET_OPERATORS = ["eq", "isAnyOf"];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads a grant in Stillwell's ODRL profile. Anything the profile does not define is refused by
 * name, and every error is collected; nothing missing is read as permitted.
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
    context.some((entry, i) => entry !== CONTEXT[i])
  )
    errors.push(`@context must be exactly ${JSON.stringify(CONTEXT)}`);

  if (json.profile !== PROFILE) errors.push(`profile ${q(json.profile)} must be ${q(PROFILE)}`);

  const type = json["@type"];
  if (type !== "Agreement" && type !== "Set")
    errors.push(`@type ${q(type)} must be "Agreement" or "Set"`);

  let uid = "";
  const kind = type === "Set" ? "terms" : "grant";
  if (typeof json.uid === "string" && UID.exec(json.uid)?.[1] === kind) uid = json.uid;
  else errors.push(`uid ${q(json.uid)} must be urn:stillwell:${kind}:<slug>:<version>`);

  const assigner = party(json.assigner, "assigner", errors);
  const assignee =
    json.assignee === undefined ? undefined : party(json.assignee, "assignee", errors);
  const restsOn = restsOnOf(json.restsOn, type, errors);
  parties(type, assigner, assignee, errors);
  if (type === "Agreement" && assigner !== undefined && assignee !== undefined) {
    if (assignee === STILLWELL && restsOn.length > 0)
      errors.push("restsOn must be empty on a provider grant");
    if (assigner === STILLWELL && restsOn.length === 0 && Array.isArray(json.restsOn))
      errors.push("restsOn must name at least one grant on a customer grant");
    const account = assignee.startsWith(ACCOUNT_PREFIX)
      ? bare(assignee.slice(ACCOUNT_PREFIX.length))
      : "";
    // The slug followed by the version: urn:stillwell:grant:<slug>:<version> without its prefix.
    const id = bare(uid.split(":").slice(3).join(""));
    if (uid && account.length >= 6 && id.includes(account))
      errors.push("uid of a customer grant must not contain the account id");
  }

  if (json.revocationWithin !== undefined) {
    const ms =
      typeof json.revocationWithin === "string" ? durationMs(json.revocationWithin) : undefined;
    if (ms === undefined)
      errors.push(`revocationWithin ${q(json.revocationWithin)} is not an ISO 8601 duration`);
    else if (ms <= 0 || ms < REVOCATION_WINDOW_MS)
      errors.push(`revocationWithin ${q(json.revocationWithin)} is shorter than PT5M`);
  }

  const permissions = rulesOf(json.permission, "permission", errors);
  const prohibitions = rulesOf(json.prohibition, "prohibition", errors);

  if (errors.length > 0 || (type !== "Agreement" && type !== "Set") || assigner === undefined)
    return { errors };
  const grant: Grant = { uid, type, assigner, restsOn, permissions, prohibitions };
  if (assignee !== undefined) grant.assignee = assignee;
  return { grant };
}

/** Letters and digits only, lower-cased, so ids that differ only in separators and case compare equal. */
function bare(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

/** A value quoted for an error message; a value JSON cannot hold is named by its type. */
function q(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "undefined";
  } catch {
    return `a ${typeof value} JSON cannot hold`;
  }
}

/** A party URN of a known shape, or undefined with an error naming it. */
function party(value: unknown, field: string, errors: string[]): string | undefined {
  if (
    typeof value === "string" &&
    (value === STILLWELL || PROVIDER_PARTY.test(value) || CUSTOMER_PARTY.test(value))
  )
    return value;
  errors.push(`${field} ${q(value)} is not a party URN of the profile`);
  return undefined;
}

/** The uids a grant rests on: an array on an Agreement, absent on a Set. */
function restsOnOf(value: unknown, type: unknown, errors: string[]): string[] {
  if (type === "Set") {
    if (value !== undefined) errors.push("a Set has no restsOn");
    return [];
  }
  if (!Array.isArray(value) || value.some((uid) => typeof uid !== "string" || !UID.test(uid))) {
    errors.push(
      `restsOn ${q(value)} must be an array of urn:stillwell:grant or urn:stillwell:terms ids on an Agreement`,
    );
    return [];
  }
  return value as string[];
}

/** The assigner and assignee a grant's type allows. */
function parties(
  type: unknown,
  assigner: string | undefined,
  assignee: string | undefined,
  errors: string[],
) {
  if (type === "Set") {
    if (assignee !== undefined) errors.push(`a Set has no assignee, found ${q(assignee)}`);
    if ((assigner !== undefined && !PROVIDER_PARTY.test(assigner)) || assigner === STILLWELL)
      errors.push(`a Set's assigner ${q(assigner)} must be a provider party`);
    return;
  }
  if (type !== "Agreement" || assigner === undefined) return;
  if (assignee === undefined) {
    errors.push("an Agreement needs an assignee");
    return;
  }
  if ((assigner === STILLWELL) === (assignee === STILLWELL)) {
    errors.push(
      `exactly one of assigner ${q(assigner)} and assignee ${q(assignee)} must be ${q(STILLWELL)}`,
    );
  } else if (assigner === STILLWELL) {
    if (!CUSTOMER_PARTY.test(assignee))
      errors.push(`assignee ${q(assignee)} of a customer grant must be an account party`);
  } else if (!PROVIDER_PARTY.test(assigner)) {
    errors.push(`assigner ${q(assigner)} of a provider grant must be a provider party`);
  }
}

/**
 * Parses a duration to milliseconds, counting a year as 365 days and a month as 30. Each component
 * is at most nine digits and seconds take no fraction; undefined if malformed or not finite.
 */
function durationMs(value: string): number | undefined {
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

/** A full ISO 8601 UTC date string as a Date, or undefined if it is anything else or not a real instant. */
function dateOf(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const m = DATE.exec(value);
  if (!m) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const real =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second;
  return real ? date : undefined;
}

function rulesOf(value: unknown, field: "permission" | "prohibition", errors: string[]): Rule[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`${field} must be an array`);
    return [];
  }
  const rules: Rule[] = [];
  value.forEach((entry, i) => {
    const rule = ruleOf(entry, `${field}[${i}]`, field === "permission", errors);
    if (rule) rules.push(rule);
  });
  return rules;
}

function ruleOf(
  value: unknown,
  at: string,
  permission: boolean,
  errors: string[],
): Rule | undefined {
  if (!isObject(value)) {
    errors.push(`${at} must be an object`);
    return undefined;
  }
  const before = errors.length;
  const fail = (message: string) => errors.push(`${at}: ${message}`);
  for (const key of Object.keys(value)) {
    if (key === "duty" && !permission) fail("duty is only allowed on a permission");
    else if (!RULE_KEYS.has(key)) fail(`unknown key ${q(key)}`);
  }

  const action = value.action;
  if (typeof action !== "string" || !ACTIONS.includes(action as Action))
    fail(`unknown action ${q(action)}`);

  const target = targetOf(value.target, `${at}.target`, errors);
  const constraints = constraintsOf(value.constraint, at, errors);

  const duties: Duty[] = [];
  if (permission && value.duty !== undefined) {
    if (!Array.isArray(value.duty)) fail("duty must be an array");
    else
      value.duty.forEach((entry, i) => {
        const duty = dutyOf(entry, `${at}.duty[${i}]`, errors);
        if (duty) duties.push(duty);
      });
  }

  if (errors.length > before || target === undefined) return undefined;
  const rule: Rule = {
    action: action as Action,
    target,
    authorized: constraints.authorized,
    duties,
  };
  if (constraints.purposes) rule.purposes = constraints.purposes;
  if (constraints.territories) rule.territories = constraints.territories;
  return rule;
}

/** A string array of known values, or undefined with errors naming what is not known. */
function listOf(
  value: unknown,
  at: string,
  known: (item: string) => boolean,
  noun: string,
  errors: string[],
): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${at} must be a non-empty array`);
    return undefined;
  }
  let ok = true;
  for (const item of value)
    if (typeof item !== "string" || !known(item)) {
      errors.push(`${at}: unknown ${noun} ${q(item)}`);
      ok = false;
    }
  return ok ? (value as string[]) : undefined;
}

function targetOf(value: unknown, at: string, errors: string[]): Target | undefined {
  if (!isObject(value)) {
    errors.push(`${at} must be an object`);
    return undefined;
  }
  const before = errors.length;
  for (const key of Object.keys(value))
    if (!TARGET_KEYS.has(key)) errors.push(`${at}: unknown key ${q(key)}`);

  const source = value.source;
  if (typeof source !== "string" || !SOURCE_ID.test(source))
    errors.push(`${at}: source ${q(source)} is not a source id`);

  const target: Target = { source: typeof source === "string" ? source : "" };
  const id = (item: string) => item.length > 0;
  if (value.station !== undefined) {
    const stations = listOf(value.station, `${at}.station`, id, "station", errors);
    if (stations) target.stations = stations;
  }
  if (value.deployment !== undefined) {
    const deployments = listOf(value.deployment, `${at}.deployment`, id, "deployment", errors);
    if (deployments) target.deployments = deployments;
  }
  if (value.product !== undefined) {
    const products = listOf(
      value.product,
      `${at}.product`,
      (item) => PRODUCTS.includes(item as Product),
      "product",
      errors,
    );
    if (products) target.products = products as Product[];
  }
  if (target.deployments && target.stations?.length !== 1)
    errors.push(`${at}: a deployment needs a station list of exactly one station`);
  if (value.observationPeriod !== undefined) {
    const observed = periodOf(value.observationPeriod, `${at}.observationPeriod`, errors);
    if (observed) target.observed = observed;
  }
  return errors.length > before ? undefined : target;
}

/** A `{from, to}` period of full UTC dates with from before to. */
function periodOf(value: unknown, at: string, errors: string[]): Interval | undefined {
  if (!isObject(value)) {
    errors.push(`${at} must be an object`);
    return undefined;
  }
  const before = errors.length;
  const interval: Interval = {};
  if (!("from" in value) && !("to" in value)) errors.push(`${at}: needs a from or a to`);
  for (const key of Object.keys(value)) {
    if (key !== "from" && key !== "to") {
      errors.push(`${at}: unknown key ${q(key)}`);
      continue;
    }
    const date = dateOf(value[key]);
    if (date) interval[key] = date;
    else errors.push(`${at}.${key}: ${q(value[key])} is not a full ISO 8601 UTC date ending in Z`);
  }
  if (interval.from && interval.to && interval.from >= interval.to)
    errors.push(`${at}: from is not before to`);
  return errors.length > before ? undefined : interval;
}

interface Constraints {
  authorized: Interval;
  purposes?: string[];
  territories?: string[];
}

function constraintsOf(value: unknown, at: string, errors: string[]): Constraints {
  const result: Constraints = { authorized: {} };
  if (value === undefined) return result;
  if (!Array.isArray(value)) {
    errors.push(`${at}: constraint must be an array`);
    return result;
  }
  const seen = new Set<string>();
  const authorized = result.authorized;
  value.forEach((entry, i) => {
    const where = `${at}.constraint[${i}]`;
    if (!isObject(entry)) {
      errors.push(`${where} must be an object`);
      return;
    }
    for (const key of Object.keys(entry))
      if (!["leftOperand", "operator", "rightOperand"].includes(key))
        errors.push(`${where}: unknown key ${q(key)}`);
    const { leftOperand: operand, operator, rightOperand: right } = entry;
    if (typeof operand !== "string" || !(OPERANDS as readonly string[]).includes(operand)) {
      errors.push(`${where}: unknown operand ${q(operand)}`);
      return;
    }
    if (typeof operator !== "string" || !(OPERATORS as readonly string[]).includes(operator)) {
      errors.push(`${where}: unknown operator ${q(operator)}`);
      return;
    }
    const allowed = operand === "dateTime" ? DATE_OPERATORS : SET_OPERATORS;
    if (!allowed.includes(operator)) {
      errors.push(`${where}: operator ${q(operator)} is not allowed for ${operand}`);
      return;
    }

    if (operand === "dateTime") {
      const date = dateOf(right);
      if (!date) {
        errors.push(`${where}: ${q(right)} is not a full ISO 8601 UTC date ending in Z`);
        return;
      }
      const lower = operator === "gteq" || operator === "gt";
      const side = lower ? "from" : "to";
      if (authorized[side]) {
        errors.push(`${where}: a second dateTime ${lower ? "lower" : "upper"} bound`);
        return;
      }
      const exclusive = operator === "gt" || operator === "lteq";
      authorized[side] = exclusive ? new Date(date.getTime() + 1) : date;
      return;
    }

    if (seen.has(operand)) {
      errors.push(`${where}: a second ${operand} constraint`);
      return;
    }
    seen.add(operand);
    const items = operator === "eq" ? [right] : right;
    const known =
      operand === "purpose"
        ? (s: string) => (PURPOSES as readonly string[]).includes(s)
        : (s: string) => TERRITORIES.has(s);
    const list = listOf(
      items,
      `${where}.rightOperand`,
      known,
      operand === "purpose" ? "purpose" : "territory",
      errors,
    );
    if (!list) return;
    if (operand === "purpose") result.purposes = list;
    else result.territories = list;
  });
  if (authorized.from && authorized.to && authorized.from >= authorized.to)
    errors.push(`${at}: dateTime constraints leave no time authorized`);
  return result;
}

function dutyOf(value: unknown, at: string, errors: string[]): Duty | undefined {
  if (!isObject(value)) {
    errors.push(`${at} must be an object`);
    return undefined;
  }
  const before = errors.length;
  for (const key of Object.keys(value))
    if (!DUTY_KEYS.has(key)) errors.push(`${at}: unknown key ${q(key)}`);
  const action = value.action;
  if (typeof action !== "string" || !DUTY_ACTIONS.includes(action as DutyAction)) {
    errors.push(`${at}: unknown duty ${q(action)}`);
    return undefined;
  }
  const duty: Duty = { action: action as DutyAction };
  const textual = action === "attribute" || action === "notice";
  if (value.text !== undefined && !textual)
    errors.push(`${at}: text ${q(value.text)} is not allowed on ${q(action)}`);
  else if (textual && (typeof value.text !== "string" || value.text.trim() === ""))
    errors.push(`${at}: ${q(action)} needs text with at least one visible character`);
  else if (textual) duty.text = value.text as string;
  if (value.within !== undefined) {
    if (action !== "delete") errors.push(`${at}: "within" is only allowed on a delete duty`);
    else if (typeof value.within !== "string" || durationMs(value.within) === undefined)
      errors.push(`${at}: within ${q(value.within)} is not an ISO 8601 duration`);
    else if (durationMs(value.within)! <= 0)
      errors.push(`${at}: within ${q(value.within)} is not a positive duration`);
    else duty.within = value.within;
  }
  return errors.length > before ? undefined : duty;
}

/** Whether a value is an array whose every slot, holes included, satisfies `test`. */
function every(value: unknown, test: (item: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && Array.from(value).every(test);
}

function optional(value: unknown, test: (value: unknown) => boolean): boolean {
  return value === undefined || test(value);
}

const isString = (value: unknown): value is string => typeof value === "string";
const isStrings = (value: unknown) => every(value, isString);
const isInstant = (value: unknown) => value instanceof Date && !Number.isNaN(value.getTime());

function isInterval(value: unknown): boolean {
  return isObject(value) && optional(value.from, isInstant) && optional(value.to, isInstant);
}

function isTarget(value: unknown): boolean {
  return (
    isObject(value) &&
    isString(value.source) &&
    optional(value.stations, isStrings) &&
    optional(value.deployments, isStrings) &&
    optional(value.products, (products) =>
      every(products, (item) => PRODUCTS.includes(item as Product)),
    ) &&
    optional(value.observed, isInterval)
  );
}

function isDuty(value: unknown): boolean {
  return (
    isObject(value) &&
    DUTY_ACTIONS.includes(value.action as DutyAction) &&
    optional(value.text, isString) &&
    optional(value.within, isString)
  );
}

function isRule(value: unknown): boolean {
  return (
    isObject(value) &&
    ACTIONS.includes(value.action as Action) &&
    isTarget(value.target) &&
    isInterval(value.authorized) &&
    optional(value.purposes, isStrings) &&
    optional(value.territories, isStrings) &&
    every(value.duties, isDuty)
  );
}

/**
 * Whether a value has the shape of a grant `parseGrant` returns, down to every rule, target, date
 * and duty, so the code that reads grants can read it without throwing.
 */
export function isGrant(value: unknown): value is Grant {
  return (
    isObject(value) &&
    isString(value.uid) &&
    (value.type === "Agreement" || value.type === "Set") &&
    isString(value.assigner) &&
    optional(value.assignee, isString) &&
    isStrings(value.restsOn) &&
    every(value.permissions, isRule) &&
    every(value.prohibitions, isRule)
  );
}
