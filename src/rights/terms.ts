import {
  ACTIONS,
  DUTY_ACTIONS,
  OPERANDS,
  OPERATORS,
  PRODUCTS,
  PROFILE,
  STILLWELL,
  DERIVED,
  ORIGINS,
  PRIVATE_EVIDENCE,
  PURPOSES,
  RECORD_KINDS,
  TERRITORIES,
} from "./vocabulary.ts";
import type {
  Action,
  DutyAction,
  Origin,
  PrivateEvidence,
  Product,
  RecordKind,
} from "./vocabulary.ts";
import { sourceIdProblem } from "../sources/ids.ts";
import { isStationDir, isUrlSafe } from "../store/paths.ts";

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

/**
 * An obligation on a permission; `within` is an ISO 8601 duration and belongs to `delete` and
 * `refresh` only. A `requested` attribute or notice is asked for without being a condition of use.
 */
export interface Duty {
  action: DutyAction;
  text?: string;
  within?: string;
  requested?: true;
}

/** A public fact: where in the provider's published terms a rule was read, and when. */
export interface PublicEvidence {
  url: string;
  readOn: string;
  section?: string;
  digest?: string;
}

/** A private finding: what kind it is and its date; it names no person, document or tracker. */
export interface PrivateFinding {
  private: PrivateEvidence;
  readOn: string;
}

/** What a rule rests on: a public fact or a private finding. */
export type Evidence = PublicEvidence | PrivateFinding;

/**
 * One permission or prohibition: an action on a target during `authorized`, within the purposes,
 * territories, prediction horizon and station count, with its duties and the evidence for it.
 * `holder` is who the rule is for: everyone, or Stillwell alone. `by` is whose position it is: the
 * provider's, or Stillwell's own decision. Both follow from the record's kind.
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
  evidence: Evidence[];
  holder: "everyone" | "stillwell";
  by: "provider" | "stillwell";
}

/** A record read from JSON: its kind, who it is from, the one source it covers and its rules. */
export interface Terms {
  kind: RecordKind;
  uid: string;
  assigner: string;
  source: string;
  permissions: Rule[];
  prohibitions: Rule[];
}

const CONTEXT = ["http://www.w3.org/ns/odrl.jsonld", `${PROFILE}.jsonld`];
const PROVIDER_PARTY = /^urn:stillwell:party:[a-z0-9-]+$/;
/** A record id, `urn:stillwell:<kind>:<slug>:<version>`, whose namespace is the record's kind. */
const UID = /^urn:stillwell:(terms|decision|finding):[a-z0-9]+(?:-[a-z0-9]+)*:[1-9][0-9]*$/;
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
const DUTY_KEYS = new Set(["action", "text", "within", "requested"]);
const EVIDENCE_KEYS = new Set(["url", "readOn", "section", "digest"]);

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

/** Whether text holds a letter or a number, a blank letter such as a Hangul filler aside. */
function visible(value: unknown): value is string {
  return typeof value === "string" && /[^\P{L}\u115f\u1160\u3164\uffa0]|\p{N}/u.test(value);
}

/**
 * Reads a record from its JSON text: refuses text that is not JSON, and any object that repeats a
 * key, however the key is escaped, then reads what it holds with `parseTerms`. Never throws.
 */
export function readTerms(text: string): { terms: Terms } | { errors: string[] } {
  if (typeof text !== "string") return { errors: ["a record's text must be a string"] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { errors: [`not JSON: ${(error as Error).message}`] };
  }
  const repeats = repeatedKeys(text);
  const result = parseTerms(json);
  if (repeats.length === 0) return result;
  return { errors: [...repeats, ...("errors" in result ? result.errors : [])] };
}

/** An object or array open while `repeatedKeys` scans, with the path that leads to it. */
type Frame =
  | { kind: "object"; path: string; keys: Set<string>; key?: string; expectKey: boolean }
  | { kind: "array"; path: string; index: number };

/**
 * An error for each key an object in `text` repeats, naming the key and the object's path. `text`
 * must be valid JSON, so every quote outside a string opens one, and each key is compared decoded.
 */
function repeatedKeys(text: string): string[] {
  const errors: string[] = [];
  const stack: Frame[] = [];
  const childPath = () => {
    const top = stack.at(-1);
    if (!top) return "";
    if (top.kind === "array") return `${top.path}[${top.index}]`;
    return top.path ? `${top.path}.${top.key}` : (top.key ?? "");
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const top = stack.at(-1);
      if (top?.kind === "object" && top.expectKey) {
        const key = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.keys.has(key)) errors.push(`repeated key ${q(key)} in ${top.path || "the record"}`);
        top.keys.add(key);
        top.key = key;
        top.expectKey = false;
      }
      i = j;
    } else if (c === "{") {
      stack.push({ kind: "object", path: childPath(), keys: new Set(), expectKey: true });
    } else if (c === "[") {
      stack.push({ kind: "array", path: childPath(), index: 0 });
    } else if (c === "}" || c === "]") {
      stack.pop();
    } else if (c === ",") {
      const top = stack.at(-1);
      if (top?.kind === "object") top.expectKey = true;
      else if (top) top.index++;
    }
  }
  return errors;
}

