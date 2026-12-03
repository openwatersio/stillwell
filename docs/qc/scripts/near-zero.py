"""Near-zero placeholders: values within E of 0 m that the store passes, in runs of at
most R values, more than K times the year's range (1st to 99th percentile) away from
the median of the other values within an hour either side. For
docs/qc/fault-scan-benchmark.md.

    python -I docs/qc/scripts/near-zero.py <dir> <plan.json> [<plan.json> ...] > near-zero.jsonl

Judges every station-year a plan's controls name, every erratum station-year it
reads (`truth`) and `coops/8638979` 2003, from <dir>/obs. One line per series and
setting with the values flagged.
"""

import json
import sys

import duckdb
import numpy as np

dir_, plans = sys.argv[1], sys.argv[2:]
con = duckdb.connect()
con.execute("set memory_limit='1GB'; set threads=1")
H = 3_600_000

jobs = {("coops/8638979", 2003, 1, "case")}
for p in plans:
    plan = json.load(open(f"{dir_}/{p}" if "/" not in p else p))
    files = {(s, y): [] for s, _, y in plan["fetch"]}
    for s, e, y in plan["fetch"]:
        files[(s, y)].append(e)
    for c in plan["controls"]:
        for e in files.get((c["station"], c["year"]), []):
            jobs.add((c["station"], c["year"], e, c["label"]))
    for t in plan["truth"]:
        for y in t["years"]:
            for e in files.get((t["station"], y), []):
                jobs.add((t["station"], y, e, "erratum station-year"))

SETTINGS = [(e, k, r) for e in (0.005, 0.01) for k in (0.25, 0.5) for r in (10,)]
for sid, y, e, label in sorted(jobs):
    src, i = sid.split("/", 1)
    f = f"{dir_}/obs/{src}/{i}" + ("" if e == 1 else f"/{e}") + f"/{y}.parquet"
    try:
        t, l, fl = (
            np.array(c)
            for c in zip(
                *con.execute(
                    f"select epoch_ms(time)::double, level_m::double, flag from '{f}' where level_m is not null order by time"
                ).fetchall()
            )
        )
    except Exception as x:  # printed, so a missing control shows
        print(f"skip {sid} {y}: {str(x)[:80]}", file=sys.stderr)
        continue
    ok = fl < 3
    if ok.sum() < 1000:
        print(f"skip {sid} {y}: {int(ok.sum())} values the store passes", file=sys.stderr)
        continue
    p1, p99 = np.percentile(l[ok], [1, 99])
    span = p99 - p1
    out = {"station": sid, "year": y, "epoch": e, "label": label, "n": int(ok.sum()), "range": round(float(span), 3),
           "low": round(float(p1), 3)}
    for E, K, R in SETTINGS:
        cand = np.where(ok & (np.abs(l) <= E))[0]
        flagged = []
        # Runs of candidates no more than R long, judged against the median of other values within an hour.
        runs, cur = [], []
        for k in cand:
            if cur and k == cur[-1] + 1:
                cur.append(k)
            else:
                if cur:
                    runs.append(cur)
                cur = [k]
        if cur:
            runs.append(cur)
        for run in runs:
            if len(run) > R:
                continue
            a = np.searchsorted(t, t[run[0]] - H)
            b = np.searchsorted(t, t[run[-1]] + H, side="right")
            near = [l[j] for j in range(a, b) if ok[j] and abs(l[j]) > E]
            if len(near) < 2:
                continue
            if abs(np.median(near)) > K * span:
                flagged.extend(run)
        out[f"E{E} K{K}"] = len(flagged)
        if flagged:
            out[f"E{E} K{K} days"] = len({int(t[j] // 86_400_000) for j in flagged})
    print(json.dumps(out), flush=True)
