import {
  ACTIONS,
  DUTY_ACTIONS,
  OPERANDS,
  OPERATORS,
  PRODUCTS,
  PROFILE,
  DERIVED,
  ORIGINS,
  PURPOSES,
  TERRITORIES,
} from "./vocabulary.ts";
import type { Action, DutyAction, Origin, Product } from "./vocabulary.ts";
import { sourceIdProblem } from "../sources/ids.ts";

/** A span of UTC time, half-open `[from, to)`; a missing side is unbounded. */
export interface Interval {
  from?: Date;
  to?: Date;
}

/** What a rule covers: a source, narrowed by station, deployment, product, origin and the observation period. */
export interface Target {
  source: string;
  stations?: string[];
  deployments?: string[];
  products?: Product[];
  origin?: Origin;
  observed?: Interval;
}

/** An obligation on a permission; `within` is an ISO 8601 duration and belongs to `delete` and `refresh` only. */
export interface Duty {
  action: DutyAction;
  text?: string;
  within?: string;
}

/** Where in the provider's published terms a rule was read, and when. */
export interface Evidence {
  url: string;
  readOn: string;
  section?: string;
  digest?: string;
}

/**
 * One permission or prohibition: an action on a target during `authorized`, within the purposes,
 * territories, prediction horizon and station count, with its duties and the evidence for it.
 */
export interface Rule {
  action: Action;
  target: Target;
  authorized: Interval;
  purposes?: string[];
  territories?: string[];
  predictionHorizon?: string;
  stationCount?: number;
  duties: Duty[];
  evidence?: Evidence[];
}

/** A use the published terms do not settle, with the question to put to the provider. */
export interface Unconfirmed {
  action: Action;
  question: string;
  products?: Product[];
}

/** A source's published terms read from JSON: the provider that publishes them, the one source they cover, their rules and the uses they leave open. */
export interface Terms {
  uid: string;
  assigner: string;
  source: string;
  permissions: Rule[];
  prohibitions: Rule[];
  unconfirmed: Unconfirmed[];
}

const CONTEXT = ["http://www.w3.org/ns/odrl.jsonld", `${PROFILE}.jsonld`];
const PROVIDER_PARTY = /^urn:stillwell:party:[a-z0-9-]+$/;
/** A terms id: `urn:stillwell:terms:<slug>:<version>`. */
const UID = /^urn:stillwell:terms:[a-z0-9]+(?:-[a-z0-9]+)*:[1-9][0-9]*$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/;
const DURATION =
  /^P(?!$)(?:(\d{1,9})Y)?(?:(\d{1,9})M)?(?:(\d{1,9})W)?(?:(\d{1,9})D)?(?:T(?=\d)(?:(\d{1,9})H)?(?:(\d{1,9})M)?(?:(\d{1,9})S)?)?$/;

const TERMS_KEYS = new Set([
  "@context",
  "@type",
  "uid",
  "profile",
  "assigner",
  "permission",
  "prohibition",
  "unconfirmed",
]);
const RULE_KEYS = new Set(["action", "target", "constraint", "duty", "evidence"]);
const TARGET_KEYS = new Set([
  "source",
  "station",
  "deployment",
  "product",
  "origin",
  "observationPeriod",
]);
const DUTY_KEYS = new Set(["action", "text", "within"]);
const EVIDENCE_KEYS = new Set(["url", "readOn", "section", "digest"]);
const UNCONFIRMED_KEYS = new Set(["action", "question", "product"]);

const DATE_OPERATORS = ["gteq", "gt", "lt", "lteq"];
const SET_OPERATORS = ["eq", "isAnyOf"];
const BOUND_OPERATORS = ["lteq"];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An array's slots in order, a hole read as undefined so it is refused like any other bad entry. */
function slots(value: unknown[]): unknown[] {
  return Array.from(value);
}

/** Whether text holds a character that is not whitespace, a control or format character, or a separator. */
function visible(value: unknown): value is string {
  return typeof value === "string" && /[^\p{Z}\p{C}]/u.test(value);
}

/**
 * Reads a source's published terms, an ODRL `Set` in Stillwell's profile. Anything the profile does
 * not define is refused by name, and errors are collected across the whole record; within one entry,
 * an error that leaves the rest unreadable ends the checks on that entry. Nothing missing is read as
 * permitted.
 */
