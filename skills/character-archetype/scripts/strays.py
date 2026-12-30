"""Points of the skirt that a shape change drags aside, away from all their neighbours, put back among them.

    python3 strays.py <kit folder>

One or two points of the cloth jumped up to 10 mm along it as the body under it changed: a notch in the outline once the skirt has real
folds. Only points that stand out far more than those around them are touched; the kit's own folds are left. Run it once on every newly
built kit. The builder does not do this.
"""
import sys

import numpy as np

import refit_skin as rs

FAR = 0.0005  # meters away from where the neighbours go, before a point counts as stray
MORE = 2.2  # and so many times farther than those neighbours are from theirs
FOLDS = "tunic.folds"  # this change is all ups and downs


def around(part):
    source, faces = part["source"][0].astype(int), part["index"][0].reshape(-1, 3).astype(int)
    out = [set() for _ in range(int(part["position"][0].size // 3))]
    for t in source[faces].tolist():
        for a in t:
            out[a].update(b for b in t if b != a)
    return [np.fromiter(sorted(x), int) for x in out]


def off(D, near, i):
    return np.linalg.norm(D[i] - D[near[i]].mean(0)) if len(near[i]) > 2 else 0.0


def main(folder):
    kit = rs.read(folder)
    if kit["constants"].get("strays"):
        sys.exit("The strays of this kit are back in place already")
    part = kit["parts"]["skirt"]
    near = around(part)
    n = len(near)
    moved = {}
    for key, samples in kit["changes"].items():
        if key == FOLDS:
            continue
        for sample in samples:
            change = sample["parts"].get("skirt")
            if not change:
                continue
            D = rs.full(change, n)
            e = np.array([off(D, near, i) for i in range(n)])
            for _ in range(600):  # the worst one first: it makes its neighbours look bad too
                i = next((i for i in np.argsort(-e) if e[i] > FAR and e[i] > MORE * np.median(e[near[i]])), None)
                if i is None:
                    break
                moved[int(i)] = max(moved.get(int(i), 0), e[i])
                D[i] = np.median(D[near[i]], axis=0)
                for j in (i, *near[i]):
                    e[j] = off(D, near, j)
            if any(np.abs(D - rs.full(change, n)).max(1) > 0):
                top = change["d"][1]
                rows = change["i"][0].astype(int) if "i" in change else slice(None)
                sample["parts"]["skirt"] = {**change, "d": (np.clip(np.round(D[rows] / top), -32767, 32767).astype(np.int16).reshape(-1), top)}
    kit["constants"]["strays"] = 1
    rs.save(folder, kit)
    print(len(moved), "points put back, the farthest by %.1f mm" % (1000 * max(moved.values(), default=0)))
    print(sorted(((i, round(1000 * float(e), 1)) for i, e in moved.items()), key=lambda x: -x[1])[:40])


if __name__ == "__main__":
    main(sys.argv[1])
