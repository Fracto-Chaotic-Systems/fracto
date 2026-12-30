"""Gives the trunk of a finished kit the form of a rib cage, in seconds instead of a rebuild.

    python ribs.py <kit folder>        once, on a kit as built (it says so if it was done before)

A rib cage is a cone, not a barrel that is fullest under the collar: small above, where the first ribs lie, and widest low down, at the
eighth or ninth pair. In front its lower edge, the costal margin, starts at the tip of the breastbone and runs down and round to the
sides; the seventh to tenth ribs join there. The breastbone leans forward from top to bottom, by some 26 degrees against the back
(Robinson et al. 2024, 1,719 adults: also 303 mm wide and 195 mm deep in men, a ratio of 1.55). On a docent the edges
of the ribs meet high on the breastbone, about three quarters of the way from sash to collar, and the cage is slight and close to the
body (user, 2026-12-29; at first it was halfway, and bolder).

What is seen of the trunk is the tunic; there is no skin under it. So the tunic is laid over the cage: at each height and direction from
the middle of the body, all that lies there moves in or out by the difference between the form as it was, without its folds, and the cage.
Folds, thickness and collar stay as they are. The skin above the neckline goes along. The back and the arms are left alone.

By Claude Opus 5.6 (claude-opus-5-6).
"""
import sys

import numpy as np

import refit_skin as rs
from shape_fields import smooth

MIDDLE = -0.025  # y of the axis the trunk is measured from; all in meters of the kit at rest
# The lower edge of the ribs lies in one plane, tilted back. The user (2026-12-29) asked first for "about 30deg", then for ribs that meet
# "much higher" in front, then for a line down "to almost at the sash": seen from the front, "sternum to side waist is about 45deg".
# Everything is told by the height above or below that plane: how far the cage with its tunic reaches forward and to the side. Above it the
# cone; below it the lean belly between the ribs.
TIP, TILT = 0.882, 51.5  # the plane falls 0.14 on its way to the side, which is 0.14 from the middle
ARCH = 0.85  # so much of the way down goes evenly with the distance from the middle, as the two edges of the ribs part like a V upside down;
# the front of a trunk is flat, and a level cut through a tilted ring would run straight across it
FRONT = ((-0.160, 0.1060), (-0.120, 0.1035), (-0.085, 0.1025), (-0.055, 0.1035), (-0.028, 0.1070), (-0.006, 0.1115), (0.006, 0.1115), (0.020, 0.1085),
         (0.045, 0.1005), (0.070, 0.0930), (0.095, 0.0850), (0.120, 0.0790))
SIDE = ((-0.160, 0.1290), (-0.028, 0.1290), (-0.018, 0.1325), (-0.006, 0.1380), (0.006, 0.1405), (0.053, 0.1405), (0.083, 0.1390), (0.113, 0.1360),
        (0.143, 0.1325), (0.173, 0.1285), (0.203, 0.1235), (0.233, 0.1180), (0.263, 0.1140))
ROUND, UNDER_COLLAR = 1.94, 2.65  # 2 is an ellipse; more is fuller between front and side: the breastbone has to lead, but the collar lies on shoulders
CHEST_GENE = "t:torso-muscle-pectoral"  # what it adds sits high beside the shoulders: this much of it stays
CHEST_STAYS = 0.4


def round_(turn, front, side, z=0):
    n = ROUND + (UNDER_COLLAR - ROUND) * smooth(0.83, 0.92, z)
    return (np.abs(np.cos(turn) / front) ** n + np.abs(np.sin(turn) / side) ** n) ** (-1 / n)


def along(table, over):
    """A table read softly: cloth has no corners."""
    at, value = np.transpose(table)
    return sum(k * np.interp(over + d, at, value) for d, k in zip((-0.018, -0.009, 0, 0.009, 0.018), (0.12, 0.24, 0.28, 0.24, 0.12)))


def margin(turn, tilt=TILT, bend=ARCH):
    """Height of the lower edge of the ribs, by the direction from straight ahead."""
    front, side = np.interp(0, *np.transpose(FRONT)), np.interp(0, *np.transpose(SIDE))
    r = round_(turn, front, side)
    slope = np.tan(np.radians(tilt))
    ring = slope * (front - r * np.cos(turn))  # by how far behind the tip of the breastbone
    arch = np.where(np.cos(turn) > 0, slope * front * np.abs(r * np.sin(turn)) / side, ring)
    return TIP - (ring + bend * (arch - ring))


