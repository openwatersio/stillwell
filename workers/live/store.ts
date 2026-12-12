// The live store's endpoint: D1 (schema.sql) and the daily files on R2, which the poller's
// container reaches under /store/ on the live Worker (index.ts), so it holds no D1 token or R2 key. The client is
// liveStore in src/realtime/live.ts.

import { liveDay, STORE_TIMEOUT_MS, type LiveCell, type PollRow } from "./types.ts";

/** What the store uses of a D1 statement, so tests can run it on SQLite. */
export interface Statement {
  bind(...values: unknown[]): Statement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

/** What the store uses of the D1 binding. */
export interface LiveDb {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<{ results: unknown[] }[]>;
}

/** What the store uses of the R2 binding. */
export interface Bucket {
  put(key: string, body: ReadableStream | null): Promise<unknown>;
  list(options: { prefix?: string; delimiter?: string; cursor?: string }): Promise<{
    objects: { key: string }[];
    delimitedPrefixes: string[];
    truncated: boolean;
    cursor?: string;
  }>;
  delete(keys: string[]): Promise<void>;
}

export interface StoreEnv {
  LIVE: LiveDb;
  STORE: Bucket;
}

/** The days a daily file is kept: `RECENT_DAYS` in src/store/paths.ts. */
export const DAILY_FILE_DAYS = 30;

/** A source's daily file: `<source>/recent/<YYYY-MM-DD>.parquet` (`recentDayPath` in src/store/paths.ts). */
export const DAILY_FILE = /^([a-z][a-z0-9-]*)\/recent\/(\d{4}-\d{2}-\d{2})\.parquet$/;

/** D1 binds at most 100 parameters to a statement. */
const PARAMS = 90;

export const dayOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** `source`'s station IDs sort between `<source>/` and `<source>0`, since `0` follows `/`. */
const range = (source: string): [string, string] => [`${source}/`, `${source}0`];

export async function handleStore(request: Request, env: StoreEnv): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (request.method === "PUT" && url.pathname.startsWith("/files/")) {
      const key = decodeURIComponent(url.pathname.slice("/files/".length));
      // The poller writes only the daily files.
      const date = DAILY_FILE.exec(key)?.[2];
      if (!date || !liveDay(date, Date.now()))
        return json({ error: `not a current daily file: ${key}` }, 400);
      await env.STORE.put(key, request.body);
      return json({ ok: true, uploaded: Date.now() });
    }
    if (request.method === "GET" && url.pathname === "/last-pass")
      return json({ started: await lastPass(env.LIVE, url.searchParams.get("source") ?? "") });
    if (request.method === "GET" && url.pathname === "/last-clean-pass")
      return json({
        finished: await lastCleanPass(env.LIVE, url.searchParams.get("source") ?? ""),
      });
    if (request.method === "GET" && url.pathname === "/stations")
      return json({ stations: await stations(env.LIVE, url.searchParams.get("source") ?? "") });
    if (request.method !== "POST") return json({ error: "not found" }, 404);
    const body = (await request.json()) as Record<string, unknown>;
    switch (url.pathname) {
      case "/read":
        return json({ rows: await read(env.LIVE, body.stations as string[], body.from as number) });
      case "/write":
        await write(env.LIVE, body.rows as [string, LiveCell][]);
        return json({ ok: true });
      case "/remove":
        await remove(env.LIVE, body.values as { station: string; time: number }[]);
        return json({ ok: true });
      case "/remove-stations":
        await removeStations(env.LIVE, body.stations as string[]);
        return json({ ok: true });
      case "/polls":
        await insertPoll(env.LIVE, body as unknown as PollRow);
        return json({ ok: true });
      case "/start-hour":
      case "/reserve-hour":
        if (
          typeof body.source !== "string" ||
          !body.source ||
          (url.pathname === "/start-hour" && body.source.includes("/"))
        )
          return json({ error: "invalid source" }, 400);
        return json({
          wait: await reserveHour(
            env.LIVE,
            body.source as string,
            Date.now(),
            url.pathname === "/start-hour",
          ),
        });
      case "/day":
        return json(
          await day(
            env.LIVE,
            body.source as string,
            body.day as string,
            body.after as string,
            body.limit as number,
          ),
        );
    }
    return json({ error: "not found" }, 404);
  } catch (error) {
    return json({ error: (error as Error).message }, 500);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Each named station's values from `from` on, as [station, cells] sorted by station and time. */
export async function read(
  db: LiveDb,
  stations: string[],
  from: number,
): Promise<[string, LiveCell[]][]> {
  const since = dayOf(from);
  const results = await batch(
    db,
    chunks(stations, PARAMS).map((part) =>
      db
        .prepare(
          `SELECT station, rows FROM live WHERE station IN (${part.map(() => "?").join(",")}) AND day >= ?
           ORDER BY station, day`,
        )
        .bind(...part, since),
    ),
  );
  const out = new Map<string, LiveCell[]>();
  for (const { station, rows } of results.flat() as { station: string; rows: string }[]) {
    const cells = (JSON.parse(rows) as LiveCell[]).filter((c) => c[1] >= from);
    const list = out.get(station);
    if (list) list.push(...cells);
    else out.set(station, cells);
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The station-days the given keys name, as `station day` → cells. */
async function current(db: LiveDb, keys: [string, string][]): Promise<Map<string, LiveCell[]>> {
  const results = await batch(
    db,
    chunks(keys, PARAMS / 2).map((part) =>
      db
        .prepare(
          `SELECT station, day, rows FROM live WHERE (station, day) IN (VALUES ${part.map(() => "(?, ?)").join(",")})`,
        )
        .bind(...part.flat()),
    ),
  );
  return new Map(
    (results.flat() as { station: string; day: string; rows: string }[]).map((r) => [
      `${r.station} ${r.day}`,
      JSON.parse(r.rows) as LiveCell[],
    ]),
  );
}

/** Write each station-day's cells back, deleting a station-day left with none. */
async function save(db: LiveDb, days: Map<string, LiveCell[]>): Promise<void> {
  const statements = [...days].map(([key, cells]) => {
    const [station, day] = key.split(" ") as [string, string];
    return cells.length
      ? db
          .prepare(
            "INSERT INTO live (station, day, rows) VALUES (?, ?, ?) ON CONFLICT (station, day) DO UPDATE SET rows = excluded.rows",
          )
          .bind(station, day, JSON.stringify(cells.sort((a, b) => a[1] - b[1])))
      : db.prepare("DELETE FROM live WHERE station = ? AND day = ?").bind(station, day);
  });
  for (const part of chunks(statements, 100)) await db.batch(part);
}

function keysOf(items: { station: string; time: number }[]): [string, string][] {
  const keys = new Map<string, [string, string]>();
  for (const { station, time } of items) {
    const day = dayOf(time);
    keys.set(`${station} ${day}`, [station, day]);
  }
  return [...keys.values()];
}

/** Write rows, replacing any at the same station and time. */
export async function write(db: LiveDb, rows: [string, LiveCell][]): Promise<void> {
  if (!rows.length) return;
  const days = await current(db, keysOf(rows.map(([station, c]) => ({ station, time: c[1] }))));
  const byTime = new Map<string, Map<number, LiveCell>>();
  for (const [station, cell] of rows) {
    const key = `${station} ${dayOf(cell[1])}`;
    let cells = byTime.get(key);
    if (!cells) byTime.set(key, (cells = new Map((days.get(key) ?? []).map((c) => [c[1], c]))));
    cells.set(cell[1], cell);
  }
  await save(db, new Map([...byTime].map(([key, cells]) => [key, [...cells.values()]])));
}

/** Delete the given values. */
export async function remove(
  db: LiveDb,
  values: { station: string; time: number }[],
): Promise<void> {
  if (!values.length) return;
  const days = await current(db, keysOf(values));
  const gone = new Set(values.map((v) => `${v.station} ${v.time}`));
  for (const [key, cells] of days) {
    const station = key.split(" ")[0]!;
    days.set(
      key,
      cells.filter((c) => !gone.has(`${station} ${c[1]}`)),
    );
  }
  await save(db, days);
}

export async function removeStations(db: LiveDb, stations: string[]): Promise<void> {
  for (const part of chunks(stations, PARAMS))
    await db
      .prepare(`DELETE FROM live WHERE station IN (${part.map(() => "?").join(",")})`)
      .bind(...part)
      .run();
}

export async function stations(db: LiveDb, source: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT station FROM live WHERE station >= ? AND station < ?")
    .bind(...range(source))
    .all<{ station: string }>();
  return results.map((r) => r.station);
}

/**
 * Zero if this caller reserved the hour, otherwise how many ms to wait.
 * The conditional write also checks passes from before reservations and the
 * rest from the end of a blocked pass. Only its RETURNING row permits a poll.
 */
export async function reserveHour(
  db: LiveDb,
  source: string,
  now: number,
  starting = false,
): Promise<number> {
  const hour = 3_600_000;
  const history =
    "SELECT max(CASE WHEN blocked = 1 THEN finished ELSE started END) AS last FROM polls WHERE source = ?1";
  // The child and Worker clocks can differ. Even a recorded start
  // cannot shorten the allowance for delivering the reservation.
  const reserved = source.startsWith("refresh/")
    ? "poll_reservations.started"
    : `poll_reservations.started + ${STORE_TIMEOUT_MS}`;
  const claim = async () => {
    // An interrupted legacy pass can leave neither a recorded start nor
    // any change to a reservation from before rollback.
    if (starting) {
      await db
        .prepare(
          `INSERT INTO poll_reservations (source, started) VALUES (?1, ?2)
        ON CONFLICT(source) DO UPDATE SET started = max(started, excluded.started)`,
        )
        .bind(source, now)
        .run();
      return false;
    }
    const [, result] = await db.batch([
      db
        .prepare(
          `INSERT INTO poll_reservations (source, started)
         SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM polls WHERE source = ?1)
         ON CONFLICT(source) DO NOTHING`,
        )
        .bind(source, now),
      db
        .prepare(
          `INSERT INTO poll_reservations (source, started)
         SELECT ?1, ?2 WHERE coalesce((${history}), ?3) <= ?3
         ON CONFLICT(source) DO UPDATE SET started = excluded.started
         WHERE ${reserved} <= ?3 RETURNING started`,
        )
        .bind(source, now, now - hour),
    ]);
    return (result?.results[0] as { started: number } | undefined)?.started === now;
  };
  let result;
  try {
    result = await claim();
  } catch (error) {
    // Deploys update the Worker without applying schema.sql to existing databases.
    if (!(error instanceof Error) || !/no such table: poll_reservations\b/.test(error.message))
      throw error;
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS poll_reservations (
          source TEXT PRIMARY KEY,
          started INTEGER NOT NULL
        ) WITHOUT ROWID`,
      )
      .run();
    result = await claim();
  }
  if (result) return 0;
  const { results } = await db
    .prepare(
      `SELECT max(last) AS last FROM (${history} UNION ALL SELECT ${reserved} FROM poll_reservations WHERE source = ?1)`,
    )
    .bind(source)
    .all<{ last: number | null }>();
  const last = results[0]?.last;
  if (last == null || last <= now - hour) throw new Error(`No poll reservation for ${source}`);
  return last + hour - now;
}

/** When the source's last recorded pass started, or null with none. */
export async function lastPass(db: LiveDb, source: string): Promise<number | null> {
  const { results } = await db
    .prepare("SELECT max(started) AS started FROM polls WHERE source = ?")
    .bind(source)
    .all<{ started: number | null }>();
  return results[0]?.started ?? null;
}

/** When the source's last recorded clean pass finished, or null with none. */
export async function lastCleanPass(db: LiveDb, source: string): Promise<number | null> {
  const { results } = await db
    .prepare("SELECT max(finished) AS finished FROM polls WHERE source = ? AND ok = 1")
    .bind(source)
    .all<{ finished: number | null }>();
  return results[0]?.finished ?? null;
}

export async function insertPoll(db: LiveDb, row: PollRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO polls (source, started, finished, intervals, ok, stations, updated, "values", stale, failed, blocked, datum_changed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.source,
      row.started,
      row.finished,
      JSON.stringify(row.intervals),
      row.ok ? 1 : 0,
      row.stations,
      row.updated,
      row.values,
      JSON.stringify(row.stale),
      JSON.stringify(row.failed),
      row.blocked ? 1 : 0,
      row.datum_changed ? 1 : 0,
    )
    .run();
}

/** A page of one source's stations' values for one day, after the station `after`, and where the next page starts. */
export async function day(
  db: LiveDb,
  source: string,
  date: string,
  after: string,
  limit: number,
): Promise<{ rows: [string, LiveCell[]][]; next: string | null }> {
  const [from, to] = range(source);
  const { results } = await db
    .prepare(
      "SELECT station, rows FROM live WHERE station > ? AND station < ? AND day = ? ORDER BY station LIMIT ?",
    )
    .bind(after && after > from ? after : from, to, date, limit)
    .all<{ station: string; rows: string }>();
  return {
    rows: results.map((r) => [r.station, JSON.parse(r.rows) as LiveCell[]]),
    next: results.length === limit ? results.at(-1)!.station : null,
  };
}

/** Every key under `prefix`, or with a delimiter, every folder in it. */
async function listAll(
  bucket: Bucket,
  prefix: string,
  delimiter?: string,
): Promise<{ keys: string[]; folders: string[] }> {
  const keys: string[] = [];
  const folders: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, delimiter, cursor });
    keys.push(...page.objects.map((o) => o.key));
    folders.push(...page.delimitedPrefixes);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { keys, folders };
}

/**
 * Delete each source's daily files of days before `before` (`YYYY-MM-DD`). The sources are the store's
 * folders, so a source added or retired needs nothing here. Returns the keys deleted.
 */
export async function expireDailyFiles(bucket: Bucket, before: string): Promise<string[]> {
  const deleted: string[] = [];
  const failed: string[] = [];
  const { folders } = await listAll(bucket, "", "/");
  for (const folder of folders) {
    if (!/^[a-z][a-z0-9-]*\/$/.test(folder)) continue;
    // One source's failure leaves the others' files to go, and fails the sweep at the end.
    try {
      const { keys } = await listAll(bucket, `${folder}recent/`);
      const old = keys.filter((key) => {
        const day = DAILY_FILE.exec(key)?.[2];
        return day !== undefined && day < before;
      });
      // R2 deletes at most 1,000 keys a call.
      for (let i = 0; i < old.length; i += 1000) {
        await bucket.delete(old.slice(i, i + 1000));
        deleted.push(...old.slice(i, i + 1000));
      }
    } catch (error) {
      failed.push(`${folder}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failed.length)
    throw new Error(`deleted ${deleted.length} daily files, then failed on ${failed.join("; ")}`);
  return deleted;
}

/** Delete station-days before `day`, and passes that finished before `finished`. */
export async function prune(db: LiveDb, before: string, finished: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM live WHERE day < ?").bind(before),
    db.prepare("DELETE FROM polls WHERE finished < ?").bind(finished),
  ]);
}

async function batch(db: LiveDb, statements: Statement[]): Promise<unknown[][]> {
  const out: unknown[][] = [];
  for (const part of chunks(statements, 50))
    for (const result of await db.batch(part)) out.push(result.results);
  return out;
}
