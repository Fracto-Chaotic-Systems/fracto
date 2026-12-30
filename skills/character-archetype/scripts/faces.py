"""Expressions of the face. What a smile is, is said once, in `movements/expressions.json` (by hand); movements say which one they wear, when, and how much
(`expressions`), and the game puts the two together. So nothing has to be made anew when a smile changes. No Blender needed.

    python motion.py <populations/docent>

Movements that come from Blender have the shapes of the face in them; what belongs to an expression is taken out here (WEARS). For a new movement
that has a face, say the expression at once, as `arms.py` does: doc["expressions"] = {"broad_smile": track(...)}.
"""
import json
import os

import numpy as np

from motion import load, numbers, save, track

GROUP = "Face"
ALWAYS = {"idle": "at_ease"}  # movements that wear an expression from the first frame to the last
WEARS = {"delight": "happy", "drop": "happy", "flirt": "lopsided_smile", "shy": "shy_smile", "point": "faint_smile"}


def expressions(folder):
    """{name: {value: amount}}, as open_expressions in the app's KitExpressions.js."""
    with open(os.path.join(folder, "expressions.json"), encoding="utf-8") as f:
        given = json.load(f)["expressions"]

    def make(name):
        out = {}
        for other, much in given[name].get("from", {}).items():
            sides = much if isinstance(much, dict) else {"left": much, "right": much}
            for value, amount in make(other).items():
                share = sides["left"] if value.endswith("Left") else sides["right"] if value.endswith("Right") else sum(sides.values()) / 2
                out[value] = out.get(value, 0) + amount * share * (1 - out.get(value, 0))
        return {n: v for n, v in {**out, **given[name].get("values", {})}.items() if v > 0}

    return {name: make(name) for name in given}


def put_on(doc, name, shapes):
    """Takes the shapes of an expression out of a movement that still has them itself, and says instead how much of it is worn."""
    rows = {n: numbers(doc["values"][n], 1)[:, 0] * 3.2767 for n in shapes if n in doc["values"]}
    if not rows:
        return False
    worn = rows["mouthSmileLeft"] / rows["mouthSmileLeft"].max()
    for n, row in rows.items():
        if np.abs(row - worn * row.max()).max() > 0.002:
            raise ValueError(f"{doc['name']}: {n} goes its own way; take it out of {name}")
        del doc["values"][n]
    doc["expressions"] = {**doc.get("expressions", {}), name: track(worn)}
    return True


def write(folder):
    """Changes those of WEARS that need it; makes none of its own."""
    known = expressions(folder)
    for name, worn in WEARS.items():
        doc = load(folder, name)
        if put_on(doc, worn, known[worn]):
            save(folder, doc)
    for name, worn in ALWAYS.items():
        doc = load(folder, name)
        doc["expressions"] = {worn: track([1] * doc["frames"])}
        save(folder, doc)
    return []
