"""What docents say with their arms. No Blender needed, only numpy.

    python motion.py <populations/docent>

makes them with all the others. These are layers (ADR-0036): they hold only the joints they need, and are laid over another movement, `over`
in the file, or any other that is asked for: a greeting while standing, walking or running. What lies beneath is not copied, so every change
of it shows at once.

A gesture is put together from what is there: a pose of the arm (POSES), an open or a closed hand (HANDS), a face borrowed from another
movement (`face`), and the times at which each part of the arm goes and returns. Add a pose or a hand once, and use it in many gestures.
"""
import math

import numpy as np

from motion import FPS, Body, about, back, carry, code, load, numbers, partly, save, smooth, times, track, turn_of

GROUP = "Arms"
FINGERS = ("index", "middle", "ring", "pinky")

# Where a right arm goes, as directions in the character's axes (x to its own left, -y ahead, z up), from the shoulder: `upper` arm,
# `fore` arm, `palm` (what it faces) and `fingers` (where they point). A left arm is the mirror image.
POSES = {
    # beside the face, the elbow low and near: friendly, not a signal across a field
    "raised": {"upper": (-0.50, -0.42, -0.72), "fore": (-0.22, -0.26, 0.94), "palm": (0.12, -0.98, 0.08), "fingers": (-0.08, -0.10, 0.99)},
    # a fist beside the shoulder, the elbow a little behind it; and pushed forward from there
    "shoulder": {"upper": (-0.32, 0.35, -0.88), "fore": (-0.10, -0.74, 0.66), "palm": (0.06, -0.98, -0.16), "fingers": (-0.04, -0.18, 0.98)},
    "pushed": {"upper": (-0.32, -0.18, -0.93), "fore": (-0.08, -0.70, 0.71), "palm": (0.06, -0.98, -0.16), "fingers": (-0.04, -0.18, 0.98)},
}
# how far the fingers are bent, as a share of what they are when it hangs at rest, and by how many degrees they are spread
# (the kit's own hand is spread wide, so less than nothing brings them together). Or, for a hand with a shape of its own: `folds`, by how many degrees the
# joints of the four fingers bend, and where the three parts of the `thumb` point: along the hand, the way the palm faces, away from the little finger
HANDS = {
    "open": {"bent": 0.25, "thumb": 0.5, "spread": -5},
    "together": {"bent": 0.3, "thumb": 0.7, "spread": -12},
    # as an "a" is spelled with the fingers: they lie flat on the palm, not clenched, and the thumb stands straight up beside them
    "a": {"folds": (70, 108, 27), "thumb": ((0.80, 0.45, 0.42), (0.98, 0.13, 0.12), (1, 0, 0))},
}

GESTURES = [
    {
        "name": "raise_hand", "over": "idle", "frames": 100, "side": "r", "pose": "raised", "hand": "open",
        "meaning": "An open hand raised beside the face, friendly.",
        # frames in which each part leaves and is there, leaves again and is back: the forearm leads, the hand comes last
        "times": {"clavicle": (3, 19, 64, 84), "upperarm": (3, 19, 64, 84), "lowerarm": (0, 17, 66, 86), "hand": (5, 22, 62, 82), "fingers": (6, 24, 62, 80)},
        "shoulder": 4,  # degrees by which it is lifted
        "sways": (24, 62, 4.5),  # the hand tilts once to either side: from, to, degrees
        "face": ("delight", 0.75, (4, 20, 72, 94)),  # three quarters of its smile
        "nod": (16, 40, 6),  # from, to, degrees
        "tilt": (10, 26, 62, 84, 4),  # the head leans toward the hand
    },
    {
        "name": "greet", "over": "idle", "frames": 100, "side": "r", "pose": "shoulder", "hand": "a",
        "meaning": "A salute: the fingers laid against the palm, the thumb up beside them, pushed forward a little from the shoulder.",
        "times": {"clavicle": (3, 17, 66, 84), "upperarm": (3, 17, 66, 84), "lowerarm": (0, 16, 67, 86), "hand": (3, 17, 66, 84), "fingers": (2, 13, 68, 84)},
        "shoulder": 2,
        "push": ("pushed", (21, 28, 38, 54)),  # to another pose and back again: quick to go, slow to come back
        "face": ("delight", 0.6, (6, 24, 72, 94)),
        "nod": (20, 42, 6),
    },
]

# Gestures that go on from another one, by laying more over it: `waits`, the frame at which that one is held, and for how many.
MORE = [
    {
        "name": "wave", "over": "raise_hand", "waits": (43, 41), "hand": "together",
        "meaning": "A gentle wave of the raised hand, from the wrist, like a metronome.",
        "fingers": (6, 22, 104, 121), "takes": (14, 22, 101, 109),  # as they come and go; and when the hand is this one's and no longer the raised one's
        # from and to, how many times to and fro, and how far to either side, in degrees; what is nearer the shoulder is a little ahead, in frames
        "rocks": {"times": (19, 102), "swings": 3, "far": {"hand": 17, "lowerarm": 4, "upperarm": 1.5}, "ahead": {"hand": 0, "lowerarm": 2, "upperarm": 3}},
    },
]


