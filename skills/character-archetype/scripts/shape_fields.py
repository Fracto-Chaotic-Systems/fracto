"""Proportion fields: smooth local scalings that turn a human into a species.

Each field scales a region about a joint with a soft edge. It changes positions
P and, by the same linear factor, the expression deltas D, so blinks still
close bigger eyes and jaws still open on bigger heads. Because joint markers,
eye, teeth and clothing helpers are base-mesh vertices too, the skeleton and
every fitted part follow without extra work.
"""
import numpy as np

import anatomy


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def scale(P, D, w, pivot, s):
    k = 1 + w[:, None] * (np.broadcast_to(np.asarray(s, float), (3,)) - 1)
    P[:] = pivot + (P - pivot) * k
    D *= k[None].astype(np.float32)


def joint(P, groups, name):
    return P[groups["joint-" + name]].mean(0)


def remap(d, a, b, k):
    """Radius d -> new radius: k*d inside a, unchanged outside b, and a cubic
    between that never decreases, so enlarging cannot fold the skin."""
    t = np.clip((d - a) / (b - a), 0, 1)
    h = b - a
    mid = ((2 * t**3 - 3 * t**2 + 1) * k * a + (t**3 - 2 * t**2 + t) * h * k
           + (3 * t**2 - 2 * t**3) * b + (t**3 - t**2) * h)
    return np.where(d < a, k * d, np.where(d > b, d, mid))


def eyes(P, D, groups, k, apart):
    a0 = P.copy()
    r = np.linalg.norm(P[groups["helper-l-eye"]] - joint(P, groups, "l-eye"), axis=1).max()
    a, b = 1.2 * r, 4.2 * r
    assert 3 * (b - k * a) / (b - a) > max(k, 1), "eye.scale too large for its falloff"
    for side, sign in (("l", 1), ("r", -1)):
        c = joint(a0, groups, side + "-eye")
        d = np.linalg.norm(a0 - c, axis=1)
        f = remap(d, a, b, k) / np.maximum(d, 1e-6)
        P += (a0 - c) * (f - 1)[:, None]
        D *= np.maximum(f, 1)[None, :, None].astype(np.float32)
        # apart, and back into the skull by part of the added radius
        w = 1 - smooth(a, b, d)
        P += w[:, None] * np.array([sign * apart, 0.4 * r * (k - 1), 0.0])


def round_eyes(V, centres):
    """Lay the iris, a flat disc in the asset, on the ball with the slight bulge of a cornea.
    V: vertices of both eyeballs, changed in place; the line of sight is -y. The game does the
    same (fracto-ui, population/KitEyes.js): keep them in step."""
    away = np.stack([np.linalg.norm(V - c, axis=1) for c in centres])
    for side, c in enumerate(centres):
        mine = away.argmin(0) == side
        v = V[mine] - c
        far = np.maximum(np.linalg.norm(v, axis=1), 1e-9)
        angle = np.degrees(np.arccos(-v[:, 1] / far))
        white = np.sort(far[(angle > 33) & (angle < 60)])
        ball = white[int(len(white) * 0.6)]
        to = ball * (1 + 0.055 * np.maximum(0, 1 - (angle / 31) ** 2))
        V[mine] = c + v * ((far + (to - far) * (1 - smooth(24, 31, angle))) / far)[:, None]


def ears(P, D, groups, k, lobe, taper):
    """Bigger ears with rounded tops and lobes drawn down to a point.

    Returns the ear weight and the lobe parameter (0 at mid ear, 1 at the tip)."""
    mask, low = np.zeros(len(P)), np.zeros(len(P))
    e = groups["ears"]
    for sign in (1, -1):
        v = e[P[e, 0] * sign > 0]
        c = P[v].mean(0)
        x = P[:, 0] * sign
        root = np.percentile(x[v], 12)
        w = np.zeros(len(P))
        w[v] = smooth(root - 0.004, root + 0.007, x[v])
        pivot = np.array([sign * root, P[v, 1].min() + 0.006, c[2]])
        scale(P, D, w, pivot, [1 + (k - 1) * 0.8, k, k])
        zmin, zmid = P[v, 2].min(), P[v, 2].mean()
        q = np.clip((zmid - P[:, 2]) / (zmid - zmin), 0, 1) * (w > 0)
        tip = v[np.argsort(P[v, 2])[:12]]
        axis = P[tip].mean(0)
        pull = w * q**2
        for c_ in (0, 1):
            P[:, c_] += (axis[c_] - P[:, c_]) * taper * pull * (0.35 if c_ == 0 else 1)
        P[:, 2] -= lobe * w * q**2.2
        mask += w
        low += w * q
    return np.clip(mask, 0, 1), low


