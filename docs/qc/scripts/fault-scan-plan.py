"""Plans the station-years the fault-scan benchmark reads, and writes them as
plan.json in the working directory: every station of every `flagged` erratum
over the years its span touches (at most four, spread over a long span), two
years outside any erratum for each station (history for per-station limits),
up to two neighbors for each, and control station-years with no erratum.

    node docs/qc/scripts/errata-dump.ts > errata.json
    python -I docs/qc/scripts/fault-scan-plan.py errata.json stations.parquet plan.json

`stations.parquet` is a local copy of the store's. Needs duckdb.
"""

import json
import math
import random
import sys

import duckdb

STORE = "https://stillwell.openwaters.io"
UA = "openwaters-stillwell-pm/1 (+https://github.com/openwatersio/stillwell)"
random.seed(739)

errata = json.load(open(sys.argv[1]))
con = duckdb.connect()
con.execute("set memory_limit='1GB'; install httpfs; load httpfs; set TimeZone='UTC'")
con.execute(f"CREATE SECRET ua (TYPE http, EXTRA_HTTP_HEADERS MAP {{'User-Agent': '{UA}'}})")
st = {
    r[0]: dict(zip(["id", "source", "kind", "interval_s", "tidal", "tide_m", "lat", "lon", "same_as", "errata"], r))
    for r in con.execute(
        f"select id, source, kind, interval_s, tidal, tide_m, lat, lon, same_as, errata from '{sys.argv[2]}'"
    ).fetchall()
}

years_cache = {}


def years_of(source):
    if source not in years_cache:
        rows = con.execute(
            f"select id, epoch, year, hours from '{STORE}/stations/years/{source}.parquet'"
        ).fetchall()
        d = {}
        for i, e, y, h in rows:
            d.setdefault(i, []).append((e, y, h))
        years_cache[source] = d
    return years_cache[source]


def spans(e):
    if e.get("days"):
        return [(a, b) for a, b in e["days"]]
    return [(e.get("since"), e.get("until"))]


def year_range(sid, a, b):
    ys = sorted({y for _, y, _ in years_of(sid.split("/")[0]).get(sid, [])})
    if not ys:
        return []
    lo = int(a[:4]) if a else ys[0]
    hi = int(b[:4]) if b else ys[-1]
    if b and b[5:] == "01-01":
        hi -= 1
    return [y for y in ys if lo <= y <= hi]


def spread(ys, n=4):
    if len(ys) <= n:
        return ys
    idx = sorted({round(k * (len(ys) - 1) / (n - 1)) for k in range(n)})
    return [ys[i] for i in idx]


fetch = set()  # (id, epoch, year)
truth = []  # erratum station-spans
touched = {}  # id -> set of years any erratum touches


def add(sid, y):
    for e, yy, h in years_of(sid.split("/")[0]).get(sid, []):
        if yy == y:
            fetch.add((sid, e, y))


for e in errata:
    for sid in e["stations"] or []:
        if sid not in st:
            continue
        ys = sorted({y for a, b in spans(e) for y in year_range(sid, a, b)})
        touched.setdefault(sid, set()).update(ys)
        for y in spread(ys):
            add(sid, y)
        truth.append({"erratum": e["id"], "station": sid, "years": spread(ys)})

# Faults the store holds with no erratum on main yet, from reports on the sources: id, station,
# class, spans [since, until), years judged, context years (for steps across gaps). A step's span is
# 60 days either side of it, since either side may be the wrong one; across a long gap, the stretch after it.
def around(day):
    from datetime import date, timedelta
    d = date.fromisoformat(day)
    return [str(d - timedelta(days=60)), str(d + timedelta(days=60))]


