"""Where eyebrows grow: a line on the skin along the brow ridge, from the nose outward.

    python brows.py <kit folder>      writes the lines into a finished kit

Each point of the line is a mean of the body vertices round it, {"at": [...], "by": [...]},
so it is found again on every individual. The hairs themselves are grown by the app
(KitEyebrows.js) from the genes `brow.*`. Numpy only.
"""
import sys

import numpy as np

# on the template, left side: x, z
LINE = ((0.0120, 1.5605), (0.0180, 1.5625), (0.0250, 1.5645), (0.0315, 1.5655), (0.0385, 1.5662),
        (0.0455, 1.5660), (0.0505, 1.5645), (0.0540, 1.5622), (0.0562, 1.5595))


def lines(T):
    """T: the body on the template."""
    front = np.nonzero((T[:, 1] < -0.10) & (np.abs(T[:, 2] - 1.565) < 0.03))[0]
    # the face only: not what lies behind it, in the socket of the eye
    apart = np.hypot(*(T[front][:, None, [0, 2]] - T[front][None, :, [0, 2]]).transpose(2, 0, 1))
    front = front[~((apart < 0.006) & (T[front][None, :, 1] < T[front][:, None, 1] - 0.005)).any(1)]
    out = {}
    for side, sign in (("l", 1), ("r", -1)):
        out[side] = []
        for x, z in LINE:
            d = np.hypot(T[front, 0] - sign * x, T[front, 2] - z)
            at = np.argsort(d)[:6]
            w = np.exp(-((d[at] / 0.0028) ** 2)) + 1e-6
            out[side].append({"at": [int(v) for v in front[at]], "by": [round(float(q), 4) for q in w / w.sum()]})
    return out


if __name__ == "__main__":
    import refit_skin

    kit = refit_skin.read(sys.argv[1])
    kit["brow_lines"] = lines(refit_skin.numbers(kit["parts"]["body"]["template"]).reshape(-1, 3))
    kit["parts"].pop("brows", None)  # the broad blades of old
    kit["strands"].pop("brows", None)
    for samples in kit["changes"].values():
        for s in samples:
            s["parts"].pop("brows", None)
    refit_skin.save(sys.argv[1], kit)
    print({s: len(line) for s, line in kit["brow_lines"].items()})