def head(P, D, groups, k, forward):
    n = joint(P, groups, "neck")
    s = (P[:, 2] - n[2]) - 0.35 * (P[:, 1] - n[1])
    w = smooth(0.012, 0.085, s)
    scale(P, D, w, n + np.array([0, -0.006, 0.045]), k)
    P[:, 1] -= forward * w
    return w


NECK = {"fill": 0.021, "columns": 0.0115, "sides": 0.016, "slopes": 0.013}
# the points of the vertebrae down the back of the neck, on the template: height, size in metres
SPINE = ((1.496, 0.0014), (1.474, 0.0026), (1.452, 0.0036), (1.430, 0.0046), (1.406, 0.0064), (1.382, 0.0044))


def nape(P, T, amount):
    """A strong neck from behind (user, 2026-12-25): the hollow under the skull is filled, a
    column of muscle stands on either side of the spine, and slopes run out to the shoulders.
    The front of the neck is left alone. T: the template; the clothes' shell moves along."""
    x, y, z = np.abs(T[:, 0]), T[:, 1], T[:, 2]
    side = np.where(T[:, 0] < 0, -1, 1)
    round_ = np.degrees(np.arctan2(x, y + 0.022))  # about the middle of the neck: 0 behind, 90 beside
    behind = smooth(105, 40, round_) * smooth(-0.045, -0.01, y)
    tall = smooth(1.335, 1.452, z) * smooth(1.552, 1.478, z)
    near = smooth(0.075, 0.04, x)
    middle = smooth(1.375, 1.46, z) * smooth(1.53, 1.49, z)
    P[:, 1] += amount * behind * near * tall * NECK["fill"]
    column = np.exp(-((np.maximum(np.abs(x - 0.031) - 0.004, 0) / 0.0145) ** 2))
    column[13380:] = smooth(0.062, 0.035, x[13380:])  # cloth lies over the muscles, not in the furrow
    P[:, 1] += amount * behind * middle * NECK["columns"] * column
    beside = np.exp(-(((round_ - 62) / 24) ** 2)) * smooth(-0.045, -0.015, y) * near
    P[:, 0] += amount * side * beside * middle * NECK["sides"]
    # from the neck out to the shoulders
    slope = np.exp(-(((x - 0.062) / 0.034) ** 2) - ((y - 0.016) / 0.024) ** 2 - ((z - 1.42) / 0.034) ** 2)
    P += (amount * slope * NECK["slopes"])[:, None] * np.stack([0.2 * side, np.full(len(T), 0.7), np.full(len(T), 0.6)], 1)


def spine_zone(T):
    """1 where the skin has to be fine enough to carry the vertebrae."""
    return ((np.abs(T[:, 0]) < 0.028) & (T[:, 1] > -0.03) & (T[:, 2] > 1.365) & (T[:, 2] < 1.52)) * 1.0


def vertebrae(T, amount):
    """How far the spine stands out behind, in metres on the template."""
    out = np.zeros(len(T))
    for z, size in SPINE:
        out += size * np.exp(-(((T[:, 2] - z) / 0.0080) ** 2) - (T[:, 0] / 0.0095) ** 2)
    # a low ridge joins them
    out += 0.0026 * np.exp(-((T[:, 0] / 0.0075) ** 2)) * smooth(1.365, 1.40, T[:, 2]) * smooth(1.52, 1.47, T[:, 2])
    return amount * out * (T[:, 1] > -0.03)


