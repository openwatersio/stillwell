import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { citations, citedIn } from "../src/citations.ts";
import {
  covers,
  draft,
  errataOf,
  flaggedSpan,
  idsOf,
  OUT_OF_SPAN,
  parseErrata,
  parseQuestions,
  published,
  publishedMembers,
  readErrata,
  resolved,
  sendable,
  spans,
  withErrata,
  type Erratum,
  StoreReadError,
  type StoreReader,
  utcDay,
} from "../src/errata.ts";
import { Flag, Unjudged, type Observation, type Source, type Station } from "../src/schema.ts";
import {
  errata,
  errataFiles,
  errataProblems,
  questions,
  sources,
  withinSpan,
} from "../src/sources/index.ts";
import { released } from "../src/migrations/20261203-narrow-errata-times.ts";
import { verifyArchive } from "../src/sources/pegelonline/archive-corrections.ts";
import { qcFlags } from "../src/sources/pegelonline/errata-checks.ts";
import { readPublishedErrata, writeRows } from "../src/store/parquet.ts";
import { matchOf, relaysOffset } from "../src/matches.ts";
import type { SpanFile } from "../src/span.ts";

const entry = (fields: Record<string, unknown> = {}) => ({
  id: "uhslc-hong-kong-hour-early",
  stations: ["uhslc/329", "uhslc/329a"],
  since: "2020-01-01",
  until: "2021-01-01",
  handling: "corrected",
  error: "UHSLC's Hong Kong heights are an hour early.",
  response: "Shifted an hour later.",
  ...fields,
});
const file = (entries: object[], retired: string[] = []) => ({ errata: entries, retired });
const DAY = (d: string) => Date.parse(`${d}T00:00:00Z`);

describe("errata files", () => {
  it("verifies the Rechtenfleth WSV archive timestamps and levels", () => {
    const fixture = new URL("fixtures/pegelonline-rechtenfleth-archive.csv", import.meta.url);
    const rows = readFileSync(fixture, "utf8")
      .trimEnd()
      .split("\n")
      .slice(1)
      .map((line): Observation => {
        const [time, cm] = line.split(",");
        return { time: Date.parse(time!), level: Number(cm) / 100, flag: Flag.preliminary };
      });
    assert.equal(rows.length, 210);
    verifyArchive("4970030", rows);
    rows[0]!.level += 0.0001;
    assert.throws(() => verifyArchive("4970030", rows), /differs from the checked WSV archive/);
  });

  it("keeps the Eichhorst archive levels and requires suspect flags only during the REST gap", async () => {
    const erratum = errata.find((e) => e.id === "pegelonline-eichhorst-zero")!;
    const station = (id: string) => ({ id, source_id: id.split("/")[1]! }) as Station;
    const rows = (level: number): Observation[] =>
      Array.from({ length: 11 }, (_, i) => ({
        time: Date.parse("2026-11-10T03:00Z") + i * 900_000,
        level,
        flag: Flag.preliminary,
        source_flag: Flag.preliminary,
        epoch: 1,
      }));
    const store = (wrong?: [number, Flag]) =>
      ({
        levels: async (id: string) => {
          const raw = rows(id === "pegelonline/693320" ? 3.89 : 1.07);
          const source = withErrata(
            { ...sources.pegelonline!, observations: async () => raw, suspect: undefined },
            [erratum],
          );
          const observations = await source.observations!(station(id), new Date(0), new Date(0));
          if (wrong) observations[wrong[0]]!.flag = wrong[1];
          return observations;
        },
      }) as unknown as StoreReader;
    await erratum.check!(store(), erratum);
    await assert.rejects(erratum.check!(store([2, Flag.preliminary]), erratum), /expected flags/);
    await assert.rejects(erratum.check!(store([9, Flag.suspect]), erratum), /expected flags/);
  });

  it("are every source's that has one, each for a registered source", () => {
    const dir = fileURLToPath(new URL("../src/sources", import.meta.url));
    const onDisk = readdirSync(dir).filter((d) => existsSync(join(dir, d, "errata.ts")));
    // An errata.json left beside it would be read by nothing.
    assert.deepEqual(
      readdirSync(dir).filter((d) => existsSync(join(dir, d, "errata.json"))),
      [],
    );
    assert.deepEqual(Object.keys(errataFiles).sort(), onDisk.sort());
    for (const source of onDisk) assert.ok(sources[source], `${source} isn't registered`);
    assert.deepEqual(errataProblems, []);
    assert.deepEqual(
      errata.filter((e) => !e.check).map((e) => e.id),
      [],
      "every erratum has a check",
    );
  });

  it("leave out an ID used twice or retired anywhere, and a file that doesn't parse", () => {
    const one = file([entry()]);
    assert.deepEqual(readErrata({ uhslc: one }).problems, []);
    const twice = readErrata({ uhslc: file([entry(), entry()]) });
    assert.equal(twice.errata.length, 1);
    assert.match(twice.problems.join(), /twice/);
    const retired = readErrata({ uhslc: one, gesla: file([], ["uhslc-hong-kong-hour-early"]) });
    assert.deepEqual(retired.errata, []);
    assert.match(retired.problems.join(), /retired/);
    // A bad file costs only its own source's errata.
    const bad = readErrata({ uhslc: one, gesla: file([entry({ id: "uhslc-x" })]) });
    assert.equal(bad.errata.length, 1);
    assert.equal(bad.problems.length, 1);
  });

  it("back every split with an erratum of the station's source", () => {
    for (const [name, source] of Object.entries(sources))
      for (const [station, splits] of Object.entries(source.overrides?.splits ?? {}))
        for (const split of splits) {
          const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(split.since);
          // `from` moves an epoch to an earlier day; the end before it keeps the day's allowance.
          assert.ok(!instant || !split.from, `${station} gives from with an instant`);
          // Date rolls 2026-02-30 over to March, and hour 24 into the next day, so each must come back the same.
          if (instant)
            assert.equal(
              new Date(split.since).toISOString().replace(".000Z", "Z"),
              split.since,
              station,
            );
          for (const day of [
            instant ? split.since.slice(0, 10) : split.since,
            ...(split.from ? [split.from] : []),
          ])
            assert.ok(
              /^\d{4}-\d{2}-\d{2}$/.test(day) &&
                new Date(`${day}T00:00:00Z`).toISOString().startsWith(day),
              `${station} ${day} isn't a day`,
            );
          if (split.from)
            assert.ok(split.from > split.since, `${station} from ${split.from} isn't after since`);
          // A split stays once its erratum is retired, since its epochs do.
          const { errata: own, retired } = parseErrata(name, errataFiles[name]);
          const ids = [
            ...own.filter((e) => e.stations?.includes(station)).map((e) => e.id),
            ...retired,
          ];
          assert.ok(
            ids.some((id) => split.note.includes(`\`${id}\``)),
            `${station} ${split.since} cites no erratum of ${name}`,
          );
        }
  });

  it("list withdrawn days only for a split station, as real days in order and in the past", () => {
    for (const [name, source] of Object.entries(sources))
      for (const [station, spans] of Object.entries(source.overrides?.withdrawn ?? {})) {
        assert.ok(station.startsWith(`${name}/`), `${station} isn't a ${name} station`);
        assert.ok(source.overrides?.splits?.[station], `${station} has no split`);
        // Readers stop serving the days, so an erratum of the station has to say why.
        assert.ok(
          parseErrata(name, errataFiles[name]).errata.some((e) => e.stations?.includes(station)),
          `${station} has no erratum`,
        );
        for (const [from, to] of spans) {
          assert.ok(utcDay(from) < utcDay(to), `${station} ${from} isn't before ${to}`);
          assert.ok(utcDay(to) <= Date.now(), `${station} ${to} is ahead`);
        }
      }
  });

  it("restart only the source's own stations, with a datum and a note", () => {
    for (const [name, source] of Object.entries(sources))
      for (const [station, restart] of Object.entries(source.overrides?.restarts ?? {})) {
        assert.ok(station.startsWith(`${name}/`), `${station} isn't a ${name} station`);
        assert.ok(restart.datum && restart.note, `${station} needs a datum and a note`);
      }
  });

  it("hold every erratum ID the code cites", () => {
    const ids = new Set(errata.map((e) => e.id));
    const stray = [...citedIn(fileURLToPath(new URL("../src", import.meta.url)))].filter(
      ([id]) => !ids.has(id),
    );
    assert.deepEqual(stray, []);
  });
});

