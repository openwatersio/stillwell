/**
 * Fills the directory the constituent-selection experiments read: each
 * gauge's hourly final levels on one grid, the basis of lines over that grid,
 * and each gauge's normal equations by half year (`src/fit/lab.ts`).
 *
 * It reads a local copy of the store (STILLWELL_STORE) and writes only to
 * `--lab`. It never writes to the store.
 *
 * Usage: node scripts/selection-lab.ts --lab dir [--concurrency n] [--stage series|basis|blocks]
 *
 * Without `--stage` it runs the three in order. Each stage skips what the
 * directory already holds for the same inputs.
 */
import "./threadpool.ts";
import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  astro,
  constituents as catalog,
  createTidePredictor,
  type Constituent,
  type ConstituentDefinition,
} from "@slackwater/engine";
import type { Erratum } from "../src/errata.ts";
import { CANDIDATES } from "../src/fit/candidates.ts";
import { engineVersion } from "../src/fit/fit.ts";
import {
  FIRST_YEAR,
  blockStamp,
  halfHour,
  HOUR_MS,
  Lab,
  stampOf,
  yearHour,
  type Basis,
  type LabLine,
} from "../src/fit/lab.ts";
import { accumulate, emptyNormal, triangle } from "../src/fit/normal.ts";
import type { Credits } from "../src/fit/rules-report.ts";
import { LAB_GAUGES } from "../src/fit/lab-gauges.ts";
import { COMPOUNDS } from "../src/fit/residual-spectrum.ts";
import { NODE_CORRECTIONS } from "../src/fit/scores.ts";
import { emptyInputs, finalYear, METHOD, readSeries } from "../src/fit/series.ts";
import { DUCKDB_MB } from "../src/fit/workers.ts";
import { listOf } from "../src/refresh.ts";
import type { StoredStation } from "../src/schema.ts";
import { errata, sourceOf } from "../src/sources/index.ts";
import { EMPTY_YEAR, limitDuckDb, readYearStats } from "../src/store/parquet.ts";
import { seriesDir } from "../src/store/paths.ts";
import { pool } from "../src/store/recent.ts";
import { STORE } from "../src/store/stores.ts";
import { readYears, type YearRow } from "../src/store/years.ts";

/** Raised when the files a stage writes change in a way their inputs don't show. */
const FORMAT = 1;

// ---------------------------------------------------------------------------
// The basis

/** Degrees per hour of τ, s, h, p, N′ and p′, as the engine has them. */
const RATES = (() => {
  const a = astro(new Date("2026-01-01T00:00:00Z"));
  return [a["T+h-s"].speed, a.s.speed, a.h.speed, a.p.speed, -a.N.speed, a.pp.speed];
})();
const rateOf = (doodson: readonly number[]) => doodson.reduce((s, k, i) => s + k * RATES[i]!, 0);

/** The six Doodson numbers of a catalog line, its members' combined where it has none of its own. */
function doodsonOf(c: Constituent): number[] | null {
  if (c.coefficients) return c.coefficients.slice(0, 6);
  const sum = [0, 0, 0, 0, 0, 0];
  for (const { constituent, factor } of c.members) {
    const part = doodsonOf(constituent);
    if (!part || !Number.isInteger(factor)) return null;
    part.forEach((k, i) => (sum[i]! += factor * k));
  }
  return c.members.length ? sum : null;
}

/** Whether a catalog line's members add up to its own argument: a compound, not a line that borrows a correction. */
function isCompound(c: Constituent): boolean {
  if (!c.members.length) return false;
  if (!c.coefficients) return true;
  if (c.members.length === 1 && c.members[0]!.factor === 1) return false;
  const sum = [0, 0, 0, 0, 0, 0];
  for (const { constituent, factor } of c.members) {
    const part = doodsonOf(constituent);
    if (!part) return false;
    part.forEach((k, i) => (sum[i]! += factor * k));
  }
  return sum.every((k, i) => k === c.coefficients![i]);
}

