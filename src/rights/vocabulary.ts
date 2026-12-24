/** The IRI of Stillwell's rights profile, which every record names in `profile`. */
export const PROFILE = "https://stillwell.openwaters.io/ns/rights/v1";

/**
 * The kinds of record, each named by its uid's namespace: a provider's published `terms`, for
 * everyone; Stillwell's own `decision`, for itself; and a `finding`, what a provider agreed or said to
 * Stillwell, which is private and never in this repository.
 */
export type RecordKind = "terms" | "decision" | "finding";

/** The record kinds in the vocabulary. */
export const RECORD_KINDS: readonly RecordKind[] = ["terms", "decision", "finding"];

/** The party that is Stillwell: the assigner of a decision record, and never of any other. */
export const STILLWELL = "urn:stillwell:party:stillwell";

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

/** Where a target's data comes from: the provider's own product as supplied, or computed by Stillwell from the provider's observations. */
export type Origin = "supplied" | "computed";

/** The origins in the vocabulary. */
export const ORIGINS: readonly Origin[] = ["supplied", "computed"];

/**
 * The kinds of private finding a rule's evidence may rest on: the provider agreed it with Stillwell in
 * writing, the provider said it in reply to a question, or it is a decision: the maintainers' own
 * reading of the best public information they have, made where the provider's pages do not settle a
 * use and the provider has not answered.
 */
export type PrivateEvidence = "agreement" | "correspondence" | "decision";

/** The private evidence kinds in the vocabulary. */
export const PRIVATE_EVIDENCE: readonly PrivateEvidence[] = [
  "agreement",
  "correspondence",
  "decision",
];

/** The purposes a `purpose` constraint may name. */
export const PURPOSES = ["commercial", "research", "education", "personal", "navigation"] as const;

/** The obligations a permission may carry: ODRL's `attribute`, `delete`, `compensate` and `obtainConsent`, and the profile's own. */
export type DutyAction =
  "attribute" | "notice" | "report" | "delete" | "compensate" | "obtainConsent" | "refresh";

/** The duty actions in the vocabulary. */
export const DUTY_ACTIONS: readonly DutyAction[] = [
  "attribute",
  "notice",
  "report",
  "delete",
  "compensate",
  "obtainConsent",
  "refresh",
];

/** The constraint operands a rule may use: when use is authorized, what it is for, where, how far ahead a prediction reaches, and how many stations one delivery covers. */
export const OPERANDS = [
  "dateTime",
  "purpose",
  "spatial",
  "predictionHorizon",
  "stationCount",
] as const;

/** The constraint operators a rule may use. */
export const OPERATORS = ["eq", "lt", "lteq", "gt", "gteq", "isAnyOf"] as const;

/**
 * The officially assigned ISO 3166-1 alpha-2 country codes, which a `spatial` constraint may name.
 * Source: the ISO 3166 Maintenance Agency's list of officially assigned codes; user-assigned,
 * exceptionally reserved and transitionally reserved codes such as `UK` and `ZZ` are not in it.
 */
export const TERRITORIES: ReadonlySet<string> = new Set([
  "AD",
  "AE",
  "AF",
  "AG",
  "AI",
  "AL",
  "AM",
  "AO",
  "AQ",
  "AR",
  "AS",
  "AT",
  "AU",
  "AW",
  "AX",
  "AZ",
  "BA",
  "BB",
  "BD",
  "BE",
  "BF",
  "BG",
  "BH",
  "BI",
  "BJ",
  "BL",
  "BM",
  "BN",
  "BO",
  "BQ",
  "BR",
  "BS",
  "BT",
  "BV",
  "BW",
  "BY",
  "BZ",
  "CA",
  "CC",
  "CD",
  "CF",
  "CG",
  "CH",
  "CI",
  "CK",
  "CL",
  "CM",
  "CN",
  "CO",
  "CR",
  "CU",
  "CV",
  "CW",
  "CX",
  "CY",
  "CZ",
  "DE",
  "DJ",
  "DK",
  "DM",
  "DO",
  "DZ",
  "EC",
  "EE",
  "EG",
  "EH",
  "ER",
  "ES",
  "ET",
  "FI",
  "FJ",
  "FK",
  "FM",
  "FO",
  "FR",
  "GA",
  "GB",
  "GD",
  "GE",
  "GF",
  "GG",
  "GH",
  "GI",
  "GL",
  "GM",
  "GN",
  "GP",
  "GQ",
  "GR",
  "GS",
  "GT",
  "GU",
  "GW",
  "GY",
  "HK",
  "HM",
  "HN",
  "HR",
  "HT",
  "HU",
  "ID",
  "IE",
  "IL",
  "IM",
  "IN",
  "IO",
  "IQ",
  "IR",
  "IS",
  "IT",
  "JE",
  "JM",
  "JO",
  "JP",
  "KE",
  "KG",
  "KH",
  "KI",
  "KM",
  "KN",
  "KP",
  "KR",
  "KW",
  "KY",
  "KZ",
  "LA",
  "LB",
  "LC",
  "LI",
  "LK",
  "LR",
  "LS",
  "LT",
  "LU",
  "LV",
  "LY",
  "MA",
  "MC",
  "MD",
  "ME",
  "MF",
  "MG",
  "MH",
  "MK",
  "ML",
  "MM",
  "MN",
  "MO",
  "MP",
  "MQ",
  "MR",
  "MS",
  "MT",
  "MU",
  "MV",
  "MW",
  "MX",
  "MY",
  "MZ",
  "NA",
  "NC",
  "NE",
  "NF",
  "NG",
  "NI",
  "NL",
  "NO",
  "NP",
  "NR",
  "NU",
  "NZ",
  "OM",
  "PA",
  "PE",
  "PF",
  "PG",
  "PH",
  "PK",
  "PL",
  "PM",
  "PN",
  "PR",
  "PS",
  "PT",
  "PW",
  "PY",
  "QA",
  "RE",
  "RO",
  "RS",
  "RU",
  "RW",
  "SA",
  "SB",
  "SC",
  "SD",
  "SE",
  "SG",
  "SH",
  "SI",
  "SJ",
  "SK",
  "SL",
  "SM",
  "SN",
  "SO",
  "SR",
  "SS",
  "ST",
  "SV",
  "SX",
  "SY",
  "SZ",
  "TC",
  "TD",
  "TF",
  "TG",
  "TH",
  "TJ",
  "TK",
  "TL",
  "TM",
  "TN",
  "TO",
  "TR",
  "TT",
  "TV",
  "TW",
  "TZ",
  "UA",
  "UG",
  "UM",
  "US",
  "UY",
  "UZ",
  "VA",
  "VC",
  "VE",
  "VG",
  "VI",
  "VN",
  "VU",
  "WF",
  "WS",
  "YE",
  "YT",
  "ZA",
  "ZM",
  "ZW",
]);
