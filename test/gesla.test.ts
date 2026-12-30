import { DROPPED, isDropped } from "../src/sources/gesla/dropped.ts";
import { isUrlSafe } from "../src/store/paths.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fetchText, setTransport, type RequestOptions } from "../src/http.ts";
import { linkGauges } from "../src/same-as.ts";
import { withErrata, type Erratum } from "../src/errata.ts";
import { Flag, type Station } from "../src/schema.ts";
import * as gesla from "../src/sources/gesla/index.ts";
import geslaErrata from "../src/sources/gesla/errata.ts";

const fixtures = new URL("fixtures/", import.meta.url);
/**
 * Twelve rows of GESLA 4.1's metadata CSV, as served: CR line endings, and the
 * download link the header's last column. The zip holds three real records,
 * trimmed: Cape d'Or every 6 hours in 1965 and early 1969, a day of
 * Cuxhaven's WSV record, and a morning of Hong Kong's.
 */
const metadata = readFileSync(new URL("gesla-metadata.csv", fixtures), "utf8");
const zip = readFileSync(new URL("gesla.zip", fixtures));

let requests: [string, RequestOptions][] = [];

/** The shape of a CloudKit share's resolve, with only the fields the adapter reads. */
const resolved = (url: string, size: number) =>
  JSON.stringify({
    results: [
      {
        rootRecord: {
          fields: { size: { value: size }, fileContent: { value: { downloadURL: url } } },
        },
      },
    ],
  });

beforeEach(() => {
  requests = [];
  gesla.forgetZipUrl();
  gesla.release.bytes = zip.length;
  gesla.release.records = 12;
  setTransport(async (url, options) => {
    requests.push([url, options]);
    if (url.includes("records/resolve")) {
      const share = JSON.parse(String(options.body)).shortGUIDs[0].value;
      return share === "02fFab01rq4LdVcwRCf5QCyCQ"
        ? resolved("https://cvws.example/B/meta/${f}?o=1", metadata.length)
        : resolved("https://cvws.example/B/zip/${f}?o=2", zip.length);
    }
    if (url.startsWith("https://cvws.example/B/meta/")) return metadata;
    if (url.startsWith("https://cvws.example/B/zip/")) {
      const range = /^bytes=(\d+)-(\d+)$/.exec((options.headers as Record<string, string>).range)!;
      return zip.subarray(Number(range[1]), Number(range[2]) + 1).toString("base64");
    }
    throw new Error(`GET ${url} returned 404`);
  });
});

afterEach(() => setTransport(fetchText));

const iso = (t: number) => new Date(t).toISOString();