/** Lines with no nodal correction, by which the data can say what modulation a line has. */
const FREE: [string, number[]][] = [
  ["free L2", [2, 1, 0, -1, 0, 0]],
  ["free L2 −N", [2, 1, 0, -1, -1, 0]],
  ["free L2 +N", [2, 1, 0, -1, 1, 0]],
  ["free L2 +2p", [2, 1, 0, 1, 0, 0]],
  ["free 2N2", [2, -2, 0, 2, 0, 0]],
  ["free 2N2 −2p", [2, -2, 0, 0, 0, 0]],
  ["free 2N2 −2p −N", [2, -2, 0, 0, -1, 0]],
  ["free 2N2 −2p +N", [2, -2, 0, 0, 1, 0]],
];

/**
 * Lines where no tide is expected: whole cycles a year either side of the
 * largest line of a species, far from any catalog line, and, for the long
 * windows that can resolve them, a few nodal cycles either side, inside the
 * rise of the continuum around the line.
 */
const DECOY_PARENTS: [string, number[]][] = [
  ["O1", [1, -1, 0, 0, 0, 0]],
  ["K1", [1, 1, 0, 0, 0, 0]],
  ["M2", [2, 0, 0, 0, 0, 0]],
  ["S2", [2, 2, -2, 0, 0, 0]],
  ["M4", [4, 0, 0, 0, 0, 0]],
  ["MS4", [4, 2, -2, 0, 0, 0]],
  ["M6", [6, 0, 0, 0, 0, 0]],
  ["M8", [8, 0, 0, 0, 0, 0]],
];
const DECOY_YEARS = [-7, -5, -3, 3, 5, 7];
const DECOY_NODES = [-8, -5, 5, 8];
const NODE_PARENTS = ["O1", "K1", "M2", "S2", "M4", "M6"];

function decoys(): [string, number[]][] {
  const out: [string, number[]][] = [];
  for (const [parent, d] of DECOY_PARENTS) {
    for (const k of DECOY_YEARS)
      out.push([
        `decoy ${parent} ${k > 0 ? "+" : "−"}${Math.abs(k)}h`,
        d.map((x, i) => x + (i === 2 ? k : 0)),
      ]);
    if (NODE_PARENTS.includes(parent))
      for (const k of DECOY_NODES)
        out.push([
          `decoy ${parent} ${k > 0 ? "+" : "−"}${Math.abs(k)}N`,
          d.map((x, i) => x + (i === 4 ? k : 0)),
        ]);
  }
  return out;
}

const definitionOf = ([name, doodson]: [string, number[]]): ConstituentDefinition => ({
  name,
  speed: rateOf(doodson),
  coefficients: [...doodson, 0] as ConstituentDefinition["coefficients"],
});

const DEFINITIONS: ConstituentDefinition[] = [...FREE, ...decoys()].map(definitionOf);
const PREDICT = {
  offset: false,
  nodeCorrections: NODE_CORRECTIONS,
  definitions: DEFINITIONS,
} as const;

/** A line's cosine and sine columns over the hours from `start`: what a unit amplitude predicts at phases 0° and 90°. */
function columnPair(name: string, start: number, hours: number): [Float64Array, Float64Array] {
  const span = {
    start: new Date(start),
    end: new Date(start + hours * HOUR_MS),
    timeFidelity: 3600,
  };
  const column = (phase: number) => {
    const points = createTidePredictor(
      [{ name, amplitude: 1, phase }],
      PREDICT,
    ).getTimelinePrediction(span);
    if (points.length < hours || points[0]!.time.getTime() !== start)
      throw new Error(`the engine's timeline for ${name} isn't hourly from the start`);
    return Float64Array.from({ length: hours }, (_, i) => points[i]!.level);
  };
  return [column(0), column(90)];
}

/**
 * The lines of the basis: the fit's candidates in their order, NOAA's 59
 * Anchorage compounds, the rest of the engine's catalog, then the free lines
 * and the decoys. Two catalog names that give the same column are one line.
 */
