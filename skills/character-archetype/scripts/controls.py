"""Animator controls and expression sliders over the game skeleton.

The game skeleton (what is exported) stays plain. A Rigify rig is fitted to the
same joints and given one GAME- helper per game bone: same rest pose as the game
bone, child of the matching control bone. Each game bone copies its helper.
(Armature constraints put straight on the game bones look right at rest but add
their motion to what the bone inherits from its parent, moving everything twice.)
"""
import math

import bpy
from mathutils import Matrix, Vector

from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.rigservice import RigService

SPINE = {"Root": "root", "pelvis": "ORG-spine", "spine_01": "ORG-spine.001", "spine_02": "ORG-spine.002",
         "spine_03": "ORG-spine.003", "neck_01": "ORG-spine.004", "head": "ORG-spine.006"}
SIDE = {"clavicle": "ORG-shoulder", "upperarm": "ORG-upper_arm", "lowerarm": "ORG-forearm", "hand": "ORG-hand",
        "thigh": "ORG-thigh", "calf": "ORG-shin", "foot": "ORG-foot", "ball": "ORG-toe",
        "eye": "ORG-eye", "ear_01": "ORG-ear"}


def mapping():
    out = dict(SPINE)
    for s, S in (("l", "L"), ("r", "R")):
        out.update({f"{a}_{s}": f"{b}.{S}" for a, b in SIDE.items()})
        out[f"lowerarm_twist_01_{s}"] = f"DEF-forearm.{S}.001"
        for f in ("thumb", "index", "middle", "ring", "pinky"):
            for n in "123":
                out[f"{f}_0{n}_{s}"] = f"ORG-{'thumb' if f == 'thumb' else 'f_' + f}.0{n}.{S}"
        for i, t in enumerate(("big", "index", "middle", "ring", "pinky"), 1):
            for n in "12":
                out[f"toe_{t}_0{n}_{s}"] = f"ORG-toe{i}-{n}.{S}"
    return out


# The skirt chains share the thighs' motion, so knees do not cut the cloth.
TUNIC = {"front": (0.1, 0.45, 0.45), "front_l": (0.08, 0.92, 0), "side_l": (0.25, 0.75, 0), "back_l": (0.45, 0.55, 0),
         "back": (0.4, 0.3, 0.3), "back_r": (0.45, 0, 0.55), "side_r": (0.25, 0, 0.75), "front_r": (0.08, 0, 0.92)}


