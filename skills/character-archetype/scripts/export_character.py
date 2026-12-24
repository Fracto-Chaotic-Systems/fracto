"""Export a built character to GLB for the game, and check what was written.

Bakes control-rig actions onto the game skeleton, exports skeleton, meshes,
the 52 ARKit morphs and the clips, writes the provenance declaration (ADR-0012)
and the genome beside the file, then reads the file back as a test.
"""
import array
import contextlib
import json
import os
import shutil
import struct

import bpy
from mathutils import Matrix

import controls


def bake(rig, ctl, action, face, name, frames, always=()):
    """Record the constrained skeleton (and expression sliders) into one action."""
    ctl.animation_data_create().action = None
    controls.rest(ctl)  # controls this clip does not key must not keep the last clip's pose
    ctl.animation_data.action = action
    rig.animation_data_create().action = face
    sc = bpy.context.scene
    curves = controls.slider_names(rig)
    order = [b.name for b in rig.data.bones]  # parents come first
    rows = []
    for f in range(frames[0], frames[1] + 1):
        sc.frame_set(f)
        pose = {n: rig.pose.bones[n].matrix.copy() for n in order}
        basis = {}
        for n in order:
            b = rig.data.bones[n]
            kw = dict(parent_matrix=pose[b.parent.name], parent_matrix_local=b.parent.matrix_local) if b.parent else {}
            basis[n] = b.convert_local_to_pose(pose[n], b.matrix_local, invert=True, **kw)
        rows.append((f, basis, {n: rig[n] for n in curves}))
    out = bpy.data.actions.new(name)
    rig.animation_data.action = out
    # sliders another clip uses are keyed here too, at rest: every clip then puts
    # the face back, and the exporter does not drop all clips because one is still
    moving = {n for n in curves if n in always or any(r[2][n] > 1e-4 for r in rows)}
    last = {}
    for f, basis, vals in rows:
        for n, m in basis.items():
            b = rig.pose.bones[n]
            b.rotation_mode = "QUATERNION"
            loc, q, _ = m.decompose()
            if n in last and last[n].dot(q) < 0:
                q.negate()
            last[n] = q
            b.location, b.rotation_quaternion = loc, q
            b.keyframe_insert("rotation_quaternion", frame=f)
            if n in ("Root", "pelvis") or n.startswith(("tunic_", "ear_lobe_")):
                b.keyframe_insert("location", frame=f)
        for n in moving:
            rig[n] = float(vals[n])
            rig.keyframe_insert(f'["{n}"]', frame=f)
    rig.animation_data.action = None
    return out


PARTS = [
    ("base human mesh, body and face targets, garment helper shells, joint markers and skin weights (MakeHuman, via MPFB 2)", "MakeHuman Community"),
    ("ARKit 52 face shapes (functional asset pack faceunits01)", "MakeHuman Community"),
    ("eyes, teeth, tongue and eye textures (MakeHuman system assets)", "MakeHuman Community"),
    ("skin photograph textures (MakeHuman system assets)", "MakeHuman Community"),
]


def provenance(rig):
    return {
        "schema": "fracto-provenance/1", "origin": "mixed", "creator_name": "Fracto", "license_name": None,
        "notes": f"{rig.name}: built by skills/character-archetype from game/characters/docents (archetype.json, hairstyles.json). Fracto-made: species proportions, genome and sampling, tunic, capri pants, sash, all hair, cloth and skin-relief textures, colouring, added bones, controls and animation. MakeHuman parts are listed below.",
        "parts": [{"part": p, "origin": "third-party", "creator_name": c, "license_name": "CC0",
                   "source_url": "https://static.makehumancommunity.org/assets/assetpacks.html"} for p, c in PARTS]
        + [{"part": "everything else named in the notes", "origin": "fracto-original"}],
    }


