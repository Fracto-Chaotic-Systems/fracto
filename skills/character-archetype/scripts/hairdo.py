"""Living hair: locks that follow a style's flow, grow with age and can move.

A style (from an inventory file) is a handful of flow weights. Guides, one per
lock, are walked outward through that flow; the strands of a lock gather toward
its guide. Because a guide walk is cheap and repeatable, the same head is walked
again in other states (startled, clearing the face, leaning) and the difference
becomes a shape key: the hair moves as hair, not as a stretched solid.

Rules enforced here, whatever the style: the face stays free, the ears and
lobes stay in view from the front and the side, and nothing enters skin or cloth.
"""
import math

import numpy as np
from mathutils import Vector

from strands import unit

DEFAULT = dict(back=0.5, up=0.3, out=0.0, side=0.0, lean=0.0, swirl=0.0, gravity=0.5, curl=0.0, flick=0.0, wave=0.0,
               crest=0.0, wings=0.0, locks=50, clump=0.75, volume=1.0, length=1.0)
# what the hair does by itself: changes to the flow, applied to the same strands
STATES = {
    "hairAlert": dict(up=0.5, out=0.4, gravity=-0.35, flick=0.55, stand=0.3, lift=0.4, sleek=-1.6),
    "hairClear": dict(back=1.5, up=0.5, side=0.5, gravity=-0.1, clear=1.0),
    "hairLeanLeft": dict(push=1.1, gravity=-0.15),
    "hairLeanRight": dict(push=-1.1, gravity=-0.15),
    # Gestures. `set` replaces the style's own weights, so every docent does the same
    # thing whatever the hairstyle; `mane` is the same for neck and under the chin.
    "hairWrap": dict(set=dict(back=1.6, up=-0.2, out=-0.45, side=0, lean=0, swirl=0, gravity=0.7, curl=0, flick=0, wave=0, sleek=1, gather=1.1, clump=0.45)),
    "hairConfront": dict(set=dict(back=0.0, up=1.7, out=0.12, side=0, lean=0, swirl=0, gravity=0, curl=0, flick=0, wave=0, stand=0.35, lift=0.45, fore=1.0),
                         mane=dict(sleek=0, out=0.5, gravity=0.25, stand=0.45, lift=0.4)),
    # one wave in three phases: weights that go round 1, 2, 3 make it travel
    "hairRoll1": dict(set=dict(roll=0.0)),
    "hairRoll2": dict(set=dict(roll=2 * math.pi / 3)),
    "hairRoll3": dict(set=dict(roll=4 * math.pi / 3)),
}


def roll_weights(amount, turns):
    """Slider values of the travelling wave after `turns` full waves."""
    return {f"hairRoll{i + 1}": amount * (0.5 + 0.5 * math.cos(2 * math.pi * (turns - i / 3))) for i in range(3)}


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def calm(style):
    """0 for hair that goes its own way, 1 for hair that lies slicked down."""
    return min(1.0, max(0.0, style.get("sleek", 0)))


class Body:
    """What hair collides with, and what it must keep clear of."""

    def __init__(self, tree, ears, face_y, brow_z, centre, radius):
        self.tree, self.ears, self.centre, self.radius = tree, ears, centre, radius
        self.face_y, self.brow_z = face_y, brow_z

    def settle(self, p, layer, under_chin=False):
        for c, r in self.ears:
            # a column outward from the ear, so it is not hidden from the side either
            beyond = (p[:, 0] - c[0]) * np.sign(c[0]) > -r[0]
            q = (p[:, 1:] - c[1:]) / r[1:]
            d = np.linalg.norm(q, axis=1)
            i = np.nonzero(beyond & (d < 1))[0]
            if len(i):
                e = q[i] + 1e-6
                e[:, 0] = np.where(e[:, 1] < 0.35, np.abs(e[:, 0]) + 0.25, e[:, 0])  # low: round behind the lobe
                p[i, 1:] = c[1:] + e / np.linalg.norm(e, axis=1, keepdims=True) * r[1:]
        if not under_chin:
            depth = self.face_y - 0.55 * self.radius * smooth(self.brow_z, self.brow_z + 0.35 * self.radius, p[:, 2])
            p[:, 1] = np.maximum(p[:, 1], np.where(p[:, 2] < self.brow_z + 0.35 * self.radius, depth, -9))
        nor = np.zeros_like(p)
        for i in range(len(p)):
            hit, n, _, _ = self.tree.find_nearest(Vector(p[i]))
            gap = (Vector(p[i]) - hit).dot(n)
            if gap < layer[i]:
                p[i] += np.array(n) * (layer[i] - gap)
            nor[i] = n
        return p, unit(nor * 0.4 + unit(p - self.centre) * 0.6)


