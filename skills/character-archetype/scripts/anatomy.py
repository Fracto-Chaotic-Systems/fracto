"""Muscles, bones, tendons and hollows that show through the skin of any body made here.

A form is a line on the surface of the template (the MakeHuman base mesh, one side, x > 0)
with a half width and a height at every point: anatomy.json lists them, with their sources.
From that line follow the shape, the shade in its furrows, and where the skin needs finer
faces. Numpy only, so that it also works on a finished kit (refit_skin.py).

A new form:
  1. Rough points into anatomy.json: "points": [[x, y, z, half width, height], ...], metres.
  2. python anatomy.py lay <kit folder> <form>   sets them on the skin and adds the way out of it.
     A way that is given already stays (for a form that should lift rather than swell).
  3. Name it in shape_fields.relief, then refit_skin.py; look at it in the app; adjust; again.
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
# profile: how flat the crest is and how steep the flanks (exponent); furrow: depth of the
# groove along both sides, as a part of the height; cover: how thick the skin, fat and sheet
# muscles (such as the platysma) over it are, in metres, which soften and widen what shows;
# a part can have a "cover" of its own for each of its points
KINDS = {
    "muscle": {"profile": 2.0, "furrow": 0.0, "cover": 0.007},
    "tendon": {"profile": 2.2, "furrow": 0.15},
    "bone": {"profile": 2.4, "furrow": 0.0},
    "hollow": {"profile": 2.0, "furrow": 0.0},
}
FINE = 0.0052  # metres on the template: a longer edge under a form is split; wide soft forms
SOFT = 0.42  # need less, this part of their half width


def library():
    with open(os.path.join(HERE, "anatomy.json"), encoding="utf-8") as f:
        return json.load(f)["forms"]


def curve(points, steps=8):
    """A smooth line through the points (Catmull-Rom), all their numbers along with it."""
    p = np.asarray(points, float)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for a, b, c, d in zip(q, q[1:], q[2:], q[3:]):
        t = np.linspace(0, 1, steps, endpoint=False)[:, None]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.concatenate(out + [p[-1:]])


def along(T, points):
    """Per vertex: distance to the line, and the line's own numbers at the nearest place."""
    line = curve(points)
    X = np.stack([np.abs(T[:, 0]), T[:, 1], T[:, 2]], 1)
    best, own = np.full(len(X), np.inf), np.zeros((len(X), line.shape[1]))
    for a, b in zip(line, line[1:]):
        e = b[:3] - a[:3]
        t = np.clip((X - a[:3]) @ e / max(e @ e, 1e-12), 0, 1)
        d = np.linalg.norm(X - a[:3] - t[:, None] * e, axis=1)
        on = d < best
        best[on], own[on] = d[on], (a + t[:, None] * (b - a))[on]
    return best, own


def parts(T, form):
    for part in form["parts"]:
        points = part["points"]
        if "cover" in part:  # its own at every point: less where a muscle runs out into a tendon
            points = [[*p[:8], c] for p, c in zip(points, part["cover"], strict=True)]
        d, own = along(T, points)
        yield d, own, part.get("kind", form["kind"])


def width(own, kind):
    cover = own[:, 8] if own.shape[1] > 8 else KINDS[kind].get("cover", 0)
    return np.hypot(np.maximum(own[:, 3], 1e-4), cover)


def field(T, form):
    """Movement of every vertex in metres on the template. Heads of one muscle melt together
    where they meet, instead of adding up."""
    side = np.where(T[:, 0] < 0, -1.0, 1.0)
    crest, low, way = np.zeros(len(T)), np.zeros(len(T)), np.zeros((len(T), 3))
    for d, own, kind in parts(T, form):
        k, high, out = KINDS[kind], own[:, 4], own[:, 5:8]
        wide = width(own, kind)
        body = np.exp(-((d / wide) ** k["profile"]))
        if kind == "hollow":
            low -= high * body
        else:
            crest += np.maximum(high * body, 0) ** 5
            low -= k["furrow"] * high * np.exp(-(((d - 1.85 * wide) / (0.75 * wide)) ** 2))
        way += out * np.exp(-((d / (2 * wide)) ** 2))[:, None]
    crest = crest**0.2
    # a furrow of one head does not cut into the other
    out = crest + low * np.where(low < 0, np.clip(1 - crest / 0.003, 0, 1), 1)
    way /= np.maximum(np.linalg.norm(way, axis=1), 1e-9)[:, None]
    return out[:, None] * way * np.stack([side, np.ones(len(T)), np.ones(len(T))], 1)


