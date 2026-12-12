import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { source as meds } from "../src/sources/meds/index.ts";
import { catalogueChanges, iwlsActivity } from "../src/sources/meds/status.ts";
import { contributorNotice, NOTICES } from "../src/sources/uhslc/notices.ts";

const archiveNotice = [
  "Information on this site is for personal and public non-commercial use only.",
  "Reproduction for commercial redistribution is prohibited without prior written permission.",
  "The use of data from this site for the creation of any products that may be used for navigation requires a licence.",
  'Please contact <a href="mailto:CHSInfo@dfo-mpo.gc.ca">CHSInfo@dfo-mpo.gc.ca</a> for information on licensing.',
].join(" ");

/** A download link for `csv`, giving its size in bytes as MEDS's links do. */
function linkTo(name: string, csv: string): string {
  return `download-telecharger.asp?File=example&amp;Name=${name}&amp;Size=${Buffer.byteLength(csv, "latin1")}`;
}

/** `csv` as MEDS sends it, in Latin-1, given as the base64 the adapter asks for. */
function file(csv: string, options: { base64?: boolean }): string {
  assert.equal(options.base64, true, "The adapter reads the CSV's bytes");
  return Buffer.from(csv, "latin1").toString("base64");
}

function downloadPage(link: string, notice = archiveNotice): string {
  return `<p><a href="${link}">Download</a></p>
<p>${notice}</p>`;
}

test("MEDS archive reads chart-datum UTC levels and preserves non-commercial terms", async () => {
  const csv = readFileSync(new URL("./fixtures/meds-victoria.csv", import.meta.url), "utf8");
  const adapter = meds;
  assert.ok(adapter?.observations);
  const station = (await adapter.stations()).find((item) => item.id === "meds/7120");
  assert.ok(station?.datum);
  assert.equal(station.id, "meds/7120");
  assert.equal(station.datum, "CD");
  assert.equal(station.commercial_use, false);
  assert.match(station.attribution, /Canadian Hydrographic Service/);
  setTransport(async (url, options) => {
    if (options.method === "POST") {
      const form = new URLSearchParams(String(options.body));
      assert.equal(form.get("time_zone"), "u");
      assert.equal(form.get("start_period"), "1909/02/17");
      assert.equal(form.get("end_period"), "1909/02/19");
      return downloadPage(linkTo("7120-18-FEB-1909_slev.csv", csv));
    }
    assert.equal(new URL(url).searchParams.get("Name"), "7120-18-FEB-1909_slev.csv");
    return file(csv, options);
  });
  assert.deepEqual(
    await adapter.observations(
      { ...station, datum: station.datum },
      new Date("1909-02-18T09:00:00Z"),
      new Date("1909-02-18T10:00:00Z"),
    ),
    [{ time: Date.parse("1909-02-18T09:00:00Z"), level: 1.25, flag: Flag.good }],
  );
  const igld = csv.replace("Datum,CD", "Datum,IGLD85");
  setTransport(async (_url, options) =>
    options.method === "POST"
      ? downloadPage(linkTo("7120-18-FEB-1909_slev.csv", igld))
      : file(igld, options),
  );
  await assert.rejects(
    adapter.observations(
      { ...station, datum: station.datum },
      new Date("1909-02-18T09:00:00Z"),
      new Date("1909-02-18T10:00:00Z"),
    ),
    /datum/i,
  );
});

test("UHSLC's Canadian MEDS contributor retains the original research-only terms", () => {
  const notice = NOTICES[contributorNotice(null, "Marine Environmental Data Service") ?? ""];
  assert.ok(notice);
  assert.equal(notice.commercial_use, false);
  assert.match(notice.credit ?? "", /Canadian Hydrographic Service/);
  assert.equal(contributorNotice("sanho", "Marine Environmental Data Service"), "sanho");
  assert.equal(contributorNotice(null, "University of Hawaii Sea Level Center"), null);
});

test("MEDS includes only verified gauges and keeps inventory gaps out of requests", async () => {
  const adapter = meds;
  const stations = await adapter.stations();
  const station = stations.find((item) => item.id === "meds/382");
  assert.ok(station?.datum);
  assert.equal(station.datum, "CD");
  assert.equal(station.status, "inactive");
  assert.equal(station.commercial_use, false);
  assert.deepEqual(station.same_as, ["gesla/abbotts_harbour-382-can-meds"]);
  assert.equal(
    stations.some((item) => item.id === "meds/7955"),
    false,
  );
  assert.equal(
    stations.some((item) => item.id === "meds/4029"),
    false,
  );

  setTransport(async () => assert.fail("An inventory gap must not request a download"));
  assert.deepEqual(
    await adapter.observations!(
      { ...station, datum: station.datum },
      new Date("1968-02-01Z"),
      new Date("1968-03-01Z"),
    ),
    [],
  );
});