# The left collar bone on the skin of the template, from the breastbone to the tip of the
# shoulder: x, y, z, then how the skin runs across it (back, up), and per point the half
# width and the height of what shows, in metres. After ordinary anatomy: about 14.5 cm from
# end to end; the inner two thirds bow forward, the outer third backward; thick at the
# breastbone, narrowest in the middle (about 13 mm), flat and broad at the shoulder.
CLAVICLE = np.array([
    [0.016, -0.0700, 1.3705, 0.37, 0.93, 0.0100, 0.0090],
    [0.035, -0.0725, 1.3630, 0.58, 0.81, 0.0078, 0.0088],
    [0.060, -0.0650, 1.3610, 0.77, 0.64, 0.0068, 0.0088],
    [0.080, -0.0570, 1.3620, 0.81, 0.58, 0.0067, 0.0092],
    [0.100, -0.0455, 1.3685, 0.79, 0.61, 0.0070, 0.0094],
    [0.120, -0.0310, 1.3780, 0.85, 0.53, 0.0078, 0.0084],
    [0.140, -0.0170, 1.3835, 0.98, 0.20, 0.0095, 0.0040],
    [0.158, -0.0150, 1.3770, 1.00, 0.00, 0.0105, 0.0020],
])
# Both bones as they are, moved this far outward (user, 2026-12-25): the inner points stand
# about 2 cm apart on a docent, and the far ends come to lie on the shoulders.
APART = 0.0038
# They are subtle ridges, not bars (user, 2026-12-28): so much of the heights above is seen, and of the hollows round them.
RIDGE, HOLLOWS = 0.55, 0.5


def _along(T, apart=APART):
    """Per vertex: distance across the collar bone's line (up and back is positive), distance
    off the skin there, and the bone's half width, height and the way out of the skin.
    First comes the place along the bone, on the scale of CLAVICLE."""
    x = np.abs(T[:, 0]) - apart
    y, z, back, up, wide, high = (np.interp(x, CLAVICLE[:, 0], c) for c in CLAVICLE.T[1:])
    n = np.hypot(back, up)
    back, up = back / n, up / n
    dy, dz = T[:, 1] - y, T[:, 2] - z
    return x, dy * back + dz * up, dy * -up + dz * back, wide, high, back, up


def clavicle_zone(T):
    """1 where the skin has to be fine enough to carry the collar bones."""
    x, across, off, *_ = _along(T, 0)  # the finer faces stay where they are
    # wider than the bone by the size of the coarse faces there, all of whose corners count
    return ((x < 0.178) & (across > -0.034 - 0.014 * smooth(0.05, 0.09, x)) & (across < 0.050) & (np.abs(off) < 0.03)) * 1.0


def bone_shade(T):
    """How light the skin stays (1: all) in the hollows round the collar bones and beside the
    spine: a soft light alone would not show them."""
    x, a, off, *_ = _along(T)
    here = np.abs(off) < 0.04
    above = np.exp(-(((x - 0.072) / 0.036) ** 2) - ((a - 0.0195) / 0.0105) ** 2) * here
    below = np.exp(-(((x - 0.090) / 0.045) ** 2) - ((a + 0.0165) / 0.0095) ** 2) * here
    notch = np.exp(-((T[:, 0] / 0.0095) ** 2) - ((T[:, 2] - 1.3770) / 0.0120) ** 2) * here
    beside = np.exp(-(((np.abs(T[:, 0]) - 0.0135) / 0.0045) ** 2)) * smooth(1.38, 1.41, T[:, 2]) * smooth(1.50, 1.47, T[:, 2]) * (T[:, 1] > -0.03)
    out = 1 - np.clip(0.15 * above + 0.07 * below + 0.26 * notch + 0.16 * beside, 0, 0.36)
    for form in shown():
        out = out * (1 - anatomy.shade(T, form))
    return out


