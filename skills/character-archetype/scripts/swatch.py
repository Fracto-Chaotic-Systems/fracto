"""The swatch of a docent's hair, as far as it needs no Blender.

    python swatch.py <archetype.json> <populations/docent>

Writes what the inventory says into the kit (placements, colour, its genes) and into the
shared movements (how the swatch moves and shines). Everything else in those files
stays as it is, so this can be run again after any change to the inventory. Building
the kit or the movements anew does the same by itself.
"""
import base64
import json
import os
import struct
import sys


def curve(keys, frames):
    """One value per frame from [frame, value] keys, eased; a third item "even" goes straight."""
    out = []
    for f in range(frames):
        if f <= keys[0][0]:
            out.append(keys[0][1])
            continue
        for a, b in zip(keys, keys[1:]):
            if f <= b[0]:
                t = (f - a[0]) / (b[0] - a[0])
                if len(b) < 3:
                    t = t * t * (3 - 2 * t)
                out.append(a[1] + (b[1] - a[1]) * t)
                break
        else:
            out.append(keys[-1][1])
    return out


def pack(values):
    return base64.b64encode(struct.pack(f"<{len(values)}h", *(round(v * 10000) for v in values))).decode()


def into_movement(doc, inventory):
    """Replaces whatever the movement says about the swatch."""
    doc["values"] = {n: v for n, v in doc["values"].items() if not n.startswith("swatch")}
    for name, keys in inventory["movements"].get(doc["name"], {}).items():
        doc["values"][name] = pack(curve(keys, doc["frames"]))
    return doc


def for_kit(inventory):
    return {"colour": inventory["colour"], "placements": inventory["placements"]}


def rewrite(path, change):
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    change(doc)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))


def into_kit(doc, arch):
    """The placements, the colour, and the genes named hair.swatch..."""
    doc["hair"]["swatches"] = for_kit(arch["swatches"])
    genes = [g for g in doc["genes"] if not g["name"].startswith("hair.swatch")]
    last = max(i for i, g in enumerate(genes) if g["name"].startswith("hair."))
    new = []
    for name, spec in arch["genes"].items():
        if not name.startswith("hair.swatch"):
            continue
        g = {"name": name, "label": arch.get("labels", {}).get(name) or name.replace(".", " ").replace("_", " "), "group": "hair"}
        if "deal" in spec:
            g["choices"] = sorted(arch[spec["deal"]])
            g["value"] = g["choices"][0]
        else:
            d = spec.get("world", 0) + spec.get("even", 0) + spec.get("individual", 0)
            g["value"] = spec["base"]
            g["range"] = [round(max(spec.get("min", -1e9), spec["base"] - d), 5), round(min(spec.get("max", 1e9), spec["base"] + d), 5)]
        new.append(g)
    doc["genes"] = genes[: last + 1] + new + genes[last + 1:]


if __name__ == "__main__":
    import archetype_core as core

    arch = core.load_archetype(sys.argv[1])
    rewrite(os.path.join(sys.argv[2], "kit", "kit.json"), lambda doc: into_kit(doc, arch))
    folder = os.path.join(sys.argv[2], "movements")
    with open(os.path.join(folder, "index.json"), encoding="utf-8") as f:
        listed = json.load(f)["movements"]
    for name in listed:
        rewrite(os.path.join(folder, name + ".json"), lambda doc: into_movement(doc, arch["swatches"]))
    print("swatch written into the kit and", len(listed), "movements")
