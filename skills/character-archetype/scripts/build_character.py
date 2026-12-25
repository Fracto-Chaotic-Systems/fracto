"""Build one individual of an archetype in Blender, rigged and dressed.

    import build_character as bc
    bc.build(archetype_path, world=5, individual=1, location=(0, 0, 0))

Needs Blender 4.2+ with MPFB 2 and its system assets and faceunits01 packs.
See ../SKILL.md for the workflow and ../references/pipeline.md for the reasons.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

import archetype_core as core
import controls as ctl
import hairdo as hd
import mh_assets as mh
import shape_fields as sf
import strands as st
from bl_ext.blender_org.mpfb.services.humanservice import HumanService

ARKIT = """browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight
cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft
eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight
eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight
jawForward jawLeft jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight
mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft
mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight
mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft
mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight
noseSneerLeft noseSneerRight tongueOut""".split()

TEXTURES = None  # folder for generated textures; set by build()


# ---------------------------------------------------------------- shape

def shape(arch, g, k=None):
    """Base mesh deformed into this individual. Returns a dict of arrays.
    k: a fixed scale instead of the one that gives this individual its stature."""
    obj, B, groups = mh.load_base()
    # Template: an average human. Regions for garments and hair are chosen on it,
    # so they never move when an individual's proportions do.
    T = B.copy()
    mh.macro_shape(T, mh.TargetService.get_default_macro_info_dict())
    T[:, 2] -= T[mh.BODY, 2].min()

    m = arch["macro"]
    gender = 0.5 + 0.4 * (g["masc"] - g["fem"])
    P = B.copy()
    mh.macro_shape(P, {"gender": gender, "age": g["age"], "muscle": g["muscle"], "weight": g["weight"],
                       "proportions": g["proportions"], "height": m["height"], "cupsize": m["cupsize"],
                       "firmness": m["firmness"], "race": m["race"]})
    for name, w in core.target_weights(arch, g).items():
        mh.add_target(P, name, w)
    D = mh.arkit_deltas(ARKIT)
    faces = np.array(base_faces(obj, 0, 13380))
    sf.soften(P, T, np.unique(np.sort(np.concatenate([faces[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0), g["cheek.soft"])
    sf.lip_gap(P, T, g["lip.gap"])

    sf.eyes(P, D, groups, g["eye.scale"], g["eye.apart"])
    ear, lobe = sf.ears(P, D, groups, g["ear.scale"], g["ear.lobe"] * (0.3 + 0.9 * core.grown(g)),
                       g["ear.lobe_taper"] * (0.45 + 0.55 * core.grown(g)))
    sf.forehead(P, T, g["skull.forehead"], g["skull.height"], g["skull.breadth"])
    headw = sf.head(P, D, groups, g["head.scale"], g["head.forward"])
    strong = 1 + 0.6 * (g["muscle"] - 0.8)
    sf.nape(P, T, strong)
    handw = sf.hands(P, D, groups, g["hand.scale"])
    footw = sf.feet(P, D, groups, g["foot.scale"], g["foot.width"])
    body = P[mh.BODY]
    k = k or g["stature"] / (body[:, 2].max() - body[:, 2].min())
    ground = body[:, 2].min()
    P = (P - np.array([0, 0, ground])) * k
    D *= k
    P[groups["joint-ground"]] -= P[groups["joint-ground"]].mean(0)
    obj.data.vertices.foreach_set("co", P.reshape(-1))
    obj.data.update()
    return dict(obj=obj, T=T, P=P, D=D, groups=groups, ear=ear, lobe=lobe, head=headw, hand=handw, foot=footw, strong=strong, k=k, g=g)


# ---------------------------------------------------------------- skeleton

LOBE = 4  # joints in each earlobe
TOES = {"1": "toe_big", "2": "toe_index", "3": "toe_middle", "4": "toe_ring", "5": "toe_pinky"}


def skeleton(s, name):
    """Game skeleton (Unreal-style names) plus eyes, ears, forearm twist and toes.

    Returns the armature object and {bone: weight per base vertex}."""
    P, G = s["P"], s["groups"]
    rig = HumanService.add_builtin_rig(s["obj"], "game_engine", import_weights=False)
    rig.name = rig.data.name = name
    W = {b: w for b, w in mh.rig_weights("game_engine").items() if w.any()}
    full = mh.rig_weights("default")
    J = lambda n: Vector(sf.joint(P, G, n))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones

    def bone(n, head, tail, parent, roll_from=None):
        b = eb.new(n)
        b.head, b.tail, b.parent = head, tail, eb[parent]
        b.roll = 0
        if roll_from:
            b.align_roll(eb[roll_from].z_axis)
        return b

    for side, L, sign in (("l", "L", 1), ("r", "R", -1)):
        e = J(side + "-eye")
        bone("eye_" + side, e, e + Vector((0, -0.03, 0)), "head")
        # ear: root to middle, then the lobe
        v = np.nonzero((s["ear"] > 0.5) & (P[:, 0] * sign > 0))[0]
        lo, hi = P[v[np.argmin(P[v, 2])]], P[v[np.argmax(P[v, 2])]]
        inner = P[v[np.argsort(P[v, 0] * sign)[:40]]].mean(0)
        mid = P[v].mean(0)
        bone("ear_01_" + side, Vector(inner), Vector(mid) + Vector((sign * 0.012, 0.012, 0)), "head")
        # the lobe: a chain long and supple enough to curl, point and wrap
        we = s["ear"] * (P[:, 0] * sign > 0)
        v = v[s["lobe"][v] > 0.25]
        top = P[v[s["lobe"][v] < 0.42], 2].mean()
        t = np.clip((top - P[:, 2]) / (top - lo[2]), -1, 1)
        at = [Vector(np.average(P[v], axis=0, weights=np.exp(-(((t[v] - x) / 0.09) ** 2)) + 1e-9)) for x in np.arange(LOBE) / LOBE] + [Vector(lo)]
        for i in range(LOBE):
            bone(f"ear_lobe_0{i + 1}_{side}", at[i], at[i + 1], f"ear_lobe_0{i}_{side}" if i else "ear_01_" + side)
        x = np.where(we > 0, t * LOBE, -1)
        for i in range(-1, LOBE):  # each joint blends into the next half way along
            up = sf.smooth(i - 0.5, i + 0.5, x) if i >= 0 else 1
            down = 1 - sf.smooth(i + 0.5, i + 1.5, x) if i < LOBE - 1 else 1
            W[f"ear_lobe_0{i + 1}_{side}" if i >= 0 else "ear_01_" + side] = we * up * down
        # forearm twist: the wrist half of the forearm turns with the hand
        a, b = eb["lowerarm_" + side].head.copy(), eb["lowerarm_" + side].tail.copy()
        bone("lowerarm_twist_01_" + side, a.lerp(b, 0.5), b, "lowerarm_" + side, "lowerarm_" + side)
        u, d = full["lowerarm01." + L], full["lowerarm02." + L]
        f = np.divide(d, u + d, out=np.zeros(mh.N), where=(u + d) > 1e-6)
        whole = W["lowerarm_" + side]
        W["lowerarm_twist_01_" + side], W["lowerarm_" + side] = whole * f, whole * (1 - f)
        # toes: barefoot species, so every toe is its own two-bone chain
        ball = W["ball_" + side]
        for t, tn in TOES.items():
            last = "3" if t == "1" else "4"
            p1, p2, p3 = J(f"{side}-toe-{t}-1"), J(f"{side}-toe-{t}-2"), J(f"{side}-toe-{t}-{last}")
            bone(f"{tn}_01_{side}", p1, p2, "ball_" + side)
            bone(f"{tn}_02_{side}", p2, p3, f"{tn}_01_{side}")
            W[f"{tn}_01_{side}"] = full[f"toe{t}-1.{L}"]
            W[f"{tn}_02_{side}"] = full[f"toe{t}-2.{L}"] + (0 if t == "1" else full[f"toe{t}-3.{L}"])
            ball = ball - W[f"{tn}_01_{side}"] - W[f"{tn}_02_{side}"]
        W["ball_" + side] = np.clip(ball, 0, None)
    W["head"] = np.clip(W["head"] - s["ear"], 0, None)
    bpy.ops.object.mode_set(mode="OBJECT")
    total = sum(W.values())
    for b in W:
        W[b] = np.divide(W[b], total, out=np.zeros(mh.N), where=total > 1e-6)
    return rig, W


# ---------------------------------------------------------------- mesh output

def make(name, V, F, rig, weights=None, uv=None, color=None, material=None, keys=None, smooth=True, rigid=None):
    """Mesh object from arrays, skinned to rig. weights: {bone: per-vertex}."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(V.tolist(), [], [list(f) for f in F])
    if uv is not None:
        lay = me.uv_layers.new(name="UVMap")
        lay.data.foreach_set("uv", np.asarray(uv, np.float32).reshape(-1))
    if color is not None:
        c = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        rgba = np.ones((len(V), 4), np.float32)
        rgba[:, :3] = color
        c.data.foreach_set("color", rgba.reshape(-1))
        me.color_attributes.active_color_index = me.color_attributes.render_color_index = 0
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    rig.users_collection[0].objects.link(o)
    if material:
        me.materials.append(material)
    if rigid:
        weights = {rigid: np.ones(len(V))}
    for b, w in (weights or {}).items():
        idx = np.nonzero(w > 0.004)[0]
        if len(idx):
            vg = o.vertex_groups.new(name=b)
            q = np.round(w[idx], 3)
            for x in np.unique(q):
                vg.add(idx[q == x].tolist(), float(x), "REPLACE")
    if keys is not None:
        o.shape_key_add(name="Basis", from_mix=False)
        for n, d in zip(ARKIT, keys):
            if np.abs(d).max() > 2e-5:
                kb = o.shape_key_add(name=n, from_mix=False)
                kb.data.foreach_set("co", (V + d).astype(np.float32).reshape(-1))
                kb.value = 0
    o.parent = rig
    mod = o.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    return o


