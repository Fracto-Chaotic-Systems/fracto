"""How docents stand, other than at attention: on one leg. No Blender needed, only numpy.

    python motion.py <populations/docent>

makes them with all the others. A stance is a movement of the whole body, as `idle` is, so that every gesture, look and posture can be laid
over it (`under` in the index). Breath, blinks, fingers and face are those of `idle` (ADR-0036); here is only what the weight does.

Contrapposto, "set against each other" (Greece, about 480 BC; its measure is the Spear-Bearer of Polykleitos, about 440 BC):
- one leg carries, straight; its hip is pushed out and up by it
- the other is free: the hip sinks, the knee bends, the foot rests behind on its ball, turned outward
- the shoulders tilt against the hips, and turn against them a little, so that the spine is an S; the pit of the neck is over the foot that carries
- the head turns to the side of the leg that carries
- crosswise, what works and what rests: right leg and left arm, left leg and right arm
"""
import math

import numpy as np

from gait import changes, leg, skirt, written
from motion import FPS, Body, about, carry, load, numbers, partly, save, times, track

GROUP = "Whole body"

# Degrees and metres on the reference body, for one that stands on its right leg. Positive `tilt`: the right side is higher; positive `turn`: to the
# docent's own left. Of each part of the trunk, in the character's axes: (tilt, turn, forward). `sways`: how the weight goes to and fro meanwhile (metres, degrees)
STANCES = [
    {
        "name": "contrapposto", "frames": 180,
        "trunk": {"pelvis": (8, 7, -1), "spine_01": (4, 4, -2), "spine_02": (-1.5, 0, 0), "spine_03": (-5.5, -5, 2), "neck_01": (-4, -10, 3), "head": (-2.5, -17, 3)},
        "hips": -0.046,  # to the side of the leg that carries
        "carries": {"ankle": -0.062, "out": 7, "straight": 0.996},  # from the middle; turned out; share of its full length
        "free": {"ball": (0.118, -0.045), "out": 27, "heel": 36},  # where the ball of the foot is, how far the heel is up
        "arms": {"l": {"back": 14, "aside": 5, "bent": 40, "inward": 26}, "r": {"back": 1, "aside": -1, "bent": -10, "inward": 0}},
        "sways": (0.003, 0.5),
        "meaning": "Contrapposto: the weight on the right leg, the left foot behind on its ball, shoulders against hips, the head turned to the leg that carries.",
    },
]


