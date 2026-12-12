type Catalogue = Record<string, { active: boolean }>;

/** Whether IWLS reports the MEDS station number as operating. */
export function iwlsActivity(rows: unknown, previous: Catalogue) {
  if (!Array.isArray(rows)) throw new Error("Expected an IWLS station list");
  const iwls = new Map<string, boolean>();
  for (const row of rows) {
    if (typeof row?.code !== "string" || typeof row.operating !== "boolean")
      throw new Error(`Invalid IWLS operating status for station ${row?.code}`);
    if (iwls.has(row.code) && iwls.get(row.code) !== row.operating)
      throw new Error(`Conflicting IWLS operating statuses for station ${row.code}`);
    iwls.set(row.code, row.operating);
  }
  if (iwls.get("07120") !== true)
    throw new Error("IWLS's station list lacks Victoria Harbour, operating");
  // A historical gauge may never have appeared in IWLS. Retiring a gauge
  // that IWLS last reported operating needs an explicit false.
  const status = (id: string) => iwls.get(id.padStart(5, "0"));
  const missing = Object.keys(previous).filter(
    (id) => previous[id]!.active && status(id) === undefined,
  );
  if (missing.length)
    throw new Error(`IWLS's station list lacks active MEDS stations ${missing.join(", ")}`);
  return async (id: string, lookup: (code: string) => Promise<unknown>): Promise<boolean> => {
    const known = status(id);
    if (known !== undefined) return known;
    // A short list could hide a new or reactivated gauge. A lookup by
    // station code returns [] for a gauge absent from IWLS.
    const code = id.padStart(5, "0");
    const reply = await lookup(code);
    if (Array.isArray(reply)) {
      if (!reply.length) return false;
      if (reply.length === 1 && reply[0]?.code === code && typeof reply[0].operating === "boolean")
        return reply[0].operating;
    }
    throw new Error(`Invalid IWLS reply for station ${code}`);
  };
}

type Inventory = Record<string, { active: boolean; coverage: string[][]; links: string[] }>;

export function catalogueChanges(previous: Inventory, next: Inventory) {
  const ids = Object.keys(next);
  const kept = ids.filter((id) => previous[id]);
  return {
    added: ids.filter((id) => !previous[id]),
    removed: Object.keys(previous).filter((id) => !next[id]),
    activated: ids.filter((id) => previous[id]?.active === false && next[id]!.active),
    retired: ids.filter((id) => previous[id]?.active === true && !next[id]!.active),
    // Each page's adjacent periods have already been joined. An expanded
    // period can cover several older ones, but must contain each whole one.
    shortened: kept.filter((id) =>
      previous[id]!.coverage.some(
        ([from, to]) => !next[id]!.coverage.some(([a, b]) => a! <= from! && to! <= b!),
      ),
    ),
    unlinked: kept.filter((id) =>
      previous[id]!.links.some((link) => !next[id]!.links.includes(link)),
    ),
  };
}