describe("parseErrata", () => {
  it("reads an entry, with optional fields null", () => {
    assert.deepEqual(parseErrata("uhslc", file([entry()])).errata, [
      {
        id: "uhslc-hong-kong-hour-early",
        source: "uhslc",
        stations: ["uhslc/329", "uhslc/329a"],
        since: "2020-01-01",
        until: "2021-01-01",
        error: "UHSLC's Hong Kong heights are an hour early.",
        handling: "corrected",
        response: "Shifted an hour later.",
        evidence: null,
        reported: null,
        report: null,
      },
    ]);
  });

  it("reads runs of days, with since and until at their ends", () => {
    const days = [
      ["2020-01-01", "2020-01-03"],
      ["2020-02-10", "2020-02-11"],
    ];
    const [e] = parseErrata(
      "uhslc",
      file([entry({ handling: "flagged", since: undefined, until: undefined, days })]),
    ).errata;
    assert.deepEqual([e!.since, e!.until, e!.days], ["2020-01-01", "2020-02-11", days]);
    // Only the runs are flagged, not what's between them.
    const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
    assert.deepEqual(spans({ id: "uhslc/329" }, [e!]), [
      [at("2020-01-01"), at("2020-01-03")],
      [at("2020-02-10"), at("2020-02-11")],
    ]);
  });

  it("refuses runs of days that are out of order, touching, empty, or beside a span", () => {
    const refused = (days: unknown, fields: Record<string, unknown> = {}) =>
      assert.throws(() =>
        parseErrata(
          "uhslc",
          file([entry({ since: undefined, until: undefined, days, ...fields })]),
        ),
      );
    refused([]);
    refused([["2020-01-01"]]);
    refused([["2020-01-01", "2020-01-01"]]);
    refused([["2020-01-01", "2020-02-30"]]);
    refused([
      ["2020-01-01", "2020-01-03"],
      ["2020-01-03", "2020-01-04"],
    ]);
    refused([
      ["2020-02-01", "2020-02-03"],
      ["2020-01-01", "2020-01-03"],
    ]);
    refused([["2020-01-01", "2020-01-03"]], { since: "2020-01-01" });
  });

  it("lists an entry's runs of days in the report to the agency", () => {
    const days = [
      ["2020-01-01", "2020-01-02"],
      ["2020-02-10", "2020-02-13"],
    ];
    const { errata: own } = parseErrata(
      "uhslc",
      file([entry({ since: undefined, until: undefined, days })]),
    );
    const { text } = draft("uhslc", { name: "UHSLC", contact: {} }, own, []);
    assert.match(text!, /only on 2020-01-01, 2020-02-10 to 2020-02-12\./);
  });

  it("reads every station, and open ends", () => {
    const [e] = parseErrata(
      "uhslc",
      file([entry({ stations: "every station", since: null, until: undefined })]),
    ).errata;
    assert.equal(e!.stations, null);
    assert.equal(e!.since, null);
    assert.equal(e!.until, null);
  });

  it("refuses what an erratum can't be", () => {
    const refused = (fields: Record<string, unknown>, retired: string[] = []) =>
      assert.throws(() => parseErrata("uhslc", file([entry(fields)], retired)));
    refused({ id: "gesla-hong-kong" });
    refused({ stations: ["gesla/329"] });
    refused({ stations: "all" });
    refused({ since: "2026-02-30" });
    refused({ since: "2021-01-01", until: "2020-01-01" });
    refused({ handling: "fixed" });
    refused({ error: "" });
    refused({ response: undefined });
    refused({ reported: "last week" });
    refused({}, ["uhslc-hong-kong-hour-early"]);
    // A misspelled until would leave the span open.
    refused({ unitl: "2021-01-01" });
    refused({ check: true });
    // `from` and `to` are real times on the span's first and last days, in order.
    refused({ from: "2020-01-01" });
    refused({ from: "2020-01-02T06:00Z" });
    refused({ from: "2020-01-01T24:00Z" });
    refused({ to: "2021-01-01T06:00Z" });
    refused({ since: null, from: "2020-01-01T06:00Z" });
    refused({ from: "2020-01-01T00:00Z" });
    refused({ to: "2020-12-31T00:00Z" });
    const narrowed = { from: "2020-01-01T06:00Z", to: "2020-12-31T14:00Z" };
    const told = { handling: "flagged", response: "Flagged from 06:00 to 14:00 UTC." };
    const [read] = parseErrata("uhslc", file([entry({ ...narrowed, ...told })])).errata;
    assert.deepEqual({ from: read!.from, to: read!.to }, narrowed);
    refused({ ...narrowed, ...told, handling: "kept" });
    refused({ ...narrowed, ...told, response: "Flagged from 06:00 UTC." });
    refused({ until: "2020-01-02", from: "2020-01-01T06:00Z", to: "2020-01-01T06:00Z" });
    assert.throws(() => parseErrata("uhslc", { errata: [] }));
  });

  it("refuses a copy of a source that isn't registered", () => {
    const { errata, problems } = readErrata(
      { uhslc: file([entry({ stations: ["uhslc/329", "gelsa/329"] })]) },
      ["uhslc", "gesla"],
    );
    assert.deepEqual(errata, []);
    assert.match(problems[0]!, /gelsa\/329/);
  });

  it("covers the source's own errata, those listing its copies, and those naming no station yet", () => {
    const [copied, empty] = parseErrata(
      "uhslc",
      file([
        entry({ stations: ["uhslc/329", "gesla/329"] }),
        entry({ id: "uhslc-none-listed", stations: [] }),
      ]),
    ).errata;
    assert.ok(covers(copied!, "uhslc") && covers(copied!, "gesla") && !covers(copied!, "cmems"));
    assert.ok(covers(empty!, "uhslc") && !covers(empty!, "gesla"));
  });

  it("reads another source's copy beside the source's own station", () => {
    const [e] = parseErrata(
      "uhslc",
      file([entry({ stations: ["uhslc/329", "gesla/hk-329"] })]),
    ).errata;
    assert.deepEqual(e!.stations, ["uhslc/329", "gesla/hk-329"]);
    assert.throws(() => parseErrata("uhslc", file([entry({ stations: ["gesla/hk-329"] })])));
    assert.throws(() => parseErrata("uhslc", file([entry({ stations: ["uhslc/329", "hk"] })])));
  });

  it("keeps an erratum's check, and leaves it out of what's published", () => {
    const check = async () => true;
    const parsed = parseErrata("uhslc", file([entry({ check })])).errata;
    assert.equal(parsed[0]!.check, check);
    assert.ok(!("check" in (published(parsed)[0] as object)));
  });
});

const question = (fields: Record<string, unknown> = {}) => ({
  id: "uhslc-hong-kong-datum",
  stations: ["uhslc/329"],
  question: "Which datum are Hong Kong's heights before 1986 on?",
  why: "A datum epoch would open in 1986 if the zero moved.",
  meanwhile: "The store keeps them on the station's datum.",
  ...fields,
});
const withQuestions = (questions: object[], entries: object[] = [], retired: string[] = []) => ({
  ...file(entries, retired),
  questions,
});

