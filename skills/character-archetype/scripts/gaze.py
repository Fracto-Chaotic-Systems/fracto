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
LANDING = [0, -0.975, -0.1]  # metres from the pedestal: the middle of the carpet (controls.HOP_TRAVEL, HOP_DOWN)
BOW = 24  # degrees by which the head is inclined at most
LOOKS = (0, 7, 31, 44, 46)  # frames of the hop: begins to look, looks, has landed and begins to look up, is up, end
MEANING = {
    "look_left": "Test: the eyes on something 5 m away to the docent's own left.",
    "look_right": "Test: the eyes on something 5 m away to the docent's own right.",
    "look_up": "Test: the eyes on something 5 m away, up.",
    "look_down": "Test: the eyes on something 5 m away, down.",
    "cross_eyed": "Test: the eyes on something 10 cm before the tip of the nose.",
    "eye_roll": "The eyes go up, round to the docent's own right, and straight back in a slow blink.",
}


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def there_and_back(times):
    a, b, c, d, end = times
    return [smooth(a, b, f) - smooth(c, d, f) for f in range(end)]


def rules():
    """The rule of each movement."""
    glance = there_and_back(GLANCE)
    a, b, c, d, end = ROLL
    roll = []
    for f in range(end):
        far, turn = smooth(a, b, f) - smooth(c, d, f), math.pi / 2 * smooth(b - 2, c, f)
        roll.append((-far * ASIDE * math.sin(turn), far * UP * math.cos(turn)))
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
        lids = [round((smooth(a, b, f) - smooth(c, d, f)) * 10000) for f in range(doc["frames"])]
        shut = base64.b64encode(struct.pack(f"<{len(lids)}h", *lids)).decode()
        doc["values"] = {"eyeBlinkLeft": shut, "eyeBlinkRight": shut}
    return doc


def write(folder):
    """Writes them beside the others, and the look of the hop; returns the names of the new ones in order."""
    with open(os.path.join(folder, "idle.json"), encoding="utf-8") as f:
        still = json.load(f)
    made = {name: movement(name, rule, still) for name, rule in rules().items()}
    for name, doc in made.items():
        with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, separators=(",", ":"))
    hop = os.path.join(folder, "hop.json")
    if os.path.exists(hop):
        with open(hop, encoding="utf-8") as f:
            doc = look_before_you_leap(json.load(f))
        with open(hop, "w", encoding="utf-8", newline="\n") as f:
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
