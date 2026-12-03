"""Every pair of records the store links as one gauge (`same_as`) and the years both
hold, for copy-scan.py; prints the coverage figures in docs/qc/fault-scan-benchmark.md.

    python -I docs/qc/scripts/copy-pairs.py <dir>

Reads <dir>/stations.parquet and each source's years file from the public store;
writes <dir>/pairs.parquet (a, b, ea, eb, year, na, nb: the two records, their datum
epochs, the year and each one's values that year).
"""

import sys

import duckdb

STORE = "https://stillwell.openwaters.io"
UA = "openwaters-stillwell-pm/1 (+https://github.com/openwatersio/stillwell)"
dir_ = sys.argv[1]
c = duckdb.connect()
c.execute("set memory_limit='1GB'; install httpfs; load httpfs")
c.execute(f"CREATE SECRET ua (TYPE http, EXTRA_HTTP_HEADERS MAP {{'User-Agent': '{UA}'}})")
stations = f"{dir_}/stations.parquet"
sources = [r[0] for r in c.execute(f"select distinct source from '{stations}'").fetchall()]
files = []
for s in sources:
    try:
        c.execute(f"select 1 from '{STORE}/stations/years/{s}.parquet' limit 1")
        files.append(f"{STORE}/stations/years/{s}.parquet")
    except duckdb.Error as e:
        if "404" not in str(e):
            raise  # a partial source list would change the pairs and copy-scan's seeded sample
        print(f"note: no years file for {s}", file=sys.stderr)
c.execute(
    "create table y as select id, epoch, year, good + interpolated + preliminary + suspect + bad n "
    "from read_parquet(?, union_by_name = true) where year is not null",
    [files],
)
c.execute(
    f"create table p as select distinct least(id, o) a, greatest(id, o) b from "
    f"(select id, unnest(same_as) o from '{stations}') where o in (select id from '{stations}')"
)
c.execute(
    "create table s as select p.a, p.b, ya.epoch ea, yb.epoch eb, ya.year, ya.n na, yb.n nb "
    "from p join y ya on ya.id = p.a join y yb on yb.id = p.b and yb.year = ya.year"
)
c.execute(f"copy s to '{dir_}/pairs.parquet'")
print("linked pairs", c.execute("select count(*) from p").fetchone()[0])
print("shared pair-years", c.execute("select count(*) from s").fetchone()[0])
print("pairs sharing the latest year", c.execute("select count(distinct (a, b)) from s where year = (select max(year) from s)").fetchone()[0])
withdata = c.execute("select count(distinct id) from y").fetchone()[0]
paired = c.execute("select count(distinct x) from (select a x from s union select b from s)").fetchone()[0]
print(f"stations with data {withdata}, with a pair sharing a year {paired} ({100 * paired / withdata:.0f}%)")
for src, n, k in c.execute(
    "with ids as (select distinct id, split_part(id, '/', 1) src from y), "
    "pd as (select distinct x from (select a x from s union select b from s)) "
    "select src, count(*), count(*) filter (where id in (select x from pd)) from ids group by 1 order by 1"
).fetchall():
    print(f"  {src}: {k}/{n} ({100 * k / n:.0f}%)")
