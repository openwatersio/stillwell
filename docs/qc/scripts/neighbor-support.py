"""Whether a station's extreme residuals have neighbors with an anomaly of the same sign in the same hours,
for automated-detection.md. Unreviewed.

usage: STILLWELL_COPY=<dir> neighbor-support.py <output of neighbor-residuals.py sample, or lines of {"target", "neighbors", "test"}> <train_years> [tidal|nontidal]
"""
import importlib.util, json, os, sys
import numpy as np

spec = importlib.util.spec_from_file_location("residuals", os.path.join(os.path.dirname(os.path.abspath(__file__)), "neighbor-residuals.py"))
residuals = importlib.util.module_from_spec(spec)
spec.loader.exec_module(residuals)
series = residuals.series


FLOOR_M = 0.15  # an extreme is at least this far from the training median, so a quiet gauge's ripples aren't events
NEAR_H = 3  # a neighbor supports an event with an exceedance of the same sign this close to the event's peak


def events(target, nbs, train, test):
    """The test year's extremes: runs of hours beyond the 99.9th percentile of the training years' absolute residual
    (or FLOOR_M), of one sign, joined where no more than 12 hours apart. Each with the neighbors that hold a value
    within NEAR_H hours of its peak, and how many of those pass their own 99th percentile with the peak's sign there."""
    yt, ye = series(target, train), series(target, [test])
    if not np.isfinite(yt).any() or not np.isfinite(ye).any():
        sys.exit(f"{target} has no residual in the training years or the test year")
    med = np.nanmedian(yt)
    T = max(float(np.nanquantile(np.abs(yt - med), 0.999)), FLOOR_M)
    ye = ye - med
    N = []
    for nb in nbs:
        xt, xe = series(nb, train), series(nb, [test])
        if np.isfinite(xt).sum() < 24 * 300:
            continue
        m = np.nanmedian(xt)
        N.append((xe - m) / float(np.nanquantile(np.abs(xt - m), 0.99)))
    out = []
    for sgn in (1, -1):
        idx = np.where(sgn * ye > T)[0]
        start = None
        for k, i in enumerate(idx):
            if start is None:
                start = i
            if k == len(idx) - 1 or idx[k + 1] - i > 12:
                j = start + int(np.nanargmax(sgn * ye[start : i + 1]))
                lo, hi = max(0, j - NEAR_H), min(len(ye), j + NEAR_H + 1)
                avail = sup = 0
                for z in N:
                    seg = z[lo:hi]
                    if np.isfinite(seg).sum() == 0:
                        continue
                    avail += 1
                    if np.nanmax(sgn * seg) > 1:
                        sup += 1
                out.append({"target": target, "start": str(np.datetime64(f"{test}-01-01T00", "h") + np.timedelta64(int(start), "h")),
                            "peak_time": str(np.datetime64(f"{test}-01-01T00", "h") + np.timedelta64(int(j), "h")),
                            "hours": int(i - start + 1), "peak": round(float(ye[j]), 2), "limit": round(T, 2), "avail": avail, "support": sup})
                start = None
    return out


if __name__ == "__main__":
    residuals.TIDAL = len(sys.argv) < 4 or sys.argv[3] != "nontidal"
    train = [int(y) for y in sys.argv[2].split(",")]
    E = []
    for line in open(sys.argv[1]):
        r = json.loads(line)
        for e in events(r["target"], r["neighbors"], train, r["test"]):
            E.append(e)
            print(json.dumps(e), flush=True)
    judged = [e for e in E if e["avail"] >= 2]
    print(json.dumps({
        "stations_with_an_extreme": len({e["target"] for e in E}), "events": len(E), "with_two_neighbors_at_the_peak": len(judged),
        "supported_by_one": sum(e["support"] >= 1 for e in judged), "supported_by_half": sum(2 * e["support"] >= e["avail"] for e in judged),
        "unsupported": sum(e["support"] == 0 for e in judged), "stations_unsupported": len({e["target"] for e in judged if e["support"] == 0}),
        "skipped": residuals.skipped,
    }), file=sys.stderr)
