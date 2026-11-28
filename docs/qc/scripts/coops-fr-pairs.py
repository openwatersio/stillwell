"""How far CO-OPS verified, not inferred, 6-minute values that carry the flat (F) or
rate-of-change (R) flag, and unflagged ones, sit from another agency's record of
the same or a neighboring gauge, for the station pairs and months in coops-fr-pairs.csv. The
pairs are from stations/matches.parquet (hourly RMS under 3 cm, 6 months or
more), leaving out UHSLC's records and GESLA's copies of NOAA's and UHSLC's, and
the months are up to four a pair where the store held values suspect at the
source in November 2026. Reads CO-OPS's data API, a request a second, and the
public store.

Each difference (other minus CO-OPS, interpolating between readings 20 minutes
apart or less) is taken from the median of the unflagged differences in the 12
hours either side. A value in more than one pair takes the median across them.
"""

import bisect, calendar, collections, csv, datetime, json, pathlib, statistics, time, urllib.request
import duckdb

AGENT = "openwaters-stillwell/1 (+https://github.com/openwatersio/stillwell)"
STORE = "https://stillwell.openwaters.io"
API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_level&datum=STND&units=metric&time_zone=gmt&format=json&application=openwaters"

db = duckdb.connect()
db.execute(f"CREATE SECRET (TYPE http, EXTRA_HTTP_HEADERS MAP {{'User-Agent': '{AGENT}'}})")
records, answers = {}, {}


def record(station, year):
    if (station, year) not in records:
        source, name = station.split("/", 1)
        records[(station, year)] = db.execute(
            f"select epoch(time)::bigint, level_m from '{STORE}/obs/{source}/{name}/{year}.parquet' where flag in (0, 2) and level_m is not null order by 1"
        ).fetchall()
    return records[(station, year)]


def answer(station, year, month):
    if (station, year, month) not in answers:
        last = calendar.monthrange(year, month)[1]
        url = f"{API}&station={station.split('/')[1]}&begin_date={year}{month:02d}01&end_date={year}{month:02d}{last}"
        time.sleep(1)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=60) as r:
            body = json.load(r)
        if "error" in body:
            raise SystemExit(f"{station} {year}-{month}: {body['error']}")
        answers[(station, year, month)] = body["data"]
    return answers[(station, year, month)]


values, flags = collections.defaultdict(list), {}
rows = list(csv.DictReader(open(pathlib.Path(__file__).with_suffix(".csv"))))
for row in rows:
    year, month = int(row["year"]), int(row["month"])
    other = record(row["other"], year)
    times = [t for t, _ in other]
    differences = []
    for x in answer(row["coops"], year, month):
        # Values CO-OPS inferred (the first flag) are left out: the store never keeps one as good.
        if x["q"] != "v" or not x["v"] or x["f"].split(",")[0] != "0":
            continue
        t = int(datetime.datetime.strptime(x["t"], "%Y-%m-%d %H:%M").replace(tzinfo=datetime.timezone.utc).timestamp())
        k = bisect.bisect_left(times, t)
        if k < len(times) and times[k] == t:
            level = other[k][1]
        elif 0 < k < len(times) and times[k] - times[k - 1] <= 1200:
            (t0, a), (t1, b) = other[k - 1], other[k]
            level = a + (b - a) * (t - t0) / (t1 - t0)
        else:
            continue
        differences.append((t, level - float(x["v"]), x["f"].split(",")[1:]))
    unflagged = [(t, d) for t, d, f in differences if f == ["0", "0", "0"]]
    at = [t for t, _ in unflagged]
    for i, (t, d, f) in enumerate(differences):
        # Every flagged value, and every tenth value of the rest.
        if f == ["0", "0", "0"] and i % 10:
            continue
        a, b = bisect.bisect_left(at, t - 43200), bisect.bisect_right(at, t + 43200)
        if b - a < 12:
            continue
        key = (row["coops"], t)
        values[key].append(abs(d - statistics.median(v for _, v in unflagged[a:b])))
        flags[key] = f

groups = collections.defaultdict(list)
stations = collections.defaultdict(set)
for key, found in values.items():
    f, r, limit = flags[key]
    group = "F or R" if "1" in (f, r) else "limit only" if limit == "1" else "unflagged"
    groups[group].append(statistics.median(found))
    stations[group].add(key[0])

print("| Values | Count | Stations | Median (cm) | 99th percentile (cm) | Over 10 cm | Over 25 cm |")
print("| --- | --: | --: | --: | --: | --: | --: |")
for group, found in groups.items():
    found.sort()
    at = lambda p: 100 * found[int(p * (len(found) - 1))]
    over = sum(v > 0.1 for v in found)
    print(f"| {group} | {len(found)} | {len(stations[group])} | {at(0.5):.1f} | {at(0.99):.1f} | {over} ({over / len(found):.2%}) | {sum(v > 0.25 for v in found)} |")
