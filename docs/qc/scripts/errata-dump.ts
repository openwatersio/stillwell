// Dumps every `flagged` erratum as JSON, for the fault-scan benchmark. Entries with no span are kept; fault-scan-truth.tsv marks them unscored.
//   node docs/qc/scripts/errata-dump.ts > errata.json
import { errataFiles } from "../../../src/sources/index.ts";
const out = [];
for (const [source, file] of Object.entries(errataFiles))
  for (const e of file.errata)
    if (e.handling === "flagged")
      out.push({
        id: e.id,
        source,
        stations: e.stations,
        since: e.since,
        until: e.until,
        days: e.days ?? null,
        error: e.error,
        evidence: e.evidence,
      });
console.log(JSON.stringify(out, null, 1));
