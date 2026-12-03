// Fault-scan benchmark: candidate rules for sensor faults that the store's QC
// passes, run on station-years copied from the public store. Exploratory
// code for docs/qc/fault-scan-benchmark.md, not store code.
//
//   node docs/qc/scripts/fault-scan.ts <dir> <plan.json> <errata.json> <jobs.txt> <out.jsonl>
//
// <dir> holds obs/<source>/<id>[/<epoch>]/<year>.parquet as the store does.
// Each line of <jobs.txt> is `<station> <year>`; every epoch of that year is
// judged as its own series. Flags start over from the source's (`fromSource`,
// no errata spans), so the errata's own flags don't count; then production QC
// (`qc` with `qcFor`'s options) runs, and each rule variant runs on the result.
// One JSON line per series: per variant, the flagged runs.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { DuckDBInstance } from "@duckdb/node-api";
import { fit, timeline, STANDARD, type HarmonicModel } from "../../../src/harmonic.ts";
import { fromSource, qc } from "../../../src/qc.ts";
import { qcFor } from "../../../src/store/recent.ts";
import { timing, steps } from "../../../src/cross-check.ts";
import type { Observation } from "../../../src/schema.ts";

const [dir, planFile, errataFile, jobsFile, outFile] = process.argv.slice(2) as [
  string,
  string,
  string,
  string,
  string,
];
const plan = JSON.parse(readFileSync(planFile, "utf8"));
const errata: {
  id: string;
  stations: string[] | null;
  since?: string | null;
  until?: string | null;
  days?: [string, string][] | null;
}[] = JSON.parse(readFileSync(errataFile, "utf8"));
// Faults the store holds with no erratum on main yet (plan.extra), as errata of their own.
for (const x of plan.extra as { id: string; station: string; spans: [string, string][] }[])
  errata.push({
    id: x.id,
    stations: [x.station],
    since: x.spans[0]![0],
    until: x.spans.at(-1)![1],
    days: x.spans,
  });
// Ten-year limits from limits10.py, by `station|epoch|year`, where LIMITS10 names its output: one JSON
// object per line, from one or more shards concatenated.
const limits10: Record<string, [number, number, number]> = process.env.LIMITS10
  ? Object.assign(
      {},
      ...readFileSync(process.env.LIMITS10, "utf8")
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l)),
    )
  : {};
const day = (x: string | null | undefined, open: number) =>
  x ? Date.parse(`${x}T00:00:00Z`) : open;
const spansOf = (sid: string) =>
  errata
    .filter((e) => e.stations?.includes(sid))
    .map((e) => ({
      id: e.id,
      ranges: (e.days?.length ? e.days : [[e.since, e.until]]).map(
        ([a, b]) => [day(a, -Infinity), day(b, Infinity)] as [number, number],
      ),
    }));
const H = 3_600_000;
const D = 86_400_000;
const LONG_PERIOD = new Set(["Sa", "Ssa", "Mm", "MSf", "Mf", "MSm"]);
const SHORT = STANDARD.filter((c) => !LONG_PERIOD.has(c));

const db = await DuckDBInstance.create(":memory:", { memory_limit: "1GB", threads: "1" });
const con = await db.connect();

interface Series {
  t: Float64Array;
  lv: Float64Array;
  src: Uint8Array;
}

const fileOf = (sid: string, epoch: number, year: number) => {
  const [source, ...rest] = sid.split("/");
  return `${dir}/obs/${source}/${rest.join("/")}${epoch === 1 ? "" : `/${epoch}`}/${year}.parquet`;
};

async function read(file: string): Promise<Observation[]> {
  const r = await con.runAndReadAll(
    // As the store's reader: the empty row names `source_flag` for files written before it was kept.
    `select epoch_ms(time)::double, level_m::double, flag::int, source_flag::int from (select null::timestamptz as time, null::float as level_m, null::utinyint as flag, null::utinyint as source_flag where false union all by name select * from read_parquet('${file}', union_by_name = true)) where level_m is not null order by time`,
  );
  return r.getRows().map(([time, level, flag, source]) => ({
    time: time as number,
    level: Math.floor(Number(level) * 1e4 + 0.5) / 1e4,
    flag: flag as Observation["flag"],
    ...(source === null ? {} : { source_flag: source as Observation["flag"] }),
  }));
}

