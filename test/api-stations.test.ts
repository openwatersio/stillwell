import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCatalog, type Catalog } from "../src/api/catalog.ts";
import { apiHandler, type LevelsData } from "../src/api/handler.ts";
import { listStations, parseStations, stationsKey } from "../src/api/stations.ts";

const PATH = "/water-levels/stations";

function row(id: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    source: id.split("/")[0],
    name: id,
    lat: 47.6026,
    lon: -122.3393,
    country_code: "US",
    kind: "coastal",
    status: "active",
    live: true,
    first: "1898-01-01T00:00:00Z",
    last: "2026-11-13T11:54:00Z",
    preferred: id,
    datum: "STND",
    commercial_use: true,
    attribution: "NOAA National Ocean Service",
    tide_station: null,
    min_interval_s: 360,
    interval_s: 360,
    products: ["levels"],
    epoch_ids: [1],
    since: [null],
    until: [null],
    to_current: [0],
    state: ["open"],
    ...fields,
  };
}

// One gauge at Seattle with four series, two of which `levels` refuses, and stations elsewhere.
const catalog = (): Catalog =>
  buildCatalog(
    [
      row("uhslc/057", { tide_station: "noaa/9447130", preferred: "coops/9447130", live: false }),
      row("ioc/seat", { tide_station: "noaa/9447130", preferred: "coops/9447130" }),
      row("gesla/seattle", {
        tide_station: "noaa/9447130",
        preferred: "coops/9447130",
        live: false,
      }),
      row("coops/9447130", { name: "Seattle", tide_station: "noaa/9447130", live: false }),
      row("barred/seattle", { tide_station: "noaa/9447130", commercial_use: false }),
      row("bare/seattle", { tide_station: "noaa/9447130", products: ["predictions"] }),
      row("coops/9410170", { tide_station: "noaa/9410170" }),
      row("coops/8418150", { status: "inactive", live: false }),
      row("usgs/01646500", { kind: "river", country_code: null }),
      row("rws/hoekvanholland", { kind: "estuary", live: false }),
    ],
    [],
  );

// A gauge whose preferred series carries no tide station of its own, and an unlinked station on the same one.
const gauge = (fields: Record<string, unknown> = {}): Catalog =>
  buildCatalog(
    [
      row("uhslc/y", {
        tide_station: "noaa/z",
        preferred: "linz/x",
        same_as: ["linz/x", "gesla/x"],
      }),
      // As `publish` writes a gauge: a station with no record of its own carries its gauge's.
      row("linz/x", {
        tide_station: "noaa/z",
        same_as: ["uhslc/y", "gesla/x"],
        live: false,
        ...fields,
      }),
      row("gesla/x", {
        tide_station: "noaa/z",
        preferred: "linz/x",
        same_as: ["linz/x", "uhslc/y"],
        live: false,
      }),
      row("ioc/z", { tide_station: "noaa/z" }),
      row("jodc/z", { tide_station: "noaa/z", preferred: "bom/z", commercial_use: false }),
      row("bom/z", { tide_station: "noaa/z", same_as: ["jodc/z"], live: false }),
      // A gauge whose stations name different records: the preferred one has its own.
      row("uhslc/w", { tide_station: "ticon/w", preferred: "coops/w", same_as: ["coops/w"] }),
      row("coops/w", { tide_station: "noaa/w", same_as: ["uhslc/w"] }),
      row("linz/other", { live: false }),
    ],
    [],
  );

const ids = (search: string, list: Catalog = catalog()): string[] => {
  const listed = listStations(list, new URLSearchParams(search));
  assert.ok("stations" in listed, JSON.stringify(listed));
  return listed.stations.map((s) => s.id);
};

const refused = (search: string): string[] => {
  const listed = listStations(catalog(), new URLSearchParams(search));
  assert.ok("errors" in listed, `${search} was answered`);
  return listed.errors.map((e) => e.path);
};