def subdivide(F, UV, pick, n):
    """One round of subdivision for the faces `pick` accepts; the faces around them
    gain a corner. New vertices are numbered from n. Returns faces, uvs and a
    function that carries any per-vertex array to the new vertices."""
    F = [list(f) for f in F]
    on = [bool(pick(f)) for f in F]
    edge, around, whole = {}, {}, {}
    for i, f in enumerate(F):
        for a in f:
            whole[a] = whole.get(a, True) and on[i]
        if on[i]:
            for a, b in zip(f, f[1:] + f[:1]):
                edge.setdefault((min(a, b), max(a, b)), []).append(i)
                around.setdefault(a, []).append(i)
    mix, spot = [], {}  # each new vertex as {old: weight}

    def add(key, parts):
        w = {}
        for vs, x in parts:
            for v in vs:
                w[v] = w.get(v, 0) + x / len(vs)
        spot[key] = n + len(mix)
        mix.append(w)

    for e, fs in edge.items():
        add(e, [(e, 0.5)] + [(F[i], 0.25) for i in fs] if len(fs) == 2 else [(e, 1.0)])
    for i, f in enumerate(F):
        if on[i]:
            add(("f", i), [(f, 1.0)])
    moved = {}
    for v, fs in around.items():
        if whole[v]:  # Catmull-Clark for the inside; the border stays put
            k = len(fs)
            ends = [e for e in edge if v in e]
            w = {v: (k - 3) / k}
            for i in fs:
                for u in F[i]:
                    w[u] = w.get(u, 0) + 1 / (k * k * 4)
            for e in ends:
                for u in e:
                    w[u] = w.get(u, 0) + 1 / (k * len(ends))
            moved[v] = w
    F2, UV2 = [], []
    for i, (f, q) in enumerate(zip(F, UV)):
        k = len(f)
        key = [(min(f[j], f[(j + 1) % k]), max(f[j], f[(j + 1) % k])) for j in range(k)]
        half = [((q[j][0] + q[(j + 1) % k][0]) / 2, (q[j][1] + q[(j + 1) % k][1]) / 2) for j in range(k)]
        if on[i]:
            mid = (sum(u[0] for u in q) / k, sum(u[1] for u in q) / k)
            for j in range(k):
                F2.append([f[j], spot[key[j]], spot[("f", i)], spot[key[j - 1]]])
                UV2.append([q[j], half[j], mid, half[j - 1]])
        else:
            g, r = [], []
            for j in range(k):
                g.append(f[j]), r.append(q[j])
                if key[j] in spot:
                    g.append(spot[key[j]]), r.append(half[j])
            F2.append(g), UV2.append(r)

    def carry(X, axis=0):
        X = np.moveaxis(np.asarray(X), axis, 0)
        old = X.copy()
        for v, w in moved.items():
            old[v] = sum(X[u] * x for u, x in w.items())
        new = [sum(X[u] * x for u, x in w.items()) for w in mix]
        return np.moveaxis(np.concatenate([old, np.array(new, X.dtype)]), 0, axis)

    return F2, UV2, carry


def refine_skin(s, F2, uv):
    """Finer faces where the shape asks for them: the earlobes, which curl, and twice along
    the spine of the neck and the collar bones. Returns faces, uvs, what carries any per-vertex
    array to the new vertices, and the same for the skin itself, on which the bones stand out."""
    lobe = s.get("lobe_cut", s["lobe"])[mh.BODY]
    zone = np.maximum(sf.spine_zone(s["T"][mh.BODY]), sf.clavicle_zone(s["T"][mh.BODY]))
    F2, uv, first = subdivide(F2, uv, lambda f: min(lobe[i] for i in f) > 0.22 or min(zone[i] for i in f) > 0.5, 13380)
    zone = first(zone)
    F2, uv, second = subdivide(F2, uv, lambda f: min(zone[i] for i in f) > 0.99, len(zone))
    carry = lambda X, axis=0: second(first(X, axis), axis)
    T = carry(s["T"][mh.BODY])

    def skin(V, s=s):
        V = carry(V)
        V[:, 1] += sf.vertebrae(T, s["strong"]) * s["k"]
        lean = 1 - 1.2 * (s["g"]["weight"] - 0.33)  # the less flesh, the more bone
        V += sf.clavicles(T, lean) * s["k"]
        return V

    return F2, uv, carry, skin


def image(path, colorspace="sRGB"):
    for i in bpy.data.images:
        if i.filepath and os.path.normcase(bpy.path.abspath(i.filepath)) == os.path.normcase(path):
            return i
    i = bpy.data.images.load(path)
    i.colorspace_settings.name = colorspace
    return i


def material(name, texture=None, normal=None, rough=0.6, metal=0.0, alpha=False, sss=0.0, vcol=True, coat=0.0, strength=0.6):
    """Shared material: texture x vertex colour. A whole population reuses these."""
    # known by its textures too: a name alone would bring back an outdated material
    made_of = "|".join([name] + [os.path.basename(t) for t in (texture, normal) if t])
    m = next((m for m in bpy.data.materials if m.get("made_of") == made_of), None)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m["made_of"] = made_of
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    if sss:
        b.inputs["Subsurface Weight"].default_value = sss
        b.inputs["Subsurface Radius"].default_value = (1.0, 0.35, 0.18)
        b.inputs["Subsurface Scale"].default_value = 0.008
    out = None
    if texture:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image(texture)
        out = t.outputs["Color"]
        if alpha:
            nt.links.new(t.outputs["Alpha"], b.inputs["Alpha"])
    if vcol:
        a = nt.nodes.new("ShaderNodeVertexColor")
        a.layer_name = "Col"
        if out:
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs["Factor"].default_value = 1
            nt.links.new(out, mix.inputs[6])
            nt.links.new(a.outputs["Color"], mix.inputs[7])
            out = mix.outputs[2]
        else:
            out = a.outputs["Color"]
    if out:
        nt.links.new(out, b.inputs["Base Color"])
    if normal:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = image(normal, "Non-Color")
        n = nt.nodes.new("ShaderNodeNormalMap")
        n.inputs["Strength"].default_value = strength
        nt.links.new(t.outputs["Color"], n.inputs["Color"])
        nt.links.new(n.outputs["Normal"], b.inputs["Normal"])
    return m


def cloth_textures(folder, size=512, threads=64):
    """Tileable hand-woven cloth: colour variation and normal map (Fracto original)."""
    col, nor = os.path.join(folder, "weave_color.png"), os.path.join(folder, "weave_normal.png")
    if os.path.exists(col) and os.path.exists(nor):
        return col, nor
    rng = np.random.default_rng(7)
    x = np.arange(size) / size * threads
    X, Y = np.meshgrid(x, x)
    ix, iy = X.astype(int), Y.astype(int)
    warp, weft = np.abs(np.sin(np.pi * X)), np.abs(np.sin(np.pi * Y))
    over = (ix + iy) % 2 == 0
    h = np.where(over, warp * (0.55 + 0.45 * weft), weft * (0.55 + 0.45 * warp))
    h *= np.where(over, rng.uniform(0.75, 1, threads)[ix], rng.uniform(0.75, 1, threads)[iy])
    tone = np.where(over, rng.uniform(0.86, 1, threads)[ix], rng.uniform(0.86, 1, threads)[iy]) * (0.72 + 0.28 * h)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.2
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2.2
    n = np.stack([-gx, -gy, np.ones_like(h)], 2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    for path, rgb in ((col, np.repeat(tone[..., None], 3, 2)), (nor, n * 0.5 + 0.5)):
        im = bpy.data.images.new("tmp", size, size)
        im.pixels.foreach_set(np.dstack([rgb, np.ones((size, size))]).astype(np.float32).reshape(-1))
        im.filepath_raw, im.file_format = path, "PNG"
        im.save()
        bpy.data.images.remove(im)
    return col, nor


# ---------------------------------------------------------------- garments

def relief(texture, folder, size=1024, strength=5.0):
    """Normal map from the fine light and dark of a skin photograph."""
    out = os.path.join(folder, os.path.basename(texture).rsplit(".", 1)[0] + "_relief.png")
    if os.path.exists(out):
        return out
    src = image(texture)
    w, h = src.size
    px = np.empty(w * h * 4, np.float32)
    src.pixels.foreach_get(px)
    lum = px.reshape(h, w, 4)[..., :3].mean(2)
    f = max(1, w // size)
    lum = lum[:h // f * f, :w // f * f].reshape(h // f, f, w // f, f).mean((1, 3))
    fy, fx = np.fft.fftfreq(lum.shape[0])[:, None], np.fft.rfftfreq(lum.shape[1])[None]
    r2 = fx**2 + fy**2
    pores = np.random.default_rng(5).normal(size=lum.shape)
    keep = lambda a, lo, hi: np.fft.irfft2(np.fft.rfft2(a) * (np.exp(-r2 / (2 * hi**2)) - np.exp(-r2 / (2 * lo**2))), s=a.shape)
    hgt = keep(lum, 0.012, 0.2)
    pore = keep(pores, 0.09, 0.2)
    hgt = np.clip(hgt, -0.06, 0.06) + pore / pore.std() * 0.0022
    gx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * strength * 2
    gy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * strength * 2
    n = np.stack([-gx, -gy, np.ones_like(hgt)], 2)
    n = n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
    im = bpy.data.images.new("tmp", lum.shape[1], lum.shape[0])
    im.pixels.foreach_set(np.dstack([n, np.ones(lum.shape)]).astype(np.float32).reshape(-1))
    im.filepath_raw, im.file_format = out, "PNG"
    im.save()
    bpy.data.images.remove(im)
    return out


def base_faces(obj, lo, hi):
    n = len(obj.data.polygons)
    vs = [tuple(p.vertices) for p in obj.data.polygons]
    return [f for f in vs if min(f) >= lo and max(f) < hi]


def face_normal(p):
    """Normal of a face, as long as twice its area. Right for any number of corners,
    also when some lie on a straight line, as they do beside a cut."""
    q = p - p[0]
    return np.cross(q, np.roll(q, -1, 0)).sum(0)


class Cloth:
    """A piece of cloth cut from the helper shells on the template body.

    Cutting happens in template space; the individual's shape, distance to the
    hems and skin weights ride along as vertex data and are interpolated."""

    def __init__(self, s, lo, hi, W):
        self.leg = False
        self.s, self.bones = s, [b for b in W if W[b][lo:hi].max() > 0.004]
        self.bm = bm = bmesh.new()
        self.final = bm.verts.layers.float_vector.new("final")
        self.deform = bm.verts.layers.deform.verify()
        faces = base_faces(s["obj"], lo, hi)
        used = sorted({i for f in faces for i in f})
        vmap = {}
        for i in used:
            v = bm.verts.new(s["T"][i])
            v[self.final] = s["P"][i]
            for k, b in enumerate(self.bones):
                if W[b][i] > 0.004:
                    v[self.deform][k] = W[b][i]
            vmap[i] = v
        for f in faces:
            bm.faces.new([vmap[i] for i in f])

    def cut(self, point, normal, region=lambda c: True):
        """Remove what lies on the normal's side of a plane, within a region."""
        point, normal = Vector(point), Vector(normal).normalized()
        faces = [f for f in self.bm.faces if region(f.calc_center_median())]
        geom = set(faces) | {e for f in faces for e in f.edges} | {v for f in faces for v in f.verts}
        bmesh.ops.bisect_plane(self.bm, geom=list(geom), plane_co=point, plane_no=normal, dist=1e-5)
        gone = [f for f in self.bm.faces if region(f.calc_center_median())
                and (f.calc_center_median() - point).dot(normal) > 0]
        bmesh.ops.delete(self.bm, geom=gone, context="FACES")

    def split(self, field):
        """Insert an edge line where a scalar field of the template is zero."""
        bm = self.bm
        val = {v: field(v.co) for v in bm.verts}
        new = set()
        for e in bm.edges[:]:
            a, b = e.verts
            if val[a] * val[b] < 0:
                _, v = bmesh.utils.edge_split(e, a, val[a] / (val[a] - val[b]))
                new.add(v)
        for f in bm.faces[:]:
            on = [v for v in f.verts if v in new]
            if len(on) == 2 and not bm.edges.get(on):
                bmesh.utils.face_split(f, on[0], on[1])

    def trim(self, field):
        """Cut away everything where the field is positive."""
        self.split(field)
        gone = [f for f in self.bm.faces if field(f.calc_center_median()) > 0]
        bmesh.ops.delete(self.bm, geom=gone, context="FACES")

    def subdivide(self):
        bmesh.ops.subdivide_edges(self.bm, edges=self.bm.edges[:], cuts=1, use_grid_fill=True)

    def refine(self, where):
        """Halve the edges of the faces that lie in a region."""
        bm = self.bm
        edges = {e for f in bm.faces if where(f.calc_center_median()) for e in f.edges}
        bmesh.ops.subdivide_edges(bm, edges=list(edges), cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])

    def arrays(self):
        bm = self.bm
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.verts.index_update()
        self.t = np.array([v.co[:] for v in bm.verts])
        self.v = np.array([v[self.final][:] for v in bm.verts])
        self.f = [[v.index for v in f.verts] for f in bm.faces]
        self.w = {b: np.array([v[self.deform].get(k, 0.0) for v in bm.verts]) for k, b in enumerate(self.bones)}
        self.edges = np.array([[v.index for v in e.verts] for e in bm.edges])
        self.rim = np.array([v.is_boundary for v in bm.verts])
        bm.free()
        return self

    def slide(self, lo, hi, W, move):
        """Move the finished cut over the shell without changing its faces: each
        point goes to `move(t)` on the template and takes the shape and the skin
        weights found there. One cut can so have any length."""
        self.cut_t = self.t.copy()
        if move is None:
            return
        s = self.s
        faces = base_faces(s["obj"], lo, hi)
        tri = np.array([t for f in faces for t in ([f[0], f[1], f[2]], [f[0], f[2], f[3]])])
        tree = BVHTree.FromPolygons([Vector(p) for p in s["T"][:hi]], [tuple(int(i) for i in t) for t in tri])
        t = move(self.t.copy())
        go = np.nonzero(np.abs(t - self.t).max(1) > 1e-7)[0]
        for i in go:
            hit, _, f, _ = tree.find_nearest(Vector(t[i]))
            a, b, c = s["T"][tri[f]]
            u, v, q = b - a, c - a, np.array(hit) - a
            uu, uv, vv, qu, qv = u @ u, u @ v, v @ v, q @ u, q @ v
            d = max(uu * vv - uv * uv, 1e-18)
            x, y = (vv * qu - uv * qv) / d, (uu * qv - uv * qu) / d
            bc = np.clip([1 - x - y, x, y], 0, 1)
            bc /= bc.sum()
            self.t[i] = np.array(hit)
            self.v[i] = bc @ s["P"][tri[f]]
            for k in self.bones:
                self.w[k][i] = bc @ W[k][tri[f]]

    def relax(self, times, keep_rim=True):
        n = len(self.v)
        deg = np.bincount(self.edges.reshape(-1), minlength=n)[:, None]
        for _ in range(times):
            a = np.zeros_like(self.v)
            np.add.at(a, self.edges[:, 0], self.v[self.edges[:, 1]])
            np.add.at(a, self.edges[:, 1], self.v[self.edges[:, 0]])
            step = 0.6 * (a / np.maximum(deg, 1) - self.v)
            nor = self.normals()  # only in and out: sliding would warp the hems
            step = nor * np.einsum("nc,nc->n", step, nor)[:, None]
            self.v = np.where((self.rim & keep_rim)[:, None], self.v, self.v + step)

    def normals(self):
        n = np.zeros_like(self.v)
        for f in self.f:
            n[f] += face_normal(self.v[f])
        return st.unit(n)

    def clear(self, tree, ease):
        """Push the cloth out to at least `ease` from the body."""
        n = self.normals()
        for i, p in enumerate(self.v):
            hit, hn, _, dist = tree.find_nearest(Vector(p))
            if hit is None:
                continue
            gap = (Vector(p) - hit).dot(hn)
            e = ease if np.isscalar(ease) else ease[i]
            if gap < e:
                self.v[i] = p + np.array((0.6 * hn + 0.4 * Vector(n[i])).normalized()) * (e - gap)


def cylinder_uv(c, shoulder, axis, tile=0.11):
    """Weave UVs in tiles: round and along the torso, legs and each sleeve."""
    uv = []
    mirror = np.array([-1, 1, 1])

    def wrap(points, turns):
        a = np.arctan2(points[0], -points[1])
        if a.max() - a.min() > math.pi:
            a = np.where(a < 0, a + 2 * math.pi, a)
        return turns * a / (2 * math.pi)

    a1 = np.cross(axis, [0, 1, 0])
    a1 /= np.linalg.norm(a1)
    a2 = np.cross(axis, a1)
    for f in c.f:
        t, v = c.t[f], c.v[f]
        x, z = t[:, 0].mean(), t[:, 2].mean()
        if abs(x) > 0.172 and z > 1.0:
            q = (t if x > 0 else t * mirror) - shoulder
            u, w = wrap((q @ a1, q @ a2), 3), q @ axis * 0.75 / tile
        elif z < 0.8 and c.leg:
            cx = math.copysign(0.11 + 0.06 * (0.87 - z) / 0.45, x)
            u, w = wrap((t[:, 0] - cx, t[:, 1] + 0.01), 4), v[:, 2] / tile
        else:
            u, w = wrap((v[:, 0], v[:, 1]), 9), v[:, 2] / tile
        uv += list(zip(u, w))
    return uv


def thicken(V, F, rim_edges, depth, rings=2):
    """Inner layer and hem faces, so cloth reads as cloth at every opening."""
    n = len(V)
    nor = np.zeros_like(V)
    for f in F:
        nor[f] += face_normal(V[f])
    V2 = np.concatenate([V, V - st.unit(nor) * depth])
    F2 = [list(f) for f in F]
    # only a band next to the rim needs an inside
    near = set(int(i) for e in rim_edges for i in e)
    for _ in range(rings):
        near |= {i for f in F if any(j in near for j in f) for i in f}
    F2 += [[j + n for j in reversed(f)] for f in F if all(j in near for j in f)]
    directed = {}
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]):
            directed[(a, b)] = True
    for a, b in rim_edges:
        a, b = int(a), int(b)
        if (a, b) not in directed:
            a, b = b, a
        F2.append([b, a, a + n, b + n])
    return V2, F2