extra = [
    ("extra-petten-meetraai16-2002-plateau", "rws/petten.meetraai16", "plateau", [["2002-03-09", "2002-03-20"]], [2002], []),
    ("extra-petten-meetraai17-2009-plateau", "rws/petten.meetraai17", "plateau", [["2009-04-01", "2009-05-01"]], [2009], []),
    ("extra-ihnc-lock-2020-repeated", "usace/MVN.IHNC_Lock", "plateau", [["2020-11-22", "2021-05-01"]], [2020, 2021], []),
    ("extra-nieuwegein-doorslag-flow", "rws/nieuwegein.doorslag", "other", [["2021-04-01", "2025-01-01"]], [2021, 2024], []),
    ("extra-petten-meetraai16-2001-offset", "rws/petten.meetraai16", "offset-small", [["2001-02-01", "2001-04-01"]], [2001], []),
    ("extra-petten-meetraai6-2003-offset", "rws/petten.meetraai6", "offset", [["2003-04-01", "2003-06-01"]], [2003], []),
    ("extra-linz-rfrt-2023-swings", "linz/RFRT", "offset", [["2023-07-01", "2024-01-01"]], [2023], []),
    ("extra-linz-rfrt-2021-spike", "linz/RFRT", "spike", [["2021-10-23", "2021-10-24"]], [2021], []),
    ("extra-cdec-lib-2011-step", "cdec/LIB", "step", [around("2011-10-20")], [2011], [2010]),
    ("extra-cdec-lib-2019-step", "cdec/LIB", "step", [around("2019-10-08")], [2019], [2017]),
    ("extra-usgs-11455315-2018-step", "usgs/11455315", "step", [around("2018-09-20")], [2018], [2017]),
    ("extra-usgs-08075500-2016-step", "usgs/08075500", "step", [around("2016-10-01")], [2016], [2015]),
    ("extra-jodc-7319-2020-step", "jodc/7319", "step", [around("2020-12-31")], [2020, 2021], []),
    ("extra-jodc-gs18-2011-gap-step", "jodc/GS18", "step", [["2011-01-10", "2011-08-14"]], [2011], [2010]),
    ("extra-jodc-gs18-2015-step", "jodc/GS18", "step", [around("2015-08-31")], [2015], [2014]),
    ("extra-linz-rfrt-2021-step", "linz/RFRT", "step", [around("2021-10-21")], [2021], [2020]),
    ("extra-coops-8721147-gap-step", "coops/8721147", "step", [["2022-01-01", "2023-01-01"]], [2022], [2010]),
    ("extra-usgs-02176603-gap-step", "usgs/02176603", "step", [["2023-01-01", "2024-01-01"]], [2023], [2013]),
    ("extra-linz-cpit-2021-gap-step", "linz/CPIT", "step", [["2021-05-01", "2022-01-01"]], [2021], [2020]),
    # uhslc-qaqortoq-2008-datum (handling "kept"): the zero moved, and the store can't tell which side is wrong.
    ("extra-uhslc-299-gap-step", "uhslc/299", "unscored", [["2008-01-01", "2009-01-01"]], [2008], [1998]),
]
for eid, sid, c, sp, ys, ctx in extra:
    if sid in st:
        for y in ys + ctx:
            add(sid, y)
        touched.setdefault(sid, set()).update(ys)


def clean_years(sid, n, avoid):
    ys = sorted(
        {y for _, y, h in years_of(sid.split("/")[0]).get(sid, []) if h >= 4000 and y not in avoid}
    )
    return ys[-n:]


# History: two clean years per erratum station.
history = {}
for sid in list(touched):
    hy = clean_years(sid, 2, touched[sid])
    history[sid] = hy
    for y in hy:
        add(sid, y)


def km(a, b):
    p = math.pi / 180
    x = (b["lon"] - a["lon"]) * p * math.cos((a["lat"] + b["lat"]) * p / 2)
    y = (b["lat"] - a["lat"]) * p
    return 6371 * math.hypot(x, y)


# Neighbors: the two nearest records within 150 km, tidal like the station, not a copy (same_as) of it.
def neighbors(sid, y):
    s = st[sid]
    if s["lat"] is None:
        return []
    copies = set(s["same_as"] or [])
    out = []
    for o in st.values():
        if o["id"] == sid or o["id"] in copies or o["lat"] is None or sid in (o["same_as"] or []):
            continue
        if bool(o["tidal"]) != bool(s["tidal"]):
            continue
        d = km(s, o)
        if d <= 150:
            out.append((d, o["id"]))
    out.sort()
    picked = []
    for d, oid in out:
        # Not a copy of one already picked, so two neighbors are two gauges.
        if any(oid in (st[p]["same_as"] or []) or p in (st[oid]["same_as"] or []) for p in picked):
            continue
        if any(yy == y and h >= 2000 for _, yy, h in years_of(oid.split("/")[0]).get(oid, [])):
            picked.append(oid)
        if len(picked) == 2:
            break
    return picked


