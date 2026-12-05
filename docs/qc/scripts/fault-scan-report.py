"""Tables for docs/qc/fault-scan-benchmark.md from fault-scan.ts's output.

    python -I docs/qc/scripts/fault-scan-report.py plan.json results.jsonl [yield.jsonl] > report.md

Recall: each erratum-station pair whose station-years hold values the source
passed and production QC passes (P) is an event of its erratum's class
(fault-scan-truth.tsv). A rule detects it when it flags at least 10% of P,
summed over the pair's station-years. Value recall is the sum
of hits over the sum of P. False positives: control station-years with no
erratum span, and the storm windows.
"""

import json
import sys
from collections import defaultdict
from datetime import datetime, timezone

plan = json.load(open(sys.argv[1]))
def load(path):
    # One line per series, the last written: a restarted run can write a series twice.
    out = {}
    for l in open(path):
        if l.strip():
            j = json.loads(l)
            if not j.get("missing"):
                out[(j["station"], j["year"], j["epoch"])] = j
    return list(out.values())


rows = load(sys.argv[2])
yrows = load(sys.argv[3]) if len(sys.argv) > 3 else []

cls = {}
for line in open("docs/qc/scripts/fault-scan-truth.tsv"):
    if line.startswith("#") or not line.strip():
        continue
    k, v = line.rstrip("\n").split("\t")
    cls[k] = v
for x in plan["extra"]:
    cls[x["id"]] = x["class"]
CLASSES = ["plateau", "offset", "offset-small", "datum", "step", "attenuation", "spike", "clock", "other"]

variants = [v for v in sorted({v for r in rows + yrows for v in (r.get("runs") or {})} | {v for r in rows for s in r.get("scores", []) for v in s["hits"]}) if v != "qc"]

# Events.
ev = defaultdict(lambda: {"src": 0, "P": 0, "P5": 0, "hits": defaultdict(int)})
for r in rows:
    for s in r.get("scores", []):
        e = ev[(s["id"], r["station"])]
        e["src"] += s["src"]
        e["P"] += s["P"]
        e["P5"] += s["P5"]
        for k, v in s["hits"].items():
            e["hits"][k] += v


def detected(e, v):
    P = e["P5"] if v == "R5 jump-and-return" else e["P"]
    h = e["hits"].get(v, 0)
    return P > 0 and h >= 0.1 * P


def eligible(e, v):
    return (e["P5"] if v == "R5 jump-and-return" else e["P"]) > 0


print("## Ground truth\n")
byc = defaultdict(lambda: [0, 0, 0, 0])
for (eid, sid), e in ev.items():
    c = cls.get(eid, "?")
    byc[c][0] += 1
    byc[c][1] += e["P"] > 0
    byc[c][2] += e["src"]
    byc[c][3] += e["P"]
print("| Class | Erratum-station pairs read | Pairs with values QC passes | Values the source passes | Of those, QC passes |")
print("| --- | -: | -: | -: | -: |")
for c in CLASSES:
    if c in byc:
        a = byc[c]
        print(f"| {c} | {a[0]} | {a[1]} | {a[2]:,} | {a[3]:,} |")
missing = sorted({k for k in cls} - {eid for eid, _ in ev})
print(f"\nErrata with no station-year read: {len(missing)}: {', '.join(missing)}\n")

print("## Recall by class (events detected / events; value recall)\n")
print("| Rule | " + " | ".join(CLASSES) + " | All faults |")
print("| --- |" + " -: |" * (len(CLASSES) + 1))
for v in variants:
    cells = []
    tot = [0, 0, 0, 0]
    for c in CLASSES:
        es = [e for (eid, _), e in ev.items() if cls.get(eid) == c and eligible(e, v)]
        d = sum(detected(e, v) for e in es)
        P = sum((e["P5"] if v == "R5 jump-and-return" else e["P"]) for e in es)
        h = sum(e["hits"].get(v, 0) for e in es)
        cells.append(f"{d}/{len(es)} ({100 * h / P:.0f}%)" if es else "")
        if c not in ("other",):
            tot = [tot[0] + d, tot[1] + len(es), tot[2] + h, tot[3] + P]
    cells.append(f"{tot[0]}/{tot[1]} ({100 * tot[2] / max(tot[3], 1):.0f}%)")
    print(f"| {v} | " + " | ".join(cells) + " |")

