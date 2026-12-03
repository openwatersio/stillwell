"""Copy steps at scale: steps in the difference between two records the store links
as one gauge (`same_as`), for a seeded sample of linked pairs, each over its latest
run of up to three shared years. For docs/qc/fault-scan-benchmark.md.

    python -I docs/qc/scripts/copy-scan.py <dir> <errata.json> plan   > <dir>/copy-plan.txt
    python -I docs/qc/scripts/copy-scan.py <dir> <errata.json> run    > <dir>/copy-steps.jsonl

`plan` prints the files to copy to <dir>/obs (as the store lays them out); `run` reads
them. <dir> holds stations.parquet and pairs.parquet (every linked pair and the years
both hold, from the years files). Steps are cross-check's `steps` (src/cross-check.ts),
ported: 10-day windows, 2 cm, three times the spread, on the daily median of the differences
at the instants both records hold, of values the store passes (flag under 3), on days with
12 or more shared instants.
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
    """The latest run of up to three consecutive shared years, every epoch pair of each."""
    years = sorted({r[0] for r in rows})
    keep = [years[-1]]
    for y in reversed(years[:-1]):
        if y == keep[0] - 1 and len(keep) < 3:
            keep.insert(0, y)
        else:
            break
    return sorted(r for r in rows if r[0] in keep)


def path(sid, epoch, year):
    source, sid_ = sid.split("/", 1)
    return f"obs/{source}/{sid_}" + ("" if epoch == 1 else f"/{epoch}") + f"/{year}.parquet"


if mode == "plan":
    for k in sample:
        for y, ea, eb in block(by[k]):
            print(path(k[0], ea, y))
            print(path(k[1], eb, y))
    sys.exit()


def series(name, files):
    """Loads one record's values the store passes into a temp table `name` (t in ms, l)."""
    have = [f"{dir_}/{f}" for f in files if os.path.exists(f"{dir_}/{f}")]
    con.execute(f"create or replace temp table {name} (t bigint, l double)")
    if have:
        con.execute(
            f"insert into {name} select epoch_ms(time), level_m::double from read_parquet(?, union_by_name = true) "
            "where flag < 3 and level_m is not null",
            [have],
        )
    return len(files) - len(have)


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
    missing = series("A", [path(a, ea, y) for y, ea, _ in blk]) + series("B", [path(b, eb, y) for y, _, eb in blk])
    # Differences at the instants both records hold, never bin means: a 6-minute record's hourly mean lags an
    # hourly record's instant value by about half an hour, which in a large tide is tens of centimeters.
    daily = dict(
        con.execute(
            "select floor(A.t / 86400000)::bigint, median(A.l - B.l) from A join B using (t) group by 1 having count(*) >= 12"
        ).fetchall()
    )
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
            {"a": a, "b": b, "years": sorted({y for y, *_ in blk}), "days": len(daily), "missing": missing,
             "offset": round(median(list(daily.values())), 4) if daily else None,
             "steps": found}
        ),
        flush=True,
    )
