"""Where eyelashes grow: the front edge of the upper and the lower lid, as body vertices.

    python lashes.py <kit folder>      writes the lines into a finished kit

The eye opening of the base mesh is a tube of rings, 28 vertices each, from behind the ball
out to the face. Going outward, the lashes stand on the first ring that turns to the front;
for the upper lid that is another one than for the lower. The lashes themselves are grown per individual by the app
(KitLashes.js), hair by hair, from the genes `lash.*`. Numpy only.
"""
import sys

import numpy as np

RING = 28


def lines(P, F, eyes):
    """{"upper_l": [...], "lower_l": [...], ...}, each from the inner corner to the outer one.
    P: vertices of the reference body; F: its faces before triangulation; eyes: {"l": place, "r": place}."""
    near, normal = {}, np.zeros_like(P)
    for f in F:
        q = P[f]
        n = np.cross(q[1] - q[0], q[2] - q[0])
        for a, b in zip(f, f[1:] + f[:1]):
            near.setdefault(a, set()).add(b)
            near.setdefault(b, set()).add(a)
            normal[a] += n
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    out = {}
    for side, eye in eyes.items():
        eye = np.asarray(eye, float)
        d = P - eye
        behind = np.nonzero((np.linalg.norm(d, axis=1) < 0.05) & (d[:, 1] > 0.01))[0]
        ring = {int(behind[np.argmin(np.hypot(d[behind, 0], d[behind, 2]) * 2 - d[behind, 1])])}
        done, rings = set(ring), []
        for _ in range(26):
            ring = {n for v in ring for n in near[v]} - done
            done |= ring
            rings.append(ring)
        # the rings of the lids, from inside the opening out to the face
        rings = [sorted(r) for r in rings if len(r) == RING and P[list(r)][:, 1].mean() < eye[1] - 0.012]
        for name in ("upper", "lower"):
            for r in rings:
                x = np.abs(P[r][:, 0])
                a, b = P[r[int(np.argmin(x))]], P[r[int(np.argmax(x))]]  # the corners of the eye
                over = P[r][:, 2] - (a[2] + (b[2] - a[2]) * (P[r][:, 0] - a[0]) / (b[0] - a[0]))
                line = [v for v, z in zip(r, over) if (z >= -1e-9 if name == "upper" else z <= 1e-9)]
                line.sort(key=lambda v: abs(P[v][0]))
                if -normal[line[2:-2]][:, 1].mean() > 0.4:
                    break
            out[f"{name}_{side}"] = [int(v) for v in line]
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