test("MEDS preserves a half-hour UTC timestamp and the link to UHSLC at St. John's", async () => {
  const adapter = meds;
  const station = (await adapter.stations()).find((item) => item.id === "meds/905");
  assert.ok(station?.datum);
  assert.ok(station.same_as.includes("uhslc/276"));
  const body =
    "Station_Number,905\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n1935/08/02 19:30,1.25,";
  setTransport(async (url, options) => {
    if (options.method === "POST") {
      assert.equal(new URL(url).searchParams.get("region"), "ATL");
      return downloadPage(linkTo("905.csv", body));
    }
    return file(body, options);
  });
  assert.deepEqual(
    await adapter.observations!(
      { ...station, datum: station.datum },
      new Date("1935-08-02T19:00:00Z"),
      new Date("1935-08-02T20:00:00Z"),
    ),
    [{ time: Date.parse("1935-08-02T19:30:00Z"), level: 1.25, flag: Flag.good }],
  );
});

test("MEDS keeps an hour's first row on an erratum's days and refuses a repeat elsewhere", async () => {
  const adapter = meds;
  const station = (await adapter.stations()).find((item) => item.id === "meds/3765")!;
  const datum = station.datum;
  assert.ok(datum);
  const header = "Station_Number,3765\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n";
  const fetchWith = (rows: string, head = header) => {
    setTransport(async (_url, options) =>
      options.method === "POST"
        ? downloadPage(linkTo("3765.csv", head + rows))
        : file(head + rows, options),
    );
    return adapter.observations!(
      { ...station, datum },
      new Date("2019-08-23T05:00:00Z"),
      new Date("2019-08-23T08:00:00Z"),
    );
  };
  assert.deepEqual(
    await fetchWith(
      "2019/08/23 05:00,0.53,\n2019/08/23 06:00,0.57,\n2019/08/23 06:00,0.57,\n2019/08/23 07:00,0.59,\n2019/08/23 07:00,0.59,\n",
    ),
    [
      { time: Date.parse("2019-08-23T05:00:00Z"), level: 0.53, flag: Flag.good },
      { time: Date.parse("2019-08-23T06:00:00Z"), level: 0.57, flag: Flag.good },
      { time: Date.parse("2019-08-23T07:00:00Z"), level: 0.59, flag: Flag.good },
    ],
  );
  // As at Collingwood, the rows after an hour's first can give other levels; the first is GESLA's.
  assert.deepEqual(
    await fetchWith(
      "2019/08/23 06:00,0.57,\n2019/08/23 06:00,0.58,\n2019/08/23 06:00,0.56,\n2019/08/23 07:00,0.59,\n",
    ),
    [
      { time: Date.parse("2019-08-23T06:00:00Z"), level: 0.57, flag: Flag.good },
      { time: Date.parse("2019-08-23T07:00:00Z"), level: 0.59, flag: Flag.good },
    ],
  );
  await assert.rejects(
    fetchWith("2019/08/23 06:00,0.57,\n2019/08/23 07:00,0.59,\n2019/08/23 06:00,0.57,\n"),
    /Invalid MEDS archive row/,
  );
  // A repeat on a day the erratum doesn't list fails the file.
  await assert.rejects(
    fetchWith("2019/08/23 06:00,0.57,\n2019/08/26 06:00,0.41,\n2019/08/26 06:00,0.41,\n"),
    /Invalid MEDS archive row: 2019\/08\/26 06:00,0.41,/,
  );
  await assert.rejects(fetchWith("\n2019/08/23 06:00,0.57,\n"), /Invalid MEDS archive row: $/);
  await assert.rejects(
    fetchWith("2019/08/23 06:00,0.57,\n", header.replace("Datum,CD\n", "Datum,IGLD85\nDatum,CD\n")),
    /Unexpected MEDS archive station/,
  );
});