export function parseTerms(json: unknown): { terms: Terms } | { errors: string[] } {
  const errors: string[] = [];
  if (!isObject(json)) return { errors: ["terms must be a JSON object"] };

  for (const key of Object.keys(json))
    if (!TERMS_KEYS.has(key)) errors.push(`unknown key ${q(key)}`);

  const context = json["@context"];
  if (
    !Array.isArray(context) ||
    context.length !== CONTEXT.length ||
    slots(context).some((entry, i) => entry !== CONTEXT[i])
  )
    errors.push(`@context must be exactly ${JSON.stringify(CONTEXT)}`);

  if (json.profile !== PROFILE) errors.push(`profile ${q(json.profile)} must be ${q(PROFILE)}`);

  const type = json["@type"];
  if (type === "Agreement") errors.push(`@type "Agreement" is not in this profile`);
  else if (type !== "Set") errors.push(`@type ${q(type)} must be "Set"`);

  const uid = typeof json.uid === "string" && UID.test(json.uid) ? json.uid : "";
  if (!uid) errors.push(`uid ${q(json.uid)} must be urn:stillwell:terms:<slug>:<version>`);

  const assigner =
    typeof json.assigner === "string" && PROVIDER_PARTY.test(json.assigner) ? json.assigner : "";
  if (!assigner) errors.push(`assigner ${q(json.assigner)} is not a provider party`);

  const permissions = rulesOf(json.permission, "permission", errors);
  const prohibitions = rulesOf(json.prohibition, "prohibition", errors);
  const rules = [...permissions, ...prohibitions];
  const unconfirmed = unconfirmedOf(json.unconfirmed, permissions, prohibitions, errors);

  const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  if (count(json.permission) + count(json.prohibition) === 0)
    errors.push("terms need at least one permission or prohibition");
  const sources = [...new Set(rules.map((rule) => rule.target.source))];
  if (sources.length > 1)
    errors.push(`rules name more than one source: ${sources.map((id) => q(id)).join(" and ")}`);

  if (errors.length > 0 || sources.length !== 1) return { errors };
  return {
    terms: { uid, assigner, source: sources[0]!, permissions, prohibitions, unconfirmed },
  };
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

/** An error naming `value` unless it is a positive ISO 8601 duration; undefined if it is one. */
function durationError(value: unknown, field: string): string | undefined {
  const ms = typeof value === "string" ? durationMs(value) : undefined;
  if (ms === undefined) return `${field} ${q(value)} is not an ISO 8601 duration`;
  if (ms <= 0) return `${field} ${q(value)} is not a positive duration`;
  return undefined;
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
  slots(value).forEach((entry, i) => {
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
      slots(value.duty).forEach((entry, i) => {
        const duty = dutyOf(entry, `${at}.duty[${i}]`, errors);
        if (duty) duties.push(duty);
      });
  }

  const evidence =
    value.evidence === undefined ? undefined : evidenceOf(value.evidence, at, errors);

  if (errors.length > before || target === undefined) return undefined;
  const rule: Rule = {
    action: action as Action,
    target,
    authorized: constraints.authorized,
    duties,
  };
  if (constraints.purposes) rule.purposes = constraints.purposes;
  if (constraints.territories) rule.territories = constraints.territories;
  if (constraints.predictionHorizon) rule.predictionHorizon = constraints.predictionHorizon;
  if (constraints.stationCount) rule.stationCount = constraints.stationCount;
  if (evidence) rule.evidence = evidence;
  return rule;
}

/** A non-empty string array of known values, none repeated, or undefined with errors naming each one that is not. */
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
  const seen = new Set<string>();
  for (const item of slots(value)) {
    if (typeof item !== "string" || !known(item)) {
      errors.push(`${at}: unknown ${noun} ${q(item)}`);
      ok = false;
    } else if (seen.has(item)) {
      errors.push(`${at}: repeated ${noun} ${q(item)}`);
      ok = false;
    }
    if (typeof item === "string") seen.add(item);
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
  const problem = typeof source === "string" ? sourceIdProblem(source) : null;
  if (typeof source !== "string") errors.push(`${at}: source ${q(source)} is not a source id`);
  else if (problem) errors.push(`${at}: source ${problem}`);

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
  if (value.origin !== undefined) {
    if (typeof value.origin !== "string" || !ORIGINS.includes(value.origin as Origin))
      errors.push(`${at}: unknown origin ${q(value.origin)}`);
    else if (
      value.origin === "computed" &&
      target.products?.every((product) => !DERIVED.has(product))
    )
      errors.push(`${at}: origin "computed" does not apply to observed products only`);
    else target.origin = value.origin as Origin;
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
  predictionHorizon?: string;
  stationCount?: number;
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
  slots(value).forEach((entry, i) => {
    const where = `${at}.constraint[${i}]`;
    if (!isObject(entry)) {
      errors.push(`${where} must be an object`);
      return;
    }
    for (const key of Object.keys(entry))
      if (!["leftOperand", "operator", "rightOperand"].includes(key))
        errors.push(`${where}: unknown key ${q(key)}`);
    const { leftOperand: operand, operator, rightOperand: right } = entry;
    const knownOperand =
      typeof operand === "string" && (OPERANDS as readonly string[]).includes(operand);
    const knownOperator =
      typeof operator === "string" && (OPERATORS as readonly string[]).includes(operator);
    if (!knownOperand) errors.push(`${where}: unknown operand ${q(operand)}`);
    if (!knownOperator) errors.push(`${where}: unknown operator ${q(operator)}`);
    if (!knownOperand || !knownOperator) return;
    const allowed =
      operand === "dateTime"
        ? DATE_OPERATORS
        : operand === "purpose" || operand === "spatial"
          ? SET_OPERATORS
          : BOUND_OPERATORS;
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
    if (operand === "predictionHorizon") {
      const error = durationError(right, "predictionHorizon");
      if (error) errors.push(`${where}: ${error}`);
      else result.predictionHorizon = right as string;
      return;
    }
    if (operand === "stationCount") {
      if (typeof right !== "number" || !Number.isSafeInteger(right) || right < 1)
        errors.push(`${where}: stationCount ${q(right)} is not a positive whole number`);
      else result.stationCount = right;
      return;
    }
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
    if (value.text !== undefined && !visible(value.text))
      errors.push(`${at}: text ${q(value.text)} has no visible character`);
    return undefined;
  }
  const duty: Duty = { action: action as DutyAction };
  const needsText = action === "attribute" || action === "notice";
  const takesText = needsText || action === "obtainConsent";
  const shown = visible(value.text);
  if (value.text !== undefined && !takesText)
    errors.push(`${at}: text ${q(value.text)} is not allowed on ${q(action)}`);
  else if (needsText && !shown)
    errors.push(`${at}: ${q(action)} needs text with at least one visible character`);
  else if (value.text !== undefined && !shown)
    errors.push(`${at}: ${q(action)} text needs at least one visible character`);
  else if (value.text !== undefined) duty.text = value.text as string;
  const takesWithin = action === "delete" || action === "refresh";
  if (value.within !== undefined && !takesWithin)
    errors.push(`${at}: "within" is only allowed on a delete or refresh duty`);
  else if (value.within === undefined && action === "refresh")
    errors.push(`${at}: "refresh" needs within, a positive ISO 8601 duration`);
  else if (value.within !== undefined) {
    const error = durationError(value.within, "within");
    if (error) errors.push(`${at}: ${error}`);
    else duty.within = value.within as string;
  }
  return errors.length > before ? undefined : duty;
}

/** A rule's evidence: a non-empty list of citations of the published terms. */
function evidenceOf(value: unknown, at: string, errors: string[]): Evidence[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${at}.evidence must be a non-empty array`);
    return undefined;
  }
  const before = errors.length;
  const list: Evidence[] = [];
  slots(value).forEach((entry, i) => {
    const where = `${at}.evidence[${i}]`;
    if (!isObject(entry)) {
      errors.push(`${where} must be an object`);
      return;
    }
    for (const key of Object.keys(entry))
      if (!EVIDENCE_KEYS.has(key)) errors.push(`${where}: unknown key ${q(key)}`);
    const { url, readOn, section, digest } = entry;
    if (!isHttps(url)) errors.push(`${where}: url ${q(url)} is not an https URL`);
    if (!isDay(readOn)) errors.push(`${where}: readOn ${q(readOn)} is not a YYYY-MM-DD date`);
    if (section !== undefined && !visible(section))
      errors.push(`${where}: section ${q(section)} needs at least one visible character`);
    if (digest !== undefined && (typeof digest !== "string" || !DIGEST.test(digest)))
      errors.push(`${where}: digest ${q(digest)} is not sha256: and 64 lower-case hex digits`);
    const cited: Evidence = { url: url as string, readOn: readOn as string };
    if (section !== undefined) cited.section = section as string;
    if (digest !== undefined) cited.digest = digest as string;
    list.push(cited);
  });
  return errors.length > before ? undefined : list;
}

/** Whether a value is an absolute https URL with a host. */
function isHttps(value: unknown): boolean {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

/** Whether a value is a `YYYY-MM-DD` calendar date that exists. */
function isDay(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const m = DAY.exec(value);
  if (!m) return false;
  const [year, month, day] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
  );
}

/**
 * The uses the terms leave open. An action appears at most once for the same product list, and never
 * where a rule with the same action already covers one of its products.
 */
function unconfirmedOf(
  value: unknown,
  permissions: Rule[],
  prohibitions: Rule[],
  errors: string[],
): Unconfirmed[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push("unconfirmed must be an array");
    return [];
  }
  const list: Unconfirmed[] = [];
  const seen = new Set<string>();
  slots(value).forEach((entry, i) => {
    const at = `unconfirmed[${i}]`;
    if (!isObject(entry)) {
      errors.push(`${at} must be an object`);
      return;
    }
    const before = errors.length;
    for (const key of Object.keys(entry))
      if (!UNCONFIRMED_KEYS.has(key)) errors.push(`${at}: unknown key ${q(key)}`);
    const { action, question } = entry;
    if (typeof action !== "string" || !ACTIONS.includes(action as Action))
      errors.push(`${at}: unknown action ${q(action)}`);
    if (!visible(question)) errors.push(`${at}: question needs at least one visible character`);
    const products =
      entry.product === undefined
        ? undefined
        : (listOf(
            entry.product,
            `${at}.product`,
            (item) => PRODUCTS.includes(item as Product),
            "product",
            errors,
          ) as Product[] | undefined);
    if (errors.length > before) return;
    const key = `${action as string} ${products ? [...products].sort().join(",") : "*"}`;
    if (seen.has(key)) {
      errors.push(`${at}: ${q(action)} appears twice for the same products`);
      return;
    }
    seen.add(key);
    const overlaps = (rule: Rule) =>
      rule.action === action &&
      (rule.target.products === undefined ||
        products === undefined ||
        rule.target.products.some((product) => products.includes(product)));
    const settled = permissions.some(overlaps)
      ? "permission"
      : prohibitions.some(overlaps)
        ? "prohibition"
        : undefined;
    if (settled) {
      errors.push(`${at}: a ${settled} on ${q(action)} already settles it`);
      return;
    }
    const open: Unconfirmed = { action: action as Action, question: question as string };
    if (products) open.products = products;
    list.push(open);
  });
  return list;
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
    optional(value.origin, (origin) => ORIGINS.includes(origin as Origin)) &&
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
    optional(value.predictionHorizon, isString) &&
    optional(value.stationCount, (count) => typeof count === "number") &&
    every(value.duties, isDuty) &&
    optional(value.evidence, (list) => every(list, isEvidence))
  );
}

function isEvidence(value: unknown): boolean {
  return (
    isObject(value) &&
    isString(value.url) &&
    isString(value.readOn) &&
    optional(value.section, isString) &&
    optional(value.digest, isString)
  );
}

function isUnconfirmed(value: unknown): boolean {
  return (
    isObject(value) &&
    ACTIONS.includes(value.action as Action) &&
    isString(value.question) &&
    optional(value.products, (products) =>
      every(products, (item) => PRODUCTS.includes(item as Product)),
    )
  );
}

/**
 * Whether a value has the shape of the terms `parseTerms` returns, down to every rule, target, date
 * and duty, so the code that reads terms can read it without throwing.
 */
export function isTerms(value: unknown): value is Terms {
  return (
    isObject(value) &&
    isString(value.uid) &&
    isString(value.assigner) &&
    isString(value.source) &&
    every(value.permissions, isRule) &&
    every(value.prohibitions, isRule) &&
    every(value.unconfirmed, isUnconfirmed)
  );
}
