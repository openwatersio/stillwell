// The work-planning reports the Reports workflow publishes to the store each night, rendered for their pages.
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import markdownit from "markdown-it";
import { STORE, USER_AGENT } from "./paths";
import type { Heading } from "./readme";
import { slug } from "./readme-text";

const REPO = "https://github.com/openwatersio/stillwell/blob/main/";
// To preview a report change, STILLWELL_REPORTS names the directory its script wrote to, from the repository's root.
const LOCAL = process.env.STILLWELL_REPORTS;

/** Each report's name in its file names and path, with its title and the command that writes it. */
export const REPORTS: Record<string, { title: string; command: string }> = {
  "ticon-inventory": { title: "TICON inventory", command: "npm run ticon:inventory" },
  "gesla-coverage": { title: "GESLA coverage", command: "npm run gesla:coverage" },
};

type Published = { md: string; csv: string; written: Date };
const cache = new Map<string, Promise<Published | undefined>>();

/** The report from LOCAL, where both its files are, or from the store; undefined where neither has it. */
function load(name: string): Promise<Published | undefined> {
  if (!cache.has(name)) cache.set(name, LOCAL ? local(name) : published(name));
  return cache.get(name)!;
}

async function local(name: string): Promise<Published | undefined> {
  // Builds run in site/, so the repository's root is its parent.
  const file = (ext: string) => resolve(process.cwd(), "..", LOCAL!, `${name}.${ext}`);
  // Both, so a run that stopped between them shows neither.
  if (!existsSync(file("md")) || !existsSync(file("csv"))) return undefined;
  return {
    md: readFileSync(file("md"), "utf8"),
    csv: readFileSync(file("csv"), "utf8"),
    written: statSync(file("md")).mtime,
  };
}

/** The report as scripts/publish-reports.ts writes it to .state/reports/<name>.json. */
async function published(name: string): Promise<Published | undefined> {
  const url = `${STORE}/.state/reports/${name}.json`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const { md, csv, written } = (await res.json()) as Record<string, unknown>;
  const date = new Date(String(written));
  if (typeof md !== "string" || typeof csv !== "string" || isNaN(date.getTime()))
    throw new Error(`${url}: not a report as scripts/publish-reports.ts writes it`);
  return { md, csv, written: date };
}

/** The report's CSV, or undefined where it hasn't been published. */
export async function reportCsv(name: string): Promise<string | undefined> {
  return (await load(name))?.csv;
}

/**
 * The report's summary rendered without its title, with its headings for the table of contents and when it was
 * written, or undefined where it hasn't been published. A root-relative link goes to the file on GitHub.
 */
export async function report(
  name: string,
): Promise<{ html: string; headings: Heading[]; written: Date } | undefined> {
  const r = await load(name);
  if (!r) return undefined;
  // html: false escapes any raw HTML in the text.
  const md = markdownit({ html: false, linkify: true });
  const headings: Heading[] = [];
  const seen = new Map<string, number>();
  const link = md.renderer.rules.link_open;
  md.renderer.rules.link_open = (tokens, i, options, env, self) => {
    const href = tokens[i]!.attrGet("href");
    if (href?.startsWith("/") && !href.startsWith("//"))
      tokens[i]!.attrSet("href", REPO + href.slice(1));
    return link ? link(tokens, i, options, env, self) : self.renderToken(tokens, i, options);
  };
  md.renderer.rules.heading_open = (tokens, i, options, _env, self) => {
    const text = (tokens[i + 1]?.children ?? [])
      .filter((t) => t.type === "text" || t.type === "code_inline")
      .map((t) => t.content)
      .join("");
    // A repeated heading gets a number, as GitHub numbers them, so each id is unique.
    const base = slug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const anchor = n ? `${base}-${n}` : base;
    tokens[i]!.attrSet("id", anchor);
    headings.push({ depth: Number(tokens[i]!.tag.slice(1)), slug: anchor, text });
    return self.renderToken(tokens, i, options);
  };
  const text = r.md.replace(/^# .*\n/, "");
  return { html: md.render(text), headings, written: r.written };
}
