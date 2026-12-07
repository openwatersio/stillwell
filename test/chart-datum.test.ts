import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHART_DATUMS, chartDatum, isBaltic } from "../src/chart-datum/index.ts";

describe("isBaltic", () => {
  const cases: [string, number, number, boolean][] = [
    ["Norderney, North Sea", 53.7, 7.15, false],
    ["Cuxhaven, North Sea", 53.87, 8.72, false],
    ["Glückstadt on the Elbe", 53.79, 9.42, false],
    ["Flensburg", 54.8, 9.43, true],
    ["Kiel", 54.32, 10.14, true],
    ["Warnemünde", 54.18, 12.08, true],
    // The gauge at the harbor mouth. Gauges up the Göta älv are outside the sea area, and Sweden's
    // own datum covers them.
    ["Gothenburg Torshamnen, Kattegat", 57.6847, 11.7906, true],
    ["Stockholm", 59.32, 18.08, true],
    ["Esbjerg, North Sea", 55.47, 8.44, false],
    // Denmark's inner waters are charted to DVR90, and the low-water datums start in the Skagerrak.
    // Skagen's harbor is on the Kattegat's side of the line from Skagen to Paternoster.
    ["Aarhus, Kattegat", 56.15, 10.22, true],
    ["Frederikshavn, Kattegat", 57.44, 10.55, true],
    ["Skagen, on the Kattegat's side", 57.72, 10.59, true],
    ["Hirtshals, Skagerrak", 57.6, 9.96, false],
    ["Oslo, Skagerrak", 59.91, 10.75, false],
    // The Limfjord is inner Danish water and no sea area of S-23.
    ["Aalborg, Limfjord", 57.05, 9.92, true],
    ["Thyborøn, the Limfjord's North Sea entrance", 56.7, 8.22, false],
    ["Hanstholm, North Sea", 57.12, 8.6, false],
    // Gauges up an estuary, within the tolerance of a sea area's shore or beyond it.
    ["Lübeck, up the Trave", 53.893, 10.703, true],
    ["Hamburg St. Pauli, on the Elbe", 53.547, 9.972, false],
  ];
  for (const [name, lat, lon, expected] of cases)
    it(`${expected ? "takes" : "leaves out"} ${name}`, () => {
      assert.equal(isBaltic(lat, lon), expected);
    });
});

describe("chartDatum", () => {
  const all = new Set(["MSL", "MLW", "MLLW", "MLWS", "LAT", "LLWLT", "NLLW", "ALLW", "TLT"]);

  it("is a country's own datum where it has one", () => {
    assert.equal(chartDatum("US", all, 40, -74), "MLLW");
    assert.equal(chartDatum("CA", all, 49, -123), "LLWLT");
    assert.equal(chartDatum("JP", all, 35, 139.8), "NLLW");
    assert.equal(chartDatum("IT", all, 45.4, 12.4), "MLWS");
    assert.equal(chartDatum("NO", new Set(["CD", "LAT"]), 60.4, 5.3), "CD");
  });

  it("is MLLW in the United States' territories, as on NOAA's charts", () => {
    for (const code of ["PR", "VI", "GU", "AS", "MP", "UM"])
      assert.equal(CHART_DATUMS[code], "MLLW");
    assert.equal(chartDatum("PR", all, 18.46, -66.12), "MLLW");
  });

  it("is LAT for a country with none of its own, and none for a station with no country", () => {
    assert.equal(chartDatum("GB", all, 51, 0), "LAT");
    assert.equal(chartDatum(null, all, 51, 0), null);
  });

  it("is none in Chile, whose chart datum no set holds", () => {
    assert.equal(chartDatum("CL", all, -23.65, -70.4), null);
  });

  it("is the country's height system in the Baltic's seas, and LAT on the same country's North Sea coast", () => {
    const systems = new Set([...all, "NHN", "DVR90", "RH2000"]);
    assert.equal(chartDatum("DE", systems, 54.32, 10.14), "NHN");
    assert.equal(chartDatum("DE", systems, 53.87, 8.72), "LAT");
    assert.equal(chartDatum("DK", systems, 56.15, 10.22), "DVR90");
    assert.equal(chartDatum("DK", systems, 55.47, 8.44), "LAT");
    // Sweden charts every coast to RH 2000, the Skagerrak's too.
    assert.equal(chartDatum("SE", systems, 59.32, 18.08), "RH2000");
    assert.equal(chartDatum("SE", systems, 58.35, 11.22), "RH2000");
  });

  it("is never a fitted mean or LAT in the Baltic's seas", () => {
    assert.equal(chartDatum("SE", all, 59.32, 18.08), null);
    assert.equal(chartDatum("DE", all, 54.32, 10.14), null);
    // Finland's N2000 is a height system no station has an offset to.
    assert.equal(chartDatum("FI", new Set([...all, "RH2000"]), 60.15, 24.96), null);
    assert.equal(chartDatum(null, all, 59.32, 18.08), null);
  });

  it("is none where the station has no offset to its country's, in place of another", () => {
    assert.equal(chartDatum("CA", new Set(["MSL", "MLW", "LAT"]), 49, -123), null);
    assert.equal(chartDatum("GB", new Set(["MSL"]), 51, 0), null);
  });
});
