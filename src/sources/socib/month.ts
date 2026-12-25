import { whole, type Series } from "./release.ts";

/** Bytes a netCDF-3 value of each type takes: byte, char, short, int, float, double. */
const SIZE = [0, 1, 1, 2, 4, 4, 8];

interface Variable {
  type: number;
  begin: number;
  /** Bytes a record takes, or the whole variable where it has no records. */
  size: number;
  record: boolean;
  /** Its first dimension's length where that is fixed, 1 for a scalar. */
  length: number;
  units?: string;
}

const pad = (bytes: number) => Math.ceil(bytes / 4) * 4;

/** The header of a netCDF-3 classic file, which is all SOCIB serves (Unidata's File Format Specification, appendix B). */
function header(file: Buffer): { records: number; variables: Map<string, Variable> } {
  if (file.toString("latin1", 0, 4) !== "CDF\x01")
    throw new Error("SOCIB's file isn't netCDF-3 classic");
  let at = 4;
  const int = () => file.readInt32BE((at += 4) - 4);
  const text = (length: number) => {
    const s = file.toString("utf8", at, at + length);
    at += pad(length);
    return s;
  };
  /** A list's length, after its tag. */
  const count = () => {
    int();
    return int();
  };
  /** An attribute list, of which only `units` is kept. */
  const units = () => {
    let found: string | undefined;
    for (let n = count(); n > 0; n--) {
      const name = text(int());
      const type = int();
      const value = text(int() * SIZE[type]!);
      if (name === "units") found = value;
    }
    return found;
  };
  const records = int();
  const lengths: number[] = [];
  for (let n = count(); n > 0; n--) {
    text(int());
    lengths.push(int());
  }
  units();
  const variables = new Map<string, Variable>();
  for (let n = count(); n > 0; n--) {
    const name = text(int());
    const dims = Array.from({ length: int() }, int);
    const unit = units();
    const type = int();
    const size = int();
    const length = dims.length ? lengths[dims[0]!]! : 1;
    variables.set(name, {
      type,
      size,
      begin: int(),
      length,
      // The unlimited dimension has length 0.
      record: length === 0,
      units: unit,
    });
  }
  return { records, variables };
}

export interface Month extends Series {
  lat: number;
  lon: number;
}

/** A file shorter than its header says, as one is while SOCIB adds to it. */
export class CutShort extends Error {}

/** A file with no sea level variable. */
export class NoLevels extends Error {}

/** One of SOCIB's monthly L1 files: UTC times, sea level and its flags, and where SOCIB puts the gauge. */
export function readMonth(file: Buffer): Month {
  const { records, variables } = header(file);
  const stride = [...variables.values()].reduce((sum, v) => sum + (v.record ? v.size : 0), 0);
  const find = (name: string, type: number, units?: string): Variable => {
    const v = variables.get(name);
    if (!v || v.type !== type || v.units !== units)
      throw new Error(`SOCIB's file has no ${name}${units ? ` in ${units}` : ""}`);
    return v;
  };
  // SOCIB's older files fix the length of time, which lays each variable out whole, and the others leave it unlimited.
  const values = <T>(v: Variable, read: (at: number) => T): T[] =>
    Array.from({ length: v.record ? records : v.length }, (_, i) =>
      read(v.begin + i * (v.record ? stride : SIZE[v.type]!)),
    );
  const series = (v: Variable) => Float64Array.from(values(v, (at) => file.readDoubleBE(at)));
  const end = Math.max(
    ...[...variables.values()].map((v) => v.begin + v.size + (v.record ? records - 1 : 0) * stride),
  );
  if (file.length !== end)
    throw new (file.length < end ? CutShort : Error)(
      `SOCIB's file has ${file.length} bytes, not the ${end} its header gives`,
    );
  if (!variables.has("SLEV")) throw new NoLevels("SOCIB's file has no SLEV");
  const time = find("time", 6, "seconds since 1970-01-01 00:00:00");
  const level = find("SLEV", 6, "m");
  const qc = find("QC_SLEV", 1);
  if (!(time.record ? records : time.length)) throw new Error("SOCIB's file holds no times");
  return whole({
    time: series(time).map((s) => s * 1000),
    level: series(level),
    qc: Uint8Array.from(values(qc, (at) => file[at]!)),
    lat: file.readDoubleBE(find("LAT", 6, "degree_north").begin),
    lon: file.readDoubleBE(find("LON", 6, "degree_east").begin),
  });
}