describe("gesla stations", () => {
  it("fails on a record date that isn't a real one", async () => {
    const rolled = metadata.replace("1965/06/09 05:00:00", "1965/06/31 05:00:00");
    setTransport(async (url, options) => {
      if (url.includes("records/resolve"))
        return resolved("https://cvws.example/B/meta/${f}?o=1", rolled.length);
      if (url.startsWith("https://cvws.example/B/meta/")) return rolled;
      throw new Error(`GET ${url} ${String(options.method)} returned 404`);
    });
    await assert.rejects(gesla.stations(), /record date of "1965\/06\/31 05:00:00"/);
  });

  it("refuses a header that doesn't end with DOWNLOAD LINK, and a row short of it", async () => {
    const serve = (csv: string) =>
      setTransport(async (url) =>
        url.includes("records/resolve")
          ? resolved("https://cvws.example/B/meta/${f}?o=1", csv.length)
          : csv,
      );
    // The header GESLA served before December 2026 ran the link into the name before it.
    serve(metadata.replace("QUALITY,DOWNLOAD LINK", "QUALITYDOWNLOAD LINK"));
    await assert.rejects(
      gesla.stations(),
      /header ends with "OVERALL RECORD QUALITYDOWNLOAD LINK"/,
    );
    // A column after the link would otherwise be read as it.
    const appended = metadata
      .replace("DOWNLOAD LINK\r", "DOWNLOAD LINK,NOTES\r")
      .replace(/(\r[^\r]+)(?=\r)/g, "$1,");
    serve(appended);
    await assert.rejects(gesla.stations(), /header ends with "NOTES"/);
    serve(metadata.replace(/,https:\/\/[^\r]*\r/, "\r"));
    await assert.rejects(gesla.stations(), /metadata row 2 has \d+ fields/);
  });

  it("lists a station per record, with its contributor's terms and its originator", async () => {
    const list = await gesla.stations();
    const byId = new Map(list.map((s) => [s.source_id, s]));
    // Durban's record is SANHO's, which refused republication, so it isn't listed.
    assert.equal(list.length, 11);
    assert.equal(byId.has("durban-181-zaf-uhslc_fd"), false);
    assert.deepEqual(gesla.withheldFiles, ["durban-181-zaf-uhslc_fd"]);
    const cape = byId.get("cape_dor-240-can-meds")!;
    assert.deepEqual(
      [cape.id, cape.name, cape.country_code, cape.kind, cape.datum, cape.contributor],
      ["gesla/cape_dor-240-can-meds", "Cape Dor", "CA", "coastal", "ZERO", "MEDS"],
    );
    assert.deepEqual(
      [cape.record_start, cape.record_end, cape.datum_information, cape.record_quality],
      [
        "1965-06-09T05:00:00.000Z",
        "1979-12-29T13:00:00.000Z",
        "Chart Datum (CD)",
        "Possible datum and quality control issues",
      ],
    );
    assert.equal(
      cape.source_url,
      "https://d2lyy96te42c83.cloudfront.net/v4-1/cape_dor-240-can-meds",
    );
    // MEDS's gauges are CHS's, whose terms bar commercial use; CMEMS's are research only.
    assert.equal(cape.commercial_use, false);
    assert.equal(byId.get("bresttg_60minute-bre-fra-cmems")!.commercial_use, false);
    const seattle = byId.get("seattle-9447130-usa-noaa")!;
    assert.equal(seattle.commercial_use, true);
    assert.equal(
      seattle.attribution,
      "GESLA-4.1 (Haigh et al. 2023; Woodworth et al. 2017); National Oceanic and Atmospheric Administration",
    );
    // UHSLC's records take their terms from UHSLC's scan. A fast-delivery record takes every credit of its number's versions: 049a is JMA's.
    assert.match(
      byId.get("minamitorishima-049-jpn-uhslc_fd")!.attribution,
      /\(UHSLC\); Japan Meteorological Agency$/,
    );

    assert.deepEqual(Object.fromEntries(list.map((s) => [s.source_id, s.same_as])), {
      "ashley_river_below_summerville_sc-21720825-usa-usgs": ["usgs/021720825"],
      "brest-822a-fra-uhslc_rq": ["uhslc/822a"],
      "bresttg_60minute-bre-fra-cmems": [],
      "cape_dor-240-can-meds": [],
      "cuxhavensteubenhft-5990020-deu-wsv": ["pegelonline/5990020"],
      // A research-quality record links to GESLA's fast-delivery record of its number.
      "hong_kong-329-hkg-uhslc_fd": ["uhslc/329"],
      "hong_kong-329b-hkg-uhslc_rq": ["gesla/hong_kong-329-hkg-uhslc_fd"],
      "hudson_river_at_albany_ny-1359139-usa-usgs": ["usgs/01359139"],
      "minamitorishima-049-jpn-uhslc_fd": ["uhslc/049"],
      "seattle-9447130-usa-noaa": ["coops/9447130"],
      // Its values are Arkö's, so it names no originator.
      "uddevalla-2541-swe-smhi": [],
    });
  });

  it("pads USGS numbers only where USGS's parts start with a zero", () => {
    assert.deepEqual(gesla.originatorIds("USGS", "1359139", -73.7), ["usgs/01359139"]);
    assert.deepEqual(gesla.originatorIds("JODC_GIAJ", "gs01", 139.6), ["jodc/GS01"]);
    assert.deepEqual(gesla.originatorIds("JODC_JMA", "ma64", 140.9), []);
    assert.deepEqual(
      gesla.originatorIds("UNAM", "14", -110.3, new Map(), "lapaz_flotador-14-mex-unam"),
      ["unam/14-flotador"],
    );
    assert.deepEqual(gesla.originatorIds("USGS", "11162765", -122.4), ["usgs/11162765"]);
    // Part 09, the Colorado, is west of 100° W but has the zero too.
    assert.deepEqual(gesla.originatorIds("USGS", "9380000", -111.6), ["usgs/09380000"]);
    // Guam's part 16, at an east longitude.
    assert.deepEqual(gesla.originatorIds("USGS", "16809600", 144.7), ["usgs/16809600"]);
    assert.deepEqual(gesla.originatorIds("USGS", "50047850", -66.1), ["usgs/50047850"]);
    assert.deepEqual(gesla.originatorIds("USGS", "2951190901217", -90.2), ["usgs/2951190901217"]);
  });

  it("refuses anything but the whole release, once", async () => {
    gesla.release.records = 13;
    await assert.rejects(gesla.stations(), /lists 12 records in 12 rows, not 13/);
    const doubled = metadata + metadata.split("\r")[1] + "\r";
    setTransport(async (url) =>
      url.includes("records/resolve")
        ? resolved("https://cvws.example/B/meta/${f}", doubled.length)
        : doubled,
    );
    await assert.rejects(gesla.stations(), /lists 12 records in 13 rows, not 13/);
  });

  it("lists Uddevalla's record, which holds Arkö's values, with no products or links", async () => {
    const list = await gesla.stations();
    const record = list.find((s) => s.source_id === "uddevalla-2541-swe-smhi")!;
    assert.deepEqual([record.status, record.products, record.same_as], ["inactive", [], []]);
    // A backfill can still name it.
    await assert.rejects(
      gesla.levels(
        { source_id: "uddevalla-2541-swe-smhi", kind: "river" },
        new Date("2020-01-01T00:00:00Z"),
        new Date("2021-01-01T00:00:00Z"),
      ),
      /holds another gauge's values/,
    );
  });

  it("withholds every UHSLC record carrying SANHO's notice, and refuses to fetch one", async () => {
    // South Africa's records are SANHO's; Walvis Bay's carry its notice from UHSLC's scan.
    for (const file of [
      "durban-181-zaf-uhslc_fd",
      "durban-181a-zaf-uhslc_rq",
      "luderitz-702a-zaf-uhslc_rq",
      "walvis_bay-220-nam-uhslc_fd",
      "walvis_bay-220a-nam-uhslc_rq",
      // A version UHSLC's scan hasn't read yet.
      "walvis_bay-220b-nam-uhslc_rq",
    ])
      assert.match(gesla.withheld(file) ?? "", /^South African Navy Hydrographic Office refused/);
    for (const file of [
      "minamitorishima-049-jpn-uhslc_fd",
      "brest-822a-fra-uhslc_rq",
      "seattle-9447130-usa-noaa",
      "uddevalla-2541-swe-smhi",
    ])
      assert.equal(gesla.withheld(file), null);
    await assert.rejects(
      gesla.levels(
        { source_id: "durban-181-zaf-uhslc_fd", kind: "coastal" },
        new Date("2000-01-01T00:00:00Z"),
        new Date("2001-01-01T00:00:00Z"),
      ),
      /is withheld: South African Navy Hydrographic Office refused/,
    );
    assert.equal(requests.length, 0);
  });

  it("keeps BOM's own records non-commercial, crediting BOM with a link to its conditions", async () => {
    const bom = metadata.replace(
      "seattle-9447130-usa-noaa,Seattle,9447130,USA,NOAA,",
      "seattle-9447130-usa-noaa,Seattle,9447130,USA,BOM,",
    );
    setTransport(async (url) =>
      url.includes("records/resolve")
        ? resolved("https://cvws.example/B/meta/${f}", bom.length)
        : bom,
    );
    const record = (await gesla.stations()).find(
      (s) => s.source_id === "seattle-9447130-usa-noaa",
    )!;
    assert.deepEqual(
      [record.contributor, record.commercial_use, record.attribution],
      [
        "BOM",
        false,
        "GESLA-4.1 (Haigh et al. 2023; Woodworth et al. 2017); Bureau of Meteorology, © Commonwealth of Australia (conditions of use and disclaimers: https://www.bom.gov.au/oceanography/projects/ntc/Tidal_Information_Conditions_of_Use.pdf)",
      ],
    );
  });

  it("lists a record whose file name a URL would have to encode under a URL-safe ID, and withholds the name as an ID", async () => {
    const at = metadata.replace("seattle-9447130-usa-noaa,", "seattle_@_9447130-usa-noaa,");
    setTransport(async (url) =>
      url.includes("records/resolve")
        ? resolved("https://cvws.example/B/meta/${f}", at.length)
        : at,
    );
    const record = (await gesla.stations()).find((s) => s.name === "Seattle")!;
    assert.deepEqual(
      [record.id, record.source_id, record.file],
      [
        "gesla/seattle___9447130-usa-noaa",
        "seattle___9447130-usa-noaa",
        "seattle_@_9447130-usa-noaa",
      ],
    );
    assert.match(
      gesla.withheld("seattle_@_9447130-usa-noaa") ?? "",
      /^renamed gesla\/seattle___9447130-usa-noaa/,
    );
    assert.equal(gesla.withheld("seattle___9447130-usa-noaa"), null);
  });

  it("names only records whose file name is their ID in DROPPED, which is compared with source_id", () => {
    for (const file of DROPPED) assert.ok(isUrlSafe(file), file);
  });

  it("tags DMI's own records for commercial use, crediting DMI with a link to its CC BY terms", async () => {
    const dmi = metadata.replace(
      "seattle-9447130-usa-noaa,Seattle,9447130,USA,NOAA,",
      "seattle-9447130-usa-noaa,Seattle,9447130,USA,DMI,",
    );
    setTransport(async (url) =>
      url.includes("records/resolve")
        ? resolved("https://cvws.example/B/meta/${f}", dmi.length)
        : dmi,
    );
    const record = (await gesla.stations()).find(
      (s) => s.source_id === "seattle-9447130-usa-noaa",
    )!;
    assert.deepEqual(
      [record.contributor, record.commercial_use, record.attribution],
      [
        "DMI",
        true,
        "GESLA-4.1 (Haigh et al. 2023; Woodworth et al. 2017); Danish Meteorological Institute (DMI), CC BY 4.0 (https://www.dmi.dk/friedata/dokumentation/terms-of-use)",
      ],
    );
  });

  it("fails when a record it drops isn't in the release, as a renamed one wouldn't be", async () => {
    const renamed = metadata.replace("uddevalla-2541-swe-smhi,", "uddevalla2-2541-swe-smhi,");
    setTransport(async (url) =>
      url.includes("records/resolve")
        ? resolved("https://cvws.example/B/meta/${f}", renamed.length)
        : renamed,
    );
    await assert.rejects(gesla.stations(), /has no uddevalla-2541-swe-smhi, which DROPPED names/);
  });

  it("links DWR's NAVD88 series, whose Q GESLA drops", () => {
    assert.deepEqual(gesla.originatorIds("CDWR", "B91450", -121.6), ["dwr/B91450Q"]);
    assert.deepEqual(gesla.originatorIds("CDWR", "B91212", -121.7), ["dwr/B91212"]);
    assert.deepEqual(gesla.originatorIds("CDWR", "RVB", -121.7), ["cdec/RVB"]);
    assert.deepEqual(gesla.originatorIds("BODC", "LER", -1.1), ["bodc/ler"]);
  });

  it("links a CRMS record to its site's first surface-water gauge, unless it's the site's marsh well", () => {
    assert.deepEqual(gesla.originatorIds("CRMS", "crms0008", -89.4), ["crms/CRMS0008-H01"]);
    assert.deepEqual(gesla.originatorIds("CRMS", "crms0128", -90.4), []);
    assert.deepEqual(gesla.originatorIds("CRMS", "crms0090", -90.2), []);
  });

  it("links SFWMD's tailwaters to its `_T` series and other gauges to their own", () => {
    assert.deepEqual(
      gesla.originatorIds("SFWMD", "S197", -80.3, undefined, "s197_t-s197-usa-sfwmd"),
      ["sfwmd/S197_T"],
    );
    assert.deepEqual(
      gesla.originatorIds(
        "SFWMD",
        "MARKH",
        -81.5,
        undefined,
        "calahootchieriver_markh-markh-usa-sfwmd",
      ),
      ["sfwmd/MARKH"],
    );
  });

  it("is a copy, so the originator's series is preferred", async () => {
    const seattle = (await gesla.stations()).find((s) => s.contributor === "NOAA") as Station;
    const coops: Station = {
      ...seattle,
      id: "coops/9447130",
      source: "coops",
      source_id: "9447130",
      same_as: [],
    };
    const { stations } = linkGauges([seattle, coops]);
    assert.deepEqual(
      stations.map((s) => [s.id, s.preferred]),
      [
        ["gesla/seattle-9447130-usa-noaa", "coops/9447130"],
        ["coops/9447130", "coops/9447130"],
      ],
    );
  });
});

