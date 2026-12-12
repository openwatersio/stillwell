const HOUR_MS = 3_600_000;

/**
 * Start the Monthly refresh of one source after a datum change. Check prior
 * runs and retry failed plans as described in workers/live/README.md.
 * Returns when a confirmed refresh's cooldown ends, or null to recheck in an hour.
 */
export async function refresh(
  source: string,
  token = process.env.GITHUB_TOKEN,
): Promise<number | null> {
  if (!token) {
    console.error(`${source}: a datum changed; set GITHUB_TOKEN to start its refresh`);
    return null;
  }
  const actions = "https://api.github.com/repos/openwatersio/stillwell/actions";
  const api = `${actions}/workflows/monthly.yml`;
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
      return null;
    }
    const { workflow_runs, total_count } = (await runs.json()) as {
      workflow_runs: {
        id: number;
        run_attempt: number;
        display_title: string;
        conclusion: string | null;
        created_at: string;
      }[];
      total_count: number;
    };
    for (const { id, run_attempt, display_title, conclusion, created_at } of workflow_runs) {
      const [kind, ...ids] = display_title.split(/\s+/);
      if (display_title !== "Monthly" && !(kind === "Refresh" && ids.includes(source))) continue;
      if (!Number.isSafeInteger(run_attempt) || run_attempt < 1)
        throw new Error(`missing Monthly attempt number for run ${id}`);
      // A rerun keeps the run ID. Its plan can fail after an earlier attempt refreshed.
      for (let attempt = run_attempt; attempt > 0; attempt--) {
        const url = `${actions}/runs/${id}/attempts/${attempt}`;
        let result = conclusion;
        if (attempt !== run_attempt) {
          const previous = await fetch(url, { headers, signal });
          if (!previous.ok) throw new Error(`can't check Monthly attempt: ${previous.status}`);
          result = ((await previous.json()) as { conclusion: string | null }).conclusion;
          if (!result) return null;
        }
        if (result === "cancelled") {
          // A multi-source run can be cancelled after this source refreshed.
          const job = await monthlyJob(`${url}/jobs`, `lists (${source})`, { headers, signal });
          if (
            job?.conclusion !== "success" &&
            !job?.steps?.some(
              (step) =>
                step.name.includes("scripts/monthly.sh refresh") && step.conclusion === "success",
            )
          )
            continue;
        } else if (result !== "success") {
          const plan = await monthlyJob(`${url}/jobs`, "plan", { headers, signal });
          if (!plan && result !== null) throw new Error(`missing Monthly plan for run ${id}`);
          // Monthly's independent keepalive job can outlast an unsuccessful plan.
          if (["failure", "timed_out", "cancelled"].includes(plan?.conclusion ?? "")) continue;
          if (result === null || plan?.conclusion !== "success") return null;
        }
        const started = Date.parse(created_at);
        if (!Number.isFinite(started)) throw new Error("Missing Monthly run start time");
        return started + 24 * HOUR_MS;
      }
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
  // GitHub accepting a dispatch doesn't tell us whether its plan will succeed.
  return null;
}

interface Job {
  name: string;
  conclusion: string | null;
  steps?: { name: string; conclusion: string | null }[];
}

async function monthlyJob(url: string, name: string, init: RequestInit): Promise<Job | undefined> {
  for (let page = 1; ; page++) {
    const response = await fetch(`${url}?per_page=100&page=${page}`, init);
    if (!response.ok) throw new Error(`can't check Monthly plan: ${response.status}`);
    const { jobs, total_count } = (await response.json()) as {
      jobs: Job[];
      total_count: number;
    };
    const job = jobs.find((job) => job.name === name);
    if (job) return job;
    if (total_count === (page - 1) * 100 + jobs.length) return undefined;
    if (jobs.length < 100 || !Number.isSafeInteger(total_count))
      throw new Error("Incomplete list of Monthly jobs");
  }
}
