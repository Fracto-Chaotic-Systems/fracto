"""Where docents look: movements of the eyes alone, to test them, and the look of the hop. No Blender needed.

    python gaze.py <populations/docent>

Writes look_left, look_right, look_up, look_down, cross_eyed and eye_roll into `movements/`
and lists them there. The body stands as at the beginning of "idle", which must be there.

They say where the thing is that both eyes look at, as the rule `eyes_on`: `path`, per frame, how
many degrees to the docent's own left and up, at `distance` metres; `near`, per frame, how
much the eyes go to a point `before` metres in front of the nose instead. How far each eye turns for that depends on
the individual, and the game works it out (ui `KitGaze.js`), with the lids.
The hop looks where it lands: head and eyes on a spot of the carpet, by the rule `look_at`, which is put into
`hop.json` beside its others. A movement that only looks down at the carpet could use the same rule.
Quick blinks in groups (FLUTTERS), as in "flirt", are put into their movements in the same way, and
so are slow ones with the eyes half closed in between (CONTENT), as in "delight".
A movement can have another one in it without being a script: the hop looks down at the carpet, the drop is in delight. Its
blinks are then taken from the other one (WITHIN), so that a change there reaches both.
`character_moves.write_all` calls `write` itself, so building the movements anew keeps them.
"""
import base64
import json
import math
import os
import struct
import sys

FPS = 30
DISTANCE = 5  # metres to what they look at
BEFORE = 0.1  # metres from the tip of the nose, when they cross
ASIDE, UP, DOWN = 21, 14, 18  # degrees
GLANCE = (10, 15, 62, 67, 90)  # frames: leaves, is there, leaves again, is back, end
CROSS = (10, 24, 66, 78, 95)  # to something near the eyes go more slowly
ROLL = (10, 17, 40, 53, 85)  # leaves, is up, is at the right, is back, end
BLINK = (38, 48, 52, 68)  # a slow one, on the way back: lids begin to fall, are shut, rise, are open
# at the end of the eye roll the head shakes off what it was about: small and quick, no "no". It begins as the eyes are shut:
# the frames in which it begins and is still again, how many times it goes to and fro, and how far to either side at most, in
# degrees; it is strongest at the beginning, and the last is hardly there
SHAKE = {"times": (BLINK[1], BLINK[1] + 18), "swings": 3, "far": 3.5}
# meanwhile the ears go back as in "confront", without its trembling, in one slow motion, until the shake: the frames in which they
# begin and are back, and in which they return, quickly; the lobes swing home a little later, the outer the later
EARS = {"of": "confront", "times": (ROLL[0], BLINK[1] - 1, BLINK[1], BLINK[1] + 6), "late": 1}
NECK = {"neck_01": 0.4, "head": 0.6}  # how a turn of the head is shared
LANDING = [0, -0.975, -0.1]  # metres from the pedestal: the middle of the carpet (controls.HOP_TRAVEL, HOP_DOWN)
BOW = 24  # degrees by which the head is inclined at most
LOOKS = (0, 7, 31, 44, 46)  # frames of the hop: begins to look, looks, has landed and begins to look up, is up, end
# quick blinks, in groups of two or three: the frames in which the eyes are shut
FLUTTERS = {"flirt": ((15, 21), (39, 45, 52), (70, 76))}
QUICK = {-2: 0.25, -1: 0.75, 0: 1.0, 1: 0.75, 2: 0.35, 3: 0.1}  # one of them, frame by frame: 0.2 seconds
SHUT = 0.92
# slow blinks: how far the eyes are closed between them, the frames in which they close so far and open again at the
# end, and those in which they are shut
CONTENT = {"delight": {"between": 0.25, "times": (4, 16, 86, 106), "blinks": (25, 47, 73)}}
SLOW = (-6, -1, 2, 11)  # one of them: lids begin to fall, are shut, rise, are back; about half a second
# movements with another in them: `of` which, `ahead` how many frames that one is ahead, `fades` the frames in which it goes.
# It is under way from the first frame; its smile, brows and hair are built in (controls.drop, from gestures.json)
WITHIN = {"drop": {"of": "delight", "ahead": 3, "fades": (47, 69)}}
MEANING = {
    "look_left": "Test: the eyes on something 5 m away to the docent's own left.",
    "look_right": "Test: the eyes on something 5 m away to the docent's own right.",
    "look_up": "Test: the eyes on something 5 m away, up.",
    "look_down": "Test: the eyes on something 5 m away, down.",
    "cross_eyed": "Test: the eyes on something 10 cm before the tip of the nose.",
    "eye_roll": "The eyes go up, round to the docent's own right, and straight back in a slow blink, in which the head shakes it off, small and quick; the ears go back slowly until then.",
}


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def there_and_back(times):
    a, b, c, d, end = times
    return [smooth(a, b, f) - smooth(c, d, f) for f in range(end)]