describe("questions", () => {
  it("are read beside the errata, with optional fields null", () => {
    assert.deepEqual(parseQuestions("uhslc", withQuestions([question()])), [
      {
        id: "uhslc-hong-kong-datum",
        source: "uhslc",
        stations: ["uhslc/329"],
        question: "Which datum are Hong Kong's heights before 1986 on?",
        why: "A datum epoch would open in 1986 if the zero moved.",
        meanwhile: "The store keeps them on the station's datum.",
        asked: null,
        answer: null,
      },
    ]);
    assert.deepEqual(parseQuestions("uhslc", file([entry()])), []);
    const [all] = parseQuestions(
      "uhslc",
      withQuestions([question({ stations: "every station", asked: "2026-11-01" })]),
    );
    assert.equal(all!.stations, null);
    assert.equal(all!.asked, "2026-11-01");
  });

  it("refuse what a question can't be", () => {
    const refused = (fields: Record<string, unknown>, retired: string[] = []) =>
      assert.throws(() => parseQuestions("uhslc", withQuestions([question(fields)], [], retired)));
    refused({ id: "gesla-hong-kong" });
    refused({ stations: "all" });
    refused({ stations: null });
    // A question goes to the source's own agency, about its own stations.
    refused({ stations: ["uhslc/329", "gesla/329"] });
    refused({ stations: ["uhslc/"] });
    // A whole station ID, so none can carry another source's onto the draft's next line.
    refused({ stations: ["uhslc/329\ngesla/329"] });
    refused({ stations: ["uhslc/.."] });
    refused({ stations: [] });
    refused({ stations: ["uhslc/329", "uhslc/329"] });
    refused({ question: "" });
    refused({ why: undefined });
    refused({ meanwhile: 3 });
    refused({ asked: "2026-02-30" });
    refused({ answr: "Chart datum." });
    refused({}, ["uhslc-hong-kong-datum"]);
    assert.throws(() => parseQuestions("uhslc", { ...file([]), questions: {} }));
    assert.throws(() => parseQuestions("uhslc", { ...file([]), questions: [null] }));
  });

  it("leave out an ID used twice, by a question or an erratum, or retired anywhere", () => {
    assert.deepEqual(readErrata({ uhslc: withQuestions([question()]) }).problems, []);
    const twice = readErrata({ uhslc: withQuestions([question(), question()]) });
    assert.equal(twice.questions.length, 1);
    assert.match(twice.problems.join(), /question ID uhslc-hong-kong-datum is used twice/);
    const erratum = readErrata({
      uhslc: withQuestions([question({ id: "uhslc-hong-kong-hour-early" })], [entry()]),
    });
    assert.equal(erratum.errata.length, 1);
    assert.deepEqual(erratum.questions, []);
    assert.match(erratum.problems.join(), /used twice/);
    const retired = readErrata({
      uhslc: withQuestions([question()]),
      gesla: file([], ["uhslc-hong-kong-datum"]),
    });
    assert.deepEqual(retired.questions, []);
    assert.match(retired.problems.join(), /question ID uhslc-hong-kong-datum is retired/);
    // A bad question costs only its file's questions: the errata beside it still flag their spans.
    const bad = readErrata({
      uhslc: withQuestions(
        [question(), question({ id: "uhslc-other", asked: "2026-02-30" })],
        [entry({ handling: "flagged" })],
      ),
    });
    assert.deepEqual(
      bad.errata.map((e) => e.id),
      ["uhslc-hong-kong-hour-early"],
    );
    assert.deepEqual(bad.questions, []);
    assert.equal(bad.problems.length, 1);
    // And a bad erratum costs only the errata.
    const badErratum = readErrata({
      uhslc: withQuestions([question()], [entry({ handling: "fixed" })]),
    });
    assert.deepEqual(badErratum.errata, []);
    assert.equal(badErratum.questions.length, 1);
  });
});

describe("an erratum given by a rule", () => {
  const rule = {
    where: "every marked gauge",
    test: (s: Record<string, unknown>) => (s.marked === undefined ? null : s.marked === true),
  };
  const ruled = () =>
    parseErrata("uhslc", file([entry({ stations: rule, handling: "kept" })])).errata;

  it("is read with no stations, and refused on a flagged entry or without its text", () => {
    const [e] = ruled();
    assert.deepEqual(e!.stations, []);
    assert.equal(e!.rule, rule);
    const refused = (stations: unknown, handling = "kept") =>
      assert.throws(() => parseErrata("uhslc", file([entry({ stations, handling })])));
    refused(rule, "flagged");
    refused({ ...rule, where: " " });
    refused({ where: rule.where });
  });

  it("takes the source's listed stations the rule marks, and a published one where the list doesn't say", () => {
    const listed = [
      { id: "uhslc/1", source: "uhslc", marked: true },
      { id: "uhslc/2", source: "uhslc", marked: false },
      { id: "uhslc/3", source: "uhslc" },
      { id: "uhslc/4", source: "uhslc" },
      // Another source's station isn't the rule's, whatever it holds.
      { id: "gesla/1", source: "gesla", marked: true },
    ];
    const earlier = new Map([
      ["uhslc/2", ["uhslc-hong-kong-hour-early"]],
      ["uhslc/3", ["uhslc-hong-kong-hour-early"]],
    ]);
    const [e] = resolved(ruled(), listed, earlier);
    assert.deepEqual(e!.stations, ["uhslc/1", "uhslc/3"]);
    assert.deepEqual(errataOf({ id: "uhslc/3", source: "uhslc" }, [e!]), [e!.id]);
    // An erratum with a list keeps it.
    const listedOne = parseErrata("uhslc", file([entry()])).errata;
    assert.equal(resolved(listedOne, listed)[0], listedOne[0]);
  });

  it("is judged at the stations stations.parquet lists it at", () => {
    const rows = [
      { id: "uhslc/2", errata: { items: ["uhslc-hong-kong-hour-early"] } },
      { id: "uhslc/1", errata: ["uhslc-hong-kong-hour-early", "other"] },
      { id: "uhslc/3", errata: [] },
    ];
    assert.deepEqual(publishedMembers(ruled(), rows)[0]!.stations, ["uhslc/1", "uhslc/2"]);
  });

  it("is drafted with the rule's words and published without it", () => {
    const own = ruled();
    const { text } = draft("uhslc", { name: "UHSLC", contact: {} }, own, []);
    assert.match(text!, /Stations: every marked gauge; values 2020-01-01/);
    const marked = [{ id: "uhslc/1", source: "uhslc", marked: true }];
    const [shown] = published(resolved(own, marked));
    assert.ok(!("rule" in (shown as object)));
    assert.deepEqual((shown as Erratum).stations, ["uhslc/1"]);
  });
});

describe("errata sent to a worker", () => {
  it("are every registered erratum without the functions a message can't carry", () => {
    // The registry gives a rule, whose test is a function, as well as checks.
    assert.ok(errata.some((e) => e.rule));
    const sent = sendable(errata);
    assert.deepEqual(structuredClone(sent), sent);
    assert.equal(sent.length, errata.length);
  });
});

describe("readPublishedErrata", () => {
  it("reads each station's errata, none from a file without the column, and none from no file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "stillwell-published-errata-"));
    const path = join(dir, "stations.parquet");
    assert.deepEqual(await readPublishedErrata(path), new Map());
    await writeRows(path, [{ id: "a/1" }], { id: "VARCHAR" }, "id");
    assert.deepEqual(await readPublishedErrata(path), new Map());
    await writeRows(
      path,
      [
        { id: "a/1", errata: ["x", "y"] },
        { id: "a/2", errata: [] },
      ],
      { id: "VARCHAR", errata: "VARCHAR[]" },
      "id",
    );
    assert.deepEqual(
      await readPublishedErrata(path),
      new Map([
        ["a/1", ["x", "y"]],
        ["a/2", []],
      ]),
    );
    rmSync(dir, { recursive: true, force: true });
  });
});

