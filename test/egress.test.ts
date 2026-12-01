import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  egress,
  GIVE_UP_MS,
  MAX_UPTIME_MS,
  MIN_UPTIME_MS,
  restartDue,
  unreachable,
  UNREACHABLE_PASSES,
} from "../src/realtime/egress.ts";
import { fetchText } from "../src/http.ts";
import { emptySummary } from "../src/store/recent.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SILENT =
  "GET https://example.org/a returned a network error (fetch failed: UND_ERR_CONNECT_TIMEOUT)";

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

function summary(stations: number, failed: string[]) {
  return { ...emptySummary("poll x", stations), failed };
}

describe("unreachable", () => {
  it("is a pass whose every station got no answer to a connection", () => {
    assert.equal(unreachable(summary(2, [`x/1: ${SILENT}`, `x/2: ${SILENT}`])), true);
    assert.equal(
      unreachable(
        summary(1, [
          "x/1: GET https://example.org/a returned a network error (fetch failed: ETIMEDOUT)",
        ]),
      ),
      true,
    );
  });

  it("isn't one where a station answered, or failed another way", () => {
    assert.equal(unreachable(summary(2, [`x/1: ${SILENT}`])), false);
    assert.equal(
      unreachable(summary(2, [`x/1: ${SILENT}`, "x/2: GET https://example.org/a returned 503"])),
      false,
    );
    assert.equal(
      unreachable(
        summary(1, [
          "x/1: GET https://example.org/a returned a network error (fetch failed: ECONNREFUSED)",
        ]),
      ),
      false,
    );
    assert.equal(
      unreachable(summary(1, ["x/1: GET https://example.org/a returned timeout"])),
      false,
    );
  });

  it("matches what fetchText reports for a connection no host answered", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("Connect Timeout Error"), {
          code: "UND_ERR_CONNECT_TIMEOUT",
        }),
      });
    }) as typeof fetch;
    let message: string | undefined;
    void fetchText("https://example.org/a").catch((error: Error) => (message = error.message));
    // Past each wait between its retries.
    while (message === undefined) {
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(10_000);
    }
    assert.equal(unreachable(summary(1, [`x/1: ${message}`])), true);
  });

  it("isn't a pass that asked no station or gave no summary", () => {
    assert.equal(unreachable(summary(0, [`pass: ${SILENT}`])), false);
    assert.equal(unreachable(null), false);
  });
});

describe("restartDue", () => {
  const due = (uptime: number, sinceClean: number | null, passes = UNREACHABLE_PASSES) =>
    restartDue({ passes, uptime, sinceClean });

  it("waits for the passes and the shortest uptime", () => {
    assert.equal(due(MIN_UPTIME_MS, MIN_UPTIME_MS, UNREACHABLE_PASSES - 1), false);
    assert.equal(due(MIN_UPTIME_MS - 1, 10 * MINUTE), false);
    assert.equal(due(MIN_UPTIME_MS, 10 * MINUTE), true);
  });

  it("waits half the time since the last clean pass, up to the longest uptime", () => {
    assert.equal(due(HOUR, 3 * HOUR), false);
    assert.equal(due(1.5 * HOUR, 3 * HOUR), true);
    assert.equal(due(MAX_UPTIME_MS - 1, 40 * HOUR), false);
    assert.equal(due(MAX_UPTIME_MS, 40 * HOUR), true);
  });

  it("restarts nothing for a long outage or a source with no clean pass", () => {
    assert.equal(due(MAX_UPTIME_MS, GIVE_UP_MS + 1), false);
    assert.equal(due(MAX_UPTIME_MS, null), false);
  });

  it("restarts nothing while held", () => {
    assert.equal(
      restartDue({
        passes: UNREACHABLE_PASSES,
        uptime: MAX_UPTIME_MS,
        sinceClean: HOUR,
        held: true,
      }),
      false,
    );
  });

  it("restarts 11 times in an outage that outlasts the limit, each wait longer", () => {
    // A poller that restarts the moment it may, with the source unreachable from every address.
    const restarts: number[] = [];
    let started = 0;
    for (let now = 0; now <= GIVE_UP_MS + MAX_UPTIME_MS; now += MINUTE)
      if (due(now - started, now)) {
        restarts.push(now / HOUR);
        started = now;
      }
    assert.deepEqual(restarts.slice(0, 5), [0.5, 1, 2, 4, 8]);
    assert.equal(restarts.length, 11);
    assert.ok(restarts.at(-1)! <= GIVE_UP_MS / HOUR);
  });
});

describe("egress", () => {
  const trace = (body: string, status = 200) =>
    (async () => new Response(body, { status })) as unknown as typeof fetch;

  it("reads the address, location and country from the trace", async () => {
    assert.equal(
      await egress(trace("fl=1\nh=www.cloudflare.com\nip=192.0.2.7\ncolo=IAH\nloc=US\n")),
      "192.0.2.7 IAH US",
    );
    assert.equal(await egress(trace("ip=2001:db8::1\n")), "2001:db8::1 ? ?");
  });

  it("fails on a trace with no address or an error", async () => {
    await assert.rejects(egress(trace("colo=IAH\n")), /no ip/);
    await assert.rejects(egress(trace("", 503)), /503/);
  });
});