print("\n## Cases with no erratum on main\n")
print("Rules that detect each (10% of the values QC passes).\n")
print("| Case | Class | Values QC passes | Detected by |")
print("| --- | --- | -: | --- |")
for x in plan["extra"]:
    e = ev.get((x["id"], x["station"]))
    if not e:
        print(f"| {x['id']} | {x['class']} | not read | |")
        continue
    by = [v for v in variants if detected(e, v)]
    print(f"| {x['id']} | {x['class']} | {e['P']:,} | {', '.join(by) or 'none'} |")

# Controls.
truthsy = {(r["station"], r["year"]) for r in rows if r.get("scores")}
labels = {(c["station"], c["year"]): c["label"] for c in plan["controls"]}
group = lambda l: (
    "storm and tidal sample" if l == "tidal sample" else l.split(" (")[0] if l.startswith("still") else l
)
ctl = [r for r in rows if (r["station"], r["year"]) in labels and not r.get("scores") and r.get("n")]
print("\n## False positives on control station-years with no erratum\n")
groups = sorted({group(labels[(r["station"], r["year"])]) for r in ctl})
print("Station-years per group: " + "; ".join(f"{g} {sum(group(labels[(r['station'], r['year'])]) == g for r in ctl)}" for g in groups) + "\n")
print("Each cell: station-years with a finding / runs / flagged values per 100,000 usable.\n")
print("| Rule | " + " | ".join(groups) + " |")
print("| --- |" + " -: |" * len(groups))
for v in variants:
    cells = []
    for g in groups:
        rs = [r for r in ctl if group(labels[(r["station"], r["year"])]) == g]
        sy = sum(1 for r in rs if v in r["runs"])
        runs = sum(len(r["runs"].get(v, [])) for r in rs)
        vals = sum(r["outside"].get(v, 0) for r in rs)
        use = sum(r["usable"] for r in rs)
        cells.append(f"{sy} / {runs} / {1e5 * vals / max(use, 1):.0f}")
    print(f"| {v} | " + " | ".join(cells) + " |")

# Storm windows: runs that overlap ±2 days of each.
STORMS = [
    ("pegelonline/9420020", "2025-01-02", "2025-01-08", "German Bight storms"),
    ("marine-institute/galway-port", "2025-01-23", "2025-01-26", "Eowyn"),
    ("marine-institute/galway-port", "2025-10-03", "2025-10-05", "Amy"),
    ("usace/MVN.Cyremort_Point", "2019-07-12", "2019-07-15", "Barry"),
    ("sfwmd/MARKH", "2022-09-27", "2022-09-30", "Ian"),
    ("coops/8729840", "2020-09-15", "2020-09-17", "Sally"),
    ("coops/8735180", "2020-09-15", "2020-09-17", "Sally"),
    ("coops/8735180", "2020-10-08", "2020-10-11", "Delta"),
    ("coops/8761305", "2020-10-27", "2020-10-30", "Zeta"),
    ("coops/8761305", "2021-08-28", "2021-08-31", "Ida"),
    ("coops/8761955", "2019-07-12", "2019-07-15", "Barry"),
    ("coops/8764044", "2019-07-12", "2019-07-15", "Barry"),
]
ms = lambda d: datetime.fromisoformat(d).replace(tzinfo=timezone.utc).timestamp() * 1000
print("\n## Storm windows\n")
print("Runs overlapping each window (±2 days). A blank cell is none.\n")
sw = []
for sid, a, b, name in STORMS:
    r = next((r for r in rows if r["station"] == sid and r["year"] == int(a[:4]) and r.get("n")), None)
    sw.append((f"{name} {sid}", r, ms(a) - 2 * 86400000, ms(b) + 3 * 86400000))
print("| Rule | " + " | ".join(n for n, *_ in sw) + " |")
print("| --- |" + " -: |" * len(sw))
for v in variants:
    cells = []
    for _, r, a, b in sw:
        if r is None:
            cells.append("n/a")
            continue
        k = sum(1 for x in r["runs"].get(v, []) if x[1] >= a and x[0] <= b)
        cells.append(str(k) if k else "")
    if any(c not in ("", "n/a") for c in cells):
        print(f"| {v} | " + " | ".join(cells) + " |")

