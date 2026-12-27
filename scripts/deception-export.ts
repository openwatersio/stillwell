// Build a local Deception Pass candidate. Nothing leaves the machine.
import { pathToFileURL } from "node:url";
import { hash } from "node:crypto";
import { fitVersion } from "@slackwater/engine";
import { mkdtemp, readFile, writeFile, rename, realpath, lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { metadata } from "../src/sources/coops/index.ts";
import {
  readBack,
  checkDirectory,
  levelStores,
  temporaryRoot,
  writePilot,
} from "./deception-pass.ts";
import { screen, solve, split } from "./deception-fit.ts";

// Keep the comparison consumer's v1 "c" payload unchanged. Scope and warning
// travel with each file even if someone copies it without the index.
const local = {
  producer: "Stillwell",
  provider: metadata.attribution,
  station: "PUG1701",
  bin: 33,
  use: "local-comparison-only",
  releaseEligible: false,
  warning: "Experimental. Not for navigation. The record does not resolve S2 and L2 independently.",
} as const;

// Candidate bytes carry the intended audience. No review, grant or release
// decision is inherited from the local comparison.
const beta = {
  ...local,
  use: "private-beta-comparison",
  product: "private-beta/PUG1701/33/v1/",
  lowCurrentGuidance: false,
} as const;

const encode = (value: unknown) =>
  JSON.stringify(
    value,
    (_key, v) => {
      if (typeof v === "number" && !Number.isFinite(v)) throw Error("Non-finite model value");
      return v;
    },
    2,
  ) + "\n";

// The holdout hashes local refits. Only full-record candidates carry the beta label.
function fitContents(
  name: string,
  rows: number,
  digest: string,
  c: ReturnType<typeof solve>["constants"],
  scope: typeof local | typeof beta = local,
) {
  const id = "stillwell/PUG1701-bin33-" + name;
  const contents = encode({ ...scope, id, name, version: 1, rows, digest, c });
  return { id, contents };
}

async function prepare(directory: string) {
  const { rows, manifest, sampling } = await readBack(directory);
  const { selected, excluded } = screen(rows);
  const digest = hash("sha256", JSON.stringify(selected));
  if (
    selected.length !== 7435 ||
    digest !== "aee413f86dad0e020338f6396cda931330dbee2f95a32faf9bd08473ff8305df"
  )
    throw Error("Reconcile changed PUG1701 selection before fitting");
  const engine = JSON.parse(
    await readFile(new URL("../package.json", import.meta.resolve("@slackwater/engine")), "utf8"),
  );
  const files = new Map<string, string>();
  const models = (["month", "sidebands"] as const).map((name) => {
    const { constants: c, rms, resolutionWarnings } = solve(selected, name);
    const { id, contents } = fitContents(name, selected.length, digest, c, beta);
    const file = name + "-fit.json";
    files.set(file, contents);
    return { id, file, sha256: hash("sha256", contents), inSampleRmsKn: rms, resolutionWarnings };
  });
  files.set(
    "manifest.json",
    encode({
      ...beta,
      version: 1,
      models,
      input: {
        product: "currents",
        seriesSha256: manifest.seriesSha256,
        fileSha256: manifest.fileSha256,
        geometrySha256: hash(
          "sha256",
          JSON.stringify([
            manifest.survey.deployments.deployments[0],
            manifest.survey.bins.bins[32],
          ]),
        ),
        terms: manifest.terms,
        rights: metadata.license.id,
        processingVersion: 1,
        stableUtcInclusive: manifest.stableUtcInclusive,
        observed: rows.length,
        outsideStableWindow: rows.length - selected.length - excluded.length,
        sampleQc: manifest.sample_qc,
        excluded,
        selected: selected.length,
        selectedSha256: digest,
        selectedUtcInclusive: [selected[0], selected.at(-1)!].map((v) =>
          new Date(v.t).toISOString(),
        ),
      },
      solver: {
        package: "@slackwater/engine",
        version: engine.version,
        fitVersion,
        nodal: "exact",
        nodeCorrections: "iho",
        speed: "knots",
        phase: "degrees UTC",
        bearing: "degrees true toward",
        minor: "90 degrees clockwise from major",
      },
      blockers: [
        "Unconfirmed averaging support and clock",
        "Observation depth 5.36 m vs prediction label 5.5 m",
        "No independent deployment validation",
        "Unresolved S2/L2",
      ],
    }),
  );
  return { files, selected, sampling };
}

// The export itself uses the whole record. Refit both strategies before the
// holdout boundary. Preserve the forecast schedule through observation gaps.
export function holdout(selected: ReturnType<typeof screen>["selected"]) {
  const training = selected.filter((v) => v.t < split);
  const trainingSha256 = hash("sha256", JSON.stringify(training));
  const test = selected.filter((v) => v.t >= split);
  if (!test.length) throw Error("Missing held-out measurements");
  const models = (["month", "sidebands"] as const).map((name) => {
    const model = solve(training, name);
    const grid = model.predict(split, test.at(-1)!.t + 360000);
    const index = new Map(grid.map((v) => [v.t, v]));
    const vectors = test.map(({ t }) => {
      const v = index.get(t);
      if (!v) throw Error("Missing prediction at " + new Date(t).toISOString());
      return [v.e, v.n];
    });
    const scheduled = grid
      .filter(({ t }) => t <= test.at(-1)!.t && (t - split) % 360000 === 0)
      .map(({ e, n }) => [e, n]);
    const { contents } = fitContents(name, training.length, trainingSha256, model.constants);
    return {
      name,
      refitSha256: hash("sha256", contents),
      vectors,
      scheduled,
      resolutionWarnings: model.resolutionWarnings,
    };
  });
  return {
    trainingSha256,
    testSha256: hash("sha256", JSON.stringify(test)),
    trainingRows: training.length,
    trainingLast: training.at(-1)!.t,
    split,
    test,
    models,
  };
}

// Recompute from the pinned archive when verifying a previously exported
// directory. Never accept an output file path supplied by its own manifest.
export async function verifyExport(directory: string, expected: Map<string, string>) {
  directory = await realpath(directory);
  checkDirectory(directory, levelStores());
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length !== expected.size || entries.some((e) => !e.isFile() || !expected.has(e.name)))
    throw Error("Unexpected comparison directory contents");
  // Diagnose a different engine before a change in the coefficients it computes.
  for (const file of [...expected.keys()].sort()) {
    const contents = expected.get(file)!;
    if ((await lstat(join(directory, file))).size > 1024 * 1024)
      throw Error("Oversized comparison file");
    const actual = await readFile(join(directory, file), "utf8");
    if (actual === contents) continue;
    if (
      file === "manifest.json" &&
      JSON.parse(actual)?.solver?.version !== JSON.parse(contents).solver.version
    )
      throw Error("Engine version differs. Verify with the original lockfile.");
    throw Error("Changed comparison file: " + file);
  }
}