function linesOf(): LabLine[] {
  const unique = [...new Set(Object.values(catalog))].filter((c) => c.speed > 0);
  const known = new Map(unique.flatMap((c) => [c.name, ...c.aliases].map((n) => [n, c] as const)));
  const ordered = [
    ...CANDIDATES.map((c) => c.name),
    ...COMPOUNDS,
    ...unique
      .map((c) => c.name)
      .sort((a, b) => known.get(a)!.speed - known.get(b)!.speed || (a < b ? -1 : 1)),
  ];
  // A line's values at times spread over the grid tell two lines apart. Each is taken at its own
  // time, since a timeline advances at the catalog's rounded speed and two names of one line drift.
  const probes = [0, 977, 20011, 50021, 79031, 140009, 250007].map(
    (h) => new Date(Date.UTC(FIRST_YEAR, 2, 3) + h * HOUR_MS),
  );
  const signature = (name: string) =>
    [0, 90]
      .flatMap((phase) => {
        const predictor = createTidePredictor([{ name, amplitude: 1, phase }], PREDICT);
        return probes.map((time) => predictor.getWaterLevelAtTime({ time }).level.toFixed(5));
      })
      .join(" ");
  const lines: LabLine[] = [];
  const seen = new Map<string, LabLine>();
  const done = new Set<Constituent>();
  for (const name of ordered) {
    const c = known.get(name);
    if (!c) throw new Error(`the engine's catalog has no ${name}`);
    if (done.has(c)) continue;
    done.add(c);
    const key = signature(name);
    const twin = seen.get(key);
    if (twin) {
      twin.same.push(name);
      continue;
    }
    const line: LabLine = {
      name,
      speed: c.speed,
      kind: "catalog",
      doodson: doodsonOf(c),
      compound: isCompound(c),
      members: c.members.map((m) => [m.constituent.name, m.factor]),
      same: [],
    };
    seen.set(key, line);
    lines.push(line);
  }
  for (const [name, doodson] of FREE)
    lines.push({
      name,
      speed: rateOf(doodson),
      kind: "free",
      doodson,
      compound: false,
      members: [],
      same: [],
    });
  for (const [name, doodson] of decoys())
    lines.push({
      name,
      speed: rateOf(doodson),
      kind: "decoy",
      doodson,
      compound: false,
      members: [],
      same: [],
    });
  return lines;
}

// ---------------------------------------------------------------------------
// Workers

type Job =
  | { kind: "basis"; year: number; path: string; names: string[] }
  | { kind: "blocks"; id: string; path: string; stamp: string };
type Reply = { done: true } | { error: string };

async function put(path: string, body: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

async function basisYear({ year, path, names }: Extract<Job, { kind: "basis" }>): Promise<void> {
  const start = Date.UTC(year, 0, 1);
  const hours = (Date.UTC(year + 1, 0, 1) - start) / HOUR_MS;
  const per = 2 * names.length;
  const out = new Float64Array(hours * per);
  names.forEach((name, l) => {
    const [cos, sin] = columnPair(name, start, hours);
    for (let h = 0; h < hours; h++) {
      out[h * per + 2 * l] = cos[h]!;
      out[h * per + 2 * l + 1] = sin[h]!;
    }
  });
  await put(path, new Uint8Array(out.buffer));
}

async function blocksOf(
  { id, path, stamp }: Extract<Job, { kind: "blocks" }>,
  lab: Lab,
): Promise<void> {
  const { width, basis } = lab;
  const series = lab.series(id);
  const size = 2 + width + triangle(width);
  const count = 2 * (basis.last - basis.first + 1);
  const out = new Float64Array(count * size);
  const dir = `${lab.dir}/basis-${basis.digest.slice(0, 12)}`;
  for (let year = basis.first; year <= basis.last; year++) {
    const start = yearHour(year);
    const end = yearHour(year + 1);
    let any = false;
    for (let h = start; h < end && !any; h++) any = Number.isFinite(series[h]!);
    if (!any) continue;
    const bytes = await readFile(`${dir}/${year}.f64`);
    // A file cut short would give the last hours the columns of the hour before.
    if (bytes.byteLength !== (end - start) * (width - 1) * 8)
      throw new Error(`${dir}/${year}.f64 isn't ${end - start} hours of ${width - 1} columns`);
    const columns = new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8);
    const levels = series.subarray(start, end);
    for (const half of [0, 1]) {
      const index = 2 * (year - basis.first) + half;
      const block = emptyNormal(width);
      accumulate(block, columns, levels, halfHour(index) - start, halfHour(index + 1) - start);
      out[index * size] = block.n;
      out[index * size + 1] = block.yy;
      out.set(block.b, index * size + 2);
      out.set(block.g, index * size + 2 + width);
    }
  }
  await put(path, new Uint8Array(out.buffer));
  await put(`${path}.key`, stamp);
}

