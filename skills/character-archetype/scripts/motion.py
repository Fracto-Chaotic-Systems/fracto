"""What every maker of movements shares: turns, the kit's skeleton, and how a movement is read and written. Only numpy.

    python motion.py <populations/docent>

makes all of them that need no Blender, each from the ones it builds on, and lists them (MAKERS). Run it after any
change: to a maker, to a movement others are made from, to the kit. It says which files are different now.

A movement made from others names them in `uses`, each with a fingerprint of what it was made from (`save`). A test of the asset
server compares them, so that nobody forgets. See ADR-0036 for the ways in which one movement builds on another.
"""
import base64
import hashlib
import importlib
import json
import math
import os
import sys

import numpy as np

FPS = 30
MAKERS = ("faces", "gaze", "gait", "stance", "torso", "arms")  # each has write(folder), which returns the names it made; the later may build on the earlier


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# -- movements
def load(folder, name):
    with open(os.path.join(folder, name + ".json"), encoding="utf-8") as f:
        return json.load(f)


def fingerprint(doc):
    """Of what a movement looks like: its turns, places, values and the expressions it wears (not what those look like), not its rules and words."""
    rows = [f"turns {n} {t}" for n, t in doc["turns"].items()]
    rows += [f"places {n} {p['data']}" for n, p in doc["places"].items()]
    rows += [f"values {n} {t}" for n, t in doc["values"].items()]
    rows += [f"much {n} {t}" for n, t in doc.get("much", {}).items()]
    rows += [f"expressions {n} {t}" for n, t in doc.get("expressions", {}).items()]
    return hashlib.sha256("\n".join(sorted(rows)).encode()).hexdigest()[:12]


def save(folder, doc, uses=()):
    """`uses`: names of the movements it was made from. They must be finished."""
    if uses:
        doc["uses"] = {n: fingerprint(load(folder, n)) for n in uses}
    with open(os.path.join(folder, doc["name"] + ".json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))


def numbers(text, size):
    """Turns or places of a movement: a row for each frame."""
    return np.frombuffer(base64.b64decode(text), "<i2").reshape(-1, size) / 32767


def code(rows):
    return base64.b64encode(np.round(np.asarray(rows) * 32767).astype("<i2").tobytes()).decode()


def track(values):
    """A row of values from 0 to 1."""
    return base64.b64encode(np.round(np.asarray(values, float) * 10000).astype("<i2").tobytes()).decode()


# -- turns, as (x, y, z, w), many at once: the last axis is the four numbers
def times(a, b):
    a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def back(q):
    return np.asarray(q) * (-1, -1, -1, 1)


def about(axis, degrees):
    half = np.radians(np.asarray(degrees, float)) / 2
    out = np.zeros((*half.shape, 4))
    out[..., "xyz".index(axis)], out[..., 3] = np.sin(half), np.cos(half)
    return out


def matrix(q):
    x, y, z, w = np.moveaxis(np.asarray(q, float), -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def turn_of(m):
    """The turn of one matrix; what is not a turn in it is left out."""
    u, _, v = np.linalg.svd(m)
    m = u @ v
    w = math.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 0.1:
        return np.array([(m[2, 1] - m[1, 2]), (m[0, 2] - m[2, 0]), (m[1, 0] - m[0, 1]), 4 * w * w]) / (4 * w)
    k = int(np.argmax(np.diag(m)))
    i, j = (k + 1) % 3, (k + 2) % 3
    s = 2 * math.sqrt(max(1e-12, 1 + m[k, k] - m[i, i] - m[j, j]))
    q = np.zeros(4)
    q[k], q[i], q[j], q[3] = s / 4, (m[i, k] + m[k, i]) / s, (m[j, k] + m[k, j]) / s, (m[j, i] - m[i, j]) / s
    return q


def carry(q, v):
    return np.einsum("...ij,...j->...i", matrix(q), np.asarray(v, float))


def partly(q, much):
    """So much of a turn, by the shortest way."""
    q = np.asarray(q, float)
    q = q * (-1 if q[3] < 0 else 1)
    half = math.acos(min(1.0, q[3]))
    if half < 1e-9:
        return np.array([0, 0, 0, 1.0])
    return np.append(q[:3] / math.sin(half) * math.sin(half * much), math.cos(half * much))


class Body:
    def __init__(self, folder):
        with open(os.path.join(folder, "..", "kit", "kit.json"), encoding="utf-8") as f:
            kit = json.load(f)
        joints = kit["skeleton"]
        self.handles = kit.get("hands", {}).get("handles", {})  # how things lie in the hand
        self.names = [j["name"] for j in joints]
        self.up = {j["name"]: self.names[j["parent"]] if j["parent"] >= 0 else None for j in joints}
        self.head = {j["name"]: np.array(j["head"], float) for j in joints}
        self.rest = {j["name"]: np.array(j["rest"], float) for j in joints}

    def own(self, joint, change, above):
        """The turn of a joint as a movement has it, from its change from rest and that of the joint above, in the character's axes."""
        r = self.rest[joint]
        return times(back(r), times(times(back(above), change), r))


def make_all(folder):
    index = os.path.join(folder, "index.json")
    with open(index, encoding="utf-8") as f:
        doc = json.load(f)
    doc.setdefault("groups", [])
    before = {n: open(os.path.join(folder, n), encoding="utf-8").read() for n in os.listdir(folder)}
    for name in MAKERS:
        maker = importlib.import_module(name)
        for made in maker.write(folder):
            if made not in doc["movements"]:
                doc["movements"].append(made)
            if not any(made in g["movements"] for g in doc["groups"]):  # new: in its maker's group. How they are sorted is changed by hand
                group = next((g for g in doc["groups"] if g["title"] == maker.GROUP), None)
                if not group:
                    doc["groups"].append(group := {"title": maker.GROUP, "movements": []})
                group["movements"].append(made)
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=1)
    return [n for n in sorted(os.listdir(folder)) if before.get(n) != open(os.path.join(folder, n), encoding="utf-8").read()]


if __name__ == "__main__":
    print("different now:", ", ".join(make_all(os.path.join(sys.argv[1], "movements"))) or "nothing")