it("drafts the question about when instantaneous USGS readings began", () => {
  const { text } = draft("usgs", { name: "USGS", contact: {} }, errata, questions);
  assert.match(text ?? "", /### usgs-uncoded-point-series/);
  assert.match(
    text ?? "",
    /#### usgs-point-computation[\s\S]*when did those readings begin in UTC/,
  );
});

it("keeps uncoded USGS history suspect until the end of each affected series is verified", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 2) });
  const entry = errata.find((e) => e.id === "usgs-uncoded-point-series")!;
  const ids = ["usgs/01411175", "usgs/03291585", "usgs/07380125", "usgs/09429070", "usgs/02492200"];
  assert.deepEqual(entry.stations, ids);
  for (const id of ids)
    assert.deepEqual(spans({ id }, [entry]), [[Date.parse("1951-01-01"), Infinity]]);
  const reader = (flag: Flag, omit?: "year" | "source") =>
    ({
      levels: async (id: string, from: string) => {
        if (id === "usgs/02492200") return [];
        if (!from.endsWith("-01-01") || from < "2008-01-01" || from > "2027-01-01") return [];
        if (omit === "year" && id === ids[0] && from === "2008-01-01") return [];
        return Array(40000).fill({
          time: Date.parse(from),
          flag,
          source_flag: omit === "source" && from === "2027-01-01" ? undefined : Flag.good,
        });
      },
    }) as unknown as StoreReader;
  await entry.check!(reader(Flag.suspect), entry);
  await entry.check!(reader(Flag.suspect), { ...entry, stations: ["copy/03291585"] });
  await assert.rejects(
    entry.check!(reader(Flag.good), { ...entry, stations: ["copy/03291585"] }),
    /aren't suspect/,
  );
  const backfilled = reader(Flag.suspect);
  const levels = backfilled.levels;
  backfilled.levels = async (id, from, to) =>
    id === "usgs/02492200" && from === "1951-01-01"
      ? [
          {
            epoch: 1,
            time: Date.parse("1951-04-21T06:00Z"),
            level: 2.5024,
            flag: Flag.good,
            source_flag: Flag.good,
          },
        ]
      : levels(id, from, to);
  await assert.rejects(entry.check!(backfilled, entry), /02492200.*1951.*aren't suspect/);
  const cut = reader(Flag.suspect);
  const archived = cut.levels;
  cut.levels = async (id, from, to) =>
    from === "2026-12-12"
      ? [
          {
            epoch: 1,
            time: Date.parse("2026-12-12T12:00Z"),
            level: 1,
            flag: Flag.good,
            source_flag: Flag.good,
          },
        ]
      : archived(id, from, to);
  await entry.check!(cut, {
    ...entry,
    stations: ["usgs/03291585"],
    until: "2026-12-13",
    to: "2026-12-12T12:00Z",
  });
  await assert.rejects(entry.check!(reader(Flag.good), entry), /aren't suspect/);
  await assert.rejects(entry.check!(reader(Flag.suspect, "year"), entry), /01411175.*2008/);
  await assert.rejects(entry.check!(reader(Flag.suspect, "source"), entry), /2027.*source flag/);
});

describe("the USGS altitude errata's check", () => {
  const imprecise = errata.find((e) => e.id === "usgs-imprecise-altitudes")!;
  const unsurveyed = errata.find((e) => e.id === "usgs-unsurveyed-altitudes")!;
  const mallard = "usgs/381142122015801";
  const many = (n: number, first: string) => [
    first,
    ...Array.from({ length: n - 1 }, (_, i) => `usgs/s${i}`),
  ];
  const ids = many(51, "usgs/01173000");
  const offsets = (...keys: string[]) => ({ entries: keys.map((key) => ({ key, value: 1 })) });
  /**
   * `stations.parquet`'s rows as DuckDB gives them, listing `e` at `members`, and the USGS
   * list, marking `members` and not usgs/t; First Mallard Branch with its ground and levels.
   */
  const reader = (
    fields: {
      e?: Erratum;
      members?: string[];
      marks?: Record<string, unknown>;
      epoch?: string[];
      listWritten?: number;
      /** `stations.parquet`'s write times, one for each read, then 2. */
      times?: number[];
      ground?: number;
    } = {},
  ): StoreReader => {
    const e = fields.e ?? imprecise;
    const members = fields.members ?? ids;
    const why = e === imprecise ? "imprecise" : "unsurveyed";
    return {
      levels: async () => [{ time: 0, level: 8, flag: Flag.good, epoch: 1 }],
      station: async (id) =>
        id === mallard ? ({ id, ground_m: fields.ground ?? 1.8288 } as never) : null,
      rows: async () =>
        [...members, "usgs/t"].map((id, i) => ({
          id,
          errata: { items: id === "usgs/t" ? [] : [e.id] },
          datums: offsets(),
          epochs: {
            items: [{ entries: { datums: offsets(...(i === 1 ? (fields.epoch ?? []) : [])) } }],
          },
        })),
      list: async () => ({
        stations: [...members, "usgs/t"].map(
          (id) =>
            ({
              id,
              source: "usgs",
              altitude_unused:
                id in (fields.marks ?? {}) ? fields.marks![id] : id === "usgs/t" ? null : why,
            }) as never,
        ),
        written: fields.listWritten ?? 1,
      }),
      written: async () => fields.times?.shift() ?? 2,
      relaysOffset: async () => ({ rows: [], offsets: new Map() }),
      spanFiles: async () => null,
    };
  };
  // The entry as the registry has it, with no stations: the check takes them from the rows.
  const check = (store: StoreReader, e = imprecise) => e.check!(store, e);

  it("passes where stations.parquet lists the erratum at the stations the list marks", async () => {
    await check(reader());
    // A station whose list doesn't hold the fact keeps what was published.
    await check(reader({ marks: { "usgs/s0": undefined } }));
  });

  it("takes as few stations as its floor, and no fewer", async () => {
    await check(reader({ members: many(50, "usgs/01173000") }));
    await assert.rejects(
      check(reader({ members: many(49, "usgs/01173000") })),
      /at 49 stations, fewer than 50/,
    );
  });

  it("fails on a member with an offset on any epoch", async () => {
    await assert.rejects(check(reader({ epoch: ["NAVD88"] })), /usgs\/s0.*offsets in NAVD88/);
  });

  it("fails on a station the list marks and stations.parquet doesn't list, or the other way", async () => {
    await assert.rejects(
      check(reader({ marks: { "usgs/t": "imprecise" } })),
      /missing at 1 \(usgs\/t\)/,
    );
    await assert.rejects(
      check(reader({ marks: { "usgs/s0": null } })),
      /at 1 it doesn't mark \(usgs\/s0\)/,
    );
  });

  const unjudged = (store: StoreReader, e = imprecise) =>
    assert.rejects(check(store, e), (error) => {
      assert.ok(error instanceof StoreReadError);
      assert.match(error.message, /check again after the next publish/);
      return true;
    });

  it("can't judge the erratum against a list written after stations.parquet, or a file written while it's read", async () => {
    await unjudged(reader({ marks: { "usgs/t": "imprecise" }, listWritten: 3 }));
    await unjudged(reader({ times: [2, 4] }));
    // What it can judge still fails first.
    await assert.rejects(check(reader({ epoch: ["NAVD88"], listWritten: 3 })), /offsets in NAVD88/);
  });

  it("judges First Mallard Branch before the comparison it may not judge", async () => {
    const own = { e: unsurveyed, members: many(1000, mallard), listWritten: 3 };
    await assert.rejects(check(reader({ ...own, ground: 3 }), unsurveyed), /ground as 3, not 6 ft/);
    await unjudged(reader(own), unsurveyed);
  });

  it("says where stations.parquet lists the erratum at no station", async () => {
    await assert.rejects(check(reader({ members: [] })), /at no station: one given by a rule/);
  });
});