# LINZ around the Hunga Tonga tsunami, 15 to 17 January 2022.
print("\n## LINZ 1-minute stations, Hunga Tonga tsunami (15 to 17 January 2022)\n")
lz = [r for r in ctl if r["station"].startswith("linz/") and r["year"] == 2022]
a, b = ms("2022-01-15"), ms("2022-01-18")
for v in variants:
    k = [(r["station"], sum(1 for x in r["runs"].get(v, []) if x[1] >= a and x[0] <= b)) for r in lz]
    if any(c for _, c in k):
        print(f"- {v}: " + ", ".join(f"{s} {c}" for s, c in k if c))

# Runtime.
print("\n## Runtime\n")
allr = [r for r in rows + yrows if r.get("ms")]
by = defaultdict(list)
for r in allr:
    by[plan["stations"].get(r["station"], {}).get("interval_s") or 0].append(r["ms"])
for k in sorted(by):
    v = sorted(by[k])
    print(f"- interval {k} s: {len(v)} series, median {v[len(v) // 2] / 1000:.1f} s, max {v[-1] / 1000:.1f} s")

if yrows:
    print("\n## Yield\n")
    ys = [r for r in yrows if r.get("n")]
    srcs = sorted({r["station"].split("/")[0] for r in ys})
    print("Station-years: " + ", ".join(f"{s} {sum(r['station'].startswith(s + '/') for r in ys)}" for s in srcs) + "\n")
    print("Each cell: station-years with a finding outside every erratum span / runs.\n")
    print("| Rule | " + " | ".join(srcs) + " |")
    print("| --- |" + " -: |" * len(srcs))
    for v in variants:
        cells = []
        for s in srcs:
            rs = [r for r in ys if r["station"].startswith(s + "/")]
            cells.append(f"{sum(1 for r in rs if v in r['runs'])} / {sum(len(r['runs'].get(v, [])) for r in rs)}")
        print(f"| {v} | " + " | ".join(cells) + " |")

print("\n## Summary: recall against false-positive load\n")
print("Recall: events detected over all fault classes but clock and other. Tidal: share of the 128 tidal control")
print("station-years (storm years included) with a finding, and runs per station-year. Still: rivers, river flow and")
print("still water (58). Storms: of the 12 storm windows, those with a run. Tsunami: LINZ stations with a run, 15 to 17 January 2022.\n")
print("| Rule | Plateau | Offset | Step | Attenuation | Spike | Recall | Tidal | Runs per tidal year | Still | Storms | Tsunami |")
print("| --- | -: | -: | -: | -: | -: | -: | -: | -: | -: | -: | -: |")
tid = [r for r in ctl if labels[(r["station"], r["year"])] == "tidal sample"]
still = [r for r in ctl if group(labels[(r["station"], r["year"])]) in ("river", "river flow", "still water")]
for v in variants:
    def rc(cs):
        es = [e for (eid, _), e in ev.items() if cls.get(eid) in cs and eligible(e, v)]
        return sum(detected(e, v) for e in es), len(es)
    cells = [f"{a}/{b}" for a, b in (rc({"plateau"}), rc({"offset", "offset-small", "datum"}), rc({"step"}), rc({"attenuation"}), rc({"spike"}))]
    a, b = rc({"plateau", "offset", "offset-small", "datum", "step", "attenuation", "spike"})
    t = sum(1 for r in tid if v in r["runs"])
    runs = sum(len(r["runs"].get(v, [])) for r in tid)
    st_ = sum(1 for r in still if v in r["runs"])
    storms = sum(1 for _, r, a0, b0 in sw if r is not None and any(x[1] >= a0 and x[0] <= b0 for x in r["runs"].get(v, [])))
    ts = sum(1 for r in lz if any(x[1] >= ms("2022-01-15") and x[0] <= ms("2022-01-18") for x in r["runs"].get(v, [])))
    print(f"| {v} | " + " | ".join(cells) + f" | {100 * a / b:.0f}% | {100 * t / len(tid):.0f}% | {runs / len(tid):.1f} | {100 * st_ / max(len(still), 1):.0f}% | {storms} | {ts} |")
