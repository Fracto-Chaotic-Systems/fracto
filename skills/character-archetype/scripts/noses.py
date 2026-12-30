"""Rounded nostrils and tips of the nose without hooks, for a finished kit, without Blender.

    python3 noses.py <kit folder>

The user, 2026-12-30: "Nostrils should be rounded in appearance", they "appear to be pulled straight", and "many of the docents have what
appears to be a hook at the end of their nose". The model has only a dent of 2 mm for a nostril, with a straight crease before it and the
dark painted on, and some genes pull at the very tip alone. This

  1. spreads what those genes do (SPREAD) over the lower nose, so that the tip moves with what is around it, and takes some of it back;
  2. splits the faces round the nostrils and gives them an arched, rounded rim with a hollow behind it, and a mask, `nostril`, that is dark;
  3. lets every gene and expression move, turn and widen a nostril as a whole, and not squash it.

Run it once on every newly built kit. The builder does not do this.
"""
import sys

import numpy as np

import anatomy
import refit_skin as rs
from shape_fields import smooth

# 1. gene: (rounds of evening out, how much of it stays)
SPREAD = {"t:nose-point": (14, 0.62), "t:nose-curve": (12, 0.7), "t:nose-volume": (12, 0.8), "t:nose-hump": (6, 0.9), "t:nose-base": (6, 0.9)}

# 2. All in millimeters of the kit at rest, on the docent's left; x out, y back, z up. The dent as it is, seen from below: an ellipse
MIDDLE = np.array([12.9, -190.3])
LONG = np.array([5.0, 13.0]) / np.hypot(5, 13)  # its long way, from the tip to the cheek
REACH = (6.8, 4.1)  # half its length and width
ROUND, AHEAD = (5.2, 4.3), 0.9  # and what it becomes, so much nearer to the tip
ARCH = 2.2  # the rim rises so much toward the tip, so that one sees into it from the front
DEEP = 5.5
INWARD = np.array([-0.05, 0.36, 0.93])
FADES = 2.2  # so many times as far out nothing changes
DARK = [0.42, 0.24, 0.2]


def where(P):
    """In the ellipse of the dent of its side: how far out (1 is the rim), and which way; far away what is no underside of a nose."""
    x, y, z = np.abs(P[:, 0]) * 1000, P[:, 1] * 1000, P[:, 2] * 1000
    d = np.stack([x, y], 1) - MIDDLE
    u, v = d @ LONG / REACH[0], d @ np.array([LONG[1], -LONG[0]]) / REACH[1]
    # neither the top of the wing nor the skin over the lip, that lie above and below the underside
    off = z - (1091.0 - 0.36 * (y + 190.3))
    r = np.hypot(np.hypot(u, v), np.maximum(off - 2.6, 0) / 3 + np.maximum(-off - 0.4, 0) / 1.6)
    r[(z < 1078) | (y > -170)] = 9
    return r, u, v


def edges_of(F):
    return np.unique(np.sort(np.array([(a, b) for f in F for a, b in zip(f, f[1:] + f[:1])]), axis=1), axis=0)


def even(d, E, much, rounds):
    """Evens a change out over the skin, as far as `much` says for each point."""
    n = len(d)
    deg = np.maximum(np.bincount(E.reshape(-1), minlength=n), 1)[:, None]
    for _ in range(rounds):
        s = np.zeros_like(d)
        np.add.at(s, E[:, 0], d[E[:, 1]])
        np.add.at(s, E[:, 1], d[E[:, 0]])
        d = d + (s / deg - d) * 0.6 * much[:, None]
    return d


def softer_tips(kit):
    body = kit["parts"]["body"]
    P, n = rs.numbers(body["position"]).reshape(-1, 3), body["count"]
    F, _ = rs.polygons(body)
    E = edges_of(F)
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
    much = smooth(1.079, 1.090, z) * smooth(1.150, 1.130, z) * smooth(0.040, 0.026, x) * smooth(-0.150, -0.166, y)
    for gene, (rounds, stays) in SPREAD.items():
        for sample in kit["changes"][gene]:
            if "body" in sample["parts"]:
                d = rs.full(sample["parts"]["body"], n)
                new = even(d, E, much, rounds)
                sample["parts"]["body"] = rs.sparse(new * stays)
                print(f"{gene} {sample['value']:.2f}: at most {np.linalg.norm(d[much > 0.5], axis=1).max() * 1000:.1f} -> {np.linalg.norm(new[much > 0.5], axis=1).max() * 1000 * stays:.1f} mm")


def finer(kit, reach):
    body = kit["parts"]["body"]
    n = body["count"]
    T = rs.numbers(body["template"]).reshape(-1, 3)
    r = where(rs.numbers(body["position"]).reshape(-1, 3))[0]
    F, UV = rs.polygons(body)
    F, UV, carry = anatomy.subdivide(F, UV, lambda f: min(r[i] for i in f) < reach, n)
    rs.refine(kit, T, carry)
    body["position"] = (carry(rs.numbers(body["position"]).reshape(-1, 3)).astype(np.float32).reshape(-1), None)
    if "ground" in body:
        body["ground"] = rs.carried(body["ground"], n, carry)
    for samples in kit["changes"].values():
        for s in samples:
            if "body" in s["parts"]:
                s["parts"]["body"] = rs.carried(s["parts"]["body"], n, carry)
            if s.get("ground"):
                s["ground"] = rs.carried(s["ground"], n, carry)
    rs.set_faces(body, F, UV)
    t = carry(T)
    body["template"] = (np.round(t / body["template"][1]).astype(np.int16).reshape(-1), body["template"][1])
    body["count"] = len(t)
    print("body:", n, "->", body["count"], "vertices")


