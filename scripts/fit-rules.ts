/**
 * Tries rules for lines a record can't tell apart by frequency, and the cut
 * that decides which candidates a fit keeps, on the gauges of the lab
 * directory (`scripts/selection-lab.ts`). Every rule is fitted over windows
 * of 1, 2, 5 and 19 years cut from each gauge's record and scored on the five
 * years after each window (`src/fit/rules.ts`, `src/fit/cuts.ts`).
 *
 * It reads the lab directory and writes docs/results/fit-rules.json and
 * docs/results/fit-rules.md. It reads no store and changes no fit.
 *
 * Usage: node scripts/fit-rules.ts --lab dir [--concurrency n] [--fit | --report] [--only names|cuts|compare|robust]
 *
 * Each gauge's results are kept in the lab directory under the basis and the
 * code version they were made with, so a run that stopped can go on.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { fit as engineFit } from "@slackwater/engine";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  compoundGain,
  GAIN_MM,
  measureComparison,
  renderComparison,
} from "../src/fit/comparison-report.ts";
import {
  ARM_NAMES,
  compareGauge,
  COMPARISON_VERSION,
  ROBUST_GAUGES,
  robustCheck,
  ROBUST_OPTIONS,
  SPANS,
  type GaugeComparison,
  type RobustResult,
} from "../src/fit/comparison.ts";
import { CUTS, cutsOf, CUTS_VERSION, type GaugeCuts } from "../src/fit/cuts.ts";
import { engineVersion } from "../src/fit/fit.ts";
import { LAB_GAUGES, WIDER } from "../src/fit/lab-gauges.ts";
import { blockStamp, Lab, stampOf } from "../src/fit/lab.ts";
import { GAUGES } from "../src/fit/residual-spectrum.ts";
import { measureRules, renderRules, type Credits } from "../src/fit/rules-report.ts";
import { ARMS, gaugeRules, LENGTHS, RULES_VERSION, type GaugeRules } from "../src/fit/rules.ts";
import { NODE_CORRECTIONS } from "../src/fit/scores.ts";
import { pool } from "../src/store/recent.ts";

const JSON_PATH = "docs/results/fit-rules.json";
const REPORT_PATH = "docs/results/fit-rules.md";
const COMPARISON_JSON = "docs/results/fit-comparison.json";
const COMPARISON_PATH = "docs/results/fit-comparison.md";
const WIDER_JSON = "docs/results/fit-comparison-wider.json";
const WIDER_PATH = "docs/results/fit-comparison-wider.md";
const SPECTRA_PATH = "docs/results/residual-spectra.json";

interface LabGauge {
  id: string;
  name: string;
  latitude: number;
  source: string;
  final_year: number;
  years: [number, number];
  key: string;
}

const KINDS = ["names", "cuts", "compare", "robust"] as const;
type Kind = (typeof KINDS)[number];
/** The files whose contents the kept results rest on. */
const CODE = [
  "src/fit/candidates.ts",
  "src/fit/normal.ts",
  "src/fit/lab.ts",
  "src/fit/rules.ts",
  "src/fit/cuts.ts",
  "src/fit/comparison.ts",
  "src/fit/residual-spectrum.ts",
  "src/fit/scores.ts",
];
interface Job {
  kind: Kind;
  gauge: LabGauge;
  path: string;
  key: string;
}
type Reply = { done: true } | { error: string };

async function put(path: string, body: string): Promise<void> {
  await writeFile(`${path}.${process.pid}.tmp`, body);
  await rename(`${path}.${process.pid}.tmp`, path);
}

