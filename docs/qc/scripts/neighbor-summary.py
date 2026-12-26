"""The table and counts of automated-detection.md from the outputs of neighbor-residuals.py and neighbor-support.py.
Unreviewed.

usage: neighbor-summary.py <directory of <run>.jsonl, <run>.support.jsonl and <run>.baseline.jsonl>
"""
import glob, json, os, sys
from collections import Counter
import numpy as np


def lines(path):
    return [json.loads(l) for l in open(path) if l.strip()] if os.path.exists(path) else []


for path in sorted(glob.glob(os.path.join(sys.argv[1], "*.support.jsonl"))):
    run = path[: -len(".support.jsonl")]
    R, E, B = lines(run + ".jsonl"), lines(path), lines(run + ".baseline.jsonl")
    sd = np.array([r["unexpl_sd"] for r in R])
    explained = np.array([1 - (r["unexpl_sd"] / r["res_sd"]) ** 2 for r in R])
    judged = [e for e in E if e["avail"] >= 2]
    bare = [e for e in judged if e["support"] == 0]
    q = lambda a, p: float(np.quantile(a, p))
    print(json.dumps({
        "run": os.path.basename(run), "stations": len(R),
        "unexplained_hourly_sd_median_p90": [round(q(sd, 0.5), 3), round(q(sd, 0.9), 3)],
        "variance_explained_p10_median": [round(q(explained, 0.1), 2), round(q(explained, 0.5), 2)],
        "stations_with_nothing_explained": int((explained <= 0).sum()),
        "unexplained_p999_median": round(q([r["unexpl_p999"] for r in R], 0.5), 2),
        "daily_unexplained_sd_median_p90": [round(q([r["day_unexpl_sd"] for r in R], 0.5), 3), round(q([r["day_unexpl_sd"] for r in R], 0.9), 3)],
        "events": len(judged), "supported_by_one": sum(e["support"] >= 1 for e in judged),
        "supported_by_half": sum(2 * e["support"] >= e["avail"] for e in judged),
        "unsupported": len(bare), "stations_unsupported": len({e["target"] for e in bare}),
        "most_unsupported": Counter(e["target"] for e in bare).most_common(5),
        "unsupported_within_a_tenth_of_the_limit": sum(abs(e["peak"]) <= 1.1 * e["limit"] for e in bare),
        "ordinary_hours": sum(b["hours"] for b in B), "ordinary_hours_supported": sum(b["supported"] for b in B),
        "station_baseline_median_p90": [round(q([b["supported"] / b["hours"] for b in B if b["hours"]], p), 3) for p in (0.5, 0.9)] if B else None,
    }))
