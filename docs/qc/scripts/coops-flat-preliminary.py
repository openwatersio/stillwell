"""Finds CO-OPS stretches of preliminary 6-minute water levels that lose the tide.

`scan` summarizes every CO-OPS year file from 1994 on, of every datum epoch the
store's years file lists, a UTC day at a time, into
<dir>/<station>-<epoch>-<year>.parquet, skipping files already there, and exits 1
if it couldn't read one. `screen` lists, for
each tidal station with three or more, anywhere in its record, the days of preliminary values (over 90%
of the day's, at least 20) that rest on a floor (over 35% within 1 cm of the
day's lowest), where any of them holds a value not yet `suspect`. `range` is the median daily range of the
station's days of verified values, empty where it has fewer than 90; `flat` is
the median daily range of the listed days. A listed station is a lead to plot,
not a finding.

A directory holds one scan: a rerun into it skips files already summarized, and
`screen` reads whatever is there, so a scan that exited 1 gives a partial list.
Needs `duckdb`.

    python3 -I docs/qc/scripts/coops-flat-preliminary.py scan <dir>
    python3 -I docs/qc/scripts/coops-flat-preliminary.py screen <dir>
"""

import os
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import duckdb

STORE = "https://stillwell.openwaters.io"
AGENT = "openwaters-stillwell/1 (+https://github.com/openwatersio/stillwell)"


def connect():
    c = duckdb.connect()
    c.execute("SET TimeZone='UTC'; SET threads=1; SET memory_limit='1GB'")
    c.execute("INSTALL httpfs; LOAD httpfs")
    c.execute(f"CREATE SECRET (TYPE http, EXTRA_HTTP_HEADERS MAP {{'User-Agent': '{AGENT}'}})")
    return c


def scan(out):
    os.makedirs(out, exist_ok=True)
    files = connect().execute(
        f"""select split_part(id, '/', 2), epoch, year
        from read_parquet('{STORE}/stations/years/coops.parquet') where year >= 1994"""
    ).fetchall()
    local = threading.local()

    def one(job):
        station, epoch, year = job
        path = f"{out}/{station}-{epoch}-{year}.parquet"
        if os.path.exists(path):
            return True
        if not hasattr(local, "c"):
            local.c = connect()
        for attempt in range(4):
            try:
                # The first epoch's files sit in the station's own directory.
                parent = station if epoch == 1 else f"{station}/{epoch}"
                url = f"{STORE}/obs/coops/{parent}/{year}.parquet"
                request = urllib.request.Request(url, headers={"User-Agent": AGENT})
                with urllib.request.urlopen(request, timeout=60) as r, open(path + ".raw", "wb") as f:
                    f.write(r.read())
                local.c.execute(
                    f"""copy (
                    with t as (select time::date d, round(level_m::double, 4) v, flag f, coalesce(source_flag, flag) s
                               from read_parquet('{path}.raw')
                               where level_m is not null and minute(time) % 6 = 0),
                         m as (select d, min(v) lo from t group by d)
                    select '{station}' id, d, count(*) n,
                           count(*) filter (where s >= 2) preliminary,
                           count(*) filter (where s >= 2 and f = 2) unflagged,
                           count(*) filter (where f < 2 and s < 2) verified,
                           min(v) lo, max(v) hi, count(*) filter (where v <= lo + 0.01) floor
                    from t join m using (d) group by d
                    ) to '{path}.tmp' (format parquet)"""
                )
                os.rename(path + ".tmp", path)
                os.remove(path + ".raw")
                return True
            except Exception as e:
                error = e
            time.sleep(5 * (attempt + 1))
        print("failed", station, epoch, year, str(error)[:150], flush=True)
        return False

    with ThreadPoolExecutor(12) as pool:
        read = list(pool.map(one, files))
    print(f"{sum(read)} of {len(files)} year files read", flush=True)
    if not all(read):
        sys.exit(1)


def screen(out):
    c = connect()
    c.execute(f"create table d as select * from read_parquet('{out}/*.parquet')")
    for row in c.execute(
        f"""
        with k as (select id, median(hi - lo) range from d
                   where verified > 0.9 * n and n >= 200 group by id having count(*) >= 90),
             s as (select split_part(id, '/', 2) id from read_parquet('{STORE}/stations.parquet')
                   where source = 'coops' and tidal)
        select id, round(any_value(range), 2) as "range", count(*) "days", sum(unflagged) unflagged,
               min(d)::varchar first, max(d)::varchar last, round(median(hi - lo), 3) flat
        from d join s using (id) left join k using (id)
        where preliminary > 0.9 * n and n >= 20 and floor > 0.35 * n
        group by id having count(*) >= 3 and sum(unflagged) > 0 order by unflagged desc"""
    ).fetchall():
        print(*row, sep="\t")


if __name__ == "__main__":
    {"scan": scan, "screen": screen}[sys.argv[1]](sys.argv[2])