describe("gesla links", () => {
  const at = (id: string, name: string, lat: number, extra: Partial<Station> = {}): Station =>
    ({
      id,
      source: id.split("/")[0]!,
      source_id: id.split("/")[1]!,
      name,
      lat,
      lon: -4.495,
      kind: "coastal",
      products: ["levels"],
      commercial_use: true,
      status: "active",
      first: null,
      last: null,
      interval_s: 3600,
      same_as: [],
      ...extra,
    }) as Station;

  it("still matches a UHSLC copy to its originator when GESLA names the UHSLC series", () => {
    const refmar = at("refmar/3", "BREST", 48.3829);
    const uhslc = at("uhslc/822", "Brest", 48.383, { contributor: "SHOM" } as Partial<Station>);
    const geslaUhslc = at("gesla/brest-822-fra-uhslc_fd", "Brest", 48.383, {
      same_as: ["uhslc/822"],
    });
    const geslaRefmar = at("gesla/brest-3-fra-refmar", "Brest", 48.3829, { same_as: ["refmar/3"] });
    const { stations } = linkGauges([refmar, uhslc, geslaUhslc, geslaRefmar]);
    // One group of four, though it holds two GESLA records, with REFMAR's series preferred.
    assert.deepEqual(
      stations.map((s) => [s.id, s.same_as.length, s.preferred]),
      [
        ["refmar/3", 3, "refmar/3"],
        ["uhslc/822", 3, "refmar/3"],
        ["gesla/brest-822-fra-uhslc_fd", 3, "refmar/3"],
        ["gesla/brest-3-fra-refmar", 3, "refmar/3"],
      ],
    );
  });

  it("prefers any series over GESLA's copy of it, however long GESLA's runs", () => {
    const now = new Date("2026-11-08Z");
    const uhslc = at("uhslc/001", "Pohnpei", 6.98, {
      first: "2001-01-01T00:00:00Z",
      last: "2026-10-01T00:00:00Z",
      contributor: "BOM",
    } as Partial<Station>);
    const copy = at("gesla/pohnpei-001-fsm-uhslc_fd", "Pohnpei", 6.98, {
      first: "1969-01-01T00:00:00Z",
      last: "2026-07-01T00:00:00Z",
      same_as: ["uhslc/001"],
    });
    assert.deepEqual(
      linkGauges([uhslc, copy], now).stations.map((s) => s.preferred),
      ["uhslc/001", "uhslc/001"],
    );
  });
});