const median = (v: ArrayLike<number>): number => {
  const a = Float64Array.from(v).filter(Number.isFinite).sort();
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
};
const mad = (v: ArrayLike<number>) => {
  const c = median(v);
  return 1.4826 * median(Array.from(v, (x) => Math.abs(x - c)));
};
const quantile = (v: number[], q: number) => {
  const a = Float64Array.from(v).sort();
  return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))]!;
};

/** The fit's tide at `times`, from a 10-minute grid where values are finer (as src/qc.ts predicts). */
function predict(model: HarmonicModel, times: Float64Array): Float64Array {
  const step = 10 * 60_000;
  const from = Math.floor(times[0]! / step) * step;
  const points = Math.floor((times[times.length - 1]! - from) / step) + 2;
  if (points >= times.length)
    return Float64Array.from(timeline(model, Array.from(times)), (s) => s.level);
  const grid = timeline(
    model,
    Array.from({ length: points }, (_, k) => from + k * step),
  ).map((s) => s.level);
  return Float64Array.from(times, (time) => {
    const k = Math.floor((time - from) / step);
    const f = (time - from) / step - k;
    return grid[k]! + f * (grid[k + 1]! - grid[k]!);
  });
}

/** Hourly means of usable values, NaN where none. */
function hourly(s: Series, usable: (i: number) => boolean) {
  const start = Math.floor(s.t[0]! / H);
  const n = Math.floor(s.t[s.t.length - 1]! / H) - start + 1;
  const sum = new Float64Array(n);
  const cnt = new Float64Array(n);
  for (let i = 0; i < s.t.length; i++) {
    if (!usable(i)) continue;
    const h = Math.floor(s.t[i]! / H) - start;
    sum[h] += s.lv[i]!;
    cnt[h]++;
  }
  return { start, levels: Float64Array.from(sum, (x, h) => (cnt[h] ? x / cnt[h]! : NaN)) };
}

/** Running median of `v` (NaN skipped) over ±`half` positions, every `stride` positions, interpolated. */
function runningMedian(v: Float64Array, half: number, stride: number): Float64Array {
  const out = new Float64Array(v.length).fill(NaN);
  const knots: [number, number][] = [];
  for (let i = 0; i < v.length; i += stride) {
    const m = median(v.subarray(Math.max(0, i - half), Math.min(v.length, i + half + 1)));
    if (Number.isFinite(m)) knots.push([i, m]);
  }
  if (!knots.length) return out;
  let k = 0;
  for (let i = 0; i < v.length; i++) {
    while (k + 1 < knots.length && knots[k + 1]![0] <= i) k++;
    const [a, ma] = knots[k]!;
    const nxt = knots[k + 1];
    out[i] = !nxt || i <= a ? ma : ma + ((i - a) / (nxt[0] - a)) * (nxt[1] - ma);
  }
  return out;
}

type Mask = Uint8Array;

/** Runs of flagged values, merged across gaps of at most `gap` ms. */
function runsOf(s: Series, m: Mask, gap = 6 * H) {
  const out: [number, number, number][] = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue;
    const last = out[out.length - 1];
    if (last && s.t[i]! - last[1] <= gap) {
      last[1] = s.t[i]!;
      last[2]++;
    } else out.push([s.t[i]!, s.t[i]!, 1]);
  }
  return out;
}

