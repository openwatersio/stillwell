/**
 * HTTP for adapters. Plain `fetch` with retries, so it runs wherever `fetch`
 * does. Scripts swap in the disk cache from `src/cache.ts` with `setTransport`.
 */
import { FtpError, ftpGet } from "./ftp.ts";

/** Sent on every HTTP request to a source and to the public store, as the Open Waters User-Agent policy asks: a name, a version and a contact. */
export const USER_AGENT = "openwaters-stillwell/1 (+https://github.com/openwatersio/stillwell)";

export interface RequestOptions extends RequestInit {
  /** Skip any cache, e.g. for real-time series that change every fetch. */
  fresh?: boolean;
  /** Whether a cache may keep this answer; a source whose values change after release says which ones can't. */
  keep?: (text: string) => boolean | Promise<boolean>;
  /** Waits for the source's rate limit before each request that goes out, retries included; cache hits skip it. */
  pace?: () => Promise<void>;
  /** Told how many seconds a throttled request will wait before its retry, so the source can hold its other requests as long. */
  throttled?: (seconds: number) => void;
  /** Return the body as base64, for a binary file such as a zip. */
  base64?: boolean;
  /** Seconds to wait for each attempt, 300 by default. */
  timeout?: number;
  /**
   * Refuse an answer that isn't the `range` asked for (206), before reading
   * its body, where the whole file would be too large to read by mistake.
   * Azure answers an open-ended range (DWR's) with the whole file.
   */
  partial?: boolean;
  /**
   * Refuse an answer whose Content-Range doesn't say it holds everything the
   * query matched, for a server that cuts one at a limit and calls it a
   * success. PostgREST gives the total for `Prefer: count=exact`.
   */
  whole?: boolean;
}

/**
 * A source refusing this client for longer than it's worth waiting, such as a
 * rate limit's block that outlasted the adapter's waits. Every request after
 * it would fail the same way, so a run stops rather than go on through its
 * stations.
 */
export class Blocked extends Error {}

/**
 * A wait that would end after the run's deadline (`setDeadline`), such as a
 * rate limit's hold. Like `Blocked`, it stops the run, which then saves what
 * it has rather than be killed by its job's timeout mid-wait.
 */
export class PastDeadline extends Blocked {}

let deadline = Infinity;

/** The time, in ms, this process's waits must end by; `Infinity` for none. */
export function setDeadline(time: number): void {
  deadline = time;
}

/** Wait `ms`, or throw `PastDeadline` when the wait would end after the deadline. */
export async function sleep(ms: number, what = "a wait"): Promise<void> {
  if (Date.now() + ms > deadline)
    throw new PastDeadline(`${what} of ${Math.ceil(ms / 1000)} s would pass the run's deadline`);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A timeout of `seconds`, cut to the time left before the deadline, in whole
 * milliseconds, as `AbortSignal.timeout` takes; throws `PastDeadline` when none is left.
 */
export function within(seconds: number): number {
  const left = Math.floor(deadline - Date.now());
  if (left <= 0) throw new PastDeadline("the run's deadline has passed");
  return Math.min(Math.floor(seconds * 1000), left);
}

/** A request the source refused, with the body it answered, for a source that says why there. */
export class HttpError extends Error {
  readonly body: string;
  constructor(message: string, body: string) {
    super(message);
    this.body = body;
  }
}

export type Transport = (url: string, options: RequestOptions) => Promise<string>;

let transport: Transport = fetchText;

export function setTransport(next: Transport): void {
  transport = next;
}

export function getText(url: string, options: RequestOptions = {}): Promise<string> {
  return transport(url, options);
}

export async function getJson<T>(url: string, options?: RequestOptions): Promise<T> {
  return JSON.parse(await getText(url, options)) as T;
}

/**
 * Fetch without caching, retrying on throttling, server errors, timeouts and
 * dropped connections, including one that drops while the body downloads.
 */
export async function fetchText(
  url: string,
  {
    fresh: _,
    keep: __,
    pace,
    throttled,
    base64,
    timeout,
    partial,
    whole,
    ...init
  }: RequestOptions = {},
): Promise<string> {
  if (url.startsWith("ftp://")) return fetchFtp(url, pace, base64, timeout);
  return fetchWithRetry(
    url,
    { ...init, headers: { "user-agent": USER_AGENT, ...init.headers } },
    pace,
    throttled,
    base64,
    timeout,
    4,
    partial,
    whole,
  );
}

/**
 * An FTP file, retried on dropped connections, timeouts and a server's
 * temporary refusals (4xx), as `fetchWithRetry` is. A reply of 5xx, such as 550
 * for a file that isn't there, is the caller's to read from the `FtpError`.
 */
async function fetchFtp(
  url: string,
  pace?: () => Promise<void>,
  base64 = false,
  timeout = 300,
  attempts = 4,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    await pace?.();
    try {
      const body = await ftpGet(url, within(timeout));
      return body.toString(base64 ? "base64" : "latin1");
    } catch (error) {
      if (error instanceof FtpError && error.code >= 500) throw error;
      if (attempt >= attempts) throw error;
    }
    await sleep(2 ** attempt * 1000, `a retry of ${url}`);
  }
}