function work(): void {
  const lab = new Lab(workerData.lab as string);
  parentPort!.on("message", async (job: Job) => {
    let reply: Reply;
    try {
      const { id, years, final_year } = job.gauge;
      const result =
        job.kind === "names"
          ? gaugeRules(lab, id, years[0], final_year)
          : job.kind === "cuts"
            ? cutsOf(lab, id, years[0], final_year)
            : job.kind === "compare"
              ? compareGauge(lab, id, years[0], final_year)
              : robustCheck(lab, id, years[0], final_year, (samples, names) => {
                  const fitted = engineFit(samples, names, {
                    ...ROBUST_OPTIONS,
                    nodeCorrections: NODE_CORRECTIONS,
                  });
                  return Object.assign(
                    fitted.constituents.map(({ name, amplitude, phase }) => ({
                      name,
                      amplitude,
                      phase,
                    })),
                    { offset: fitted.offset },
                  );
                });
      lab.release(id);
      await put(job.path, JSON.stringify({ key: job.key, result }));
      reply = { done: true };
    } catch (error) {
      reply = { error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
    }
    parentPort!.postMessage(reply);
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      lab: { type: "string" },
      concurrency: { type: "string", default: "4" },
      fit: { type: "boolean" },
      report: { type: "boolean" },
      only: { type: "string" },
    },
  });
  if (!values.lab) throw new Error("--lab names the directory `scripts/selection-lab.ts` filled");
  const lanes = Number(values.concurrency);
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 4)
    throw new Error(`--concurrency takes 1 to 4, not ${values.concurrency}`);
  if (values.fit && values.report) throw new Error("--fit and --report don't go together");
  if (values.only && !KINDS.includes(values.only as Kind))
    throw new Error(`--only takes ${KINDS.join(", ")}, not ${values.only}`);
  const lab = new Lab(values.lab);
  const gauges = JSON.parse(await readFile(`${values.lab}/gauges.json`, "utf8")) as LabGauge[];
  // A lab filled partway lists some of the gauges, and a report of those would read as the whole.
  if ([...gauges.map((g) => g.id)].sort().join() !== [...LAB_GAUGES].sort().join())
    throw new Error(
      `${values.lab}/gauges.json doesn't list the ${LAB_GAUGES.length} gauges; run scripts/selection-lab.ts to its end`,
    );
  // The residual spectra's gauges, which every experiment runs on; the added ones are compared only.
  const core = gauges.filter((g) => GAUGES.includes(g.id));
  const wider = gauges.filter((g) => WIDER.includes(g.id));
  const run = (kind: Kind) =>
    kind === "compare"
      ? gauges
      : kind === "robust"
        ? gauges.filter((g) => ROBUST_GAUGES.includes(g.id))
        : core;
  const credits = JSON.parse(await readFile(`${values.lab}/credits.json`, "utf8")) as Credits;
  // A report credits the sources of its own gauges.
  const creditsOf = (of: readonly LabGauge[]): Credits => ({
    sources: Object.fromEntries(
      Object.entries(credits.sources).filter(([source]) => of.some((g) => g.source === source)),
    ),
    gauges: Object.fromEntries(
      Object.entries(credits.gauges).filter(([id]) => of.some((g) => g.id === id)),
    ),
  });
  // The robust refit runs the installed engine, and the report names the basis's.
  if (lab.basis.engine !== engineVersion())
    throw new Error(
      `the lab's basis is of ${lab.basis.engine} and the engine here is ${engineVersion()}; run scripts/selection-lab.ts`,
    );
  // A year past the basis has no prediction, and would score as the whole tide.
  for (const gauge of gauges)
    if (gauge.final_year > lab.basis.last)
      throw new Error(
        `${gauge.id}'s series runs to ${gauge.final_year} and the basis to ${lab.basis.last}; run scripts/selection-lab.ts`,
      );
  // Equations made from an earlier reading of a gauge's series would be solved against this one.
  const blocks = `${values.lab}/blocks-${lab.basis.digest.slice(0, 12)}`;
  for (const gauge of gauges)
    if (blockStamp(blocks, gauge.id) !== stampOf(gauge.key, lab.basis))
      throw new Error(
        `${gauge.id}'s equations aren't of its series as the lab has it; run scripts/selection-lab.ts --stage blocks`,
      );
  const kinds: Kind[] = values.only ? [values.only as Kind] : [...KINDS];
  const out = `${values.lab}/rules-${lab.basis.digest.slice(0, 12)}`;
  await mkdir(out, { recursive: true });
  const versions = {
    names: RULES_VERSION,
    cuts: CUTS_VERSION,
    compare: COMPARISON_VERSION,
    robust: COMPARISON_VERSION,
  };
  // The experiments' code as it is, byte for byte: a rule or a constant changed in it makes every kept result due.
  const code = createHash("sha256");
  for (const file of CODE) code.update(await readFile(file));
  const codeDigest = code.digest("hex");
  const keyOf = (kind: Kind, gauge: LabGauge) =>
    createHash("sha256")
      .update(
        JSON.stringify([
          kind,
          versions[kind],
          lab.basis.digest,
          codeDigest,
          gauge.key,
          kind === "names"
            ? ARMS.map((a) => a.name)
            : kind === "cuts"
              ? CUTS.map((c) => c.name)
              : [ARM_NAMES, SPANS],
          LENGTHS,
        ]),
      )
      .digest("hex");
  const pathOf = (kind: Kind, gauge: LabGauge) => `${out}/${kind}-${Lab.file(gauge.id)}.json`;
  const kept = async <T>(kind: Kind, gauge: LabGauge): Promise<T | undefined> => {
    try {
      const entry = JSON.parse(await readFile(pathOf(kind, gauge), "utf8")) as {
        key: string;
        result: T;
      };
      return entry.key === keyOf(kind, gauge) ? entry.result : undefined;
    } catch {
      return undefined;
    }
  };

  if (!values.report) {
    const queue: Job[] = [];
    for (const kind of kinds)
      for (const gauge of run(kind))
        if (!(await kept(kind, gauge)))
          queue.push({ kind, gauge, path: pathOf(kind, gauge), key: keyOf(kind, gauge) });
    const failed: string[] = [];
    await pool(
      Array.from({ length: Math.min(lanes, queue.length) }, (_, i) => i),
      lanes,
      async () => {
        const worker = new Worker(new URL(import.meta.url), { workerData: { lab: values.lab } });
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
          const label = `${job.kind} ${job.gauge.id}`;
          if ("error" in reply) {
            failed.push(`${label}: ${reply.error}`);
            console.error(`${label}: ${reply.error}`);
            queue.length = 0;
            break;
          }
          console.error(`${label}: ${Math.round((Date.now() - started) / 1000)} s`);
        }
        await worker.terminate();
      },
    );
    if (failed.length) {
      console.error(`${failed.length} gauges failed; nothing written`);
      process.exit(1);
    }
    if (values.fit) process.exit(0);
  }

  // The gauges the 59 compounds improve by the residual spectra's bar, over 19 years.
  const spectra = JSON.parse(await readFile(SPECTRA_PATH, "utf8")) as {
    gain_bar: number;
    gauges: { id: string; windows: { years: number; gain?: number }[] }[];
  };
  const gains = new Set(
    spectra.gauges
      .filter((g) => (g.windows.find((w) => w.years === 19)?.gain ?? 0) >= spectra.gain_bar)
      .map((g) => g.id),
  );
  const rounded = (_: string, value: unknown) =>
    typeof value === "number" && !Number.isInteger(value) ? Number(value.toPrecision(5)) : value;
  // Every gauge's kept results of a kind; with `--only`, a report whose other kind isn't there yet is left for a later run.
  const all = async <T>(kind: Kind, of: readonly LabGauge[] = core): Promise<T[] | undefined> => {
    const results: T[] = [];
    for (const gauge of of) {
      const r = await kept<T>(kind, gauge);
      if (!r) {
        if (values.only && values.only !== kind) return undefined;
        throw new Error(
          `${gauge.id} has no ${kind} results for this basis and code; run without --report`,
        );
      }
      results.push(r);
    }
    return results;
  };
  await mkdir("docs/results", { recursive: true });
  if (kinds.includes("names") || kinds.includes("cuts")) {
    const names = await all<GaugeRules>("names");
    const cuts = await all<GaugeCuts>("cuts");
    if (names && cuts) {
      const report = measureRules(lab.basis, core, gains, names, cuts, creditsOf(core));
      await put(JSON_PATH, JSON.stringify(report, rounded, 1) + "\n");
      await put(REPORT_PATH, renderRules(report));
      console.error(`wrote ${JSON_PATH} and ${REPORT_PATH}`);
    } else console.error(`${REPORT_PATH} waits for the other of names and cuts`);
  }
  if (kinds.includes("compare") || kinds.includes("robust")) {
    const results = await all<GaugeComparison>("compare");
    const robust = await all<RobustResult>("robust", run("robust"));
    if (results && robust) {
      const report = measureComparison(lab.basis, core, gains, results, robust, creditsOf(core));
      await put(COMPARISON_JSON, JSON.stringify(report, rounded, 1) + "\n");
      await put(COMPARISON_PATH, renderComparison(report));
      console.error(`wrote ${COMPARISON_JSON} and ${COMPARISON_PATH}`);
    } else console.error(`${COMPARISON_PATH} waits for the other of compare and robust`);
    // The added gauges, which the residual spectra don't class: these fits' own gain from the 59 does.
    const added = await all<GaugeComparison>("compare", wider);
    if (added) {
      const gaining = new Set(
        added.filter((g) => (compoundGain(g) ?? 0) >= GAIN_MM).map((g) => g.id),
      );
      const report = measureComparison(
        lab.basis,
        wider,
        gaining,
        added,
        [],
        creditsOf(wider),
        "lab",
      );
      await put(WIDER_JSON, JSON.stringify(report, rounded, 1) + "\n");
      await put(WIDER_PATH, renderComparison(report));
      console.error(`wrote ${WIDER_JSON} and ${WIDER_PATH}`);
    }
  }
  process.exit(0);
}

if (isMainThread) await main();
else work();
