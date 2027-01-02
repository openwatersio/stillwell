import { readErrata, withErrata, type ErrataFile } from "../errata.ts";
import type { Observation, Source } from "../schema.ts";
import { Dropped, leaveOut, sweepDrops, tallying } from "../span.ts";
import { source as bodc } from "./bodc/index.ts";
import { source as bom } from "./bom/index.ts";
import { source as bsh } from "./bsh/index.ts";
import { source as cco } from "./cco/index.ts";
import { source as cdec } from "./cdec/index.ts";
import { source as cmems } from "./cmems/index.ts";
import { source as coops } from "./coops/index.ts";
import { source as crms } from "./crms/index.ts";
import { source as dmi } from "./dmi/index.ts";
import { source as dwr } from "./dwr/index.ts";
import { source as ea } from "./ea/index.ts";
import { source as wateroffice } from "./eccc-wateroffice/index.ts";
import { source as eccc } from "./eccc/index.ts";
import { source as gesla } from "./gesla/index.ts";
import { source as imasTasmania } from "./imas-tasmania/index.ts";
import { source as imgw } from "./imgw/index.ts";
import { source as ispra } from "./ispra/index.ts";
import { source as iwls } from "./iwls/index.ts";
import { source as jma } from "./jma/index.ts";
import { source as jodc } from "./jodc/index.ts";
import { source as kartverket } from "./kartverket/index.ts";
import { source as keskkonnaagentuur } from "./keskkonnaagentuur/index.ts";
import { source as linz } from "./linz/index.ts";
import { source as marineInstitute } from "./marine-institute/index.ts";
import { source as meds } from "./meds/index.ts";
import { source as pegelonline } from "./pegelonline/index.ts";
import { source as qld } from "./qld/index.ts";
import { source as refmar } from "./refmar/index.ts";
import { source as rws } from "./rws/index.ts";
import { source as sepa } from "./sepa/index.ts";
import { source as sfwmd } from "./sfwmd/index.ts";
import { source as smhi } from "./smhi/index.ts";
import { source as socib } from "./socib/index.ts";
import { source as uhslc } from "./uhslc/index.ts";
import { source as unam } from "./unam/index.ts";
import { source as usace } from "./usace/index.ts";
import { source as usgs } from "./usgs/index.ts";
import bodcErrata from "./bodc/errata.ts";
import bomErrata from "./bom/errata.ts";
import ccoErrata from "./cco/errata.ts";
import cdecErrata from "./cdec/errata.ts";
import cmemsErrata from "./cmems/errata.ts";
import coopsErrata from "./coops/errata.ts";
import crmsErrata from "./crms/errata.ts";
import dmiErrata from "./dmi/errata.ts";
import dwrErrata from "./dwr/errata.ts";
import eaErrata from "./ea/errata.ts";
import geslaErrata from "./gesla/errata.ts";
import imasTasmaniaErrata from "./imas-tasmania/errata.ts";
import imgwErrata from "./imgw/errata.ts";
import ispraErrata from "./ispra/errata.ts";
import jmaErrata from "./jma/errata.ts";
import jodcErrata from "./jodc/errata.ts";
import kartverketErrata from "./kartverket/errata.ts";
import keskkonnaagentuurErrata from "./keskkonnaagentuur/errata.ts";
import linzErrata from "./linz/errata.ts";
import marineInstituteErrata from "./marine-institute/errata.ts";
import medsErrata from "./meds/errata.ts";
import pegelonlineErrata from "./pegelonline/errata.ts";
import qldErrata from "./qld/errata.ts";
import refmarErrata from "./refmar/errata.ts";
import rwsErrata from "./rws/errata.ts";
import sepaErrata from "./sepa/errata.ts";
import sfwmdErrata from "./sfwmd/errata.ts";
import smhiErrata from "./smhi/errata.ts";
import socibErrata from "./socib/errata.ts";
import uhslcErrata from "./uhslc/errata.ts";
import usaceErrata from "./usace/errata.ts";
import usgsErrata from "./usgs/errata.ts";
import { sourceIdProblem } from "./ids.ts";