test("MEDS keeps Collingwood's first 05:00 row on a day its own erratum lists", async () => {
  const station = (await meds.stations()).find((item) => item.id === "meds/11500")!;
  const datum = station.datum;
  assert.ok(datum);
  const fetchDay = (
    day: string,
    rows = `${day} 05:00,-0.24,\n${day} 05:00,-0.26,\n${day} 05:00,-0.25,\n${day} 06:00,-0.21,\n`,
  ) => {
    const body = `Station_Number,11500\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n${rows}`;
    setTransport(async (_url, options) =>
      options.method === "POST" ? downloadPage(linkTo("11500.csv", body)) : file(body, options),
    );
    const start = Date.parse(`${day.replaceAll("/", "-")}T00:00:00Z`);
    return meds.observations!({ ...station, datum }, new Date(start), new Date(start + 86_400_000));
  };
  assert.deepEqual(await fetchDay("2011/02/03"), [
    { time: Date.parse("2011-02-03T05:00:00Z"), level: -0.24, flag: Flag.good },
    { time: Date.parse("2011-02-03T06:00:00Z"), level: -0.21, flag: Flag.good },
  ]);
  // A repeat's level is checked too.
  await assert.rejects(
    fetchDay("2011/02/03", "2011/02/03 05:00,-0.24,\n2011/02/03 05:00,broken,\n"),
    /Invalid MEDS archive level: 2011\/02\/03 05:00,broken,/,
  );
  // A repeat with a level where the first row gave none leaves the hour's level unknown.
  await assert.rejects(
    fetchDay("2011/02/03", "2011/02/03 05:00,,\n2011/02/03 05:00,-0.26,\n"),
    /Invalid MEDS archive row: 2011\/02\/03 05:00,-0.26,/,
  );
  // So does a repeat with no level field at all.
  await assert.rejects(
    fetchDay("2011/02/03", "2011/02/03 05:00,-0.24,\n2011/02/03 05:00\n"),
    /Invalid MEDS archive (row|level): 2011\/02\/03 05:00$/,
  );
  // An empty repeat of an empty first row gives the hour no level, as one empty row does.
  assert.deepEqual(
    await fetchDay(
      "2011/02/03",
      "2011/02/03 05:00,,\n2011/02/03 05:00,,\n2011/02/03 06:00,-0.21,\n",
    ),
    [{ time: Date.parse("2011-02-03T06:00:00Z"), level: -0.21, flag: Flag.good }],
  );
  // 7 February has no repeats, so its erratum doesn't list it.
  await assert.rejects(
    fetchDay("2011/02/07"),
    /Invalid MEDS archive row: 2011\/02\/07 05:00,-0.26,/,
  );
});

test("MEDS refuses a repeated row at a station the erratum doesn't list", async () => {
  const station = (await meds.stations()).find((item) => item.id === "meds/7120")!;
  const datum = station.datum;
  assert.ok(datum);
  const body =
    "Station_Number,7120\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n2019/08/23 06:00,1.57,\n2019/08/23 06:00,1.57,\n";
  setTransport(async (_url, options) =>
    options.method === "POST" ? downloadPage(linkTo("7120.csv", body)) : file(body, options),
  );
  await assert.rejects(
    meds.observations!(
      { ...station, datum },
      new Date("2019-08-23T00:00:00Z"),
      new Date("2019-08-24T00:00:00Z"),
    ),
    /Invalid MEDS archive row/,
  );
});

test("MEDS refuses a CSV shorter than the size its download link gives", async () => {
  const station = (await meds.stations()).find((item) => item.id === "meds/7120")!;
  const datum = station.datum;
  assert.ok(datum);
  const whole =
    "Station_Number,7120\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n2019/08/23 06:00,1.57,\n2019/08/23 07:00,1.61,\n";
  const cut = whole.slice(0, whole.indexOf("2019/08/23 07:00"));
  const fetchWith = (link: string) => {
    setTransport(async (_url, options) =>
      options.method === "POST" ? downloadPage(link) : file(cut, options),
    );
    return meds.observations!(
      { ...station, datum },
      new Date("2019-08-23T00:00:00Z"),
      new Date("2019-08-24T00:00:00Z"),
    );
  };
  await assert.rejects(fetchWith(linkTo("7120.csv", whole)), /is \d+ bytes, not \d+/);
  await assert.rejects(fetchWith("download-telecharger.asp?Name=7120.csv"), /not null/);
});

test("MEDS reads a Latin-1 CSV whose size counts each accented letter as one byte", async () => {
  const station = (await meds.stations()).find((item) => item.id === "meds/7120")!;
  const datum = station.datum;
  assert.ok(datum);
  const body =
    "Station_Name,Verchères\nStation_Number,7120\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n2019/08/23 06:00,1.57,\n";
  setTransport(async (_url, options) =>
    options.method === "POST" ? downloadPage(linkTo("7120.csv", body)) : file(body, options),
  );
  assert.deepEqual(
    await meds.observations!(
      { ...station, datum },
      new Date("2019-08-23T00:00:00Z"),
      new Date("2019-08-24T00:00:00Z"),
    ),
    [{ time: Date.parse("2019-08-23T06:00:00Z"), level: 1.57, flag: Flag.good }],
  );
});