/**
 * Reads a record, an ODRL `Set` in Stillwell's rights profile: a provider's published terms, a
 * decision of Stillwell's, or a finding. Anything the profile does not define is refused by name, and errors are collected across the whole record; within one entry,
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

  const match = typeof json.uid === "string" ? UID.exec(json.uid) : null;
  const kind = match?.[1] as RecordKind | undefined;
  const uid = match ? (json.uid as string) : "";
  if (!uid)
    errors.push(
      `uid ${q(json.uid)} must be urn:stillwell:<kind>:<slug>:<version>, with kind terms, decision or finding`,
    );

  const assigner = typeof json.assigner === "string" ? json.assigner : "";
  if (kind === "decision" && assigner !== STILLWELL)
    errors.push(`assigner ${q(json.assigner)} of a decision record must be ${q(STILLWELL)}`);
  else if (kind !== "decision" && (!PROVIDER_PARTY.test(assigner) || assigner === STILLWELL))
    errors.push(`assigner ${q(json.assigner)} is not a provider party`);

  const permissions = rulesOf(json.permission, "permission", kind, errors);
  const prohibitions = rulesOf(json.prohibition, "prohibition", kind, errors);
  const rules = [...permissions, ...prohibitions];

  const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  if (count(json.permission) + count(json.prohibition) === 0)
    errors.push("a record needs at least one permission or prohibition");
  const sources = [...new Set([...sourcesOf(json.permission), ...sourcesOf(json.prohibition)])];
  if (sources.length > 1)
    errors.push(`rules name more than one source: ${sources.map((id) => q(id)).join(" and ")}`);

  const source = rules[0]?.target.source;
  if (errors.length > 0 || source === undefined || kind === undefined) return { errors };
  return { terms: { kind, uid, assigner, source, permissions, prohibitions } };
}

/** Every source string a list of rules names, read even from rules that are otherwise refused. */
function sourcesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return slots(value).flatMap((rule) =>
    isObject(rule) && isObject(rule.target) && typeof rule.target.source === "string"
      ? [rule.target.source]
      : [],
  );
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

function rulesOf(
  value: unknown,
  field: "permission" | "prohibition",
  kind: RecordKind | undefined,
  errors: string[],
): Rule[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`${field} must be an array`);
    return [];
  }
  const rules: Rule[] = [];
  slots(value).forEach((entry, i) => {
    const rule = ruleOf(entry, `${field}[${i}]`, field === "permission", kind, errors);
    if (rule) rules.push(rule);
  });
  return rules;
}

function ruleOf(
  value: unknown,
  at: string,
  permission: boolean,
  kind: RecordKind | undefined,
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
        const where = `${at}.duty[${i}]`;
        const duty = dutyOf(entry, where, errors);
        if (!duty) return;
        const repeat = duties.some(
          (other) =>
            other.action === duty.action && (duty.action !== "notice" || other.text === duty.text),
        );
        if (repeat) errors.push(`${where}: a second ${q(duty.action)} duty`);
        else duties.push(duty);
      });
  }

  if (value.evidence === undefined) fail("a rule needs evidence");
  const evidence =
    value.evidence === undefined ? undefined : evidenceOf(value.evidence, at, errors);

  const misfit = kind && evidence ? evidenceMisfit(kind, evidence) : undefined;
  if (misfit) fail(misfit);

  if (errors.length > before || target === undefined || kind === undefined || !evidence)
    return undefined;
  const rule: Rule = {
    action: action as Action,
    target,
    authorized: constraints.authorized,
    duties,
    evidence,
    ...partiesOf(kind),
  };
  if (constraints.purposes) rule.purposes = constraints.purposes;
  if (constraints.territories) rule.territories = constraints.territories;
  if (constraints.predictionHorizon) rule.predictionHorizon = constraints.predictionHorizon;
  if (constraints.stationCount) rule.stationCount = constraints.stationCount;
  return rule;
}

/** Who a record's rules are for and whose position they are, which its kind decides. */
function partiesOf(kind: RecordKind): Pick<Rule, "holder" | "by"> {
  if (kind === "terms") return { holder: "everyone", by: "provider" };
  if (kind === "finding") return { holder: "stillwell", by: "provider" };
  return { holder: "stillwell", by: "stillwell" };
}

/**
 * Why a rule's evidence does not fit its record's kind, or undefined if it does: published terms rest
 * on public evidence only, a finding on at least one agreement or correspondence and no decision, and
 * a decision on exactly one decision and nothing else private.
 */