def clavicles(T, amount):
    """The collar bones as they show through the skin (user, 2026-12-25), with the hollow above
    them, a shallow one below toward the shoulder, and the notch between them. Returns the
    movement of each vertex, in metres on the template."""
    x, a, off, wide, high, back, up = _along(T)
    ends = smooth(0.004, 0.016, x) * smooth(0.150, 0.122, x)  # the last part lies under the tunic, which it must not lift
    # steeper above than below, as the bone's upper edge is
    ridge = RIDGE * high * np.exp(-np.abs(a / np.where(a > 0, wide * 1.0, wide * 1.25)) ** 2.1)
    head = 0.0016 * np.exp(-(((x - 0.021) / 0.011) ** 2) - (a / 0.011) ** 2)  # the end at the breastbone
    above = -0.0115 * np.exp(-(((x - 0.072) / 0.034) ** 2) - ((a - 0.0205) / 0.0105) ** 2)
    below = -0.0050 * np.exp(-(((x - 0.108) / 0.026) ** 2) - ((a + 0.0200) / 0.0110) ** 2)
    notch = -0.0065 * np.exp(-((T[:, 0] / 0.0095) ** 2) - ((T[:, 2] - 1.3760) / 0.0120) ** 2)
    out = amount * ((ridge + head) * ends + HOLLOWS * (above + below) + 0.8 * notch) * (np.abs(off) < 0.04)
    return out[:, None] * np.stack([np.zeros(len(T)), -up, back], 1)


# what else shows under the skin, from anatomy.json (both: user, 2026-12-25)
SHOWN = ("sternocleidomastoid", "trapezius")


def shown():
    forms = anatomy.library()
    return [forms[n] for n in SHOWN]


def relief(T, g):
    """All that stands out on the refined skin of a docent with the genes g, in metres on the
    template: the spine of the neck, the collar bones and the forms of anatomy.py."""
    lean = 1 - 1.2 * (g["weight"] - 0.33)  # the less flesh, the more bone and muscle show
    out = clavicles(T, lean)
    for form in shown():
        out += anatomy.field(T, form) * (lean * strength(g))
    out[:, 1] += vertebrae(T, strength(g))
    return out


def torso_zone(T):
    """1 on the trunk of the template, 0 on neck, arms and lower legs."""
    x, z = np.abs(T[:, 0]), T[:, 2]
    arm = smooth(0.135, 0.175, x - 0.25 * np.clip(1.27 - z, 0, 0.1)) * smooth(1.12, 1.2, z)
    arm = np.maximum(arm, smooth(0.2, 0.24, x) * smooth(0.86, 0.9, z))
    arm = np.maximum(arm, smooth(0.3, 0.34, x))  # the hands hang lower than the hips
    return (1 - arm) * (1 - smooth(1.33, 1.385, z)) * smooth(0.58, 0.82, z)


def rib_arch(T):
    """How far (m) a point lies above the lower edge of the ribs: from the tip of the
    breastbone (z 1.185) down and round to the lowest rib at the side (z 1.055)."""
    x = np.abs(T[:, 0])
    return T[:, 2] - (1.185 - 0.13 * np.tanh((np.sqrt(x * x + 3e-4) - 0.0173) / 0.085))


def ribcage(T, amount):
    """The push outwards that makes a barrel of the chest and fills the belly up to it, with
    the breastbone, the arch of the lowest ribs and the ribs above it. The clothes (the
    vertices after the body's) take all of it but the single ribs."""
    x, z = T[:, 0], T[:, 2]
    a = np.arctan2(x, -(T[:, 1] + 0.013))  # 0 at the breastbone, half a turn at the spine
    c = np.cos(a)
    front, side, back = np.clip(c, 0, 1), np.sin(a) ** 2, np.clip(-c, 0, 1)
    skin = np.arange(len(T)) < 13380
    chest = smooth(0.99, 1.15, z) * (1 - smooth(1.21, 1.39, z))
    belly = smooth(0.86, 1.0, z) * (1 - smooth(1.09, 1.2, z))
    out = amount * (chest * (0.029 * front ** 1.5 + 0.021 * side + 0.011 * back)
                    + belly * (0.021 * front + 0.018 * side + 0.003 * back))
    # the lower ribs stand out in front too, so that the chest goes over into the belly
    # in one line; without this the breast muscles alone would carry the tunic like a bosom
    out += 0.016 * front * smooth(0.86, 1.08, z) * (1 - smooth(1.13, 1.24, z))
    s = rib_arch(T)
    edge = 0.0048 * np.exp(-((s - 0.012) / 0.02) ** 2) - 0.0026 * np.exp(-((s + 0.025) / 0.025) ** 2)
    out += edge * smooth(-0.3, 0.6, c)
    out += 0.006 * np.exp(-(x / 0.02) ** 2) * smooth(1.13, 1.18, z) * (1 - smooth(1.33, 1.37, z)) * (c > 0)
    out += 0.003 * np.exp(-(x / 0.014) ** 2) * smooth(1.02, 1.06, z) * (1 - smooth(1.1, 1.17, z)) * front
    out += skin * 0.0024 * np.cos(2 * np.pi * (s - 0.012) / 0.044) * smooth(0.0, 0.03, s) * (1 - smooth(0.1, 0.17, s)) \
        * smooth(0.03, 0.07, np.abs(x)) * smooth(-0.75, 0.0, c)
    return np.stack([np.sin(a), -c, 0 * a], 1) * out[:, None]


