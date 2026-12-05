"""Whether a station's extreme residuals have neighbors with an anomaly of the same sign in the same hours,
for automated-detection.md. Unreviewed.

usage: STILLWELL_COPY=<dir> neighbor-support.py <output of neighbor-residuals.py sample, or lines of {"target", "neighbors", "test"}> <train_years>
"""
import importlib.util, json, os, sys
import numpy as np

spec = importlib.util.spec_from_file_location("residuals", os.path.join(os.path.dirname(os.path.abspath(__file__)), "neighbor-residuals.py"))
residuals = importlib.util.module_from_spec(spec)
spec.loader.exec_module(residuals)
series = residuals.series


def events(target, nbs, train, test):
    yt, ye = series(target, train), series(target, [test])
    T = max(float(np.nanquantile(np.abs(yt - np.nanmedian(yt)), 0.999)), 0.15)
    ye = ye - np.nanmedian(yt)
    N = []
    for nb in nbs:
        xt, xe = series(nb, train), series(nb, [test])
        if np.isfinite(xt).sum() < 24 * 300:
            continue
        m = np.nanmedian(xt)
        t = float(np.nanquantile(np.abs(xt - m), 0.99))
        N.append(((xe - m) / t))  # in units of the neighbor's own 99th percentile
    idx = np.where(np.abs(ye) > T)[0]
    out = []
    start = None
    for k, i in enumerate(idx):
        if start is None:
            start = i
        if k == len(idx) - 1 or idx[k + 1] - i > 12:
            w = slice(start, i + 1)
            j = start + int(np.nanargmax(np.abs(ye[w])))
            sgn = np.sign(ye[j])
            lo, hi = max(0, start - 3), min(len(ye), i + 4)
            avail = sup = 0
            for z in N:
                seg = z[lo:hi]
                if np.isfinite(seg).sum() == 0:
                    continue
                avail += 1
                if np.nanmax(sgn * seg) > 1:
                    sup += 1
            out.append({"target": target, "start": str(np.datetime64(f"{test}-01-01T00", "h") + np.timedelta64(int(start), "h")),
                        "hours": int(i - start + 1), "peak": round(float(ye[j]), 2), "limit": round(T, 2), "avail": avail, "support": sup})
            start = None
    return out

if __name__ == "__main__":
    for line in open(sys.argv[1]):
        r = json.loads(line)
        if "error" in r:
            continue
        train = [int(y) for y in sys.argv[2].split(",")]
        for e in events(r["target"], r["neighbors"], train, r["test"]):
            print(json.dumps(e), flush=True)