describe("listStations", () => {
  it("lists the station a tide station names, with the summary's fields and no others", () => {
    const listed = listStations(catalog(), new URLSearchParams("tide_station=noaa/9410170"));
    assert.deepEqual(listed, {
      stations: [
        {
          id: "coops/9410170",
          source: "coops",
          name: "coops/9410170",
          latitude: 47.6026,
          longitude: -122.3393,
          country_code: "US",
          kind: "coastal",
          status: "active",
          live: true,
          interval_s: 360,
          first: "1898-01-01T00:00:00Z",
          last: "2026-11-13T11:54:00Z",
          tide_station: "noaa/9410170",
        },
      ],
      attribution: ["NOAA National Ocean Service"],
      notice: "Preliminary observations. Not for navigation.",
    });
  });

  it("credits each listed station's source once, in the order listed", () => {
    const credited = buildCatalog(
      [
        row("uhslc/y", {
          tide_station: "noaa/z",
          preferred: "linz/x",
          same_as: ["linz/x", "linz/w", "gesla/x"],
          attribution: "UHSLC",
        }),
        row("linz/x", { same_as: ["uhslc/y", "gesla/x", "linz/w"], attribution: "LINZ" }),
        row("linz/w", { preferred: "linz/x", attribution: "LINZ" }),
        row("gesla/x", { preferred: "linz/x", attribution: "", live: false }),
        row("rws/elsewhere", { attribution: "Rijkswaterstaat" }),
      ],
      [],
    );
    const listed = listStations(credited, new URLSearchParams("tide_station=noaa/z"));
    assert.ok("stations" in listed);
    assert.deepEqual(
      listed.stations.map((s) => s.id),
      ["linz/x", "linz/w", "uhslc/y", "gesla/x"],
    );
    assert.deepEqual(listed.attribution, ["LINZ", "UHSLC"]);
  });

  it("lists nothing for a tide station no gauge is linked to", () => {
    assert.deepEqual(listStations(catalog(), new URLSearchParams("tide_station=noaa/1")), {
      stations: [],
      attribution: [],
      notice: "Preliminary observations. Not for navigation.",
    });
  });

  it("never lists a station levels would refuse: terms that bar commercial use, or no observed levels", () => {
    const all = ids("status=all&maxResults=100");
    assert.equal(all.includes("barred/seattle"), false);
    assert.equal(all.includes("bare/seattle"), false);
    assert.equal(all.length, 8);
  });

  it("puts the series a gauge prefers first, then live ones, then by ID", () => {
    assert.deepEqual(ids("tide_station=noaa/9447130"), [
      "coops/9447130",
      "ioc/seat",
      "gesla/seattle",
      "uhslc/057",
    ]);
  });

  it("lists every series of the gauges a tide station is linked to, each once, their preferred first", () => {
    assert.deepEqual(ids("tide_station=noaa/z", gauge()), [
      "ioc/z",
      "bom/z",
      "linz/x",
      "uhslc/y",
      "gesla/x",
    ]);
    const listed = listStations(gauge(), new URLSearchParams("tide_station=noaa/z"));
    assert.ok("stations" in listed);
    assert.deepEqual(
      listed.stations.map((s) => s.tide_station),
      ["noaa/z", "noaa/z", "noaa/z", "noaa/z", "noaa/z"],
    );
  });

  it("lists a gauge's preferred series first even when it names a different record", () => {
    const listed = listStations(gauge(), new URLSearchParams("tide_station=ticon/w"));
    assert.ok("stations" in listed);
    assert.deepEqual(
      listed.stations.map((s) => [s.id, s.tide_station]),
      [
        ["coops/w", "noaa/w"],
        ["uhslc/w", "ticon/w"],
      ],
    );
    // Asked the other way, only the station that names that record seeds the gauge, and both are listed again.
    assert.deepEqual(ids("tide_station=noaa/w", gauge()), ["coops/w", "uhslc/w"]);
  });

  it("applies the other filters to each series of the gauge", () => {
    assert.deepEqual(ids("tide_station=noaa/z&source=linz", gauge()), ["linz/x"]);
    assert.deepEqual(ids("tide_station=noaa/z&live=true", gauge()), ["ioc/z", "uhslc/y"]);
    assert.deepEqual(ids("tide_station=noaa/z&maxResults=2", gauge()), ["ioc/z", "bom/z"]);
  });

  it("leaves out an inactive preferred series unless status is all, which lists it first", () => {
    const inactive = gauge({ status: "inactive" });
    assert.deepEqual(ids("tide_station=noaa/z&source=linz", inactive), []);
    assert.deepEqual(ids("tide_station=noaa/z&status=all", inactive).slice(0, 3), [
      "ioc/z",
      "bom/z",
      "linz/x",
    ]);
  });

  it("never lists a station that holds no values yet", () => {
    const empty = gauge({ first: null, last: null });
    assert.deepEqual(ids("tide_station=noaa/z&status=all", empty), [
      "ioc/z",
      "bom/z",
      "uhslc/y",
      "gesla/x",
    ]);
    assert.deepEqual(ids("source=linz&status=all", empty), ["linz/other"]);
  });

  it("filters by source, kind and live", () => {
    assert.deepEqual(ids("source=coops"), ["coops/9410170", "coops/9447130"]);
    assert.deepEqual(ids("source=nope"), []);
    assert.deepEqual(ids("kind=river"), ["usgs/01646500"]);
    assert.deepEqual(ids("kind=estuary"), ["rws/hoekvanholland"]);
    assert.deepEqual(ids("live=true&tide_station=noaa/9447130"), ["ioc/seat"]);
    assert.deepEqual(ids("live=false&source=coops"), ids("source=coops"));
  });

  it("lists active stations unless status is all", () => {
    assert.deepEqual(ids("source=coops&status=active"), ids("source=coops"));
    assert.deepEqual(ids("source=coops&status=all"), [
      "coops/9410170",
      "coops/8418150",
      "coops/9447130",
    ]);
  });

  it("returns 10 stations unless maxResults asks for another number, 1 to 100", () => {
    const many = buildCatalog(
      Array.from({ length: 120 }, (_, i) => row(`coops/${String(i).padStart(3, "0")}`)),
      [],
    );
    const count = (search: string) => {
      const listed = listStations(many, new URLSearchParams(search));
      assert.ok("stations" in listed);
      return listed.stations.length;
    };
    assert.equal(count(""), 10);
    assert.equal(count("maxResults=1"), 1);
    assert.equal(count("maxResults=100"), 100);
    for (const bad of ["0", "101", "ten", "1.5", "-1", "1e1"])
      assert.deepEqual(refused(`maxResults=${bad}`), ["maxResults"], bad);
  });

  it("combines filters", () => {
    assert.deepEqual(ids("tide_station=noaa/9447130&source=uhslc&kind=coastal&status=all"), [
      "uhslc/057",
    ]);
    assert.deepEqual(ids("tide_station=noaa/9447130&source=coops&live=true"), []);
    assert.deepEqual(ids("tide_station=noaa/9447130&maxResults=2"), ["coops/9447130", "ioc/seat"]);
  });

  it("refuses the filters it doesn't serve yet, naming each", () => {
    for (const name of ["query", "latitude", "longitude", "maxDistance", "bbox"]) {
      const listed = listStations(catalog(), new URLSearchParams(`${name}=1`));
      assert.ok("errors" in listed, name);
      assert.deepEqual(listed.errors, [{ path: name, message: `${name} isn't served yet` }]);
    }
    assert.deepEqual(refused("latitude=47.6&longitude=-122.3&tide_station=noaa/9447130"), [
      "latitude",
      "longitude",
    ]);
  });

  it("refuses a status, kind or live it doesn't know, and a filter given twice", () => {
    assert.deepEqual(refused("status=inactive"), ["status"]);
    assert.deepEqual(refused("kind=ocean"), ["kind"]);
    assert.deepEqual(refused("kind=constructor"), ["kind"]);
    assert.deepEqual(refused("live=yes"), ["live"]);
    assert.deepEqual(refused("source=coops&source=rws"), ["source"]);
    assert.deepEqual(refused("kind=ocean&status=some&maxResults=0").sort(), [
      "kind",
      "maxResults",
      "status",
    ]);
  });

  it("refuses a parameter it doesn't know, so a misspelled filter never lists everything", () => {
    const listed = listStations(catalog(), new URLSearchParams("tideStation=noaa/9447130"));
    assert.ok("errors" in listed);
    assert.deepEqual(listed.errors, [
      { path: "tideStation", message: "tideStation isn't a parameter of the station list" },
    ]);
    assert.deepEqual(refused("limit=1&source=coops&distance=5&foo="), ["distance", "foo", "limit"]);
    assert.deepEqual(refused("units=feet"), ["units"]);
  });

  it("refuses a tide station that isn't a source and an ID, a source that isn't a source ID, and either over 100 characters", () => {
    for (const bad of ["seattle", "noaa/", "/9447130", "noaa/9447130/x", "noaa/94 47", "noaa"])
      assert.deepEqual(refused(`tide_station=${encodeURIComponent(bad)}`), ["tide_station"], bad);
    assert.deepEqual(refused(`tide_station=noaa/${"9".repeat(96)}`), ["tide_station"]);
    assert.deepEqual(ids(`tide_station=noaa/${"9".repeat(95)}`), []);
    for (const bad of ["COOPS", "coops/9447130", "co ops", "9coops", "c".repeat(101)])
      assert.deepEqual(refused(`source=${encodeURIComponent(bad)}`), ["source"], bad);
    assert.deepEqual(ids(`source=${"c".repeat(100)}`), []);
    assert.deepEqual(ids("tide_station=ticon/aberdeen-abe_gbr.bodc~1"), []);
  });

  it("takes an empty value as none", () => {
    assert.deepEqual(ids("source=coops&kind=&status=&maxResults=&query="), ids("source=coops"));
  });
});

