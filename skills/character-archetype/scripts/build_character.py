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

def shape(arch, g):
    """Base mesh deformed into this individual. Returns a dict of arrays."""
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

    sf.eyes(P, D, groups, g["eye.scale"], g["eye.apart"])
    ear, lobe = sf.ears(P, D, groups, g["ear.scale"], g["ear.lobe"] * (0.3 + 0.9 * core.grown(g)),
                       g["ear.lobe_taper"] * (0.45 + 0.55 * core.grown(g)))
    sf.forehead(P, T, g["skull.forehead"], g["skull.height"], g["skull.breadth"])
    headw = sf.head(P, D, groups, g["head.scale"], g["head.forward"])
    handw = sf.hands(P, D, groups, g["hand.scale"])
    footw = sf.feet(P, D, groups, g["foot.scale"], g["foot.width"])
    body = P[mh.BODY]
    k = g["stature"] / (body[:, 2].max() - body[:, 2].min())
    ground = body[:, 2].min()
    P = (P - np.array([0, 0, ground])) * k
    D *= k
    P[groups["joint-ground"]] -= P[groups["joint-ground"]].mean(0)
    obj.data.vertices.foreach_set("co", P.reshape(-1))
    obj.data.update()
    return dict(obj=obj, T=T, P=P, D=D, groups=groups, ear=ear, lobe=lobe, head=headw, hand=handw, foot=footw, k=k, g=g)


# ---------------------------------------------------------------- skeleton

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
        bone("ear_02_" + side, Vector(mid) * 0.45 + Vector(lo) * 0.55, Vector(lo), "ear_01_" + side)
        we, wl = s["ear"] * (P[:, 0] * sign > 0), sf.smooth(0.3, 0.85, s["lobe"])
        W["ear_02_" + side], W["ear_01_" + side] = we * wl, we * (1 - wl)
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


def image(path, colorspace="sRGB"):
    for i in bpy.data.images:
        if i.filepath and os.path.normcase(bpy.path.abspath(i.filepath)) == os.path.normcase(path):
            return i
    i = bpy.data.images.load(path)
    i.colorspace_settings.name = colorspace
    return i


