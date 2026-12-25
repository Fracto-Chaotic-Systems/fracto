"""Animator controls and expression sliders over the game skeleton.

The game skeleton (what is exported) stays plain. A Rigify rig is fitted to the
same joints and given one GAME- helper per game bone: same rest pose as the game
bone, child of the matching control bone. Each game bone copies its helper.
(Armature constraints put straight on the game bones look right at rest but add
their motion to what the bone inherits from its parent, moving everything twice.)
"""
import math

import bpy
from mathutils import Matrix, Quaternion, Vector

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
        for n in range(1, 5):
            out[f"ear_lobe_0{n}_{s}"] = f"lobe_0{n}.{S}"
        for i, t in enumerate(("big", "index", "middle", "ring", "pinky"), 1):
            for n in "12":
                out[f"toe_{t}_0{n}_{s}"] = f"ORG-toe{i}-{n}.{S}"
    return out


LOBES = [f"lobe_0{n}.{S}" for S in "LR" for n in range(1, 5)]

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
    for s, S in (("l", "L"), ("r", "R")):  # Rigify has no earlobes: a plain chain of controls
        for n in range(1, 5):
            g = f"ear_lobe_0{n}_{s}"
            if g in rest:
                b = eb.new(f"lobe_0{n}.{S}")
                b.head, b.tail = (0, 0, 0), (0, rest[g][1], 0)
                b.matrix = rest[g][0]
                b.length = rest[g][1]
                b.use_deform = False
                b.parent = eb[f"lobe_0{n - 1}.{S}" if n > 1 else f"ORG-ear.{S}"]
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
    for n in ("eye_common", "eye.L", "eye.R", "eye_master.L", "eye_master.R", "ear.L", "ear.R", *LOBES):
        if n in have:
            keep.assign(have[n])
    for n in LOBES:
        if n in have:
            b = ctl.pose.bones[n]
            b.rotation_mode = "QUATERNION"
            b.custom_shape = ctl.pose.bones["ear.L"].custom_shape
            b.use_custom_shape_bone_size = False
            b.custom_shape_scale_xyz = (0.02, 0.02, 0.02)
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


DIGITS = {"thumb": "thumb.01", "index": "f_index.01", "middle": "f_middle.01", "ring": "f_ring.01", "pinky": "f_pinky.01"}
FINGERS = [f"{n[:-1]}{i}.{S}" for S in "LR" for n in DIGITS.values() for i in (1, 2, 3)]


def key(ctl, frame):
    for b in ctl.pose.bones:
        if b.name.startswith(("ORG-", "DEF-", "MCH-", "VIS_", "GAME-")):
            continue
        if b.location.length > 1e-6 or b.name in ctl["keyed"]:
            b.keyframe_insert("location", frame=frame)
        if b.rotation_mode == "QUATERNION" and (abs(b.rotation_quaternion.w) < 0.99999 or b.name in ctl["keyed"] or b.name in FINGERS):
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
    hands(ctl)


# The relaxed hand: how far each part of a finger points from the line of the hand toward the
# palm, in degrees, and how far it leans toward the little finger. Thumb: directions along the
# hand, toward the little finger, toward the palm.
CUP = {"index": ((15, 36, 50), 8), "middle": ((17, 40, 55), 1), "ring": ((18, 43, 59), -5), "pinky": ((20, 46, 62), -23)}
CUP_THUMB = ((0.74, -0.50, 0.42), (0.93, -0.16, 0.34), (0.95, 0.02, 0.32))


def hands(ctl, splay=0.0, flat=0.0):
    """Both hands. As they rest: fingers together, curled a little, like a loose cup (0). `splay`
    opens them wide, the way the body is modelled; `flat` straightens them, still together.
    Splayed fingers are for the moments the user named: how a drop begins, the middle of the hop,
    of startle and of confront, tense and attend."""
    B = lambda n: ctl.data.bones[n].matrix_local.translation.copy()
    for s, S, x in (("l", "L", 1), ("r", "R", -1)):
        along = (B(f"GAME-middle_01_{s}") - B(f"GAME-hand_{s}")).normalized()
        across = B(f"GAME-pinky_01_{s}") - B(f"GAME-index_01_{s}")
        across = (across - along * across.dot(along)).normalized()
        palm = across.cross(along) * x
        for digit, first in DIGITS.items():
            above = Quaternion()
            for i in (1, 2, 3):
                name = f"{first[:-1]}{i}.{S}"
                if digit == "thumb":
                    way = Vector(CUP_THUMB[i - 1])
                else:
                    curls, lean = CUP[digit]
                    curl, lean = math.radians(curls[i - 1] * (1 - 0.8 * flat)), math.radians(lean * (1 - flat))
                    way = Vector((math.cos(curl) * math.cos(lean), math.sin(lean), math.sin(curl)))
                want = (along * way.x + across * way.y + palm * way.z).normalized()
                bone = ctl.data.bones[f"GAME-{digit}_0{i}_{s}"].matrix_local.to_3x3().col[1]
                whole = bone.rotation_difference(want)
                own = above.inverted() @ whole
                above = whole
                b = ctl.pose.bones[name]
                m = b.bone.matrix_local.to_quaternion()
                b.rotation_mode = "QUATERNION"
                b.rotation_quaternion = (m.inverted() @ own @ m).slerp(Quaternion(), splay)


