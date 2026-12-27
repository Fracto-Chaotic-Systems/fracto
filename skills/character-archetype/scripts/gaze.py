"""Movements of the eyes alone, to test them: no Blender needed.

    python gaze.py <populations/docent>

Writes look_left, look_right, look_up, look_down and eye_roll into `movements/` and
lists them there. The body stands as at the beginning of "idle", which must be there. Left is the
docent's own left. The eyeballs turn as eyes do, without tilting (Listing's law), and
the lids go with them through the face shapes eyeLook... `character_moves.write_all`
calls `write` itself, so building the movements anew keeps them.
"""
import json
import math
import os
import sys

import base64
import struct

FPS = 30
# degrees from rest, where the docents' eyes already look a little up
REACH = {"left": 28, "right": 28, "up": 15, "down": 20}
LIDS = 1.0  # of the face shapes, at the end of an eye's reach
RAISED = 0.45  # of eyeWide..., when it looks up: the upper lid goes along
OUT, STAY, BACK, END = 10, 15, 62, 90  # frames: eyes leave, are there, leave again, end
ROLL = (10, 18, 82, 92, 110)  # leaves, is up, is up again, is back, end
MEANING = {
    "look_left": "Test: the eyes go to the docent's own left and back.",
    "look_right": "Test: the eyes go to the docent's own right and back.",
    "look_up": "Test: the eyes go up and back.",
    "look_down": "Test: the eyes go down and back.",
    "eye_roll": "Test: the eyes go up, once all the way round by the docent's left, and back.",
}


def pack(values, scale):
    return base64.b64encode(struct.pack(f"<{len(values)}h", *(round(v * scale) for v in values))).decode()


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def paths():
    """Per movement, for each frame, (left, up): -1 to 1, of the reach on that side."""
    glance = [smooth(OUT, STAY, f) - smooth(BACK, BACK + STAY - OUT, f) for f in range(END)]
    a, b, c, d, end = ROLL
    roll = []
    for f in range(end):
        far, turn = smooth(a, b, f) - smooth(c, d, f), 2 * math.pi * smooth(b, c, f)
        roll.append((far * math.sin(turn), far * math.cos(turn)))
    return {
        "look_left": [(g, 0) for g in glance],
        "look_right": [(-g, 0) for g in glance],
        "look_up": [(0, g) for g in glance],
        "look_down": [(0, -g) for g in glance],
        "eye_roll": roll,
    }


def movement(name, path, still):
    """`still`: the document of the movement whose first frame the body holds."""
    def first(text, size):
        raw = base64.b64decode(text)
        return base64.b64encode(raw[: size * 2]).decode()

    turns, values = [], {}
    for left, up in path:
        # about the eye's own axes: x to the docent's right, z up
        a = math.radians(up * REACH["up" if up > 0 else "down"])
        b = math.radians(left * REACH["left" if left > 0 else "right"])
        far = math.hypot(a, b)
        s = math.sin(far / 2) / far if far > 1e-9 else 0.5
        turns += [a * s, 0.0, b * s, math.cos(far / 2)]
        for shape, by in (
            ("eyeLookOutLeft", left), ("eyeLookInRight", left),
            ("eyeLookInLeft", -left), ("eyeLookOutRight", -left),
            ("eyeLookUpLeft", up), ("eyeLookUpRight", up),
            ("eyeLookDownLeft", -up), ("eyeLookDownRight", -up),
        ):
            values.setdefault(shape, []).append(max(0.0, by) * LIDS)
        for shape in ("eyeWideLeft", "eyeWideRight"):
            values.setdefault(shape, []).append(max(0.0, up) * RAISED)
    doc = {"schema": "fracto-movement/1", "name": name, "fps": FPS, "frames": len(path)}
    if name != "eye_roll":
        doc["hold"] = [STAY, BACK]
    doc["meaning"] = MEANING[name]
    doc["rules"] = still["rules"]
    doc["turns"] = {j: first(t, 4) for j, t in still["turns"].items() if j not in ("eye_l", "eye_r")}
    doc["turns"].update({j: pack(turns, 32767) for j in ("eye_l", "eye_r")})
    doc["places"] = {j: dict(p, data=first(p["data"], 3)) for j, p in still["places"].items()}
    doc["values"] = {n: pack(v, 10000) for n, v in values.items() if max(v) > 1e-3}
    return doc


def write(folder):
    """Writes them beside the others; returns their names in order."""
    with open(os.path.join(folder, "idle.json"), encoding="utf-8") as f:
        still = json.load(f)
    made = {name: movement(name, path, still) for name, path in paths().items()}
    for name, doc in made.items():
        with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8", newline="\n") as f:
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
