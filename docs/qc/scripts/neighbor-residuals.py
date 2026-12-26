"""How much of a tide gauge's hourly non-tidal residual its neighbors' residuals explain out of sample,
for automated-detection.md. Unreviewed.

Reads year files from the public store into <dir> (STILLWELL_COPY), which must hold the store's stations.parquet.

usage: STILLWELL_COPY=<dir> neighbor-residuals.py case <target> <train_years> <test_year> <neighbor,...> [<from> <to>]
       STILLWELL_COPY=<dir> neighbor-residuals.py sample <n> <seed> <train_years> <test_year> <max_km> [<kind,...> [tidal|nontidal [<target kind>]]]
       STILLWELL_COPY=<dir> neighbor-residuals.py pick <station,...> <train_years> <test_year> <max_km>
"""
import sys, os, json, math, random, time, urllib.request, urllib.error
import numpy as np
import duckdb

ROOT = os.environ["STILLWELL_COPY"]
UA = "openwaters-stillwell/1 (+https://github.com/openwatersio/stillwell)"
con = duckdb.connect()
con.execute("set memory_limit='1GB'; set threads=2; set TimeZone='UTC'")
STATIONS = os.path.join(ROOT, "stations.parquet")
skipped = {}


def skip(why):
    skipped[why] = skipped.get(why, 0) + 1


EPOCHS = None


def epochs_of(station, year):
    """The datum epochs whose span touches the year, from the station list: those in force, and those rejected.
    A held epoch has no values the store reads."""
    global EPOCHS
    if EPOCHS is None:
        EPOCHS = dict(con.execute("select id, epochs from read_parquet(?)", [STATIONS]).fetchall())
    if not EPOCHS.get(station):
        return [{"id": 1, "to_current": 0.0}], []
    a, b = np.datetime64(f"{year}-01-01"), np.datetime64(f"{year + 1}-01-01")
    live, rejected = [], []
    for e in EPOCHS[station]:
        if e.get("state") == "held":
            continue
        since = np.datetime64(e["since"].replace(tzinfo=None)) if e["since"] else None
        until = np.datetime64(e["until"].replace(tzinfo=None)) if e["until"] else None
        if (since is None or since < b) and (until is None or until > a):
            (rejected if e.get("state") == "rejected" else live).append(e)
    return live, rejected

TIDAL = True  # sample mode sets it from its arguments
NEAR_KM = 2  # stations closer than this are taken as one place


def dist(lat, lon, la, lo):
    """Great-circle distance in km."""
    p, q = math.radians(lat), math.radians(la)
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(lo - lon) / 2) ** 2
    return 2 * 6371 * math.asin(min(1.0, math.sqrt(h)))


SPEEDS = [28.9841042, 30.0, 28.4397295, 30.0821373, 15.0410686, 13.9430356, 14.9589314,
          13.3986609, 57.9682084, 58.9841042, 57.4238337, 86.9523127, 27.8953548, 27.9682084,
          28.5125831, 29.5284789, 29.9589333, 15.5854433, 16.1391017, 12.8542862, 13.4715145,
          44.0251729, 43.4761563, 42.9271398, 60.0, 90.0, 115.9364166, 15.0, 29.4556253,
          31.0158958, 14.4966939, 30.0410667]


def fetch(station, year, epoch):
    """The year's file of one datum epoch, copied to <dir>; None where there is no file."""
    path = os.path.join(ROOT, station, str(epoch), f"{year}.parquet")
    miss = path + ".404"
    if os.path.exists(path):
        return path
    if os.path.exists(miss):
        return None
    os.makedirs(os.path.dirname(path), exist_ok=True)
    url = f"https://stillwell.openwaters.io/{station}/levels/{epoch}/{year}.parquet"
    tmp = f"{path}.{os.getpid()}.tmp"
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                want, got = r.headers.get("Content-Length"), 0
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    got += len(b)
                    f.write(b)
            if want is not None and got != int(want):
                raise OSError(f"{url}: {got} of {want} bytes")
            os.rename(tmp, path)
            return path
        except urllib.error.HTTPError as e:
            if e.code == 404:
                break
            if e.code < 500 or attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))  # the store answers 5xx now and then
    open(miss, "w").close()
    return None