def frailty(g):
    """0 for the archetype, about 1 for the slightest build, below 0 for the sturdiest."""
    return 0.5 * (0.33 - g["weight"]) / 0.21 + 0.2 * (0.8 - g["muscle"]) / 0.2 \
        - 0.3 * (g["t:torso-scale-horiz"] + g["t:torso-scale-depth"])


def trunk_gender(g):
    """The trunk of a docent has no female form (no breasts, waist or hips); what is left
    of the two qualities there is a little more or less breadth."""
    return 0.9 + 0.06 * (g["masc"] - g["fem"])


def torso(P, T, groups, change, g, edges):
    """The trunk. change: from this shape to the same person with the trunk's own gender."""
    w = torso_zone(T)
    w[np.concatenate([v for n, v in groups.items() if n.startswith("joint")])] = 0
    # a difference in stature stays out of it: every height keeps its level
    trunk = np.flatnonzero(w[:13380] > 0.5)
    at = np.arange(0.7, 1.4, 0.02)
    near = np.exp(-((T[trunk, 2][None] - at[:, None]) / 0.025) ** 2)
    move = change + ribcage(T, 1 + 0.45 * frailty(g))
    move[:, 2] -= np.interp(T[:, 2], at, (near @ change[trunk, 2]) / near.sum(1))
    P += move * w[:, None]
    # nothing is left of the nipples: the skin there relaxes toward its own average
    w = np.zeros(len(P))
    for x in (0.1, -0.1):
        w = np.maximum(w, smooth(0.045, 0.02, np.linalg.norm((T - [x, -0.05, 1.2]) * [1, 0, 1], axis=1)))
    w *= T[:, 1] < -0.02
    n = edges.max() + 1
    deg = np.bincount(edges.reshape(-1), minlength=n)[:, None]
    for _ in range(12):
        a = np.zeros((n, 3))
        np.add.at(a, edges[:, 0], P[edges[:, 1]])
        np.add.at(a, edges[:, 1], P[edges[:, 0]])
        P[:n] += 0.6 * w[:n, None] * (a / np.maximum(deg, 1) - P[:n])


def strength(g):
    return 1 + 0.6 * (g["muscle"] - 0.8)


# Forearms and wrists wider all round (user, 2026-12-29): the belly of the muscles, and more so the narrowest place above the wrist;
# none in the elbow and from the palm on.
# along it from elbow (0) to wrist (1); how much
FOREARM = ((-0.12, 0.0), (0.08, 0.45), (0.32, 1.0), (0.6, 1.4), (0.8, 2.1), (0.95, 2.0), (1.1, 1.0), (1.3, 0.0))


def forearm(P, elbow, wrist, k):
    """The points P with one forearm k times as wide. They have to be those of that arm."""
    long = np.linalg.norm(wrist - elbow)
    axis = (wrist - elbow) / long
    t = (P - elbow) @ axis
    across = P - elbow - t[:, None] * axis
    at, much = np.array(FOREARM).T
    u = np.clip(t / long, at[0], at[-1])
    i = np.clip(np.searchsorted(at, u, side="right") - 1, 0, len(at) - 2)
    w = much[i] + (much[i + 1] - much[i]) * smooth(0, 1, (u - at[i]) / (at[i + 1] - at[i]))
    return P + across * ((k - 1) * w)[:, None]


