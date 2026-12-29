"""What docents say with their arms. No Blender needed, only numpy.

    python motion.py <populations/docent>

makes them with all the others. These are layers (ADR-0036): they hold only the joints they need, and are laid over another movement, `over`
in the file, or any other that is asked for: a greeting while standing, walking or running. What lies beneath is not copied, so every change
of it shows at once.

A gesture is put together from what is there: a pose of the arm (POSES), an open or a closed hand (HANDS), an expression of the face
(`wears`, from `expressions.json`), and the times at which each part of the arm goes and returns. Add a pose or a hand once, and use it in many gestures.
"""
import math

import numpy as np

from motion import FPS, Body, about, back, code, load, numbers, partly, save, smooth, times, track, turn_of

GROUP = "Arms"
FINGERS = ("index", "middle", "ring", "pinky")

# Where a right arm goes, as directions in the character's axes (x to its own left, -y ahead, z up), from the shoulder: `upper` arm,
# `fore` arm, `palm` (what it faces) and `fingers` (where they point). A left arm is the mirror image.
POSES = {
    # beside the face, the elbow low and near: friendly, not a signal across a field
    "raised": {"upper": (-0.50, -0.42, -0.72), "fore": (-0.22, -0.26, 0.94), "palm": (0.12, -0.98, 0.08), "fingers": (-0.08, -0.10, 0.99)},
    # a fist between shoulder and ear, the elbow out to the side, the forearm steep; and tipped forward from there, only from the elbow and a little in the wrist
    "shoulder": {"upper": (-0.80, 0.02, -0.60), "fore": (0.22, -0.28, 0.93), "palm": (0.06, -0.98, -0.16), "fingers": (-0.04, -0.18, 0.98)},
    # an upright handle held high, out to the side and ahead, clear of the hair. `holds`: instead of `palm` and `fingers`, where the upper end of what is
    # held points; the hand turns so that it lies in the grip, and otherwise bends as little as it can from the line of the forearm
    "aloft": {"upper": (-0.85, -0.40, 0.34), "fore": (-0.38, -0.52, 0.77), "holds": ("grip", (-0.10, -0.06, 0.99))},
    "tipped": {"upper": (-0.80, 0.02, -0.60), "fore": (0.21, -0.50, 0.85), "palm": (0.06, -0.95, -0.30), "fingers": (-0.04, -0.30, 0.95)},
}
# how far the fingers are bent, as a share of what they are when it hangs at rest, and by how many degrees they are spread
# (the kit's own hand is spread wide, so less than nothing brings them together).
HANDS = {
    "open": {"bent": 0.25, "thumb": 0.5, "spread": -5},
    "together": {"bent": 0.3, "thumb": 0.7, "spread": -12},
}
# Hands whose fingers touch something: what they do is said here, and the game works it out on every docent's own hand (rule `hand`, KitHand.js, which also
# explains the words). For fingerspelling and the like, add shapes here.
SHAPES = {
    # known to the kit by name (`hands.shapes`), solved by touch: they close exactly on every docent (KitHandShape.js)
    # "a": as it is spelled, the thumb up beside the folded fingers
    "a": "a", "fist": "fist", "pinch": "pinch", "point": "point",
    "grip": "grip",  # around a handle (`hands.handles` of the kit says where it lies in the hand)
}

