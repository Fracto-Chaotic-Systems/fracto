"""Where eyelashes grow: the front edge of the upper and the lower lid, as body vertices.

    python lashes.py <kit folder>      writes the lines into a finished kit

The eye opening of the base mesh is a tube of rings, 28 vertices each, from behind the ball
out to the face. The lashes stand on the front edge of the rim, spoke by spoke, and their two
lines end where the lids meet, not on a ring of the mesh: outside the corners those run on over the face. The lashes themselves are grown per individual by the app
(KitLashes.js), hair by hair, from the genes `lash.*`. Numpy only.
"""
import sys

import numpy as np

RING = 28
BEHIND = 0.0016  # metres
FRONT = 0.0008  # metres: how much wider than its narrowest the rim may be at its front edge


def lines(P, F, eyes):
    """{"upper_l": [...], "lower_l": [...], ...}, each from the inner corner to the outer one.
    P: vertices of the reference body; F: its faces before triangulation; eyes: {"l": place, "r": place}."""
    near = {}
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            near.setdefault(a, set()).add(b)
            near.setdefault(b, set()).add(a)
    out = {}
    for side, eye in eyes.items():
        eye = np.asarray(eye, float)
        if out:  # the other eye is the mirror of the first
            for name, line in list(out.items()):
                there = [int(np.argmin(np.linalg.norm(P * [-1, 1, 1] - P[v], axis=1))) for v in line]
                out[name[:-1] + side] = there
            break
        d = P - eye
        behind = np.nonzero((np.linalg.norm(d, axis=1) < 0.05) & (d[:, 1] > 0.01))[0]
        ring = {int(behind[np.argmin(np.hypot(d[behind, 0], d[behind, 2]) * 2 - d[behind, 1])])}
        done, rings = set(ring), []
        for _ in range(26):
            ring = {n for v in ring for n in near[v]} - done
            done |= ring
            rings.append(ring)
        # spokes: along each, from beside the ball out to the face
        of = {v: n for n, r in enumerate(rings) for v in r}
        middle = next(n for n, r in enumerate(rings) if len(r) == RING and P[list(r)][:, 1].mean() < eye[1] - 0.02)
        centre = P[list(rings[middle])].mean(0)
        flat = lambda v: np.array([abs(P[v][0]) - abs(centre[0]), P[v][2] - centre[2]])
        turn = lambda v: np.arctan2(flat(v)[1], -flat(v)[0])  # 0 at the nose, over the top to pi
        apart = lambda a, b: abs((turn(a) - turn(b) + np.pi) % (2 * np.pi) - np.pi)
        spokes = []
        for v in rings[middle]:
            # straight on, or by the shortest way: where spokes run together one of them finds what the other misses
            for best in (lambda n, here: apart(n, v), lambda n, here: np.linalg.norm(P[n] - P[here])):
                spoke = [v]
                for step, last in ((-1, middle - 7), (1, middle + 5)):
                    here = v
                    while of[here] != last:
                        ahead = [n for n in near[here] if of.get(n) == of[here] + step]
                        if not ahead:
                            break
                        here = min(ahead, key=lambda n: best(n, here))
                        spoke = [here] + spoke if step < 0 else spoke + [here]
                spokes.append(spoke)
        # the rim: where the opening is narrowest, seen from the front; the lashes stand on its front edge
        ball = min(np.linalg.norm(P[v] - eye) for v in rings[middle])
        edge = set()
        for spoke in spokes:
            wide = np.array([np.hypot(*flat(v)) if np.linalg.norm(P[v] - eye) > 0.97 * ball and P[v][1] < eye[1] - 0.012 else np.inf for v in spoke])
            edge.add(spoke[int(np.nonzero(wide <= wide.min() + FRONT)[0].max())])
        # of points that stand one behind the other, the front one
        edge = [v for v in edge if not any(P[u][1] < P[v][1] and np.hypot(*(flat(u) - flat(v))) < BEHIND for u in edge)]
        edge.sort(key=turn)
        n = len(edge)
        outer, inner = (pick(range(n), key=lambda m: flat(edge[m])[0]) for pick in (max, min))
        walk = lambda a, b, step: [int(edge[(a + step * m) % n]) for m in range((step * (b - a)) % n + 1)]
        out["upper_" + side], out["lower_" + side] = walk(inner, outer, 1), walk(inner, outer, -1)
    return out


if __name__ == "__main__":
    import refit_skin

    kit = refit_skin.read(sys.argv[1])
    P = refit_skin.numbers(kit["parts"]["body"]["position"]).reshape(-1, 3)
    F, _ = refit_skin.polygons(kit["parts"]["body"])
    head = {j["name"]: j["head"] for j in kit["skeleton"]}
    kit["lash_lines"] = lines(P, F, {s: head["eye_" + s] for s in "lr"})
    kit["parts"].pop("lashes", None)  # the few broad blades of old
    for name, line in kit["lash_lines"].items():
        print(name, len(line), P[line].round(3).tolist())
    refit_skin.save(sys.argv[1], kit)
