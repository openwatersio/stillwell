"""Whether a station's extreme residuals have neighbors with an anomaly of the same sign in the same hours,
for automated-detection.md. Unreviewed.

usage: STILLWELL_COPY=<dir> neighbor-support.py <output of neighbor-residuals.py sample, or lines of {"target", "neighbors", "test"}> <train_years> [tidal|nontidal [<file for the baseline>]]

The baseline is the same test at the target's ordinary hours, those not beyond its limit, with the sign of its residual
there: how often support is found when the target shows nothing. One line per target goes to the file named.
"""
import importlib.util, json, os, sys
import numpy as np

spec = importlib.util.spec_from_file_location("residuals", os.path.join(os.path.dirname(os.path.abspath(__file__)), "neighbor-residuals.py"))
residuals = importlib.util.module_from_spec(spec)
spec.loader.exec_module(residuals)
series = residuals.series


FLOOR_M = 0.15  # an extreme is at least this far from the training median, so a quiet gauge's ripples aren't events
NEAR_H = 3  # a neighbor supports an event with an exceedance of the same sign this close to the event's peak
NEIGHBOR_FLOOR_M = 0.01  # a neighbor's exceedance is at least this, so one that held a level through training has a limit


def near(a):
    """Whether any hour within NEAR_H of each hour is true."""
    out = np.zeros(len(a), dtype=bool)
    for k in range(-NEAR_H, NEAR_H + 1):
        if k > 0:
            out[k:] |= a[:-k]
        elif k < 0:
            out[:k] |= a[-k:]
        else:
            out |= a
    return out


def baseline(target, ye, T, N):
    """Of the target's ordinary hours with two neighbors holding a value nearby, how many have a neighbor beyond its
    own limit, in the sign of the target's residual, nearby."""
    avail = sum(near(np.isfinite(z)).astype(int) for z in N) if N else np.zeros(len(ye), dtype=int)
    with np.errstate(invalid="ignore"):
        up = sum(near(z > 1).astype(int) for z in N) if N else avail
        down = sum(near(z < -1).astype(int) for z in N) if N else avail
        ordinary = np.isfinite(ye) & (np.abs(ye) <= T) & (avail >= 2)
        sup = np.where(ye >= 0, up, down)
    return {"target": target, "hours": int(ordinary.sum()), "supported": int((ordinary & (sup >= 1)).sum())}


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
        N.append((xe - m) / max(float(np.nanquantile(np.abs(xt - m), 0.99)), NEIGHBOR_FLOOR_M))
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
    return out, baseline(target, ye, T, N)


if __name__ == "__main__":
    residuals.TIDAL = len(sys.argv) < 4 or sys.argv[3] != "nontidal"
    train = [int(y) for y in sys.argv[2].split(",")]
    E, B = [], []
    lines = [line for line in open(sys.argv[1]) if line.strip()]
    if not lines:
        sys.exit("no station in the input")
    for line in lines:
        r = json.loads(line)
        found, base = events(r["target"], r["neighbors"], train, r["test"])
        B.append(base)
        for e in found:
            E.append(e)
            print(json.dumps(e), flush=True)
    if len(sys.argv) > 4:
        with open(sys.argv[4], "w") as f:
            for b in B:
                f.write(json.dumps(b) + "\n")
    judged = [e for e in E if e["avail"] >= 2]
    print(json.dumps({
        "stations_with_an_extreme": len({e["target"] for e in E}), "events": len(E), "with_two_neighbors_at_the_peak": len(judged),
        "supported_by_one": sum(e["support"] >= 1 for e in judged), "supported_by_half": sum(2 * e["support"] >= e["avail"] for e in judged),
        "unsupported": sum(e["support"] == 0 for e in judged), "stations_unsupported": len({e["target"] for e in judged if e["support"] == 0}),
        "ordinary_hours": sum(b["hours"] for b in B), "ordinary_hours_supported": sum(b["supported"] for b in B),
        "skipped": residuals.skipped,
    }), file=sys.stderr)