def flow(style, body, part):
    """Combing direction at any point round the head, for one style."""
    c, R = body.centre, body.radius

    def aim(p):
        q = (p - c) / R
        top = smooth(-0.2, 0.7, q[:, 2])
        front = smooth(0.0, -0.75, q[:, 1])
        past = smooth(0.2, 1.0, q[:, 1])
        radial = unit(q * [1, 1, 0.25] + 1e-6)
        side = np.tanh((q[:, 0] - part) / 0.15)
        back = np.maximum(style["back"], 0.6 * front)  # over the forehead hair always leaves the face
        d = np.zeros_like(p)
        d[:, 1] += back * (1 - 0.75 * past)
        d[:, 2] += style["up"] * (0.35 + 0.65 * top) - 0.35 * back * past
        d += radial * style["out"]
        d[:, 0] += side * style["side"] * (0.4 + 0.6 * top) + style["lean"] * top + style.get("push", 0)
        if style.get("gather"):  # behind the head the two sides close toward the middle
            d[:, 0] -= np.tanh(q[:, 0] / 0.22) * style["gather"] * smooth(-0.1, 0.55, q[:, 1])
        if style["swirl"]:
            d += np.stack([-q[:, 1], q[:, 0], 0 * q[:, 0]], 1) * style["swirl"]
        return unit(d + 1e-6)

    return aim


def walk(style, body, aim, root, normal, length, layer, phase, turn, segs, lift, under_chin=False):
    """Guide curves. Every random number comes in as an argument, so that a
    second walk in another state gives the same strands."""
    down = np.array([0, 0, -1.0])
    lift = min(0.95, lift * (1 - 0.6 * calm(style)) + style.get("lift", 0))
    g0 = max(0.0, style["gravity"])
    stand = style.get("stand", 0)
    d = unit(aim(root) * (1 - lift) + normal * lift)
    p, nor = root + normal * 0.001, normal
    pts, nors = [p - normal * 0.003], [normal]
    dt = 1 / segs
    for s in range(1, segs + 1):
        t = s / segs
        g = min(1.0, g0 * t**1.15)
        want = unit(aim(p) * (1 - g) + down * g + nor * 0.8 * stand)
        if style.get("fore"):  # up first, then over toward the front, the tip turning down
            # only the crown does so: locks from the temples would pass the eyes
            high = smooth(0.15, 0.75, (p[:, 2] - body.centre[2]) / body.radius)[:, None]
            want = unit(want + high * np.array([0, -1.0, 0]) * style["fore"] * 3.6 * smooth(0.2, 0.8, t) + high * down * style["fore"] * 2.4 * smooth(0.6, 1.0, t))
        # a curling lock listens to the flow at its root and to its own roll after
        free = (min(0.92, 0.33 * style["curl"]) * t ** 0.6)
        d = unit(d * (0.5 + 0.5 * free) + want * (0.5 - 0.5 * free))
        if s == 1:  # each lock rolls about its own axis, fixed at the root; a
            axis = unit(np.cross(d, nor) + 1e-6)  # roll toward the normal would end as a spike
        side = unit(axis - d * np.einsum("nc,nc->n", axis, d)[:, None] + 1e-6)
        out = np.cross(side, d)
        # locks roll outward and up, each a little its own way
        roll = style["curl"] * t**1.2 * dt * 2.2 * turn + style["flick"] * smooth(0.45, 1, t) * dt * 2.2
        d = unit(d * np.cos(roll)[:, None] + out * np.sin(roll)[:, None])
        sway = style["wave"] * 0.75 * np.sin(phase + t * 7.0)
        p = p + unit(d + side * sway[:, None]) * (length * dt)[:, None]
        p, nor = body.settle(p.copy(), layer * smooth(0, 0.3, t), under_chin)
        pts.append(p.copy())
        nors.append(nor)
    return np.stack(pts, 1), np.stack(nors, 1)