def frame(a, b):
    """Three axes: along a, and b as far as it is square to a."""
    a, b = np.array(a, float), np.array(b, float)
    a /= np.linalg.norm(a)
    b -= a * (a @ b)
    b /= np.linalg.norm(b)
    return np.stack([a, b, np.cross(a, b)], 1)


def arm(body, pose, side):
    """Change from rest of upper arm, forearm, its twist and the hand, that puts an arm into a pose."""
    x = 1 if side == "r" else -1
    want = {n: np.array(v, float) * (x, 1, 1) for n, v in POSES[pose].items()}
    at = lambda n: body.head[f"{n}_{side}"]
    upper, fore = at("lowerarm") - at("upperarm"), at("hand") - at("lowerarm")
    hinge, bent = np.cross(upper, fore), np.cross(want["upper"], want["fore"])
    out = {"upperarm": turn_of(frame(want["upper"], bent) @ frame(upper, hinge).T), "lowerarm": turn_of(frame(want["fore"], bent) @ frame(fore, hinge).T)}
    # fingers bend toward the palm
    long = at("middle_01") - at("hand")
    palm = at("middle_03") - at("middle_01")
    out["hand"] = turn_of(frame(want["fingers"], want["palm"]) @ frame(long, palm).T)
    # what the hand is turned about the forearm goes through the forearm bit by bit
    way = want["fore"] / np.linalg.norm(want["fore"])
    x_, y_, z_, w = times(out["hand"], out["lowerarm"] * (-1, -1, -1, 1))
    angle = 2 * math.atan2(np.dot((x_, y_, z_), way), w)
    angle = (angle + math.pi) % (2 * math.pi) - math.pi
    turned = lambda share: np.append(way * math.sin(angle * share / 2), math.cos(angle * share / 2))
    out["lowerarm_twist_01"] = times(turned(0.6), out["lowerarm"])
    out["lowerarm"] = times(turned(0.25), out["lowerarm"])
    return out


def shaped(body, hand, side):
    """The joints of a hand that is not at all as it hangs at rest."""
    at = lambda name: body.head[f"{name}_{side}"]
    way = lambda finger, n: (at(f"{finger}_0{n + 1}") if n < 3 else body.tail[f"{finger}_03_{side}"]) - at(f"{finger}_0{n}")
    along, palm, _ = axes = frame(at("middle_01") - at("hand"), at("middle_03") - at("middle_01")).T
    thumb = at("thumb_02") - at("hand")
    away = axes[2] * np.sign(axes[2] @ thumb)
    still, out = np.array([0, 0, 0, 1.0]), {}
    for finger in FINGERS:
        above = still
        for n, bent in enumerate(np.radians(np.cumsum(hand["folds"])), 1):
            now = turn_of(frame(along * math.cos(bent) + palm * math.sin(bent), away) @ frame(way(finger, n), away).T)
            out[f"{finger}_0{n}_{side}"] = body.own(f"{finger}_0{n}_{side}", now, above)
            above = now
    above = still
    for n, to in enumerate(hand["thumb"], 1):
        a, b = carry(above, way("thumb", n)), np.array(to) @ np.stack([along, palm, away])
        a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
        q = np.append(np.cross(a, b), 1 + a @ b)  # the shortest way
        now = times(q / np.linalg.norm(q), above)
        out[f"thumb_0{n}_{side}"] = body.own(f"thumb_0{n}_{side}", now, above)
        above = now
    return {joint: code(np.atleast_2d(q)) for joint, q in out.items()}


def fingers(body, still, shape, side):
    """The joints of a hand of HANDS; `still`: the movement in which it hangs at rest."""
    hand, x, out = HANDS[shape], 1 if side == "r" else -1, {}
    if "folds" in hand:
        return shaped(body, hand, side)
    at = lambda name: body.head[f"{name}_{side}"]
    axis = frame(at("middle_01") - at("hand"), at("middle_03") - at("middle_01"))[:, 1]  # the way the palm faces
    for finger in ("thumb", *FINGERS):
        for n in (1, 2, 3):
            joint = f"{finger}_0{n}_{side}"
            q = np.array([0, 0, 0, 1.0])
            if joint in still["turns"]:
                q = partly(numbers(still["turns"][joint], 4)[0], hand["thumb" if finger == "thumb" else "bent"])
            if n == 1 and finger != "thumb":
                half = -math.radians((1 - FINGERS.index(finger) * 2 / 3) * hand["spread"]) / 2 * x
                q = times(body.own(joint, np.append(axis * math.sin(half), math.cos(half)), (0, 0, 0, 1.0)), q)
            out[joint] = code(np.atleast_2d(q))
    return out