/** The socket or DNS error behind a failed fetch, such as `: ECONNRESET`. */
function causeOf(error: TypeError): string {
  const cause = error.cause as { code?: string; message?: string } | undefined;
  const reason = cause?.code ?? cause?.message;
  return reason ? `: ${reason}` : "";
}

/** Whether a Content-Range, such as `0-8879/8880`, or `*\/0` for nothing, runs from the first item to the last. */
function isWhole(range: string): boolean {
  const [, last, total] = /^(?:\w+ )?(?:0-(\d+)|\*)\/(\d+)$/.exec(range) ?? [];
  return total !== undefined && Number(total) === (last === undefined ? 0 : Number(last) + 1);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  pace?: () => Promise<void>,
  throttled?: (seconds: number) => void,
  base64 = false,
  timeout = 300,
  attempts = 4,
  partial = false,
  whole = false,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    let status: number | string;
    let retryAfter = 0;
    let body = "";
    await pace?.();
    try {
      // A year of RWS data is about 15 MB and can take a minute.
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(within(timeout)),
      });
      if (partial && response.status === 200) {
        await response.body?.cancel();
        throw new HttpError(`${init.method ?? "GET"} ${url} ignored its Range header`, "");
      }
      const range = response.headers.get("content-range");
      if (whole && response.ok && !isWhole(range ?? "")) {
        await response.body?.cancel();
        throw new HttpError(
          `${init.method ?? "GET"} ${url} answered with a list that isn't whole: ${range ? `content-range ${range}` : "no content-range"}`,
          "",
        );
      }
      // Node's Buffer; Uint8Array.toBase64 arrives after Node 24.
      if (response.ok && base64)
        return Buffer.from(await response.arrayBuffer()).toString("base64");
      if (response.ok) return await response.text();
      status = response.status;
      retryAfter = Number(response.headers.get("retry-after")) || 0;
      body = await response.text().catch(() => "");
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") status = "timeout";
      // Node's fetch reports a failed or dropped connection as a TypeError,
      // "fetch failed", or "terminated" when it drops mid-body. Others, such as
      // "Failed to parse URL", won't go better on a retry.
      else if (error instanceof TypeError && /^(fetch failed|terminated)$/.test(error.message))
        status = `a network error (${error.message}${causeOf(error)})`;
      else throw error;
    }
    // RWS throttles with 429 and 503; back off and try again. A block of more
    // than a minute is the caller's to wait out, so it gets the Retry-After.
    if (
      attempt >= attempts ||
      retryAfter > 60 ||
      !(typeof status === "string" || [429, 500, 502, 503, 504].includes(status))
    )
      throw new HttpError(
        `${init.method ?? "GET"} ${url} returned ${status}${retryAfter ? ` (retry after ${retryAfter} s)` : ""}`,
        body,
      );
    const wait = Math.max(retryAfter, 2 ** attempt);
    if (status === 429) throttled?.(wait);
    await sleep(wait * 1000, `a retry of ${url}`);
  }
}
