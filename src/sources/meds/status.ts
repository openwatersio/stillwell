type Catalogue = Record<string, { active: boolean }>;

/** Whether IWLS reports the MEDS station number as operating. */
export function iwlsActivity(rows: unknown, previous: Catalogue): (id: string) => boolean {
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
  return (id) => status(id) === true;
}

export function catalogueChanges(previous: Catalogue, next: Catalogue) {
  const ids = Object.keys(next);
  return {
    added: ids.filter((id) => !previous[id]),
    removed: Object.keys(previous).filter((id) => !next[id]),
    activated: ids.filter((id) => previous[id]?.active === false && next[id]!.active),
    retired: ids.filter((id) => previous[id]?.active === true && !next[id]!.active),
  };
}