def hands_at(ctl, way, turned=(0, 0, 0), elbow=0.0, amount=1.0, apart=0.0):
    """Wrists to a place given from the shoulders in arm lengths (outward, ahead, up), hands turned
    from hanging by degrees about X, Y and Z (for the left; the right mirrors it), elbows outward.
    `apart`: arm lengths by which the left hand is behind the right one."""
    B = lambda n: ctl.data.bones[n].matrix_local.translation.copy()
    for s, S, x in (("l", "L", 1), ("r", "R", -1)):
        shoulder, joint, wrist = B(f"GAME-upperarm_{s}"), B(f"GAME-lowerarm_{s}"), B(f"GAME-hand_{s}")
        reach = (joint - shoulder).length + (wrist - joint).length
        h, e = ctl.pose.bones[f"hand_ik.{S}"], ctl.pose.bones[f"upper_arm_ik.{S}"]
        go = offset(h, shoulder + Vector((way[0] * x, -way[1] + 0.5 * apart * x, way[2])) * reach - wrist)
        h.location = h.location.lerp(go, amount)
        r = Matrix.Identity(3)
        for axis, degrees, side in zip("XYZ", turned, (1, x, x)):
            r = Matrix.Rotation(math.radians(degrees * side * amount), 3, axis) @ r
        m = h.bone.matrix_local.to_3x3()
        h.rotation_quaternion = (m.inverted() @ r @ m @ h.rotation_quaternion.to_matrix()).to_quaternion()
        e.rotation_mode = "QUATERNION"
        e.rotation_quaternion = Quaternion((0, 1, 0), math.radians(elbow * x * amount))


def behind_back(ctl, k):
    """From hanging (0) round the hips to resting behind the back (1), one hand in the other."""
    hang, wide, back = (0.275, 0.11, -0.918), (0.75, -0.35, -0.85), (-0.24, -0.35, -0.62)
    way = [(1 - k) ** 2 * a + 2 * k * (1 - k) * b + k * k * c for a, b, c in zip(hang, wide, back)]
    if k > 0:
        hands_at(ctl, way, (0, 0, -80 * k), 65 * k, apart=0.12 * k)


def _swing(b, q):
    """Turn a control by a character-space rotation about its own root, where it stands."""
    place, m = b.location.copy(), b.matrix.copy()
    head = m.translation.copy()
    new = q.to_matrix() @ m.to_3x3()
    b.rotation_mode = "QUATERNION"
    b.matrix = Matrix.Translation(head) @ new.to_4x4()
    b.location = place


def straighten(ctl, sides="LR"):
    """Carry the line of each forearm on through its hand. The hand controls keep
    their own direction in space, so without this a raised arm leaves its hand
    hanging. The hand's roll about that line is left as it is."""
    bpy.context.view_layer.update()
    P = ctl.pose.bones
    for S in sides:
        s = S.lower()
        wrist = P[f"GAME-hand_{s}"].head
        q = (P[f"GAME-middle_01_{s}"].head - wrist).rotation_difference(wrist - P[f"GAME-lowerarm_{s}"].head)
        _swing(P[f"hand_ik.{S}"], q)
    bpy.context.view_layer.update()


def follow_arms(ctl, last):
    """Straighten the hands on every frame of the current clip (a key left
    between corrected frames would let the hand drop there)."""
    sc = bpy.context.scene
    names = [f"hand_ik.{S}" for S in "LR"]
    found = []
    for f in range(1, last + 1):
        sc.frame_set(f)
        straighten(ctl)
        found.append((f, [ctl.pose.bones[n].rotation_quaternion.copy() for n in names]))
    before = [q for q in found[0][1]]
    for f, turns in found:
        for i, (n, q) in enumerate(zip(names, turns)):
            if q.dot(before[i]) < 0:
                q.negate()
            before[i] = q
            b = ctl.pose.bones[n]
            b.rotation_quaternion = q
            b.keyframe_insert("rotation_quaternion", frame=f)