describe("gesla levels", () => {
  const station = (source_id: string) => ({ source_id, kind: "coastal" as const });

  it("reads a record by its file name where the ID differs", async () => {
    const span = [new Date("2015-06-01T00:00Z"), new Date("2015-06-01T02:00Z")] as const;
    assert.deepEqual(
      await gesla.levels(
        { ...station("cuxhaven_made_up"), file: "cuxhavensteubenhft-5990020-deu-wsv" },
        ...span,
      ),
      await gesla.levels(station("cuxhavensteubenhft-5990020-deu-wsv"), ...span),
    );
  });

  it("states a record's span on the clock its values are fixed to", () => {
    const span = (source_id: string, record_start: string | null, record_end: string | null) =>
      gesla.source.recordSpan!({ source_id, record_start, record_end } as never);
    assert.deepEqual(span("brest-822a-fra-uhslc_rq", "2006-01-01T00:00:00.000Z", null), {
      first: "2006-01-01T00:00:00.000Z",
      last: null,
    });
    // SFWMD is 5 hours behind UTC, and Scott Base 12 ahead, so both can cross into another year.
    assert.deepEqual(
      span("g54_t-g54_t-usa-sfwmd", "2006-01-01T00:00:00.000Z", "2019-12-31T23:00:00.000Z"),
      { first: "2006-01-01T05:00:00.000Z", last: "2020-01-01T04:00:00.000Z" },
    );
    assert.equal(
      span("scott_base_antarctica-scot-nzl-ttw", "2023-01-01T00:00:00.000Z", null).first,
      "2022-12-31T12:00:00.000Z",
    );
  });

  it("reads past a swapped record's labeled ends, since a swapped day moves within its year", async () => {
    const span = [new Date("2025-12-01T00:00Z"), new Date("2025-12-02T00:00Z")] as const;
    const ended = { record_start: "2010-01-01T00:00:00Z", record_end: "2025-06-30T23:50:00Z" };
    // An ordinary record's labeled end stops the read before the record is fetched.
    assert.deepEqual(
      await gesla.levels({ ...station("scott_base_antarctica-scot-nzl-ttw"), ...ended }, ...span),
      [],
    );
    // A Queensland record's label 2025/01/12 is 1 December, so its record is read.
    await assert.rejects(
      gesla.levels({ ...station("cape_ferguson-h033007a-aus-bom"), ...ended }, ...span),
      /has no record cape_ferguson/,
    );
    // And its label 2025/12/01 is 12 January, before a labeled start in June.
    const early = [new Date("2025-01-12T00:00Z"), new Date("2025-01-13T00:00Z")] as const;
    const started = { record_start: "2025-06-01T00:00:00Z", record_end: "2025-12-31T23:50:00Z" };
    assert.deepEqual(
      await gesla.levels(
        { ...station("scott_base_antarctica-scot-nzl-ttw"), ...started },
        ...early,
      ),
      [],
    );
    await assert.rejects(
      gesla.levels({ ...station("cape_ferguson-h033007a-aus-bom"), ...started }, ...early),
      /has no record cape_ferguson/,
    );
  });

  it("reads a record from the zip with GESLA's flags as the store's", async () => {
    const levels = await gesla.levels(
      station("cape_dor-240-can-meds"),
      new Date("1969-01-16Z"),
      new Date("1969-01-17Z"),
    );
    assert.deepEqual(
      levels.map((l) => [iso(l.time), l.level, l.flag]),
      [
        ["1969-01-16T00:00:00.000Z", 8.78, Flag.good],
        ["1969-01-16T06:00:00.000Z", 2.86, Flag.good],
        ["1969-01-16T12:00:00.000Z", 8.8, Flag.good],
        ["1969-01-16T18:00:00.000Z", 3.49, Flag.good],
      ],
    );
    // Ranged reads: the zip's tail, its central directory, then the record's header and data.
    assert.ok(requests.every(([url, o]) => !url.includes("cvws") || o.fresh));
  });

  it("flags the spans a datum jump sets apart, keeping GESLA's own flag", async () => {
    const levels = await gesla.levels(
      station("cape_dor-240-can-meds"),
      new Date("1965-01-01Z"),
      new Date("1970-01-01Z"),
    );
    // Every 1965 value sits 18 to 26 m above 1969's: a datum GESLA flags usable.
    const in1965 = levels.filter((l) => l.time < Date.parse("1966-01-01Z"));
    assert.ok(in1965.length > 300);
    assert.ok(in1965.every((l) => l.flag === Flag.suspect && l.source_flag === Flag.good));
    assert.ok(
      levels.filter((l) => l.time >= Date.parse("1969-01-01Z")).every((l) => l.flag === Flag.good),
    );
  });

  it("stamps WSV's hourly means at the middle of their hour", async () => {
    const levels = await gesla.levels(
      station("cuxhavensteubenhft-5990020-deu-wsv"),
      new Date("2015-06-01T00:00Z"),
      new Date("2015-06-01T02:00Z"),
    );
    // GESLA labels them 00:00 and 01:00. Neither has had GESLA's QC, which a
    // static release never adds, so they're good, left to the store's own QC.
    assert.deepEqual(
      levels.map((l) => [iso(l.time), l.level, l.flag]),
      [
        ["2015-06-01T00:30:00.000Z", 6.1827, Flag.good],
        ["2015-06-01T01:30:00.000Z", 5.5722, Flag.good],
      ],
    );
  });

  it("moves Hong Kong's times an hour later", async () => {
    const levels = await gesla.levels(
      station("hong_kong-329b-hkg-uhslc_rq"),
      new Date("2010-06-01T01:00Z"),
      new Date("2010-06-01T03:00Z"),
    );
    assert.deepEqual(
      levels.map((l) => [iso(l.time), l.level]),
      [
        ["2010-06-01T01:00:00.000Z", 2.13],
        ["2010-06-01T02:00:00.000Z", 2.23],
      ],
    );
  });

  it("asks nothing for years outside a record", async () => {
    const levels = await gesla.levels(
      { ...station("cape_dor-240-can-meds"), record_start: "1965-06-09T05:00:00.000Z" },
      new Date("1960-01-01Z"),
      new Date("1961-01-01Z"),
    );
    assert.deepEqual([levels, requests], [[], []]);
  });
});