CAPRI_WAIST, WAIST = 1.0, 0.985


def knots(x, old, new):
    """Piecewise linear map that carries the marks `old` to `new` (both rising)."""
    return np.interp(x, old, new) + np.where(x < old[0], x - old[0], 0) + np.where(x > old[-1], x - old[-1], 0)


COLLAR = {"seam": 0.024, "over": 0.006, "tall": 1.6, "inward": 0.12, "round": 7, "calm": 0.4e-4, "columns": 120, "rows": 9, "clear": 0.0125}


def sew_collar(c, neck, tw1, axis, centre, k, body):
    """The collar (user, 2026-12-25): a strip of its own, sewn on along the neckline. All
    round, it lies on the cloth where it starts and curves, without a crease, into the
    direction of the neck, clear of the skin. Joined to the bodice `c`; its faces are
    marked by a height of 99 in `cut_t`. How it is laid out depends on the cut alone."""
    phi = np.array([neck(p) for p in c.cut_t]) + COLLAR["seam"]
    seam = np.nonzero(np.abs(phi) < 1e-4)[0]
    mid, half = (c.cut_t[seam].max(0) + c.cut_t[seam].min(0)) / 2, np.ptp(c.cut_t[seam], axis=0) / 2
    around = lambda p: np.arctan2((p[:, 0] - mid[0]) / half[0], -(p[:, 1] - mid[1]) / half[1])
    a = around(c.cut_t[seam])
    order = np.argsort(a)
    seam, a = seam[order], a[order]

    def waves(a, n=COLLAR["round"]):
        return np.concatenate([[np.ones(len(a))]] + [[np.cos(i * a), np.sin(i * a)] for i in range(1, n + 1)]).T

    # an equal share of the seam for every seam vertex, so that dense places do not pull
    gap = np.linalg.norm(np.diff(c.cut_t[seam], axis=0, append=c.cut_t[seam[:1]]), axis=1)
    share = gap + np.roll(gap, 1) + 1e-5
    share = np.sqrt(share / share.sum())[:, None]
    base = waves(a)
    # and the quicker a wave, the less of it: an arc without corners
    quick = np.concatenate([[0]] + [[i**4] * 2 for i in range(1, COLLAR["round"] + 1)]) * COLLAR["calm"]
    solve = np.linalg.solve((base * share).T @ (base * share) + np.diag(quick), (base * share).T)

    def smooth(x, at):
        return waves(at) @ (solve @ (x * share))

    fine = np.linspace(-math.pi, math.pi, 1441)
    run = np.linalg.norm(np.diff(smooth(c.cut_t[seam], fine), axis=0), axis=1)
    run = np.concatenate([[0], np.cumsum(run)])
    n, m = COLLAR["columns"], COLLAR["rows"]
    at = np.interp(np.arange(n) / n * run[-1], run, fine)

    # which way the cloth runs to the opening, at each seam vertex
    grad = np.zeros_like(c.v)
    for f in c.f:
        if abs(phi[f]).max() > 0.03:
            continue
        for i, j, q in ((f[0], f[z], f[z + 1]) for z in range(1, len(f) - 1)):
            e1, e2 = c.v[j] - c.v[i], c.v[q] - c.v[i]
            w = np.cross(e1, e2)
            ww = w @ w
            if ww > 1e-18:
                grad[[i, j, q]] += (np.cross(e2, w) * (phi[j] - phi[i]) + np.cross(w, e1) * (phi[q] - phi[i])) / math.sqrt(ww)
    toward = st.unit(smooth(st.unit(grad[seam] + 1e-12), at))
    out = st.unit(smooth(c.normals()[seam], at))
    line, t0 = smooth(c.v[seam], at), smooth(c.t[seam], at)
    to = centre - line
    to = st.unit(to - axis * (to @ axis)[:, None])
    rise = st.unit(axis + COLLAR["inward"] * to)
    over, tall = COLLAR["over"] * k, tw1 * COLLAR["tall"] * k
    p = line - toward * over + out * 0.0022 * k
    rows, steps = [p], 24
    for i in range(m):
        for z in range(steps):
            q = (i + (z + 0.5) / steps) / m
            turn = sf.smooth(0.08, 0.6, q)
            p = p + st.unit(toward * (1 - turn) + rise * turn) * (over + tall) / (m * steps)
        rows.append(p)
    v = np.concatenate(rows)
    f = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(m) for j in range(n)]
    e = f[0]
    if np.cross(v[e[1]] - v[e[0]], v[e[3]] - v[e[0]]) @ out[0] < 0:
        f = [q[::-1] for q in f]
    # the strip lies over the cloth, never in it
    own = BVHTree.FromPolygons([Vector(x) for x in c.v], [tuple(q) for q in c.f])
    down = np.zeros((n, 3))
    for i in range(n):  # sewn on: the first row touches the cloth
        hit = own.find_nearest(Vector(v[i]))[0]
        down[i] = np.array(hit) + out[i] * 0.0030 * k - v[i]
    for _ in range(2):
        down = (np.roll(down, 1, 0) + 2 * down + np.roll(down, -1, 0)) / 4
    for i in range(m + 1):
        v[i * n:(i + 1) * n] += down
    for i in range(4 * n):
        hit, hn, _, dist = own.find_nearest(Vector(v[i]))
        if hit is not None and dist < 0.02:
            lift = 0.0028 * k - (Vector(v[i]) - hit).dot(Vector(out[i % n]))
            if lift > 0:
                v[i] += out[i % n] * lift
    # and it stands clear of the neck: where it would not, it leans further out
    lean = np.zeros(n)
    for i in range(3, m + 1):
        q = i / m
        for j in range(n):
            hit, hn, _, dist = body.find_nearest(Vector(v[i * n + j]))
            if hit is not None and dist < 0.06:
                lean[j] = max(lean[j], (COLLAR["clear"] * k * q - (Vector(v[i * n + j]) - hit).dot(hn)) / sf.smooth(0, 1, q))
    lean = np.max([np.roll(lean, z) for z in range(-4, 5)], 0)
    for _ in range(14):
        lean = (np.roll(lean, 1) + 2 * lean + np.roll(lean, -1)) / 4
    for i in range(1, m + 1):
        v[i * n:(i + 1) * n] -= to * (lean * sf.smooth(0, 1, i / m))[:, None]
    base0 = len(c.v)
    for b, w in c.w.items():
        x = np.clip(np.interp(at, np.concatenate([a - 2 * math.pi, a, a + 2 * math.pi]), np.tile(w[seam], 3)), 0, 1)
        for _ in range(3):
            x = (np.roll(x, 1) + 2 * x + np.roll(x, -1)) / 4
        c.w[b] = np.concatenate([w, np.tile(x, m + 1)])
    c.v = np.concatenate([c.v, v])
    c.t = np.concatenate([c.t, np.tile(t0, (m + 1, 1))])
    c.cut_t = np.concatenate([c.cut_t, np.full((len(v), 3), 99.0)])
    c.f = c.f + [[int(i) + base0 for i in q] for q in f]