def shade(T, form):
    """How much darker the skin is in the hollows and furrows (0 to about 0.3)."""
    dark, crest = np.zeros(len(T)), np.zeros(len(T))
    for d, own, kind in parts(T, form):
        wide = width(own, kind)
        if kind == "hollow":
            dark = np.maximum(dark, form.get("shade", 0.2) * np.exp(-((d / wide) ** 2)))
        else:
            crest = np.maximum(crest, np.exp(-((d / wide) ** 2)))
            deep = np.clip(own[:, 4] / 0.006, 0, 1)
            dark = np.maximum(dark, 0.6 * form.get("shade", 0.2) * deep * np.exp(-(((d - 1.7 * wide) / (0.6 * wide)) ** 2)))
    return dark * (1 - 0.8 * crest)


def zone(T, form):
    """The longest edge the skin may have there to carry the form (infinite away from it)."""
    out = np.full(len(T), np.inf)
    for d, own, kind in parts(T, form):
        wide = width(own, kind)
        out = np.minimum(out, np.where(d < 1.9 * wide + 0.004, np.maximum(FINE, SOFT * wide), np.inf))
    # hair is dealt out over the faces: a form that runs up to the hairline leaves these alone
    return np.where(T[:, 2] < form.get("fine_below", np.inf), out, np.inf)


def coarse(T, F, forms):
    """The faces under one of the forms whose edges are too long, by their corners. They are
    felt at corners, edges and middle, since a form can pass between far corners."""
    length = [max(np.linalg.norm(T[a] - T[b]) for a, b in zip(f, f[1:] + f[:1])) for f in F]
    long = [(f, n) for f, n in zip(F, length) if n > FINE]
    if not long:
        return set()
    spots, face = [], []
    for i, (f, _) in enumerate(long):
        middle = T[f].mean(0)
        for a, b in zip(f, f[1:] + f[:1]):
            half = (T[a] + T[b]) / 2
            spots += [T[a], half, (T[a] + middle) / 2, (half + middle) / 2]
            face += [i] * 4
        spots.append(middle), face.append(i)
    most = np.min([zone(np.array(spots), f) for f in forms], axis=0)
    face = np.array(face)
    on = np.array([n for _, n in long])[face] > most
    return {tuple(long[i][0]) for i in set(face[on].tolist())}


def refine(T, F, UV, forms, rounds=3):
    """Splits what `coarse` finds, up to `rounds` times. Returns faces, uvs and what carries
    any per-vertex array to the new vertices, which are numbered after the old ones."""
    steps, F = [], [list(f) for f in F]
    for _ in range(rounds):
        found = coarse(T, F, forms)
        if not found:
            break
        F, UV, step = subdivide(F, UV, lambda f: tuple(f) in found, len(T))
        steps.append(step)
        T = step(T)

    def carry(X, axis=0):
        for step in steps:
            X = step(X, axis)
        return X

    return F, UV, carry


