"""Copy steps at scale: steps in the difference between two records the store links
as one gauge (`same_as`), for a seeded sample of linked pairs, each over its latest
run of up to three shared years. For docs/qc/fault-scan-benchmark.md.

    python -I docs/qc/scripts/copy-scan.py <dir> <errata.json> plan   > <dir>/copy-plan.txt
    python -I docs/qc/scripts/copy-scan.py <dir> <errata.json> run    > <dir>/copy-steps.jsonl

`plan` prints the files to copy to <dir>/obs (as the store lays them out); `run` reads
them. <dir> holds stations.parquet and pairs.parquet (every linked pair and the years
both hold, from the years files). Steps are cross-check's `steps` (src/cross-check.ts),
ported: 10-day windows, 2 cm, three times the spread, on the daily median of hourly
differences of values the store passes (flag under 3), 12 or more shared hours a day.
"""

import json
import os
import random
import sys
from datetime import date, datetime, timezone

import duckdb

dir_, errata_file, mode = sys.argv[1], sys.argv[2], sys.argv[3]
N = int(os.environ.get("PAIRS", "400"))
WINDOW, MIN_STEP, SPREAD = 10, 0.02, 3
con = duckdb.connect()
con.execute("set memory_limit='1GB'; set threads=1; set TimeZone='UTC'")

pairs = con.execute(f"select a, b, ea, eb, year from '{dir_}/pairs.parquet' order by a, b, year").fetchall()
by = {}
for a, b, ea, eb, y in pairs:
    by.setdefault((a, b), []).append((y, ea, eb))
keys = sorted(by)
random.seed(751)
sample = random.sample(keys, min(N, len(keys)))


def block(rows):
    """The latest run of up to three consecutive shared years."""
    rows = sorted(rows)
    out = [rows[-1]]
    for r in reversed(rows[:-1]):
        if r[0] == out[0][0] - 1 and len(out) < 3:
            out.insert(0, r)
        else:
            break
    return out


def path(sid, epoch, year):
    source, sid_ = sid.split("/", 1)
    return f"obs/{source}/{sid_}" + ("" if epoch == 1 else f"/{epoch}") + f"/{year}.parquet"


if mode == "plan":
    for k in sample:
        for y, ea, eb in block(by[k]):
            print(path(k[0], ea, y))
            print(path(k[1], eb, y))
    sys.exit()


def hourly(sid, files):
    files = [f"{dir_}/{f}" for f in files if os.path.exists(f"{dir_}/{f}")]
    if not files:
        return {}
    rows = con.execute(
        "select (epoch_ms(time) // 3600000)::bigint, avg(level_m)::double from read_parquet(?, union_by_name = true) "
        "where flag < 3 and level_m is not null group by 1",
        [files],
    ).fetchall()
    return dict(rows)


def median(v):
    s = sorted(v)
    m = len(s) // 2
    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2


def steps(daily):
    days = sorted(daily)
    vals = [daily[d] for d in days]
    if len(vals) < 2 * WINDOW:
        return []
    cands = []
    for i in range(WINDOW, len(vals) - WINDOW + 1):
        if days[i + WINDOW - 1] - days[i - WINDOW] > 4 * WINDOW:
            continue
        size = median(vals[i : i + WINDOW]) - median(vals[i - WINDOW : i])
        if abs(size) >= MIN_STEP:
            cands.append((days[i], size, i))
    peaks = [
        c
        for c in cands
        if all(
            abs(o[0] - c[0]) > WINDOW or abs(o[1]) < abs(c[1]) or (abs(o[1]) == abs(c[1]) and o[0] >= c[0])
            for o in cands
        )
    ]
    out = []
    for d, size, i in peaks:
        before, after = vals[i - WINDOW : i], vals[i : i + WINDOW]
        lo, hi = median(before), median(after)
        spread = 1.4826 * median([abs(v - lo) for v in before] + [abs(v - hi) for v in after])
        if abs(size) >= SPREAD * spread:
            out.append((d, size, spread))
    return out


# What already explains a step: an erratum span edge or an epoch edge of either record, within 10 days.
errata = json.load(open(errata_file))
edges = {}
for e in errata:
    spans = e.get("days") or [[e.get("since"), e.get("until")]]
    for sid in e["stations"] or []:
        for a, b in spans:
            for x in (a, b):
                if x:
                    edges.setdefault(sid, []).append((date.fromisoformat(x).toordinal() - 719163, e["id"]))
for sid, epochs in con.execute(f"select id, epochs from '{dir_}/stations.parquet'").fetchall():
    for ep in epochs or []:
        for x in (ep["since"], ep["until"]):
            if x:
                edges.setdefault(sid, []).append((int(x.timestamp() // 86400), f"epoch {ep['id']}"))

for a, b in sample:
    blk = block(by[(a, b)])
    ha = hourly(a, [path(a, ea, y) for y, ea, _ in blk])
    hb = hourly(b, [path(b, eb, y) for y, _, eb in blk])
    per = {}
    for h, x in ha.items():
        if h in hb:
            per.setdefault(h // 24, []).append(x - hb[h])
    daily = {d: median(v) for d, v in per.items() if len(v) >= 12}
    found = []
    for d, size, spread in steps(daily):
        why = [w for sid in (a, b) for (e, w) in edges.get(sid, []) if abs(e - d) <= 10]
        found.append(
            {
                "day": datetime.fromtimestamp(d * 86400, timezone.utc).strftime("%Y-%m-%d"),
                "size": round(size, 4),
                "spread": round(spread, 4),
                "explained": sorted(set(why)),
            }
        )
    print(
        json.dumps(
            {"a": a, "b": b, "years": [y for y, *_ in blk], "days": len(daily),
             "offset": round(median(list(daily.values())), 4) if daily else None,
             "steps": found}
        ),
        flush=True,
    )