const adapters: Record<string, Source> = {
  bodc,
  bom,
  bsh,
  cco,
  cdec,
  cmems,
  coops,
  crms,
  dmi,
  dwr,
  ea,
  eccc,
  "eccc-wateroffice": wateroffice,
  gesla,
  "imas-tasmania": imasTasmania,
  imgw,
  ispra,
  iwls,
  jma,
  jodc,
  kartverket,
  keskkonnaagentuur,
  linz,
  "marine-institute": marineInstitute,
  meds,
  pegelonline,
  qld,
  refmar,
  rws,
  sepa,
  sfwmd,
  smhi,
  socib,
  uhslc,
  unam,
  usace,
  usgs,
};

for (const [id, source] of Object.entries(adapters)) {
  const problem = sourceIdProblem(id);
  if (problem) throw new Error(`Not a source ID: ${problem}`);
  if (source.metadata.id !== id)
    throw new Error(`${id}'s adapter says its ID is ${source.metadata.id}`);
}

/**
 * Each source's `errata.ts`, imported rather than read so the registry needs
 * no file system. A source that starts one adds it here; a test checks that
 * every file is.
 */
export const errataFiles: Record<string, ErrataFile> = {
  bodc: bodcErrata,
  bom: bomErrata,
  cco: ccoErrata,
  cdec: cdecErrata,
  cmems: cmemsErrata,
  coops: coopsErrata,
  crms: crmsErrata,
  dmi: dmiErrata,
  dwr: dwrErrata,
  ea: eaErrata,
  gesla: geslaErrata,
  "imas-tasmania": imasTasmaniaErrata,
  imgw: imgwErrata,
  ispra: ispraErrata,
  jma: jmaErrata,
  jodc: jodcErrata,
  kartverket: kartverketErrata,
  keskkonnaagentuur: keskkonnaagentuurErrata,
  linz: linzErrata,
  "marine-institute": marineInstituteErrata,
  meds: medsErrata,
  pegelonline: pegelonlineErrata,
  qld: qldErrata,
  refmar: refmarErrata,
  rws: rwsErrata,
  sepa: sepaErrata,
  sfwmd: sfwmdErrata,
  smhi: smhiErrata,
  socib: socibErrata,
  uhslc: uhslcErrata,
  usace: usaceErrata,
  usgs: usgsErrata,
};

/** Every source's errata and questions, and what's wrong with any, which `publish` and the tests fail on. */
export const {
  errata,
  questions,
  problems: errataProblems,
} = readErrata(errataFiles, Object.keys(adapters));

/**
 * `source` with every observed level it fetches outside `SPAN_M` left out, since no
 * gauge reads one: it's a fill value or junk, missing rather than a bad value
 * (errata `usace-fill-values`, `cdec-fill-values`, `usgs-fill-values` and
 * `pegelonline-fill-values`, and GESLA's and CMEMS's, whose adapters drop them too).
 */
export function withinSpan(source: Source): Source {
  const keep = (rows: Observation[]) => leaveOut(rows);
  const { observations, recent } = source;
  return {
    ...source,
    ...(observations && {
      observations: async (station, start, end, file) =>
        keep(await observations(station, start, end, file)),
    }),
    ...(recent && {
      recent: async (stations, start, end) => {
        const answer = await recent(stations, start, end);
        const out = new Map<string, Observation[] | Error>();
        const by = new Map<string, Dropped>();
        for (const [id, rows] of answer) {
          if (rows instanceof Error) out.set(id, rows);
          else {
            // Each station's own, so a poller can say which one sent only fill.
            const { result, dropped } = await tallying(async () => keep(rows));
            out.set(id, result);
            if (dropped.count) by.set(id, dropped);
          }
        }
        sweepDrops.set(out, by);
        return out;
      },
    }),
  };
}

/** Every adapter, by source ID, with its errata's spans flagged and levels outside `SPAN_M` left out. */
export const sources: Record<string, Source> = Object.fromEntries(
  Object.entries(adapters).map(([id, source]) => [id, withinSpan(withErrata(source, errata))]),
);

export function sourceOf(id: string): Source {
  const source = sources[id];
  if (!source)
    throw new Error(`Unknown source ${id}; expected one of ${Object.keys(sources).join(", ")}`);
  return source;
}