def make(stance, body, folder):
    idle = load(folder, "idle")
    N, long = stance["frames"], idle["frames"]
    again = np.arange(N) % long
    own = {n: numbers(t, 4) for n, t in idle["turns"].items()}
    own = {n: q[again] if len(q) > 1 else np.repeat(q, N, 0) for n, q in own.items()}
    still = {n: np.broadcast_to(q, (N, 4)) for n, q in changes(body, own).items()}  # as idle has it, breath and all
    wave = np.cos(2 * np.pi * np.arange(N) / N)
    far, much = stance["sways"]
    change = {n: q.copy() for n, q in still.items()}
    # -- trunk and head
    turned = {}
    for n, (tilt, turn, forward) in stance["trunk"].items():
        own_sway = much * wave * tilt / stance["trunk"]["pelvis"][0]
        turned[n] = times(about("z", np.full(N, turn)), times(about("y", tilt + own_sway), about("x", np.full(N, forward))))
        change[n] = turned[n] if n == "pelvis" else times(turned[n], still[n])
    # -- arms hang from the shoulders, and go only a part of the way with them
    chest = np.array([partly(q, 0.35) for q in turned["spine_03"]])
    for side, x in (("l", 1), ("r", -1)):
        arm = stance["arms"][side]
        change[f"clavicle_{side}"] = times(turned["spine_03"], still[f"clavicle_{side}"])
        hangs = times(chest, times(about("y", -x * arm["aside"]), about("x", arm["back"])))
        change[f"upperarm_{side}"] = times(hangs, still[f"upperarm_{side}"])
        fore = times(chest, times(about("z", -x * arm["inward"]), times(about("y", -x * arm["aside"]), about("x", arm["back"] - arm["bent"]))))
        for n in ("lowerarm", "lowerarm_twist_01"):
            change[f"{n}_{side}"] = times(fore, still[f"{n}_{side}"])
    # -- the feet stand; the leg that carries says how high the hips are
    bones = lambda side: [body.head[f"{n}_{side}"] for n in ("thigh", "calf", "foot")]
    stands, free = stance["carries"], stance["free"]
    rest = bones("r")
    ankle = np.array([stands["ankle"], rest[2][1], rest[2][2]])
    hip = lambda side: carry(change["pelvis"], body.head[f"thigh_{side}"] - body.head["pelvis"])  # from the pelvis
    pelvis = np.stack([stance["hips"] + far * -wave, np.full(N, body.head["pelvis"][1]), np.zeros(N)], -1)
    reach = stands["straight"] * (np.linalg.norm(rest[1] - rest[0]) + np.linalg.norm(rest[2] - rest[1]))
    flat = (pelvis + hip("r") - ankle)[:, :2]
    pelvis[:, 2] = ankle[2] + np.sqrt(reach ** 2 - (flat ** 2).sum(-1)) - hip("r")[:, 2]
    foot = {"r": about("z", -stands["out"]), "l": times(about("z", free["out"]), about("x", free["heel"]))}
    toes = {"r": foot["r"], "l": about("z", free["out"])}
    ball = np.array([*free["ball"], body.head["ball_l"][2]])
    ankles = {"r": ankle, "l": ball + carry(foot["l"], body.head["foot_l"] - body.head["ball_l"])}
    for side, x, out in (("l", 1, free["out"]), ("r", -1, stands["out"])):
        both = [leg((pelvis + hip(side))[i], ankles[side], *bones(side), x * math.tan(math.radians(out))) for i in range(N)]
        change[f"thigh_{side}"], change[f"calf_{side}"] = (np.array([b[k] for b in both]) for k in (0, 1))
        change[f"foot_{side}"], change[f"ball_{side}"] = (np.broadcast_to(q[side], (N, 4)).copy() for q in (foot, toes))
    # -- what has nothing of its own to do goes along with what it hangs on, as in idle
    set_ = {*turned, *(f"{n}_{s}" for s in "lr" for n in ("clavicle", "upperarm", "lowerarm", "lowerarm_twist_01", "thigh", "calf", "foot", "ball"))}
    for n in body.names:
        if n in set_ or not body.up[n]:
            continue
        r = body.rest[n]
        turn = own.get(n, np.array([0, 0, 0, 1.0]))
        change[n] = np.broadcast_to(times(change[body.up[n]], times(times(r, turn), r * (-1, -1, -1, 1))), (N, 4)).copy()
    places = {"pelvis": pelvis}
    skirt(body, change, places)
    doc = {"schema": "fracto-movement/1", "name": stance["name"], "fps": FPS, "frames": N, "meaning": stance["meaning"],
           "rules": [{"rule": "hands_follow_arms"}, {"rule": "soles_on_floor", "high": [0.0], "side": "r"}, {"rule": "foot_on_floor", "side": "l"}], "turns": {}, "places": {}, "values": {}}
    written(body, doc, change, places, np.arange(N))
    for kind in ("values", "expressions"):
        for n, t in idle.get(kind, {}).items():
            doc.setdefault(kind, {})[n] = track((numbers(t, 1)[:, 0] * 32767 / 10000)[again])
    return doc


def write(folder):
    """Writes them beside the others; returns their names."""
    body = Body(folder)
    for stance in STANCES:
        save(folder, make(stance, body, folder), uses=("idle",))
    return [stance["name"] for stance in STANCES]
