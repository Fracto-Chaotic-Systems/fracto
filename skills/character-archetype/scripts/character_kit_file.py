"""Writes a character kit: kit.json, kit.bin (gzip) beside its textures.

All numbers are in Blender's axes and metres (x left, -y front, z up). Every block
of numbers is listed in kit.json under "blocks" as [byte offset, count, type], where
an "i16" block is multiplied by its "scale". Changes are sparse where that is smaller.
"""
import gzip
import json
import os

import numpy as np

import archetype_core as core
import brows
import hairdo as hd
import lashes
import swatch
from export_character import PARTS

TYPES = {"f32": np.float32, "i16": np.int16, "u16": np.uint16, "u8": np.uint8, "u32": np.uint32}


class Blocks:
    def __init__(self):
        self.data, self.size = [], 0

    def add(self, a, kind, scale=None):
        a = np.ascontiguousarray(a, TYPES[kind]).reshape(-1)
        raw = a.tobytes()
        raw += b"\0" * (-len(raw) % 4)
        out = [self.size, int(a.size), kind]
        if scale is not None:
            out.append(float(f"{scale:.7g}"))
        self.data.append(raw)
        self.size += len(raw)
        return out

    def small(self, a, near):
        """A change per vertex: only the vertices it reaches, in 16-bit steps."""
        a = np.asarray(a, float)
        flat = a.reshape(len(a), -1)
        on = np.nonzero(np.abs(flat).max(1) > near)[0]
        if not len(on):
            return None
        top = np.abs(flat[on]).max() / 32767
        if len(on) > 0.7 * len(a):
            return {"d": self.add(np.round(flat / top), "i16", top)}
        return {"i": self.add(on, "u16"), "d": self.add(np.round(flat[on] / top), "i16", top)}


def quaternion(m):
    from mathutils import Matrix
    q = Matrix([list(r[:3]) for r in m[:3]]).to_quaternion()
    return [round(x, 7) for x in (q.x, q.y, q.z, q.w)]


def label(gene):
    name = gene[2:].rstrip("0123456789") if gene.startswith("t:") else gene
    for a in ".-_":
        name = name.replace(a, " ")
    return name