def join_hands(ctl, at, elbows=8, gap=0.0014):
    """Hands straight out from the arms, meeting at a point before the body: thumb to
    thumb and each fingertip to its fellow. Solved on this individual's own bones.
    elbows: degrees they are raised outward, so that the forearms can meet."""
    P = ctl.pose.bones
    at = Vector(at)
    tips = {}
    for S, x in (("L", 1), ("R", -1)):
        s, h = S.lower(), P[f"hand_ik.{S}"]
        P[f"upper_arm_ik.{S}"].rotation_mode = "QUATERNION"
        P[f"upper_arm_ik.{S}"].rotation_quaternion = Quaternion((0, 1, 0), math.radians(elbows * x))
        for _ in range(30):  # the elbow moves with the wrist, so close in on it
            bpy.context.view_layer.update()
            wrist, elbow = P[f"GAME-hand_{s}"].head.copy(), P[f"GAME-lowerarm_{s}"].head.copy()
            along = (wrist - elbow).normalized()
            # thumbs uppermost, palms toward each other
            now = _frame(P[f"GAME-middle_01_{s}"].head - wrist, P[f"GAME-pinky_01_{s}"].head - P[f"GAME-index_01_{s}"].head)
            _swing(h, (_frame(along, Vector((0, 0, -1))) @ now.inverted()).to_quaternion())
            bpy.context.view_layer.update()
            tip = (P[f"GAME-middle_03_{s}"].tail + P[f"GAME-ring_03_{s}"].tail) / 2
            go = at - tip
            # near enough for the long fingers, and for the little one to reach as well
            root, end = P[f"GAME-pinky_01_{s}"].head, P[f"GAME-pinky_03_{s}"].tail
            go.x = -x * max(tip.x * x - gap, root.x * x - gap - 0.985 * (end - root).length)
            h.location += offset(h, go) * 0.4
        bpy.context.view_layer.update()
        for digit, name in DIGITS.items():
            root, tip = P[f"GAME-{digit}_01_{s}"].head.copy(), P[f"GAME-{digit}_03_{s}"].tail.copy()
            reach = tip - root
            across = (gap * {"thumb": 3, "index": 2}.get(digit, 1)) * x - root.x
            flat = Vector((0, reach.y, reach.z)).normalized() * math.sqrt(max(0, reach.length_squared - across**2))
            _swing(P[f"{name}.{S}"], reach.rotation_difference(flat + Vector((across, 0, 0))))
        bpy.context.view_layer.update()
        tips[S] = {d: P[f"GAME-{d}_03_{s}"].tail.copy() for d in DIGITS}
    return tips


def face(rig, frame, **values):
    """Key expression and hair sliders."""
    for n, v in values.items():
        if n in rig:
            rig[n] = float(v)
            rig.keyframe_insert(f'["{n}"]', frame=frame)


def _frame(along, across):
    along = along.normalized()
    across = (across - along * across.dot(along)).normalized()
    return Matrix((along, across, along.cross(across))).transposed()


def _wrap(ctl, rig, S, x, root):
    """The way a shy lobe goes: in under the skull, round the neck, to the nape."""
    cy, cz, rx, ry = rig["neck_ring"]
    gap = 0.011
    d = Vector((root.x, root.y - cy))
    r0, a0 = d.length, math.atan2(abs(d.x), -d.y)
    ease = lambda t: (lambda q: q * q * (3 - 2 * q))(min(1, max(0, t)))
    out = []
    for i in range(61):
        u = i / 60
        a = a0 + (math.radians(186) - a0) * u**1.25
        ring = 1 / math.sqrt((math.sin(a) / (rx + gap)) ** 2 + (math.cos(a) / (ry + gap)) ** 2)
        r = ring + (r0 - ring) * (1 - ease(u / 0.6))
        # one lobe comes to lie a little above the other
        z = root.z + (cz + 0.008 * x - root.z) * ease(u / 0.75)
        out.append((Vector((x * math.sin(a) * r, cy - math.cos(a) * r, z)), Vector((x * math.sin(a), -math.cos(a), 0))))
    return out


def _reach(ctl, rig, S, x, root, length, curl):
    """The way a fond lobe goes: outward and forward, its tip turned up to beckon."""
    out, p = [], root.copy()
    for i in range(61):
        u = i / 60
        lift = -1.15 + 2.1 * min(1, u * 1.7) + curl * 2.4 * max(0, u - 0.4)
        flat = Vector((0.85 * x, -0.75, 0)).normalized()
        d = flat * math.cos(lift) + Vector((0, 0, math.sin(lift)))
        n = Vector((0, 0, 1)) * math.cos(lift) - flat * math.sin(lift)
        out.append((p.copy(), n))
        p = p + d * length / 60
    return out


def lobe(ctl, rig, S, way, amount=1.0, curl=0.0):
    """Pose one earlobe: way "wrap" (round the neck) or "reach" (toward someone).
    The lobe lengthens as it goes, to at most three times its rest."""
    x, s = (1, "l") if S == "L" else (-1, "r")
    names = [f"lobe_0{n}.{S}" for n in range(1, 5)]
    B = ctl.data.bones
    rests = [B[n].matrix_local.copy() for n in names]
    root = rests[0].translation
    own = sum(B[n].length for n in names)
    path = _wrap(ctl, rig, S, x, root) if way == "wrap" else _reach(ctl, rig, S, x, root, own * 2.1, curl)
    far = [0.0]
    for (a, _), (b, _) in zip(path, path[1:]):
        far.append(far[-1] + (b - a).length)
    total = min(far[-1], own * 3)

    def at(d):
        i = next((i for i, f in enumerate(far) if f >= d), len(far) - 1)
        i = max(1, i)
        t = (d - far[i - 1]) / max(1e-9, far[i] - far[i - 1])
        return path[i - 1][0].lerp(path[i][0], min(1, t)), path[i - 1][1].lerp(path[i][1], min(1, t))

    # the last joint cannot lengthen, so the others make up for it
    tip = min(B[names[-1]].length, total / 4)
    step = [(total - tip) * i / 3 for i in range(4)] + [total]
    parent = B[names[0]].parent
    above_rest, above = parent.matrix_local.copy(), parent.matrix_local.copy()
    for i, n in enumerate(names):
        p, face_out = at(step[i])
        q, _ = at(step[i + 1])
        old = rests[i].to_3x3()
        turned = _frame(q - p, face_out) @ _frame(old.col[1], Vector((x, 0, 0))).inverted() @ old
        want = turned.to_4x4()
        want.translation = p
        basis = (above @ above_rest.inverted() @ rests[i]).inverted() @ want
        b = ctl.pose.bones[n]
        b.rotation_mode = "QUATERNION"
        turnq = basis.to_quaternion()
        if turnq.w < 0:
            turnq.negate()
        b.location = basis.translation * amount
        b.rotation_quaternion = Matrix.Identity(3).to_quaternion().slerp(turnq, amount)
        above_rest, above = rests[i], want
    return total / own