describe("gesla zip url", () => {
  const zipResolves = () =>
    requests.filter(
      ([url, o]) =>
        url.includes("records/resolve") && !String(o.body).includes("02fFab01rq4LdVcwRCf5QCyCQ"),
    ).length;
  /**
   * The fixture transport, with the zip's URL signed until `e`. While
   * `fail.next` is set, reads fail; while `fail.resolves` is, resolves do; a
   * read waits on `fail.hold` when it's set.
   */
  function signedUntil(
    e: number,
    fail: { next: number; resolves?: number; hold?: Promise<void>; held?: () => void } = {
      next: 0,
    },
  ) {
    let n = 0;
    setTransport(async (url, options) => {
      requests.push([url, options]);
      if (url.includes("records/resolve")) {
        if (fail.resolves) {
          fail.resolves--;
          throw new Error("POST records/resolve returned a network error (ETIMEDOUT)");
        }
        // Each resolve signs a URL of its own, as CloudKit does.
        return resolved(`https://cvws.example/B/zip/\${f}?o=${++n}&e=${e}`, zip.length);
      }
      if (url.startsWith("https://cvws.example/B/zip/")) {
        if (fail.hold) {
          const hold = fail.hold;
          fail.hold = undefined;
          fail.held?.();
          await hold;
          throw new Error(`GET ${url} returned 403`);
        }
        if (fail.next > 0) {
          fail.next--;
          throw new Error(`GET ${url} returned 403`);
        }
        const r = /^bytes=(\d+)-(\d+)$/.exec((options.headers as Record<string, string>).range)!;
        return zip.subarray(Number(r[1]), Number(r[2]) + 1).toString("base64");
      }
      throw new Error(`GET ${url} returned 404`);
    });
  }
  const now = () => Math.floor(Date.now() / 1000);

  it("resolves the zip's URL once for many records while it's signed", async () => {
    signedUntil(now() + 900);
    for (const file of [
      "cape_dor-240-can-meds",
      "cuxhavensteubenhft-5990020-deu-wsv",
      "hong_kong-329b-hkg-uhslc_rq",
    ])
      assert.ok((await gesla.readRecord(file)).length > 0);
    assert.equal(zipResolves(), 1);
  });

  it("resolves it again once it's within a minute of expiring", async () => {
    signedUntil(now() + 30);
    await gesla.readRecord("cape_dor-240-can-meds");
    await gesla.readRecord("hong_kong-329b-hkg-uhslc_rq");
    // Every ranged read gets a URL of its own, none of them one about to expire.
    const reads = requests.filter(([url]) => url.startsWith("https://cvws.example/B/zip/")).length;
    assert.ok(reads >= 4);
    assert.equal(zipResolves(), reads);
  });

  it("resolves it again when a signed read fails, and reads on", async () => {
    const fail = { next: 0 };
    signedUntil(now() + 900, fail);
    await gesla.readRecord("cape_dor-240-can-meds");
    fail.next = 1;
    assert.ok((await gesla.readRecord("hong_kong-329b-hkg-uhslc_rq")).length > 0);
    assert.equal(zipResolves(), 2);
  });

  it("shares one resolve among workers reading at once", async () => {
    signedUntil(now() + 900);
    await Promise.all([
      gesla.readRecord("cape_dor-240-can-meds"),
      gesla.readRecord("cuxhavensteubenhft-5990020-deu-wsv"),
      gesla.readRecord("hong_kong-329b-hkg-uhslc_rq"),
    ]);
    assert.equal(zipResolves(), 1);
  });

  it("reports a failed resolve as itself, and the next worker resolves again", async () => {
    signedUntil(now() + 900);
    // The central directory, read first, is kept for the run.
    await gesla.readRecord("cape_dor-240-can-meds");
    gesla.forgetZipUrl();
    requests = [];
    signedUntil(now() + 900, { next: 0, resolves: 1 });
    const [a, b] = await Promise.allSettled([
      gesla.readRecord("cuxhavensteubenhft-5990020-deu-wsv"),
      gesla.readRecord("hong_kong-329b-hkg-uhslc_rq"),
    ]);
    assert.equal(a.status, "rejected");
    assert.match(String((a as PromiseRejectedResult).reason), /ETIMEDOUT/);
    assert.equal(b.status, "fulfilled");
    assert.equal(zipResolves(), 2);
  });

  it("stops at a share that holds another release, and checks again on the next resolve", async () => {
    signedUntil(now() + 900);
    const bytes = gesla.release.bytes;
    gesla.release.bytes = bytes + 1;
    await assert.rejects(gesla.readRecord("cape_dor-240-can-meds"), /a new release\?/);
    await assert.rejects(gesla.readRecord("cape_dor-240-can-meds"), /a new release\?/);
    assert.equal(zipResolves(), 2);
    gesla.release.bytes = bytes;
  });

  it("keeps a newer URL when a read on an older one fails late", async () => {
    let release!: () => void;
    const fail: { next: number; hold?: Promise<void>; held?: () => void } = { next: 0 };
    signedUntil(now() + 900, fail);
    // The central directory, read first, is kept for the run.
    await gesla.readRecord("cuxhavensteubenhft-5990020-deu-wsv");
    gesla.forgetZipUrl();
    requests = [];
    fail.hold = new Promise<void>((r) => (release = r));
    const holding = new Promise<void>((r) => (fail.held = r));
    // Resolves URL 2; its first read waits, then fails.
    const late = gesla.readRecord("cape_dor-240-can-meds");
    await holding;
    // Another worker meanwhile finds it failed and resolves URL 3.
    gesla.forgetZipUrl();
    await gesla.readRecord("hong_kong-329b-hkg-uhslc_rq");
    assert.equal(zipResolves(), 2);
    release();
    // The late failure forgets URL 2 only, and retries on URL 3.
    assert.ok((await late).length > 0);
    assert.equal(zipResolves(), 2);
  });
});