function evidenceMisfit(kind: RecordKind, evidence: readonly Evidence[]): string | undefined {
  const kinds = evidence.flatMap((entry) => ("private" in entry ? [entry.private] : []));
  if (kind === "terms")
    return kinds.length > 0 ? "published terms rest on public evidence only" : undefined;
  if (kind === "finding") {
    if (kinds.includes("decision")) return "a finding record holds no decision";
    if (kinds.length === 0)
      return "a rule of a finding record rests on at least one agreement or correspondence";
    return undefined;
  }
  if (kinds.some((each) => each !== "decision"))
    return "a decision record holds no agreement or correspondence";
  if (kinds.length !== 1) return "a rule of a decision record rests on exactly one decision";
  return undefined;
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
  const id = (item: string) => isUrlSafe(item);
  const station = (item: string) => isUrlSafe(item) && isStationDir(item);
  if (value.station !== undefined) {
    const stations = listOf(value.station, `${at}.station`, station, "station", errors);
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
  if (value.requested !== undefined) {
    if (!needsText)
      errors.push(`${at}: "requested" is only allowed on an attribute or notice duty`);
    else if (value.requested !== true)
      errors.push(`${at}: requested ${q(value.requested)} must be true, or absent when required`);
    else duty.requested = true;
  }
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
    if ("private" in entry) {
      const finding = findingOf(entry, where, errors);
      if (!finding) return;
      const repeat = list.some(
        (other) =>
          "private" in other &&
          other.private === finding.private &&
          other.readOn === finding.readOn,
      );
      if (repeat)
        errors.push(`${where}: a second ${q(finding.private)} finding on ${finding.readOn}`);
      else list.push(finding);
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
    const cited: PublicEvidence = { url: url as string, readOn: readOn as string };
    if (list.some((other) => "url" in other && other.url === url && other.section === section))
      errors.push(
        `${where}: ${q(url)} is already cited${section === undefined ? "" : ` for section ${q(section)}`}`,
      );
    if (section !== undefined) cited.section = section as string;
    if (digest !== undefined) cited.digest = digest as string;
    list.push(cited);
  });
  return errors.length > before ? undefined : list;
}

/** A private finding: its kind and a real `YYYY-MM-DD` date, with no other key. */
function findingOf(entry: Json, where: string, errors: string[]): PrivateFinding | undefined {
  const before = errors.length;
  for (const key of Object.keys(entry))
    if (key !== "private" && key !== "readOn")
      errors.push(`${where}: ${q(key)} is not allowed on private evidence`);
  const { private: kind, readOn } = entry;
  if (typeof kind !== "string" || !PRIVATE_EVIDENCE.includes(kind as PrivateEvidence))
    errors.push(`${where}: unknown private evidence ${q(kind)}`);
  if (!isDay(readOn)) errors.push(`${where}: readOn ${q(readOn)} is not a YYYY-MM-DD date`);
  if (errors.length > before) return undefined;
  return { private: kind as PrivateEvidence, readOn: readOn as string };
}

/** Whether a value is an absolute https IRI with a host, as written: no space, control, format or surrogate character, noncharacter, or character IRIs exclude. */
function isHttps(value: unknown): boolean {
  if (typeof value !== "string" || !value.startsWith("https://")) return false;
  if (/[\s\p{Cc}\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}<>"{}|\\^`]/u.test(value)) return false;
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
    optional(value.within, isString) &&
    optional(value.requested, (requested) => requested === true)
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
    Array.isArray(value.evidence) &&
    value.evidence.length > 0 &&
    every(value.evidence, isEvidence)
  );
}

/** Whether a rule's `holder`, `by` and evidence are the ones its record's kind calls for. */
function fitsKind(rule: Json, kind: RecordKind): boolean {
  const parties = partiesOf(kind);
  return (
    rule.holder === parties.holder &&
    rule.by === parties.by &&
    Array.isArray(rule.evidence) &&
    evidenceMisfit(kind, rule.evidence as Evidence[]) === undefined
  );
}

function isEvidence(value: unknown): boolean {
  if (isObject(value) && "private" in value)
    return (
      PRIVATE_EVIDENCE.includes(value.private as PrivateEvidence) &&
      isString(value.readOn) &&
      Object.keys(value).every((key) => key === "private" || key === "readOn")
    );
  return (
    isObject(value) &&
    isString(value.url) &&
    isString(value.readOn) &&
    optional(value.section, isString) &&
    optional(value.digest, isString)
  );
}

/**
 * Whether a value has the shape of the terms `parseTerms` returns, down to every rule, target, date
 * and duty, so the code that reads terms can read it without throwing.
 */
export function isTerms(value: unknown): value is Terms {
  if (
    !isObject(value) ||
    !RECORD_KINDS.includes(value.kind as RecordKind) ||
    !isString(value.uid) ||
    UID.exec(value.uid)?.[1] !== value.kind ||
    !isString(value.assigner) ||
    !isString(value.source) ||
    !every(value.permissions, isRule) ||
    !every(value.prohibitions, isRule)
  )
    return false;
  const kind = value.kind as RecordKind;
  const fromStillwell = value.assigner === STILLWELL;
  if (kind === "decision" ? !fromStillwell : fromStillwell || !PROVIDER_PARTY.test(value.assigner))
    return false;
  return [...(value.permissions as Json[]), ...(value.prohibitions as Json[])].every(
    (rule) => (rule.target as Json).source === value.source && fitsKind(rule, kind),
  );
}