def bind(rig, ctl):
    """GAME- helpers in the control rig, and copies from them on the game bones."""
    pairs = mapping()
    rest = {b.name: (b.matrix_local.copy(), b.length, b.parent.name if b.parent else None) for b in rig.data.bones}
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ctl
    ctl.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = ctl.data.edit_bones
    missing = [(g, c) for g, c in pairs.items() if g in rest and c not in eb]
    for n, (m, length, _) in rest.items():
        b = eb.new("GAME-" + n)
        b.head, b.tail = (0, 0, 0), (0, length, 0)
        b.matrix = m
        b.length = length
        b.use_deform = False
    for n, (_, _, parent) in rest.items():
        b = eb["GAME-" + n]
        if n in pairs and pairs[n] in eb:
            b.parent = eb[pairs[n]]
        elif parent and not (n.startswith("tunic_") and n.endswith("_01")):
            b.parent = eb["GAME-" + parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    helpers = ctl.data.collections.new("GAME")
    for n in rest:
        helpers.assign(ctl.data.bones["GAME-" + n])
    helpers.is_visible = False
    for n, w in TUNIC.items():
        if "tunic_" + n + "_01" in rest:  # no parent, so an Armature constraint is right here
            c = ctl.pose.bones[f"GAME-tunic_{n}_01"].constraints.new("ARMATURE")
            for b, x in zip(("pelvis", "thigh_l", "thigh_r"), w):
                if x:
                    t = c.targets.new()
                    t.target, t.subtarget, t.weight = ctl, "GAME-" + b, x
    for n in rest:
        c = rig.pose.bones[n].constraints.new("COPY_TRANSFORMS")
        c.name, c.target, c.subtarget = "follow", ctl, "GAME-" + n
    return missing


def slider_names(rig):
    """The expression and hair sliders of a character, whatever type they hold."""
    return [n for n in rig["sliders"].split() if n in rig]


def zero(rig):
    for n in slider_names(rig):
        rig[n] = 0.0  # always a float: an int would change the type of the property


def sliders(rig, objs, names):
    """One custom property per ARKit expression on the skeleton, driving every mesh."""
    rig["sliders"] = " ".join(names)
    for n in names:
        rig[n] = 0.0
        rig.id_properties_ui(n).update(min=0.0, max=1.0, soft_min=0.0, soft_max=1.0, description="ARKit expression")
    for o in objs:
        if not o.data.shape_keys:
            continue
        for kb in o.data.shape_keys.key_blocks[1:]:
            d = kb.driver_add("value").driver
            d.type = "AVERAGE"
            v = d.variables.new()
            v.targets[0].id = rig
            v.targets[0].data_path = f'["{kb.name}"]'


def add(basemesh, rig, collection):
    """Generate the control rig from the fitted base mesh and bind the skeleton."""
    meta = HumanService.add_builtin_rig(basemesh, "rigify.human_toes", import_weights=False)
    ctl = RigService.generate_rigify_rig(meta, name=rig.name + "_controls", meta_rig_action="delete")
    ctl.name = ctl.data.name = rig.name + "_controls"
    for c in list(ctl.users_collection):
        c.objects.unlink(ctl)
    collection.objects.link(ctl)
    missing = bind(rig, ctl)
    have = ctl.data.bones
    # the face is animated with the sliders; keep only the eye and ear controls
    cols = ctl.data.collections
    keep = cols.new("Eyes and ears")
    for n in ("eye_common", "eye.L", "eye.R", "eye_master.L", "eye_master.R", "ear.L", "ear.R"):
        if n in have:
            keep.assign(have[n])
    for c in ctl.data.collections_all:
        if c.name.startswith("Face") or "Tweak" in c.name or "Detail" in c.name or c.name in ("DEF", "MCH", "ORG"):
            c.is_visible = False
    rig.show_in_front = False
    ctl["game_skeleton"] = rig.name
    return ctl, missing


# ------------------------------------------------------------ posing helpers

def offset(b, delta):
    """Character-space vector as this control's location. Rigify's IK controls
    have local location switched off and already work in the parent's space."""
    delta = Vector(delta)
    return b.bone.matrix_local.to_3x3().inverted() @ delta if b.bone.use_local_location else delta


def move(ctl, bone, delta):
    """Offset a control by a vector in character space (x left, -y front, z up)."""
    b = ctl.pose.bones[bone]
    b.location = offset(b, delta)


def turn(ctl, bone, *turns):
    """Rotate a control about character-space axes: turn(c, "head", ("X", 10), ...)."""
    b = ctl.pose.bones[bone]
    m = b.bone.matrix_local.to_3x3()
    r = Matrix.Identity(3)
    for axis, degrees in turns:
        r = Matrix.Rotation(math.radians(degrees), 3, axis) @ r
    b.rotation_mode = "QUATERNION"
    b.rotation_quaternion = (m.inverted() @ r @ m).to_quaternion()


def rest(ctl):
    for b in ctl.pose.bones:
        b.matrix_basis = Matrix()


def key(ctl, frame):
    for b in ctl.pose.bones:
        if b.name.startswith(("ORG-", "DEF-", "MCH-", "VIS_", "GAME-")):
            continue
        if b.location.length > 1e-6 or b.name in ctl["keyed"]:
            b.keyframe_insert("location", frame=frame)
        if b.rotation_mode == "QUATERNION" and (abs(b.rotation_quaternion.w) < 0.99999 or b.name in ctl["keyed"]):
            b.keyframe_insert("rotation_quaternion", frame=frame)


def stand(ctl, k=1.0):
    """Resting stance: arms hang from the shoulders, thumbs forward, feet under
    the hips. Worked out from this individual's own bones, so it fits them all."""
    B = lambda n: ctl.data.bones[n].matrix_local.translation.copy()

    def frame(along, across):
        along = along.normalized()
        across = (across - along * across.dot(along)).normalized()
        return Matrix((along, across, along.cross(across))).transposed()

    for s, S, x in (("l", "L", 1), ("r", "R", -1)):
        shoulder, elbow, wrist = B(f"GAME-upperarm_{s}"), B(f"GAME-lowerarm_{s}"), B(f"GAME-hand_{s}")
        reach = (elbow - shoulder).length + (wrist - elbow).length
        hang = shoulder + Vector((0.3 * x, -0.12, -1)).normalized() * reach * 0.965
        move(ctl, f"hand_ik.{S}", hang - wrist)
        knuckles = B(f"GAME-middle_01_{s}") - wrist
        across = B(f"GAME-pinky_01_{s}") - B(f"GAME-index_01_{s}")
        r = frame(Vector((0.05 * x, -0.1, -1)), Vector((0.35 * x, 1, 0))) @ frame(knuckles, across).inverted()
        h = ctl.pose.bones[f"hand_ik.{S}"]
        m = h.bone.matrix_local.to_3x3()
        h.rotation_mode = "QUATERNION"
        h.rotation_quaternion = (m.inverted() @ r @ m).to_quaternion()
        move(ctl, f"foot_ik.{S}", (-0.045 * x * k, 0, 0))


def face(rig, frame, **values):
    """Key expression and hair sliders."""
    for n, v in values.items():
        if n in rig:
            rig[n] = float(v)
            rig.keyframe_insert(f'["{n}"]', frame=frame)


def _begin(ctl, rig, name, keyed):
    act = bpy.data.actions.new(f"{rig.name}_{name}")
    ctl.animation_data_create().action = act
    if rig.animation_data:
        rig.animation_data.action = None
    ctl["keyed"] = keyed + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik")]
    return act


def startle(ctl, rig):
    """Surprise: the hair is up before the face has caught on, and settles last."""
    act = _begin(ctl, rig, "startle", ["torso", "chest", "head", "ear.L", "ear.R"])
    for f, up, lean, ears, hands in ((1, 0, 0, 0, 0), (4, -0.008, 2, 0, 0), (8, 0.02, -7, 14, 1), (16, 0.012, -5, 9, 0.7), (28, 0, -1, 2, 0.15), (45, 0, 0, 0, 0)):
        rest(ctl)
        stand(ctl)
        move(ctl, "torso", (0, 0.1 * up, up))
        turn(ctl, "chest", ("X", lean))
        turn(ctl, "head", ("X", lean * 0.5))
        for S, x in (("L", 1), ("R", -1)):
            turn(ctl, f"ear.{S}", ("Y", -ears * x))
            h = ctl.pose.bones[f"hand_ik.{S}"]
            h.location += offset(h, (0.05 * x * hands, -0.05 * hands, 0.09 * hands))
        key(ctl, f)
    for f, hair, brow, wide, jaw in ((1, 0, 0, 0, 0), (3, 0.15, 0, 0, 0), (6, 1, 0.5, 0.4, 0.1), (9, 0.92, 1, 1, 0.3), (18, 0.8, 0.7, 0.6, 0.12), (30, 0.3, 0.15, 0.1, 0), (45, 0, 0, 0, 0)):
        face(rig, f, hairAlert=hair, browInnerUp=brow, browOuterUpLeft=brow * 0.8, browOuterUpRight=brow * 0.8, eyeWideLeft=wide, eyeWideRight=wide, jawOpen=jaw)
    rig.animation_data.action.name = rig.name + "_startle_face"
    return act


def attend(ctl, rig):
    """Bending to work: the hair begins to swing in, then withdraws on its own."""
    act = _begin(ctl, rig, "attend", ["torso", "chest", "head"])
    for f, lean, hands in ((1, 0, 0), (18, 17, 1), (60, 18, 1), (80, 0, 0)):
        rest(ctl)
        stand(ctl)
        move(ctl, "torso", (0, 0.0012 * lean, -0.0007 * lean))
        turn(ctl, "chest", ("X", lean))
        turn(ctl, "head", ("X", lean * 0.9), ("Z", 5 * hands))
        for S, x in (("L", 1), ("R", -1)):
            h = ctl.pose.bones[f"hand_ik.{S}"]
            h.location += offset(h, (-0.07 * x * hands, -0.2 * hands, 0.2 * hands))
        key(ctl, f)
    for f, swing, clear, look in ((1, 0, 0, 0), (16, 0.45, 0, 0.5), (24, 0.35, 0.35, 0.5), (32, 0, 1, 0.5), (60, 0, 0.9, 0.5), (80, 0, 0, 0)):
        face(rig, f, hairLeanLeft=swing, hairClear=clear, eyeLookDownLeft=look, eyeLookDownRight=look, browDownLeft=look * 0.4, browDownRight=look * 0.4)
    rig.animation_data.action.name = rig.name + "_attend_face"
    return act


HOP = [  # frame, travel, body height, lean, hands (forward, up), feet up, toes down, blink
    (1, 0, 0, 0, (0, 0), 0, 0, 0),
    (9, 0, -0.13, 24, (0.2, 0.03), 0, 0, 0.35),
    (13, 0.08, 0.05, 10, (-0.05, 0.1), 0.085, 34, 0),
    (18, 0.42, 0.25, 4, (-0.22, 0.34), 0.27, 24, 0),
    (23, 0.74, 0.06, 12, (-0.2, 0.22), 0.055, 12, 0),
    (26, 0.8, -0.14, 26, (-0.1, 0.02), 0, 0, 0.8),
    (33, 0.8, 0.012, -3, (0.02, -0.01), 0, 0, 0),
    (40, 0.8, 0, 0, (0, 0), 0, 0, 0),
]


def hop(ctl, rig, k=1.0):
    """The hop from pedestal to carpet (C-0003), as a control-rig action."""
    act = bpy.data.actions.new(rig.name + "_hop")
    ctl.animation_data_create().action = act
    ctl["keyed"] = ["root", "torso", "chest", "head", "eye_common"] + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik", "toe_ik")]
    for f, travel, up, lean, hand, feet, toes, blink in HOP:
        rest(ctl)
        stand(ctl, k)
        move(ctl, "root", (0, -travel * k, 0))
        move(ctl, "torso", (0, -lean * 0.0016 * k, up * k))
        move(ctl, "eye_common", (0, 0, up * k))
        turn(ctl, "chest", ("X", lean))
        turn(ctl, "head", ("X", -lean * 0.75))
        for S, x in (("L", 1), ("R", -1)):
            h = ctl.pose.bones[f"hand_ik.{S}"]
            h.location += offset(h, Vector(((0.05 + 0.5 * hand[1]) * x if hand[1] else 0, hand[0], hand[1] * 1.3 + up)) * k)
            foot = ctl.pose.bones[f"foot_ik.{S}"]
            foot.location += offset(foot, (0, 0.02 * (feet > 0.1), feet * k))
            turn(ctl, f"foot_ik.{S}", ("X", toes))
        key(ctl, f)
        face(rig, f, eyeBlinkLeft=blink, eyeBlinkRight=blink)
        face(rig, f, browInnerUp=0.8 if 12 < f < 25 else 0.0, hairAlert={13: 0.25, 18: 0.75, 23: 0.6, 26: 0.15}.get(f, 0.0))
    if rig.animation_data and rig.animation_data.action:
        rig.animation_data.action.name = rig.name + "_hop_face"
    return act


def idle(ctl, rig, k=1.0, frames=90):
    """Standing still with dignity: breath, a blink, a glance, a twitch of one ear."""
    act = bpy.data.actions.new(rig.name + "_idle")
    ctl.animation_data_create().action = act
    if rig.animation_data:
        rig.animation_data.action = None
    ctl["keyed"] = ["torso", "chest", "head", "ear.L"] + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik")]
    for i in range(7):
        f = 1 + round(i * (frames - 1) / 6)
        a = 2 * math.pi * i / 6
        rest(ctl)
        stand(ctl, k)
        move(ctl, "torso", (0.006 * math.sin(a), 0, -0.004 + 0.004 * math.cos(a)))
        turn(ctl, "chest", ("X", -1.3 * (1 - math.cos(a)) / 2))
        turn(ctl, "head", ("Z", 7 * math.sin(a)), ("X", 1.5 * math.sin(2 * a)))
        turn(ctl, "ear.L", ("Y", 9 if i == 4 else 0))
        key(ctl, f)
    for f, v in ((1, 0), (50, 0), (53, 1), (57, 0), (frames, 0)):
        face(rig, f, eyeBlinkLeft=v, eyeBlinkRight=v)
    rig.animation_data.action.name = rig.name + "_idle_face"
    return act