describe("gesla parse", () => {
  it("maps GESLA's QC and use flags, and drops missing values", () => {
    // Real lines from Cape Dundas, Cuxhaven (WSV and BfG), Cape d'Or and Cape Disappointment.
    const text = [
      "# NULL VALUE -99.9999",
      "1982/03/07 19:00:00   0.3300 1 1",
      "2015/06/01 00:00:00   6.1827 0 1",
      "1917/12/28 23:00:00  -1.0000 4 0",
      "1970/01/01 04:00:00   2.3900 3 0",
      "2015/01/01 01:00:00 -99.9999 5 0",
      "2015/01/01 02:00:00 NaN 1 1",
      "2015/01/01 03:00:00 Infinity 1 1",
      "2015/01/01 04:00:00 1.2.3 1 1",
      "",
    ].join("\n");
    const r = gesla.parse(text, "x", null);
    assert.deepEqual(
      [...r.times].map((t, i) => [iso(t), r.levels[i], r.source[i]]),
      [
        ["1917-12-28T23:00:00.000Z", -1, Flag.bad],
        ["1970-01-01T04:00:00.000Z", 2.39, Flag.suspect],
        ["1982-03-07T19:00:00.000Z", 0.33, Flag.good],
        ["2015-06-01T00:00:00.000Z", 6.1827, Flag.good],
      ],
    );
  });

  it("drops a level no gauge can read as missing, whatever its flag", () => {
    // Fill values from AWG, Cape Roberts and Arun Platform, around a real AWG value.
    const text = [
      "# NULL VALUE -99.9999",
      "2022/03/01 00:00:00 999999.0600 4 0",
      "2022/03/01 00:10:00  -0.8700 1 1",
      "2010/05/01 00:00:00 -6999.0000 1 1",
      "2014/01/01 00:00:00 -105000000000.0000 4 0",
      "",
    ].join("\n");
    const r = gesla.parse(text, "awgtg-awg-nld-cmems", null);
    assert.deepEqual(
      [...r.times].map((t, i) => [iso(t), r.levels[i]]),
      [["2022-03-01T00:10:00.000Z", -0.87]],
    );
  });
});