def forearms(P, D, groups, k):
    for side, sign in (("l", 1), ("r", -1)):
        elbow, wrist = joint(P, groups, side + "-elbow"), joint(P, groups, side + "-hand")
        on = np.nonzero(P[:, 0] * sign > 0.2)[0]
        on = on[(on < 18002) | (on >= 18722)]
        on = on[np.linalg.norm(np.cross(P[on] - elbow, wrist - elbow), axis=1) < 0.7 * ((wrist - elbow) ** 2).sum()]  # not the hips
        P[on] = forearm(P[on], elbow, wrist, k)


def hands(P, D, groups, k):
    out = np.zeros(len(P))
    for side, sign in (("l", 1), ("r", -1)):
        c, e = joint(P, groups, side + "-hand"), joint(P, groups, side + "-elbow")
        a = (c - e) / np.linalg.norm(c - e)
        t = (P - c) @ a
        perp = np.linalg.norm(P - c - t[:, None] * a, axis=1)
        w = smooth(-0.055, 0.015, t) * (perp < 0.17) * (P[:, 0] * sign > 0.2)
        w[18002:18722] = 0
        scale(P, D, w, c, k)
        out += w
    return out


def feet(P, D, groups, k, width):
    out = np.zeros(len(P))
    for side, sign in (("l", 1), ("r", -1)):
        c = joint(P, groups, side + "-ankle")
        w = smooth(-0.055, 0.01, c[2] - P[:, 2]) * (P[:, 0] * sign > 0)
        w[18002:18722] = 0
        w[P[:, 1] < c[1] - 0.6] = 0
        toes = smooth(0.02, 0.12, c[1] - P[:, 1])
        kx = 1 + w * (k * (1 + (width - 1) * toes) - 1)
        P[:, 0] = c[0] + (P[:, 0] - c[0]) * kx
        scale(P, D, w, c, [1, k, k])
        out += w
    return out


def soften(P, T, edges, amount, times=14):
    """Round off the cheeks: the surface between eye, nose, mouth and jaw relaxes
    toward its own average, so no ridge or hollow is left to hold a hard shadow."""
    w = np.zeros(len(T))
    for x in (0.052, -0.052):
        d = (T - np.array([x, -0.1, 1.508])) / np.array([0.034, 0.05, 0.036])
        w = np.maximum(w, smooth(1.0, 0.45, np.linalg.norm(d, axis=1)))
    w *= smooth(0.024, 0.036, np.abs(T[:, 0]))
    n = edges.max() + 1
    deg = np.bincount(edges.reshape(-1), minlength=n)[:, None]
    start, Q = P[:n].copy(), P[:n].copy()
    for _ in range(times):
        a = np.zeros_like(Q)
        np.add.at(a, edges[:, 0], Q[edges[:, 1]])
        np.add.at(a, edges[:, 1], Q[edges[:, 0]])
        Q += 0.6 * w[:n, None] * (a / np.maximum(deg, 1) - Q)
    P[:n] = start + amount * (Q - start)


def lip_gap(P, T, share):
    """Keep room between nose and mouth: when it is under `share` of the face
    (bridge to chin), the mouth and chin move down together by what is missing."""
    under_nose, lip, bridge, chin = 317, 455, 227, 733
    gap, face = P[under_nose, 2] - P[lip, 2], P[bridge, 2] - P[chin, 2]
    need = max(0.0, (share * face - gap) / (1 - share))
    w = smooth(1.507, 1.4965, T[:, 2]) * smooth(1.40, 1.445, T[:, 2]) * smooth(-0.02, -0.085, T[:, 1])
    P[:, 2] -= need * w
    return gap / face


def forehead(P, T, forward, height, breadth):
    """An upright, broad, high forehead: the front of the skull comes forward
    over the brows, the crown rises, and the upper head widens. T is the
    template, on which the brow ridge is at z 1.565 and the crown at 1.667."""
    front = smooth(0.01, -0.07, T[:, 1])
    z = T[:, 2]
    head_only = T[:, 2] > 1.5
    bump = smooth(1.565, 1.606, z) * (1 - 0.62 * smooth(1.628, 1.668, z)) * front * head_only
    P[:, 1] -= forward * bump
    P[:, 2] += height * smooth(1.565, 1.64, z) * head_only
    P[:, 0] *= 1 + breadth * smooth(1.56, 1.612, z) * head_only