function work(): void {
  const lab = workerData?.lab ? new Lab(workerData.lab as string) : undefined;
  parentPort!.on("message", async (job: Job) => {
    let reply: Reply;
    try {
      if (job.kind === "basis") await basisYear(job);
      else await blocksOf(job, lab!);
      reply = { done: true };
    } catch (error) {
      reply = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
    }
    parentPort!.postMessage(reply);
  });
}

async function run(
  jobs: Job[],
  lanes: number,
  lab: string | undefined,
  label: (job: Job) => string,
) {
  const queue = [...jobs];
  const failed: string[] = [];
  await pool(
    Array.from({ length: Math.min(lanes, jobs.length) }, (_, i) => i),
    lanes,
    async () => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { lab } });
      let answer: (reply: Reply) => void = () => {};
      let gone: string | undefined;
      const end = (why: string) => {
        gone = why;
        answer({ error: why });
      };
      worker
        .on("message", (reply: Reply) => answer(reply))
        .on("error", (error) => end(String(error)))
        .on("exit", (code) => end(`the worker exited with ${code}`));
      for (let job = queue.shift(); job; job = queue.shift()) {
        const started = Date.now();
        const sent = job;
        const reply = await new Promise<Reply>((answered) => {
          answer = answered;
          if (gone) answered({ error: gone });
          else worker.postMessage(sent);
        });
        if ("error" in reply) {
          failed.push(`${label(job)}: ${reply.error}`);
          queue.length = 0;
          break;
        }
        console.error(`${label(job)}: ${Math.round((Date.now() - started) / 1000)} s`);
      }
      await worker.terminate();
    },
  );
  if (failed.length) throw new Error(failed.join("\n"));
}

// ---------------------------------------------------------------------------
// The gauges' series

/** A gauge of the lab: what its series was read from. */
export interface LabGauge {
  id: string;
  name: string;
  latitude: number;
  source: string;
  /** The source's last year of final values. */
  final_year: number;
  hours: number;
  /** The first and last year with a value. */
  years: [number, number];
  key: string;
}

/** Checks that a local copy's years file describes its files for a station, as `residual-spectra.ts` does. */
async function checkCopy(
  store: string,
  station: StoredStation,
  years: ReadonlyMap<string, YearRow>,
): Promise<void> {
  const files: { path: string; epoch: number; year: number }[] = [];
  for (const epoch of station.epochs) {
    const dir = seriesDir(store, "levels", station.source, station.source_id, epoch.id);
    if (!existsSync(dir)) continue;
    for (const name of await readdir(dir)) {
      const year = /^(\d{4})\.parquet$/.exec(name)?.[1];
      if (year) files.push({ path: `${dir}/${name}`, epoch: epoch.id, year: Number(year) });
    }
  }
  const stats = await readYearStats(files.map((f) => f.path));
  const wrong = files.filter((f) => {
    const row = years.get(`${station.id} ${f.epoch} ${f.year}`);
    return !row || row.version !== (stats.get(f.path) ?? EMPTY_YEAR).version;
  });
  if (wrong.length)
    throw new Error(
      `${station.id}: the copy's years file doesn't describe its files for ${wrong.map((f) => f.year).join(", ")}`,
    );
}

