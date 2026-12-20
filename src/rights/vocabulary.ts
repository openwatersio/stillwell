/** The IRI of Stillwell's rights profile, which a grant names in `profile`. */
export const PROFILE = "https://stillwell.openwaters.io/ns/rights/v1";

/** The party that is Stillwell: assignee of a provider grant, assigner of a customer grant. */
export const STILLWELL = "urn:stillwell:party:stillwell";

/** The longest a revocation may take to apply, in milliseconds: five minutes. */
export const REVOCATION_WINDOW_MS = 300_000;

/** Every action a rule may name: ODRL's `derive`, `display`, `distribute`, `reproduce` and `grantUse`, and the profile's own. */
export type Action =
  | "derive"
  | "display"
  | "distribute"
  | "reproduce"
  | "grantUse"
  | "fit"
  | "publish"
  | "deliverApi"
  | "bulkExport"
  | "storeOffline"
  | "distributeDerivative";

/** The actions in the vocabulary, in a fixed order. */
export const ACTIONS: readonly Action[] = [
  "derive",
  "display",
  "distribute",
  "reproduce",
  "grantUse",
  "fit",
  "publish",
  "deliverApi",
  "bulkExport",
  "storeOffline",
  "distributeDerivative",
];

/** The ODRL action each profile action is included in: fit is a derive; publish, deliverApi, bulkExport and distributeDerivative are a distribute; storeOffline is a reproduce. */
export const INCLUDED_IN: Partial<Record<Action, Action>> = {
  fit: "derive",
  publish: "distribute",
  deliverApi: "distribute",
  bulkExport: "distribute",
  distributeDerivative: "distribute",
  storeOffline: "reproduce",
};

/** The kinds of data a target may be narrowed to. */
export type Product = "levels" | "extremes" | "predictions" | "fits" | "constituents" | "datums";

/** The products in the vocabulary. */
export const PRODUCTS: readonly Product[] = [
  "levels",
  "extremes",
  "predictions",
  "fits",
  "constituents",
  "datums",
];

/** The products computed from observations rather than observed. */
export const DERIVED: ReadonlySet<Product> = new Set<Product>([
  "predictions",
  "fits",
  "constituents",
  "datums",
]);

/** The purposes a `purpose` constraint may name. */
export const PURPOSES = ["commercial", "research", "education", "personal", "navigation"] as const;

/** The obligations a permission may carry. */
export type DutyAction = "attribute" | "notice" | "report" | "delete";

/** The duty actions in the vocabulary. */
export const DUTY_ACTIONS: readonly DutyAction[] = ["attribute", "notice", "report", "delete"];

/** The constraint operands a rule may use: when use is authorized, what it is for, and where. */
export const OPERANDS = ["dateTime", "purpose", "spatial"] as const;

/** The constraint operators a rule may use. */
export const OPERATORS = ["eq", "lt", "lteq", "gt", "gteq", "isAnyOf"] as const;