# Controls: station-years no erratum touches.
erratum_station = {sid for e in errata for sid in (e["stations"] or [])}
controls = []
for line in open("docs/qc/scripts/jumps-sample.txt"):
    sid, y = line.split()
    controls.append((sid, int(y), "tidal sample"))
# The evaluation's storm years the sample leaves out.
for sid, y in [("coops/8761305", 2021), ("coops/8761955", 2019), ("coops/8764044", 2019)]:
    controls.append((sid, y, "tidal sample"))
# River flow with the low-water envelope intact, which a step rule must leave alone.
for sid, y in [("usace/MVN.IHNC_Lock", 2025), ("usace/MVN.New_Orleans", 2024), ("usace/MVN.Six_Mile_Lake", 2024),
               ("usgs/02323502", 2024), ("usgs/08116850", 2024), ("dwr/A02100", 2024)]:
    controls.append((sid, y, "river flow"))


def sample(where, n, label, years=range(2015, 2026)):
    ids = [
        r[0]
        for r in con.execute(f"select id from '{sys.argv[2]}' where {where} order by id").fetchall()
    ]
    random.shuffle(ids)
    got = 0
    for sid in ids:
        if sid in erratum_station:
            continue
        ys = [y for _, y, h in years_of(sid.split("/")[0]).get(sid, []) if h >= 6000 and y in years]
        if not ys:
            continue
        controls.append((sid, random.choice(sorted(ys)), label))
        got += 1
        if got == n:
            break


if len(sys.argv) > 4:
    # Yield mode: every station-year of the named sources and years, as `source:from-to,...`; no errata or controls.
    truth, controls, fetch = [], [], set()
    for part in sys.argv[4].split(","):
        source, years = part.split(":")
        lo, _, hi = years.partition("-")
        for sid, rows in years_of(source).items():
            for _, y, h in rows:
                if int(lo) <= y <= int(hi or lo) and h >= 2000 and sid in st:
                    controls.append((sid, y, f"yield {source}"))
    controls = sorted(set(controls))
else:
    sample("source='usgs' and kind='river' and not coalesce(tidal,false)", 15, "river")
    sample("source='pegelonline' and not coalesce(tidal,false) and interval_s=900", 8, "river")
    sample("source='usace' and kind='river' and not coalesce(tidal,false)", 5, "river")
    sample("source='rws' and not coalesce(tidal,false)", 5, "river")
    sample("source='usgs' and kind='lake'", 8, "still water")
    sample("source='coops' and kind='lake'", 6, "still water (seiche)")
    sample("source='usace' and kind='lake'", 3, "still water")
    sample("source='crms' and kind='lake'", 2, "still water")
    sample("source='linz' and interval_s=60", 6, "1-minute seiche (tsunami 2022)", years=[2022])
    sample("source='pegelonline' and interval_s=60 and coalesce(tidal,false)", 4, "1-minute tidal")
    sample("source='unam' and interval_s=60", 4, "1-minute (no tide verdict)")
    sample("source='ispra' and coalesce(tidal,false)", 4, "Adriatic seiche")

ctl = []
for sid, y, label in controls:
    if sid not in st:
        continue
    add(sid, y)
    hy = clean_years(sid, 2, {yy for s2, yy, _ in controls if s2 == sid} | touched.get(sid, set()))
    history.setdefault(sid, hy)
    for yy in hy:
        add(sid, yy)
    ctl.append({"station": sid, "year": y, "label": label})

# Neighbors for erratum station-years and controls.
nb = {}
for sid, e, y in sorted(fetch):
    if sid in touched and y in touched[sid] or any(c["station"] == sid and c["year"] == y for c in ctl):
        ns = neighbors(sid, y)
        nb[f"{sid}|{y}"] = ns
for key, ns in nb.items():
    y = int(key.split("|")[1])
    for o in ns:
        add(o, y)

plan = {
    "truth": truth,
    "extra": [{"id": i, "station": s, "class": c, "spans": sp, "years": ys, "context": ctx} for i, s, c, sp, ys, ctx in extra],
    "controls": ctl,
    "history": history,
    "neighbors": nb,
    "stations": {k: {kk: v for kk, v in s.items() if kk not in ("same_as", "errata")} for k, s in st.items() if any(k == f[0] for f in fetch)},
    "fetch": sorted(fetch),
}
json.dump(plan, open(sys.argv[3], "w"), indent=1)
print(len(truth), "erratum station entries;", len(ctl), "controls;", len(fetch), "files")