def opened(P, r, u, v):
    """The skin with the nostrils round and hollow."""
    side = np.where(P[:, 0] < 0, -1.0, 1.0)
    Q = P * 1000 * np.stack([side, side * 0 + 1, side * 0 + 1], 1)
    near = r < FADES
    # the slope of the underside: a plane through the rim
    ring = (r > 0.9) & (r < 1.3)
    A = np.c_[Q[ring, 0], Q[ring, 1], np.ones(ring.sum())]
    a, b, c = np.linalg.lstsq(A, Q[ring, 2], rcond=None)[0]
    k = np.maximum(r, 1e-6)
    cu, cv = u / k, v / k  # the direction; +u is toward the cheek

    def place(q):
        """Of the rounded opening, `q` times as far out as its rim."""
        xy = MIDDLE - AHEAD * LONG + np.outer(q * cu * ROUND[0], LONG) + np.outer(q * cv * ROUND[1], [LONG[1], -LONG[0]])
        plane = a * xy[:, 0] + b * xy[:, 1] + c
        toward_tip = np.clip(0.5 - 0.5 * q * cu, 0, 1.2)
        return np.c_[xy, plane + ARCH * toward_tip ** 1.5]

    out = Q.copy()
    # inside: along the rim's own form, and in
    deep = DEEP * smooth(1.0, 0.45, r)[:, None]
    into = place(r * (1 - 0.12 * smooth(1.0, 0.5, r))) + deep * INWARD
    inside = r <= 1
    out[inside] = into[inside]
    # outside: what the rim does, less and less. The rim as it was, in the same direction
    old_xy = MIDDLE + np.outer(cu * REACH[0], LONG) + np.outer(cv * REACH[1], [LONG[1], -LONG[0]])
    old = np.c_[old_xy, a * old_xy[:, 0] + b * old_xy[:, 1] + c]
    fade = (1 - smooth(1.0, FADES, r))[:, None]
    beyond = near & ~inside
    out[beyond] = (Q + (place(np.ones(len(r))) - old) * fade)[beyond]
    out /= 1000
    out[:, 0] *= side
    return out


def as_one(d, P, sets, much):
    """A change that moves, turns and widens each nostril as a whole."""
    out = d.copy()
    for ring, near in sets:
        p, q = P[ring], P[ring] + d[ring]
        if np.abs(d[near]).max() < 1e-7:
            continue
        cp, cq = p.mean(0), q.mean(0)
        U, S, Vt = np.linalg.svd((p - cp).T @ (q - cq))
        turn = (U * [1, 1, np.sign(np.linalg.det(U @ Vt))]) @ Vt
        size = S.sum() / ((p - cp) ** 2).sum()
        whole = (P[near] - cp) @ turn * size + cq - P[near]
        w = much[near][:, None]
        out[near] = d[near] * (1 - w) + whole * w
    return out


def main(folder):
    kit = rs.read(folder)
    body = kit["parts"]["body"]
    if "nostril" in body["masks"]:
        sys.exit("This kit has these noses already")
    softer_tips(kit)
    finer(kit, 1.7)
    finer(kit, 1.3)
    P = rs.numbers(body["position"]).reshape(-1, 3)
    r, u, v = where(P)
    new = opened(P, r, u, v)
    # what lies round the rim is evened out a little: it was a crease
    E = edges_of(rs.polygons(body)[0])
    new = even(new, E, 0.8 * smooth(0.95, 1.1, r) * smooth(FADES, 1.5, r), 5)
    new = even(new, E, 0.5 * smooth(0.7, 0.9, r) * smooth(1.5, 1.2, r), 3)  # and the rim is not sharp
    body["position"] = (new.astype(np.float32).reshape(-1), None)
    dark = smooth(1.0, 0.62, r)
    body["masks"]["nostril"] = (np.round(dark * 255).astype(np.uint8), 1 / 255)
    body["colours"].append({"op": "multiply", "mask": "nostril", "rgb": DARK})
    much = 1 - smooth(1.25, FADES + 0.3, r)
    sets = [((r < 1.3) & (r > 0.8) & (P[:, 0] * s > 0), (much > 0) & (P[:, 0] * s > 0)) for s in (1, -1)]
    n = body["count"]
    for samples in kit["changes"].values():
        for s in samples:
            if "body" in s["parts"]:
                d = rs.full(s["parts"]["body"], n)
                w = as_one(d, new, sets, much)
                if np.abs(w - d).max() > 2e-5:
                    s["parts"]["body"] = rs.sparse(w)
    for name, change in body["morphs"].items():
        d = rs.full(change, n)
        w = as_one(d, new, sets, much)
        if np.abs(w - d).max() > 2e-5:
            body["morphs"][name] = rs.sparse(w)
    rs.save(folder, kit)


if __name__ == "__main__":
    main(sys.argv[1])
