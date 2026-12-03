"""Per-station limits from ten years of history (recommendation 9), for every
station-year the fault-scan benchmark judges: the 0.1st and 99.9th percentiles of
the source's usable values in up to ten other years of the same datum epoch, none
of them a year an erratum span touches. For docs/qc/fault-scan-benchmark.md.

    python -I docs/qc/scripts/limits10.py <dir> <errata.json> <results.jsonl> [...] > <dir>/limits10.jsonl

Reads each history file from the public store, only its tails: the values below
its own 1.5th and above its 98.5th percentile, with its count. The 0.1st
percentile of ten years is among those tails as long as no year holds more than
15 times its share of the extremes. Values beyond 20 m of the year's median, the
limit rule's, are left out, so a placeholder doesn't set a limit.
"""

import json
import sys
from collections import defaultdict

import duckdb

STORE = "https://stillwell.openwaters.io"
UA = "openwaters-stillwell-pm/1 (+https://github.com/openwatersio/stillwell)"
dir_, errata_file, results = sys.argv[1], sys.argv[2], sys.argv[3:]

con = duckdb.connect()
con.execute("set memory_limit='1GB'; set threads=2; install httpfs; load httpfs")
con.execute(f"CREATE SECRET ua (TYPE http, EXTRA_HTTP_HEADERS MAP {{'User-Agent': '{UA}'}})")

touched = defaultdict(set)
for e in json.load(open(errata_file)):
    spans = e.get("days") or [[e.get("since"), e.get("until")]]
    for sid in e["stations"] or []:
        for a, b in spans:
            lo = int(a[:4]) if a else 1900
            hi = (int(b[:4]) - (b[5:] == "01-01")) if b else 2100
            touched[sid].update(range(lo, hi + 1))

judged = set()
for f in results:
    for l in open(f):
        j = json.loads(l)
        if j.get("n"):
            judged.add((j["station"], j["epoch"], j["year"]))

years = {}


def years_of(source):
    if source not in years:
        d = defaultdict(list)
        for i, e, y, h in con.execute(
            f"select id, epoch, year, hours from '{STORE}/stations/years/{source}.parquet'"
        ).fetchall():
            d[(i, e)].append((y, h))
        years[source] = d
    return years[source]


tails = {}


def tail(sid, epoch, y):
    k = (sid, epoch, y)
    if k not in tails:
        source, i = sid.split("/", 1)
        url = f"{STORE}/obs/{source}/{i}" + ("" if epoch == 1 else f"/{epoch}") + f"/{y}.parquet"
        try:
            n, lo, hi = con.execute(
                f"""with v as (select level_m::double l from read_parquet('{url}')
                      where coalesce(source_flag, flag) < 3 and level_m is not null),
                    m as (select median(l) c from v),
                    w as (select l from v, m where abs(l - c) <= 20),
                    q as (select quantile_cont(l, 0.015) a, quantile_cont(l, 0.985) b from w)
                    select (select count(*) from w), list(l) filter (where l <= a), list(l) filter (where l >= b) from w, q"""
            ).fetchone()
            tails[k] = (n, lo or [], hi or [])
        except Exception as e:  # a listed file that can't be read is left out
            print(f"note: {url}: {str(e)[:80]}", file=sys.stderr)
            tails[k] = (0, [], [])
    return tails[k]


# SHARD=k/n runs every nth station of the sorted list, from the kth, so shards share no file.
k_, n_ = map(int, __import__("os").environ.get("SHARD", "0/1").split("/"))
stations = sorted({s for s, _, _ in judged})
mine = set(stations[k_::n_])
out = {}
for sid, epoch, year in sorted(judged):
    if sid not in mine:
        continue
    rows = years_of(sid.split("/")[0]).get((sid, epoch), [])
    hist = sorted(
        (y for y, h in rows if y != year and y not in touched[sid] and h >= 4000), key=lambda y: abs(y - year)
    )[:10]
    if not hist:
        continue
    n, lo, hi, read = 0, [], [], 0
    for y in hist:
        a, b, c = tail(sid, epoch, y)
        n, lo, hi, read = n + a, lo + b, hi + c, read + (a > 0)
    k = int(0.001 * n)
    if n < 2000 or k >= len(lo) or k >= len(hi):
        continue
    # One JSON line per station-year, so a stopped shard keeps what it did.
    print(json.dumps({f"{sid}|{epoch}|{year}": [sorted(lo)[k], sorted(hi)[-1 - k], read]}), flush=True)
    print(f"{sid} {year}: {read} of {len(hist)} years read", file=sys.stderr, flush=True)