GESTURES = [
    {
        "name": "raise_hand", "over": "idle", "frames": 100, "side": "r", "pose": "raised", "hand": "open",
        "meaning": "An open hand raised beside the face, friendly.",
        # frames in which each part leaves and is there, leaves again and is back: the forearm leads, the hand comes last
        "times": {"clavicle": (3, 19, 64, 84), "upperarm": (3, 19, 64, 84), "lowerarm": (0, 17, 66, 86), "hand": (5, 22, 62, 82), "fingers": (6, 24, 62, 80)},
        "shoulder": 4,  # degrees by which it is lifted
        "sways": (24, 62, 4.5),  # the hand tilts once to either side: from, to, degrees
        "wears": ("happy", 0.75, (4, 20, 72, 94)),  # an expression, how much of it, and when
        "nod": (16, 40, 6),  # from, to, degrees
        "tilt": (10, 26, 62, 84, 4),  # the head leans toward the hand
    },
    {
        "name": "greet", "over": "idle", "frames": 92, "side": "r", "pose": "shoulder", "hand": "a",
        "meaning": "A salute: the fingers laid against the palm, the thumb up beside them, snapped forward a little from the shoulder and back.",
        "times": {"clavicle": (3, 17, 58, 76), "upperarm": (3, 17, 58, 76), "lowerarm": (0, 16, 59, 78), "hand": (3, 17, 58, 76), "fingers": (2, 13, 60, 76)},
        "shoulder": 2,
        "snap": ("tipped", 0.75, (16, 18)),  # toward another pose: how far, and from which frame to which; from there it springs back. It goes off as the hand arrives, without a pause
        "wears": ("broad_smile", 1, (4, 19, 64, 86)),
        "nod": (12, 34, 6),
    },
    *({
        "name": name, "over": "idle", "frames": 100, "side": "r", "pose": "raised", "hand": hand, "meaning": meaning,
        "times": {"clavicle": (3, 19, 64, 84), "upperarm": (3, 19, 64, 84), "lowerarm": (0, 17, 66, 86), "hand": (5, 22, 62, 82), "fingers": (8, 24, 62, 80)},
        "shoulder": 4, "wears": ("happy", 0.3, (4, 20, 72, 94)), "nod": (16, 40, 3),
    } for name, hand, meaning in (
        ("make_fist", "fist", "A raised hand closes to a fist, the thumb across the fingers."),
        ("pinch", "pinch", "Thumb and index finger meet at their tips, as if they held something small."),
        ("point_up", "point", "The index finger points up, the others are folded under the thumb."))),
    {
        # in the left hand, so that the right one is free to greet; a posture too, to carry it while walking and waving
        "name": "carry_torch", "over": "idle", "frames": 300, "side": "l", "pose": "aloft", "hand": "grip",
        "meaning": "A burning torch held high, out to the side and clear of the hair.",
        "times": {"clavicle": (3, 24, 266, 290), "upperarm": (3, 24, 266, 290), "lowerarm": (0, 22, 268, 293), "hand": (5, 26, 264, 288), "fingers": (15, 29, 254, 266)},
        "shoulder": 7, "wears": ("happy", 0.3, (30, 52, 226, 250)), "nod": (26, 60, 3),
        "tilt": (24, 46, 236, 262, -2),  # the head keeps a little away from the flame
        # what is held, a thing of the game (`KitThings.js`): it is there as the hand closes, is lit when it is up, and is out and gone before the hand opens
        "carries": {"what": "hand-torch", "handle": "grip", "there": (18, 28, 246, 256), "burns": (28, 46, 230, 246)},
        "steady": 140,  # as a posture it stays as it is in this frame: held and burning all the while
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
    want = {n: np.array(v, float) * (x, 1, 1) for n, v in POSES[pose].items() if n != "holds"}
    at = lambda n: body.head[f"{n}_{side}"]
    upper, fore = at("lowerarm") - at("upperarm"), at("hand") - at("lowerarm")
    hinge, bent = np.cross(upper, fore), np.cross(want["upper"], want["fore"])
    out = {"upperarm": turn_of(frame(want["upper"], bent) @ frame(upper, hinge).T), "lowerarm": turn_of(frame(want["fore"], bent) @ frame(fore, hinge).T)}
    long = at("middle_01") - at("hand")
    if "holds" in POSES[pose]:
        handle, end = POSES[pose]["holds"]
        out["hand"] = turn_of(frame(np.array(end, float) * (x, 1, 1), want["fore"]) @ frame(body.handles[handle][side]["way"], long).T)
    else:  # fingers bend toward the palm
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


def fingers(body, still, shape, side):
    """The joints of a hand of HANDS; `still`: the movement in which it hangs at rest."""
    hand, x, out = HANDS[shape], 1 if side == "r" else -1, {}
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


SPRING = {"rate": 5.8, "damped": 0.38}  # swings a second; 0 would ring on for ever, 1 not at all


def sprung(t):
    """From 0 to 1 as a spring goes that is let loose: there in a tenth of a second, a little too far, and a few ever smaller swings until it rests."""
    if t <= 0:
        return 0.0
    w, d = 2 * math.pi * SPRING["rate"], SPRING["damped"]
    return 1 - math.exp(-w * d / math.sqrt(1 - d * d) * t) * (math.cos(w * t) + d / math.sqrt(1 - d * d) * math.sin(w * t))


def make(gesture, body, folder):
    N, side = gesture["frames"], gesture["side"]
    x = 1 if side == "r" else -1
    over = load(folder, gesture["over"])
    there = lambda a, b, c, d: [smooth(a, b, f) - smooth(c, d, f) for f in range(N)]
    turns, much = {}, {}
    change = arm(body, gesture["pose"], side)
    if "snap" in gesture:
        pose, far, (a, b) = gesture["snap"]
        way = [far * (smooth(a, b, f) - sprung((f - b) / FPS)) for f in range(N)]
        # the upper arm does not take part: the forearm swings from the elbow as it is, the shortest way, and the hand turns in the wrist
        one, other = (np.array(POSES[p]["fore"]) * (x, 1, 1) for p in (gesture["pose"], pose))
        one, other = one / np.linalg.norm(one), other / np.linalg.norm(other)
        swing = np.append(np.cross(one, other), 1 + one @ other)
        swing /= np.linalg.norm(swing)
        ends = {part: to if part == "hand" else times(swing, change[part]) for part, to in arm(body, pose, side).items() if part != "upperarm"}
        for part, to in ends.items():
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
    rules, on = [], there(*gesture["times"]["fingers"])
    if gesture["hand"] in SHAPES:
        rules.append({"rule": "hand", "side": side, "shape": SHAPES[gesture["hand"]], "much": [round(t, 4) for t in on]})
    else:
        bent = fingers(body, over, gesture["hand"], side)
        turns.update(bent)
        much.update({joint: track(on) for joint in bent})
    if "carries" in gesture:
        held = gesture["carries"]
        rules.append({"rule": "holds", "what": held["what"], "side": side, "handle": held["handle"],
                      **{part: [round(t, 4) for t in there(*held[part])] for part in ("there", "burns")}})
    # head and neck are not taken over but moved a little from where they are
    a, b, down = gesture["nod"]
    *lean, far = gesture.get("tilt", (0, 1, 2, 3, 0))
    nod = [down * math.sin(math.pi * smooth(a, b, f)) for f in range(N)]
    lean = np.array(there(*lean)) * far * -x
    for joint, share in (("neck_01", 0.4), ("head", 0.6)):
        turns[joint] = code(body.own(joint, times(about("y", lean * share), about("x", np.array(nod) * share)), (0, 0, 0, 1.0)))
    worn, share, times_ = gesture["wears"]
    return {"schema": "fracto-movement/1", "name": gesture["name"], "fps": FPS, "frames": N, "hold": [gesture["times"]["hand"][1], gesture["times"]["hand"][2]],
            "meaning": gesture["meaning"], "over": gesture["over"], **({"steady": gesture["steady"]} if "steady" in gesture else {}), "rules": rules, "turns": turns, "much": much, "adds": ["neck_01", "head"], "places": {}, "values": {}, "expressions": {worn: track(np.array(there(*times_)) * share)}}


def write(folder):
    """Writes them beside the others; returns their names."""
    body = Body(folder)
    for gesture in GESTURES:
        save(folder, make(gesture, body, folder), uses=(gesture["over"],))
    for more in MORE:
        under = next(g for g in GESTURES if g["name"] == more["over"])
        save(folder, make_more(more, body, folder), uses=(more["over"], under["over"]))
    return [gesture["name"] for gesture in (*GESTURES, *MORE)]
