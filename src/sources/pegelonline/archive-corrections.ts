import { createHash } from "node:crypto";
import { Flag, type Observation } from "../../schema.ts";
import type { StoreReader } from "../../errata.ts";

export const eichhorstSuspect = ["2026-11-10T03:30Z", "2026-11-10T05:15Z"] as const;

// Fingerprints of WSV's raw-data downloads, measured on 5 December 2026.
// Errata `pegelonline-eichhorst-zero`, `pegelonline-rechtenfleth-2026-11-11` and `pegelonline-nienburg-2026-11-06`.
export const archiveCorrections: Record<
  string,
  {
    days: [string, string];
    first: string;
    last: string;
    flags: [string, string, number];
    suspect?: readonly [string, string];
    fingerprint?: string;
    level?: number;
  }
> = {
  "693320": {
    days: ["2026-11-10", "2026-11-11"],
    first: "2026-11-10T03:00Z",
    last: "2026-11-10T05:30Z",
    flags: ["2026-11-10T03:00Z", "2026-11-10T05:31Z", 11],
    suspect: eichhorstSuspect,
    level: 3.89,
  },
  "693330": {
    days: ["2026-11-10", "2026-11-11"],
    first: "2026-11-10T03:00Z",
    last: "2026-11-10T05:30Z",
    flags: ["2026-11-10T03:00Z", "2026-11-10T05:31Z", 11],
    suspect: eichhorstSuspect,
    level: 1.07,
  },
  "4970030": {
    days: ["2026-11-11", "2026-11-12"],
    first: "2026-11-11T08:30Z",
    last: "2026-11-11T12:00Z",
    flags: ["2026-11-11T08:33Z", "2026-11-11T11:29Z", 175],
    fingerprint: "2553aae2628eff67aa99ace4e28a80356cfdf98becbf93fbc2b60c318719c35f",
  },
  "47900118": {
    days: ["2026-11-06", "2026-11-08"],
    first: "2026-11-06T18:00Z",
    last: "2026-11-07T08:30Z",
    flags: ["2026-11-06", "2026-11-08", 192],
    fingerprint: "011e6b81cb69cbbf82f2d0c50661496228d8dacb756100ce338eb4d9ae5df595",
  },
};

export function verifyArchive(id: string, rows: Observation[]): void {
  const { first, last, fingerprint, level } = archiveCorrections[id]!;
  const from = Date.parse(first);
  const to = Date.parse(last);
  const window = rows.filter((row) => row.time >= from && row.time <= to);
  const wrong = () => new Error(`${id} differs from the checked WSV archive readings`);
  if (window.some((row) => !Number.isFinite(row.level))) throw wrong();
  if (fingerprint) {
    const digest = createHash("sha256")
      .update(JSON.stringify(window.map((o) => [o.time, Math.round(o.level * 10_000)])))
      .digest("hex");
    if (digest !== fingerprint) throw wrong();
  } else if (
    window.length !== 11 ||
    window.some(
      (row, i) => row.time !== from + i * 900_000 || Math.abs(row.level - level!) >= 0.005,
    )
  ) {
    throw wrong();
  }
}

export async function checkArchiveCorrection(
  store: StoreReader,
  id: string,
  checkFlags = true,
): Promise<void> {
  const {
    days,
    flags: [first, end, count],
    suspect,
  } = archiveCorrections[id]!;
  const rows = await store.levels(`pegelonline/${id}`, ...days);
  verifyArchive(id, rows);
  if (!checkFlags) return;
  const from = Date.parse(first);
  const to = Date.parse(end);
  const affected = rows.filter((row) => row.time >= from && row.time < to);
  const suspectFrom = suspect ? Date.parse(suspect[0]) : Infinity;
  const suspectUntil = suspect ? Date.parse(suspect[1]) : Infinity;
  if (
    affected.length !== count ||
    affected.some((row) => {
      const expected =
        row.time >= suspectFrom && row.time < suspectUntil ? Flag.suspect : Flag.preliminary;
      return row.flag !== expected || row.source_flag !== Flag.preliminary;
    })
  )
    throw new Error(
      `${id} must hold ${count} archive readings with the expected flags in the repaired interval`,
    );
}