def material(name, texture=None, normal=None, rough=0.6, metal=0.0, alpha=False, sss=0.0, vcol=True, coat=0.0, strength=0.6):
    """Shared material: texture x vertex colour. A whole population reuses these."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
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
            p = self.v[f]
            c = np.cross(p[1] - p[0], p[-1] - p[0]) + (np.cross(p[2] - p[1], p[0] - p[1]) if len(f) > 3 else 0)
            n[f] += c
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


def thicken(V, F, rim_edges, depth):
    """Inner layer and hem faces, so cloth reads as cloth at every opening."""
    n = len(V)
    nor = np.zeros_like(V)
    for f in F:
        p = V[f]
        nor[f] += np.cross(p[1] - p[0], p[-1] - p[0])
    V2 = np.concatenate([V, V - st.unit(nor) * depth])
    F2 = [list(f) for f in F]
    # only a band next to the rim needs an inside
    near = set(int(i) for e in rim_edges for i in e)
    for _ in range(2):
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

    def add(name, c, colour, band):
        """Output the cloth. Faces whose centre satisfies `band` become a raised,
        separately coloured trim, so its edge is crisp without a texture."""
        uv = cylinder_uv(c, sh, ax)
        V, FF, UV, C, w = [], [], [], [], {b: [] for b in c.w}
        nor, base = c.normals(), 0
        starts = np.cumsum([0] + [len(f) for f in c.f])
        is_band = np.array([bool(band(c.t[f].mean(0))) for f in c.f])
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
            v, f2 = thicken(c.v[used] + nor[used] * up, f, rim, 0.0045)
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

    tw = g["trim.width"]

    # -- capri pants
    end = 0.36 - 0.13 * g["capri.length"]
    c = Cloth(s, *mh.TIGHTS, W)
    c.leg = True
    c.cut((0, 0, CAPRI_WAIST), (0, 0, 1))
    c.cut((0, 0, end), (0, 0, -1))
    bmesh.ops.delete(c.bm, geom=[f for f in c.bm.faces if abs(f.calc_center_median().x) > 0.27 and f.calc_center_median().z > 0.7], context="FACES")
    c.bm.faces.ensure_lookup_table()
    bmesh.ops.bisect_plane(c.bm, geom=c.bm.verts[:] + c.bm.edges[:] + c.bm.faces[:], plane_co=(0, 0, end + tw), plane_no=(0, 0, 1))
    c.arrays()
    border(c)
    # slim under the tunic, easy below it
    c.v += c.normals() * (0.004 + (g["capri.ease"] - 0.004) * sf.smooth(0.7, 0.56, c.t[:, 2]))[:, None] * k
    c.relax(7)
    knee = np.exp(-(((c.t[:, 2] - 0.45) / 0.1) ** 2))
    c.v += c.normals() * (0.004 * np.sin(c.t[:, 2] * 95 + c.t[:, 0] * 25) * knee)[:, None] * k
    c.clear(tree, 0.0035)
    add(rig.name + ".capri", c, dark, lambda p: p[2] < end + tw)

    # -- bodice with sleeves
    u = 0.35 + 0.62 * g["tunic.sleeve"]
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
    # neckline: signed distance (metres) to a V at the front joined to a round
    # opening at the back; positive inside the opening
    wide, top_z = 0.074 + 0.022 * g["tunic.neck"], 1.392
    low = top_z - (0.05 + 0.13 * g["tunic.neck"])
    slant = wide / (top_z - low)

    def neck(p):
        if p[2] < 1.15 or abs(p[0]) > 0.2:
            return -1.0
        vee = (slant * (min(p[2], top_z) - low) - abs(p[0])) / math.hypot(1, slant) if p[1] < 0 else -1.0
        ring = wide - math.hypot(p[0], (p[1] + 0.006) * wide / 0.062) if p[2] > 1.3 else -1.0
        if p[1] > 0:  # the back of the neck is steep: measure there by height
            ring = min(ring + 0.02, p[2] - 1.372)
        return max(vee, ring)

    c.subdivide()
    c.trim(neck)
    c.split(lambda p: neck(p) + tw)
    c.arrays()
    border(c)
    c.v += c.normals() * g["tunic.ease"] * k
    c.relax(6)
    sleeve = np.clip(((c.t * np.array([1, 1, 1]) * np.where(c.t[:, :1] < 0, [[-1, 1, 1]], [[1, 1, 1]]) - sh) @ ax) / arm_len, 0, 1.2)
    outer = np.abs(c.t[:, 0]) > 0.17
    c.v += c.normals() * (0.012 * sleeve * outer)[:, None] * k
    c.clear(tree, 0.0075)
    along_arm = lambda p: ((np.array([abs(p[0]), p[1], p[2]]) - sh) @ ax) / arm_len
    add(rig.name + ".bodice", c, main, lambda p: neck(p) + tw > 0 or (abs(p[0]) > 0.17 and along_arm(p) > u - tw / arm_len))

    # -- skirt of the tunic, with its own bone chains
    hem = 0.735 - 0.2 * g["tunic.length"]
    c = Cloth(s, *mh.SKIRT, W)
    c.subdivide()
    c.subdivide()
    c.cut((0, 0, hem), (0, 0, -1))
    bmesh.ops.bisect_plane(c.bm, geom=c.bm.verts[:] + c.bm.edges[:] + c.bm.faces[:], plane_co=(0, 0, hem + tw), plane_no=(0, 0, 1))
    c.arrays()
    border(c)
    top = c.t[:, 2].max()
    f = np.clip((top - c.t[:, 2]) / (top - hem), 0, 1)
    mid = np.array([0, c.v[:, 1].mean(), 0])
    r = (c.v - mid) * [1, 1, 0]
    ang = np.arctan2(r[:, 0], -r[:, 1])
    rad = np.linalg.norm(r, axis=1)
    fold = np.sin(ang * g["tunic.folds"]) + 0.5 * np.sin(ang * (g["tunic.folds"] * 2 - 3) + 1.3)
    grow = 1 + g["tunic.flare"] * 0.55 * f**1.2 + 0.06 * fold * sf.smooth(0.05, 1, f)
    c.v[:, :2] = mid[:2] + r[:, :2] * grow[:, None]
    c.v += st.unit(r) * 0.006
    c.clear(tree, 0.019)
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

    # -- sash over the join; plain cloth, since docents wear no jewellery
    c = Cloth(s, *mh.TIGHTS, W)
    c.cut((0, 0, WAIST + 0.034), (0, 0, 1))
    c.cut((0, 0, WAIST - 0.032), (0, 0, -1))
    bmesh.ops.delete(c.bm, geom=[q for q in c.bm.faces if abs(q.calc_center_median().x) > 0.25], context="FACES")
    c.subdivide()
    c.arrays()
    border(c)
    c.v += c.normals() * 0.02 * k
    c.relax(4)
    c.clear(tree, 0.0235)
    across = (c.t[:, 2] - WAIST) / 0.033
    c.v += c.normals() * (0.004 * np.cos(across * 1.4) + 0.0016 * np.sin(across * 9 + 3 * np.arctan2(c.v[:, 0], -c.v[:, 1])))[:, None]
    add(rig.name + ".sash", c, trim * 0.7, lambda p: False)

    # -- skin the cloth covers (template space, with a margin inside each hem)
    t = T[mh.BODY]
    along = (t * np.where(t[:, :1] < 0, [[-1, 1, 1]], [[1, 1, 1]]) - sh) @ ax / arm_len
    arm = np.abs(t[:, 0]) > 0.17
    margin = 0.035
    hidden = (t[:, 2] > end + margin) & (t[:, 2] < 0.97) & (np.abs(t[:, 0]) < 0.27)
    hidden |= (t[:, 2] > 0.95) & (t[:, 2] < 1.40) & ~arm & np.array([neck(p) < -0.028 for p in t])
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


def even_scalp(s, V):
    """Gain that removes the shaved-hair shadow of the skin photograph, so bare
    crowns match the forehead (as a multiplier on the vertex colour)."""
    im = image(s["skin"])
    w, h = im.size
    px = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[..., :3]
    me = s["obj"].data
    uv = np.zeros((len(V), 2))
    vi = np.empty(len(me.loops), int)
    me.loops.foreach_get("vertex_index", vi)
    co = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get("uv", co)
    ok = vi < len(V)
    uv[vi[ok]] = co.reshape(-1, 2)[ok]
    r = 12
    X, Y = np.clip((uv[:, 0] * w).astype(int), r, w - r - 1), np.clip((uv[:, 1] * h).astype(int), r, h - r - 1)
    lin = np.mean([px[Y + a, X + b] for a in (-r, 0, r) for b in (-r, 0, r)], 0) ** 2.2
    T = s["T"][mh.BODY]
    brow = (np.abs(T[:, 0]) < 0.03) & (T[:, 1] < -0.12) & (T[:, 2] > 1.575) & (T[:, 2] < 1.6)
    want = np.median(lin[brow], 0)
    skull = sf.smooth(1.575, 1.6, T[:, 2] + 0.35 * np.clip(T[:, 1] + 0.12, 0, None))
    return 1 + skull[:, None] * (np.clip(want / np.maximum(lin, 0.02), 0.7, 2.2) - 1)


def skin_colour(s, tree, V, N, hidden):
    g, T = s["g"], s["T"][mh.BODY]
    tint = np.array(core.hsv(g["skin.h"], g["skin.s"], g["skin.v"]))
    c = np.repeat(tint[None], len(V), 0)
    # warmer ears, nose, knuckles, knees, toes
    warm = 0.8 * s["ear"][mh.BODY]
    nose = np.array([0, -0.165, 1.52])
    warm = np.maximum(warm, np.exp(-((np.linalg.norm(T - nose, axis=1) / 0.022) ** 2)))
    for x in (0.045, -0.045):
        warm = np.maximum(warm, 0.7 * np.exp(-((np.linalg.norm(T - np.array([x, -0.13, 1.51]), axis=1) / 0.02) ** 2)))
    for h in (s["hand"], s["foot"]):
        warm = np.maximum(warm, 0.45 * h[mh.BODY])
    a = np.clip(warm * g["blush"], 0, 1)[:, None]
    c = c * (1 - a) + c * np.array([1.12, 0.66, 0.6]) * a
    nails = np.zeros(len(V), bool)
    for n in ("fingernails", "toenails"):
        nails[s["groups"][n]] = True
    c[nails] = c[nails] * 0.5 + np.array([0.5, 0.38, 0.3]) * 0.5 * g["skin.v"]
    c *= even_scalp(s, V)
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
        root = np.array(core.hsv(g["hair.h"], g["hair.s"], g["hair.v"] * 0.45))
        c = c * (1 - 0.9 * cover[:, None]) + root * 0.9 * cover[:, None]
    show = np.nonzero(~hidden)[0]
    ao = occlusion(tree, V, N, show, 0.05 * s["k"] / 0.75)
    c *= (0.22 + 0.78 * np.clip(ao / 0.85, 0, 1) ** 1.2)[:, None]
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

    # brows: root on the skin under a fitted MakeHuman brow strip
    brow = mh.Part("eyebrows", "eyebrow008").fit(P)
    kd = KDTree(len(brow))
    for i, p in enumerate(brow):
        kd.insert(p, i)
    kd.balance()
    dist = np.array([kd.find(Vector(p))[2] if t[2] > 1.53 and t[1] < -0.09 else 1 for p, t in zip(V, T[mh.BODY])])
    dens = np.clip(1 - dist[tri].mean(1) / (0.0065 * k * g["head.scale"]), 0, 1)
    dens *= sf.smooth(0.009, 0.016, np.abs(tc[:, 0]))  # two brows, not one
    pos, f, emit.bc = st.sample(rng, V, tri, dens, 2.6 * g["brow.count"])
    sx = np.sign(pos[:, 0])
    x0, x1 = np.abs(pos[:, 0]).min(), np.abs(pos[:, 0]).max()
    q = (np.abs(pos[:, 0]) - x0) / (x1 - x0)
    dirs = np.stack([sx * (0.25 + 1.0 * q), np.full(len(q), -0.1), 1.05 - 1.25 * q], 1) + rng.normal(0, 0.22, (len(q), 3))
    emit(pos, f, dirs, g["brow.length"] * (0.7 + 0.6 * core.grown(g)) * rng.uniform(0.6, 1.15, len(q)) * (0.8 + 0.3 * q), 0.0021, 4,
         lift=np.clip(g["brow.lift"] + rng.normal(0, 0.08, len(q)), 0.05, 0.9), droop=0.35, curl=0.3)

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
        emit(pos, f, down + rng.normal(0, 0.25, (len(f), 3)), 0.02 * rng.uniform(0.6, 1.2, len(f)) * (0.7 + 0.5 * amount), 0.0011, 2,
             lift=0.22, droop=0.2, curl=0.4)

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
    torso = np.nonzero((T[mh.BODY][:, 2] > 0.95) & (T[mh.BODY][:, 2] < 1.4) & (np.abs(T[mh.BODY][:, 0]) < 0.2))[0]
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
    for n, d in states.items():
        full = v.copy()
        full[fixed:] += d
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
    volume and reach (neck, shoulders, under the chin) come with age; the rest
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
    # -- down the neck to the shoulders: a mane that comes with years
    reach = np.clip(old * 1.25 * g["hair.neck"], 0, 1.3)
    if reach > 0.25:
        zone = (np.abs(tc[:, 0]) < 0.10) * hd.smooth(-0.06, -0.02, tc[:, 1]) * (tc[:, 2] > 1.36) * hd.smooth(1.51, 1.48, tc[:, 2]) * ~cov
        pos, nor, near, t = roots(zone, 560 * reach)
        fall = dict(own, back=0.55, up=0, out=0.35, side=0.35, lean=own["lean"] * 0.4, swirl=0, gravity=0.8, curl=own["curl"] * 0.4)
        ln = np.full(len(pos), (0.05 + 0.13 * reach) * size)
        growths.append((hd.Growth(rng, body, pos, nor, near, ln, 26, 0.012 * size, 6, 0.3, 0.0076 * size), fall, 0.6))
    # -- under the chin: the mane carried round beneath the jaw, never on the face
    chin = np.clip(old * 1.3 * g["hair.chin"], 0, 1.3)
    if chin > 0.2:
        under = N[tri].mean(1)[:, 2]
        zone = (np.abs(tc[:, 0]) < 0.075) * (tc[:, 2] > 1.385) * hd.smooth(1.462, 1.448, tc[:, 2]) * (tc[:, 1] < 0.0) * hd.smooth(-0.1, -0.4, under) * ~cov
        zone = zone * hd.smooth(0.012, 0.042, np.abs(tc[:, 0]))
        if zone.any():
            pos, nor, near, t = roots(zone, 420 * chin)
            fall = dict(own, back=0.95, up=-0.45, out=0.05, side=0.8, clump=0.5, flick=0.1, lean=own["lean"] * 0.3, swirl=0, gravity=0.9, curl=own["curl"] * 0.25, wings=0, crest=0)
            ln = np.full(len(pos), (0.03 + 0.115 * chin) * size)
            ln *= 0.22 + 0.98 * hd.smooth(0.012, 0.055, np.abs(t[:, 0]))  # short in the middle, long toward the lobes: a mane, not a beard
            growths.append((hd.Growth(rng, body, pos, nor, near, ln, 36, 0.007 * size, 6, 0.1, 0.0062 * size, under_chin=True), fall, 0.5))

    part = g["hair.part"] * 0.5
    out, states = [], {n: [] for n in hd.STATES}
    pale = rng.integers(0, 1 << 30)
    for w, (gr, style, answer) in enumerate(growths):
        v, nn = gr.shape(style, part)
        for n, change in hd.STATES.items():
            moved, _ = gr.shape(hd.in_state(style, {k: x * answer / 0.7 for k, x in change.items()}), part)
            states[n].append(moved - v)
        fc, root, along = gr.topology()
        tone = 0.92 + 0.13 * gr.lock_tone + 0.10 * gr.tone
        c = colour[None] * (tone[root] * (0.66 + 0.46 * along))[:, None]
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
    V = e.fit(P)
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
    colour = skin_colour(s, tree, V, N, hidden)

    # visible skin only
    src = s["obj"].data
    uvl = src.uv_layers.active.data
    F2, uv = [], []
    for p in src.polygons:
        f = tuple(p.vertices)
        if max(f) < 13380 and not all(hidden[i] for i in f):
            F2.append(f)
            uv += [tuple(uvl[l].uv) for l in p.loop_indices]
    used = np.array(sorted({i for f in F2 for i in f}))
    remap = np.full(13380, -1)
    remap[used] = np.arange(len(used))
    skin = make(name + ".body", V[used], [[int(remap[i]) for i in f] for f in F2], rig, {b: w[used] for b, w in W.items()}, uv,
                colour[used], material("character_skin_" + g["skin.texture"], tex, relief(tex, TEXTURES), rough=0.52, sss=0.12, strength=0.55), s["D"][:, used])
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
    return rig, objs
