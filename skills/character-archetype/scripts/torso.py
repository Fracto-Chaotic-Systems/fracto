"""How docents turn the torso while the hips stay as they are. No Blender needed, only numpy.

    python motion.py <populations/docent>

makes them with all the others. These are postures: layers (ADR-0036) that lie between what the legs do (standing, walking, running) and what
the arms do (a greeting, a wave), so that a docent can wave to somebody beside it, on the way as well. They only add to where the joints are:
the sway of the shoulders in a walk goes on, around the new direction. `fits` in the file: the frames between which a posture is
stretched, so that it lasts as long as what is laid over it.
"""
import numpy as np

from motion import FPS, Body, about, code, save, smooth

GROUP = "Torso"

# By how many degrees each joint turns, and how many frames after the head: one looks first, then the shoulders come, last the waist.
JOINTS = {
    "head": (12, 0),
    "neck_01": (8, 1),
    "spine_03": (14, 3),
    "spine_02": (13, 5),
    "spine_01": (10, 7),
}
GOES = 17  # frames in which one joint turns from the middle to one side
LAST = max(late for _, late in JOINTS.values())

# `sides`: where it goes one after the other, 1 to the docent's own left, -1 to its right; `passes`: from and to, frames for going over from
# one to the next. The way back to the middle takes as long as the way there.
POSTURES = [
    {"name": "torso_left", "frames": 100, "sides": (1,), "passes": (), "meaning": "The torso turned to the left over still hips, the head a little farther."},
    {"name": "torso_right", "frames": 100, "sides": (-1,), "passes": (), "meaning": "The torso turned to the right over still hips, the head a little farther."},
    {"name": "torso_across", "frames": 150, "sides": (1, -1), "passes": ((56, 88),), "meaning": "The torso turned to one side and then over to the other, for people all around."},
]


def make(posture, body):
    N, sides = posture["frames"], posture["sides"]
    turns = {}
    for joint, (far, late) in JOINTS.items():
        way = []
        for f in range(N):
            at = sides[0] * smooth(late, late + GOES, f)
            for (a, b), one, other in zip(posture["passes"], sides, sides[1:]):
                at += (other - one) * smooth(a + late, b + late, f)
            back = N - 1 - LAST - GOES
            way.append(far * (at - sides[-1] * smooth(back + late, back + late + GOES, f)))
        turns[joint] = code(body.own(joint, about("z", np.array(way)), (0, 0, 0, 1.0)))
    ends = [LAST + GOES, N - 1 - LAST - GOES]
    return {"schema": "fracto-movement/1", "name": posture["name"], "fps": FPS, "frames": N, "hold": ends, "meaning": posture["meaning"], "over": "idle", "fits": ends,
            "rules": [], "turns": turns, "much": {}, "adds": list(JOINTS), "places": {}, "values": {}}


def write(folder):
    """Writes them beside the others; returns their names."""
    body = Body(folder)
    for posture in POSTURES:
        save(folder, make(posture, body))
    return [posture["name"] for posture in POSTURES]
