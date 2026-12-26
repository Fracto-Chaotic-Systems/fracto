"""Changes what shows under the skin of a finished kit, in seconds instead of a rebuild.

    python refit_skin.py <kit folder> <shape_fields.py the kit was built with> [scale]

The earlier file comes from git, together with the anatomy.py and anatomy.json of the same
commit, all three in one folder of their own. Only `relief`, `bone_shade` and `shown`
may differ between the two: the clothes are fitted to the body without these forms, so
nothing else depends on them. Where a new form needs finer skin, the faces are split and all
that belongs to them goes along, just as the builder does it. `clavicle_zone`, `spine_zone`
and everything else need the kit to be built anew. Needs numpy, not Blender.
"""
import gzip
import importlib.util
import json
import os
import sys

import numpy as np

import anatomy

TYPES = {"f32": np.float32, "i16": np.int16, "u16": np.uint16, "u8": np.uint8, "u32": np.uint32}
NEAR = 2e-5
LOBES = (1.2, 2.2)  # as LOBE_CUTS in build_character.py


def module(path, name):
    """A shape_fields.py, with the anatomy.py and anatomy.json beside it if there are any."""
    own = os.path.join(os.path.dirname(os.path.abspath(path)), "anatomy.py")
    now = sys.modules["anatomy"]
    if os.path.exists(own):
        spec = importlib.util.spec_from_file_location(name + "_anatomy", own)
        sys.modules["anatomy"] = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sys.modules["anatomy"])
    try:
        spec = importlib.util.spec_from_file_location(name, path)
        out = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(out)
    finally:
        sys.modules["anatomy"] = now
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


def read(folder):
    with open(os.path.join(folder, "kit.json"), encoding="utf-8") as f:
        doc = json.load(f)
    with open(os.path.join(folder, "kit.bin"), "rb") as f:
        return unpack(doc, gzip.decompress(f.read()))