def shy(ctl, rig):
    """Shyness: the head goes down and the lobes slip round behind the neck."""
    act = _begin(ctl, rig, "shy", ["torso", "chest", "head", "ear.L", "ear.R", *LOBES])
    for f, a, w in ((1, 0, 0), (12, 0.35, 0.2), (28, 1, 1), (44, 0.94, 1), (58, 1, 0.97), (74, 0.3, 0.35), (90, 0, 0)):
        rest(ctl)
        stand(ctl)
        move(ctl, "torso", (0.004 * a, 0.006 * a, -0.006 * a))
        turn(ctl, "chest", ("X", 4 * a))
        turn(ctl, "head", ("Y", 7 * a), ("X", 13 * a), ("Z", 14 * a))
        for S, x in (("L", 1), ("R", -1)):
            turn(ctl, f"ear.{S}", ("Z", 7 * x * a))
            lobe(ctl, rig, S, "wrap", w)
        hands_at(ctl, (0.10, 0.06, -0.955), amount=a)  # arms close to the sides
        key(ctl, f)
    for f, a, shut in ((1, 0, 0), (12, 0.4, 0), (28, 1, 0), (44, 1, 0), (47, 1, 0.9), (51, 1, 0), (62, 0.8, 0), (90, 0, 0)):
        face(rig, f, eyeLookDownLeft=0.55 * a, eyeLookDownRight=0.55 * a, browInnerUp=0.55 * a, mouthSmileLeft=0.3 * a, mouthSmileRight=0.22 * a,
             cheekSquintLeft=0.3 * a, cheekSquintRight=0.3 * a, eyeBlinkLeft=max(shut, 0.25 * a), eyeBlinkRight=max(shut, 0.25 * a), hairWrap=0.5 * a)
    rig.animation_data.action.name = rig.name + "_shy_face"
    return act


def flirt(ctl, rig):
    """Fondness: one lobe reaches out toward someone and beckons with its tip."""
    act = _begin(ctl, rig, "flirt", ["torso", "chest", "head", "ear.L", "ear.R", *LOBES])
    for f, a, curl in ((1, 0, 0), (18, 1, 0), (30, 1, 1), (40, 1, 0.1), (50, 1, 1), (60, 1, 0.1), (72, 1, 0.6), (96, 0, 0)):
        rest(ctl)
        stand(ctl)
        move(ctl, "torso", (0.012 * a, -0.004 * a, 0))
        turn(ctl, "chest", ("Z", 5 * a))
        turn(ctl, "head", ("Y", 9 * a), ("X", 3 * a), ("Z", 12 * a))
        turn(ctl, "ear.L", ("Y", -8 * a))
        lobe(ctl, rig, "L", "reach", a, curl)
        for n, d in (("lobe_02.R", 8), ("lobe_03.R", 14), ("lobe_04.R", 20)):
            turn(ctl, n, ("Y", d * a * (0.4 + 0.6 * curl)))
        key(ctl, f)
    for f, a, shut in ((1, 0, 0), (18, 1, 0), (42, 1, 0), (47, 1, 0.85), (54, 1, 0), (74, 0.9, 0), (96, 0, 0)):
        face(rig, f, mouthSmileLeft=0.6 * a, mouthSmileRight=0.42 * a, cheekSquintLeft=0.4 * a, cheekSquintRight=0.3 * a, browOuterUpLeft=0.6 * a,
             eyeSquintLeft=0.25 * a, eyeSquintRight=0.25 * a, eyeBlinkLeft=shut, eyeBlinkRight=shut, hairLeanRight=0.35 * a)
    rig.animation_data.action.name = rig.name + "_flirt_face"
    return act


def ears(ctl, flat=0.0, flare=0.0, shake=0.0, lag=0.0):
    """Both ears together. flat: laid back; flare: spread outward; shake: degrees
    back and forth, which the lobes follow by `lag` (a little less, a little later)."""
    for S, x in (("L", 1), ("R", -1)):
        turn(ctl, f"ear.{S}", ("Z", x * (14 * flat - 34 * flare + shake)), ("Y", x * (4 * flat - 14 * flare)))
        for n, d in ((1, 8), (2, 14), (3, 17), (4, 17)):
            turn(ctl, f"lobe_0{n}.{S}", ("Z", x * lag * n / 4), ("Y", -x * d * flare))