TIE = {"angle": -58, "ends": ((0.76, -0.10, 0.0), (0.57, 0.15, 0.0045)), "narrow": 0.012, "broad": 0.027, "knot": 1.25}


def tie_sash(c, skirt, k):
    """The sash is tied at the right hip and its two ends hang down (user, 2026-12-25).
    The ends lie on the skirt and take their weights from it, so they swing as it does.
    `TIE`: where round the waist (degrees from the front, minus is the docent's right),
    then per end its length as a share of the skirt, its slant and its height over the skirt;
    half the width of an end at the knot and below; the size of the knot."""
    a = math.radians(TIE["angle"])
    out, up = np.array([math.sin(a), -math.cos(a), 0.0]), np.array([0.0, 0.0, 1.0])
    side = np.cross(up, out)
    mid = np.array([0, (c.v[:, 1].max() + c.v[:, 1].min()) / 2, 0])
    solid = lambda x: BVHTree.FromPolygons([Vector(p) for p in x.v], [tuple(int(i) for i in f) for f in x.f])
    sash, cloth = solid(c), solid(skirt)
    column = np.abs((c.v - mid) @ side) < 0.02
    column &= (c.v - mid) @ out > 0
    z0 = float((c.v[column, 2].max() + c.v[column, 2].min()) / 2)
    outside = lambda tree, u, z: tree.ray_cast(Vector(mid + side * u + up * z + out * 0.8), Vector(-out), 0.8)[0]
    p0 = np.array(outside(sash, 0.0, z0))
    # gathered toward the knot
    d = np.linalg.norm(c.v - p0, axis=1) / k
    pull = np.exp(-((d / 0.045) ** 2))
    c.v[:, 2] += (z0 - c.v[:, 2]) * 0.3 * pull
    c.v += out * (0.0016 * k * np.sin((c.v[:, 2] - z0) / k * 420) * pull)[:, None]

    parts = []  # vertices, faces, weights
    near = np.argsort(np.linalg.norm(c.v - p0, axis=1))[:8]
    hold = {b: float(w[near].mean()) for b, w in c.w.items()}
    # -- the knot: a loop of cloth drawn over the sash, with a few creases
    n, m, v = 20, 12, []
    for i in range(m + 1):
        lat = math.pi * (i / m - 0.5)
        for j in range(n):
            lon = 2 * math.pi * j / n
            bend = lambda x, e: math.copysign(abs(x) ** e, x)
            x, y, z = bend(math.cos(lat), 0.8) * bend(math.cos(lon), 0.8), bend(math.cos(lat), 0.8) * bend(math.sin(lon), 0.8), bend(math.sin(lat), 0.75)
            crease = 1 + 0.07 * math.sin(x * 9 + z * 2.2)
            v.append(p0 + k * TIE["knot"] * (side * (x * 0.0165 + z * 0.004) + up * z * 0.026 + out * (0.004 + y * 0.0135 * crease)))
    f = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(m) for j in range(n)]
    parts.append((np.array(v), f, {b: np.full(len(v), w) for b, w in hold.items()}))
    # -- the two ends
    drop = z0 - float(skirt.v[:, 2].min())
    rows, cols = 22, 9
    for share, slant, over in TIE["ends"]:
        long = drop * share
        q, w = np.linspace(0, 1, rows + 1), np.linspace(-1, 1, cols)
        wide = k * (TIE["narrow"] + (TIE["broad"] - TIE["narrow"]) * sf.smooth(0, 0.55, q))
        u = slant * q[:, None] * long + wide[:, None] * w[None]
        z = z0 - 0.012 * k - q[:, None] * long * (1 + 0.09 * w[None] * np.sign(slant))  # cut on the slant
        far = np.zeros(rows + 1)
        for i in range(rows + 1):
            hits = [outside(cloth, u[i, j], z[i, j]) for j in range(cols)]
            far[i] = max([(np.array(h) - mid) @ out for h in hits if h is not None], default=0)
        far[0] = max(far[0], (p0 - mid) @ out - 0.004 * k)
        far = np.maximum.accumulate(np.maximum(far, far[0] - 0.03 * k * sf.smooth(0, 0.3, q)))  # it falls straight, or rests on the skirt
        for _ in range(4):
            far[1:-1] = np.maximum(far[1:-1], (far[:-2] + 2 * far[1:-1] + far[2:]) / 4)
        folds = 0.0028 * k * np.cos(w[None] * 2.6 + 0.8 * np.sin(q[:, None] * 5)) * (1.5 - 0.7 * q[:, None])
        depth = far[:, None] + (0.0055 + over * sf.smooth(0, 0.2, q)[:, None]) * k + folds
        v = (mid[None, None] + side * u[..., None] + out * depth[..., None])
        v[..., 2] = z
        f = [[i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j] for i in range(rows) for j in range(cols - 1)]
        weights = {b: np.zeros((rows + 1, cols)) for b in {*hold, *skirt.w}}
        for i in range(rows + 1):
            by = np.argsort(np.linalg.norm(skirt.v - v[i, cols // 2], axis=1))[:10]
            free = float(sf.smooth(0.05, 0.3, q[i]))  # held by the knot, then by the skirt
            for b in weights:
                weights[b][i] = hold.get(b, 0) * (1 - free) + (float(skirt.w[b][by].mean()) if b in skirt.w else 0) * free
        parts.append((v.reshape(-1, 3), f, {b: x.reshape(-1) for b, x in weights.items()}))

    t0 = c.t[near[0]]
    for v, f, w in parts:
        i, j, q, z = f[len(f) // 2]
        if np.cross(v[j] - v[i], v[z] - v[i]) @ (v[i] - v.mean(0) if v is parts[0][0] else out) < 0:
            f = [x[::-1] for x in f]
        base, old = len(c.v), len(c.v)
        c.f = c.f + [[int(x) + base for x in y] for y in f]
        c.v = np.concatenate([c.v, v])
        c.t = np.concatenate([c.t, np.tile(t0, (len(v), 1))])
        for b in {*c.w, *w}:
            c.w[b] = np.concatenate([c.w.get(b, np.zeros(old)), w.get(b, np.zeros(len(v)))])
    c.cut_t = c.t


def garments(s, rig, W, tree):
    """Tunic (bodice, skirt, sash) and capri pants. Returns objects and
    the mask of body skin they hide."""
    g, T, P, k = s["g"], s["T"], s["P"], s["k"] * 1.0
    hue = s["hue"]
    main = np.array(core.hsv(hue + 8, g["cloth.s"], g["cloth.v"]))
    trim = np.array(core.hsv(hue, g["trim.s"], g["trim.v"]))
    dark = np.array(core.hsv(hue + 14, g["cloth.s"] * 0.9, g["capri.v"]))
    cloth = material("character_cloth", *cloth_textures(TEXTURES), rough=0.88)
    pieces = []
    sh, el = T[s["groups"]["joint-l-shoulder"]].mean(0), T[s["groups"]["joint-l-elbow"]].mean(0)
    wr = T[s["groups"]["joint-l-hand"]].mean(0)
    arm_len = np.linalg.norm(el - sh)
    ax = (el - sh) / arm_len
    fore = (wr - el) / np.linalg.norm(wr - el)

    def add(name, c, colour, band, inside=2):
        """Output the cloth. Faces whose centre satisfies `band` become a raised,
        separately coloured trim, so its edge is crisp without a texture."""
        uv = cylinder_uv(c, sh, ax)
        V, FF, UV, C, w = [], [], [], [], {b: [] for b in c.w}
        nor, base = c.normals(), 0
        starts = np.cumsum([0] + [len(f) for f in c.f])
        is_band = np.array([bool(band(c.cut_t[f].mean(0))) for f in c.f])
        for on, col, up in ((False, colour, 0.0), (True, trim, 0.0016)):
            pick = np.nonzero(is_band == on)[0]
            if not len(pick):
                continue
            used = np.array(sorted({i for q in pick for i in c.f[q]}))
            back = {int(i): j for j, i in enumerate(used)}
            f = [[back[i] for i in c.f[q]] for q in pick]
            fu = [uv[starts[q] + j] for q in pick for j in range(len(c.f[q]))]
            count = {}
            for q in f:
                for x, y in zip(q, q[1:] + q[:1]):
                    count.setdefault(tuple(sorted((x, y))), []).append(1)
            rim = [e for e, m in count.items() if len(m) == 1]
            v, f2 = thicken(c.v[used] + nor[used] * up, f, rim, 0.0045, inside)
            per = {}
            for q, face in enumerate(f):
                for i in face:
                    per.setdefault(i, None)
            q = 0
            for face in f:
                for i in face:
                    per[i] = fu[q]
                    q += 1
            fu += [per[i % len(used)] for face in f2[len(f):] for i in face]
            V.append(v)
            FF += [[i + base for i in face] for face in f2]
            UV += fu
            C.append(np.repeat(col[None], len(v), 0) * np.repeat([[1.0], [0.5]], len(used), 0))
            for b in c.w:
                w[b].append(np.tile(c.w[b][used], 2))
            base += len(v)
        o = make(name, np.concatenate(V), FF, rig, {b: np.concatenate(x) for b, x in w.items()}, UV, np.concatenate(C), cloth)
        pieces.append(o)
        return o

    def border(c):
        count = {}
        for f in c.f:
            for a, b in zip(f, f[1:] + f[:1]):
                e = tuple(sorted((a, b)))
                count[e] = count.get(e, 0) + 1
        c.border = {e for e, n in count.items() if n == 1}

    # With a pattern (a kit's reference genome) every docent's clothes are cut alike,
    # so that they share their faces, and are then slid to this docent's lengths.
    p0 = s.get("pattern") or g
    fixed = p0 is not g
    tw, tw1 = p0["trim.width"], g["trim.width"]

    # -- capri pants
    end, end1 = (0.36 - 0.13 * x["capri.length"] for x in (p0, g))
    c = Cloth(s, *mh.TIGHTS, W)
    c.leg = True
    c.cut((0, 0, CAPRI_WAIST), (0, 0, 1))
    c.cut((0, 0, end), (0, 0, -1))
    bmesh.ops.delete(c.bm, geom=[f for f in c.bm.faces if abs(f.calc_center_median().x) > 0.27 and f.calc_center_median().z > 0.7], context="FACES")
    c.bm.faces.ensure_lookup_table()
    bmesh.ops.bisect_plane(c.bm, geom=c.bm.verts[:] + c.bm.edges[:] + c.bm.faces[:], plane_co=(0, 0, end + tw), plane_no=(0, 0, 1))
    c.arrays()
    c.slide(*mh.TIGHTS, W, (lambda t: np.stack([t[:, 0], t[:, 1], knots(t[:, 2], [end, end + tw, 0.8], [end1, end1 + tw1, 0.8])], 1)) if fixed else None)
    border(c)
    # slim under the tunic, easy below it
    c.v += c.normals() * (0.004 + (g["capri.ease"] - 0.004) * sf.smooth(0.7, 0.56, c.t[:, 2]))[:, None] * k
    c.relax(7)
    knee = np.exp(-(((c.t[:, 2] - 0.45) / 0.1) ** 2))
    c.v += c.normals() * (0.004 * np.sin(c.t[:, 2] * 95 + c.t[:, 0] * 25) * knee)[:, None] * k
    c.clear(tree, 0.0035)
    add(rig.name + ".capri", c, dark, lambda p: p[2] < end + tw)

    # -- bodice with sleeves
    u, u1 = (0.35 + 0.62 * x["tunic.sleeve"] for x in (p0, g))
    c = Cloth(s, *mh.TIGHTS, W)
    c.cut((0, 0, 0.955), (0, 0, -1), lambda p: abs(p.x) < 0.27)
    for sign in (1, -1):
        m = np.array([sign, 1, 1])
        at = sh + ax * arm_len * u
        side = lambda p, sign=sign: p.x * sign > 0.17
        for d in (0, tw):
            q = (at - ax * d) * m
            if d:
                geom = c.bm.verts[:] + c.bm.edges[:] + c.bm.faces[:]
                bmesh.ops.bisect_plane(c.bm, geom=[x for x in geom if (x.co.x if isinstance(x, bmesh.types.BMVert) else sum(v.co.x for v in x.verts) / len(x.verts)) * sign > 0.17],
                                       plane_co=q, plane_no=ax * m)
            else:
                c.cut(q, ax * m, side)
    # neckline (user, 2026-12-24): from shoulder to shoulder, in front an arc like the profile of half
    # an almond, pointed where it meets the shoulders; behind, the tunic covers back and nape.
    # Signed distance (metres, about): positive inside the opening.
    seam = COLLAR["seam"]  # the collar is sewn on this far outside the opening
    wide, top_z = 0.138, 1.384  # half its width, and the height of the shoulders there
    deep = lambda x: 0.052 + 0.033 * x["tunic.neck"]
    low, low1 = top_z - deep(p0), top_z - deep(g)
    shell = T[mh.TIGHTS[0]:mh.TIGHTS[1]]
    at_x = np.linspace(0.07, 0.15, 9)  # where the ridge of the shoulder runs, from the neck outward
    ridge = [float(q[np.argsort(-q[:, 2])[:3], 1].mean()) for q in (shell[np.abs(np.abs(shell[:, 0]) - x) < 0.012] for x in at_x)]
    ridge = np.polyval(np.polyfit(at_x, ridge, 1), at_x)
    behind = lambda x: float(np.interp(abs(x), at_x, ridge))
    least = lambda a, b, k: -k * float(np.logaddexp(-a / k, -b / k))  # the smaller, without a corner

    def neck(p):
        if p[2] < 1.15 or abs(p[0]) > 0.24:
            return -1.0
        back = behind(p[0])
        arc = low + (top_z - low) * abs(p[0] / wide) ** 4.6  # full, since lowered arms draw its sides straight
        lean = 4.6 * (top_z - low) / wide * abs(p[0] / wide) ** 3.6
        front = least((p[2] - arc) / math.hypot(1, lean), back - p[1], 0.004)
        collar = p[2] - (1.406 + 0.038 * float(sf.smooth(back - 0.004, back + 0.03, p[1])))
        return -least(-front, -collar, 0.006)

    c.subdivide()
    c.refine(lambda p: abs(neck(p) + seam) < 0.02 and p[2] > 1.15)  # a clean line needs small faces
    c.trim(lambda p: neck(p) + seam)  # the collar starts a little way down the cloth and so covers the cut
    c.arrays()

    def fit_bodice(t):
        mirror = np.where(t[:, :1] < 0, [[-1.0, 1, 1]], [[1.0, 1, 1]])
        at = ((t * mirror - sh) @ ax) / arm_len
        out = t + mirror * ax * ((knots(at, [0.25, u - tw / arm_len, u], [0.25, u1 - tw1 / arm_len, u1]) - at) * arm_len * (np.abs(t[:, 0]) > 0.17))[:, None]
        near = sf.smooth(0.17, 0.13, np.abs(t[:, 0]))
        back = np.interp(np.abs(t[:, 0]), at_x, ridge)
        front = sf.smooth(back, back - 0.02, t[:, 1]) * near
        out[:, 2] += front * (knots(t[:, 2], [1.04, low - seam, low, top_z], [1.04, low1 - seam, low1, top_z]) - t[:, 2])
        return out

    c.slide(*mh.TIGHTS, W, fit_bodice if fixed else None)
    border(c)
    c.v += c.normals() * g["tunic.ease"] * k
    c.relax(6)
    sleeve = np.clip(((c.t * np.array([1, 1, 1]) * np.where(c.t[:, :1] < 0, [[-1, 1, 1]], [[1, 1, 1]]) - sh) @ ax) / arm_len, 0, 1.2)
    outer = np.abs(c.t[:, 0]) > 0.17
    c.v += c.normals() * (0.012 * sleeve * outer)[:, None] * k
    c.clear(tree, 0.0075)
    lip = np.array([neck(p) for p in c.cut_t]) + seam
    c.v -= c.normals() * (0.0035 * k * sf.smooth(-0.007, 0, lip))[:, None]  # stays under the collar when the arms move
    neck_at, head_at = (sf.joint(P, s["groups"], x) for x in ("neck", "head"))
    sew_collar(c, neck, tw1, st.unit(head_at - neck_at), neck_at, k, tree)
    along_arm = lambda p: ((np.array([abs(p[0]), p[1], p[2]]) - sh) @ ax) / arm_len
    add(rig.name + ".bodice", c, main, lambda p: p[2] > 50 or (abs(p[0]) > 0.17 and along_arm(p) > u - tw / arm_len), inside=6)  # one looks down behind the collar

    # -- skirt of the tunic, with its own bone chains
    hem, hem1 = (0.735 - 0.2 * x["tunic.length"] for x in (p0, g))
    c = Cloth(s, *mh.SKIRT, W)
    c.subdivide()
    c.subdivide()
    c.cut((0, 0, hem), (0, 0, -1))
    bmesh.ops.bisect_plane(c.bm, geom=c.bm.verts[:] + c.bm.edges[:] + c.bm.faces[:], plane_co=(0, 0, hem + tw), plane_no=(0, 0, 1))
    c.arrays()
    top = c.t[:, 2].max()
    c.slide(*mh.SKIRT, W, (lambda t: np.stack([t[:, 0], t[:, 1], knots(t[:, 2], [hem, hem + tw, top], [hem1, hem1 + tw1, top])], 1)) if fixed else None)
    border(c)
    f = np.clip((top - c.t[:, 2]) / (top - hem1), 0, 1)
    mid = np.array([0, c.v[:, 1].mean(), 0])
    r = (c.v - mid) * [1, 1, 0]
    ang = np.arctan2(r[:, 0], -r[:, 1])
    rad = np.linalg.norm(r, axis=1)
    fold = np.sin(ang * g["tunic.folds"]) + 0.5 * np.sin(ang * (g["tunic.folds"] * 2 - 3) + 1.3)
    grow = 1 + g["tunic.flare"] * 0.55 * f**1.2 + 0.06 * fold * sf.smooth(0.05, 1, f)
    c.v[:, :2] = mid[:2] + r[:, :2] * grow[:, None]
    c.v += st.unit(r) * 0.006
    c.clear(tree, 0.019)
    # taken in where the sash hides it, by more than the kit's error, so that it never comes through
    c.v -= st.unit(r) * (0.007 * k * sf.smooth(0.943, 0.962, c.t[:, 2]))[:, None]
    chains, hz = skirt_bones(rig, c, ang, f, mid)
    # skin: pelvis at the waist, the two nearest chains below it
    c.w = {"pelvis": 1 - sf.smooth(0.05, 0.3, f)}
    n = len(chains)
    a = (ang / (2 * math.pi) * n) % n
    i0 = np.floor(a).astype(int) % n
    t = a - np.floor(a)
    lower = sf.smooth(0.45, 0.8, f)
    for j, ch in enumerate(chains):
        near = np.where(i0 == j, 1 - t, 0) + np.where((i0 + 1) % n == j, t, 0)
        near = near * (1 - c.w["pelvis"])
        c.w[ch + "_01"], c.w[ch + "_02"] = near * (1 - lower), near * lower
    add(rig.name + ".skirt", c, main, lambda p: p[2] < hem + tw)
    skirt = c

    # -- sash over the join; plain cloth, since docents wear no jewellery
    c = Cloth(s, *mh.TIGHTS, W)
    c.cut((0, 0, WAIST + 0.034), (0, 0, 1))
    c.cut((0, 0, WAIST - 0.032), (0, 0, -1))
    bmesh.ops.delete(c.bm, geom=[q for q in c.bm.faces if abs(q.calc_center_median().x) > 0.25], context="FACES")
    c.subdivide()
    c.arrays()
    c.cut_t = c.t
    border(c)
    c.v += c.normals() * 0.02 * k
    c.relax(4)
    c.clear(tree, 0.0235)
    across = (c.t[:, 2] - WAIST) / 0.033
    c.v += c.normals() * (0.004 * np.cos(across * 1.4) + 0.0016 * np.sin(across * 9 + 3 * np.arctan2(c.v[:, 0], -c.v[:, 1])))[:, None]
    # an even edge, and room for the skirt under it when the legs move
    rims = c.edges[c.rim[c.edges].all(1)]
    for _ in range(6):
        a, n = np.zeros_like(c.v), np.bincount(rims.reshape(-1), minlength=len(c.v))[:, None]
        np.add.at(a, rims[:, 0], c.v[rims[:, 1]])
        np.add.at(a, rims[:, 1], c.v[rims[:, 0]])
        c.v = np.where(c.rim[:, None], c.v + 0.5 * (a / np.maximum(n, 1) - c.v), c.v)
    c.clear(BVHTree.FromPolygons([Vector(p) for p in skirt.v], [tuple(f) for f in skirt.f]), 0.0065 * k)
    tie_sash(c, skirt, k)
    add(rig.name + ".sash", c, trim * 0.7, lambda p: False, inside=4)

    # -- skin the cloth covers (template space, with a margin inside each hem)
    t = T[mh.BODY]
    along = (t * np.where(t[:, :1] < 0, [[-1, 1, 1]], [[1, 1, 1]]) - sh) @ ax / arm_len
    arm = np.abs(t[:, 0]) > 0.17
    margin = 0.035
    if fixed:  # one body for all: hide only what even the shortest clothes cover
        end, u, low = 0.36, 0.35 + 0.62 * 0.1, top_z - 0.085
    hidden = (t[:, 2] > end + margin) & (t[:, 2] < 0.97) & (np.abs(t[:, 0]) < 0.27)
    hidden |= (t[:, 2] > 0.95) & (t[:, 2] < 1.40) & ~arm & np.array([neck(p) < -0.028 - 0.017 * float(sf.smooth(0.13, 0.10, abs(p[0]))) for p in t])  # room to look down behind the collar; none at the folds of the arms
    hidden |= arm & (t[:, 2] > 1.1) & (along < u - 0.16)
    hidden &= s["hand"][mh.BODY] < 0.01
    return pieces, hidden


def skirt_bones(rig, c, ang, f, mid):
    names = ["tunic_front", "tunic_front_l", "tunic_side_l", "tunic_back_l", "tunic_back", "tunic_back_r", "tunic_side_r", "tunic_front_r"]
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones

    def at(a, level):
        d = np.abs((ang - a + math.pi) % (2 * math.pi) - math.pi) * 0.4 + np.abs(f - level)
        return Vector(c.v[np.argsort(d)[:6]].mean(0))

    for i, n in enumerate(names):
        a = (i / 8 * 2 * math.pi + math.pi) % (2 * math.pi) - math.pi
        p0, p1, p2 = at(a, 0.12), at(a, 0.55), at(a, 1.0)
        for part, h, t, parent in (("_01", p0, p1, "pelvis"), ("_02", p1, p2, n + "_01")):
            b = eb.new(n + part)
            b.head, b.tail, b.parent = h, t, eb[parent]
            b.align_roll(Vector((math.sin(a), -math.cos(a), 0)))
    bpy.ops.object.mode_set(mode="OBJECT")
    return names, None


# ---------------------------------------------------------------- skin and hair

def occlusion(tree, V, N, which, reach, rays=20):
    """How open the surface is around each vertex, 0..1 (nostrils, ears, creases)."""
    rng = np.random.default_rng(3)
    d = st.unit(rng.normal(size=(rays, 3)))
    out = np.ones(len(V))
    for i in which:
        n, hit = N[i], 0
        p = Vector(V[i] + n * 0.0008)
        for q in d:
            q = q if q @ n > 0 else -q
            if tree.ray_cast(p, Vector(q), reach)[0] is not None:
                hit += 1
        out[i] = 1 - hit / rays
    return out


def even_skin(s, path, folder):
    """The skin photograph with its broad light and dark taken out: face, neck,
    limbs, ears and shaved scalp all get the face's tone; pores, lines and the
    colour of the lips stay. Made once per photograph."""
    out = os.path.join(folder, os.path.basename(path).rsplit(".", 1)[0] + "_even.png")
    if os.path.exists(out):
        return out
    im = image(path)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    lin = px.reshape(h, w, 4)[..., :3].astype(np.float64) ** 2.2
    n = 1024
    f = w // n
    small = lin[:n * f, :n * f].reshape(n, f, n, f, 3).mean((1, 3))
    me, T, G = s["obj"].data, s["T"], s["groups"]
    uvl = me.uv_layers.active.data
    skip = np.zeros(len(T), bool)  # not skin tone: lips, lids, nails, brows, inside the mouth
    for g in ("lips", "fingernails", "toenails"):
        skip[G[g]] = True
    for side in "lr":
        skip |= np.linalg.norm(T - sf.joint(T, G, side + "-eye"), axis=1) < 0.021
    skip |= (np.abs(T[:, 0]) < 0.06) & (T[:, 1] < -0.09) & (T[:, 2] > 1.565) & (T[:, 2] < 1.582)
    skip |= (np.abs(T[:, 0]) < 0.03) & (T[:, 1] > -0.142) & (T[:, 1] < -0.02) & (np.abs(T[:, 2] - 1.49) < 0.02)
    face = (np.abs(T[:, 0]) < 0.05) & (T[:, 1] < -0.1) & (T[:, 2] > 1.50) & (T[:, 2] < 1.60)
    # islands of the unwrapping, so that no neighbour's tone leaks across a gap
    polys = [p for p in me.polygons if max(p.vertices) < 13380]
    uvs = [np.array([uvl[l].uv[:] for l in p.loop_indices]) for p in polys]
    parent = {}

    def find(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    keys = [[(round(u[0], 5), round(u[1], 5)) for u in q] for q in uvs]
    for k in keys:
        for other in k[1:]:
            parent[find(other)] = find(k[0])
    island = np.full((n, n), -1)
    use = np.zeros((n, n), bool)
    isface = np.zeros((n, n), bool)
    names = {}
    for p, q, k in zip(polys, uvs, keys):
        i = names.setdefault(find(k[0]), len(names))
        x0, y0 = np.floor(q.min(0) * n - 0.5).astype(int)
        x1, y1 = np.ceil(q.max(0) * n + 0.5).astype(int)
        X, Y = np.meshgrid(np.arange(max(x0, 0), min(x1, n - 1) + 1), np.arange(max(y0, 0), min(y1, n - 1) + 1))
        c = np.stack([(X + 0.5) / n, (Y + 0.5) / n], -1)
        r = np.roll(q, -1, 0)
        side = [(b[0] - a[0]) * (c[..., 1] - a[1]) - (b[1] - a[1]) * (c[..., 0] - a[0]) for a, b in zip(q, r)]
        inside = np.all([z >= -1e-7 for z in side], 0) | np.all([z <= 1e-7 for z in side], 0)
        v = list(p.vertices)
        island[Y[inside], X[inside]] = i
        use[Y[inside], X[inside]] = not skip[v].any()
        isface[Y[inside], X[inside]] = face[v].all() and not skip[v].any()
    want = np.median(small[isface], 0)
    fy, fx = np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None]

    def blur(a, sigma):
        return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * sigma) ** 2 * (fx**2 + fy**2)), s=(n, n))

    gain = np.ones((n, n, 3))
    for i in range(len(names)):
        here = island == i
        m = (here & use).astype(float)
        if m.sum() < 30:
            continue
        near, far = blur(m, 11), blur(m, 60)
        grown = blur(here.astype(float), 3) > 0.02  # a margin, for filtering at the seams
        for ch in range(3):
            a = blur(small[..., ch] * m, 11) / np.maximum(near, 1e-4)
            b = blur(small[..., ch] * m, 60) / np.maximum(far, 1e-4)
            t = np.clip(near / 0.12, 0, 1)
            tone = a * t + np.where(far > 1e-3, b, small[..., ch][here & use].mean()) * (1 - t)
            fill = grown & ((island == i) | (island < 0))
            gain[..., ch][fill] = np.clip(want[ch] / np.maximum(tone, 0.01), 0.3, 4)[fill]
    big = np.repeat(np.repeat(gain, f, 0), f, 1)
    even = np.clip(lin[:n * f, :n * f] * big, 0, 1)
    even[np.repeat(np.repeat(island < 0, f, 0), f, 1)] = want  # no pale line along the seams
    even = even ** (1 / 2.2)
    new = bpy.data.images.new("tmp", n * f, n * f)
    new.pixels.foreach_set(np.dstack([even, np.ones(even.shape[:2])]).astype(np.float32).reshape(-1))
    new.filepath_raw, new.file_format = out, "PNG"
    new.save()
    bpy.data.images.remove(new)
    return out


def match_ears(s, path):
    """What is left to correct on the ears, where the photograph changes too
    quickly for even_skin: a multiplier per body vertex toward the cheeks' tone."""
    im = image(path)
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[..., :3]
    me = s["obj"].data
    vi, uv = np.empty(len(me.loops), int), np.empty(len(me.loops) * 2)
    me.loops.foreach_get("vertex_index", vi)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    at = np.zeros((13380, 2))
    at[vi[vi < 13380]] = uv[vi < 13380]
    T, ear = s["T"][mh.BODY], s["ear"][mh.BODY]
    cheek = (np.abs(np.abs(T[:, 0]) - 0.05) < 0.012) & (T[:, 1] < -0.09) & (np.abs(T[:, 2] - 1.51) < 0.015)
    r = 9
    X, Y = np.clip((at[:, 0] * w).astype(int), r, w - r - 1), np.clip((at[:, 1] * h).astype(int), r, h - r - 1)
    lin = np.mean([px[Y + a, X + b] for a in range(-r, r + 1, 3) for b in range(-r, r + 1, 3)], 0) ** 2.2
    gain = np.clip(np.median(lin[cheek], 0) / np.maximum(lin, 0.02), 0.6, 1.25)
    return 1 + np.clip(ear * 2, 0, 1)[:, None] * (gain - 1)


def brow_distance(s, V):
    """How far each body vertex is from the brows (a fitted MakeHuman brow strip)."""
    brow = mh.Part("eyebrows", "eyebrow008").fit(s["P"])
    kd = KDTree(len(brow))
    for i, p in enumerate(brow):
        kd.insert(p, i)
    kd.balance()
    return np.array([kd.find(Vector(p))[2] if t[2] > 1.53 and t[1] < -0.09 else 1 for p, t in zip(V, s["T"][mh.BODY])])


def skin_colour(s, tree, V, N, hidden):
    g, T = s["g"], s["T"][mh.BODY]
    s["tint"] = tint = np.array(core.hsv(g["skin.h"], g["skin.s"], g["skin.v"]))
    c = np.repeat(tint[None], len(V), 0)
    masks = s["masks"] = {}  # where each layer of colour lies (a kit paints with them)
    # one skin from head to toe; only the nose, the cheeks and faintly the ears are warmer
    warm = 0.04 * s["ear"][mh.BODY]
    nose = np.array([0, -0.165, 1.52])
    warm = np.maximum(warm, np.exp(-((np.linalg.norm(T - nose, axis=1) / 0.022) ** 2)))
    for x in (0.045, -0.045):
        warm = np.maximum(warm, 0.7 * np.exp(-((np.linalg.norm(T - np.array([x, -0.13, 1.51]), axis=1) / 0.02) ** 2)))
    masks["warm"] = warm
    a = np.clip(warm * g["blush"], 0, 1)[:, None]
    c = c * (1 - a) + c * np.array([1.12, 0.66, 0.6]) * a
    nails = np.zeros(len(V), bool)
    for n in ("fingernails", "toenails"):
        nails[s["groups"][n]] = True
    masks["nails"] = nails * 1.0
    c[nails] = c[nails] * 0.5 + np.array([0.5, 0.38, 0.3]) * 0.5 * g["skin.v"]
    if not g["hair.bald"]:  # the scalp under the hair is shaded with it
        cover = np.zeros(len(V))
        cover[s["groups"]["scalp"][s["groups"]["scalp"] < 13380]] = 1
        ed = s["edges"]
        deg = np.bincount(ed.reshape(-1), minlength=len(V))
        for _ in range(2):
            a = np.zeros(len(V))
            np.add.at(a, ed[:, 0], cover[ed[:, 1]])
            np.add.at(a, ed[:, 1], cover[ed[:, 0]])
            cover = np.minimum(cover, a / np.maximum(deg, 1))
        masks["scalp"] = cover
        root = np.array(core.hsv(g["hair.h"], g["hair.s"], g["hair.v"] * (0.4 + 0.35 * g["hair.v"])))
        c = c * (1 - 0.9 * cover[:, None]) + root * 0.9 * cover[:, None]
    c *= match_ears(s, s["even"])
    s["brow_distance"] = brow_distance(s, V)  # the skin under the brows takes their shade
    under = 0.6 * sf.smooth(1.1, 0.35, s["brow_distance"] / (0.0065 * s["k"] * g["head.scale"])) * sf.smooth(0.009, 0.016, np.abs(T[:, 0]))
    masks["brow"] = under
    c = c * (1 - under[:, None]) + np.array(core.hsv(g["hair.h"], g["hair.s"], g["hair.v"] * 0.7)) * under[:, None]
    show = np.nonzero(~hidden)[0]
    # only close creases are painted (nostrils, between fingers); wider shade is the light's work
    ao = occlusion(tree, V, N, show, 0.016 * s["k"] / 0.75)
    deep = 0.25 + 0.4 * s["ear"][mh.BODY]
    masks["open"] = deep + (1 - deep) * np.clip(ao / 0.8, 0, 1) ** 1.2
    c *= masks["open"][:, None]
    return np.clip(c, 0, 1.0)


def hair(s, rig, W, V, N, F, hidden, cloth):
    """Brows, lashes, body hair and scalp, all rooted on the body surface."""
    g = s["g"]
    rng = np.random.default_rng(abs(hash_int(s["name"])))
    colour = np.array(core.hsv(g["hair.h"], g["hair.s"], g["hair.v"]))
    F = np.array(F)
    tri = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])
    P, T, k = s["P"], s["T"], s["k"]
    tc = T[tri].mean(1)
    cov = hidden[tri].all(1)
    body = {b: w[mh.BODY] for b, w in W.items() if w[mh.BODY].max() > 0.004}
    wt = lambda names: sum(body[b][tri].mean(1) for b in names if b in body)
    out = []  # vertices, faces, root base vertex, colour

    def emit(pos, f, dirs, length, width, segs, tone=(0.75, 1.15), **kw):
        near = tri[f][np.arange(len(f)), np.argmax(emit.bc, 1)]
        n = st.unit(np.einsum("nkc,nk->nc", N[tri[f]], emit.bc))
        v, fc, root, along = st.ribbons(rng, pos, n, dirs, length, width, segs, **kw)
        shade = rng.uniform(*tone, len(pos))[root] * (0.62 + 0.5 * along)
        out.append((v, fc, near[root], colour[None] * shade[:, None]))

    dist = s["brow_distance"]
    dens = np.clip(1 - dist[tri].mean(1) / (0.0065 * k * g["head.scale"]), 0, 1)
    dens *= sf.smooth(0.009, 0.016, np.abs(tc[:, 0]))  # two brows, not one
    pos, f, emit.bc = st.sample(rng, V, tri, dens, 2.6 * g["brow.count"])
    sx = np.sign(pos[:, 0])
    x0, x1 = np.abs(pos[:, 0]).min(), np.abs(pos[:, 0]).max()
    q = (np.abs(pos[:, 0]) - x0) / (x1 - x0)
    dirs = np.stack([sx * (0.7 + 0.6 * q), np.full(len(q), -0.1), 0.42 - 0.75 * q], 1)
    stray, high = rng.normal(0, 1, (len(q), 3)), rng.normal(0, 1, len(q))
    long = g["brow.length"] * (0.7 + 0.6 * core.grown(g)) * rng.uniform(0.6, 1.15, len(q)) * (0.8 + 0.3 * q)
    # slicked along the brow at rest; the same strands stand and scatter in alarm
    seed = rng.bit_generator.state
    emit(pos, f, dirs + 0.3 * stray, long, 0.0019, 4, lift=np.clip(0.5 + 0.12 * high, 0.05, 0.9), droop=0.1, curl=0.6)
    wild = out.pop()[0]
    rng.bit_generator.state = seed
    emit(pos, f, dirs + 0.07 * stray, long, 0.0019, 4, lift=np.clip(g["brow.lift"] + 0.03 * high, 0.03, 0.9), droop=0.2, curl=0.06)
    flat = out[-1][0]
    skin = BVHTree.FromPolygons([Vector(p) for p in V], [tuple(int(i) for i in f) for f in F])
    for i in range(len(flat)):  # lying strands rest on the brow, never in it
        if i % 9 < 2:
            continue  # the root pair stays planted
        p = Vector(flat[i])
        hit, n, _, _ = skin.find_nearest(p)
        gap = (p - hit).dot(n)
        if gap < 0.0010:
            flat[i] += np.array(n) * (0.0010 - gap + 0.0016 * (i // 9 % 5) / 4)
    wild = wild - flat

    # lashes: along the outer lid edge, from the lash helper strips
    for side, sign in (("l", 1), ("r", -1)):
        eye = sf.joint(P, s["groups"], side + "-eye")
        strip = s["groups"][f"helper-{side}-eyelashes-2"]
        pts = P[strip]
        rootp = pts[np.linalg.norm(pts - eye, axis=1) < np.percentile(np.linalg.norm(pts - eye, axis=1), 45)]
        pick = rootp[rng.integers(0, len(rootp), 46)] + rng.normal(0, 0.0007, (46, 3))
        lk = KDTree(len(V))
        idx = np.nonzero(np.linalg.norm(V - eye, axis=1) < 0.05)[0]
        for i in idx:
            lk.insert(V[i], int(i))
        lk.balance()
        near = np.array([lk.find(Vector(p))[1] for p in pick])
        away = st.unit(pick - eye)
        v, fc, root, along = st.ribbons(rng, pick, away, np.array([0, -0.3, 1.0]) + away * [1.2, 0, 0], 0.008, 0.0011, 3, lift=0.6, droop=-0.5)
        out.append((v, fc, near[root], np.full((len(v), 3), 0.02) + colour * 0.12))

    # body hair: how much is a gene; where is anatomy
    amount = g["bodyhair"]
    if amount > 0:
        zone = np.zeros(len(tri))
        for side in "lr":
            zone += 1.0 * wt([f"lowerarm_{side}", f"lowerarm_twist_01_{side}"]) + 1.1 * wt([f"calf_{side}"])
            zone += 0.45 * wt([f"hand_{side}"]) * (N[tri].mean(1)[:, 2] > 0.1) + 0.3 * wt([f"upperarm_{side}"])
            zone += 0.6 * wt([f"foot_{side}"]) * (N[tri].mean(1)[:, 2] > 0.35)
        chest = np.exp(-((tc[:, 0] / 0.09) ** 2)) * np.exp(-(((tc[:, 2] - 1.3) / 0.09) ** 2)) * (tc[:, 1] < -0.03)
        zone += 1.6 * chest
        zone *= ~cov * (tc[:, 2] < 1.38)  # never on the neck or face
        pos, f, emit.bc = st.sample(rng, V, tri, zone, 3400 * amount)
        t = T[mh.BODY][tri[f]].mean(1)
        down = np.array([0, 0, -1.0]) + np.stack([np.sign(t[:, 0]) * 0.45, np.full(len(t), 0.1), np.zeros(len(t))], 1)
        fur = colour * 0.6 + s["tint"] * 0.4  # fine hair lets the skin through
        emit(pos, f, down + rng.normal(0, 0.25, (len(f), 3)), 0.02 * rng.uniform(0.6, 1.2, len(f)) * (0.7 + 0.5 * amount), 0.0009, 2,
             lift=0.16, droop=0.2, curl=0.3)
        out[-1] = out[-1][:3] + (out[-1][3] / colour * fur,)

    # every entry so far belongs wholly to its root and is lit by the skin there
    out = [(v, fc, r, c, N[r], np.zeros(len(v))) for v, fc, r, c in out]
    fixed, states = 0, {}
    if not g["hair.bald"]:
        fixed = sum(len(x[0]) for x in out)
        grown, states = hairstyle(s, V, N, F, tri, tc, cov, cloth, rng, colour)
        out += grown

    vs, fs, roots, cs, ns, ends, base = [], [], [], [], [], [], 0
    for v, fc, r, c, nn, end in out:
        vs.append(v), roots.append(r), cs.append(c), ns.append(nn), ends.append(end)
        fs += [[i + base for i in q] for q in fc]
        base += len(v)
    v, r, c, nn, end = (np.concatenate(x) for x in (vs, roots, cs, ns, ends))
    # long hair: held by the head above the collar, resting on the torso below it
    chin, collar = sf.joint(P, s["groups"], "neck")[2] + 0.05 * k, sf.joint(P, s["groups"], "l-clavicle")[2]
    rest = np.nonzero(end)[0]
    lie = np.zeros(len(v))
    lie[rest] = sf.smooth(chin, collar, v[rest, 2])
    torso = np.nonzero((T[mh.BODY][:, 2] > 0.95) & (T[mh.BODY][:, 2] < 1.4) & (np.abs(T[mh.BODY][:, 0]) < 0.12))[0]  # not the arms
    kd = KDTree(len(torso))
    for i in torso:
        kd.insert(V[i], int(i))
    kd.balance()
    near = r.copy()
    for i in np.nonzero(lie > 0)[0]:
        near[i] = kd.find(v[i])[1]
    skin = {b: w[r] * (1 - lie) + w[near] * lie for b, w in body.items()}
    move = s["D"][:, r] * np.where(end > 0, 0, 1)[None, :, None]
    m = material("character_hair", rough=0.62)
    o = make(rig.name + ".hair", v, fs, rig, skin, color=np.clip(c, 0, 1), material=m, keys=move)
    for n, d in (states or {"hairAlert": 0}).items():
        full = v.copy()
        full[fixed:] += d
        if n == "hairAlert":
            full[:len(wild)] += wild  # the brows come first in the mesh
        o.shape_key_add(name=n, from_mix=False).data.foreach_set("co", full.astype(np.float32).reshape(-1))
        o.data.shape_keys.key_blocks[n].value = 0
    # light the strands like the surface they grow from, so they read as soft
    own = np.empty(len(v) * 3)
    o.data.vertices.foreach_get("normal", own)
    own = own.reshape(-1, 3)
    own *= np.where(np.einsum("nc,nc->n", own, nn) < 0, -1, 1)[:, None]
    o.data.normals_split_custom_set_from_vertices(st.unit(nn * 0.72 + own * 0.38).tolist())
    return o


def hairstyle(s, V, N, F, tri, tc, cov, cloth, rng, colour):
    """Head hair of this docent. The style is from the inventory; its length,
    volume come with age; the rest
    is this individual's own. Returns the parts for the mesh and its states."""
    g, T, G = s["g"], s["T"][mh.BODY], s["groups"]
    size, old = g["stature"] / 1.3, core.grown(g)
    own = dict(hd.DEFAULT, **s["inventory"][g["hair.style"]])
    side = 1 if g["hair.part"] < 0 else -1
    own["lean"] = own["lean"] * side + g["hair.lean"]
    own["swirl"] *= side
    for k in ("wave", "curl", "flick"):
        own[k] = max(0.0, own[k] + g["hair." + k] * (1.6 if k == "curl" else 1))
    own["out"] += g["hair.out"]
    # grows all through life: a young docent's hair is close, an elder's a mane
    L = (0.085 + 0.27 * old) * size * own["length"] * g["hair.length"]
    vol = (0.014 + 0.026 * old) * size * own["volume"] * g["hair.volume"]
    own["gravity"] *= 0.85 + 0.45 * old
    mark = lambda x, y, z: V[np.argmin(np.linalg.norm(T - np.array([x, y, z]), axis=1))]
    ears = []
    for sign in (1, -1):
        e = G["ears"][T[G["ears"], 0] * sign > 0]
        lo, hi = V[e].min(0), V[e].max(0)
        ears.append(((lo + hi) / 2, (hi - lo) * np.array([0.6, 0.76, 0.66])))
    verts, faces = [Vector(p) for p in V], [tuple(f) for f in F]
    for o in cloth:
        if o.name.endswith(".bodice"):
            n0 = len(verts)
            verts += [v.co.copy() for v in o.data.vertices]
            faces += [tuple(i + n0 for i in p.vertices) for p in o.data.polygons]
    crown = mark(0, -0.02, 1.667)
    centre = (crown + mark(0, 0.02, 1.5)) / 2
    R0 = np.linalg.norm(crown - centre)
    body = hd.Body(BVHTree.FromPolygons(verts, faces), ears, mark(0.07, -0.055, 1.56)[1], mark(0.03, -0.13, 1.60)[2], centre, R0)

    def roots(density, count):
        pos, f, bc = st.sample(rng, V, tri, density, count)
        near = tri[f][np.arange(len(f)), np.argmax(bc, 1)]
        return pos, st.unit(np.einsum("nkc,nk->nc", N[tri[f]], bc)), near, tc[f]

    growths = []
    # -- scalp
    on = np.zeros(len(V))
    on[G["scalp"][G["scalp"] < 13380]] = 1
    pos, nor, near, t = roots(on[tri].min(1), 1500 + 700 * old)
    q = (pos - centre) / R0
    fore = hd.smooth(-0.02, -0.09, t[:, 1])
    by_ear = hd.smooth(1.60, 1.575, t[:, 2]) * hd.smooth(-0.005, -0.03, t[:, 1])
    top = hd.smooth(0.1, 0.7, q[:, 2])
    ln = L * (1 - 0.15 * fore) * (1 - 0.7 * by_ear)
    ln *= 1 + own["crest"] * np.exp(-((q[:, 0] / 0.28) ** 2)) * top
    ln *= 1 + own["wings"] * np.exp(-(((np.abs(q[:, 0]) - 0.8) / 0.3) ** 2)) * hd.smooth(-0.5, 0.0, q[:, 1])
    rise = np.clip(hd.flow(own, body, g["hair.part"] * 0.5)(pos)[:, 2], 0, 1)
    ln *= 1 - 0.42 * rise * (1 - 0.5 * min(1, own["curl"] / 3))  # hair that stands stays shorter than hair that lies
    growths.append((hd.Growth(rng, body, pos, nor, near, ln, int(own["locks"] * g["hair.locks"]), vol, 9, 0.42, 0.0082 * size), own, 0.7))
    # The neck is bare for now (user, 2026-12-25), until its fur is described anew; the genes
    # `hair.neck` and `hair.chin` wait for that. `Growth(under_chin=True)` is kept for it.
    part = g["hair.part"] * 0.5
    out, states = [], {n: [] for n in hd.STATES}
    pale = rng.integers(0, 1 << 30)
    for w, (gr, style, answer) in enumerate(growths):
        v, nn = gr.shape(style, part)
        for n, change in hd.STATES.items():
            moved, _ = gr.shape(hd.in_state(style, change, answer / 0.7, scalp=w == 0), part)
            states[n].append(moved - v)
        fc, root, along = gr.topology()
        tone = 0.92 + 0.13 * gr.lock_tone + 0.10 * gr.tone
        c = colour[None] * (tone[root] * (0.66 + 0.46 * along))[:, None]
        if style.get("sleek"):  # no hard edge where the mane begins on bare skin
            bare = (1 - hd.smooth(0.0, 0.65, along))[:, None]
            c = c * (1 - bare) + s["tint"] * 0.7 * bare
        if g["hair.streak"] and w == 0:  # one lock grew in pale
            a = (gr.lock[root] == pale % len(gr.pick)) | (gr.lock[root] == (pale + 1) % len(gr.pick))
            c = np.where(a[:, None], c * 0.25 + np.array([0.6, 0.56, 0.5]) * 0.75 * tone[root][:, None], c)
        out.append((v, fc, gr.near[root], c, nn, np.ones(len(v))))
    return out, {n: np.concatenate(x) for n, x in states.items()}


def hash_int(text):
    import zlib
    return zlib.crc32(text.encode())


def face_parts(s, rig, W):
    """Eyeballs on their bones; teeth and tongue on the head with ARKit keys."""
    g, P = s["g"], s["P"]
    e = mh.Part("eyes", "high-poly")
    V = np.array(e.fit(P))
    sf.round_eyes(V, [np.array(sf.joint(P, s["groups"], side + "-eye")) for side in "lr"])
    vt = np.array(e.vt)
    centres = np.array([[0.7063, 0.7033], [0.2933, 0.2975]])
    for c in centres:  # bigger irises: UVs near an iris centre are pulled in
        d = np.linalg.norm(vt - c, axis=1)
        r0 = 0.112
        pull = 1 / g["iris.scale"] + (1 - 1 / g["iris.scale"]) * sf.smooth(r0 * 1.1, r0 * 1.75, d)
        vt = c + (vt - c) * pull[:, None]
    keep = [i for i, u in enumerate(e.uvs) if not all(e.vt[j][0] > 0.87 and e.vt[j][1] < 0.13 for j in u)]
    F, uv = [e.faces[i] for i in keep], [vt[j] for i in keep for j in e.uvs[i]]
    left = V[:, 0] > 0
    tex = os.path.join(mh.USER, "eyes", "materials", g["eye.texture"] + "_eye.png")
    out = [make(rig.name + ".eyes", V, F, rig, {"eye_l": left * 1.0, "eye_r": ~left * 1.0}, uv,
                material=material("character_eye_" + g["eye.texture"], tex, rough=0.08, vcol=False, coat=0.6))]
    for folder, name in (("teeth", "teeth_base"), ("tongue", "tongue01")):
        p = mh.Part(folder, name)
        d = np.stack([p.carry(x) for x in s["D"]])
        files = os.listdir(os.path.join(mh.USER, folder, name))
        tex = next((os.path.join(mh.USER, folder, name, f) for f in files if f.lower().endswith(".png") and "normal" not in f.lower()), None)
        out.append(make(f"{rig.name}.{folder}", p.fit(P), p.faces, rig, rigid="head", keys=d,
                        uv=[p.vt[j] for u in p.uvs for j in u], material=material("character_" + folder, tex, rough=0.35, vcol=False)))
    return out


# ---------------------------------------------------------------- build

def build(archetype, world, individual, location=(0, 0, 0), overrides=None, textures=None, name=None, controls=False):
    global TEXTURES
    arch = core.load_archetype(archetype) if isinstance(archetype, str) else archetype
    TEXTURES = textures or TEXTURES
    os.makedirs(TEXTURES, exist_ok=True)
    g = core.resolve(arch, world, individual, overrides)
    name = name or f"{arch['name']}_w{world:02d}_{individual:02d}"
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    coll = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(coll)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[coll.name]

    s = shape(arch, g)
    s["inventory"] = arch["inventory"]
    s["name"], s["hue"] = name, arch["pattern_hue"].get(str(core.world_base(world)), 30)
    rig, W = skeleton(s, name)
    if rig.name not in coll.objects:
        coll.objects.link(rig)
    V = s["P"][mh.BODY]
    F = base_faces(s["obj"], 0, 13380)
    me = bpy.data.meshes.new("tmp")
    me.from_pydata(V.tolist(), [], F)
    s["edges"] = np.array([e.vertices[:] for e in me.edges])
    N = np.empty(len(V) * 3)
    me.vertices.foreach_get("normal", N)
    N = N.reshape(-1, 3)
    bpy.data.meshes.remove(me)
    tree = BVHTree.FromPolygons([Vector(p) for p in V], F)
    pieces, hidden = garments(s, rig, W, tree)
    # smooth-faced species: only skins without a beard shadow, chosen by age
    years = "young" if g["age"] < 0.6 else "middleage" if g["age"] < 0.82 else "old"
    g["skin.texture"] = years + "_caucasian_female"
    folder = os.path.join(mh.USER, "skins", g["skin.texture"])
    s["skin"] = tex = os.path.join(folder, next(f for f in os.listdir(folder) if f.endswith("diffuse.png")))
    s["even"] = tex = even_skin(s, tex, TEXTURES)
    colour = skin_colour(s, tree, V, N, hidden)

    # visible skin only
    src = s["obj"].data
    uvl = src.uv_layers.active.data
    F2, uv = [], []
    for p in src.polygons:
        f = tuple(p.vertices)
        if max(f) < 13380 and not all(hidden[i] for i in f):
            F2.append(f)
            uv.append([tuple(uvl[l].uv) for l in p.loop_indices])
    F2, uv, carry, fine = refine_skin(s, F2, uv)
    uv = [u for q in uv for u in q]
    V0, V, colour, D = V, fine(V), carry(colour) * sf.bone_shade(carry(s["T"][mh.BODY]))[:, None], carry(s["D"][:, mh.BODY], 1)
    Wb = {b: carry(w[mh.BODY]) for b, w in W.items()}
    used = np.array(sorted({i for f in F2 for i in f}))
    remap = np.full(len(V), -1)
    remap[used] = np.arange(len(used))
    skin = make(name + ".body", V[used], [[int(remap[i]) for i in f] for f in F2], rig, {b: w[used] for b, w in Wb.items()}, uv,
                colour[used], material("character_skin_" + g["skin.texture"], tex, relief(s["skin"], TEXTURES), rough=0.52, sss=0.12, strength=0.55), D[:, used])
    V = V0
    objs = [skin] + pieces + face_parts(s, rig, W) + [hair(s, rig, W, V, N, F, hidden, pieces)]
    for o in objs:
        for c in list(o.users_collection):
            if c != coll:
                c.objects.unlink(o)
        if o.name not in coll.objects:
            coll.objects.link(o)
    ctl.sliders(rig, objs, ARKIT + list(hd.STATES))
    if controls:
        s["obj"].parent = None
        control, missing = ctl.add(s["obj"], rig, coll)
        assert not missing, missing
        control.location = location
    bpy.data.objects.remove(s["obj"], do_unlink=True)
    rig.location = location
    rig["archetype"], rig["world"], rig["individual"] = arch["name"], world, individual
    rig["genome"] = __import__("json").dumps(g)
    rig["gestures"] = __import__("json").dumps(arch.get("gestures", {}))
    t = s["T"][mh.BODY]
    ring = V[(np.abs(t[:, 0]) < 0.09) & (t[:, 2] > 1.43) & (t[:, 2] < 1.452) & (t[:, 1] > -0.085)]
    lo, hi = ring.min(0), ring.max(0)
    rig["neck_ring"] = [float((lo[1] + hi[1]) / 2), float((lo[2] + hi[2]) / 2), float(hi[0]), float((hi[1] - lo[1]) / 2)]
    return rig, objs