def shake():
    """Degrees by which the head is turned to the docent's own left, for each frame of the eye roll."""
    a, b = SHAKE["times"]
    out = []
    for f in range(ROLL[-1]):
        t = min(1.0, max(0.0, (f - a) / (b - a)))
        out.append(SHAKE["far"] * smooth(0, 0.12, t) * (1 - t) ** 1.3 * math.sin(2 * math.pi * SHAKE["swings"] * t))
    return out


def ears_back(folder):
    """The joints of the ears through the eye roll: { joint: numbers }."""
    with open(os.path.join(folder, EARS["of"] + ".json"), encoding="utf-8") as f:
        other = json.load(f)
    out = {}
    a, b, c, d = EARS["times"]
    for joint, text in other["turns"].items():
        if not joint.startswith("ear_"):
            continue
        data = base64.b64decode(text)
        # as the hold begins: the trembling goes to either side of that
        x, y, z, w = (v / 32767 for v in struct.unpack_from("<4h", data, 8 * other["hold"][0]))
        whole, long = 2 * math.acos(min(1.0, abs(w))), math.sqrt(x * x + y * y + z * z)
        side = -1 if w < 0 else 1
        late = EARS["late"] * int(joint.split("_")[2]) if "lobe" in joint else 0
        row = []
        for f in range(ROLL[-1]):
            half = whole / 2 * (smooth(a, b, f) - smooth(c, d + late, f))
            row += (*(side * v / long * math.sin(half) for v in (x, y, z)), math.cos(half))
        out[joint] = base64.b64encode(struct.pack(f"<{len(row)}h", *(round(v * 32767) for v in row))).decode()
    return out


def head_turned(folder, degrees):
    """The joints of neck and head for a head that turns about the upright: { joint: numbers }."""
    with open(os.path.join(folder, "..", "kit", "kit.json"), encoding="utf-8") as f:
        rest = {j["name"]: j["rest"] for j in json.load(f)["skeleton"] if j["name"] in NECK}

    def times(a, b):
        ax, ay, az, aw = a
        bx, by, bz, bw = b
        return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)

    out = {}
    for joint, share in NECK.items():
        x, y, z, w = rest[joint]
        row = []
        for turn in degrees:
            half = math.radians(turn * share) / 2
            row += times((-x, -y, -z, w), times((0, 0, math.sin(half), math.cos(half)), (x, y, z, w)))
        out[joint] = base64.b64encode(struct.pack(f"<{len(row)}h", *(round(v * 32767) for v in row))).decode()
    return out


def rules():
    """The rule of each movement."""
    glance = there_and_back(GLANCE)
    a, b, c, d, end = ROLL
    roll, shaken = [], shake()
    for f in range(end):
        far, turn = smooth(a, b, f) - smooth(c, d, f), math.pi / 2 * smooth(b - 2, c, f)
        # while the head shakes, the eyes stay on what is ahead
        roll.append((-far * ASIDE * math.sin(turn) - shaken[f], far * UP * math.cos(turn)))
    on = lambda path: {"rule": "eyes_on", "distance": DISTANCE, "path": [[round(x, 2) + 0.0, round(y, 2) + 0.0] for x, y in path]}
    return {
        "look_left": on([(g * ASIDE, 0) for g in glance]),
        "look_right": on([(-g * ASIDE, 0) for g in glance]),
        "look_up": on([(0, g * UP) for g in glance]),
        "look_down": on([(0, -g * DOWN) for g in glance]),
        "cross_eyed": {"rule": "eyes_on", "distance": DISTANCE, "before": BEFORE, "near": [round(g, 4) for g in there_and_back(CROSS)]},
        "eye_roll": on(roll),
    }