describe("stationsKey", () => {
  const key = (search: string) => {
    const parsed = parseStations(new URLSearchParams(search));
    assert.ok("query" in parsed, search);
    return stationsKey(parsed.query);
  };

  it("is the same whatever order the filters come in", () => {
    assert.equal(
      key("tide_station=noaa/9447130&status=all&live=true"),
      key("live=true&tide_station=noaa/9447130&status=all"),
    );
    assert.equal(
      key("source=coops&kind=river&maxResults=5&status=all&live=true&tide_station=noaa/1"),
      "kind=river&live=true&maxResults=5&source=coops&status=all&tide_station=noaa%2F1",
    );
  });

  it("leaves out a default and an empty value, so asking for either shares the copy", () => {
    assert.equal(key(""), "");
    assert.equal(key("status=active&live=false&maxResults=10&kind=&query=&bbox="), "");
    assert.equal(key("maxResults=010&source=coops"), "source=coops");
    assert.equal(key("maxResults=007"), "maxResults=7");
  });

  it("is one the handler reads back as the same request", () => {
    for (const search of [
      "",
      "tide_station=noaa/9447130",
      "source=coops&kind=coastal&live=true&status=all&maxResults=100",
    ]) {
      const again = parseStations(new URLSearchParams(key(search)));
      assert.deepEqual(again, parseStations(new URLSearchParams(search)), search);
    }
  });
});