describe("the USACE relay erratum's check", () => {
  const relays = errata.find((e) => e.id === "usace-relay-clock-offsets")!;
  const HOUR = 3_600_000;
  const tide = (t: number) => Math.round(Math.sin(t / HOUR / 2) * 1000) / 1000;
  // Tendal and two more relays, each linked to its USGS gauge.
  const codes = ["MVK.Tendal", "MVK.R", "MVK.S"];
  const gauge = (code: string) => (code === "MVK.Tendal" ? "usgs/07369500" : `usgs/${code}`);
  /** `stations.parquet` listing the erratum at `members`, and `matches.parquet` with each relay's readings. */
  const reader = (
    fields: {
      members?: string[];
      /** Each relay's months measured, confirmed and on time. */
      read?: Record<string, [number, number, number]>;
      /** The reader's answer where it can't judge. */
      unread?: StoreReadError;
    } = {},
  ): StoreReader => {
    const members = fields.members ?? ["usace/MVK.Tendal", "usace/MVK.R"];
    const read = {
      "MVK.Tendal": [30, 24, 0],
      "MVK.R": [30, 12, 0],
      "MVK.S": [30, 0, 30],
      ...fields.read,
    } as Record<string, [number, number, number]>;
    const micros = (iso: string) => ({ micros: BigInt(Date.parse(iso)) * 1000n });
    const tables: Record<string, Record<string, unknown>[]> = {
      "stations.parquet": codes.flatMap((code) => [
        {
          id: `usace/${code}`,
          source: "usace",
          name: code,
          errata: { items: members.includes(`usace/${code}`) ? [relays.id] : [] },
          same_as: { items: [gauge(code)] },
          preferred: gauge(code),
        },
        {
          id: gauge(code),
          source: "usgs",
          name: code,
          errata: { items: [] },
          same_as: { items: [`usace/${code}`] },
          preferred: gauge(code),
        },
      ]),
      "matches.parquet": codes.map((code) => ({
        a: `usace/${code}`,
        b: gauge(code),
        since: micros("2024-01-01T00:00:00Z"),
        until: micros("2027-01-01T00:00:00Z"),
        months: 30,
        hours: 20000,
        rms_m: 0.02,
        lag_h: 0,
        lag_rms_m: 0.02,
        reading_months: read[code]![0],
        reading_confirmed: read[code]![1],
        reading_on_time: read[code]![2],
      })),
    };
    return {
      // Tendal's readings equal its gauge's an hour later.
      levels: async (id) =>
        Array.from({ length: 24 * 31 }, (_, h) => {
          const time = Date.parse("2026-10-01T00:00:00Z") + h * HOUR;
          return {
            time,
            level: tide(id === "usace/MVK.Tendal" ? time : time - HOUR),
            flag: Flag.good,
            epoch: 1,
          };
        }),
      station: async () => null,
      rows: async (path) => tables[path] ?? [],
      list: async () => null,
      written: async () => 1,
      spanFiles: async () => null,
      // As the store's reader finds them, from these rows and `matches.parquet`.
      relaysOffset: async () => {
        if (fields.unread) throw fields.unread;
        const rows = tables["stations.parquet"]!;
        const stations = rows.map(
          (r) => ({ ...r, same_as: idsOf(r.same_as) }) as unknown as Station,
        );
        return { rows, offsets: relaysOffset(stations, tables["matches.parquet"]!.map(matchOf)) };
      },
    };
  };
  const check = (store: StoreReader) => relays.check!(store, relays);

  it("passes where stations.parquet lists the erratum at the relays matches.parquet finds, and keeps the rest", async () => {
    await check(reader());
    // S, on time in every month measured, isn't one; a relay confirmed in too few months keeps what was published.
    await check(reader({ read: { "MVK.R": [30, 3, 0] } }));
    await check(reader({ members: ["usace/MVK.Tendal"], read: { "MVK.R": [30, 3, 0] } }));
    // A relay measured without a confirming month stays unless every month is on time.
    const all = ["usace/MVK.Tendal", "usace/MVK.R", "usace/MVK.S"];
    await check(reader({ members: all, read: { "MVK.S": [30, 0, 29] } }));
  });

  it("fails on a relay matches.parquet finds that stations.parquet doesn't list, or the other way", async () => {
    await assert.rejects(
      check(reader({ members: ["usace/MVK.Tendal"] })),
      /missing at 1 \(usace\/MVK.R\)/,
    );
    await assert.rejects(
      check(reader({ members: ["usace/MVK.Tendal", "usace/MVK.R", "usace/MVK.S"] })),
      /at 1 it doesn't give \(usace\/MVK.S\)/,
    );
    await assert.rejects(
      check(reader({ members: ["usace/MVK.R"] })),
      /doesn't list .* at usace\/MVK.Tendal/,
    );
  });

  it("can't judge the erratum where the reader can't, as when matches.parquet isn't the one publish read", async () => {
    const unread = new StoreReadError("matches.parquet isn't the file publish read");
    await assert.rejects(check(reader({ members: ["usace/MVK.Tendal"], unread })), (error) => {
      assert.ok(error instanceof StoreReadError);
      return true;
    });
  });
});

describe("the fill-value errata", () => {
  const fill = errata.find((e) => e.id === "usace-fill-values")!;
  const ALL: [number, number] = [-Infinity, Infinity];
  /** A station's 2025 file, counting `n` levels outside the span in March and none in other months, or not counted. */
  const files = (n: number | null): SpanFile[] => [
    {
      year: 2025,
      window: ALL,
      below_span: n === null ? null : Array.from({ length: 12 }, (_, m) => (m === 2 ? n : 0)),
      above_span: n === null ? null : Array.from({ length: 12 }, () => 0),
    },
  ];
  const example = "usace/MVK.Helena";
  // When the fake stations.parquet was written, after every file's year has ended.
  const PUBLISHED = Date.UTC(2026, 11, 6);

  it("are at the stations whose counts hold one, and the published ones the counts don't decide", () => {
    const listed = [
      { id: example, source: "usace", span_files: files(3) },
      { id: "usace/none", source: "usace", span_files: files(0) },
      { id: "usace/uncounted", source: "usace", span_files: files(null) },
      // No files given, as every reader but publish gives none.
      { id: "usace/unread", source: "usace" },
      { id: "usace/new", source: "usace", span_files: files(1) },
    ];
    const earlier = new Map(
      ["usace/none", "usace/uncounted", "usace/unread"].map((id) => [id, [fill.id]]),
    );
    const [e] = resolved([fill], listed, earlier);
    assert.deepEqual(e!.stations, [example, "usace/new", "usace/uncounted", "usace/unread"]);
  });

  const reader = (
    fields: {
      counts?: Record<string, number | null>;
      members?: string[];
      written?: number;
      published?: number;
      read?: string[];
    } = {},
  ): StoreReader => {
    const counts = { [example]: 3, "usace/a": 0, "usace/b": null, ...fields.counts };
    const members = new Set(fields.members ?? [example, "usace/b"]);
    return {
      levels: async (id) => {
        fields.read?.push(id);
        return id === example
          ? [{ time: Date.UTC(2025, 2, 1), level: 30_479, flag: Flag.bad, epoch: 1 }]
          : [];
      },
      station: async () => null,
      rows: async () => [],
      list: async () => null,
      written: async () => 2,
      relaysOffset: async () => ({ rows: [], offsets: new Map() }),
      spanFiles: async () => ({
        files: new Map(Object.entries(counts).map(([id, n]) => [id, files(n)])),
        errata: new Map(Object.keys(counts).map((id) => [id, members.has(id) ? [fill.id] : []])),
        written: fields.written ?? PUBLISHED - 1,
        published: fields.published ?? PUBLISHED,
      }),
    };
  };
  // The entry as the registry has it, with no stations: the check takes them from the one read.
  const check = (store: StoreReader) => fill.check!(store, fill);

  it("pass where stations.parquet lists them at the stations the counts decide, and those they don't", async () => {
    await check(reader());
  });

  it("fail where the counts take a station stations.parquet doesn't list, or the other way", async () => {
    await assert.rejects(check(reader({ counts: { "usace/a": 1 } })), /missing at 1 \(usace\/a\)/);
    await assert.rejects(
      check(reader({ members: [example, "usace/a", "usace/b"] })),
      /at 1 whose files count none \(usace\/a\)/,
    );
  });

  it("read the example only while it is a member, and pass with a line where there is none", async () => {
    const read: string[] = [];
    await check(reader({ read }));
    assert.deepEqual(read, [example]);
    // Helena left on counts of none: it isn't read, and the counts that took it out are compared.
    const left: string[] = [];
    await check(reader({ counts: { [example]: 0 }, members: ["usace/b"], read: left }));
    assert.deepEqual(left, []);
    // Every station left: the agency's fix, which the check passes.
    const logged: string[] = [];
    const log = console.log;
    console.log = (line: string) => logged.push(line);
    try {
      await check(reader({ counts: { [example]: 0, "usace/b": 0 }, members: [] }));
    } finally {
      console.log = log;
    }
    assert.match(logged.join("\n"), /usace-fill-values: stations.parquet lists it at no station/);
    // Listed nowhere while a station's counts take it: missing there, not retired.
    await assert.rejects(
      check(reader({ counts: { "usace/b": 0 }, members: [] })),
      /missing at 1 \(usace\/MVK.Helena\)/,
    );
  });

  it("judge the present year as the publish did, in the year it ran", async () => {
    // Published on New Year's Eve, 2025 not yet over: a's year of none decided nothing, so it was carried.
    const eve = Date.UTC(2025, 11, 31);
    const members = [example, "usace/a", "usace/b"];
    await check(reader({ members, published: eve, written: eve - 1 }));
    await assert.rejects(check(reader({ members })), /at 1 whose files count none \(usace\/a\)/);
  });

  it("judge counts written after stations.parquet where they agree, and can't where they don't", async () => {
    await check(reader({ written: PUBLISHED + 1 }));
    await assert.rejects(
      check(reader({ written: PUBLISHED + 1, counts: { "usace/a": 1 } })),
      (error) => {
        assert.ok(error instanceof StoreReadError);
        assert.match(error.message, /check again after the next publish/);
        return true;
      },
    );
  });

  it("lists the stations stations.parquet gives in the draft to the agency, after the rule's words", () => {
    const usace = { name: "USACE", contact: { email: "x@example.org" } };
    const own = errata.filter((e) => e.source === "usace" && e.id === fill.id);
    const text = draft(
      "usace",
      usace,
      publishedMembers(own, [
        { id: example, errata: { items: [fill.id] } },
        { id: "usace/b", errata: [fill.id] },
        { id: "usace/a", errata: [] },
      ]),
      [],
    ).text!;
    assert.match(
      text,
      new RegExp(`Stations: ${OUT_OF_SPAN.where}: ${example}, usace/b; values from 1982-01-01\\.`),
    );
  });
});