class Growth:
    """One growth of hair (scalp, neck or under the chin), fixed in its random
    choices; `shape(style)` gives its strands in any state."""

    def __init__(self, rng, body, root, normal, near, length, locks, layer, segs, lift, width, under_chin=False, stem=0.55):
        n = len(root)
        self.stem = stem  # width at the root, as a share of the full width
        self.body, self.root, self.normal, self.near = body, root, normal, near
        self.segs, self.lift, self.under = segs, lift, under_chin
        locks = max(3, min(locks, n))
        # spread-out lock centres: farthest-point choice
        pick = [int(rng.integers(n))]
        dist = np.linalg.norm(root - root[pick[0]], axis=1)
        while len(pick) < locks:
            pick.append(int(np.argmax(dist * rng.uniform(0.75, 1, n))))
            dist = np.minimum(dist, np.linalg.norm(root - root[pick[-1]], axis=1))
        self.pick = np.array(pick)
        self.lock = np.argmin(np.linalg.norm(root[:, None] - root[self.pick][None], axis=2), 1)
        m = locks
        self.length = length[self.pick] * rng.uniform(0.78, 1.14, m)
        self.layer = layer * rng.uniform(0.35, 1.0, m)
        self.phase = 7 * (root[self.pick] @ np.array([1, 0.6, 0.5])) / body.radius + rng.normal(0, 0.4, m)
        self.turn = rng.uniform(0.7, 1.15, m)
        self.bias = rng.normal(0, 0.13, (m, 3))
        self.short = rng.uniform(0.0, 0.3, n) ** 1.3  # strands end before their lock does
        self.fan = rng.normal(0, 1, (n, 3))
        self.high = rng.random(n) * layer
        self.twist = rng.normal(size=(n, 1, 3))
        self.width = width * rng.uniform(0.7, 1.25, n)
        self.tone = rng.uniform(-1, 1, n)
        self.lock_tone = rng.uniform(-1, 1, m)[self.lock]

    def strands(self, style, part):
        b, lie = self.body, calm(style)
        base = flow(style, b, part)
        aim = lambda p: unit(base(p) + self.bias * (1 - 0.85 * lie))
        G, GN = walk(style, b, aim, self.root[self.pick], self.normal[self.pick], self.length, self.layer * (1 - 0.6 * lie), self.phase,
                     self.turn, self.segs, self.lift, self.under)
        k = self.lock
        t = np.linspace(0, 1, self.segs + 1)[None, :] * (1 - self.short[:, None])
        at = t * self.segs
        i = np.minimum(at.astype(int), self.segs - 1)
        f = (at - i)[..., None]
        row = np.arange(len(k))[:, None]
        g, gn = G[k], GN[k]
        P = g[row, i] * (1 - f) + g[row, i + 1] * f
        N = unit(gn[row, i] * (1 - f) + gn[row, i + 1] * f)
        away = (self.root - self.root[self.pick][k])[:, None]
        gather = 1 - style["clump"] * smooth(0.05, 0.85, t)[..., None]
        belly = np.sin(np.pi * np.clip(t, 0, 1))[..., None]
        P = P + away * gather + self.fan[:, None] * 0.0032 * belly * (1 - 0.8 * lie) + N * (self.high[:, None, None] * belly * 0.8 * (1 - 0.7 * lie))
        for s in range(1, self.segs + 1):
            P[:, s], _ = b.settle(P[:, s].copy(), np.full(len(P), 0.0012 + 0.0062 * lie), self.under)
        # lying hair must show from its very root, or tight hair looks like a bald patch
        P[:, 0] += self.normal * 0.0068 * lie
        if style.get("roll") is not None:
            # water: crests run from the brow to the nape and out along the strands;
            # long hair moves farther, short hair less but never invisibly
            size = (0.011 + 0.125 * self.length[k])[:, None] * (1 - 0.5 * lie) * smooth(0.08, 0.7, t)
            q = (P[..., 1] - b.centre[1]) / b.radius
            wave = np.cos(2 * math.pi * (0.62 * q + 0.55 * t) - style["roll"])
            P = P + N * (size * wave)[..., None]
            for s in range(1, self.segs + 1):
                P[:, s], _ = b.settle(P[:, s].copy(), np.full(len(P), 0.0012 + 0.0062 * lie), self.under)
        for _ in range(3):  # no kinks: hair bends, it does not fold
            P[:, 1:-1] = 0.5 * P[:, 1:-1] + 0.25 * (P[:, :-2] + P[:, 2:])
        return P, N

    def shape(self, style, part):
        """Ribbon vertices and normals for one state."""
        P, N = self.strands(style, part)
        segs = self.segs
        tan = unit(np.gradient(P, axis=1) + 1e-9)
        side = unit(np.cross(tan, N) + 0.22 * self.twist)
        rings, nn = [], []
        for s in range(segs):
            u = s / segs
            w = self.width[:, None] * 0.5 * (self.stem + (1 - self.stem) * smooth(0, 0.2 + 0.4 * (self.stem < 0.5), u)) * (1 - smooth(0.45, 1.05, u))
            rings += [P[:, s] - side[:, s] * w, P[:, s] + side[:, s] * w]
            nn += [N[:, s], N[:, s]]
        rings.append(P[:, segs])
        nn.append(N[:, segs])
        return np.stack(rings, 1).reshape(-1, 3), np.stack(nn, 1).reshape(-1, 3)

    def topology(self):
        n, segs = len(self.root), self.segs
        k = 2 * segs + 1
        base = np.arange(n)[:, None] * k
        F = []
        for s in range(segs - 1):
            F += (base + np.array([2 * s, 2 * s + 1, 2 * s + 3, 2 * s + 2])).tolist()
        F += (base + np.array([2 * segs - 2, 2 * segs - 1, 2 * segs])).tolist()
        along = np.repeat(np.arange(segs + 1), 2)[:k] / segs
        return F, np.repeat(np.arange(n), k), np.tile(along, n)


def in_state(style, change, answer=1.0, scalp=True):
    """The style as it is while a movement holds. Weights in `set` replace the
    style's own; the others are added, scaled by how strongly this hair answers."""
    s = dict(style)
    if "set" in change:
        s.update(change["set"] if scalp or "mane" not in change else change["mane"])
        return s
    for k, v in change.items():
        s[k] = s.get(k, 0) + v * answer
    if change.get("clear"):
        s["lean"] = s["lean"] * 0.3
    return s