def hourly(station, year):
    """Values on the hour the store passes (flag < 3), as an array over the year's hours (NaN where missing).
    From the one datum epoch in force that covers the year, since a residual can't be taken across a change of datum,
    and from any rejected epoch whose offset to the current datum is known, whose files the store reads as the epoch
    before: moved to that epoch's zero, and yielding to its values at a shared hour."""
    t0 = np.datetime64(f"{year}-01-01T00", "h")
    n = int((np.datetime64(f"{year + 1}-01-01T00", "h") - t0) / np.timedelta64(1, "h"))
    out = np.full(n, np.nan)
    live, rejected = epochs_of(station, year)
    if len(live) != 1:
        skip("year split between datum epochs, or outside every epoch")
        return out
    base = int(t0.astype("datetime64[s]").astype(int))
    for e in [live[0]] + rejected:
        shift = 0.0
        if e is not live[0]:
            if e.get("to_current") is None or live[0].get("to_current") is None:
                continue
            shift = e["to_current"] - live[0]["to_current"]
        p = fetch(station, year, e["id"])
        if p is None:
            continue
        # The exact path, so that no character of a station's name is read as a pattern.
        rows = con.execute(
            "select epoch(time)::bigint, level_m from read_parquet(?, filename = true) where filename = ? and flag < 3 and extract(minute from time) = 0 and extract(second from time) = 0",
            [p, p],
        ).fetchall()
        for s, v in rows:
            i = (s - base) // 3600
            if 0 <= i < n and v is not None and math.isfinite(v) and not math.isfinite(out[i]):
                out[i] = v + shift
    return out


def residual(y):
    """Level less a least-squares fit of the mean and 32 constituents to the year (no long-period terms)."""
    n = len(y)
    ok = np.isfinite(y)
    if ok.sum() < 24 * 200:
        return np.full(n, np.nan)
    if not TIDAL:
        return y - np.nanmedian(y)  # no tide to remove: the level about the year's median
    t = np.arange(n, dtype=float)
    cols = [np.ones(n)]
    for s in SPEEDS:
        w = math.radians(s)
        cols += [np.cos(w * t), np.sin(w * t)]
    A = np.stack(cols, axis=1)
    med = np.nanmedian(y)
    use = ok & (np.abs(y - med) < 10)
    c, *_ = np.linalg.lstsq(A[use], y[use], rcond=None)
    r = y - A @ c
    # refit once without hours beyond five times the residual spread
    sd = 1.4826 * np.nanmedian(np.abs(r[use] - np.nanmedian(r[use])))
    use2 = use & (np.abs(r) < 5 * max(sd, 0.02))
    c, *_ = np.linalg.lstsq(A[use2], y[use2], rcond=None)
    return y - A @ c


LAGS = range(-3, 4)


def lagged(x):
    """The series at each lag, with no value where a lag reaches past either end."""
    out = np.full((len(x), len(LAGS)), np.nan)
    for c, k in enumerate(LAGS):
        if k > 0:
            out[k:, c] = x[:-k]
        elif k < 0:
            out[:k, c] = x[-k:]
        else:
            out[:, c] = x
    return out


def series(station, years):
    return np.concatenate([residual(hourly(station, y)) for y in years])