def write(kit):
    import character_kit as ck
    arch, B, ref = kit.arch, Blocks(), kit.ref
    joints = list(ref["joints"])
    index = {n: i for i, n in enumerate(joints)}
    parts = {}
    for name, p in kit.parts.items():
        n = len(p["v"])
        e = parts[name] = {"material": ck.WEARS.get(name, "strands"), "colours": ck.COLOURS.get(name), "count": n, "position": B.add(p["v"], "f32")}
        uv = p.get("uv")
        seen, src, uvs, tri, loops, loop = {}, [], [], [], [], 0
        for f in p["faces"]:
            row = []
            for i in f:
                key = (i, round(uv[loop][0], 5), round(uv[loop][1], 5)) if uv is not None else (i,)
                if key not in seen:
                    seen[key] = len(src)
                    src.append(i), loops.append(loop)
                    if uv is not None:
                        uvs.append(uv[loop])
                row.append(seen[key])
                loop += 1
            tri += [[row[0], row[j], row[j + 1]] for j in range(1, len(row) - 1)]
        p["loops"] = loops
        e["source"], e["index"] = B.add(src, "u16"), B.add(tri, "u16" if len(src) < 65536 else "u32")
        if uv is not None:
            e["uv"] = B.add(uvs, "f32")
        if "root" in p:  # strands: skin, colour and movement come from the body
            e["root"], e["strand"] = B.add(p["root"], "u16"), p["strand"]
        else:
            W = np.stack([p["weights"].get(j, np.zeros(n)) for j in joints], 1)
            top = np.argsort(-W, 1)[:, :4]
            w = np.take_along_axis(W, top, 1)
            w = w / np.maximum(w.sum(1, keepdims=True), 1e-9)
            q = np.round(w * 255).astype(int)
            q[:, 0] += 255 - q.sum(1)
            e["joints"], e["weights"] = B.add(top, "u8"), B.add(q, "u8")
        e["masks"] = {m: (B.add(np.clip(np.round(v * 127), 0, 255), "u8", 1 / 127) if v.ndim == 1 else B.add(np.clip(np.round(v * 127), 0, 255), "u8", 1 / 127))
                      for m, v in p["masks"].items()}
        if "template" in p:
            e["template"] = B.add(np.round(p["template"] * 10000), "i16", 1e-4)
        if "morphs" in p:
            e["morphs"] = {}
            for m, d in zip(ck.bc.ARKIT, p["morphs"]):
                x = B.small(d, 2e-5)
                if x:
                    e["morphs"][m] = x
        if "alert" in p:
            e["morphs"] = {"hairAlert": B.small(p["alert"], 2e-5)}
    changes = {}
    for s in kit.samples:
        c = {"value": s["value"], "parts": {}}
        for n, d in s["delta"].items():
            x = B.small(d, ck.NEAR)
            if x:
                c["parts"][n] = x
        x = B.small(s["gain"][:, None], 0.02)
        if x:
            c["gain"] = x
        for n, d in s["uv"].items():
            x = B.small(d[kit.parts[n]["loops"]], 1e-5)
            if x:
                c.setdefault("uv", {})[n] = x
        x = B.small(s["joints"], ck.NEAR)
        if x:
            c["joints"] = x
        if len(c) > 2 or c["parts"]:
            changes.setdefault(s["gene"], []).append(c)
    genes = []
    for n, spec in arch["genes"].items():
        if n == "hair.bald":
            continue
        g = {"name": n, "label": arch.get("labels", {}).get(n) or label(n), "value": kit.g0[n] if n != "bodyhair" else ck.reference(arch)[n]}
        g["group"] = next((t for t, starts in ck.GROUPS if any(n == x or (n.startswith(x) and x[-1] in ".:") or (":" in x and n.startswith(x)) for x in starts)), "other")
        if isinstance(spec, dict) and "choices" in spec:
            g["choices"] = spec["choices"]
        elif isinstance(spec, dict) and "deal" in spec:
            g["choices"] = sorted(arch[spec["deal"]])
        elif isinstance(spec, dict):
            g["range"] = [round(x, 5) for x in ck.reach(spec)]
        else:
            continue  # a constant of the species
        genes.append(g)
    J = ref["joints"]
    doc = {
        "schema": "fracto-character-kit/1", "species": arch["name"], "character": arch.get("character"), "axes": "blender",
        "constants": {n: v for n, v in arch["genes"].items() if not isinstance(v, dict)},
        "genes": genes, "groups": [t for t, _ in ck.GROUPS] + ["other"], "pattern_hue": arch["pattern_hue"], "years": ck.YEARS,
        "height": {"gene": "stature", "part": "body"}, "scale": float(kit.k),
        "materials": ck.MATERIALS, "parts": parts,
        "lash_lines": lashes.lines(np.asarray(kit.parts["body"]["v"], float), kit.parts["body"]["faces"], {s: J["eye_" + s][:3, 3] for s in "lr"}),
        "skeleton": [{"name": j, "parent": index.get(ref["parents"][j], -1), "head": [round(float(x), 6) for x in J[j][:3, 3]],
                      "rest": quaternion(J[j]), "tail": [round(float(x), 6) for x in ref["tails"][j]]} for j in joints],
        "changes": changes, "brow_lines": brows.lines(np.asarray(kit.parts["body"]["template"], float)), "strands": {"bodyhair": {"count": "bodyhair", "all": 1.0}},
        "hair": {"styles": arch["inventory"], "states": hd.STATES, "defaults": hd.DEFAULT,
                 **({"swatches": swatch.for_kit(arch["swatches"])} if "swatches" in arch else {})},
    }
    raw = gzip.compress(b"".join(B.data), 9, mtime=0)
    with open(os.path.join(kit.out, "kit.bin"), "wb") as f:
        f.write(raw)
    with open(os.path.join(kit.out, "kit.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, separators=(",", ":"))
    parts = [{"part": p, "origin": "third-party", "creator_name": who, "license_name": "CC0", "source_url": "https://static.makehumancommunity.org/assets/assetpacks.html"}
             for p, who in PARTS]
    note = (f"The shared kit of the species {arch['name']}: built by skills/character-archetype (character_kit.py) from its archetype. Fracto-made: species proportions, "
            "the genes and what they change, tunic, capri pants, sash, hair rules, cloth and skin-relief textures, colour layers, added bones. MakeHuman parts are listed below.")
    with open(os.path.join(kit.out, "fracto-provenance.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"schema": "fracto-provenance/1", "origin": "mixed", "creator_name": "Fracto", "license_name": None, "notes": note,
                   "parts": parts + [{"part": "everything else named in the notes", "origin": "fracto-original"}]}, f, indent=2)
    kit.sizes = dict(raw=B.size, gz=len(raw), json=os.path.getsize(os.path.join(kit.out, "kit.json")))
    return kit.sizes