def cage(turn, z):
    """How far the tunic over the cage is from the middle, by direction and height."""
    over = z - margin(turn)
    # "the overall size of the chest is good now" (user): above the edge the cone stays where it was with the edge less steep
    higher = np.clip(margin(turn, 46.0, 0.6) - margin(turn), 0, 0.035)
    return round_(turn, along(FRONT, over - higher * smooth(0, 0.06, over)), np.interp(over, *np.transpose(SIDE)), z)


def polar(P):
    x, y = P[:, 0], P[:, 1] - MIDDLE
    return np.arctan2(x, -y), np.hypot(x, y)


def was(P, free):
    """The form as it is, without folds: a function of direction and height."""
    turns, heights = np.radians(np.arange(-180, 180, 5)), np.arange(0.69, 1.0, 0.008)
    turn, r = polar(P)
    out = np.zeros((len(heights), len(turns)))
    for i, z in enumerate(heights):
        for j, t in enumerate(turns):
            near = free & (np.abs(P[:, 2] - z) < 0.010) & (np.abs((turn - t + np.pi) % (2 * np.pi) - np.pi) < 0.10)
            out[i, j] = np.percentile(r[near], 80) if near.sum() > 3 else np.nan
    known = ~np.isnan(out)
    value, much = np.where(known, out, 0), known.astype(float)

    def soft(a, up, around):
        k = np.exp(-0.5 * (np.arange(-12, 13) / up) ** 2)
        a = np.apply_along_axis(lambda c: np.convolve(np.pad(c, 12, mode="edge"), k / k.sum(), "valid"), 0, a)
        k = np.exp(-0.5 * (np.arange(-12, 13) / around) ** 2)
        return np.apply_along_axis(lambda c: np.convolve(np.pad(c, 12, mode="wrap"), k / k.sum(), "valid"), 1, a)

    grid = soft(value, 1.6, 1.6) / np.maximum(soft(much, 1.6, 1.6), 1e-3)

    def at(t, z):
        i = np.clip((z - heights[0]) / 0.008, 0, len(heights) - 1.001)
        j = ((np.degrees(t) + 180) / 5) % len(turns)
        i0, j0 = i.astype(int), j.astype(int)
        a, b, j1 = i - i0, j - j0, (j0 + 1) % len(turns)
        return (grid[i0, j0] * (1 - b) + grid[i0, j1] * b) * (1 - a) + (grid[i0 + 1, j0] * (1 - b) + grid[i0 + 1, j1] * b) * a

    return at


def main(folder):
    kit = rs.read(folder)
    if kit["constants"].get("ribs"):
        sys.exit("This kit has these ribs already")
    names = [j["name"] for j in kit["skeleton"]]
    arms = [i for i, n in enumerate(names) if n.startswith(("upperarm", "lowerarm", "hand"))]

    def of_arm(part):
        n = part["count"]
        w = np.zeros((n, len(names)))
        np.add.at(w, (np.repeat(np.arange(n), 4), part["joints"][0].astype(int)), part["weights"][0] / 255)
        return w[:, arms].sum(1)

    place = lambda part: rs.numbers(part["position"]).reshape(-1, 3)
    tunic = kit["parts"]["bodice"]
    before = was(place(tunic), of_arm(tunic) < 0.3)

    def moved(P, arm, top):
        turn, r = polar(P)
        z = P[:, 2]
        go = cage(turn, z) - before(turn, z)
        go *= smooth(-0.45, 0.15, np.cos(turn)) * smooth(0.722, 0.744, z) * (1 - smooth(*top, z)) * (1 - smooth(0.25, 0.8, arm))
        go *= smooth(0.0, 0.05, r)
        out = np.stack([np.sin(turn), -np.cos(turn), 0 * z], 1) * go[:, None]
        print(f"  moves from {go.min() * 1000:.1f} to {go.max() * 1000:.1f} mm")
        return P + out

    for name, top in (("bodice", (0.955, 1.0)), ("body", (0.945, 0.990))):
        part = kit["parts"][name]
        print(name)
        part["position"] = (moved(place(part), of_arm(part), top).astype(np.float32).reshape(-1), None)
    # hairs lie on the skin: every point goes as the skin there does
    hair = kit["parts"]["bodyhair"]
    print("hair")
    hair["position"] = (moved(place(hair), np.zeros(hair["count"]), (0.945, 0.990)).astype(np.float32).reshape(-1), None)
    for sample in kit["changes"][CHEST_GENE]:
        for part in ("bodice", "body"):
            if part in sample["parts"]:
                a, scale = sample["parts"][part]["d"]
                sample["parts"][part]["d"] = (a, scale * CHEST_STAYS)
    kit["constants"]["ribs"] = 1
    rs.save(folder, kit)


if __name__ == "__main__":
    main(sys.argv[1])