async function stage(files: Map<string, string>) {
  return writePilot(
    await temporaryRoot(levelStores()),
    "stillwell-beta-candidate-",
    async (root) => {
      const stage = await mkdtemp(join(root, ".stage-"));
      for (const [name, contents] of files)
        await writeFile(join(stage, name), contents, { flag: "wx" });
      await verifyExport(stage, files);
      const directory = join(root, "v1");
      await rename(stage, directory);
      return directory;
    },
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The offline reader must not install DuckDB's S3 extension.
  delete process.env.S3_ENDPOINT;
  const [input, command, directory] = process.argv.slice(2);
  const create = command === "--beta-candidate" && process.argv.length === 4;
  const inspect =
    ["--verify", "--holdout"].includes(command) && directory && process.argv.length === 5;
  if (!input || !(create || inspect))
    throw Error(
      "Expected observation directory followed by --beta-candidate or --verify/--holdout <model directory>",
    );
  const { files, selected, sampling } = await prepare(input);
  const manifest = files.get("manifest.json")!;
  console.error(
    "Experimental Stillwell comparison derived from NOAA observations. Not an official NOAA prediction. P1 and K2 are omitted. Seasonal accuracy is untested. Not for navigation.",
  );
  if (create) {
    console.log(
      JSON.stringify({
        directory: await stage(files),
        product: beta.product,
        use: beta.use,
        revision: hash("sha256", manifest),
        releaseEligible: false,
        blockers: JSON.parse(manifest).blockers,
      }),
    );
  } else {
    await verifyExport(directory, files);
    if (command === "--holdout") {
      process.stdout.write(
        encode({
          manifestSha256: hash("sha256", manifest),
          manifest: JSON.parse(manifest),
          sampling,
          ...holdout(selected),
        }),
      );
    } else console.log("Verified private comparison candidate against this archive and engine");
  }
}