function judge(
  station: { id: string; kind: string | null; tidal: boolean | null; tide_m: number | null },
  rows: Observation[],
  history: Observation[],
  neighbors: Observation[][],
  others: Observation[],
  limits?: [number, number, number],
) {
  const options = qcFor(station as Parameters<typeof qcFor>[0]);
  const start = fromSource(rows);
  const cur = qc(start, options);
  const curNoJ = qc(start, { ...options, jumps: false });
  // qc sorts and drops repeated times; `start` is already sorted by the read, so align by time.
  const pos = new Map(cur.map((r, i) => [r.time, i]));
  const n = cur.length;
  const s: Series = {
    t: Float64Array.from(cur, (r) => r.time),
    lv: Float64Array.from(cur, (r) => r.level),
    src: Uint8Array.from(cur, () => 0),
  };
  for (const r of start) {
    const i = pos.get(r.time);
    if (i !== undefined && s.src[i] === 0) s.src[i] = r.flag;
  }
  const curF = Uint8Array.from(cur, (r) => r.flag);
  const noJ = new Map(curNoJ.map((r) => [r.time, r.flag]));
  const curNoJF = Uint8Array.from(cur, (r) => noJ.get(r.time) ?? 0);
  const masks: Record<string, Mask> = {};
  const info: Record<string, unknown> = {};
  const mask = (name: string) => (masks[name] ??= new Uint8Array(n));

  // Production QC, and the residual-jump rule (recommendation 5) alone.
  for (let i = 0; i < n; i++) {
    if (curF[i]! >= 3 && s.src[i]! < 3) mask("qc")[i] = 1;
    if (curF[i]! >= 3 && curNoJF[i]! < 3 && s.src[i]! < 3) mask("R5 jump-and-return")[i] = 1;
  }

  const river = station.kind === "river" || station.kind === "lake";
  const tidal = station.tidal ?? !river;
  // The rules judge what production QC passes, as a scan after QC would; a value QC flags is no finding.
  const usable = (i: number) => curF[i]! < 3;
  const mid = median(Array.from(s.lv).filter((_, i) => usable(i)));
  // Other years, unQCed here: the source's usable values within the limit rule's 20 m of this year's median,
  // so a placeholder such as the Marine Institute's −32.76 m stays out.
  const ok = (r: Observation) =>
    (r.source_flag ?? r.flag) < 3 && Number.isFinite(r.level) && Math.abs(r.level - mid) <= 20;
  const inRange = (i: number) => usable(i) && Math.abs(s.lv[i]! - mid) < 10;

  // Tide: the standard set without long-period terms, so a month-long offset isn't fitted as Sa;
  // refitted once without hours far off the first fit, so the offset doesn't bend the rest.
  let res: Float64Array | undefined;
  let pred: Float64Array | undefined;
  let model: HarmonicModel | undefined;
  if (tidal) {
    const hrs = hourly(s, inRange);
    const samples = (keep: (h: number) => boolean) => {
      const out: { time: number; level: number }[] = [];
      hrs.levels.forEach((x, h) => {
        if (Number.isFinite(x) && keep(h)) out.push({ time: (hrs.start + h) * H, level: x });
      });
      return out;
    };
    const first = samples(() => true);
    if (first.length >= 30 * 24) {
      try {
        model = fit(first, SHORT);
        const hp = timeline(
          model,
          first.map((x) => x.time),
        ).map((x) => x.level);
        const r = first.map((x, k) => x.level - hp[k]!);
        const c = median(r);
        const spread = mad(r);
        const keep = new Set(
          first
            .filter((_, k) => Math.abs(r[k]! - c) <= Math.max(5 * spread, 0.3))
            .map((x) => x.time),
        );
        const second = first.filter((x) => keep.has(x.time));
        if (second.length >= 30 * 24) model = fit(second, SHORT);
        pred = predict(model, s.t);
        res = Float64Array.from(s.lv, (x, i) => x - pred![i]!);
        info.rms = model.rms;
      } catch (e) {
        info.fit = String(e).slice(0, 80);
      }
    }
  }

  if (res && pred) {
    // R6a: attenuation as prototyped, a UTC day's observed range under k times the predicted, at tides of 0.3 m or more.
    // R6b: the day's gain, 1 + the slope of residual on predicted tide, outside [g, 2 - g]: a lost, shrunken or floored tide.
    const big = (station.tide_m ?? 0) >= 0.3;
    const interval = median(Array.from(s.t.subarray(1), (x, i) => x - s.t[i]!));
    const byDay = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      if (!inRange(i)) continue;
      const d = Math.floor(s.t[i]! / D);
      (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(i);
    }
    const gains: number[] = [];
    const dayStats: { d: number; ratio: number; gain: number; idx: number[] }[] = [];
    for (const [d, idx] of byDay) {
      if (idx.length < 0.8 * (D / interval)) continue;
      let omin = Infinity,
        omax = -Infinity,
        pmin = Infinity,
        pmax = -Infinity;
      let sp = 0,
        sr = 0,
        spp = 0,
        spr = 0;
      for (const i of idx) {
        omin = Math.min(omin, s.lv[i]!);
        omax = Math.max(omax, s.lv[i]!);
        pmin = Math.min(pmin, pred[i]!);
        pmax = Math.max(pmax, pred[i]!);
        sp += pred[i]!;
        sr += res[i]!;
      }
      const mp = sp / idx.length,
        mr = sr / idx.length;
      for (const i of idx) {
        spp += (pred[i]! - mp) ** 2;
        spr += (pred[i]! - mp) * (res[i]! - mr);
      }
      const gain = 1 + spr / spp;
      gains.push(gain);
      dayStats.push({ d, ratio: (omax - omin) / (pmax - pmin), gain, idx });
    }
    if (big)
      for (const ds of dayStats) {
        for (const k of [0.3, 0.5, 0.7])
          if (ds.ratio < k) for (const i of ds.idx) mask(`R6a range<${k}`)[i] = 1;
        for (const g of [0.5, 0.7, 0.8])
          if (ds.gain < g || ds.gain > 2 - g) for (const i of ds.idx) mask(`R6b gain<${g}`)[i] = 1;
      }

    // R10: long residual-offset runs. Hourly residual less a baseline (a running median over ±W days, or
    // the year's median); runs of 12 hours or more beyond T the same way, with gaps of up to 6 hours, and,
    // in the "abrupt" variants, an edge where the hourly residual steps by T/2 within an hour or meets a gap.
    const hr = hourly({ ...s, lv: res }, inRange);
    for (const W of [15, 45, 0]) {
      const base =
        W === 0
          ? new Float64Array(hr.levels.length).fill(median(hr.levels))
          : runningMedian(hr.levels, W * 24, 24);
      const e = Float64Array.from(hr.levels, (x, h) => x - base[h]!);
      for (const T of [0.3, 0.5, 1.0]) {
        const runs: [number, number][] = [];
        let a = -1,
          b = -1,
          sign = 0,
          lastSeen = -1;
        const close = () => {
          if (a >= 0 && b - a + 1 >= 12) runs.push([a, b]);
          a = b = -1;
        };
        for (let h = 0; h < e.length; h++) {
          const x = e[h]!;
          if (!Number.isFinite(x)) continue;
          const sg = Math.abs(x) > T ? Math.sign(x) : 0;
          if (sg && a >= 0 && sg === sign && h - lastSeen <= 6) b = h;
          else if (sg) {
            close();
            a = b = h;
            sign = sg;
          } else close();
          lastSeen = h;
        }
        close();
        const edge = (h: number, dir: number) => {
          const o = h + dir;
          const x = hr.levels[h]!,
            y = hr.levels[o];
          if (y === undefined || !Number.isFinite(y)) return true;
          return Math.abs(x - y) > T / 2;
        };
        for (const [ra, rb] of runs) {
          const abrupt = edge(ra, -1) || edge(rb, 1);
          const from = (hr.start + ra) * H,
            to = (hr.start + rb + 1) * H;
          const name = `R10 offset run ${W ? `±${W}d` : "year"} T${T}`;
          for (let i = 0; i < n; i++)
            if (s.t[i]! >= from && s.t[i]! < to && usable(i)) {
              mask(name)[i] = 1;
              if (abrupt) mask(`${name} abrupt`)[i] = 1;
            }
        }
      }
    }

    // R11: erratic scatter. Over 6-hour windows, the spread of residual steps against the year's typical; and above 0.1 m.
    {
      const win = 6 * H;
      const stepsArr: number[] = [];
      const winStat: { a: number; b: number; v: number }[] = [];
      let a = 0;
      while (a < n) {
        let b = a;
        while (b + 1 < n && s.t[b + 1]! - s.t[a]! < win) b++;
        const st: number[] = [];
        for (let i = a + 1; i <= b; i++)
          if (inRange(i) && inRange(i - 1)) st.push(res[i]! - res[i - 1]!);
        if (st.length >= 6) {
          const v = mad(st);
          winStat.push({ a, b, v });
          stepsArr.push(v);
        }
        a = b + 1;
      }
      const typical = median(stepsArr);
      for (const k of [5, 10, 20])
        for (const w of winStat)
          if (w.v > k * typical && w.v > 0.1)
            for (let i = w.a; i <= w.b; i++) if (usable(i)) mask(`R11 erratic ${k}x`)[i] = 1;
    }

    // R12: clock, 15-day windows timed against the year's fit (cross-check's `timing`), off the year's median lag.
    if (model) {
      const hl = hourly(s, inRange);
      try {
        const w = timing({ start: hl.start, levels: hl.levels }, model);
        const ms = median(w.map((x) => x.semidiurnal));
        const md = median(w.filter((x) => x.diurnal !== null).map((x) => x.diurnal!));
        for (const L of [5, 10, 20])
          for (const x of w) {
            const ds = x.semidiurnal - ms;
            const dd = x.diurnal === null ? null : x.diurnal - md;
            if (
              Math.abs(ds) > L &&
              (dd === null || (Math.sign(dd) === Math.sign(ds) && Math.abs(dd) > L / 2))
            )
              for (let i = 0; i < n; i++)
                if (s.t[i]! >= x.time && s.t[i]! < x.time + 15 * D && usable(i))
                  mask(`R12 clock ${L}min`)[i] = 1;
          }
      } catch (e) {
        info.timing = String(e).slice(0, 80);
      }
    }
  }

  // R8: tolerant flatline at tidal stations: runs within eps of the first value lasting at least d.
  if (tidal) {
    for (const eps of [0.002, 0.01])
      for (const dh of [1, 3, 6]) {
        let i = 0;
        while (i < n) {
          if (!usable(i)) {
            i++;
            continue;
          }
          let j = i;
          while (j + 1 < n && usable(j + 1) && Math.abs(s.lv[j + 1]! - s.lv[i]!) <= eps + 1e-9) j++;
          if (j - i >= 3 && s.t[j]! - s.t[i]! >= dh * H)
            for (let k = i; k <= j; k++) mask(`R8 flat ±${eps * 1000}mm ${dh}h`)[k] = 1;
          i = j + 1;
        }
      }
  }

  // R9: per-station limits from history: outside the history's 0.1st to 99.9th percentile by more than M.
  const hist = history.filter((r) => ok(r)).map((r) => r.level);
  if (hist.length >= 2000) {
    const lo = quantile(hist, 0.001),
      hi = quantile(hist, 0.999);
    info.limits = [lo, hi];
    const margins: [string, number][] = [
      ["0.25m", 0.25],
      ["0.5m", 0.5],
      ["1m", 1],
      ["2m", 2],
      ["tide+1m", (station.tide_m ?? 0) + 1],
    ];
    for (const [label, M] of margins)
      for (let i = 0; i < n; i++)
        if (usable(i) && (s.lv[i]! < lo - M || s.lv[i]! > hi + M))
          mask(`R9 limits ${label}`)[i] = 1;
  }

  // R9 with ten years of history (recommendation 9 as proposed), where limits10.py gave them.
  if (limits) {
    const [lo, hi] = limits;
    const margins: [string, number][] = [
      ["0.5m", 0.5],
      ["1m", 1],
      ["2m", 2],
      ["tide+1m", (station.tide_m ?? 0) + 1],
    ];
    for (const [label, M] of margins)
      for (let i = 0; i < n; i++)
        if (usable(i) && (s.lv[i]! < lo - M || s.lv[i]! > hi + M))
          mask(`R9 10y limits ${label}`)[i] = 1;
  }

  // R7a: GESLA's datumJumps on daily means of this and the other fetched years of the epoch, threshold J.
  {
    const all = [...others.filter(ok), ...cur.filter((_, i) => usable(i))].sort(
      (a, b) => a.time - b.time,
    );
    const days: { day: number; mean: number }[] = [];
    let day = NaN,
      sum = 0,
      cnt = 0,
      first = 0,
      last = 0;
    const closeDay = () => {
      if (cnt && last - first >= 12 * H) days.push({ day, mean: sum / cnt });
    };
    for (const r of all) {
      const d = Math.floor(r.time / D) * D;
      if (d !== day) {
        closeDay();
        day = d;
        sum = cnt = 0;
        first = r.time;
      }
      sum += r.level;
      cnt++;
      last = r.time;
    }
    closeDay();
    const med = (v: number[]) => median(v);
    for (const J of [0.25, 0.5, 0.75]) {
      const step = (i: number, w: number) =>
        Math.abs(
          med(days.slice(i, i + w).map((d) => d.mean)) -
            med(days.slice(Math.max(0, i - w), i).map((d) => d.mean)),
        );
      const cuts: number[] = [];
      for (let i = 5; i + 5 <= days.length; i++) {
        const daily = step(i, 1);
        if (daily <= J / 2 || step(i, 30) <= J) continue;
        let peak = true;
        for (let j = Math.max(1, i - 3); j <= Math.min(days.length - 1, i + 3) && peak; j++)
          if (j !== i && step(j, 1) > daily) peak = false;
        if (peak) cuts.push(i);
      }
      if (!cuts.length) continue;
      const bounds = [0, ...cuts, days.length];
      const segs = bounds.slice(1).map((end, k) => {
        const st = bounds[k]!;
        return {
          from: k === 0 ? -Infinity : days[st]!.day,
          to: end === days.length ? Infinity : days[end]!.day,
          days: end - st,
          median: med(days.slice(st, end).map((d) => d.mean)),
        };
      });
      const main = segs.reduce((a, b) => (b.days > a.days ? b : a));
      for (const sg of segs)
        if (Math.abs(sg.median - main.median) > J)
          for (let i = 0; i < n; i++)
            if (usable(i) && s.t[i]! >= sg.from && s.t[i]! < sg.to)
              mask(`R7a datumJumps ${J}m`)[i] = 1;
    }
  }

  // R13: level across a gap. Daily medians of this and the other fetched years; at each break of more than
  // two days, the median of up to 30 daily values after against up to 30 before; the 60 days after a break
  // that moves the level by more than T are flagged (either side may be the wrong one).
  // R14: months against history, as a fit window's mean against the observed: a month's median level
  // outside the history years' range of monthly medians by more than T.
  {
    const dm = new Map<number, number[]>();
    for (const r of [...others.filter(ok), ...cur.filter((_, i) => usable(i))]) {
      const d = Math.floor(r.time / D);
      (dm.get(d) ?? dm.set(d, []).get(d)!).push(r.level);
    }
    const days = [...dm.keys()].sort((a, b) => a - b);
    const dmed = days.map((d) => median(dm.get(d)!));
    for (let k = 1; k < days.length; k++) {
      if (days[k]! - days[k - 1]! <= 2) continue;
      const before = dmed.slice(Math.max(0, k - 30), k);
      const after = dmed.slice(k, k + 30);
      if (before.length < 5 || after.length < 5) continue;
      const step = Math.abs(median(after) - median(before));
      for (const T of [0.3, 0.5, 1.0])
        if (step > T)
          for (let i = 0; i < n; i++)
            if (usable(i) && s.t[i]! >= days[k]! * D && s.t[i]! < (days[k]! + 60) * D)
              mask(`R13 gap step T${T}`)[i] = 1;
    }
    const monthly = (rs: Observation[]) => {
      const m = new Map<string, number[]>();
      for (const r of rs) {
        const key = new Date(r.time).toISOString().slice(0, 7);
        (m.get(key) ?? m.set(key, []).get(key)!).push(r.level);
      }
      return m;
    };
    const hm = [...monthly(history.filter(ok)).values()]
      .filter((v) => v.length >= 100)
      .map((v) => median(v));
    if (hm.length >= 6) {
      const [lo, hi] = [Math.min(...hm), Math.max(...hm)];
      const own = monthly(cur.filter((_, i) => usable(i)));
      for (const [key, v] of own) {
        if (v.length < 100) continue;
        const m = median(v);
        for (const T of [0.3, 0.5, 1.0])
          if (m < lo - T || m > hi + T)
            for (let i = 0; i < n; i++)
              if (usable(i) && new Date(s.t[i]!).toISOString().slice(0, 7) === key)
                mask(`R14 month vs history T${T}`)[i] = 1;
      }
    }
  }

  // R7b: neighbors. Daily medians of hourly differences with each neighbor; a day off the ±30-day running
  // median of those by more than T with every neighbor that has the day. R7c: cross-check's `steps` on the same.
  if (neighbors.length) {
    const own = hourly(s, usable);
    const diffs = neighbors.map((nb) => {
      const sn: Series = {
        t: Float64Array.from(nb, (r) => r.time),
        lv: Float64Array.from(nb, (r) => r.level),
        src: Uint8Array.from(nb, (r) => r.source_flag ?? r.flag),
      };
      if (!sn.t.length) return new Map<number, number>();
      const o = hourly(sn, (i) => sn.src[i]! < 3);
      const perDay = new Map<number, number[]>();
      own.levels.forEach((x, h) => {
        const y = o.levels[own.start + h - o.start];
        if (!Number.isFinite(x) || y === undefined || !Number.isFinite(y)) return;
        const d = Math.floor((own.start + h) / 24);
        (perDay.get(d) ?? perDay.set(d, []).get(d)!).push(x - y);
      });
      const daily = new Map<number, number>();
      for (const [d, v] of perDay) if (v.length >= 12) daily.set(d, median(v));
      return daily;
    });
    info.neighbors = diffs.map((d) => d.size);
    const flaggedDays = new Map<string, Set<number>>();
    for (const T of [0.1, 0.2, 0.3, 0.5]) flaggedDays.set(`R7b neighbor day T${T}`, new Set());
    flaggedDays.set("R7c neighbor steps", new Set());
    const votes = new Map<string, Map<number, { seen: number; had: number }>>();
    diffs.forEach((daily) => {
      if (daily.size < 60) return;
      const keys = [...daily.keys()].sort((a, b) => a - b);
      const vals = Float64Array.from(keys, (k) => daily.get(k)!);
      const rm = runningMedian(vals, 30, 1);
      for (const T of [0.1, 0.2, 0.3, 0.5]) {
        const name = `R7b neighbor day T${T}`;
        const v = votes.get(name) ?? votes.set(name, new Map()).get(name)!;
        keys.forEach((k, j) => {
          const e = v.get(k) ?? { seen: 0, had: 0 };
          e.had++;
          if (Math.abs(vals[j]! - rm[j]!) > T) e.seen++;
          v.set(k, e);
        });
      }
      // A step's 30 days after, flagged, so it scores against a span that starts there.
      for (const st of steps(daily))
        for (let k = st.day; k < st.day + 30; k++) flaggedDays.get("R7c neighbor steps")!.add(k);
    });
    for (const [name, v] of votes)
      for (const [k, e] of v) if (e.seen && e.seen === e.had) flaggedDays.get(name)!.add(k);
    for (const [name, set] of flaggedDays)
      if (set.size)
        for (let i = 0; i < n; i++)
          if (usable(i) && set.has(Math.floor(s.t[i]! / D))) mask(name)[i] = 1;
  }

  return { s, masks, info, options, curF, curNoJF, res };
}