def export(rig, folder, clips=(), tail=""):
    """clips: [(control action, face action, clip name, (first, last))]."""
    name = rig.name
    ctl = bpy.data.objects.get(name + "_controls")
    out = os.path.join(folder, name)
    os.makedirs(out, exist_ok=True)
    glb = os.path.join(out, name + tail + ".glb")
    sc = bpy.context.scene
    used = set()
    for _, f, _, _ in clips:
        for layer in f.layers if f else ():
            used |= {c.data_path[2:-2] for s in layer.strips for b in s.channelbags for c in b.fcurves if c.data_path.startswith('["')}
    controls.zero(rig)
    baked = [(clip, bake(rig, ctl, a, f, f"{name}_{clip}_baked", fr, used)) for a, f, clip, fr in clips]
    keep = {b.name: [(c, c.mute) for c in b.constraints] for b in rig.pose.bones}
    place = rig.location.copy()
    try:
        for b in rig.pose.bones:
            b.matrix_basis = Matrix()
            for c in b.constraints:
                c.mute = True
        controls.zero(rig)
        rig.location = (0, 0, 0)
        ad = rig.animation_data_create()
        ad.action = None
        for clip, act in baked:
            t = ad.nla_tracks.new()
            t.name = clip
            t.strips.new(clip, int(act.frame_range[0]), act)
            t.mute = True
        sc.frame_set(1)
        bpy.context.view_layer.update()
        bpy.ops.object.select_all(action="DESELECT")
        for o in rig.users_collection[0].objects:
            if o == rig or (o.type == "MESH" and o.parent == rig):
                o.select_set(True)
        bpy.context.view_layer.objects.active = rig
        where = contextlib.nullcontext()
        if not bpy.app.background:  # called from a script with no window of its own
            win = bpy.context.window_manager.windows[0]
            area = next(a for a in win.screen.areas if a.type == "VIEW_3D")
            where = bpy.context.temp_override(window=win, area=area, region=next(r for r in area.regions if r.type == "WINDOW"))
        with where:
            bpy.ops.export_scene.gltf(
                filepath=glb, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
                export_skins=True, export_def_bones=False, export_morph=True, export_morph_normal=False,
                export_animations=bool(baked), export_animation_mode="NLA_TRACKS", export_force_sampling=True,
                export_image_format="JPEG", export_image_quality=88, export_extras=False)
    finally:
        rig.location = place
        for t in list(rig.animation_data.nla_tracks):
            rig.animation_data.nla_tracks.remove(t)
        for _, act in baked:
            bpy.data.actions.remove(act)
        for b in rig.pose.bones:
            for c, m in keep[b.name]:
                c.mute = m
    with open(os.path.join(out, "fracto-provenance.json"), "w", encoding="utf-8") as f:
        json.dump(provenance(rig), f, indent=2)
    with open(os.path.join(out, "genome.json"), "w", encoding="utf-8") as f:
        json.dump(json.loads(rig["genome"]), f, indent=2)
    compact(glb)
    return glb, check(glb)