describe("the stations route", () => {
  const data = {} as LevelsData;
  const handle = (list: Catalog | null) => apiHandler({ data, catalog: () => list });

  it("answers with the list, cached for 5 minutes", async () => {
    const answer = await handle(catalog())("GET", `${PATH}?tide_station=noaa%2F9447130`);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers["cache-control"], "public, max-age=300");
    assert.equal(answer.headers["access-control-allow-origin"], "*");
    const body = JSON.parse(answer.body) as { stations: { id: string }[] };
    assert.equal(body.stations[0]!.id, "coops/9447130");
  });

  it("answers 200 with an empty list where nothing matches", async () => {
    const answer = await handle(catalog())("GET", `${PATH}?tide_station=noaa/1`);
    assert.equal(answer.status, 200);
    assert.deepEqual(JSON.parse(answer.body), {
      stations: [],
      attribution: [],
      notice: "Preliminary observations. Not for navigation.",
    });
  });

  it("answers 400 with each bad parameter, and caches none of it", async () => {
    const answer = await handle(catalog())("GET", `${PATH}?bbox=1,2,3,4&kind=ocean`);
    assert.equal(answer.status, 400);
    assert.equal(answer.headers["cache-control"], "no-store");
    const body = JSON.parse(answer.body) as { message: string; errors: { path: string }[] };
    assert.equal(body.message, "bbox isn't served yet");
    assert.deepEqual(
      body.errors.map((e) => e.path),
      ["bbox", "kind"],
    );
  });

  it("answers HEAD as GET, refuses other methods, and is a 503 while the station list loads", async () => {
    assert.equal((await handle(catalog())("HEAD", `${PATH}?source=coops`)).status, 200);
    assert.equal((await handle(catalog())("POST", PATH)).status, 405);
    const loading = await handle(null)("GET", PATH);
    assert.equal(loading.status, 503);
    assert.equal(loading.headers["cache-control"], "no-store");
  });

  it("is not the path with a slash after it", async () => {
    assert.equal((await handle(catalog())("GET", `${PATH}/`)).status, 404);
  });
});
