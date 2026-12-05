"""How much of a tide gauge's hourly non-tidal residual its neighbors' residuals explain out of sample,
for automated-detection.md. Unreviewed.

Reads year files from the public store into <dir> (STILLWELL_COPY), which must hold the store's stations.parquet.

usage: STILLWELL_COPY=<dir> neighbor-residuals.py case <target> <train_years> <test_year> <neighbor,...> [<from> <to>]
       STILLWELL_COPY=<dir> neighbor-residuals.py sample <n> <seed> <train_years> <test_year> <max_km>
"""
import sys, os, json, math, random, urllib.request, urllib.error
import numpy as np
import duckdb

ROOT = os.environ["STILLWELL_COPY"]
UA = "openwaters-stillwell/1 (+https://github.com/openwatersio/stillwell)"
con = duckdb.connect()
con.execute("set memory_limit='1GB'; set threads=2")

SPEEDS = [28.9841042, 30.0, 28.4397295, 30.0821373, 15.0410686, 13.9430356, 14.9589314,
          13.3986609, 57.9682084, 58.9841042, 57.4238337, 86.9523127, 27.8953548, 27.9682084,
          28.5125831, 29.5284789, 29.9589333, 15.5854433, 16.1391017, 12.8542862, 13.4715145,
          44.0251729, 43.4761563, 42.9271398, 60.0, 90.0, 115.9364166, 15.0, 29.4556253,
          31.0158958, 14.4966939, 30.0410667]


def fetch(station, year):
    path = os.path.join(ROOT, station, f"{year}.parquet")
    miss = path + ".404"
    if os.path.exists(path):
        return path
    if os.path.exists(miss):
        return None
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for epoch in (1, 2, 3):
        url = f"https://stillwell.openwaters.io/{station}/levels/{epoch}/{year}.parquet"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r, open(path + ".tmp", "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b:
                        break
                    f.write(b)
            os.rename(path + ".tmp", path)
            return path
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
    open(miss, "w").close()
    return None


def hourly(station, year):
    """Values on the hour the store passes (flag < 3), as an array over the year's hours (NaN where missing)."""
    p = fetch(station, year)
    t0 = np.datetime64(f"{year}-01-01T00", "h")
    n = int((np.datetime64(f"{year + 1}-01-01T00", "h") - t0) / np.timedelta64(1, "h"))
    out = np.full(n, np.nan)
    if p is None:
        return out
    rows = con.execute(
        "select epoch(time)::bigint, level_m from read_parquet(?) where flag < 3 and extract(minute from time) = 0 and extract(second from time) = 0",
        [p],
    ).fetchall()
    base = int(t0.astype("datetime64[s]").astype(int))
    for s, v in rows:
        i = (s - base) // 3600
        if 0 <= i < n and v is not None and math.isfinite(v):
            out[i] = v
    return out


def residual(y):
    """Level less a least-squares fit of the mean and 32 constituents to the year (no long-period terms)."""
    n = len(y)
    ok = np.isfinite(y)
    if ok.sum() < 24 * 200:
        return np.full(n, np.nan)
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
    return np.stack([np.roll(x, k) for k in LAGS], axis=1)  # edges wrap by a few hours; ignored


def series(station, years):
    return np.concatenate([residual(hourly(station, y)) for y in years])


def run(target, train_years, test_year, neighbors, storm=None, quiet=False):
    yt = series(target, train_years)
    ye = series(target, [test_year])
    preds = []
    used = []
    for nb in neighbors:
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
    if len(preds) < 2 or np.isfinite(ye).sum() < 24 * 200:
        return None
    P = np.stack(preds, axis=1)
    cnt = np.isfinite(P).sum(axis=1)
    pred = np.where(cnt >= 2, np.nanmedian(np.where(np.isfinite(P), P, np.nan), axis=1), np.nan)
    u = ye - pred
    ok = np.isfinite(u)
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
        w = slice(a, b)
        i = a + int(np.nanargmax(np.abs(ye[w])))
        res["storm"] = {
            "peak_res": float(ye[i]), "peak_time": str(t0 + np.timedelta64(i, "h")), "pred_at_peak": float(pred[i]),
            "unexpl_at_peak": float(u[i]), "unexpl_max_in_window": float(np.nanmax(np.abs(u[w]))),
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
        print(json.dumps(run(target, train, test, nbs, storm), indent=1))
    elif mode == "sample":
        n, seed, train, test, max_km = int(sys.argv[2]), int(sys.argv[3]), [int(y) for y in sys.argv[4].split(",")], int(sys.argv[5]), float(sys.argv[6])
        first, last = f"{train[0]}-01-01", f"{test + 1}-01-01"
        st = con.execute(
            "select id, lat, lon, source, coalesce(same_as, []) from read_parquet(?) where tidal and kind = 'coastal' and first < ?::date and last >= ?::date and coalesce(min_interval_s, interval_s) <= 3600",
            [os.path.join(ROOT, "stations.parquet"), first, last],
        ).fetchall()
        random.Random(seed).shuffle(st)
        done = 0
        for sid, lat, lon, src, same in st:
            if done >= n:
                break
            if src == "gesla" or src == "cmems":
                continue  # copies of other sources' gauges
            cand = []
            for oid, la, lo, osrc, osame in st:
                if oid == sid or oid in same or sid in osame or osrc in ("gesla", "cmems"):
                    continue
                km = 111 * math.hypot(la - lat, (lo - lon) * math.cos(math.radians(lat)))
                if 2 < km <= max_km:
                    cand.append((km, oid))
            cand.sort()
            if len(cand) < 3:
                continue
            try:
                r = run(sid, train, test, [c[1] for c in cand[:5]])
            except Exception as e:  # a missing or unreadable file
                print(json.dumps({"target": sid, "error": str(e)[:200]}), flush=True)
                continue
            if r:
                r["km"] = [round(c[0]) for c in cand[:5]]
                print(json.dumps(r), flush=True)
                done += 1
