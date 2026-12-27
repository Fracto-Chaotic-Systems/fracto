"""A head that fits its body: in a population, heads and frames track each other.

Heads and bodies come from many genes that know nothing of each other, so a slight docent could
get one of the largest heads. This measures both on the kit's own body and moves the gene `head.scale` so that only
KEEP of what sets a head apart from its frame is left. Pure numpy, no Blender. Used by population.py.
"""
import gzip
import json
import os

import numpy as np

GENE = "head.scale"
KEEP = 0.35  # 0: every head is the same share of its frame; 1: as the genes had it
TYPICAL = 0.5304  # head to frame, the middle of the docents
TYPES = {"f32": np.float32, "i16": np.int16, "u16": np.uint16, "u8": np.uint8, "u32": np.uint32}


class Kit:
    """The body of a kit and what every gene does to it."""

    def __init__(self, folder):
        with open(os.path.join(folder, "kit.json"), encoding="utf-8") as f:
            self.doc = json.load(f)
        with gzip.open(os.path.join(folder, "kit.bin")) as f:
            self.raw = f.read()
        body = self.doc["parts"]["body"]
        self.position = self.block(body["position"]).reshape(-1, 3)
        self.names = [j["name"] for j in self.doc["skeleton"]]
        self.heads = np.array([j["head"] for j in self.doc["skeleton"]], float)
        self.genes = {g["name"]: g for g in self.doc["genes"] if "range" in g}
        x, _, z = self.position.T
        self.skull = np.nonzero((z > 1.16) & (np.abs(x) < 0.12))[0]  # above the eyes, without the ears
        near = np.nonzero((np.abs(x) < 0.0005) & (np.abs(z - 1.038) < 0.002))[0]
        self.chin = near[np.argmin(self.position[near, 1])]
        self.changes = {}
        for name in self.genes:
            for s in self.doc["changes"].get(name, []):
                self.changes.setdefault(name, []).append((s["value"], self.dense(s["parts"].get("body"), len(self.position)),
                                                          self.dense(s.get("joints"), len(self.heads))))

    def block(self, at):
        offset, count, kind = at[:3]
        a = np.frombuffer(self.raw, TYPES[kind], count, offset).astype(float)
        return a * at[3] if len(at) > 3 else a

    def dense(self, change, count):
        if not change:
            return None
        d = self.block(change["d"]).reshape(-1, 3)
        if "i" not in change:
            return d
        out = np.zeros((count, 3))
        out[self.block(change["i"]).astype(int)] = d
        return out

    def shape(self, genes):
        """Skin and joints of one individual, not scaled to its height."""
        body, joints = self.position.copy(), self.heads.copy()
        for name, samples in self.changes.items():
            g = self.genes[name]
            value = min(g["range"][1], max(g["range"][0], genes.get(name, g["value"])))
            at = sorted([(g["value"], None, None), *samples], key=lambda s: s[0])
            i = min(len(at) - 1, max(1, next((k for k, s in enumerate(at) if s[0] >= value), len(at) - 1)))
            t = (value - at[i - 1][0]) / (at[i][0] - at[i - 1][0])
            for (_, skin, bones), w in ((at[i - 1], 1 - t), (at[i], t)):
                if skin is not None:
                    body += skin * w
                if bones is not None:
                    joints += bones * w
        return body, joints

    def ratio(self, genes):
        """Size of the head (its breadth, depth and height) to that of the frame (up to the neck, shoulders, torso)."""
        body, joints = self.shape(genes)
        j = dict(zip(self.names, joints))
        skull = body[self.skull]
        breadth, depth, _ = np.ptp(skull, axis=0)
        head = breadth * depth * (skull[:, 2].max() - body[self.chin, 2])
        frame = ((j["neck_01"][2] - body[:, 2].min()) * np.linalg.norm(j["upperarm_l"] - j["upperarm_r"])
                 * (j["neck_01"][2] - j["thigh_l"][2]))
        return float((head / frame) ** (1 / 3))


def fit(kit, genes):
    """The value of `head.scale` that suits this body."""
    low, high = kit.genes[GENE]["range"]
    off = kit.ratio(genes) / TYPICAL
    return round(min(high, max(low, genes[GENE] * off ** (KEEP - 1))), 4)


def fit_all(folder, individuals):
    kit = Kit(folder)
    for p in individuals:
        p["genes"][GENE] = fit(kit, p["genes"])