async function readGauges(dir: string): Promise<void> {
  if (
    !process.env.STILLWELL_STORE ||
    /^[a-z0-9]+:\/\//i.test(STORE) ||
    !existsSync(STORE) ||
    !statSync(STORE).isDirectory() ||
    (existsSync("data") && realpathSync(STORE) === realpathSync("data")) ||
    resolve(STORE) === resolve("data")
  )
    throw new Error(
      `STILLWELL_STORE must name a local copy of the store that nothing is writing to; it is ${process.env.STILLWELL_STORE ?? "not set"}`,
    );
  limitDuckDb({ threads: "2", memory_limit: `${DUCKDB_MB}MB` });
  await mkdir(`${dir}/series`, { recursive: true });
  const now = new Date();
  const gauges: LabGauge[] = [];
  const credits: Credits = { sources: {}, gauges: {} };
  const kept: LabGauge[] = existsSync(`${dir}/gauges.json`)
    ? JSON.parse(await readFile(`${dir}/gauges.json`, "utf8"))
    : [];
  for (const source of [...new Set(LAB_GAUGES.map((id) => id.split("/")[0]!))]) {
    const from = sourceOf(source);
    const list = await listOf(STORE, from);
    const all = await readYears(STORE, source);
    if (!all) throw new Error(`${STORE} has no years file for ${source}`);
    const years = new Map([...all].filter(([, r]) => r.epoch !== null && r.year !== null));
    const qcStarts = new Map(
      list.flatMap((s) =>
        s.source_qc_start ? [[s.id, Date.parse(s.source_qc_start)] as const] : [],
      ),
    );
    const final = finalYear(from.metadata, years, now, qcStarts);
    credits.sources[source] = {
      name: from.metadata.name,
      attribution: from.metadata.attribution,
      license: from.metadata.license.name,
      license_url: from.metadata.license.url,
    };
    if (finalYear(from.metadata, all, now, qcStarts) !== final)
      throw new Error(`${source}'s last year of final values depends on stations being written`);
    for (const id of LAB_GAUGES.filter((g) => g.startsWith(`${source}/`))) {
      const station = list.find((s) => s.id === id);
      if (!station) throw new Error(`${STORE} lists no ${id}`);
      await checkCopy(STORE, station, all);
      // A gauge whose values carry a credit of their own, such as an archive's.
      if (station.attribution !== from.metadata.attribution)
        credits.gauges[id] = station.attribution;
      const key = createHash("sha256")
        .update(
          JSON.stringify([
            FORMAT,
            METHOD,
            FIRST_YEAR,
            final,
            station,
            [...all].filter(([, r]) => r.id === id).map(([k, r]) => [k, r.version]),
            errata.map(({ check: _, ...erratum }) => erratum),
          ]),
        )
        .digest("hex");
      const path = `${dir}/series/${Lab.file(id)}.f32`;
      const before = kept.find((g) => g.id === id);
      if (before?.key === key && existsSync(path)) {
        gauges.push(before);
        continue;
      }
      const held = [...years.values()].filter((r) => r.id === id).map((r) => r.year!);
      const series = new Float32Array(yearHour(final + 1)).fill(NaN);
      let hours = 0;
      let first = Infinity;
      let last = -Infinity;
      for (let year = Math.max(FIRST_YEAR, Math.min(...held)); year <= final; year++) {
        if (!held.includes(year)) continue;
        const samples = await readSeries(
          station,
          { start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) },
          "final",
          {
            store: STORE,
            metadata: from.metadata,
            years,
            errata: errata as Erratum[],
            now,
            inputs: emptyInputs(),
          },
        );
        for (const { time, level } of samples) {
          if (time % HOUR_MS) continue;
          series[time / HOUR_MS - Date.UTC(FIRST_YEAR, 0, 1) / HOUR_MS] = level;
          hours++;
        }
        if (samples.length) {
          first = Math.min(first, year);
          last = Math.max(last, year);
        }
      }
      if (!hours)
        throw new Error(`${id} has no final hourly values from ${FIRST_YEAR} to ${final}`);
      // Equations of the series this one replaces must not outlive it, should the run stop here.
      for (const entry of await readdir(dir))
        if (entry.startsWith("blocks-"))
          await rm(`${dir}/${entry}/${Lab.file(id)}.f64.key`, { force: true });
      await put(path, new Uint8Array(series.buffer));
      gauges.push({
        id,
        name: station.name,
        latitude: station.lat,
        source,
        final_year: final,
        hours,
        years: [first, last],
        key,
      });
      console.error(`${id}: ${hours} hours, ${first} to ${last}`);
      await put(
        `${dir}/gauges.json`,
        JSON.stringify(
          [...gauges, ...kept.filter((g) => !gauges.some((x) => x.id === g.id))],
          null,
          1,
        ),
      );
    }
  }
  await put(`${dir}/credits.json`, JSON.stringify(credits, null, 1));
  await put(`${dir}/gauges.json`, JSON.stringify(gauges, null, 1));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      lab: { type: "string" },
      concurrency: { type: "string", default: "4" },
      stage: { type: "string" },
    },
  });
  if (!values.lab) throw new Error("--lab names the directory to fill");
  const dir = values.lab;
  const lanes = Number(values.concurrency);
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 4)
    throw new Error(`--concurrency takes 1 to 4, not ${values.concurrency}`);
  const STAGES = ["series", "basis", "blocks"];
  if (values.stage && !STAGES.includes(values.stage))
    throw new Error(`--stage takes ${STAGES.join(", ")}, not ${values.stage}`);
  const stages = values.stage ? [values.stage] : STAGES;
  await mkdir(dir, { recursive: true });

  if (stages.includes("series")) await readGauges(dir);

  if (stages.includes("basis")) {
    const gauges = JSON.parse(await readFile(`${dir}/gauges.json`, "utf8")) as LabGauge[];
    const last = Math.max(...gauges.map((g) => g.final_year));
    const lines = linesOf();
    const digest = createHash("sha256")
      .update(
        JSON.stringify([FORMAT, engineVersion(), NODE_CORRECTIONS, FIRST_YEAR, lines, DEFINITIONS]),
      )
      .digest("hex");
    const basis: Basis = {
      digest,
      engine: engineVersion(),
      node_corrections: NODE_CORRECTIONS,
      first: FIRST_YEAR,
      last,
      lines,
    };
    const out = `${dir}/basis-${digest.slice(0, 12)}`;
    await mkdir(out, { recursive: true });
    const jobs: Job[] = [];
    for (let year = FIRST_YEAR; year <= last; year++)
      if (!existsSync(`${out}/${year}.f64`))
        jobs.push({
          kind: "basis",
          year,
          path: `${out}/${year}.f64`,
          names: lines.map((l) => l.name),
        });
    await run(jobs, lanes, undefined, (job) => `basis ${(job as { year: number }).year}`);
    await put(`${dir}/basis.json`, JSON.stringify(basis, null, 1));
    console.error(`basis ${digest.slice(0, 12)}: ${lines.length} lines, ${FIRST_YEAR} to ${last}`);
  }

  if (stages.includes("blocks")) {
    const gauges = JSON.parse(await readFile(`${dir}/gauges.json`, "utf8")) as LabGauge[];
    const basis = JSON.parse(await readFile(`${dir}/basis.json`, "utf8")) as Basis;
    const out = `${dir}/blocks-${basis.digest.slice(0, 12)}`;
    await mkdir(out, { recursive: true });
    // A gauge's equations are stamped once written, with what they were made from, and are due
    // where the stamp isn't the gauge's now. `fit-rules.ts` reads the same stamps.
    const due = [];
    for (const g of gauges)
      if (
        blockStamp(out, g.id) !== stampOf(g.key, basis) ||
        !existsSync(`${out}/${Lab.file(g.id)}.f64`)
      )
        due.push(g);
    const jobs: Job[] = due.map((g) => ({
      kind: "blocks",
      id: g.id,
      path: `${out}/${Lab.file(g.id)}.f64`,
      stamp: stampOf(g.key, basis),
    }));
    await run(jobs, lanes, dir, (job) => `blocks ${(job as { id: string }).id}`);
  }
  process.exit(0);
}

if (isMainThread) await main();
else work();
