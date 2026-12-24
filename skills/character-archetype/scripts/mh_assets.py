"""MakeHuman/MPFB data access: base mesh, targets, rig weights, fitted parts.

Everything is numpy arrays in Blender axes and metres (x left, -y front, z up),
indexed by base-mesh vertex. Runs inside Blender with the MPFB extension on.
"""
import gzip
import json
import os

import bpy
import numpy as np
from bl_ext.blender_org.mpfb.services.locationservice import LocationService
from bl_ext.blender_org.mpfb.services.objectservice import ObjectService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService

SYSTEM = LocationService.get_mpfb_data("targets")
USER = LocationService.get_user_data()
RIGS = os.path.join(LocationService.get_mpfb_data("rigs"), "standard")
N = 19158
BODY = slice(0, 13380)
TIGHTS = (15328, 18002)
SKIRT = (18002, 18722)
PAIRS = [("-incr", "-decr"), ("-up", "-down"), ("-out", "-in"), ("-forward", "-backward"),
         ("-convex", "-concave"), ("-compress", "-uncompress")]
_index = {}
_cache = {}


def _targets():
    if not _index:
        for root in (os.path.join(USER, "targets"), SYSTEM):
            for d, _, files in os.walk(root):
                for f in files:
                    if ".target" in f and "expression" not in d:
                        _index[f.split(".target")[0]] = os.path.join(d, f)
    return _index


def read_target(path):
    if path not in _cache:
        op = gzip.open if path.endswith(".gz") else open
        with op(path, "rt", encoding="utf-8", errors="ignore") as f:
            rows = [l.split()[:4] for l in f if l[:1].isdigit()]
        a = np.array(rows, dtype=float).reshape(-1, 4)
        _cache[path] = (a[:, 0].astype(int), np.stack([a[:, 1], -a[:, 3], a[:, 2]], 1) * 0.1)
    return _cache[path]


def find_target(name, weight):
    """Files for a signed target name, with left/right pairs expanded."""
    t = _targets()
    for candidate in [name] + [name + p[0 if weight > 0 else 1] for p in PAIRS]:
        for names in ([candidate], ["l-" + candidate, "r-" + candidate]):
            if all(n in t for n in names):
                return [t[n] for n in names], (weight if candidate == name else abs(weight))
    raise KeyError(f"no MakeHuman target for {name} ({weight:+.2f})")


def add_target(P, name, weight):
    paths, w = find_target(name, weight)
    for p in paths:
        i, d = read_target(p)
        P[i] += w * d


def macro_shape(P, macro):
    for name, w in TargetService.calculate_target_stack_from_macro_info_dict(macro):
        i, d = read_target(os.path.join(SYSTEM, *name.split("/")) + ".target.gz")
        P[i] += w * d


def arkit_deltas(names):
    D = np.zeros((len(names), N, 3), dtype=np.float32)
    for k, n in enumerate(names):
        i, d = read_target(os.path.join(USER, "targets", "faceunits", n + ".target"))
        D[k, i] += d
    return D


def load_base():
    """Base-mesh object, its coordinates, and its vertex groups by name."""
    o = ObjectService.load_base_mesh(bpy.context, scale_factor=0.1, load_vertex_groups=True)
    P = np.empty(N * 3)
    o.data.vertices.foreach_get("co", P)
    names = {g.index: g.name for g in o.vertex_groups}
    groups = {}
    for v in o.data.vertices:
        for g in v.groups:
            if g.weight > 0:
                groups.setdefault(names[g.group], []).append(v.index)
    return o, P.reshape(-1, 3), {k: np.array(v) for k, v in groups.items()}


def rig_weights(name):
    key = "w:" + name
    if key not in _cache:
        with open(os.path.join(RIGS, f"weights.{name}.json"), encoding="utf-8") as f:
            raw = json.load(f)["weights"]
        out = {}
        for bone, rows in raw.items():
            w = np.zeros(N)
            for i, x in rows:
                if i < N:
                    w[i] = x
            out[bone] = w
        _cache[key] = out
    return {k: v.copy() for k, v in _cache[key].items()}


class Part:
    """A fitted MakeHuman part (eyes, teeth ...) bound to base vertices."""

    def __init__(self, folder, name):
        d = os.path.join(USER, folder, name)
        self.v, self.vt, self.faces, self.uvs = [], [], [], []
        with open(os.path.join(d, name + ".obj"), encoding="utf-8", errors="ignore") as f:
            for l in f:
                s = l.split()
                if not s:
                    continue
                if s[0] == "v":
                    self.v.append(s[1:4])
                elif s[0] == "vt":
                    self.vt.append([float(s[1]), float(s[2])])
                elif s[0] == "f":
                    c = [x.split("/") for x in s[1:]]
                    self.faces.append([int(x[0]) - 1 for x in c])
                    self.uvs.append([int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in c])
        idx, w, off, self.scales, reading = [], [], [], {}, False
        with open(os.path.join(d, name + ".mhclo"), encoding="utf-8", errors="ignore") as f:
            for l in f:
                s = l.split()
                if not s or s[0].startswith("#"):
                    continue
                if s[0] in ("x_scale", "y_scale", "z_scale"):
                    self.scales[s[0][0]] = (int(s[1]), int(s[2]), float(s[3]))
                elif s[0] == "verts":
                    reading = True
                elif reading and s[0].isdigit():
                    if len(s) >= 9:
                        idx.append([int(x) for x in s[:3]])
                        w.append([float(x) for x in s[3:6]])
                        off.append([float(x) for x in s[6:9]])
                    else:
                        idx.append([int(s[0])] * 3)
                        w.append([1, 0, 0])
                        off.append([0, 0, 0])
                elif reading:
                    reading = False
        self.idx, self.w, self.off = np.array(idx), np.array(w), np.array(off)
        assert len(self.idx) == len(self.v), (name, len(self.idx), len(self.v))

    def fit(self, P):
        s = {}
        for ax, col in (("x", 0), ("y", 2), ("z", 1)):
            a, b, den = self.scales.get(ax, (0, 0, 0))
            s[ax] = abs(P[a, col] - P[b, col]) / den if den else 0.1
        o = np.stack([self.off[:, 0] * s["x"], -self.off[:, 2] * s["z"], self.off[:, 1] * s["y"]], 1)
        return np.einsum("vkc,vk->vc", P[self.idx], self.w) + o

    def carry(self, field):
        """Any per-base-vertex array (deltas, weights) moved onto the part."""
        return np.einsum("vk...,vk->v...", field[self.idx], self.w)
