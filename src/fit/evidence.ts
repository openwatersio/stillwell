import { createHash } from "node:crypto";

/** The fields the kept-inventory digest covers. */
export interface ConstituentDigestRow {
  id: string;
  version: string;
  fitted?: string | null;
  name: string;
  rank: number;
  kept: boolean;
  inferred: boolean;
  amplitude_m: number | null;
  phase_deg: number | null;
}

const zero = (value: number | null) => (value === 0 ? 0 : value);

/** Digest of the kept prediction basis, not of candidates the fit left out. */
export const constituentsDigest = (rows: readonly ConstituentDigestRow[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        rows
          .filter((r) => r.kept)
          .sort((a, b) => a.rank - b.rank)
          .map((r) => [
            r.id,
            r.version,
            r.fitted,
            r.name,
            r.rank,
            r.inferred,
            zero(r.amplitude_m),
            zero(r.phase_deg),
          ]),
      ),
    )
    .digest("hex");