const jobs = readFileSync(jobsFile, "utf8")
  .trim()
  .split("\n")
  .map((l) => l.split(" "));
const done = new Set(
  existsSync(outFile)
    ? readFileSync(outFile, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          const j = JSON.parse(l);
          return j.missing ? "" : `${j.station} ${j.year} ${j.epoch}`;
        })
    : [],
);
const filesOf = (sid: string, year: number) =>
  (plan.fetch as [string, number, number][])
    .filter(([i, , y]) => i === sid && y === year)
    .map(([, e]) => e);

for (const [sid, ys] of jobs) {
  const year = Number(ys);
  const station = plan.stations[sid!];
  for (const epoch of filesOf(sid!, year)) {
    if (done.has(`${sid} ${year} ${epoch}`)) continue;
    const t0 = Date.now();
    const file = fileOf(sid!, epoch, year);
    if (!existsSync(file)) {
      appendFileSync(outFile, JSON.stringify({ station: sid, year, epoch, missing: true }) + "\n");
      continue;
    }
    const rows = await read(file);
    const histYears: number[] = (plan.history[sid!] ?? []).filter((y: number) => y !== year);
    const history: Observation[] = [];
    for (const y of histYears)
      if (filesOf(sid!, y).includes(epoch))
        for (const r of await read(fileOf(sid!, epoch, y))) history.push(r);
    const others: Observation[] = [];
    for (const [i, e, y] of plan.fetch as [string, number, number][])
      if (i === sid && e === epoch && y !== year)
        for (const r of await read(fileOf(i, e, y))) others.push(r);
    const nbs: Observation[][] = [];
    for (const nb of plan.neighbors[`${sid}|${year}`] ?? []) {
      const rows: Observation[] = [];
      for (const e of filesOf(nb, year))
        if (existsSync(fileOf(nb, e, year)))
          for (const r of await read(fileOf(nb, e, year))) rows.push(r);
      if (rows.length) nbs.push(rows.sort((a, b) => a.time - b.time));
    }
    try {
      const { s, masks, info, curF, curNoJF, res } = judge(
        station,
        rows,
        history,
        nbs,
        others,
        limits10[`${sid}|${epoch}|${year}`],
      );
      // Scores against each erratum span in the series: values the source passed (src) and of those,
      // the ones production QC passes (P, or P5 without the jump rule), and each rule's hits in them.
      const spans = spansOf(sid!);
      const inAny = new Uint8Array(s.t.length);
      const scores = [];
      for (const sp of spans) {
        const inSpan = (i: number) => sp.ranges.some(([a, b]) => s.t[i]! >= a && s.t[i]! < b);
        let src = 0,
          P = 0,
          P5 = 0;
        const hits: Record<string, number> = {};
        const hitsSrc: Record<string, number> = {};
        for (let i = 0; i < s.t.length; i++) {
          if (!inSpan(i)) continue;
          inAny[i] = 1;
          if (s.src[i]! >= 3) continue;
          src++;
          const passed = curF[i]! < 3;
          if (passed) P++;
          if (curNoJF[i]! < 3) P5++;
          for (const [name, m] of Object.entries(masks)) {
            if (!m[i]) continue;
            hitsSrc[name] = (hitsSrc[name] ?? 0) + 1;
            if (name === "R5 jump-and-return" ? curNoJF[i]! < 3 : passed)
              hits[name] = (hits[name] ?? 0) + 1;
          }
        }
        if (src) scores.push({ id: sp.id, src, P, P5, hits, hitsSrc });
      }
      const out: Record<string, number[][]> = {};
      const outside: Record<string, number> = {};
      // Each run outside the spans with its median level and median residual, so findings can be ranked.
      const describe = (r: [number, number, number]) => {
        const lv: number[] = [],
          rs: number[] = [];
        for (let i = 0; i < s.t.length; i++)
          if (s.t[i]! >= r[0] && s.t[i]! <= r[1] && s.src[i]! < 3) {
            lv.push(s.lv[i]!);
            if (res) rs.push(res[i]!);
          }
        return [...r, +median(lv).toFixed(3), rs.length ? +median(rs).toFixed(3) : NaN];
      };
      for (const [name, m] of Object.entries(masks)) {
        // Only values production QC passes: a finding on a value QC already flags adds nothing.
        const o = Uint8Array.from(m, (x, i) =>
          x && !inAny[i] && (name === "qc" || curF[i]! < 3) ? 1 : 0,
        );
        const r = runsOf(s, o);
        if (r.length) {
          out[name] = r.slice(0, 200).map(describe);
          outside[name] = o.reduce((a, x) => a + x, 0);
        }
      }
      appendFileSync(
        outFile,
        JSON.stringify({
          station: sid,
          year,
          epoch,
          n: s.t.length,
          usable: s.src.reduce((a, f) => a + (f < 3 ? 1 : 0), 0),
          ms: Date.now() - t0,
          info,
          scores,
          outside,
          runs: out,
        }) + "\n",
      );
    } catch (e) {
      appendFileSync(
        outFile,
        JSON.stringify({ station: sid, year, epoch, error: String(e).slice(0, 200) }) + "\n",
      );
    }
  }
}
