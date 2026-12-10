import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setTransport } from "../src/http.ts";
import { Flag } from "../src/schema.ts";
import { source as meds } from "../src/sources/meds/index.ts";
import { contributorNotice, NOTICES } from "../src/sources/uhslc/notices.ts";

const archiveNotice = [
  "Information on this site is for personal and public non-commercial use only.",
  "Reproduction for commercial redistribution is prohibited without prior written permission.",
  "The use of data from this site for the creation of any products that may be used for navigation requires a licence.",
  'Please contact <a href="mailto:CHSInfo@dfo-mpo.gc.ca">CHSInfo@dfo-mpo.gc.ca</a> for information on licensing.',
].join(" ");

/** A download link for `csv`, giving its size in bytes as MEDS's links do. */
function linkTo(name: string, csv: string): string {
  return `download-telecharger.asp?File=example&amp;Name=${name}&amp;Size=${Buffer.byteLength(csv)}`;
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
    return csv;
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
    options.method === "POST" ? downloadPage(linkTo("7120-18-FEB-1909_slev.csv", igld)) : igld,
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
    stations.some((item) => item.id === "meds/65865"),
    false,
  );
  assert.equal(
    stations.some((item) => item.id === "meds/11995"),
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
    return body;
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

test("MEDS reads a row repeated exactly once and refuses a repeated hour with another level", async () => {
  const adapter = meds;
  const station = (await adapter.stations()).find((item) => item.id === "meds/3765")!;
  const datum = station.datum;
  assert.ok(datum);
  const header = "Station_Number,3765\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n";
  const fetchWith = (rows: string, head = header) => {
    setTransport(async (_url, options) =>
      options.method === "POST" ? downloadPage(linkTo("3765.csv", head + rows)) : head + rows,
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
  await assert.rejects(
    fetchWith("2019/08/23 06:00,0.57,\n2019/08/23 06:00,0.58,\n"),
    /Invalid MEDS archive row: 2019\/08\/23 06:00,0.58,/,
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

test("MEDS refuses a repeated row at a station the erratum doesn't list", async () => {
  const station = (await meds.stations()).find((item) => item.id === "meds/7120")!;
  const datum = station.datum;
  assert.ok(datum);
  const body =
    "Station_Number,7120\nDatum,CD\nTime_zone,UTC\nObs_date,SLEV(metres)\n2019/08/23 06:00,1.57,\n2019/08/23 06:00,1.57,\n";
  setTransport(async (_url, options) =>
    options.method === "POST" ? downloadPage(linkTo("7120.csv", body)) : body,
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
    setTransport(async (_url, options) => (options.method === "POST" ? downloadPage(link) : cut));
    return meds.observations!(
      { ...station, datum },
      new Date("2019-08-23T00:00:00Z"),
      new Date("2019-08-24T00:00:00Z"),
    );
  };
  await assert.rejects(fetchWith(linkTo("7120.csv", whole)), /is \d+ bytes, not \d+/);
  await assert.rejects(fetchWith("download-telecharger.asp?Name=7120.csv"), /not null/);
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

test("MEDS reads the active gauges' unsettled years again each month", async () => {
  assert.equal(meds.metadata.settles_after_months, 24);
  assert.deepEqual(await meds.schedule?.lists?.(new Date("2027-01-02Z")), [
    ["all", "2024", "2028", "--refetch"],
    // Halifax is active, and its inventory ends in 2014.
    ["490", "2014", "2028", "--refetch"],
  ]);
});