def gesture(ctl, rig, name):
    """One of the species' shared gestures (gestures.json) as a clip. Nothing here
    depends on who the docent is; only the hair's own length changes how it looks."""
    import json
    from hairdo import roll_weights
    g = json.loads(rig["gestures"])[name]
    act = _begin(ctl, rig, name, ["torso", "chest", "head", "ear.L", "ear.R", "upper_arm_ik.L", "upper_arm_ik.R", *LOBES])
    a, b, c = (g["frames"][k] for k in ("in", "hold", "out"))
    ear, hair, body = g["ears"], g["hair"], g["body"]
    ease = lambda t: (lambda q: q * q * (3 - 2 * q))(min(1.0, max(0.0, t)))
    # quick movements need every frame; quiet ones every third
    step = 1 if ear.get("tremble") else 2 if ear.get("flutter") or hair.get("hairRoll") else 3
    for f in sorted({*range(1, 1 + a + b + c, step), 1, 1 + a, 1 + a + b, 1 + a + b + c}):
        h = (f - 1 - a) / b  # 0..1 through the hold
        k = ease((f - 1) / a) if h < 0 else 1.0 if h <= 1 else ease(1 - (f - 1 - a - b) / c)
        soon = ease((f - 1) / (0.6 * a)) if h < 0 else 1.0 if h <= 1 else ease(1 - (f - 1 - a - b) / (0.8 * c))
        wave = lambda turns, late=0.0: math.sin(2 * math.pi * (h * turns - late))
        breath = 0.5 - 0.5 * math.cos(2 * math.pi * min(1, max(0, h)))
        rest(ctl)
        stand(ctl)
        turn(ctl, "chest", *zip("XYZ", [v * k - (1.2 * breath if i == 0 else 0) for i, v in enumerate(body["chest"])]))
        turn(ctl, "head", *zip("XYZ", [v * k for v in body["head"]]))
        for S, x in (("L", 1), ("R", -1)):
            hand = ctl.pose.bones[f"hand_ik.{S}"]
            inward, forward, up = body.get("hands", (0, 0, 0))
            hand.location += offset(hand, (-x * inward * k, -forward * k, up * k))
        hands(ctl, body.get("splay", 0) * k)
        if body.get("behind"):
            behind_back(ctl, k)
        shake = lag = 0.0
        if ear.get("tremble"):
            # both ears together, not quite evenly: strain, not a machine
            shake = k * ear["tremble"] * wave(ear["trembles"]) * (0.75 + 0.25 * wave(2))
            lag = k * ear["tremble"] * 1.5 * wave(ear["trembles"], 0.2)
        if ear.get("flutter"):
            shake = k * ear["flutter"] * wave(ear["flutters"])
            lag = k * ear["flutter"] * 1.6 * wave(ear["flutters"], 0.18)
        ears(ctl, ear.get("flat", 0) * soon, ear.get("flare", 0) * soon, shake, lag)
        if ear.get("wrap"):
            for S in "LR":
                lobe(ctl, rig, S, "wrap", ear["wrap"] * k)
        key(ctl, f)
        moves = {n: v * soon for n, v in hair.items() if n not in ("hairRoll", "rolls")}
        if hair.get("hairRoll"):
            moves.update(roll_weights(hair["hairRoll"] * k, h * hair["rolls"]))
        face(rig, f, **moves, **{n: v * k for n, v in g["face"].items()})
    for d in (0.55,):  # one blink in the hold, never at its ends
        at = 1 + a + round(b * d)
        for f, v in ((at - 4, 0), (at, 0.95), (at + 4, 0)):
            face(rig, f, eyeBlinkLeft=v, eyeBlinkRight=v)
    rig.animation_data.action.name = f"{rig.name}_{name}_face"
    return act


def length(rig, name):
    import json
    return 1 + sum(json.loads(rig["gestures"])[name]["frames"].values())


def _begin(ctl, rig, name, keyed):
    act = bpy.data.actions.new(f"{rig.name}_{name}")
    ctl.animation_data_create().action = act
    if rig.animation_data:
        rig.animation_data.action = None
    ctl["keyed"] = keyed + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik")]
    return act


def startle(ctl, rig):
    """Surprise: the hair is up before the face has caught on, and settles last."""
    act = _begin(ctl, rig, "startle", ["torso", "chest", "head", "ear.L", "ear.R", *LOBES])
    for f, up, lean, ears, lift in ((1, 0, 0, 0, 0), (4, -0.008, 2, 0, 0), (8, 0.02, -7, 14, 1), (16, 0.012, -5, 9, 0.7), (28, 0, -1, 2, 0.15), (45, 0, 0, 0, 0)):
        rest(ctl)
        stand(ctl)
        hands(ctl, {8: 1.0, 16: 0.9, 28: 0.15}.get(f, 0.0))
        move(ctl, "torso", (0, 0.1 * up, up))
        turn(ctl, "chest", ("X", lean))
        turn(ctl, "head", ("X", lean * 0.5))
        for S, x in (("L", 1), ("R", -1)):
            turn(ctl, f"ear.{S}", ("Y", -ears * x))
            for n, d in ((1, 0.6), (2, 1.1), (3, 1.4), (4, 1.4)):  # the lobes fly out with it
                turn(ctl, f"lobe_0{n}.{S}", ("Y", -ears * d * x))
            h = ctl.pose.bones[f"hand_ik.{S}"]
            h.location += offset(h, (0.05 * x * lift, -0.05 * lift, 0.09 * lift))
        key(ctl, f)
    for f, hair, brow, wide, jaw in ((1, 0, 0, 0, 0), (3, 0.15, 0, 0, 0), (6, 1, 0.5, 0.4, 0.1), (9, 0.92, 1, 1, 0.3), (18, 0.8, 0.7, 0.6, 0.12), (30, 0.3, 0.15, 0.1, 0), (45, 0, 0, 0, 0)):
        face(rig, f, hairAlert=hair, browInnerUp=brow, browOuterUpLeft=brow * 0.8, browOuterUpRight=brow * 0.8, eyeWideLeft=wide, eyeWideRight=wide, jawOpen=jaw)
    rig.animation_data.action.name = rig.name + "_startle_face"
    return act