def save(folder, kit):
    data = bytearray()
    out = pack(kit, data)
    with open(os.path.join(folder, "kit.bin"), "wb") as f:
        f.write(gzip.compress(bytes(data), 9, mtime=0))
    with open(os.path.join(folder, "kit.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, separators=(",", ":"))


def full(change, count, size=3):
    """A sparse change as one row per vertex."""
    out = np.zeros((count, size))
    if change:
        out[change["i"][0] if "i" in change else slice(None)] = numbers(change["d"]).reshape(-1, size)
    return out


def sparse(d, near=NEAR):
    on = np.nonzero(np.abs(d).max(1) > near)[0]
    if not len(on):
        return None
    top = float(f"{np.abs(d[on]).max() / 32767:.7g}")
    step = lambda a: (np.round(a / top).astype(np.int16).reshape(-1), top)
    return {"d": step(d)} if len(on) > 0.7 * len(d) else {"i": (on.astype(np.uint16), None), "d": step(d[on])}


def carried(change, n, carry):
    """A change on the finer skin, in the steps it was kept in: what was there stays to the last digit
    (hair roots are dealt out by sums over the skin, which feel any rounding)."""
    top = change["d"][1]
    a = np.round(carry(full(change, n)) / top)
    if np.abs(a).max() > 32767:
        return sparse(a * top, 1e-8)
    on = np.nonzero(np.abs(a).max(1) > 0)[0]
    step = lambda x: (x.astype(np.int16).reshape(-1), top)
    return {"i": (on.astype(np.uint16), None), "d": step(a[on])} if "i" in change else {"d": step(a)}


def polygons(part):
    """The faces before they were cut into fans of triangles, on the shared vertices."""
    src, uv = part["source"][0].astype(int), part["uv"][0].reshape(-1, 2)
    rows = []
    for a, b, c in part["index"][0].reshape(-1, 3).tolist():
        if rows and rows[-1][0] == a and rows[-1][-1] == b:
            rows[-1].append(c)
        else:
            rows.append([a, b, c])
    return [[int(src[i]) for i in r] for r in rows], [[tuple(map(float, uv[i])) for i in r] for r in rows]


def set_faces(part, F, UV):
    seen, src, uvs, tri = {}, [], [], []
    for f, q in zip(F, UV):
        row = []
        for i, u in zip(f, q):
            key = (i, round(u[0], 5), round(u[1], 5))
            if key not in seen:
                seen[key] = len(src)
                src.append(i), uvs.append(u)
            row.append(seen[key])
        tri += [[row[0], row[j], row[j + 1]] for j in range(1, len(row) - 1)]
    assert len(src) < 65536
    part["source"], part["uv"] = (np.array(src, np.uint16), None), (np.array(uvs, np.float32).reshape(-1), None)
    part["index"] = (np.array(tri, np.uint16).reshape(-1), None)


def refine(kit, T, carry):
    """Everything per vertex of the body, for the finer skin."""
    body, n = kit["parts"]["body"], len(T)
    for k, (a, by) in list(body["masks"].items()):
        fine = carry(a.reshape(n, -1).astype(float))
        body["masks"][k] = (np.clip(np.round(fine), 0, 255).astype(np.uint8).reshape(-1), by)
    joints, w = body["joints"][0].reshape(n, 4).astype(int), body["weights"][0].reshape(n, 4) / 255
    W = np.zeros((n, len(kit["skeleton"])))
    np.add.at(W, (np.arange(n)[:, None], joints), w)
    W = carry(W)
    top = np.argsort(-W, 1, kind="stable")[:, :4]
    w = np.take_along_axis(W, top, 1)
    q = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
    q[:, 0] += 255 - q.sum(1)
    body["joints"], body["weights"] = (top.astype(np.uint8).reshape(-1), None), (q.astype(np.uint8).reshape(-1), None)
    for m, change in body["morphs"].items():
        body["morphs"][m] = sparse(carry(full(change, n)))
    for samples in kit["changes"].values():
        for s in samples:
            assert "body" not in s.get("uv", {})
            if "gain" in s:
                s["gain"] = sparse(carry(full(s["gain"], n, 1)), 0.02)


def refit(folder, old, new, scale=None):
    kit = read(folder)
    scale = kit.setdefault("scale", scale)
    assert scale, "this kit does not say its scale: give it"
    body = kit["parts"]["body"]
    T = numbers(body["template"]).reshape(-1, 3)
    count = len(T)
    assert all((getattr(old, z)(T) == getattr(new, z)(T)).all() for z in ("spine_zone", "clavicle_zone")), "other faces: build the kit anew"
    g0 = {**kit["constants"], **{g["name"]: g["value"] for g in kit["genes"]}}
    # 1. the skin without what shows under it
    was = old.relief(T, g0) * scale
    P = numbers(body["position"]).reshape(-1, 3) - was
    bare, dealt = {}, {}
    for gene, samples in kit["changes"].items():
        for i, s in enumerate(samples):
            before = full(s["parts"].get("body"), count)
            dealt[gene, i] = full(s.get("ground"), count) + before
            bare[gene, i] = before - (old.relief(T, {**g0, gene: s["value"]}) * scale - was)
    shade, by = body["masks"]["open"]
    body["masks"]["open"] = (np.clip(shade / old.bone_shade(T), 0, 255), by)
    # the hair keeps the ground it was dealt out on (KitHair.js): what it differs by from the skin
    ground = full(body.get("ground"), count) + was
    # 2. finer faces where the new forms need them
    F, UV = polygons(body)
    F, UV, carry = anatomy.refine(T, F, UV, new.shown())
    T2 = carry(T)
    if len(T2) > count:
        refine(kit, T, carry)
        set_faces(body, F, UV)
        body["template"] = (np.round(T2 * 10000).astype(np.int16).reshape(-1), body["template"][1])
        body["count"] = len(T2)
    # 3. the new forms
    now = new.relief(T2, g0) * scale
    body["position"] = ((carry(P) + now).astype(np.float32).reshape(-1), None)
    roots = numbers(body["masks"]["roots"]) > 0
    ground = sparse((carry(ground) - now) * roots[:, None], 1e-8)
    body.pop("ground", None)
    if ground:
        body["ground"] = ground
    shade = body["masks"]["open"][0]
    shade = carry(shade.astype(float)) if len(shade) == count else shade.astype(float)
    body["masks"]["open"] = (np.clip(np.round(shade * new.bone_shade(T2)), 0, 255).astype(np.uint8), by)
    for gene, samples in kit["changes"].items():
        for i, s in enumerate(samples):
            change = carry(bare[gene, i]) + new.relief(T2, {**g0, gene: s["value"]}) * scale - now
            d = sparse(change, 5e-5)
            s.pop("ground", None)
            if g := sparse((carry(dealt[gene, i]) - full(d, len(T2))) * roots[:, None], 1e-8):
                s["ground"] = g
            s["parts"] = {n: d if n == "body" else x for n, x in s["parts"].items() if n != "body" or d}
            if d and "body" not in s["parts"]:
                s["parts"]["body"] = d
    save(folder, kit)
    print("body:", count, "->", len(T2), "vertices, the forms stand out up to", round(float(np.linalg.norm(now, axis=1).max()) * 1000, 1), "mm")


def finer_lobes(folder, rounds=LOBES):
    """Splits the faces of the earlobes, so that the app can round them (KitEars.js). `rounds`: how
    far down the chain of lobe joints (0 to 4) each round begins. Run it once on a kit."""
    kit = read(folder)
    body = kit["parts"]["body"]
    names = [j["name"] for j in kit["skeleton"]]
    chain = {names.index(f"ear_lobe_0{i}_{side}"): i for i in range(1, 5) for side in "lr"}
    for start in rounds:
        n = body["count"]
        T = numbers(body["template"]).reshape(-1, 3)
        joints, w = body["joints"][0].reshape(n, 4), body["weights"][0].reshape(n, 4) / 255
        down = (np.vectorize(lambda j: chain.get(int(j), 0))(joints) * w).sum(1)
        F, UV = polygons(body)
        F, UV, carry = anatomy.subdivide(F, UV, lambda f: min(down[i] for i in f) > start, n)
        refine(kit, T, carry)
        for name in ("position", "ground"):
            if name == "position":
                body[name] = (carry(numbers(body[name]).reshape(-1, 3)).astype(np.float32).reshape(-1), None)
            elif name in body:
                body[name] = carried(body[name], n, carry)
        for samples in kit["changes"].values():
            for s in samples:
                if "body" in s["parts"]:
                    s["parts"]["body"] = carried(s["parts"]["body"], n, carry)
                if s.get("ground"):
                    s["ground"] = carried(s["ground"], n, carry)
        set_faces(body, F, UV)
        template = carry(T)
        body["template"] = (np.round(template / body["template"][1]).astype(np.int16).reshape(-1), body["template"][1])
        body["count"] = len(template)
        print("body:", n, "->", body["count"], "vertices")
    save(folder, kit)


if __name__ == "__main__":
    if sys.argv[2] == "--lobes":
        finer_lobes(sys.argv[1])
        sys.exit()
    here = os.path.dirname(os.path.abspath(__file__))
    refit(sys.argv[1], module(sys.argv[2], "old_fields"), module(os.path.join(here, "shape_fields.py"), "new_fields"),
          float(sys.argv[3]) if len(sys.argv) > 3 else None)
