import { utcDay } from "./errata.ts";
import type { ParseArgsOptionsConfig } from "node:util";

/** scripts/ingest.ts's options, which a migration's steps are parsed with too (src/jobs/commands.ts). */
export const INGEST_OPTIONS = {
  "keep-archive": { type: "string" },
  "accept-missing": { type: "string" },
  sha256: { type: "string" },
  "recover-day": { type: "string" },
  days: { type: "string", default: "1" },
  concurrency: { type: "string", default: "4" },
  "accept-epochs": { type: "boolean", default: false },
  "accept-withheld": { type: "boolean", default: false },
  "accept-matches": { type: "boolean", default: false },
  prune: { type: "boolean", default: false },
  "no-publish": { type: "boolean", default: false },
  first: { type: "string" },
  shard: { type: "string" },
  refetch: { type: "boolean", default: false },
  "skip-written": { type: "boolean", default: false },
  "existing-only": { type: "boolean", default: false },
  "with-inactive": { type: "boolean", default: false },
  "skip-unscreened": { type: "boolean", default: false },
  "rebuild-bounds": { type: "boolean", default: false },
  "rebuild-inventory": { type: "boolean", default: false },
  all: { type: "boolean", default: false },
  requalify: { type: "boolean", default: false },
  budget: { type: "string" },
  resume: { type: "boolean", default: false },
  "only-fitted": { type: "boolean", default: false },
  "dry-run": { type: "boolean", default: false },
  unattended: { type: "boolean", default: false },
} as const satisfies ParseArgsOptionsConfig;

/** Reject a recovery decision before a different command can ignore it. */
export function checkRecoveryOptions(command: string | undefined, values: Record<string, unknown>) {
  const decisions = ["keep-archive", "recover-day", "accept-missing"].filter(
    (name) => values[name] !== undefined,
  );
  if (!decisions.length && values.sha256 === undefined) return false;
  if (command !== "compact" || values.unattended || decisions.length !== 1)
    throw new Error("Use exactly one recovery option with manual compact");
  if (
    decisions[0] === "accept-missing"
      ? values.sha256 !== undefined
      : typeof values.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(values.sha256)
  )
    throw new Error("--sha256 must accompany --keep-archive or --recover-day");
  utcDay(String(values[decisions[0]!]));
  return true;
}
