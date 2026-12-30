"""Rosy cheeks for a finished kit, without Blender.

    python3 rosy.py <kit folder>

Adds a colour layer to the skin: a broad flush on the apple of each cheek that thins out up along the cheekbone (user, 2026-12-30:
"some rosiness to the cheeks, very subtle, so that the skin is not so uniform in color"). Its mask, `rosy`, belongs to the skin's
points and goes with every shape of a face. How much of it a docent has is the gene `blush`, as for the warm nose. It shades the
skin that is there, so it is as faint on a dark skin as on a light one. Run it again to change it. The builder does not do this:
run it on every newly built kit.
"""
import sys

import numpy as np

import refit_skin as rs
from shape_fields import smooth

APPLE = (0.064, 1.099)  # x and z of the middle of a cheek, in meters of the kit
RISES = 34.0  # degrees by which the flush climbs outward, along the cheekbone
LONG_OUT, LONG_IN, WIDE = 0.030, 0.020, 0.0165  # how far it reaches: outward, towards the nose, across
MUCH = {"gene": "blush", "poly": [0.15, 0.75]}
TINT = [1.12, 0.6, 0.6]


def flush(P):
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
    a = np.radians(RISES)
    u, v = x - APPLE[0], z - APPLE[1]
    along, across = u * np.cos(a) + v * np.sin(a), v * np.cos(a) - u * np.sin(a)
    m = np.exp(-0.5 * ((along / np.where(along > 0, LONG_OUT, LONG_IN)) ** 2 + (across / WIDE) ** 2))
    # blood does not lie evenly, nor the same on both sides
    s = np.sign(P[:, 0])
    m *= 1 + 0.14 * np.sin(170 * P[:, 0] + 2) * np.sin(210 * z + s) + 0.07 * np.sin(390 * x + 260 * z + 2 * s)
    m *= smooth(1.134, 1.120, z)  # not on the lids
    m *= smooth(0.024, 0.042, x) * smooth(-0.075, -0.115, y)  # nor on the nose, nor behind the cheek
    return np.where(m > 0.01, np.clip(m, 0, 1), 0)


def main(folder):
    kit = rs.read(folder)
    body = kit["parts"]["body"]
    m = flush(rs.numbers(body["position"]).reshape(-1, 3))
    body["masks"]["rosy"] = (np.round(m * 255).astype(np.uint8), 1 / 255)
    layer = {"op": "tint", "mask": "rosy", "amount": MUCH, "rgb": TINT}
    rest = [c for c in body["colours"] if c.get("mask") != "rosy"]
    at = next(i for i, c in enumerate(rest) if c.get("mask") == "warm") + 1
    body["colours"] = rest[:at] + [layer] + rest[at:]
    rs.save(folder, kit)
    print(f"{(m > 0.05).sum()} points, the most {m.max():.2f}")


if __name__ == "__main__":
    main(sys.argv[1])
