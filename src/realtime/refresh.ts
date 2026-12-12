const HOUR_MS = 3_600_000;

/**
 * Start the Monthly refresh of one source after a datum change, unless one
 * that refreshes it started on `main` in the last day.
 * Returns whether a refresh started or one already had.
 */
export async function refresh(source: string, token = process.env.GITHUB_TOKEN): Promise<boolean> {
  if (!token) {
    console.error(`${source}: a datum changed; set GITHUB_TOKEN to start its refresh`);
    return false;
  }
  const api = "https://api.github.com/repos/openwatersio/stillwell/actions/workflows/monthly.yml";
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "stillwell-ingest",
  };
  const since = new Date(Date.now() - 24 * HOUR_MS).toISOString();
  // A previous dispatch may have timed out after GitHub accepted it.
  // Check the whole day under one deadline before sending another.
  const signal = AbortSignal.timeout(30_000);
  const query = `branch=main&event=workflow_dispatch&per_page=100&created=${encodeURIComponent(`>=${since}`)}`;
  for (let page = 1; ; page++) {
    const runs = await fetch(`${api}/runs?${query}&page=${page}`, { headers, signal });
    if (!runs.ok) {
      console.error(`${source}: can't list refreshes: ${await runs.text()}`);
      return false;
    }
    const { workflow_runs, total_count } = (await runs.json()) as {
      workflow_runs: { display_title: string; conclusion: string | null }[];
      total_count: number;
    };
    for (const { display_title, conclusion } of workflow_runs) {
      if (conclusion === "cancelled") continue;
      const [kind, ...ids] = display_title.split(/\s+/);
      if (display_title === "Monthly" || (kind === "Refresh" && ids.includes(source))) return true;
    }
    if (total_count === (page - 1) * 100 + workflow_runs.length) break;
    if (workflow_runs.length < 100 || !Number.isSafeInteger(total_count))
      throw new Error("Incomplete list of Monthly refreshes");
  }
  const response = await fetch(`${api}/dispatches`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ref: "main", inputs: { sources: source } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) console.error(`${source}: refresh not started: ${await response.text()}`);
  return response.ok;
}
