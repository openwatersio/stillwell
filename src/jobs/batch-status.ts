import { STATE } from "../store/paths.ts";

export function batchPath(store: string, source: string): string {
  return store + "/" + source + "/" + STATE + "/batch.json";
}

export function assertBatchCanAdvance(value: unknown): void {
  if (value === null) return;
  if (
    !value ||
    typeof value !== "object" ||
    !("status" in value) ||
    !["pending", "verified"].includes(String(value.status))
  )
    throw new Error("Invalid publication batch status");
  if (value.status === "pending")
    throw new Error("The previous batch is pending. Dispatch its workflow manually to recheck it.");
}
