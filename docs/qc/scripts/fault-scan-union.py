"""Rule sets for docs/qc/fault-scan-benchmark.md: recall and false-positive load of a
set of rules together, and the yield run's episodes, from fault-scan.ts's output.

    python -I docs/qc/scripts/fault-scan-union.py plan.json results.jsonl yield.jsonl > union.txt

A set detects an erratum-station pair when any of its rules flags at least 10% of
the pair's P (fault-scan-report.py). An episode is a station's runs from the set,
merged while they start within three days of the last one's end.
"""

import json
import sys
from collections import defaultdict
from datetime import datetime, timezone

plan = json.load(open(sys.argv[1]))


def load(path):
    # One line per series, the last written: a restarted run can write a series twice.
    out = {}
    for line in open(path):
        if line.strip():
            j = json.loads(line)
            if j.get("n"):
                out[(j["station"], j["year"], j["epoch"])] = j
    return list(out.values())


rows, yrows = load(sys.argv[2]), load(sys.argv[3])
cls = {}
for line in open("docs/qc/scripts/fault-scan-truth.tsv"):
    if line.startswith("#") or not line.strip():
        continue
    k, v = line.rstrip("\n").split("\t")
    cls[k] = v
for x in plan["extra"]:
    cls[x["id"]] = x["class"]
FAULT = {"plateau", "offset", "offset-small", "datum", "step", "attenuation", "spike"}

ev = defaultdict(lambda: {"P": 0, "hits": defaultdict(int)})
for r in rows:
    for s in r.get("scores", []):
        e = ev[(s["id"], r["station"])]
        e["P"] += s["P"]
        for k, v in s["hits"].items():
            e["hits"][k] += v
labels = {(c["station"], c["year"]): c["label"] for c in plan["controls"]}
ctl = [r for r in rows if (r["station"], r["year"]) in labels and not r.get("scores")]
tidal = [r for r in ctl if labels[(r["station"], r["year"])] == "tidal sample"]
still = [r for r in ctl if labels[(r["station"], r["year"])].split(" (")[0] in ("river", "river flow", "still water")]

REVIEW = [
    "R7a datumJumps 0.5m",
    "R14 month vs history T0.5",
    "R13 gap step T0.5",
    "R9 limits 1m",
    "R10 offset run year T1 abrupt",
    "R6a range<0.5",
]
SETS = {
    "review set": REVIEW,
    "review set + neighbors T0.5": REVIEW + ["R7b neighbor day T0.5"],
    "R9 2m, two years": ["R9 limits 2m"],
    "R9 2m, ten years": ["R9 10y limits 2m"],
}
day = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d")

for name, vs in SETS.items():
    pairs = [(i, e) for (i, _), e in ev.items() if cls.get(i) in FAULT and e["P"] > 0]
    by = defaultdict(lambda: [0, 0])
    for i, e in pairs:
        by[cls[i]][0] += any(e["hits"].get(v, 0) >= 0.1 * e["P"] for v in vs)
        by[cls[i]][1] += 1
    found = sum(a for a, _ in by.values())
    t = sum(1 for r in tidal if any(v in r["runs"] for v in vs))
    runs = sum(len(r["runs"].get(v, [])) for r in tidal for v in vs)
    s = sum(1 for r in still if any(v in r["runs"] for v in vs))
    print(f"## {name}\n")
    print(f"recall {found}/{len(pairs)} = {100 * found / len(pairs):.0f}%")
    print("by class: " + ", ".join(f"{c} {a}/{b}" for c, (a, b) in sorted(by.items())))
    print(f"tidal controls {t}/{len(tidal)}, {runs / len(tidal):.1f} runs per station-year; still {s}/{len(still)}")

    # Episodes in the yield run.
    per = defaultdict(list)
    for r in yrows:
        for v in vs:
            for x in r["runs"].get(v, []):
                per[r["station"]].append((x[0], x[1], v, x[2]))
    episodes = []
    for sid, rs in per.items():
        rs.sort()
        cur = None
        for a, b, v, n in rs:
            if cur and a <= cur["end"] + 3 * 86_400_000:
                cur["end"] = max(cur["end"], b)
                cur["rules"].add(v)
                cur["values"] += n
            else:
                cur = {"station": sid, "start": a, "end": b, "rules": {v}, "values": n}
                episodes.append(cur)
    print(f"yield: {sum(1 for r in yrows if any(v in r['runs'] for v in vs))}/{len(yrows)} station-years, "
          f"{len(episodes)} episodes at {len({e['station'] for e in episodes})} stations")
    for src in sorted({r["station"].split("/")[0] for r in yrows}):
        ys = [r for r in yrows if r["station"].startswith(src + "/")]
        print(f"  {src}: {len(ys)} station-years, {sum(1 for r in ys if any(v in r['runs'] for v in vs))} with a finding, "
              f"{sum(len(r['runs'].get(v, [])) for r in ys for v in vs)} runs, "
              f"{sum(1 for e in episodes if e['station'].startswith(src + '/'))} episodes")
    # The largest: most rules agreeing, then most values flagged.
    for e in sorted(episodes, key=lambda e: (-len(e["rules"]), -e["values"]))[:20]:
        print(f"  {e['station']} {day(e['start'])} to {day(e['end'])}, {e['values']} values: {', '.join(sorted(e['rules']))}")
    print()