ATTEND = (62, 104, 136)  # frames: bent over, begins to rise, upright again


def attend(ctl, rig, ahead=0.95, below=0.2, elbows=8):
    """Taking in what lies in front: one slow sweep forward, easing at its end, while the spread
    fingers meet, the brows rise and the hair draws back so that no lock comes between."""
    there, rise, last = ATTEND
    act = _begin(ctl, rig, "attend", ["torso", "chest", "head", "upper_arm_ik.L", "upper_arm_ik.R"])
    lean, moved = 18.0, [f"{n}.{S}" for n in ("hand_ik", "upper_arm_ik") for S in "LR"] + FINGERS

    def body(p, breath=0.0):
        a = lean * p + breath
        rest(ctl)
        stand(ctl)
        move(ctl, "torso", (0, 0.0012 * a, -0.0007 * a))
        turn(ctl, "chest", ("X", a))
        turn(ctl, "head", ("X", a * 0.9), ("Z", 5 * p))

    # the hands at both ends of the way
    body(0)
    hang = {n: (ctl.pose.bones[n].location.copy(), ctl.pose.bones[n].matrix_basis.to_quaternion()) for n in moved}
    body(1)
    hands(ctl, splay=1)
    bpy.context.view_layer.update()
    heart = ctl.pose.bones["GAME-spine_03"].head.copy()
    arm = sum(ctl.data.bones[f"GAME-{n}_l"].length for n in ("upperarm", "lowerarm"))
    join_hands(ctl, (0, heart.y - ahead * arm, heart.z - below * arm), elbows)
    met = {n: (ctl.pose.bones[n].location.copy(), ctl.pose.bones[n].matrix_basis.to_quaternion()) for n in moved}

    def way(t):  # under way at once, then slower and slower
        t = 1 - (1 - min(1.0, max(0.0, t))) ** 1.6
        return t * t * (3 - 2 * t)

    for f in sorted({*range(1, last, 2), there, rise, last}):
        p = way((f - 1) / (there - 1)) if f <= rise else 1 - way((f - rise) / (last - rise))
        held = min(1.0, max(0.0, (f - there) / (rise - there)))
        body(p, 0.5 * math.sin(2 * math.pi * held) * (there < f < rise))
        for n in moved:
            b = ctl.pose.bones[n]
            b.rotation_mode = "QUATERNION"
            b.location = hang[n][0].lerp(met[n][0], p)
            b.rotation_quaternion = hang[n][1].slerp(met[n][1], p)
        key(ctl, f)
        face(rig, f, hairClear=0.85 * p, browInnerUp=p, browOuterUpLeft=0.9 * p, browOuterUpRight=0.9 * p,
             eyeWideLeft=0.3 * p, eyeWideRight=0.3 * p, eyeLookDownLeft=0.3 * p, eyeLookDownRight=0.3 * p)
    for f, v in ((80, 0), (83, 0.9), (87, 0)):
        face(rig, f, eyeBlinkLeft=v, eyeBlinkRight=v)
    rig.animation_data.action.name = rig.name + "_attend_face"
    return act


# Measures of the torch room (root game/worlds/build_manifest.py): from the middle of a pedestal
# to the middle of the carpet in front of it, and from the deck down to the floor. Travel is the
# room's, not the body's: the game does not scale the root with the individual.
HOP_TRAVEL, HOP_DOWN = 0.975, 0.10
HOP_SPLAY = {14: 0.5, 20: 1.0, 26: 0.8}  # frame: fingers spread, in the air only
HOP = [  # frame, share of the travel, share of the way down, body height, lean, hands (forward, up), feet up, toes down, blink
    (1, 0, 0, 0, 0, (0, 0), 0, 0, 0),
    (10, 0, 0, -0.14, 26, (0.2, 0.03), 0, 0, 0.35),
    (14, 0.08, 0, 0.05, 11, (-0.05, 0.1), 0.085, 34, 0),
    (20, 0.5, 0.1, 0.28, 4, (-0.22, 0.34), 0.3, 24, 0),
    (26, 0.93, 0.8, 0.07, 12, (-0.2, 0.24), 0.06, 12, 0),
    (28, 1, 1, -0.05, 18, (-0.16, 0.14), 0, 0, 0.4),
    (31, 1, 1, -0.155, 27, (-0.1, 0.02), 0, 0, 0.8),
    (38, 1, 1, 0.012, -3, (0.02, -0.01), 0, 0, 0),
    (46, 1, 1, 0, 0, (0, 0), 0, 0, 0),
]


