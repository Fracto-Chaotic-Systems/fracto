"""Moves the bones under the skin of a finished kit, in seconds instead of a rebuild.

    python refit_skin.py <kit folder> <shape_fields.py the kit was built with> [scale]

Give the earlier file from git (`git show <commit>:.../shape_fields.py > old.py`). Only what
`relief` and `bone_shade` say may differ between the two: the clothes are fitted to the body
without its bones, so nothing else depends on them. `clavicle_zone` and `spine_zone`, which
decide the faces, and everything else need the kit to be built anew. Needs numpy, not Blender.
"""
import gzip
import importlib.util
import json
import os
import sys

import numpy as np

TYPES = {"f32": np.float32, "i16": np.int16, "u16": np.uint16, "u8": np.uint8, "u32": np.uint32}
NEAR = 2e-5


def module(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    out = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(out)
    return out


def is_block(x):
    return isinstance(x, list) and len(x) in (3, 4) and isinstance(x[2], str) and x[2] in TYPES


def unpack(x, raw):
    """The document with its number blocks in place, each as (array, scale)."""
    if is_block(x):
        return np.frombuffer(raw, TYPES[x[2]], x[1], x[0]), (x[3] if len(x) > 3 else None)
    if isinstance(x, dict):
        return {k: unpack(v, raw) for k, v in x.items()}
    return [unpack(v, raw) for v in x] if isinstance(x, list) else x


def pack(x, data):
    """The document with its numbers written to `data` (a bytearray) as blocks."""
    if isinstance(x, tuple):
        a, scale = x
        at, raw = len(data), a.tobytes()
        data += raw + b"\0" * (-len(raw) % 4)
        kind = next(k for k, t in TYPES.items() if a.dtype == t)
        return [at, int(a.size), kind] + ([] if scale is None else [scale])
    if isinstance(x, dict):
        return {k: pack(v, data) for k, v in x.items()}
    return [pack(v, data) for v in x] if isinstance(x, list) else x


def numbers(block):
    a, scale = block
    return a.astype(float) * (scale or 1)


def refit(folder, old, new, scale=None):
    with open(os.path.join(folder, "kit.json")) as f:
        doc = json.load(f)
    with open(os.path.join(folder, "kit.bin"), "rb") as f:
        kit = unpack(doc, gzip.decompress(f.read()))
    scale = doc.setdefault("scale", scale)
    assert scale, "this kit does not say its scale: give it"
    kit["scale"] = scale
    body = kit["parts"]["body"]
    T = numbers(body["template"]).reshape(-1, 3)
    assert all((getattr(old, z)(T) == getattr(new, z)(T)).all() for z in ("spine_zone", "clavicle_zone")), "other faces: build the kit anew"
    g0 = {**kit["constants"], **{g["name"]: g["value"] for g in kit["genes"]}}
    moved = lambda g: (new.relief(T, g) - old.relief(T, g)) * scale
    base = moved(g0)
    body["position"] = ((numbers(body["position"]).reshape(-1, 3) + base).astype(np.float32).reshape(-1), None)
    shade, by = body["masks"]["open"]
    body["masks"]["open"] = (np.clip(np.round(shade * new.bone_shade(T) / old.bone_shade(T)), 0, 255).astype(np.uint8), by)
    for gene, samples in kit["changes"].items():
        for s in samples:
            more = moved({**g0, gene: s["value"]}) - base
            if np.abs(more).max() < 1e-7:
                continue
            d = np.zeros((len(T), 3))
            was = s["parts"].get("body")
            if was:
                d[was["i"][0] if "i" in was else slice(None)] = numbers(was["d"]).reshape(-1, 3)
            d += more
            on = np.nonzero(np.abs(d).max(1) > NEAR)[0]
            top = float(f"{np.abs(d).max() / 32767:.7g}")
            step = lambda a: (np.round(a / top).astype(np.int16).reshape(-1), top)
            s["parts"]["body"] = {"d": step(d)} if len(on) > 0.7 * len(d) else {"i": (on.astype(np.uint16), None), "d": step(d[on])}
            print("gene", gene, s["value"], "adjusted")
    data = bytearray()
    out = pack(kit, data)
    with open(os.path.join(folder, "kit.bin"), "wb") as f:
        f.write(gzip.compress(bytes(data), 9, mtime=0))
    with open(os.path.join(folder, "kit.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print("moved by up to", round(float(np.linalg.norm(base, axis=1).max()) * 1000, 2), "mm")


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    refit(sys.argv[1], module(sys.argv[2], "old_fields"), module(os.path.join(here, "shape_fields.py"), "new_fields"),
          float(sys.argv[3]) if len(sys.argv) > 3 else None)
