"""Waist and hips of a finished kit, without Blender.

    python3 waist.py <kit folder>

The user, 2026-12-30: "The waists should be a bit narrower, and the hips a bit wider". There is no skin under the clothes, so it is these that have
the form: tunic, sash, skirt and pants are drawn in and let out together, by height alone. The same for all docents, on top of what
their genes do. Run it once on every newly built kit, after `ribs.py`. The builder does not do this.
"""
import sys

import numpy as np

import refit_skin as rs
from shape_fields import smooth

# height in meters of the kit at rest, and how much wider it is there. The sash lies from 0.69 to 0.74, the ribs end above it
WIDER = ((0.440, 0.0), (0.480, 0.020), (0.530, 0.048), (0.580, 0.062), (0.620, 0.058), (0.655, 0.022), (0.685, -0.050), (0.710, -0.082), (0.735, -0.080),
         (0.760, -0.045), (0.785, -0.012), (0.805, 0.0))
DEEPER = 0.45  # so much of it from front to back
MIDDLE = -0.030  # y of the axis there


def wider(z):
    at, value = np.transpose(WIDER)
    return sum(k * np.interp(z + d, at, value) for d, k in zip((-0.014, -0.007, 0, 0.007, 0.014), (0.12, 0.24, 0.28, 0.24, 0.12)))


def main(folder):
    kit = rs.read(folder)
    if kit["constants"].get("waist"):
        sys.exit("This kit has this waist already")
    for name in ("bodice", "sash", "skirt", "capri"):
        part = kit["parts"][name]
        P = rs.numbers(part["position"]).reshape(-1, 3)
        f = wider(P[:, 2])
        if name == "bodice":  # not the sleeves
            f *= smooth(0.185, 0.165, np.abs(P[:, 0]))
        if name == "capri":  # below the skirt the legs stay
            f *= smooth(0.470, 0.540, P[:, 2])
        new = P.copy()
        new[:, 0] *= 1 + f
        new[:, 1] = MIDDLE + (P[:, 1] - MIDDLE) * (1 + f * DEEPER)
        part["position"] = (new.astype(np.float32).reshape(-1), None)
        d = (np.abs(new[:, 0]) - np.abs(P[:, 0])) * 1000
        print(f"{name}: {d.min():.0f} to {d.max():.0f} mm on either side")
    kit["constants"]["waist"] = 1
    rs.save(folder, kit)


if __name__ == "__main__":
    main(sys.argv[1])