def subdivide(F, UV, pick, n):
    """One round of subdivision for the faces `pick` accepts; the faces around them
    gain a corner. New vertices are numbered from n. Returns faces, uvs and a
    function that carries any per-vertex array to the new vertices."""
    F = [list(f) for f in F]
    on = [bool(pick(f)) for f in F]
    edge, around, whole = {}, {}, {}
    for i, f in enumerate(F):
        for a in f:
            whole[a] = whole.get(a, True) and on[i]
        if on[i]:
            for a, b in zip(f, f[1:] + f[:1]):
                edge.setdefault((min(a, b), max(a, b)), []).append(i)
                around.setdefault(a, []).append(i)
    mix, spot = [], {}  # each new vertex as {old: weight}

    def add(key, parts):
        w = {}
        for vs, x in parts:
            for v in vs:
                w[v] = w.get(v, 0) + x / len(vs)
        spot[key] = n + len(mix)
        mix.append(w)

    for e, fs in edge.items():
        add(e, [(e, 0.5)] + [(F[i], 0.25) for i in fs] if len(fs) == 2 else [(e, 1.0)])
    for i, f in enumerate(F):
        if on[i]:
            add(("f", i), [(f, 1.0)])
    moved = {}
    for v, fs in around.items():
        if whole[v] and len(fs) > 2:  # Catmull-Clark for the inside; the border stays put
            k = len(fs)
            ends = [e for e in edge if v in e]
            w = {v: (k - 3) / k}
            for i in fs:
                for u in F[i]:
                    w[u] = w.get(u, 0) + 1 / (k * k * len(F[i]))
            for e in ends:
                for u in e:
                    w[u] = w.get(u, 0) + 1 / (k * len(ends))
            moved[v] = w
    F2, UV2 = [], []
    for i, (f, q) in enumerate(zip(F, UV)):
        k = len(f)
        key = [(min(f[j], f[(j + 1) % k]), max(f[j], f[(j + 1) % k])) for j in range(k)]
        half = [((q[j][0] + q[(j + 1) % k][0]) / 2, (q[j][1] + q[(j + 1) % k][1]) / 2) for j in range(k)]
        if on[i]:
            mid = (sum(u[0] for u in q) / k, sum(u[1] for u in q) / k)
            for j in range(k):
                F2.append([f[j], spot[key[j]], spot[("f", i)], spot[key[j - 1]]])
                UV2.append([q[j], half[j], mid, half[j - 1]])
        else:
            g, r = [], []
            for j in range(k):
                g.append(f[j]), r.append(q[j])
                if key[j] in spot:
                    g.append(spot[key[j]]), r.append(half[j])
            F2.append(g), UV2.append(r)

    def carry(X, axis=0):
        X = np.moveaxis(np.asarray(X), axis, 0)
        old = X.copy()
        for v, w in moved.items():
            old[v] = sum(X[u] * x for u, x in w.items())
        new = [sum(X[u] * x for u, x in w.items()) for w in mix]
        return np.moveaxis(np.concatenate([old, np.array(new, X.dtype)]), 0, axis)

    return F2, UV2, carry


def on_skin(points, T, tri):
    """The nearest places on the surface, and the smoothed way out of it there."""
    A, B, C = T[tri[:, 0]], T[tri[:, 1]], T[tri[:, 2]]
    n = np.cross(B - A, C - A)
    middle = (A + B + C) / 3
    out = []
    for p in points:
        p = np.asarray(p[:3], float)
        near = np.argsort(np.linalg.norm(middle - p, axis=1))[:60]
        best = None
        for t in near:
            s = np.linspace(0, 1, 13)
            u, v = np.meshgrid(s, s)
            ok = u + v <= 1 + 1e-9
            q = A[t] + u[ok][:, None] * (B[t] - A[t]) + v[ok][:, None] * (C[t] - A[t])
            d = np.linalg.norm(q - p, axis=1)
            if best is None or d.min() < best[0]:
                best = (d.min(), q[d.argmin()])
        w = np.exp(-((np.linalg.norm(middle - best[1], axis=1) / 0.010) ** 2))
        way = (n * w[:, None]).sum(0)
        out.append((best[1], way / np.linalg.norm(way), best[0]))
    return out


def lay(folder, name):
    import refit_skin
    kit = refit_skin.read(folder)
    body = kit["parts"]["body"]
    T = refit_skin.numbers(body["template"]).reshape(-1, 3)
    tri = body["source"][0][body["index"][0]].reshape(-1, 3).astype(int)
    path = os.path.join(HERE, "anatomy.json")
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    for part in doc["forms"][name]["parts"]:
        for p, (q, way, far) in zip(part["points"], on_skin(part["points"], T, tri)):
            p[:] = [round(float(x), 4) for x in q] + p[3:5] + (p[5:8] or [round(float(x), 3) for x in way])
            print(p, "moved %.1f mm" % (far * 1000))
    text = json.dumps(doc, indent=2, ensure_ascii=False)
    import re
    text = re.sub(r"\[\s+((?:-?[\d.e-]+,\s+)+-?[\d.e-]+)\s+\]", lambda m: "[" + re.sub(r"\s+", " ", m[1]) + "]", text)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text + "\n")


if __name__ == "__main__":
    lay(sys.argv[2], sys.argv[3])