def run(target, train_years, test_year, neighbors, storm=None, take=None, clash=None):
    """`neighbors` in order of preference. With `take`, the first that many with enough training data are used,
    passing over one that `clash` puts at the place of a neighbor already used."""
    # The training years are joined end to end and lagged as one series, which is right only where each follows the last.
    if any(b - a != 1 for a, b in zip(train_years, train_years[1:])):
        sys.exit("the training years must be consecutive")
    yt = series(target, train_years)
    ye = series(target, [test_year])
    preds = []
    used = []
    for nb in neighbors:
        if take is not None and len(used) >= take:
            break
        if clash is not None and clash(nb, used):
            continue
        xt = lagged(series(nb, train_years))
        xe = lagged(series(nb, [test_year]))
        ok = np.isfinite(yt) & np.isfinite(xt).all(axis=1)
        if ok.sum() < 24 * 300:
            continue
        A = np.column_stack([xt[ok], np.ones(ok.sum())])
        c, *_ = np.linalg.lstsq(A, yt[ok], rcond=None)
        p = np.column_stack([xe, np.ones(len(xe))]) @ c
        preds.append(p)
        used.append(nb)
    if len(preds) < 3 or np.isfinite(ye).sum() < 24 * 200:
        skip("fewer than three usable neighbors, or under 200 days in the test year")
        return None
    P = np.stack(preds, axis=1)
    cnt = np.isfinite(P).sum(axis=1)
    pred = np.where(cnt >= 2, np.nanmedian(np.where(np.isfinite(P), P, np.nan), axis=1), np.nan)
    u = ye - pred
    ok = np.isfinite(u)
    if ok.sum() < 24 * 200:
        skip("under 200 days where the target and two neighbors overlap")
        return None
    day = lambda a: np.array([np.nanmedian(a[i:i + 24]) if np.isfinite(a[i:i + 24]).sum() >= 18 else np.nan for i in range(0, len(a) - 23, 24)])
    du, dr = day(u), day(np.where(ok, ye, np.nan))
    du = du - np.nanmedian(du)
    dr = dr - np.nanmedian(dr)
    q = lambda a, p: float(np.nanquantile(np.abs(a), p))
    res = {
        "target": target, "test": test_year, "neighbors": used, "hours": int(ok.sum()),
        "res_sd": float(np.nanstd(ye[ok])), "unexpl_sd": float(np.nanstd(u[ok])),
        "res_p999": q(ye[ok], 0.999), "unexpl_p999": q(u[ok], 0.999),
        "res_max": float(np.nanmax(np.abs(ye[ok]))), "unexpl_max": float(np.nanmax(np.abs(u[ok]))),
        "day_res_sd": float(np.nanstd(dr)), "day_unexpl_sd": float(np.nanstd(du)),
        "day_res_p99": q(dr, 0.99), "day_unexpl_p99": q(du, 0.99),
        "day_res_max": q(dr, 1.0), "day_unexpl_max": q(du, 1.0),
        "step_res_p999": q(np.diff(ye), 0.999), "step_unexpl_p999": q(np.diff(u), 0.999),
        "step_res_max": q(np.diff(ye), 1.0), "step_unexpl_max": q(np.diff(u), 1.0),
    }
    if storm:
        t0 = np.datetime64(f"{test_year}-01-01T00", "h")
        a = int((np.datetime64(storm[0], "h") - t0) / np.timedelta64(1, "h"))
        b = int((np.datetime64(storm[1], "h") - t0) / np.timedelta64(1, "h"))
        if not 0 <= a < b <= len(ye):
            sys.exit("the window must lie inside the test year")
        w = slice(a, b)
        i = a + int(np.nanargmax(np.abs(ye[w])))
        res["storm"] = {
            "peak_res": float(ye[i]), "peak_time": str(t0 + np.timedelta64(i, "h")), "pred_at_peak": None if not np.isfinite(pred[i]) else float(pred[i]),
            "unexpl_at_peak": None if not np.isfinite(u[i]) else float(u[i]), "unexpl_max_in_window": float(np.nanmax(np.abs(u[w]))) if np.isfinite(u[w]).any() else None,
            "hours_with_pred": int(np.isfinite(u[w]).sum()), "hours": b - a,
            "neighbors_at_peak": int(cnt[i]),
            "each_neighbor_pred_at_peak": {nb: (None if not np.isfinite(P[i, k]) else round(float(P[i, k]), 2)) for k, nb in enumerate(used)},
        }
    return res


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "case":
        target, train, test, nbs = sys.argv[2], [int(y) for y in sys.argv[3].split(",")], int(sys.argv[4]), sys.argv[5].split(",")
        storm = sys.argv[6:8] if len(sys.argv) > 7 else None
        r = run(target, train, test, nbs, storm)
        if r is None:
            sys.exit(f"{target} can't be measured: {json.dumps(skipped)}")
        print(json.dumps(r, indent=1))
    elif mode in ("sample", "pick"):
        if mode == "pick":  # the input lines neighbor-support.py takes, for named stations
            ids, train, test, max_km, n, seed = sys.argv[2].split(","), [int(y) for y in sys.argv[3].split(",")], int(sys.argv[4]), float(sys.argv[5]), 0, 0
        else:
            n, seed, train, test, max_km = int(sys.argv[2]), int(sys.argv[3]), [int(y) for y in sys.argv[4].split(",")], int(sys.argv[5]), float(sys.argv[6])
        # Optional: the kinds neighbors come from, tidal or not, and the kind targets are drawn from.
        kinds = sys.argv[7].split(",") if len(sys.argv) > 7 and mode == "sample" else ["coastal"]
        TIDAL = sys.argv[8] != "nontidal" if len(sys.argv) > 8 and mode == "sample" else True
        target_kind = sys.argv[9] if len(sys.argv) > 9 and mode == "sample" else None
        if test in train:
            sys.exit("the test year can't be a training year")
        first, last = f"{train[0]}-01-01", f"{test + 1}-01-01"
        # Ordered by id, so the draw depends on the seed and the station list, not on the file's row order.
        st = con.execute(
            "select id, lat, lon, source, coalesce(same_as, []), kind from read_parquet(?) where tidal = ? and list_contains(?, kind) and first < ?::date and last >= ?::date and interval_s <= 3600 and lat is not null order by id",
            [STATIONS, TIDAL, kinds, first, last],
        ).fetchall()
        # A station whose tide the store hasn't judged (tidal is null) is in neither the tidal nor the non-tidal runs.
        # GESLA's and CMEMS's records are other sources' gauges, so they are neither targets nor neighbors.
        st = [s for s in st if s[3] not in ("gesla", "cmems")]

        def pick(sid, lat, lon, same):
            cand = []
            for oid, la, lo, osrc, osame, _ in st:
                if oid == sid or oid in same or sid in osame:
                    continue
                km = dist(lat, lon, la, lo)
                if NEAR_KM < km <= max_km:
                    cand.append((km, oid, set(osame) | {oid}, la, lo))
            cand.sort()
            return cand

        def same_place(a, b):
            """Records of one another or at one place: a source's second sensor in a harbor is not linked by same_as,
            and neither is every copy."""
            return a[1] in b[2] or b[1] in a[2] or dist(a[3], a[4], b[3], b[4]) <= NEAR_KM

        def distinct(cand):
            out = []
            for c in cand:
                if not any(same_place(c, o) for o in out):
                    out.append(c)
            return out

        if mode == "pick":
            by = {r[0]: r for r in st}
            for sid in ids:
                if sid not in by:
                    sys.exit(f"{sid} is not among the stations the sample draws from")
                print(json.dumps({"target": sid, "neighbors": [c[1] for c in distinct(pick(sid, by[sid][1], by[sid][2], by[sid][4]))[:5]], "test": test}))
        order = [r for r in st if target_kind is None or r[5] == target_kind] if mode == "sample" else []
        if mode == "sample" and not order:
            sys.exit("no station in the list matches")
        random.Random(seed).shuffle(order)
        done = 0
        drawn = []
        for sid, lat, lon, src, same, kind in order:
            if done >= n:
                break
            if any(dist(lat, lon, la, lo) <= NEAR_KM for la, lo in drawn):
                skip("at the place of a station already drawn")
                continue
            cand = pick(sid, lat, lon, same)
            if len(distinct(cand)) < 3:
                skip("fewer than three neighbors in range")
                continue
            # The nearest five with enough training data, no two at one place: a nearer one without data is passed over.
            by_id = {c[1]: c for c in cand}
            r = run(sid, train, test, [c[1] for c in cand], take=5, clash=lambda nb, used: any(same_place(by_id[nb], by_id[u]) for u in used))
            if r:
                km = {c[1]: round(c[0]) for c in cand}
                r["km"] = [km[nb] for nb in r["neighbors"]]
                print(json.dumps(r), flush=True)
                done += 1
                drawn.append((lat, lon))
    print(json.dumps({"skipped": skipped}), file=sys.stderr)
    if mode == "sample" and done < n < 100000:
        sys.exit(f"only {done} of {n} stations")