def look_before_you_leap(doc):
    """Head and eyes of a hop on the spot where it lands. Changes the document; doing it again changes nothing."""
    assert doc["frames"] == LOOKS[-1], "the hop has other frames now: see LOOKS"
    rule = {"rule": "look_at", "point": LANDING, "bow": BOW, "much": [round(x, 4) for x in there_and_back(LOOKS)]}
    doc["rules"] = [r for r in doc["rules"] if r["rule"] != "look_at"] + [rule]
    return doc


def track(values):
    """A row of values from 0 to 1, as movements keep them."""
    return base64.b64encode(struct.pack(f"<{len(values)}h", *(round(v * 10000) for v in values))).decode()


def flutter(doc, groups):
    """The blinks of a movement, in place of those it had. Changes the document."""
    shut = [0.0] * doc["frames"]
    for at in (f for group in groups for f in group):
        for off, much in QUICK.items():
            shut[at + off] = max(shut[at + off], much * SHUT)
    doc["values"]["eyeBlinkLeft"] = doc["values"]["eyeBlinkRight"] = track(shut)
    return doc


def half_closed(doc, between, times, blinks):
    """Slow blinks, in place of those the movement had. Changes the document."""
    a, b, c, d = SLOW
    lids = []
    for f in range(doc["frames"]):
        rest = between * (smooth(*times[:2], f) - smooth(*times[2:], f))
        shut = max(smooth(at + a, at + b, f) - smooth(at + c, at + d, f) for at in blinks)
        lids.append(rest + (SHUT - rest) * shut)
    doc["values"]["eyeBlinkLeft"] = doc["values"]["eyeBlinkRight"] = track(lids)
    return doc


def in_the_mood(doc, of, ahead, fades):
    """The slow blinks of a movement that has another in it: those of the other that are over before this one ends."""
    other = CONTENT[of]
    blinks = [at - ahead for at in other["blinks"] if 0 <= at - ahead + SLOW[0] and at - ahead + SLOW[-1] < doc["frames"]]
    return half_closed(doc, other["between"], (-2, -1, *fades), blinks)


def movement(name, rule, still):
    """`still`: the document of the movement whose first frame the body holds."""
    def first(text, size):
        return base64.b64encode(base64.b64decode(text)[: size * 2]).decode()

    doc = {"schema": "fracto-movement/1", "name": name, "fps": FPS, "frames": len(rule.get("path") or rule["near"])}
    if name != "eye_roll":
        times = CROSS if name == "cross_eyed" else GLANCE
        doc["hold"] = [times[1], times[2]]
    doc["meaning"] = MEANING[name]
    doc["rules"] = still["rules"] + [rule]
    doc["turns"] = {j: first(t, 4) for j, t in still["turns"].items()}
    doc["places"] = {j: dict(p, data=first(p["data"], 3)) for j, p in still["places"].items()}
    doc["values"] = {}
    if name == "eye_roll":
        a, b, c, d = BLINK
        shut = track([smooth(a, b, f) - smooth(c, d, f) for f in range(doc["frames"])])
        doc["values"] = {"eyeBlinkLeft": shut, "eyeBlinkRight": shut}
    return doc


def write(folder):
    """Writes them beside the others, the look of the hop and the blinks; returns the names of the new ones in order."""
    with open(os.path.join(folder, "idle.json"), encoding="utf-8") as f:
        still = json.load(f)
    made = {name: movement(name, rule, still) for name, rule in rules().items()}
    made["eye_roll"]["turns"].update({**head_turned(folder, shake()), **ears_back(folder)})
    for name, doc in made.items():
        with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, separators=(",", ":"))
    more = {"hop": look_before_you_leap}
    more.update({name: lambda doc, groups=groups: flutter(doc, groups) for name, groups in FLUTTERS.items()})
    more.update({name: lambda doc, how=how: half_closed(doc, **how) for name, how in CONTENT.items()})
    more.update({name: lambda doc, how=how: in_the_mood(doc, **how) for name, how in WITHIN.items()})
    for name, change in more.items():
        path = os.path.join(folder, name + ".json")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                doc = change(json.load(f))
            with open(path, "w", encoding="utf-8", newline="\n") as f:
                json.dump(doc, f, separators=(",", ":"))
    return list(made)


if __name__ == "__main__":
    folder = os.path.join(sys.argv[1], "movements")
    index = os.path.join(folder, "index.json")
    names = write(folder)
    with open(index, encoding="utf-8") as f:
        doc = json.load(f)
    doc["movements"] = [n for n in doc["movements"] if n not in names] + names
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=1)
    print("written:", ", ".join(names))
