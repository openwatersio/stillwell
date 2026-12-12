import type { RunSummary } from "../store/recent.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Consecutive unreachable passes of a source before the poller considers a restart. */
export const UNREACHABLE_PASSES = 2;
/** The shortest the poller runs before it restarts for an unreachable source. */
export const MIN_UPTIME_MS = 30 * MINUTE_MS;
/** The longest it waits between such restarts. */
export const MAX_UPTIME_MS = 6 * HOUR_MS;
/** A source unreachable for longer than this is an outage a new address won't end, so it restarts nothing. */
export const GIVE_UP_MS = 48 * HOUR_MS;

// A connection the host never answered, which is how a host that drops the poller's address looks. A refused
// connection or an HTTP error is an answer, so the address reached the host.
const NO_ANSWER = /\(fetch failed: (UND_ERR_CONNECT_TIMEOUT|ETIMEDOUT)\)$/;

/**
 * Whether every station a pass asked failed without the host answering a connection. The messages are
 * `fetchText`'s (src/http.ts), after its retries.
 */
export function unreachable(summary: RunSummary | null): boolean {
  return (
    summary !== null &&
    summary.stations > 0 &&
    summary.failed.length >= summary.stations &&
    summary.failed.every((message) => NO_ANSWER.test(message))
  );
}

/**
 * Whether the poller restarts, to get another outbound address, for a source its address can't reach: after
 * `UNREACHABLE_PASSES` unreachable passes in a row, once it has run for half the time since the source's last clean
 * pass, at least `MIN_UPTIME_MS` and at most `MAX_UPTIME_MS`. So one unbroken outage at a source restarts the poller
 * at most 11 times over `GIVE_UP_MS`, each wait as long as the outage so far up to `MAX_UPTIME_MS`, and then no
 * more; a source that answers between outages starts the count again. A source with no clean pass on record
 * (`sinceClean` null) restarts nothing, and nothing restarts while `held`.
 */
export function restartDue({
  passes,
  uptime,
  sinceClean,
  held = false,
}: {
  /** The source's unreachable passes in a row, up to now. */
  passes: number;
  /** How long the poller has run, in ms. */
  uptime: number;
  /** How long ago the source's last clean pass finished, in ms, or null with none on record. */
  sinceClean: number | null;
  /**
   * Whether a restart would ask a source sooner than it allows: one is resting after a block, which the next start
   * wouldn't know, or a pass of a source polled hourly by agreement is running or ended in the last hour without
   * recording itself, or the first hourly poll is still waiting for a grant during the startup hold.
   */
  held?: boolean;
}): boolean {
  if (held || passes < UNREACHABLE_PASSES || sinceClean === null || sinceClean > GIVE_UP_MS)
    return false;
  return uptime >= Math.min(MAX_UPTIME_MS, Math.max(MIN_UPTIME_MS, sinceClean / 2));
}

/**
 * The address Cloudflare's trace page sees the poller's requests come from and the location that saw it, as
 * `<ip> <colo> <country>` (workers/live/README.md).
 */
export async function egress(fetcher: typeof fetch = fetch): Promise<string> {
  const response = await fetcher("https://www.cloudflare.com/cdn-cgi/trace", {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`trace returned ${response.status}`);
  const fields = new Map(
    (await response.text())
      .split("\n")
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );
  const ip = fields.get("ip");
  if (!ip) throw new Error("trace gave no ip");
  return [ip, fields.get("colo") ?? "?", fields.get("loc") ?? "?"].join(" ");
}
