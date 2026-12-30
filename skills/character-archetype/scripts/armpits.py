"""Cloth that gives in the armpits of a finished kit, without Blender.

    python3 armpits.py <kit folder>

The user, 2026-12-30: "When the arm is raised when carrying the torch, the seam separates apart in the armpit". There the side of the tunic and
the underside of the sleeve went through one another, in a small loop turned inside out, and the cloth went from what the chest does to
what the arm does within a centimeter: a raised arm opened the loop and drew the strip to threads. This

  1. lets the cloth in the pit come to rest, so that chest and sleeve meet in one curve. All that genes do to it is evened out in the very
     same way, so that no docent has the loop again;
  2. spreads the change from chest to arm over the cloth around it, so that every raised arm draws it evenly.

Run it once on every newly built kit, after `ribs.py`. The builder does not do this.
"""
import sys

import numpy as np

import refit_skin as rs
from shape_fields import smooth

PIT = np.array([0.010, 0.000, -0.065])  # from the joint of the upper arm to the docent's left, in meters of the kit
RESTS = (0.030, 0.056, 45)  # within this it comes to rest, beyond that nothing changes; rounds
GIVES = (0.050, 0.095, 110)  # the same for the change from chest to arm
LINING = 0.004  # so far under the cloth
TRIM = (0.010, 0.032)  # a trim is a ring of its own: cloth as near as this stays with it, and from here on it may move
ARM = (0.009, 0.024)  # the same for the skin of the arm in the sleeve, or it would come through


def evened(d, E, deg, much, rounds):
    for _ in range(rounds):
        t = np.zeros_like(d)
        np.add.at(t, E[:, 0], d[E[:, 1]])
        np.add.at(t, E[:, 1], d[E[:, 0]])
        d = d + (t / deg - d) * 0.6 * much[:, None]
    return d


def main(folder):
    kit = rs.read(folder)
    if kit["constants"].get("armpits"):
        sys.exit("This kit has these armpits already")
    names = [j["name"] for j in kit["skeleton"]]
    part = kit["parts"]["bodice"]
    n = part["count"]
    P = rs.numbers(part["position"]).reshape(-1, 3)
    shade = part["masks"]["shade"][0].astype(float)
    outer = shade > 0.6 * shade.max()
    cloth, lining = np.nonzero(outer)[0], np.nonzero(~outer)[0]  # the same points in the same order
    T = part["source"][0].astype(int)[part["index"][0].astype(int)].reshape(-1, 3)
    T = T[outer[T].all(1)]
    E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0)
    deg = np.maximum(np.bincount(E.reshape(-1), minlength=n), 1)[:, None]
    far = np.full(n, 9.0)
    for side, s in (("l", 1), ("r", -1)):
        pit = np.array(kit["skeleton"][names.index(f"upperarm_{side}")]["head"]) + PIT * (s, 1, 1)
        far = np.minimum(far, np.linalg.norm(P - pit, axis=1))
    trims = P[part["masks"]["trim"][0] > 0]
    around = np.nonzero(far < GIVES[1])[0]
    body = kit["parts"]["body"]
    skin = rs.numbers(body["position"]).reshape(-1, 3)
    arm = [i for i, j in enumerate(names) if j.startswith(("upperarm", "lowerarm"))]
    of_arm = (np.isin(body["joints"][0].reshape(-1, 4), arm) * body["weights"][0].reshape(-1, 4)).sum(1) > 127
    skin = skin[of_arm]
    free = np.ones(n)
    for a in np.array_split(around, max(1, len(around) // 300)):
        near = lambda Q: np.linalg.norm(P[a][:, None] - Q[None], axis=2).min(1)
        free[a] = smooth(*TRIM, near(trims)) * smooth(*ARM, near(skin))
    far[lining], free[lining] = far[cloth], free[cloth]

    # 1. the form
    near, end, rounds = RESTS
    much = smooth(end, near, far) * free * outer
    rest = lambda d: evened(d, E, deg, much, rounds)
    new = rest(P)
    normal = np.zeros((n, 3))
    f = np.cross(new[T[:, 1]] - new[T[:, 0]], new[T[:, 2]] - new[T[:, 0]])
    for k in range(3):
        np.add.at(normal, T[:, k], f)
    normal /= np.linalg.norm(normal, axis=1)[:, None] + 1e-12
    here = (smooth(end, near, far) * free)[cloth][:, None]
    new[lining] = (P[lining] + new[cloth] - P[cloth]) * (1 - here) + (new[cloth] - normal[cloth] * LINING) * here
    part["position"] = (new.astype(np.float32).reshape(-1), None)
    for samples in kit["changes"].values():
        for sample in samples:
            if "bodice" in sample["parts"]:
                d = rs.full(sample["parts"]["bodice"], n)
                e = rest(d)
                e[lining] = d[lining] * (1 - here) + e[cloth] * here
                if np.abs(e - d).max() > 2e-5:
                    sample["parts"]["bodice"] = rs.sparse(e)

    # 2. what it follows
    joints, was = part["joints"][0].reshape(n, 4).astype(int), part["weights"][0].reshape(n, 4).astype(int)
    W = np.zeros((n, len(names)))
    np.add.at(W, (np.arange(n)[:, None], joints), was / 255)
    assert np.abs(W[cloth] - W[lining]).max() < 1e-9
    near, end, rounds = GIVES
    much = smooth(end, near, far) * free
    W = evened(W, E, deg, much * outer, rounds)
    W[lining] = W[cloth]
    top = np.argsort(-W, 1, kind="stable")[:, :4]
    w = np.take_along_axis(W, top, 1)
    q = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
    q[:, 0] += 255 - q.sum(1)
    on = much > 0
    joints[on], was[on] = top[on], q[on]
    part["joints"], part["weights"] = (joints.astype(np.uint8).reshape(-1), None), (was.astype(np.uint8).reshape(-1), None)
    kit["constants"]["armpits"] = 1
    rs.save(folder, kit)
    print(f"at rest up to {np.linalg.norm(new - P, axis=1).max() * 1000:.0f} mm; {on.sum()} points follow more evenly")


if __name__ == "__main__":
    main(sys.argv[1])