def make_more(more, body, folder):
    """A gesture laid over another: only what is new in it."""
    under = next(g for g in GESTURES if g["name"] == more["over"])
    at, longer = more["waits"]
    side, N = under["side"], under["frames"] + longer
    there = lambda a, b, c, d: [smooth(a, b, f) - smooth(c, d, f) for f in range(N)]
    change = arm(body, under["pose"], side)
    rocks = more["rocks"]
    a, b = rocks["times"]

    def rock(part):
        """Even, as a metronome; it grows from the middle and comes to rest there."""
        out = []
        for f in range(N):
            t = min(1.0, max(0.0, (f + rocks["ahead"][part] - a) / (b - a)))
            out.append(rocks["far"][part] * math.sin(2 * math.pi * rocks["swings"] * t) * (smooth(0, 0.1, t) - smooth(0.86, 1, t)))
        return about("y", out)

    turns = {f"hand_{side}": code(body.own(f"hand_{side}", times(rock("hand"), change["hand"]), change["lowerarm"]))}
    much = {f"hand_{side}": track(there(*more["takes"]))}
    adds = []
    for part in ("upperarm", "lowerarm"):  # moved a little from where the other gesture has them
        joint, raised = f"{part}_{side}", change[part]
        adds.append(joint)
        turns[joint] = code(body.own(joint, times(times(raised * (-1, -1, -1, 1), rock(part)), raised), (0, 0, 0, 1.0)))
    bent = fingers(body, load(folder, under["over"]), more["hand"], side)
    turns.update(bent)
    much.update({joint: track(there(*more["fingers"])) for joint in bent})
    return {"schema": "fracto-movement/1", "name": more["name"], "fps": FPS, "frames": N, "hold": list(rocks["times"]), "meaning": more["meaning"], "over": more["over"],
            "waits": {"at": at, "frames": longer}, "rules": [], "turns": turns, "much": much, "adds": adds, "places": {}, "values": {}}


def make(gesture, body, folder):
    N, side = gesture["frames"], gesture["side"]
    x = 1 if side == "r" else -1
    over = load(folder, gesture["over"])
    there = lambda a, b, c, d: [smooth(a, b, f) - smooth(c, d, f) for f in range(N)]
    turns, much = {}, {}
    change = arm(body, gesture["pose"], side)
    if "push" in gesture:
        pose, (a, b, c, d) = gesture["push"]
        way = [smooth(a, b, f) - smooth(c, d, f) for f in range(N)]
        for part, to in arm(body, pose, side).items():
            change[part] = np.array([times(partly(times(to, back(change[part])), t), change[part]) for t in way])
    lifted = about("y", x * gesture["shoulder"])
    above = {"clavicle": np.array([0, 0, 0, 1.0]), "upperarm": lifted, "lowerarm": change["upperarm"], "lowerarm_twist_01": change["lowerarm"], "hand": change["lowerarm"]}
    change["clavicle"] = lifted
    a, b, far = gesture.get("sways", (0, 1, 0))
    tilted = [far * math.sin(2 * math.pi * min(1, max(0, (f - a) / (b - a)))) * math.sin(math.pi * min(1, max(0, (f - a) / (b - a)))) for f in range(N)]
    for part, now in change.items():
        joint = f"{part}_{side}"
        if part == "hand":
            now = times(about("y", tilted), now)
        turns[joint] = code(np.atleast_2d(body.own(joint, now, above[part])))
        much[joint] = track(there(*gesture["times"]["lowerarm" if "twist" in part else part]))
    bent = fingers(body, over, gesture["hand"], side)
    turns.update(bent)
    much.update({joint: track(there(*gesture["times"]["fingers"])) for joint in bent})
    # head and neck are not taken over but moved a little from where they are
    a, b, down = gesture["nod"]
    *lean, far = gesture.get("tilt", (0, 1, 2, 3, 0))
    nod = [down * math.sin(math.pi * smooth(a, b, f)) for f in range(N)]
    lean = np.array(there(*lean)) * far * -x
    for joint, share in (("neck_01", 0.4), ("head", 0.6)):
        turns[joint] = code(body.own(joint, times(about("y", lean * share), about("x", np.array(nod) * share)), (0, 0, 0, 1.0)))
    of, share, times_ = gesture["face"]
    face, on = load(folder, of), np.array(there(*times_))
    values = {n: track(on * share * numbers(t, 1)[face["hold"][0] + 6, 0] * 3.2767) for n, t in face["values"].items()
              if n.startswith(("mouth", "cheek", "brow", "eyeSquint", "jaw"))}
    return {"schema": "fracto-movement/1", "name": gesture["name"], "fps": FPS, "frames": N, "hold": [gesture["times"]["hand"][1], gesture["times"]["hand"][2]],
            "meaning": gesture["meaning"], "over": gesture["over"], "rules": [], "turns": turns, "much": much, "adds": ["neck_01", "head"], "places": {}, "values": values}


def write(folder):
    """Writes them beside the others; returns their names."""
    body = Body(folder)
    for gesture in GESTURES:
        save(folder, make(gesture, body, folder), uses=(gesture["over"], gesture["face"][0]))
    for more in MORE:
        under = next(g for g in GESTURES if g["name"] == more["over"])
        save(folder, make_more(more, body, folder), uses=(more["over"], under["over"]))
    return [gesture["name"] for gesture in (*GESTURES, *MORE)]
