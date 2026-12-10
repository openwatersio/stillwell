import { constituentsDigest } from "../../../src/fit/evidence.ts";
import type { Fit } from "../../../src/fit/fit.ts";

type Row = Record<string, any>;
export type FitSummary = Pick<
  Fit,
  | "id"
  | "version"
  | "fitted"
  | "reason"
  | "since"
  | "until"
  | "z0_m"
  | "engine"
  | "node_corrections"
  | "held_out"
  | "held_out_rms_m"
  | "variance_explained"
  | "inputs"
  | "evidence_version"
  | "constituents_count"
  | "constituents_digest"
>;
export interface HarmonicModel {
  constituents: {
    name: string;
    amplitude: number;
    phase: number;
    speed: number;
    inferred: boolean;
  }[];
  nodeCorrections: "schureman" | "iho";
  /** Fitted mean, converted from the fit's datum into the current station datum. */
  offset: number;
}
export interface StationFit {
  fit?: FitSummary;
  model?: HarmonicModel;
  message?: string;
}

const FIT_COLUMNS = [
  "id",
  "version",
  "fitted",
  "reason",
  "since",
  "until",
  "z0_m",
  "engine",
  "node_corrections",
  "held_out",
  "held_out_rms_m",
  "variance_explained",
  "inputs",
  "evidence_version",
  "constituents_count",
  "constituents_digest",
];
const CONSTANT_COLUMNS = [
  "id",
  "version",
  "fitted",
  "name",
  "rank",
  "kept",
  "amplitude_m",
  "phase_deg",
  "speed",
  "inferred",
];
const time = (value: unknown) => (value == null ? null : +new Date(value as string));

/** A common, known change of zero for every epoch the fit used; changed epoch boundaries need a refit. */
export function fitDatumShift(fit: FitSummary, station: Row): number {
  const inputs = JSON.parse(fit.inputs);
  const start = time(fit.since),
    end = time(fit.until);
  if (
    start === null ||
    end === null ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start
  )
    throw new Error("The fit has no valid analysis period.");
  if (!Array.isArray(inputs.epochs) || !inputs.versions || !Array.isArray(station.epochs))
    throw new Error("The fit's datum provenance is unavailable.");
  const used = new Set(Object.keys(inputs.versions).map((key) => Number(key.split(" ")[0])));
  const shifts: number[] = [];
  for (const before of inputs.epochs) {
    if (!used.has(before.id) || !Number.isFinite(before.to_current)) continue;
    const after = station.epochs.find((e: Row) => e.id === before.id);
    const bounds = (e: Row) => [
      Math.max(start, time(e.since) ?? start),
      Math.min(end, time(e.until) ?? end),
    ];
    if (
      !after ||
      !Number.isFinite(after.to_current) ||
      !(after.state === before.state || (before.state === "open" && after.state === "closed")) ||
      bounds(before).some((t, i) => !Number.isFinite(t) || t !== bounds(after)[i])
    )
      throw new Error(
        "The station's datum epochs changed since this fit; a compatible refit is needed.",
      );
    shifts.push(after.to_current - before.to_current);
  }
  if (!shifts.length || shifts.some((s) => Math.abs(s - shifts[0]) > 1e-9))
    throw new Error(
      "The fit cannot be referred to the station's current datum with a known offset.",
    );
  return shifts[0];
}

/** Join a station's published pair, rereading once if publication replaced one file before the other. */
export async function readHarmonicFit(
  station: Row,
  read: (path: string, columns: string[]) => Promise<Row[]>,
): Promise<StationFit> {
  let fit: FitSummary | undefined;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const fits = await read(`${station.source}/fits.parquet`, FIT_COLUMNS);
      if (!fits.length) return { message: "No harmonic fit has been published for this station." };
      if (fits.length !== 1 || fits[0].id !== station.id)
        throw new Error("The fit record is ambiguous.");
      fit = fits[0] as FitSummary;
      if (fit.reason) return { fit, message: `No harmonic constants: ${fit.reason}.` };
      if (typeof fit.version !== "string" || !fit.version || !Number.isFinite(fit.z0_m))
        throw new Error("The fit is missing its version or mean level.");
      if (fit.node_corrections !== "schureman" && fit.node_corrections !== "iho")
        throw new Error("The fit uses nodal corrections this chart does not support.");
      const rows = await read(`${station.source}/constituents.parquet`, CONSTANT_COLUMNS);
      const fitted = time(fit.fitted);
      const inventory = rows.map((r) => ({
        id: r.id,
        version: r.version,
        fitted: r.fitted == null ? null : new Date(r.fitted).toISOString(),
        name: r.name,
        rank: r.rank,
        kept: r.kept,
        inferred: r.inferred === true,
        amplitude_m: r.amplitude_m,
        phase_deg: r.phase_deg,
      }));
      const evidenceMatches =
        fit.evidence_version == null ||
        (fit.evidence_version === 1 &&
          fitted !== null &&
          Number.isFinite(fitted) &&
          Number.isInteger(fit.constituents_count) &&
          typeof fit.constituents_digest === "string" &&
          rows.every((r) => time(r.fitted) === fitted) &&
          rows.filter((r) => r.kept === true).length === fit.constituents_count &&
          constituentsDigest(inventory) === fit.constituents_digest);
      if (
        !rows.length ||
        rows.some((r) => r.id !== station.id || r.version !== fit!.version) ||
        !evidenceMatches
      ) {
        if (attempt === 0) continue;
        throw new Error(
          "The fit and constants are being updated and do not yet have a complete matching snapshot. Reload later.",
        );
      }
      const kept = rows.filter((r) => r.kept === true);
      if (
        !kept.length ||
        new Set(kept.map((r) => r.name)).size !== kept.length ||
        kept.some(
          (r) =>
            typeof r.name !== "string" ||
            !r.name ||
            !Number.isFinite(r.amplitude_m) ||
            r.amplitude_m < 0 ||
            !Number.isFinite(r.phase_deg) ||
            r.phase_deg < 0 ||
            r.phase_deg > 360 ||
            !Number.isFinite(r.speed),
        )
      )
        throw new Error("The fit has missing, duplicate or invalid constants.");
      const offset = fit.z0_m! + fitDatumShift(fit, station);
      return {
        fit,
        model: {
          offset,
          nodeCorrections: fit.node_corrections,
          constituents: kept.map((r) => ({
            name: r.name,
            amplitude: r.amplitude_m,
            phase: r.phase_deg,
            speed: r.speed,
            inferred: r.inferred === true,
          })),
        },
      };
    }
  } catch (error) {
    return {
      fit,
      message: `Harmonic prediction unavailable: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  return { fit, message: "Harmonic prediction unavailable." };
}