def compact(path):
    """Rewrite the GLB smaller without needing any extension: bone weights as bytes,
    vertex colours as 16 bits, normals and morph offsets rounded (face 0.015 mm, hair
    0.12 mm) so version control can compress them. Positions, clips and images are untouched."""
    import numpy as np
    with open(path, "rb") as f:
        raw = f.read()
    n = struct.unpack("<I", raw[12:16])[0]
    doc = json.loads(raw[20:20 + n])
    blob = raw[28 + n:]
    acc, views = doc["accessors"], doc["bufferViews"]
    data = [blob[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in views]
    shared = {}
    for a in acc:
        for i in [a.get("bufferView")] + ([a["sparse"][k]["bufferView"] for k in ("indices", "values")] if "sparse" in a else []):
            shared[i] = shared.get(i, 0) + 1
    done = set()

    def floats(i):
        v = views[i]
        return shared[i] == 1 and i not in done and "byteStride" not in v

    def finer(i, unit=65536):
        if i is not None and floats(i):
            done.add(i)
            data[i] = (np.round(np.frombuffer(data[i], "<f4").astype("f8") * unit) / unit + 0.0).astype("<f4").tobytes()

    for m in doc["meshes"]:
        for p in m["primitives"]:
            for key, i in p["attributes"].items():
                a = acc[i]
                v = a.get("bufferView")
                if a["componentType"] != 5126 or v is None or "sparse" in a or not floats(v):
                    continue
                if key == "NORMAL":
                    finer(v, 2048)
                elif key.startswith("WEIGHTS_"):
                    w = np.frombuffer(data[v], "<f4").reshape(-1, 4).astype("f8")
                    q = np.floor(w * 255 / w.sum(1, keepdims=True) + 0.5).astype("i4")
                    q[np.arange(len(q)), q.argmax(1)] += 255 - q.sum(1)  # must add up exactly
                    data[v] = q.astype("u1").tobytes()
                    a.update(componentType=5121, normalized=True)
                elif key.startswith("COLOR_"):
                    c = np.frombuffer(data[v], "<f4").reshape(a["count"], -1)
                    q = np.full((len(c), 4), 65535, "<u2")
                    q[:, :c.shape[1]] = np.round(np.clip(c, 0, 1) * 65535)
                    data[v] = q.tobytes()
                    a.update(componentType=5123, normalized=True, type="VEC4")
                else:
                    continue
                done.add(v)
                a.pop("min", None)
                a.pop("max", None)
            fine = 8192 if m["name"].split(".")[-1].startswith("hair") else 65536
            for t in p.get("targets", []):
                for i in t.values():
                    a = acc[i]
                    if a["componentType"] != 5126:
                        continue
                    finer(a.get("bufferView"), fine)
                    if "sparse" in a:
                        finer(a["sparse"]["values"]["bufferView"], fine)
                    for k in ("min", "max"):
                        if k in a:
                            a[k] = [round(x * fine) / fine for x in a[k]]
    out = bytearray()
    for v, d in zip(views, data):
        v["byteOffset"], v["byteLength"] = len(out), len(d)
        out += d + bytes(-len(d) % 4)
    doc["buffers"][0]["byteLength"] = len(out)
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sIIII", b"glTF", 2, 28 + len(text) + len(out), len(text), 0x4E4F534A) + text)
        f.write(struct.pack("<II", len(out), 0x004E4942) + out)


def check(path):
    """Facts read back from the file itself, and the mistakes made before."""
    with open(path, "rb") as f:
        head = f.read(20)
        doc = json.loads(f.read(struct.unpack("<I", head[12:16])[0]))
        f.read(8)
        start = f.tell()
        starts = {}  # where the root stands on the first frame of each clip
        for a in doc.get("animations", []):
            for c in a["channels"]:
                if c["target"]["path"] == "translation" and doc["nodes"][c["target"]["node"]]["name"] == "Root":
                    data = doc["accessors"][a["samplers"][c["sampler"]]["output"]]
                    view = doc["bufferViews"][data["bufferView"]]
                    f.seek(start + view.get("byteOffset", 0) + data.get("byteOffset", 0))
                    starts[a["name"]] = max(abs(x) for x in struct.unpack("<3f", f.read(12)))
        peaks = {}  # strongest value of every expression and hair movement, per clip
        for a in doc.get("animations", []):
            top = peaks.setdefault(a["name"], {})
            for c in a["channels"]:
                if c["target"]["path"] != "weights":
                    continue
                names = doc["meshes"][doc["nodes"][c["target"]["node"]]["mesh"]]["extras"]["targetNames"]
                data = doc["accessors"][a["samplers"][c["sampler"]]["output"]]
                view = doc["bufferViews"][data["bufferView"]]
                f.seek(start + view.get("byteOffset", 0) + data.get("byteOffset", 0))
                w = array.array("f", f.read(data["count"] * 4))
                for i, n in enumerate(names):
                    p = max(w[i :: len(names)])
                    if p > 0.01:
                        top[n] = round(max(p, top.get(n, 0)), 2)
    acc = doc["accessors"]
    tris = sum(acc[p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"])
    morphs = {n for m in doc["meshes"] for n in m.get("extras", {}).get("targetNames", [])}
    on = [m["name"] for m in doc["meshes"] if any(abs(w) > 1e-6 for w in m.get("weights", []))]
    pos = [acc[p["attributes"]["POSITION"]] for m in doc["meshes"] for p in m["primitives"]]
    out = {
        "mb": round(os.path.getsize(path) / 1e6, 1), "triangles": tris, "draw_calls": sum(len(m["primitives"]) for m in doc["meshes"]),
        "joints": [len(s["joints"]) for s in doc.get("skins", [])], "morphs": len(morphs), "morphs_on": on,
        "height_m": round(max(a["max"][1] for a in pos) - min(a["min"][1] for a in pos), 3),
        "clips": {a["name"]: {"channels": len(a["channels"]), "seconds": round(max(acc[s["input"]]["max"][0] for s in a["samplers"]), 2),
                              "face": sum(c["target"]["path"] == "weights" for c in a["channels"])} for a in doc.get("animations", [])},
        "materials": [m["name"] for m in doc["materials"]], "images": len(doc.get("images", [])),
    }
    out["moves"] = peaks
    # a clip whose face never moves means the sliders were lost on the way out
    flat = [n for n, top in peaks.items() if not top]
    out["flat_clips"] = flat
    out["displaced_clips"] = [n for n, d in starts.items() if d > 0.002]
    out["ok"] = not flat and not out["displaced_clips"] and not on and len(out["joints"]) == 1 and out["morphs"] >= 50
    return out
