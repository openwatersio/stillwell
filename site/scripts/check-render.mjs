// Renders station pages from the built site in the Worker's runtime, through `astro preview`, since the build renders
// none: a station with predictions and no observations (BSH's), one with errata (every Marine Institute station has
// some), a station with harmonic constants, and an unknown id, which is a 404. Fails when a page's status or title differs. Run after `npm run build`.
import { execFileSync, spawnSync } from "node:child_process";

const PORT = Number(process.env.STILLWELL_CHECK_PORT ?? 4399);
const PAGES = [
  ["/sources/bsh/506P/", 200, "Cuxhaven"],
  ["/sources/smhi/2130/", 200, "Kungsvik", "Stillwell harmonic prediction"],
  ["/sources/marine-institute/aranmore-island-leabgarrow/", 200, "Aranmore"],
  ["/sources/bsh/no-such-station/", 404, "404"],
];

const astro = (...args) => execFileSync("npx", ["astro", "preview", ...args], { stdio: "inherit" });
// --background, since astro preview stays in the foreground unless it detects a coding agent.
astro("--background", "--port", String(PORT));
let failed = false;
try {
  const base = `http://localhost:${PORT}`;
  for (let i = 0; ; i++) {
    try {
      await fetch(base, { signal: AbortSignal.timeout(2000) });
      break;
    } catch (error) {
      if (i === 30) throw new Error(`astro preview didn't answer: ${error}`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  for (const [path, status, title, content] of PAGES) {
    let got;
    try {
      const response = await fetch(base + path, { signal: AbortSignal.timeout(60_000) });
      const html = await response.text();
      if (status === 200) {
        for (const text of [
          'id="data-status"',
          "Latest observation in the station catalog",
          "Refresh schedule",
          "Source review",
          "Source freshness and revision notes",
        ]) {
          if (!html.includes(text)) throw new Error(`Missing data status content: ${text}`);
        }
        if (path.includes("/bsh/") && !html.includes("does not list observed levels")) {
          throw new Error("Prediction-only station must not claim an observation timestamp");
        }
        if (
          path.includes("/marine-institute/") &&
          !/<details class="erratum" id="[^"]+">/.test(html)
        ) {
          throw new Error("Errata must have permalink targets");
        }
      }
      got =
        response.status === status &&
        html.includes(`<title>${title}`) &&
        (!content || html.includes(content))
          ? undefined
          : response.status;
    } catch (error) {
      got = String(error);
    }
    if (got !== undefined) {
      console.error(`${path} answered ${got}, expected ${status} with the title ${title}`);
      failed = true;
    } else {
      console.log(`${path}: ${status}`);
    }
  }
} catch (error) {
  console.error(String(error));
  failed = true;
} finally {
  if (failed) spawnSync("npx", ["astro", "preview", "logs"], { stdio: "inherit" });
  astro("stop");
}
if (failed) process.exit(1);