def hop(ctl, rig, k=1.0):
    """The hop from the pedestal to the middle of the carpet (C-0003), as a control-rig action."""
    act = bpy.data.actions.new(rig.name + "_hop")
    ctl.animation_data_create().action = act
    ctl["keyed"] = ["root", "torso", "chest", "head", "eye_common"] + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik", "toe_ik")]
    for f, travel, down, up, lean, hand, feet, toes, blink in HOP:
        rest(ctl)
        stand(ctl, k)
        hands(ctl, HOP_SPLAY.get(f, 0.0))
        move(ctl, "root", (0, -travel * HOP_TRAVEL, -down * HOP_DOWN))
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
        face(rig, f, browInnerUp=0.8 if 13 < f < 27 else 0.0, hairAlert={14: 0.25, 20: 0.75, 26: 0.6, 31: 0.15}.get(f, 0.0))
    if rig.animation_data and rig.animation_data.action:
        rig.animation_data.action.name = rig.name + "_hop_face"
    return act


DROP_TOUCH = 20  # the frame in which the feet arrive; the game's light goes by it
DROP_DIP = [(20, 0.0), (22, 0.11), (25, 0.155), (34, -0.012), (44, 0.0)]  # frame, how far the knees give


def _between(keys, f):
    """A value between keys, eased, held before the first and after the last."""
    if f <= keys[0][0]:
        return keys[0][1]
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if f <= b:
            t = (f - a) / (b - a)
            return x + (y - x) * t * t * (3 - 2 * t)
    return keys[-1][1]


# The arms of the drop, one unbroken gesture: up, folded before the chest, at the sides. Each stage
# is (wrist from the shoulder in arm lengths: outward, ahead, up; hand lifted forward, hand turned
# inward, elbow outward: degrees). The second and fourth only guide the way between them.
DROP_ARMS = [
    (0.28, 0.12, 0.90, 165, 0, 0),
    (0.30, 0.56, 0.48, 130, 20, 14),
    (-0.30, 0.56, -0.28, 89, 72, 26),
    (0.08, 0.42, -0.72, 42, 25, 12),
    None,  # as in `stand`
]
DROP_SINK = (21, 60)  # the frames in which they go from the first to the last


def _curve(points, u):
    """A smooth curve through points (a natural cubic spline), at u from 0 to 1. It runs evenly:
    points lie on u as far apart as their first three values are in space."""
    import numpy as np
    P = np.array(points, float)
    at = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P[:, :3], axis=0), axis=1))])
    at /= at[-1]
    n, h = len(P), np.diff(at)
    A, b = np.eye(n), np.zeros_like(P)
    for i in range(1, n - 1):
        A[i, i - 1:i + 2] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((P[i + 1] - P[i]) / h[i] - (P[i] - P[i - 1]) / h[i - 1])
    M = np.linalg.solve(A, b)
    i = min(n - 2, int(np.searchsorted(at, u, side="right")) - 1)
    a, z = at[i + 1] - u, u - at[i]
    return (M[i] * a**3 + M[i + 1] * z**3) / (6 * h[i]) + (P[i] / h[i] - M[i] * h[i] / 6) * a + (P[i + 1] / h[i] - M[i + 1] * h[i] / 6) * z


def fold_arms(ctl, f, shift=(0, 0, 0), k=1.0):
    """The arms of the drop at one frame. After `stand`. `shift` is how far the shoulders have
    moved with the body."""
    B = lambda n: ctl.data.bones[n].matrix_local.translation.copy()
    hang = Vector((0.3, -0.12, -1)).normalized() * 0.965
    points = [v or (hang.x, -hang.y, hang.z, 0, 0, 0) for v in DROP_ARMS]
    # one breath: under way at once, never pausing, taking its time at the finish
    t = min(1.0, max(0.0, (f - DROP_SINK[0]) / (DROP_SINK[1] - DROP_SINK[0])))
    t = 1 - (1 - t) ** 1.3
    t = t * t * (3 - 2 * t)
    out, ahead, up, lift, inward, elbow = (float(v) for v in _curve(points, t))
    hands(ctl, 1 - t)  # spread at first; they close all the way down, into the loose cup
    for s, S, x in (("l", "L", 1), ("r", "R", -1)):
        shoulder, joint, wrist = B(f"GAME-upperarm_{s}"), B(f"GAME-lowerarm_{s}"), B(f"GAME-hand_{s}")
        reach = (joint - shoulder).length + (wrist - joint).length
        over = 0.07 * x * max(0.0, min(1.0, inward / 72))  # one forearm lies above the other, and before it
        way = Vector((out * x, -ahead - over, up + over))
        move(ctl, f"hand_ik.{S}", shoulder + way * reach - wrist + Vector(shift) * k)
        r = Matrix.Rotation(math.radians(-inward * x), 3, "Z") @ Matrix.Rotation(math.radians(-lift), 3, "X")
        h = ctl.pose.bones[f"hand_ik.{S}"]
        m = h.bone.matrix_local.to_3x3()
        h.rotation_quaternion = (m.inverted() @ r @ m @ h.rotation_quaternion.to_matrix()).to_quaternion()
        e = ctl.pose.bones[f"upper_arm_ik.{S}"]
        e.rotation_mode = "QUATERNION"
        e.rotation_quaternion = Quaternion((0, 1, 0), math.radians(elbow * x))