test("MEDS retains the full download notice and refuses a changed navigation condition", async () => {
  const adapter = meds;
  const station = (await adapter.stations()).find((item) => item.id === "meds/7120")!;
  assert.ok(station.datum);
  assert.equal(adapter.metadata.terms, archiveNotice.replace(/<[^>]+>/g, ""));
  assert.ok(station.source_url && station.attribution.includes(station.source_url));

  setTransport(async (_url, options) => {
    assert.equal(options.method, "POST", "A changed notice must stop before downloading the CSV");
    return downloadPage(
      linkTo("7120.csv", ""),
      archiveNotice.replace("requires a licence", "is prohibited"),
    );
  });
  await assert.rejects(
    adapter.observations!(
      { ...station, datum: station.datum },
      new Date("1909-02-18T09:00:00Z"),
      new Date("1909-02-18T10:00:00Z"),
    ),
    /download terms changed/,
  );
});

test("MEDS refuses a partial IWLS list even when Victoria and every named backfill remain", async () => {
  const previous = Object.fromEntries(
    (await meds.stations()).map((s) => [s.source_id, { active: s.status === "active" }]),
  );
  const plan = await meds.schedule!.lists!(new Date("2027-01-02Z"));
  const keep = ["7120", ...plan.slice(1).map(([id]) => id!)];
  const rows = keep.map((id) => ({ code: id.padStart(5, "0"), operating: true }));
  assert.throws(() => iwlsActivity(rows, previous), /IWLS.*active/);
});

test("MEDS accepts an explicit retirement and keeps unlisted historical gauges inactive", async () => {
  const previous = { "490": { active: true }, "382": { active: false } };
  const victoria = { code: "07120", operating: true };
  const halifax = { code: "00490", operating: false };
  const active = iwlsActivity([victoria, halifax], previous);
  const unused = async () => assert.fail("an explicit status needs no second lookup");
  assert.equal(await active("7120", unused), true);
  assert.equal(await active("490", unused), false);
  assert.equal(await active("382", async () => []), false);
  assert.equal(await active("382", async (code) => [{ code, operating: true }]), true);
  assert.equal(
    await active("10", async (code) => {
      assert.equal(code, "00010");
      return [{ code, operating: true }];
    }),
    true,
  );
  await assert.rejects(
    active("382", async () => [halifax]),
    /00382/,
  );
  await assert.rejects(
    active("382", async () => [{ code: "00382" }]),
    /00382/,
  );
  assert.throws(() => iwlsActivity([victoria], previous), /490/);
  assert.throws(() => iwlsActivity([victoria, { code: halifax.code }], previous), /490/);
  assert.throws(
    () => iwlsActivity([victoria, halifax, { ...halifax, operating: true }], previous),
    /490/,
  );
  assert.throws(() => iwlsActivity([halifax], previous), /Victoria/);
});

test("MEDS reports changed status separately from added and removed gauges", () => {
  const on = { active: true, coverage: [], links: [] };
  const off = { ...on, active: false };
  assert.deepEqual(
    catalogueChanges({ 1: on, 2: off, 3: off, 4: on }, { 1: off, 2: on, 4: on, 5: off }),
    { added: ["5"], removed: ["3"], activated: ["2"], retired: ["1"], shortened: [], unlinked: [] },
  );
});

test("MEDS catches a missing period or relay even when the same gauge remains", () => {
  const first = ["1964-09-10", "1964-10-09"];
  const last = ["2006-06-22", "2006-08-15"];
  const previous = {
    10: { active: false, coverage: [first, last], links: ["gesla/north_head-10-can-meds"] },
    905: { active: true, coverage: [last], links: ["uhslc/276", "uhslc/276a"] },
  };
  const changes = catalogueChanges(previous, {
    10: { ...previous[10], coverage: [last] },
    905: { ...previous[905], coverage: [["2000-01-01", "2010-01-01"]], links: ["uhslc/276"] },
  });
  assert.deepEqual(changes.shortened, ["10"]);
  assert.deepEqual(changes.unlinked, ["905"]);
});

test("MEDS reads the active gauges' unsettled years again each month", async () => {
  assert.equal(meds.metadata.settles_after_months, 24);
  assert.deepEqual(await meds.schedule?.lists?.(new Date("2027-01-02Z")), [
    ["all", "2024", "2028", "--refetch"],
    // Halifax is active, and its inventory ends in 2014. So do others, earlier or later.
    ["490", "2014", "2028", "--refetch"],
    ["1640", "1962", "2028", "--refetch"],
    ["1650", "1975", "2028", "--refetch"],
    ["1680", "2007", "2028", "--refetch"],
    ["3075", "2023", "2028", "--refetch"],
    ["7260", "2019", "2028", "--refetch"],
    ["9422", "1963", "2028", "--refetch"],
    ["15220", "2020", "2028", "--refetch"],
    ["15330", "2020", "2028", "--refetch"],
    ["15860", "1976", "2028", "--refetch"],
    ["16005", "2020", "2028", "--refetch"],
    ["16105", "1982", "2028", "--refetch"],
  ]);
});