describe("gesla clocks", () => {
  const lines = (times: string[]) =>
    ["# NULL VALUE -99.9999", ...times.map((t) => `${t}   1.0000 0 1`), ""].join("\n");

  it("moves WSV's records only when they're hourly means", () => {
    const hourly = gesla.parse(
      lines(["2015/06/01 00:00:00", "2015/06/01 01:00:00", "2015/06/01 02:00:00"]),
      "x-1-deu-wsv",
      null,
    );
    const minutes = gesla.parse(
      lines(["2015/06/01 00:00:00", "2015/06/01 00:15:00", "2015/06/01 00:30:00"]),
      "x-1-deu-wsv",
      null,
    );
    assert.deepEqual(
      [iso(hourly.times[0]!), iso(minutes.times[0]!)],
      ["2015-06-01T00:30:00.000Z", "2015-06-01T00:00:00.000Z"],
    );
  });

  it("flags each CRMS marsh well on its record's clock, and unlinks the wells throughout", () => {
    const wells = geslaErrata.errata.filter((e) => /^gesla-crms\d{4}-marsh-well$/.test(e.id));
    assert.equal(wells.length, 11);
    for (const e of wells) {
      const file = e.id.replace(/^gesla-(crms\d{4})-marsh-well$/, "$1-$1-usa-crms");
      assert.deepEqual(e.stations, [`gesla/${file}`]);
      // Spans read on the corrected clock where the adapter moves the record.
      const site = file.slice(0, 8).toUpperCase();
      assert.equal(gesla.CRMS_EARLY.has(file), !gesla.CRMS_WELLS.has(site), e.id);
    }
    assert.deepEqual([...gesla.CRMS_WELLS].sort(), ["CRMS0090", "CRMS0128"]);
  });

  it("drops every CRMS record but the 40 an hour early and the two marsh wells", () => {
    assert.equal(isDropped("crms0151-crms0151-usa-crms"), true);
    assert.equal(isDropped("crms6304-crms6304-usa-crms"), true);
    assert.equal(isDropped("crms0002-crms0002-usa-crms"), false);
    assert.equal(isDropped("crms0148-crms0148-usa-crms"), false);
    assert.equal(isDropped("crms0090-crms0090-usa-crms"), false);
    assert.equal(isDropped("crms0128-crms0128-usa-crms"), false);
    assert.equal(isDropped("uddevalla-2541-swe-smhi"), true);
    assert.equal(isDropped("seattle-9447130-usa-noaa"), false);
    const entry = geslaErrata.errata.find((e) => e.id === "gesla-crms-wrong-site")!;
    const stations = entry.stations as string[];
    for (const id of stations) assert.ok(isDropped(id.replace(/^gesla\//, "")), id);
    assert.equal(stations.length, 298);
  });

  it("lists the same CRMS records as the erratum", () => {
    const entry = geslaErrata.errata.find((e) => e.id === "gesla-crms-hour-early")!;
    assert.deepEqual(
      [...gesla.CRMS_EARLY].sort(),
      (entry.stations as string[]).map((id) => id.replace(/^gesla\//, "")).sort(),
    );
  });

  it("moves the CRMS records the erratum lists an hour later, and no others", () => {
    const text = lines(["2012/06/01 00:00:00", "2012/06/01 01:00:00"]);
    assert.deepEqual(
      [
        "crms0002-crms0002-usa-crms",
        "crms0148-crms0148-usa-crms",
        "crms0400-crms0400-usa-crms",
      ].map((file) => iso(gesla.parse(text, file, null).times[0]!)),
      ["2012-06-01T01:00:00.000Z", "2012-06-01T01:00:00.000Z", "2012-06-01T00:00:00.000Z"],
    );
  });

  it("applies each record's clock fix, over its span", () => {
    const at = (file: string, time: string) =>
      iso(gesla.parse(lines([time]), file, null).times[0]!);
    assert.equal(at("vigo-208a-esp-uhslc_rq", "1980/06/01 00:00:00"), "1980-06-01T01:00:00.000Z");
    assert.equal(
      at("las_palmas-217c-esp-uhslc_rq", "1985/06/01 00:00:00"),
      "1985-06-01T01:00:00.000Z",
    );
    assert.equal(
      at("las_palmas-217d-esp-uhslc_rq", "1995/06/01 00:00:00"),
      "1995-06-01T00:00:00.000Z",
    );
    assert.equal(at("cruz-cruz-esp-ieo", "1985/06/01 00:00:00"), "1985-06-01T01:00:00.000Z");
    assert.equal(at("cruz-cruz-esp-ieo", "2000/06/01 00:00:00"), "2000-06-01T00:00:00.000Z");
    assert.equal(at("vigo-vigo-esp-ieo", "1980/06/01 00:00:00"), "1980-06-01T00:00:00.000Z");
    assert.equal(
      at("progreso_yuc-721a-mex-uhslc_rq", "1982/06/01 00:00:00"),
      "1982-05-31T18:00:00.000Z",
    );
    assert.equal(
      at("scott_base_antarctica-scot-nzl-ttw", "2020/06/01 00:00:00"),
      "2020-05-31T12:00:00.000Z",
    );
    assert.equal(
      at("biscaynebay_s21_t-s21_t-usa-sfwmd", "2005/06/01 00:00:00"),
      "2005-06-01T05:00:00.000Z",
    );
    // Queensland's records end 2019 at local midnight, 13:50 UTC, and resume on AEST.
    assert.equal(
      at("cape_ferguson-h033007a-aus-bom", "2019/12/31 13:50:00"),
      "2019-12-31T13:50:00.000Z",
    );
    assert.equal(
      at("cape_ferguson-h033007a-aus-bom", "2020/01/01 00:00:00"),
      "2019-12-31T14:00:00.000Z",
    );
    // From 2020 a label on day 1 to 12 has its day and month swapped: 2025/06/01 is 6 January.
    assert.equal(
      at("thursday_island-h057022b-aus-bom", "2025/06/01 10:00:00"),
      "2025-01-06T00:00:00.000Z",
    );
    assert.equal(
      at("thursday_island-h057022b-aus-bom", "2025/06/13 10:00:00"),
      "2025-06-13T00:00:00.000Z",
    );
    assert.equal(
      at("cape_ferguson-h033007a-aus-bom", "2020/03/01 00:00:00"),
      "2020-01-02T14:00:00.000Z",
    );
    assert.equal(
      at("cape_ferguson-h033007a-aus-bom", "2020/12/12 23:50:00"),
      "2020-12-12T13:50:00.000Z",
    );
    // Before 2020, and in other records, dates are kept.
    assert.equal(
      at("cape_ferguson-h033007a-aus-bom", "2019/03/01 00:00:00"),
      "2019-03-01T00:00:00.000Z",
    );
    assert.equal(
      at("scott_base_antarctica-scot-nzl-ttw", "2020/03/01 00:00:00"),
      "2020-02-29T12:00:00.000Z",
    );
  });

  it("joins Queensland's swapped days into one series with no repeated time", () => {
    const times: string[] = [];
    for (let t = Date.UTC(2020, 0, 1); t < Date.UTC(2021, 0, 1); t += 600_000) {
      const d = new Date(t);
      const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()];
      // GESLA's label for the AEST time t: day and month swapped when the day is 12 or less.
      const [lm, ld] = day <= 12 ? [day, m] : [m, day];
      const p = (n: number) => String(n).padStart(2, "0");
      times.push(`${y}/${p(lm)}/${p(ld)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:00`);
    }
    times.sort();
    const parsed = gesla.parse(lines(times), "cape_ferguson-h033007a-aus-bom", null).times;
    assert.equal(parsed.length, times.length);
    for (let i = 1; i < parsed.length; i++) assert.equal(parsed[i]! - parsed[i - 1]!, 600_000);
    assert.equal(iso(parsed[0]!), "2019-12-31T14:00:00.000Z");
  });

  it("moves Scott Base's record an hour more over the stretch its logger was on UTC+13", () => {
    const at = (time: string) =>
      iso(gesla.parse(lines([time]), "scott_base_antarctica-scot-nzl-ttw", null).times[0]!);
    assert.equal(at("2023/11/24 23:59:00"), "2023-11-24T11:59:00.000Z");
    assert.equal(at("2023/11/25 00:00:00"), "2023-11-24T11:00:00.000Z");
    assert.equal(at("2024/10/28 23:59:00"), "2024-10-28T10:59:00.000Z");
    assert.equal(at("2024/10/29 00:00:00"), "2024-10-28T12:00:00.000Z");
    assert.equal(at("2024/11/01 00:00:00"), "2024-10-31T12:00:00.000Z");
  });

  it("moves exactly the records each clock erratum lists, by its hours", () => {
    const hours: Record<string, number> = {
      "gesla-hong-kong-hour-early": 1,
      "gesla-crms-hour-early": 1,
      "gesla-spain-uhslc-hour-early": 1,
      "gesla-santa-cruz-de-la-palma-hour-early": 1,
      "gesla-progreso-uhslc-721a-six-hours-late": -6,
      "gesla-scott-base-ttw-nzst": -12,
      "gesla-queensland-2020-aest": -10,
      "gesla-sfwmd-est": 5,
    };
    const listed = new Set<string>();
    for (const [id, h] of Object.entries(hours)) {
      const entry = geslaErrata.errata.find((e) => e.id === id)!;
      for (const station of entry.stations as string[]) {
        const file = station.replace(/^gesla\//, "");
        listed.add(file);
        assert.equal(gesla.clockOf(file)?.hours, h, station);
      }
    }
    for (const file of Object.keys(gesla.CLOCK)) assert.ok(listed.has(file), file);
    // Only the Queensland records have their day and month swapped.
    const queensland = (
      geslaErrata.errata.find((e) => e.id === "gesla-queensland-2020-aest")!.stations as string[]
    ).map((s) => s.replace(/^gesla\//, ""));
    assert.deepEqual(
      Object.keys(gesla.CLOCK).filter((file) => gesla.CLOCK[file]!.dayMonth),
      queensland,
    );
  });

  it("refuses a record off UTC, but keeps Wewak's, which only says it is", () => {
    const text = "# TIME ZONE HOURS 1\n" + lines(["1990/01/01 00:00:00"]);
    assert.throws(() => gesla.parse(text, "x-1-png-bom", null), /on UTC1/);
    assert.equal(
      iso(gesla.parse(text, "wewak-56070-png-bom", null).times[0]!),
      "1990-01-01T00:00:00.000Z",
    );
  });
});

describe("datumJumps", () => {
  const DAY = 86_400_000;
  /** Hourly levels: a tide on `base`, with `step` added from `at` days on. */
  const series = (days: number, base: number, step: number, at: number) => {
    const times: number[] = [];
    const levels: number[] = [];
    for (let h = 0; h < days * 24; h++) {
      times.push(h * 3_600_000);
      levels.push(base + Math.sin(h / 1.98) + (h >= at * 24 ? step : 0));
    }
    return {
      times: Float64Array.from(times),
      levels: Float64Array.from(levels),
      source: new Uint8Array(times.length),
    };
  };

  it("leaves stored fill values out of requalify's jump search", async () => {
    const { times, levels } = series(200, 2, 0, 0);
    // 30 days of Cape Roberts' −6,999 m, flagged good, as the store may still hold them.
    const rows = [...times].map((time, i) => ({
      time,
      level: i >= 150 * 24 && i < 180 * 24 ? -6999 : levels[i]!,
      flag: Flag.good,
      source_flag: Flag.good,
    }));
    const station = {
      source_id: "cape_roberts-robt-nzl-ttw",
      kind: "coastal",
      record_start: "1970-01-01T00:00:00Z",
      record_end: "1970-07-19T00:00:00Z",
    } as unknown as Station;
    assert.deepEqual(
      await gesla.source.suspect!(station, async function* () {
        yield rows;
      }),
      [],
    );
  });

  it("leaves an erratum's erratic span out of the jump search, so it doesn't flag the sound values around it", async () => {
    const { times, levels } = series(200, 2, 0, 0);
    // 30 days of readings up to 10 m high, erratic as Holyhead's readings are in February 2026.
    const [from, to] = [100 * DAY, 130 * DAY];
    const rows = [...times].map((time, i) => ({
      time,
      level: time >= from && time < to ? levels[i]! + 5 * (1 + Math.sin(i / 7)) : levels[i]!,
      flag: Flag.good,
      source_flag: Flag.good,
    }));
    const station = {
      id: "gesla/holyhead-hol-gbr-cmems",
      source_id: "holyhead-hol-gbr-cmems",
      kind: "coastal",
      record_start: "1970-01-01T00:00:00Z",
      record_end: "1970-07-19T00:00:00Z",
    } as unknown as Station;
    const record = async function* () {
      yield rows;
    };
    // Without the erratum, the rule flags the erratic readings in segments of its own.
    assert.notDeepEqual(await gesla.source.suspect!(station, record), [[from, to]]);
    const erratum = {
      id: "test-erratic",
      source: "gesla",
      stations: [station.id],
      since: new Date(from).toISOString().slice(0, 10),
      until: new Date(to).toISOString().slice(0, 10),
      handling: "flagged",
    } as unknown as Erratum;
    assert.deepEqual(await withErrata(gesla.source, [erratum]).suspect!(station, record), [
      [from, to],
    ]);
  });

  it("returns the shorter side of a jump", () => {
    assert.deepEqual(gesla.datumJumps(series(200, 2, 1.5, 150)), [[150 * DAY, Infinity]]);
    assert.deepEqual(gesla.datumJumps(series(200, 2, -1.5, 40)), [[-Infinity, 40 * DAY]]);
  });

  it("finds a jump partway through a day", () => {
    assert.deepEqual(gesla.datumJumps(series(200, 2, 1, 100.5)).length, 1);
  });

  it("finds a jump within a month of a record's end", () => {
    assert.deepEqual(gesla.datumJumps(series(200, 2, 1.5, 190)), [[190 * DAY, Infinity]]);
  });

  it("leaves a shift smaller than JUMP_M alone", () => {
    assert.deepEqual(gesla.datumJumps(series(200, 2, gesla.JUMP_M * 0.9, 100)), []);
  });
});

describe("hourlyMeans", () => {
  it("marks WSV's records, as the stored list holds them, and no other", () => {
    // The adapter lists no interval; publish fills it in `stations.parquet` only.
    const means = (source_id: string) =>
      gesla.source.hourlyMeans!({ source_id, interval_s: null } as Station);
    assert.equal(means("cuxhavensteubenhft-5990020-deu-wsv"), true);
    assert.equal(means("cuxhaven_steubenhoft-cux-deu-bfg"), false);
  });
});
