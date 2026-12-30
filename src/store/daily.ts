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
import {
  accepts,
  askable,
  heldDigest,
  heldKey,
  InvalidRecord,
  readExplained,
  readHeld,
  runsOf,
  servesAnother,
  type Explained,
  type Explanation,
  type Held,
  type HeldEntry,
  type HeldRow,
  type HeldStationDay,
} from "./explain.ts";
import { FOLD_DAYS, foldsPath, heldPath, RECENT_DAYS, recentDayPath, recentDays } from "./paths.ts";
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
    const now = Date.now();
    const notes: string[] = [];
    // Records only ever stop a hold, so one that can't be read accepts
    // nothing and the fold goes on as it would without them.
    let explained: Explained = {};
    try {
      explained = await readExplained(store, id);
    } catch (error) {
      notes.push(`${String(error)}; no held row is accepted this run`);
    }
    // An invalid list is written again from this run's holds; one that couldn't
    // be read is left as it is, so a passing error doesn't drop other days' rows.
    let heldBefore: Held = {};
    let heldRead: "read" | "invalid" | "unread" = "read";
    try {
      heldBefore = await readHeld(store, id);
    } catch (error) {
      heldRead = error instanceof InvalidRecord ? "invalid" : "unread";
      notes.push(
        `${String(error)}; ${heldRead === "invalid" ? "it is written again from this run's holds" : "it is left as it is this run"}`,
      );
    }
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
    // Until a day expires, some held rows only warn. A refetch can withdraw a
    // previously folded reading, so a gap in a day with a receipt waits for
    // `verify` or a maintainer. A refetch can also revise a reading, so a
    // difference waits for `verify` to ask the source, unless it already found
    // the source serving another reading. A gap in a day without a receipt can
    // be a missed fold and fails at once, as does a difference at a station
    // `verify` doesn't ask.
    const byId = new Map(stationsHere.map((s) => [s.id, s]));
    const warnOnly = (
      kind: HeldRow["kind"],
      day: string,
      station: string,
      record: Explanation | undefined,
      version: string | undefined,
      digest: string,
    ) => {
      if (!unattended || utcDay(day) < cutoff) return false;
      if (kind === "gap") return known.has(day);
      const stored = byId.get(station);
      return !!stored && askable(source, stored) && !servesAnother(record, version, digest);
    };
    // The held rows of each station-day this run read, for `verify`, and the
    // rows a current record accepted, by day.
    const heldNow = new Map<string, Record<string, HeldEntry>>();
    const accepted = new Map<string, number>();
    const daily = {
      paths,
      recoverDay,
      remaining: total,
      known,
      excluded,
      settle({ day, station, epoch, year, label, rows, times }: HeldStationDay) {
        const version = versions.get(day);
        const digest = heldDigest(rows);
        const key = heldKey(station, epoch);
        if (version) {
          const entries = heldNow.get(day) ?? {};
          const kinds = new Map(rows.map((r) => [r.time, r.kind]));
          entries[key] = {
            station,
            epoch,
            year,
            export: version,
            digest,
            runs: runsOf(times, kinds),
          };
          heldNow.set(day, entries);
        }
        const record = explained[day]?.[key];
        if (accepts(record, version, digest, now)) {
          accepted.set(day, (accepted.get(day) ?? 0) + rows.length);
          return;
        }
        for (const r of rows) {
          const reason = r.kind === "gap" ? "has a gap" : "differs from the export";
          report(
            day,
            `${label} ${reason}`,
            r.time,
            warnOnly(r.kind, day, station, record, version, digest),
          );
        }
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
    if (notes.length) (summary.warned ??= []).push(...notes);
    for (const [day, count] of [...accepted].sort())
      console.log(`${id} ${day}: ${count} held rows accepted, as the source explains them`);
    // Only a run that read every station knows each day's held rows whole.
    const whole = !summary.failed.length;
    // A source-wide failure leaves the versions pending, but still saves
    // the scan position so the same two files cannot starve every other day.
    const retire = new Map<string, string>();
    // Days whose only holds records accept. They get no receipt, since a
    // receipt makes later edits authoritative, and stay pending until expiry.
    const settled = new Set<string>();
    if (whole)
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
          const received = known.has(day) || accepted.has(day);
          if (utcDay(day) < cutoff && ((unattended && received) || day === keepArchive)) {
            retire.set(day, version);
            continue;
          }
          if (accepted.has(day) && !known.has(day)) {
            settled.add(day);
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
        else if (!pending.has(day) || deferred.has(day) || blocked.has(day) || settled.has(day))
          failed.delete(day);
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
    // A day this run read whole gets its held rows replaced; another keeps
    // what an earlier run found, until it leaves the retained days or retires.
    async function saveHeld() {
      if (heldRead === "unread") return;
      const keep = retainedDays(state, end);
      const checked = new Date(now).toISOString();
      const next: Held = {};
      for (const day of new Set([...Object.keys(heldBefore), ...heldNow.keys()]).values()) {
        if (!keep.has(day) || retired.has(day)) continue;
        const fresh = whole && versions.has(day) && day !== keepArchive;
        const entry = fresh ? { checked, stations: heldNow.get(day) ?? {} } : heldBefore[day];
        if (!entry) continue;
        const stations = Object.fromEntries(
          Object.entries(entry.stations)
            .filter(([, h]) => listed.has(h.station))
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        );
        if (Object.keys(stations).length) next[day] = { checked: entry.checked, stations };
      }
      const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)));
      if (heldRead === "read" && JSON.stringify(sorted) === JSON.stringify(heldBefore)) return;
      await writeJson(heldPath(store, id), sorted);
    }
    const retired = new Set<string>();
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
          retired.add(day);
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
          `${day}: held until the source explains it or it expires. ${messages.slice(0, 3).join("; ")}`,
        );
        continue;
      }
      summary.failed.push(
        `${day} retained: ${messages.slice(0, 3).join("; ")}${messages.length > 3 ? " (all affected stations in the log)" : ""}`,
      );
    }
    await save();
    try {
      await saveHeld();
    } catch (error) {
      summary.failed.push(`${heldPath(store, id)}: ${String(error)}`);
    }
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