describe("draft", () => {
  const metadata = { name: "UHSLC", contact: { email: "sealevel@example.org" } };
  const read = (entries: object[], questions: object[]) => {
    const data = withQuestions(questions, entries);
    return draft(
      "uhslc",
      metadata,
      parseErrata("uhslc", data).errata,
      parseQuestions("uhslc", data),
    );
  };

  it("puts unasked questions after the unreported errata, with only the source's stations", () => {
    const { text, held } = read(
      [entry({ stations: ["uhslc/329", "gesla/hk-329"], evidence: "Against TICON." })],
      [question(), question({ id: "uhslc-whole", stations: "every station" })],
    );
    assert.deepEqual(held, []);
    assert.equal(
      text,
      [
        "## UHSLC\n\nTo: sealevel@example.org\n",
        "### uhslc-hong-kong-hour-early\n\nUHSLC's Hong Kong heights are an hour early.\n\nStations: uhslc/329; values 2020-01-01 to before 2021-01-01.\n\nAgainst TICON.\n\nWhat we do meanwhile: Shifted an hour later.\n",
        "### Questions\n",
        "#### uhslc-hong-kong-datum\n\nWhich datum are Hong Kong's heights before 1986 on?\n\nStations: uhslc/329.\n\nWhat the answer would change: A datum epoch would open in 1986 if the zero moved.\n\nWhat we do meanwhile: The store keeps them on the station's datum.\n",
        "#### uhslc-whole\n\nWhich datum are Hong Kong's heights before 1986 on?\n\nStations: the source as a whole.\n\nWhat the answer would change: A datum epoch would open in 1986 if the zero moved.\n\nWhat we do meanwhile: The store keeps them on the station's datum.\n",
      ].join("\n"),
    );
  });

  it("drafts a message for questions alone, and none with nothing to send", () => {
    const { text } = read([], [question()]);
    assert.match(text!, /^## UHSLC\n/);
    assert.match(text!, /### Questions/);
    assert.doesNotMatch(text!, /### uhslc-hong-kong-hour-early/);
    assert.equal(read([entry()], []).text!.includes("Questions"), false);
    assert.deepEqual(
      read([entry({ reported: "2026-01-01" })], [question({ asked: "2026-01-01" })]),
      { text: null, held: [] },
    );
  });

  it("holds back a question with an answer but no date asked, saying why", () => {
    const { text, held } = read(
      [entry({ report: "Waiting on the cross-check." })],
      [question({ answer: "Waiting on the next station refresh." })],
    );
    assert.equal(text, null);
    assert.deepEqual(held, [
      "uhslc-hong-kong-hour-early held: Waiting on the cross-check.",
      "uhslc-hong-kong-datum held: Waiting on the next station refresh.",
    ]);
  });

  it("leaves out another source's entries", () => {
    const data = withQuestions([question()], [entry()]);
    assert.deepEqual(
      draft("gesla", metadata, parseErrata("uhslc", data).errata, parseQuestions("uhslc", data)),
      {
        text: null,
        held: [],
      },
    );
  });
});

describe("spans", () => {
  const erratum = (fields: Partial<Erratum>): Erratum => ({
    ...(parseErrata("uhslc", file([entry()])).errata[0] as Erratum),
    handling: "flagged",
    ...fields,
  });

  it("are a flagged erratum's days at the stations it names", () => {
    assert.deepEqual(spans({ id: "uhslc/329" }, [erratum({})]), [
      [DAY("2020-01-01"), DAY("2021-01-01")],
    ]);
    assert.deepEqual(spans({ id: "uhslc/1" }, [erratum({})]), []);
    assert.deepEqual(spans({ id: "uhslc/329" }, [erratum({ since: null })]), [
      [-Infinity, DAY("2021-01-01")],
    ]);
  });

  it("start and end at the times that narrow the first and last days", () => {
    const narrowed = erratum({ from: "2020-01-01T11:24Z", to: "2020-12-31T14:00Z" });
    assert.deepEqual(spans({ id: "uhslc/329" }, [narrowed]), [
      [Date.parse("2020-01-01T11:24Z"), Date.parse("2020-12-31T14:00Z")],
    ]);
    assert.ok(!("from" in published([narrowed])[0]!) && !("to" in published([narrowed])[0]!));
  });

  it("leave an unflagged or unbounded erratum to the adapter", () => {
    assert.deepEqual(spans({ id: "uhslc/329" }, [erratum({ handling: "kept" })]), []);
    assert.deepEqual(spans({ id: "uhslc/329" }, [erratum({ since: null, until: null })]), []);
  });

  it("cover every station for one that names every station", () => {
    assert.deepEqual(spans({ id: "uhslc/1" }, [erratum({ stations: null })]), [
      [DAY("2020-01-01"), DAY("2021-01-01")],
    ]);
  });
});

describe("withErrata", () => {
  const rows: Observation[] = [
    { time: DAY("2019-12-31"), level: 1, flag: Flag.good },
    { time: DAY("2020-06-01"), level: 1, flag: Flag.preliminary },
    { time: DAY("2020-06-02"), level: 1, flag: Flag.bad },
    { time: DAY("2021-01-01"), level: 1, flag: Flag.good },
  ];
  const adapter = {
    metadata: { id: "uhslc" },
    observations: async () => rows,
    suspect: async () => [[1, 2]],
  } as unknown as Source;
  const flagged = parseErrata("uhslc", file([entry({ handling: "flagged" })])).errata;
  const station = { id: "uhslc/329" } as Station;

  it("flags fetched values in the span, keeping the source's flag", async () => {
    const got = await withErrata(adapter, flagged).observations!(station, new Date(0), new Date());
    assert.deepEqual(
      got.map((o) => [o.flag, o.source_flag]),
      [
        [Flag.good, undefined],
        [Flag.suspect, Flag.preliminary],
        [Flag.bad, Flag.bad],
        [Flag.good, undefined],
      ],
    );
  });

  it("leaves out every fetched level outside the span, recent or not", async () => {
    const rows = [
      { time: 1, level: 1, flag: Flag.good },
      { time: 2, level: 30479.695, flag: Flag.good },
      { time: 3, level: -2438.095, flag: Flag.bad },
      { time: 4, level: Number.NaN, flag: Flag.good },
      { time: 5, level: -1, flag: Flag.good },
    ];
    const fills = {
      metadata: { id: "usace" },
      observations: async () => rows,
      recent: async () =>
        new Map<string, Observation[] | Error>([
          ["usace/x", rows],
          ["usace/y", new Error("down")],
        ]),
    } as unknown as Source;
    const kept = withinSpan(fills);
    assert.deepEqual(
      (await kept.observations!(station, new Date(0), new Date())).map((o) => o.time),
      [1, 5],
    );
    const recent = await kept.recent!([station], new Date(0), new Date());
    assert.deepEqual(
      (recent.get("usace/x") as Observation[]).map((o) => o.time),
      [1, 5],
    );
    assert.ok(recent.get("usace/y") instanceof Error);
  });

  it("adds the span to the adapter's own", async () => {
    assert.deepEqual(await withErrata(adapter, flagged).suspect!(station, async function* () {}), [
      [1, 2],
      [DAY("2020-01-01"), DAY("2021-01-01")],
    ]);
  });

  it("shows the adapter's rule the values in the span as already suspect", async () => {
    let seen: Observation[] = [];
    const judging = {
      ...adapter,
      suspect: async (_s: Station, record: () => AsyncIterable<Observation[]>) => {
        for await (const batch of record()) seen = seen.concat(batch);
        return [];
      },
    } as unknown as Source;
    await withErrata(judging, flagged).suspect!(station, async function* () {
      yield rows;
    });
    assert.deepEqual(
      seen.map((o) => [o.time, o.flag, o.source_flag]),
      [
        [rows[0]!.time, Flag.good, undefined],
        [rows[1]!.time, Flag.suspect, Flag.suspect],
        [rows[2]!.time, Flag.bad, Flag.bad],
        [rows[3]!.time, Flag.good, undefined],
      ],
    );
    // The record the caller holds isn't changed.
    assert.equal(rows[1]!.flag, Flag.preliminary);
  });

  it("keeps the span when the adapter can't judge the record, and passes other errors on", async () => {
    const refusing = {
      ...adapter,
      suspect: async () => {
        throw new Unjudged("part of the record");
      },
    } as unknown as Source;
    await assert.rejects(
      withErrata(refusing, flagged).suspect!(station, async function* () {}),
      (error: unknown) =>
        error instanceof Unjudged &&
        error.message === "part of the record" &&
        JSON.stringify(error.spans) === JSON.stringify([[DAY("2020-01-01"), DAY("2021-01-01")]]),
    );
    const broken = {
      ...adapter,
      suspect: async () => {
        throw new Error("unreadable");
      },
    } as unknown as Source;
    await assert.rejects(
      withErrata(broken, flagged).suspect!(station, async function* () {}),
      (error: unknown) => !(error instanceof Unjudged) && /unreadable/.test(String(error)),
    );
  });

  it("flags values a sweep of every station fetches", async () => {
    const sweeping = {
      ...adapter,
      recent: async () =>
        new Map<string, Observation[] | Error>([
          ["uhslc/329", rows],
          ["uhslc/1", new Error("down")],
        ]),
    } as unknown as Source;
    const got = await withErrata(sweeping, flagged).recent!([station], new Date(0), new Date());
    assert.deepEqual(
      (got.get("uhslc/329") as Observation[]).map((o) => o.flag),
      [Flag.good, Flag.suspect, Flag.bad, Flag.good],
    );
    assert.ok(got.get("uhslc/1") instanceof Error);
  });

  it("flags a copy another source's erratum lists", async () => {
    const copied = parseErrata(
      "uhslc",
      file([entry({ handling: "flagged", stations: ["uhslc/329", "gesla/hk-329"] })]),
    ).errata;
    const gesla = { ...adapter, metadata: { id: "gesla" } } as unknown as Source;
    const got = await withErrata(gesla, copied).observations!(
      { id: "gesla/hk-329" } as Station,
      new Date(0),
      new Date(),
    );
    assert.deepEqual(
      got.map((o) => o.flag),
      [Flag.good, Flag.suspect, Flag.bad, Flag.good],
    );
    assert.equal(
      withErrata({ ...gesla, metadata: { id: "cmems" } } as Source, copied).suspect,
      gesla.suspect,
    );
  });

  it("leaves a source with nothing flagged as it is", () => {
    assert.equal(withErrata(adapter, parseErrata("uhslc", file([entry()])).errata), adapter);
  });
});

describe("published", () => {
  it("links each erratum to its file", () => {
    const [row] = published(parseErrata("uhslc", file([entry()])).errata) as { url: string }[];
    assert.equal(
      row!.url,
      "https://github.com/openwatersio/stillwell/blob/main/src/sources/uhslc/errata.ts",
    );
  });

  it("names a station's errata, including those for every station", () => {
    const errata = parseErrata(
      "uhslc",
      file([entry(), entry({ id: "uhslc-all", stations: "every station" })]),
    ).errata;
    assert.deepEqual(errataOf({ id: "uhslc/329", source: "uhslc" }, errata), [
      "uhslc-hong-kong-hour-early",
      "uhslc-all",
    ]);
    assert.deepEqual(errataOf({ id: "uhslc/1", source: "uhslc" }, errata), ["uhslc-all"]);
    assert.deepEqual(errataOf({ id: "gesla/329", source: "gesla" }, errata), []);
    const copied = parseErrata(
      "uhslc",
      file([entry({ stations: ["uhslc/329", "gesla/329"] })]),
    ).errata;
    assert.deepEqual(errataOf({ id: "gesla/329", source: "gesla" }, copied), [
      "uhslc-hong-kong-hour-early",
    ]);
  });

  it("finds citations in prose", () => {
    assert.deepEqual(citations("see erratum `a-b` and Erratum\n`c-d`"), ["a-b", "c-d"]);
  });
});

describe("flaggedSpan", () => {
  // Every level suspect over a good source flag, on every day read, as a record whose rule flags the days around the span.
  const flagged = (flag: number) =>
    ({
      levels: async (_id: string, since: string) => [
        { time: DAY(since), level: 1, flag, source_flag: Flag.good, epoch: 1 },
      ],
    }) as unknown as StoreReader;
  const e = { id: "x", stations: ["a/b"], since: "2020-01-01", until: "2020-01-10" };

  it("judges only the runs of days, reading each year once", async () => {
    const days: [string, string][] = [
      ["2020-01-01", "2020-01-03"],
      ["2020-02-01", "2020-02-02"],
    ];
    const entry = { ...e, until: "2020-02-02", days };
    // Good between the runs and either side of them; `flag` is what the second run holds.
    const asked: string[] = [];
    const reader = (flag: number) =>
      ({
        levels: async (_id: string, since: string, until: string) => {
          asked.push(since);
          return ["2019-12-31", "2020-01-01", "2020-01-20", "2020-02-01", "2020-02-02"]
            .filter((d) => d >= since && d < until)
            .map((d) => ({
              time: DAY(d),
              level: 1,
              flag: d === "2020-01-01" ? Flag.suspect : d === "2020-02-01" ? flag : Flag.good,
              source_flag: Flag.good,
              epoch: 1,
            }));
        },
      }) as unknown as StoreReader;
    await flaggedSpan(reader(Flag.suspect), entry);
    assert.deepEqual(asked, ["2020-01-01", "2019-12-31", "2020-02-02"]);
    await assert.rejects(flaggedSpan(reader(Flag.good), entry), /1 of a\/b's 2 levels/);
  });

  it("judges a narrowed first and last day from their times", async () => {
    const reader = {
      levels: async (_id: string, since: string) => {
        if (since !== "2020-01-01") return [];
        // Good before 06:00 on the first day, suspect from then.
        return [0, 6, 7, 12].map((h) => ({
          time: DAY(since) + h * 3_600_000,
          level: 1,
          flag: h ? Flag.suspect : Flag.good,
          source_flag: Flag.good,
          epoch: 1,
        }));
      },
    } as unknown as StoreReader;
    await assert.rejects(flaggedSpan(reader, e), /1 of a\/b's 4 levels/);
    await flaggedSpan(reader, { ...e, from: "2020-01-01T06:00Z" });
    // The cut-off part of a narrowed day is judged like a day outside the span.
    await assert.rejects(
      flaggedSpan(reader, { ...e, from: "2020-01-01T08:00Z" }),
      /before the span's `from`, are suspect/,
    );
    await assert.rejects(
      flaggedSpan(reader, { ...e, until: "2020-01-02", to: "2020-01-01T06:00Z" }),
      /aren't suspect/,
    );
    // A last day narrowed to 07:00 leaves two of its three later values flagged.
    const day = { ...e, until: "2020-01-02" };
    await assert.rejects(
      flaggedSpan(reader, { ...day, from: "2020-01-01T06:00Z", to: "2020-01-01T07:00Z" }),
      /after the span's `to`, are suspect/,
    );
    await flaggedSpan(reader, { ...day, from: "2020-01-01T06:00Z", to: "2020-01-01T13:00Z" });
  });

  it("passes a released day only where at most one in ten sound values stay suspect", async () => {
    // Ten values before `from` on the first day, the first `stuck` of them still suspect.
    const reader = (stuck: number, count = 10) =>
      ({
        levels: async (_id: string, since: string) =>
          Array.from({ length: count }, (_, i) => ({
            time: DAY(since) + i * 60_000,
            level: 1,
            flag: i < stuck ? Flag.suspect : Flag.good,
            source_flag: Flag.good,
            epoch: 1,
          })),
      }) as unknown as StoreReader;
    const narrowed = { ...e, from: "2020-01-01T06:00Z" } as unknown as Erratum;
    await released(reader(1), narrowed);
    await assert.rejects(released(reader(2), narrowed), /2 of a\/b's 10 levels/);
    await assert.rejects(released(reader(0, 0), narrowed), /0 of a\/b's 0 levels/);
    // A value with no source flag counts neither way.
    const unknown = {
      levels: async (_id: string, since: string) => [
        { time: DAY(since), level: 1, flag: Flag.good, epoch: 1 },
      ],
    } as unknown as StoreReader;
    await assert.rejects(released(unknown, narrowed), /0 of a\/b's 0 levels/);
    // Past `to` on the last day, where these values all lie.
    const early = { ...e, until: "2020-01-02", to: "2020-01-01T00:01Z" } as unknown as Erratum;
    await assert.rejects(released(reader(10), early), /9 of a\/b's 9 levels/);
  });

  it("asks QC to flag a held level outside a narrowed span's times", async () => {
    const reader = {
      levels: async () => [
        { time: DAY("2020-01-01") + 3_600_000, level: -2.5, flag: Flag.good, epoch: 1 },
      ],
    } as unknown as StoreReader;
    await qcFlags(reader, e, -2.5);
    await assert.rejects(
      qcFlags(reader, { ...e, from: "2020-01-01T06:00Z" }, -2.5),
      /outside the span aren't flagged suspect/,
    );
  });

  it("fails on suspect levels the days either side of the span", async () => {
    await assert.rejects(flaggedSpan(flagged(Flag.suspect), e), /outside the span, are suspect/);
  });

  it("leaves the day the span ends unjudged when asked, and still judges the day before the span", async () => {
    // Suspect from the span's start through the day it ends, as a record whose rule flags what follows the span.
    const through = {
      levels: async (_id: string, since: string) => [
        {
          time: DAY(since),
          level: 1,
          flag: since >= "2020-01-01" ? Flag.suspect : Flag.good,
          source_flag: Flag.good,
          epoch: 1,
        },
      ],
    } as unknown as StoreReader;
    await assert.rejects(flaggedSpan(through, e), /levels on 2020-01-10, outside the span/);
    await flaggedSpan(through, e, ["a/b"], { untilDay: false });
    await assert.rejects(
      flaggedSpan(flagged(Flag.suspect), e, ["a/b"], { untilDay: false }),
      /levels on 2019-12-31, outside the span/,
    );
  });

  it("reads every year of a span with both ends", async () => {
    // A middle year's file lost its flags, away from the span's first, middle and last days.
    const lost = "2021-02-03";
    const reader = {
      levels: async (_id: string, since: string, until: string) =>
        ["2020-01-01", lost, "2024-12-31"]
          .filter((d) => d >= since && d < until)
          .map((d) => ({
            time: DAY(d),
            level: 1,
            flag: d === lost ? Flag.good : Flag.suspect,
            source_flag: Flag.good,
            epoch: 1,
          })),
    } as unknown as StoreReader;
    await assert.rejects(
      flaggedSpan(reader, { ...e, until: "2025-01-01" }),
      new RegExp(`from 2021-01-01 to 2022-01-01, the first on ${lost}`),
    );
  });

  it("reads every level of a span with no end, in each year through this one", async () => {
    const thisYear = new Date().getUTCFullYear();
    // One value a year later than the span's start lost its flag, away from any day sampled.
    for (const lost of [`2021-03-09`, `${thisYear}-01-01`]) {
      const reader = {
        levels: async (_id: string, since: string, until: string) =>
          [`2020-01-01`, lost]
            .filter((d) => d >= since && d < until)
            .map((d) => ({
              time: DAY(d),
              level: 1,
              flag: d === lost ? Flag.good : Flag.suspect,
              source_flag: Flag.good,
              epoch: 1,
            })),
      } as unknown as StoreReader;
      await assert.rejects(
        flaggedSpan(reader, { ...e, until: null }),
        new RegExp(`the first on ${lost}, aren't suspect`),
      );
    }
  });

  it("reads a span with no start even before the first inventoried year", async () => {
    const read: string[] = [];
    const reader = {
      rows: async (path: string) => {
        assert.equal(path, "a/inventory.parquet");
        return [
          { id: "a/other", year: 1990 },
          { id: "a/other", year: null },
          { id: "a/b", year: 2017 },
          { id: "a/b", year: 2019 },
        ];
      },
      levels: async (_id: string, since: string, until: string) => {
        read.push(`${since} ${until}`);
        // The day the span ends, read for spill, holds a good value.
        const flag = since < "2020-01-01" ? Flag.suspect : Flag.good;
        return [{ time: DAY(since), level: 1, flag, source_flag: Flag.good, epoch: 1 }];
      },
    } as unknown as StoreReader;
    await flaggedSpan(reader, { ...e, since: null, until: "2020-01-01" });
    assert.equal(read[0], "1700-01-01 1701-01-01");
    assert.deepEqual(read.slice(-4), [
      "2017-01-01 2018-01-01",
      "2018-01-01 2019-01-01",
      "2019-01-01 2020-01-01",
      "2020-01-01 2020-01-02",
    ]);
  });

  it("defers an open-start check when a pending year can hide an earlier unflagged file", async () => {
    const entry = errata.find((e) => e.id === "coops-brandywine-shoal-1998-datum")!;
    const id = "coops/8555889";
    const inventory = [
      { id, year: null },
      { id, year: 2000 },
    ];
    const reader = {
      rows: async () => inventory,
      levels: async (_station: string, since: string, until: string) =>
        ["1999-02-01", "2000-02-01"]
          .filter((d) => d >= since && d < until)
          .map((d) => ({
            time: DAY(d),
            level: 1,
            flag: d.startsWith("1999") ? Flag.good : Flag.suspect,
            epoch: 1,
          })),
    } as unknown as StoreReader;
    await assert.rejects(entry.check!(reader, entry), StoreReadError);
    // Reconciliation can clear the mark without discovering the earlier file.
    inventory.shift();
    await assert.rejects(entry.check!(reader, entry), /1999-02-01, aren't suspect/);
    inventory.length = 0;
    await assert.rejects(entry.check!(reader, entry), /1999-02-01, aren't suspect/);
  });

  it("leaves the day before the span unjudged when asked", async () => {
    // Suspect from before the span starts to its end.
    const before = {
      levels: async (_id: string, since: string) => [
        {
          time: DAY(since),
          level: 1,
          flag: since < "2020-01-10" ? Flag.suspect : Flag.good,
          source_flag: Flag.good,
          epoch: 1,
        },
      ],
    } as unknown as StoreReader;
    await flaggedSpan(before, e, ["a/b"], { sinceDay: false });
    await assert.rejects(flaggedSpan(before, e), /levels on 2019-12-31, outside the span/);
  });

  it("still requires the span itself to be suspect", async () => {
    await assert.rejects(
      flaggedSpan(flagged(Flag.good), e, ["a/b"], { untilDay: false }),
      /aren't suspect/,
    );
  });
});
