"""Writes the movements of a species, one small file each (fracto-movement/1).

    import character_moves as cm
    cm.write_all(archetype_path, out_folder, textures_folder)          # every clip
    cm.write_all(..., only=("attend",))                                # one of them

They are made on the kit's reference body. What must fit the individual (straight
wrists, fingertips that meet) is given as `rules`, which the game works out for
each character. To add a movement: a function in controls.py (or an entry in
gestures.json), a line in session.clips, and its rules here if it needs any.
"""
import base64
import json
import os

import bpy
import numpy as np
from mathutils import Vector

import archetype_core as core
import build_character as bc
import character_kit as ck
import controls
import export_character as ex
import gait
import gaze
import session
import swatch

FOLLOW = {"rule": "hands_follow_arms"}
# frames counted from 0: hands begin to join, are joined, still joined, apart
RULES = {"attend": [{"rule": "hands_meet", "frames": [2, 58, 104, 132]}, FOLLOW]}


def pack(a, scale):
    return base64.b64encode(np.round(np.asarray(a) * scale).astype("<i2").tobytes()).decode()


def space(rig, pose, name):
    """Turns a shift of a joint, as it is written, into the character's space."""
    b = rig.data.bones[name]
    return (pose[b.parent.name] @ b.parent.matrix_local.inverted() @ b.matrix_local).to_3x3()


def ankle_height(rig, pose, side):
    """Above the root, as the game has it: from the hips down by turns alone. The rig's legs
    also stretch a little, which a movement does not carry."""
    chain = ("pelvis", f"thigh_{side}", f"calf_{side}", f"foot_{side}")
    at = pose["pelvis"].translation - pose["Root"].translation
    for above, below in zip(chain, chain[1:]):
        a, b = rig.data.bones[above], rig.data.bones[below]
        turned = pose[above].to_quaternion() @ a.matrix_local.to_quaternion().inverted()
        at = at + turned @ (b.head_local - a.head_local)
    return at.z


def movement(rig, ctl, action, face, name, frames, gestures):
    """One baked clip as turns of joints from rest and values of sliders."""
    ctl.animation_data_create().action = None
    controls.rest(ctl)
    ctl.animation_data.action = action
    rig.animation_data_create().action = face
    names, sl = [b.name for b in rig.data.bones], controls.slider_names(rig)
    turns, places, values = {n: [] for n in names}, {n: [] for n in names}, {n: [] for n in sl}
    ankles, up = [], []
    for f in range(frames[0], frames[1] + 1):
        bpy.context.scene.frame_set(f)
        pose = {n: rig.pose.bones[n].matrix.copy() for n in names}
        for n in names:
            b = rig.data.bones[n]
            kw = dict(parent_matrix=pose[b.parent.name], parent_matrix_local=b.parent.matrix_local) if b.parent else {}
            loc, q, _ = b.convert_local_to_pose(pose[n], b.matrix_local, invert=True, **kw).decompose()
            if turns[n] and np.dot(turns[n][-1], (q.x, q.y, q.z, q.w)) < 0:
                q.negate()
            turns[n].append((q.x, q.y, q.z, q.w))
            places[n].append(tuple(loc))
        ankles.append(min(ankle_height(rig, pose, x) for x in "lr"))
        up.append(space(rig, pose, "pelvis").inverted() @ Vector((0, 0, 1)))
        for n in sl:
            values[n].append(rig[n])
    # without the rig's stretch, bent knees let the feet sink a little into the floor: the hips lift them
    for i, ankle in enumerate(ankles):
        sunk = max(0.0, ankles[-1] - ankle)
        places["pelvis"][i] = tuple(Vector(places["pelvis"][i]) + sunk * up[i])
    doc = {"schema": "fracto-movement/1", "name": name, "fps": 30, "frames": frames[1] - frames[0] + 1}
    if name in gestures:
        a, b = gestures[name]["frames"]["in"], gestures[name]["frames"]["hold"]
        doc["hold"] = [a, a + b]
        doc["meaning"] = gestures[name].get("meaning") or gestures[name].get("when")
    doc["rules"] = RULES.get(name, [FOLLOW])
    doc["turns"], doc["places"], doc["values"] = {}, {}, {}
    for n in names:
        q = np.array(turns[n])
        if np.abs(q[:, :3]).max() > 8e-4:  # under a tenth of a degree is rest
            still = np.abs(q - q[0]).max() < 3e-4
            doc["turns"][n] = pack(q[:1] if still else q, 32767)
        p = np.array(places[n])
        if np.abs(p).max() > 2e-5 and (n in ("Root", "pelvis") or n.startswith(("tunic_", "ear_lobe_"))):
            top = np.abs(p).max() / 32767
            still = np.abs(p - p[0]).max() < 2e-5
            doc["places"][n] = {"data": pack(p[:1] if still else p, 1 / top), "scale": top}
    for n in sl:
        v = np.array(values[n])
        if v.max() > 1e-3:
            doc["values"][n] = pack(v, 10000)
    return doc


def write_all(archetype, out, textures, only=None):
    arch = core.load_archetype(archetype)
    # no hair is needed to make a movement
    g = dict(ck.reference(arch), **{"hair.bald": 1})
    rig = bc.build(arch, 1, 0, overrides=g, textures=textures, name="kit_mover", controls=True)[0]
    ctl = bpy.data.objects["kit_mover_controls"]
    bpy.context.scene.render.fps = 30
    os.makedirs(out, exist_ok=True)
    listed = []
    for action, face, name, frames in session.clips(ctl, rig):
        listed.append(name)
        if only and name not in only:
            continue
        doc = movement(rig, ctl, action, face, name, frames, arch["gestures"])
        if "swatches" in arch:
            swatch.into_movement(doc, arch["swatches"])
        with open(os.path.join(out, name + ".json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(doc, f, separators=(",", ":"))
    listed += gaze.write(out)  # the eyes alone, for tests; they stand as idle does
    listed += gait.write(out)  # walk and run
    index, doc = os.path.join(out, "index.json"), {}
    if os.path.exists(index):  # how they are sorted (`groups`) is done by hand, and stays
        with open(index, encoding="utf-8") as f:
            doc = json.load(f)
    doc.update(schema="fracto-movements/1", movements=listed)
    with open(index, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=1)
    c = rig.users_collection[0]
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(c)
    return {n: os.path.getsize(os.path.join(out, n + ".json")) for n in listed if os.path.exists(os.path.join(out, n + ".json"))}
