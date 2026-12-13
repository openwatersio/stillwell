import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SOURCE_ID } from "../sources/ids.ts";
import { utcDay } from "../errata.ts";
import { removePrefixes, withheldReason } from "../withhold.ts";
import { dailyRows, listFiles, writeJson } from "./parquet.ts";
import { readFolds, retainedDays } from "./folds.ts";
import { FOLD_DAYS, foldsPath, RECENT_DAYS, recentDayPath, recentDays } from "./paths.ts";
import { compactRecent, type RunSummary } from "./recent.ts";
import { signedRequest } from "./relayout.ts";

const DAY = 86_400_000;
const date = (time: number) => new Date(time).toISOString().slice(0, 10);
// Limit the extra full daily downloads per source after an outage.
const CATCH_UP = 3;

/**
 * Take a single copy for every station batch. An export can replace a day
 * while the fold runs. Only the ETag of the GET that supplied the bytes
 * identifies that copy. HEAD is enough to check a previous receipt.
 * https://developers.cloudflare.com/r2/api/s3/api/
 */
export async function dailyVersion(path: string, copy?: string): Promise<string | null> {
  if (path.startsWith("s3://")) {
    const endpoint = process.env.S3_ENDPOINT;
    if (!endpoint) throw new Error("An s3:// store needs S3_ENDPOINT");
    const method = copy ? "GET" : "HEAD";
    const request = signedRequest(
      method,
      path.slice("s3:/".length),
      {},
      {},
      {
        endpoint,
        key: process.env.S3_ACCESS_KEY_ID ?? "",
        secret: process.env.S3_SECRET_ACCESS_KEY ?? "",
        region: process.env.S3_REGION ?? "auto",
      },
    );
    // Allow one transient failure within the original deadline, even
    // on the final routine night. A retry gets its own body and ETag.
    const signal = AbortSignal.timeout(120_000);
    for (let attempt = 0; ; attempt++) {
      let wait = 500;
      try {
        const response = await fetch(request.url, {
          method,
          headers: request.headers,
          signal,
          redirect: "error",
        });
        const tag = response.headers.get("etag");
        if (response.status === 200 && tag && !tag.startsWith("W/")) {
          if (copy) await writeFile(copy, new Uint8Array(await response.arrayBuffer()));
          return tag;
        }
        await response.body?.cancel();
        if (response.status === 404) return null;
        const delay = response.headers.get("retry-after");
        if (delay) wait = Math.max(wait, Number(delay) * 1000);
        if (attempt || !(wait <= 5000) || ![429, 500, 502, 503, 504].includes(response.status))
          throw new Error(`${method} ${path}: HTTP ${response.status}, expected a strong ETag`);
      } catch (error) {
        if (
          attempt ||
          signal.aborted ||
          !(error instanceof TypeError) ||
          !/^(fetch failed|terminated)$/.test(error.message)
        )
          throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  const bytes = await readFile(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!bytes) return null;
  if (copy) await writeFile(copy, bytes);
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Run in the source's writer group. The only writer outside that group,
 * the live Worker, refuses days older than its D1 window. An expired day's
 * version check and removal therefore exclude every writer of that day.
 */
export async function compactDaily({
  store,
  unattended = false,
  recoverDay,
  keepArchive,
  acceptMissing,
  sha256,
  ...options
}: Omit<Parameters<typeof compactRecent>[0], "storeFor" | "daily"> & {
  store: string;
  unattended?: boolean;
  recoverDay?: string;
  keepArchive?: string;
  acceptMissing?: string;
  sha256?: string;
}): Promise<RunSummary> {
  const { source, stations, start, end } = options;
  const id = source.metadata.id;
  if (!SOURCE_ID.test(id) || stations.some((s) => s.source !== id))
    throw new Error("Expected one source per fold");
  const path = (day: string) => recentDayPath(store, id, day);
  const ledger = foldsPath(store, id);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start % DAY ||
    end % DAY ||
    end <= start ||
    end > Date.now() ||
    end - start > RECENT_DAYS * DAY
  )
    throw new Error("Compaction needs whole completed UTC days");
  if (
    recoverDay !== undefined &&
    (unattended || utcDay(recoverDay) >= Math.min(start, end - FOLD_DAYS * DAY))
  )
    throw new Error(
      "--recover-day needs a manual run and a day before both the requested window and the last six days",
    );
  if (
    keepArchive !== undefined &&
    (recoverDay !== undefined || unattended || utcDay(keepArchive) >= end - RECENT_DAYS * DAY)
  )
    throw new Error("--keep-archive needs one expired day on a manual run");
  const review = recoverDay ?? keepArchive;
  if (review !== undefined ? !sha256 || !/^[a-f0-9]{64}$/.test(sha256) : sha256 !== undefined)
    throw new Error("A manual decision needs the reviewed export's --sha256");
  if (
    acceptMissing !== undefined &&
    (review !== undefined || unattended || utcDay(acceptMissing) >= end - RECENT_DAYS * DAY)
  )
    throw new Error("--accept-missing needs one expired day on a manual run");
  const dir = await mkdtemp(join(tmpdir(), "stillwell-fold-"));
  try {
    const state = await readFolds(store, id);
    let ledgerBefore = JSON.stringify(state);
    const pending = new Set(state.pending);
    const failed = new Set(state.failed);
    if (acceptMissing) {
      if (!pending.has(acceptMissing) || (await dailyVersion(path(acceptMissing))) !== null)
        throw new Error("--accept-missing needs a pending day with no export");
      pending.delete(acceptMissing);
      delete state.folded[acceptMissing];
      if (state.retiring) delete state.retiring[acceptMissing];
    }
    const paths: string[] = [];
    const versions = new Map<string, string>();
    const known = new Set<string>();
    const excluded = new Map<string, Set<string>>();
    const blocked = new Set<string>();
    const deferred = new Set<string>();
    // Bound memory and log volume even for a missing day across a
    // whole network. Keep each station, reason and affected time range.
    type Problem = { count: number; first: number; last: number };
    const problems = new Map<string, Map<string, Problem>>();
    const report = (day: string, reason?: string, time?: number, warning = false) => {
      blocked.add(day);
      if (!reason) return;
      if (warning && (!problems.has(day) || deferred.has(day))) deferred.add(day);
      else deferred.delete(day);
      const messages = problems.get(day) ?? new Map<string, Problem>();
      const item = messages.get(reason) ?? { count: 0, first: Infinity, last: -Infinity };
      if (time !== undefined) {
        item.count++;
        item.first = Math.min(item.first, time);
        item.last = Math.max(item.last, time);
      }
      messages.set(reason, item);
      problems.set(day, messages);
    };
    const stationsHere = stations.filter((s) => withheldReason(source, s.id) === null);
    const listed = new Set(stationsHere.map((s) => s.id));
    const cutoff = end - RECENT_DAYS * DAY;
    const selected = recentDays(end - DAY, (end - start) / DAY);
    const unchecked = new Set(state.unchecked);
    if (review) selected.push(review);
    const expected = new Set([
      ...pending,
      ...Object.keys(state.folded),
      ...Object.keys(state.retiring ?? {}),
    ]);
    if (unattended) {
      // Probe each date through the live window even if the listing is
      // short. A saved cursor bounds the extra downloads after an outage.
      try {
        for (const file of await listFiles(path("*"))) {
          const day = /\/(\d{4}-\d\d-\d\d)\.parquet$/.exec(file)?.[1];
          if (!day || path(day) !== file) continue;
          try {
            if (utcDay(day) < end) expected.add(day);
          } catch (error) {
            report("listing", String(error));
          }
        }
      } catch (error) {
        report("listing", String(error));
      }
      // Each completed hourly export exists even if it contains zero rows.
      // Before the first observed export we can't infer a start date.
      const first = [...expected].sort()[0];
      if (first && source.metadata.hourly && source.metadata.license.redistribution) {
        for (const day of recentDays(end - DAY, FOLD_DAYS))
          if (day > first && !state.folded[day]) expected.add(day);
      }
      for (const day of expected) if (!state.folded[day]) pending.add(day);
      const candidates = new Set([...expected, ...pending]);
      if (source.metadata.hourly || expected.size) {
        for (const day of retainedDays(state, end)) {
          if (utcDay(day) >= start || candidates.has(day)) continue;
          // A date not listed or seen before may predate the source.
          if (utcDay(day) < cutoff) unchecked.add(day);
          candidates.add(day);
        }
      }
      // Always check the last possible replacement, even when the
      // backlog has already filled the catch-up batch.
      const leaving = date(end - (FOLD_DAYS + 1) * DAY);
      if (utcDay(leaving) < start && candidates.delete(leaving)) selected.push(leaving);
      const due = [...candidates]
        .filter((day) => {
          const t = utcDay(day);
          return t < start && (pending.has(day) || !state.folded[day] || t < cutoff);
        })
        .sort();
      const at = Math.max(
        0,
        due.findIndex((day) => day > (state.after ?? "")),
      );
      const queue = due.slice(at).concat(due.slice(0, at));
      // Listed and previously seen files take priority over speculative
      // probes. Check a few unlisted dates too, without scanning all keys.
      const batch = queue.filter((d) => expected.has(d) || pending.has(d)).slice(0, CATCH_UP);
      const probes = queue.filter((d) => !expected.has(d) && !pending.has(d)).slice(0, 2);
      state.after = batch.at(-1) ?? probes.at(-1);
      state.through = date(end);
      selected.push(...batch, ...probes);
    }
    let total = 0;
    for (const day of selected.sort()) {
      const file = join(dir, day + ".parquet");
      try {
        const version = await dailyVersion(path(day), file);
        unchecked.delete(day);
        // Only a recorded deletion can explain an absent file. A receipt
        // alone cannot rule out a later upload lost during rollback.
        const retiring = state.retiring?.[day];
        if (version && state.retiring) delete state.retiring[day];
        if (!version) {
          if (unattended && retiring && utcDay(day) < cutoff) {
            delete state.retiring![day];
            pending.delete(day);
            delete state.folded[day];
          } else if (day === review || expected.has(day)) {
            pending.add(day);
            report(day, "daily file missing");
          }
          continue;
        }
        pending.add(day);
        if (
          day === review &&
          createHash("sha256")
            .update(await readFile(file))
            .digest("hex") !== sha256
        )
          throw new Error("export differs from the reviewed --sha256");
        // A reviewed withdrawal applies to the entire snapshot. It need
        // not still match the station list or be readable as observations.
        if (day === keepArchive) {
          versions.set(day, version);
          continue;
        }
        const invalid = new Set<string>();
        const counts = await dailyRows(file, utcDay(day), invalid);
        if (invalid.size) {
          excluded.set(file, invalid);
          for (const station of invalid)
            report(day, "invalid observation, duplicate or misplaced time for " + station);
        }
        for (const [station, n] of counts) {
          if (listed.has(station)) total += n;
          else report(day, "unknown or withheld station " + station);
        }
        if (state.folded[day] === version) known.add(day);
        versions.set(day, version);
        paths.push(file);
      } catch (error) {
        report(day, String(error));
      }
    }
    const daily = {
      paths,
      recoverDay,
      remaining: total,
      known,
      excluded,
      // A refetch can withdraw a previously folded reading. Keep
      // checking it, but don't fail every night before a maintainer
      // can resolve it with --keep-archive.
      deferWithdrawal(day: string, label: string, time: number) {
        if (!unattended || !known.has(day) || utcDay(day) < cutoff) return false;
        report(day, label + " has a gap", time, true);
        return true;
      },
      hold(time: number, why?: string) {
        const day = date(time);
        report(day, why ?? (day === recoverDay ? "datum still held" : undefined), time);
      },
    };
    const summary = await compactRecent({
      ...options,
      stations: stationsHere,
      storeFor: () => store,
      daily,
    });
    if (daily.remaining)
      summary.failed.push(`${id}: expected ${total} daily rows, read ${total - daily.remaining}`);
    // A source-wide failure leaves the versions pending, but still saves
    // the scan position so the same two files cannot starve every other day.
    const retire = new Map<string, string>();
    if (!summary.failed.length)
      for (const [day, version] of versions) {
        if (blocked.has(day)) continue;
        try {
          const file = path(day);
          if ((await dailyVersion(file)) !== version) {
            if (utcDay(day) <= end - FOLD_DAYS * DAY)
              report(day, "daily file changed during compaction");
            else (summary.warned ??= []).push(day + ": replacement awaits the next fold");
            continue;
          }
          if (utcDay(day) < cutoff && ((unattended && known.has(day)) || day === keepArchive)) {
            retire.set(day, version);
            continue;
          }
          state.folded[day] = version;
          pending.delete(day);
        } catch (error) {
          report(day, String(error));
        }
      }
    async function save() {
      state.pending = [...pending].sort();
      state.unchecked = [...unchecked].sort();
      // A rotating backlog must not alternate failure and success
      // while the same error awaits review. Alerts need two failures.
      for (const day of selected) {
        if (problems.has(day) && pending.has(day) && !deferred.has(day)) failed.add(day);
        else if (!pending.has(day) || deferred.has(day) || blocked.has(day)) failed.delete(day);
      }
      state.failed = [...failed].filter((day) => pending.has(day)).sort();
      if (!state.failed.length) delete state.failed;
      if (state.retiring && !Object.keys(state.retiring).length) delete state.retiring;
      const next = JSON.stringify(state);
      if (ledgerBefore === next) return;
      await writeJson(ledger, state);
      if (!isDeepStrictEqual(await readFolds(store, id), JSON.parse(next)))
        throw new Error(`Could not verify ${ledger}`);
      ledgerBefore = next;
    }
    if (retire.size) {
      // Persist the decision before removing any file. If interrupted,
      // retry the archive checks for any export that's still there.
      state.retiring = { ...state.retiring, ...Object.fromEntries(retire) };
      await save();
      for (const [day, version] of retire) {
        const file = path(day);
        try {
          const current = await dailyVersion(file);
          if (current !== version) {
            if (current === null) throw new Error("daily file disappeared before removal");
            delete state.retiring[day];
            throw new Error("daily file changed before expiry");
          }
          if (store.startsWith("s3://")) await removePrefixes(store, [file]);
          else await unlink(file);
          delete state.folded[day];
          delete state.retiring[day];
          pending.delete(day);
        } catch (error) {
          report(day, String(error));
        }
      }
    }
    for (const [day, reasons] of problems) {
      const iso = (time: number) => new Date(time).toISOString().replace(".000Z", "Z");
      const messages = [...reasons]
        .map(([reason, { count, first, last }]) =>
          !count
            ? reason
            : count === 1
              ? `${reason} at ${iso(first)}`
              : `${reason} at ${count} times from ${iso(first)} to ${iso(last)}`,
        )
        .sort();
      for (const reason of messages) console.log(`${id} ${day}: ${reason}`);
      if (deferred.has(day)) {
        (summary.warned ??= []).push(
          `${day}: check for withdrawals before expiry. ${messages.slice(0, 3).join("; ")}`,
        );
        continue;
      }
      summary.failed.push(
        `${day} retained: ${messages.slice(0, 3).join("; ")}${messages.length > 3 ? " (all affected stations in the log)" : ""}`,
      );
    }
    await save();
    if (unattended) {
      for (const day of state.failed ?? []) {
        if (!problems.has(day))
          summary.failed.push(
            day + ": previous failure remains unresolved until the fold completes",
          );
      }
    }
    return summary;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