def drop(ctl, rig, k=1.0, last=72):
    """Coming home: the fall onto the pedestal of one's own torch room, from about 2 m, arms
    stretched up, and a landing that goes deep into the knees. Delight (its face, ears and hair,
    from gestures.json), the head tilted up; it lingers while the arms fold before the chest and
    sink to the sides, and the light fades."""
    import json
    from hairdo import roll_weights
    joy = json.loads(rig["gestures"])["delight"]
    ear, hair = joy["ears"], joy["hair"]
    act = _begin(ctl, rig, "drop", ["root", "torso", "chest", "head", "eye_common", "ear.L", "ear.R", *LOBES] + [f"{n}.{S}" for n in ("toe_ik", "upper_arm_ik") for S in "LR"])
    whole = (DROP_TOUCH - 1) / 30
    for f in range(1, last + 1):
        t = (f - 1) / 30
        glad = _between([(48, 1.0), (last - 2, 0.0)], f)
        up = _between([(48, 1.0), (last, 0.0)], f)  # the head
        loose = _between([(10, 1.0), (19, 0.0)], f)  # the feet, before the ground is there
        dip = _between(DROP_DIP, f)
        lean = 150 * max(0.0, dip)
        sway = math.sin(2 * math.pi * t / 1.7)
        body = (0, -lean * 0.0016, -dip)
        rest(ctl)
        stand(ctl, k)
        move(ctl, "root", (0, 0, 9.81 / 2 * max(0.0, whole ** 2 - t ** 2)))
        move(ctl, "torso", Vector(body) * k)
        move(ctl, "eye_common", (0, 0, 0.25 * up - dip * k))
        turn(ctl, "chest", ("X", lean - 5 * up))
        turn(ctl, "head", ("X", -lean * 0.8 - 16 * up), ("Y", 7 * sway * up), ("Z", 4 * math.sin(2 * math.pi * (t / 1.7 - 0.14)) * up))
        fold_arms(ctl, f, (0, body[1] - 0.005 * lean, body[2] - 0.0008 * lean), k)
        for S in "LR":
            foot = ctl.pose.bones[f"foot_ik.{S}"]
            foot.location += offset(foot, (0, 0, 0.055 * loose * k))
            turn(ctl, f"foot_ik.{S}", ("X", 26 * loose))
        beat = 2 * math.pi * ear["flutters"] / (joy["frames"]["hold"] / 30) * t
        ears(ctl, 0, ear["flare"] * glad, ear["flutter"] * glad * math.sin(beat), ear["flutter"] * 1.6 * glad * math.sin(beat - 1.13))
        key(ctl, f)
        wind = _between([(1, 0.7), (17, 0.9), (22, 0.6), (33, 0.0)], f)
        rolling = glad * _between([(20, 0.0), (34, 1.0)], f)
        face(rig, f, hairAlert=wind, **roll_weights(hair["hairRoll"] * rolling, t * hair["rolls"] / (joy["frames"]["hold"] / 30)),
             **{n: v * glad for n, v in joy["face"].items()})
    for at, much in ((23, 0.7), (56, 0.95)):
        for f, v in ((at - 4, 0), (at, much), (at + 4, 0)):
            face(rig, f, eyeBlinkLeft=v, eyeBlinkRight=v)
    rig.animation_data.action.name = rig.name + "_drop_face"
    return act


def idle(ctl, rig, k=1.0, frames=90):
    """Standing still with dignity: breath, a blink, a glance, a twitch of one ear."""
    act = bpy.data.actions.new(rig.name + "_idle")
    ctl.animation_data_create().action = act
    if rig.animation_data:
        rig.animation_data.action = None
    ctl["keyed"] = ["torso", "chest", "head", "ear.L", *LOBES] + [f"{b}.{S}" for S in "LR" for b in ("hand_ik", "foot_ik")]
    for i in range(7):
        f = 1 + round(i * (frames - 1) / 6)
        a = 2 * math.pi * i / 6
        rest(ctl)
        stand(ctl, k)
        move(ctl, "torso", (0.006 * math.sin(a), 0, -0.004 + 0.004 * math.cos(a)))
        turn(ctl, "chest", ("X", -1.3 * (1 - math.cos(a)) / 2))
        turn(ctl, "head", ("Z", 7 * math.sin(a)), ("X", 1.5 * math.sin(2 * a)))
        turn(ctl, "ear.L", ("Y", 9 if i == 4 else 0))
        for S, x, late in (("L", 1, 0.4), ("R", -1, 1.9)):  # the hanging hands turn a little, each in its own time
            h = ctl.pose.bones[f"hand_ik.{S}"]
            m, way = h.bone.matrix_local.to_3x3(), Vector((0.05 * x, -0.1, -1))
            swivel = Matrix.Rotation(math.radians(4.5 * math.sin(a - late)), 3, way)
            h.rotation_quaternion = (m.inverted() @ swivel @ m @ h.rotation_quaternion.to_matrix()).to_quaternion()
        for S, late in (("L", 0.6), ("R", 1.4)):  # never quite still at the tips
            for n, d in ((2, 2), (3, 5), (4, 8)):
                turn(ctl, f"lobe_0{n}.{S}", ("X", d * (math.sin(a - late) + math.sin(late))))
        key(ctl, f)
    for f, v in ((1, 0), (50, 0), (53, 1), (57, 0), (frames, 0)):
        face(rig, f, eyeBlinkLeft=v, eyeBlinkRight=v)
    rig.animation_data.action.name = rig.name + "_idle_face"
    return act
