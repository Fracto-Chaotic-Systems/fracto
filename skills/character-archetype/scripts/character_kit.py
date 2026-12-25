"""One shared kit for a whole species, instead of a finished model per individual.

    import character_kit as ck
    job = ck.Kit(archetype_path, out_folder, textures_folder)
    job.start()          # works in Blender's idle time; job.status() tells how far

The kit is one reference body, dressed, with a fixed number of vertices, and for
every gene that changes shape a few samples: how far each vertex, joint, texture
coordinate and expression moves when that gene alone takes another value. A program
that adds these up can make any individual from its genome. Genes are found by
trying them, so a gene added to the archetype file needs no change here.

Files: kit.json (what there is, and the rules for colour and hair), kit.bin (the
numbers, gzip) and textures. Movements are separate files, see character_moves.py.
"""
import gzip
import json
import os
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import archetype_core as core
import build_character as bc
import hairdo as hd
import mh_assets as mh

NEAR = 5e-5  # metres: smaller changes are left out
YEARS = [["young", 0.6], ["middleage", 0.82], ["old", None]]
hsv = lambda h, s, v: {"hsv": [h, s, v]}
times = lambda gene, *poly: {"gene": gene, "poly": list(poly)}  # poly[0] + poly[1] x + poly[2] x^2
HAIR = hsv("hair.h", "hair.s", "hair.v")
SKIN = hsv("skin.h", "skin.s", "skin.v")
# Colour is painted in layers, in this order. `mask` names a value per vertex.
COLOURS = {
    "body": [
        {"op": "fill", "color": SKIN},
        {"op": "tint", "mask": "warm", "amount": "blush", "rgb": [1.12, 0.66, 0.6]},
        {"op": "mix", "mask": "nails", "amount": 0.5, "color": {"rgb": [0.5, 0.38, 0.3], "times": "skin.v"}},
        {"op": "mix", "mask": "scalp", "amount": 0.9, "color": hsv("hair.h", "hair.s", times("hair.v", 0, 0.4, 0.35))},
        {"op": "multiply", "mask": "ears:{years}"},
        {"op": "mix", "mask": "brow", "amount": 1, "color": hsv("hair.h", "hair.s", times("hair.v", 0, 0.7))},
        {"op": "multiply", "mask": "open"},
    ],
    "brows": [{"op": "fill", "color": HAIR}, {"op": "multiply", "mask": "shade"}],
    "bodyhair": [{"op": "fill", "color": HAIR}, {"op": "mix", "amount": 0.4, "color": SKIN}, {"op": "multiply", "mask": "shade"}],
}
CLOTH = {"bodice": hsv("@+8", "cloth.s", "cloth.v"), "skirt": hsv("@+8", "cloth.s", "cloth.v"), "capri": hsv("@+14", times("cloth.s", 0, 0.9), "capri.v"),
         "sash": hsv("@", "trim.s", "trim.v")}
for _n, _c in CLOTH.items():
    COLOURS[_n] = [{"op": "fill", "color": _c}, {"op": "mix", "mask": "trim", "amount": 1, "color": hsv("@", "trim.s", "trim.v")}, {"op": "multiply", "mask": "shade"}]
MATERIALS = {
    "skin": {"map": "skin_{years}", "normal": "relief_{years}", "strength": 0.55, "roughness": 0.52},
    "cloth": {"map": "weave_color", "normal": "weave_normal", "strength": 0.6, "roughness": 0.88, "double": True},
    "eyes": {"map": "eye_{eye.texture}", "roughness": 0.08, "clearcoat": 0.6},
    "teeth": {"map": "teeth", "roughness": 0.35},
    "tongue": {"map": "tongue", "roughness": 0.35},
    "strands": {"roughness": 0.62, "double": True},
}
WEARS = {"body": "skin", "bodice": "cloth", "skirt": "cloth", "capri": "cloth", "sash": "cloth", "eyes": "eyes", "teeth": "teeth", "tongue": "tongue"}
GROUPS = [["age and build", ["stature", "masc", "fem", "age", "muscle", "weight", "proportions", "t:torso", "t:stomach", "t:measure", "t:upper", "t:lower", "t:neck", "t:hip", "t:butt"]],
          ["head", ["head.", "skull.", "t:head", "t:forehead", "t:cheek", "cheek.", "t:chin"]], ["eyes", ["eye.", "iris.", "t:eye", "lash."]],
          ["brows", ["brow.", "t:eyebrows"]], ["nose and mouth", ["t:nose", "t:mouth", "lip."]], ["ears", ["ear.", "t:ear"]],
          ["hands and feet", ["hand.", "foot.", "t:hand"]], ["hair", ["hair.", "bodyhair"]], ["skin", ["skin.", "blush"]],
          ["clothes", ["tunic.", "capri.", "cloth.", "trim."]]]


def verts(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def reference(arch):
    """The archetype itself: every gene at its base value."""
    out = {}
    for n, spec in arch["genes"].items():
        if not isinstance(spec, dict):
            out[n] = spec
        elif "choices" in spec:
            out[n] = spec["choices"][len(spec["choices"]) // 2]
        elif "deal" in spec:
            out[n] = sorted(arch[spec["deal"]])[0]
        else:
            out[n] = min(spec.get("max", 1e9), max(spec.get("min", -1e9), spec["base"]))
    return dict(out, world=1, individual=0)


def reach(spec):
    """The lowest and highest value a number gene can take."""
    d = spec.get("world", 0) + spec.get("even", 0) + spec.get("individual", 0)
    return max(spec.get("min", -1e9), spec["base"] - d), min(spec.get("max", 1e9), spec["base"] + d)


class Kit:
    def __init__(self, archetype, out, textures):
        self.arch = core.load_archetype(archetype)
        self.out, self.textures = out, textures
        bc.TEXTURES = textures
        os.makedirs(out, exist_ok=True)
        self.g0 = dict(reference(self.arch), **{"hair.bald": 1, "bodyhair": 1.0})
        self.g0["brow.count"] = reach(self.arch["genes"]["brow.count"])[1]
        self.k = self.ref = None
        self.samples, self.log, self.error, self.done = [], [], None, False
        self.painted = {x for x in self._names(COLOURS)} | {"stature", "eye.texture", "bodyhair", "brow.count"}

    @staticmethod
    def _names(o):
        if isinstance(o, dict):
            for v in o.values():
                yield from Kit._names(v)
        elif isinstance(o, list):
            for v in o:
                yield from Kit._names(v)
        elif isinstance(o, str):
            yield o

    # ------------------------------------------------------------ one body

    def body(self, g, clothes=True, strands=True, full=False):
        """Everything of one genome, always with the same vertices."""
        coll = bpy.data.collections.new("kit")
        bpy.context.scene.collection.children.link(coll)
        bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[coll.name]
        s = bc.shape(self.arch, g, self.k)
        self.k = self.k or s["k"]
        s.update(pattern=self.g0, name="kit", hue=30, inventory=self.arch["inventory"])
        s["lobe_cut"] = self.ref["lobe"] if self.ref else s["lobe"]
        if not clothes and self.ref and np.abs(s["P"] - self.ref["P"])[s["T"][:, 2] < 1.4].max() > 2e-5:
            clothes = True
        rig, W = bc.skeleton(s, "kit")
        if rig.name not in coll.objects:
            coll.objects.link(rig)
        V, F = s["P"][mh.BODY], bc.base_faces(s["obj"], 0, 13380)
        me = bpy.data.meshes.new("tmp")
        me.from_pydata(V.tolist(), [], F)
        s["edges"] = np.array([e.vertices[:] for e in me.edges])
        N = np.empty(len(V) * 3)
        me.vertices.foreach_get("normal", N)
        N = N.reshape(-1, 3)
        bpy.data.meshes.remove(me)
        out = dict(P=s["P"], lobe=s["lobe"], T=s["T"], s=s, W=W, N=N, verts={}, uv={}, objs={})
        if clothes or full:
            tree = BVHTree.FromPolygons([Vector(p) for p in V], F)
            pieces, hidden = bc.garments(s, rig, W, tree)
            out["hidden"] = hidden
            for o in pieces:
                out["objs"][o.name.split(".")[-1]] = o
                out["verts"][o.name.split(".")[-1]] = verts(o)
        for o in bc.face_parts(s, rig, W):
            n = o.name.split(".")[-1]
            out["objs"][n], out["verts"][n] = o, verts(o)
            if n == "eyes":
                uv = np.empty(len(o.data.loops) * 2)
                o.data.uv_layers[0].data.foreach_get("uv", uv)
                out["uv"][n] = uv.reshape(-1, 2)
        if strands or full:
            s["brow_distance"] = bc.brow_distance(s, V)
            s["tint"] = np.array(core.hsv(g["skin.h"], g["skin.s"], g["skin.v"]))
            hid = self.ref["hidden"] if self.ref else out["hidden"]
            o = out["objs"]["strands"] = bc.hair(s, rig, W, V, N, F, hid, [])
            out["strands"] = verts(o)
        out["joints"] = {b.name: np.array(b.matrix_local) for b in rig.data.bones}
        out["tails"] = {b.name: np.array(b.tail_local) for b in rig.data.bones}
        out["parents"] = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}
        out["gain"] = np.linalg.norm(s["D"][:, mh.BODY], axis=2)
        out["coll"], out["rig"], out["F"] = coll, rig, F
        return out

    def drop(self, b):
        for o in {b["s"]["obj"], *b["coll"].objects}:
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.collections.remove(b["coll"])
        for k in (bpy.data.meshes, bpy.data.armatures):
            for d in list(k):
                if d.users == 0:
                    k.remove(d)

    # ------------------------------------------------------------ the reference

    def first(self):
        g = self.g0
        b = self.body(g, full=True)
        s = b["s"]
        T, V, F, N = s["T"], b["P"][mh.BODY], b["F"], b["N"]
        tree = BVHTree.FromPolygons([Vector(p) for p in V], F)
        masks = {}
        for years, _ in YEARS:
            folder = os.path.join(mh.USER, "skins", years + "_caucasian_female")
            tex = os.path.join(folder, next(f for f in os.listdir(folder) if f.endswith("diffuse.png")))
            even = bc.even_skin(s, tex, self.textures)
            masks["ears:" + years] = bc.match_ears(s, even)
            self.picture("skin_" + years, even)
            self.picture("relief_" + years, bc.relief(tex, self.textures))
            s["even"] = even
        bc.skin_colour(s, tree, V, N, b["hidden"])
        cover = np.zeros(len(V))  # bc paints no scalp on the bald reference
        sc = s["groups"]["scalp"]
        cover[sc[sc < 13380]] = 1
        ed = s["edges"]
        deg = np.bincount(ed.reshape(-1), minlength=len(V))
        for _ in range(2):
            a = np.zeros(len(V))
            np.add.at(a, ed[:, 0], cover[ed[:, 1]])
            np.add.at(a, ed[:, 1], cover[ed[:, 0]])
            cover = np.minimum(cover, a / np.maximum(deg, 1))
        s["masks"]["scalp"] = cover
        masks.update(s["masks"])
        roots = np.zeros(len(V))
        roots[sc[sc < 13380]] = 1
        masks["roots"] = roots
        ears = np.zeros(len(V))
        e = s["groups"]["ears"]
        ears[e[e < 13380]] = 1
        masks["ear"] = ears

        parts = self.parts = {}
        # -- body: visible skin, finer at the lobes, the spine of the neck and the collar bones
        src = s["obj"].data
        uvl = src.uv_layers.active.data
        F2, uv = [], []
        for p in src.polygons:
            f = tuple(p.vertices)
            if max(f) < 13380 and not all(b["hidden"][i] for i in f):
                F2.append(f)
                uv.append([tuple(uvl[l].uv) for l in p.loop_indices])
        F2, uv, self.carry, self.skin = bc.refine_skin(s, F2, uv)
        full = self.skin(V)
        used = self.used = np.array(sorted({i for f in F2 for i in f}))
        remap = np.full(len(full), -1)
        remap[used] = np.arange(len(used))
        self.remap = remap
        parts["body"] = dict(v=full[used], faces=[[int(remap[i]) for i in f] for f in F2], uv=[u for q in uv for u in q],
                             weights={n: self.carry(w[mh.BODY])[used] for n, w in b["W"].items()},
                             masks={n: self.carry(m)[used] for n, m in masks.items()}, template=self.carry(T[mh.BODY])[used],
                             morphs=self.carry(s["D"][:, mh.BODY], 1)[:, used])
        parts["body"]["masks"]["open"] = parts["body"]["masks"]["open"] * bc.sf.bone_shade(parts["body"]["template"])
        b["body"] = parts["body"]["v"]
        # -- clothes, eyes, teeth, tongue
        for n, o in b["objs"].items():
            if n == "strands":
                continue
            me = o.data
            v = verts(o)
            q = np.empty(len(me.loops) * 2)
            me.uv_layers[0].data.foreach_get("uv", q)
            names = {x.index: x.name for x in o.vertex_groups}
            w = {x: np.zeros(len(v)) for x in names.values()}
            for i, vert in enumerate(me.vertices):
                for x in vert.groups:
                    w[names[x.group]][i] = x.weight
            p = parts[n] = dict(v=v, faces=[list(f.vertices) for f in me.polygons], uv=q.reshape(-1, 2).tolist(), weights=w, masks={})
            if me.color_attributes:
                c = np.empty(len(v) * 4, np.float32)
                me.color_attributes[0].data.foreach_get("color", c)
                c = c.reshape(-1, 4)[:, :3]
                # the builder darkens the inside by half; trim has its own colour
                trim = np.array(core.hsv(30, g["trim.s"], g["trim.v"])) * (0.7 if n == "sash" else 1)
                top = c.max(1) if n != "sash" else c.max(1)
                on = np.array([min(np.abs(x - trim * m).max() for m in (1, 0.5)) < 0.004 for x in c]) if n != "sash" else np.zeros(len(v), bool)
                main = c[~on][np.argmax(top[~on])]
                shade = np.where(on, c.max(1) / trim.max(), c.max(1) / main.max()) * (0.7 if n == "sash" else 1)
                p["masks"] = dict(trim=on * 1.0, shade=shade)
            if me.shape_keys:
                p["morphs"] = np.zeros((len(bc.ARKIT), len(v), 3), np.float32)
                for i, k in enumerate(bc.ARKIT):
                    kb = me.shape_keys.key_blocks.get(k)
                    if kb:
                        a = np.empty(len(v) * 3)
                        kb.data.foreach_get("co", a)
                        p["morphs"][i] = a.reshape(-1, 3) - v
        # -- strands on the skin: they follow the vertex they are rooted on
        o = b["objs"]["strands"]
        v, me = verts(o), o.data
        a = np.empty(len(v) * 3)
        me.shape_keys.key_blocks["hairAlert"].data.foreach_get("co", a)
        alert = a.reshape(-1, 3) - v
        c = np.empty(len(v) * 4, np.float32)
        me.color_attributes[0].data.foreach_get("color", c)
        c = c.reshape(-1, 4)[:, :3]
        faces = [list(f.vertices) for f in me.polygons]
        n_brow = int(2.6 * g["brow.count"]) * 9
        n_lash = n_brow + 2 * 46 * 7
        self.cut = {"brows": (0, n_brow, 9), "lashes": (n_brow, n_lash, 7), "bodyhair": (n_lash, len(v), 5)}
        hair, tint = np.array(core.hsv(g["hair.h"], g["hair.s"], g["hair.v"])), np.array(core.hsv(g["skin.h"], g["skin.s"], g["skin.v"]))
        from mathutils.kdtree import KDTree
        kd = KDTree(len(used))
        for i, q in enumerate(full[used]):
            kd.insert(q, i)
        kd.balance()
        for n, (lo, hi, per) in self.cut.items():
            if n == "lashes":
                continue  # the app grows them, hair by hair (lashes.py)
            first = v[lo:hi:per]  # the root end of every strand
            root = np.repeat([kd.find(Vector(q))[1] for q in first], per)
            base = {"brows": hair, "bodyhair": hair * 0.6 + tint * 0.4}.get(n)
            parts[n] = dict(v=v[lo:hi], faces=[[i - lo for i in f] for f in faces if lo <= f[0] < hi], uv=None, root=root, strand=per,
                            masks={} if base is None else dict(shade=(c[lo:hi] / base).mean(1)))
        parts["brows"]["alert"] = alert[:n_brow]
        self.hidden = b["hidden"]
        b["hidden"] = self.hidden
        self.ref = b
        for n in ("weave_color", "weave_normal"):
            self.picture(n, os.path.join(self.textures, n + ".png"))
        for e in self.arch["genes"]["eye.texture"]["choices"]:
            self.picture("eye_" + e, os.path.join(mh.USER, "eyes", "materials", e + "_eye.png"), 512)
        for n, o in (("teeth", b["objs"]["teeth"]), ("tongue", b["objs"]["tongue"])):
            im = next(x.image for x in o.data.materials[0].node_tree.nodes if x.type == "TEX_IMAGE")
            self.picture(n, bpy.path.abspath(im.filepath), 512)

    def picture(self, name, path, size=1024):
        im = bpy.data.images.load(path)
        if max(im.size) > size:
            im.scale(size, size)
        im.file_format = "JPEG"
        im.filepath_raw = os.path.join(self.out, name + ".jpg")
        im.save(quality=86)
        bpy.data.images.remove(im)

    # ------------------------------------------------------------ the genes

    def plan(self):
        """(gene, value) of every sample to take."""
        out = []
        for n, spec in self.arch["genes"].items():
            if n in self.painted or n.startswith(("hair.", "lash.")) or not isinstance(spec, dict) or "deal" in spec:
                continue
            if "choices" in spec:
                out += [(n, c) for c in spec["choices"] if c != self.g0[n]]
            else:
                lo, hi = reach(spec)
                n_extra = spec.get("samples", 0)
                at = {lo, hi} | {lo + (hi - lo) * (i + 1) / (n_extra + 1) for i in range(n_extra)}
                out += [(n, v) for v in sorted(at) if abs(v - self.g0[n]) > 1e-6]
        return out

    def sample(self, gene, value):
        g = dict(self.g0, **{gene: value})
        dress = gene.startswith(("tunic.", "capri.", "trim."))
        b = self.body(g, clothes=dress, strands=gene.startswith("brow."))
        r = self.ref
        delta = {}
        d = self.skin(b["P"][mh.BODY], b["s"])[self.used] - self.parts["body"]["v"]
        delta["body"] = d
        for n, v in b["verts"].items():
            assert len(v) == len(self.parts[n]["v"]), (gene, value, n, len(v), len(self.parts[n]["v"]))
            delta[n] = v - self.parts[n]["v"]
        lo, hi, _ = self.cut["brows"]
        if gene.startswith("brow."):
            delta["brows"] = b["strands"][lo:hi] - self.parts["brows"]["v"]
        elif gene == "age":  # brows lengthen all through life: the same strands on the same face
            long = lambda a: 0.7 + 0.6 * core.grown({"age": a})
            c = self.body(dict(self.g0, **{"brow.length": self.g0["brow.length"] * long(value) / long(self.g0["age"])}), clothes=False, strands=True)
            delta["brows"] = c["strands"][lo:hi] - self.parts["brows"]["v"]
            self.drop(c)
        gain = self.carry((b["gain"].sum(0) + 1e-9) / (r["gain"].sum(0) + 1e-9) - 1)[self.used]
        gain[self.carry(r["gain"].max(0))[self.used] < 1e-5] = 0
        joints = np.array([b["joints"].get(n, m)[:3, 3] - m[:3, 3] for n, m in r["joints"].items()])
        uv = {n: u - r["uv"][n] for n, u in b["uv"].items()}
        self.samples.append(dict(gene=gene, value=value, delta=delta, gain=gain, uv=uv, joints=joints))
        self.drop(b)

    def add_up(self, g):
        """What a program using the kit gets for a genome: {part: vertices}, joints."""
        out = {n: p["v"].astype(float).copy() for n, p in self.parts.items() if "root" not in p}
        joints = np.array([m[:3, 3] for m in self.ref["joints"].values()])
        by = {}
        for s in self.samples:
            by.setdefault(s["gene"], []).append(s)
        for gene, ss in by.items():
            x = g[gene]
            if not isinstance(self.arch["genes"][gene].get("base"), (int, float)):
                pick = [(s, 1.0) for s in ss if s["value"] == x]
            else:
                at = sorted([(self.g0[gene], None)] + [(s["value"], s) for s in ss], key=lambda q: q[0])
                i = min(max(1, next((j for j, q in enumerate(at) if q[0] >= x), len(at) - 1)), len(at) - 1)
                (a, sa), (b, sb) = at[i - 1], at[i]
                t = (x - a) / (b - a)
                pick = [(s, w) for s, w in ((sa, 1 - t), (sb, t)) if s is not None]
            for s, w in pick:
                for n, d in s["delta"].items():
                    if n in out:
                        out[n] += w * d
                joints += w * s["joints"]
        return out, joints

    def compare(self, world, individual):
        """How far the sum of the genes is from the same docent built in one piece (mm)."""
        g = core.resolve(self.arch, world, individual)
        full = self.body(dict(g, **{"hair.bald": 1}), clothes=True, strands=False)
        mine, joints = self.add_up(g)
        out = {}
        true = dict(full["verts"], body=self.skin(full["P"][mh.BODY], full["s"])[self.used])
        for n, v in true.items():
            e = np.linalg.norm(mine[n] - v, axis=1) * 1000
            out[n] = [round(float(x), 1) for x in (e.mean(), np.percentile(e, 95), e.max())]
        z = self.parts["body"]["template"][:, 2]
        e = np.linalg.norm(mine["body"] - true["body"], axis=1) * 1000
        out["head"] = [round(float(x), 1) for x in (e[z > 1.45].mean(), e[z > 1.45].max())]
        self.drop(full)
        return out

    # ------------------------------------------------------------ running

    def start(self):
        self.todo = None
        self.t0 = time.time()
        bpy.app.timers.register(self.tick, first_interval=0.1)

    def tick(self):
        try:
            if self.ref is None:
                self.first()
                self.todo = self.plan()
                self.count = len(self.todo)
            elif self.todo:
                t = time.time()
                gene, value = self.todo.pop(0)
                self.sample(gene, value)
                self.log.append((gene, round(value, 3) if isinstance(value, float) else value, round(time.time() - t, 1)))
            else:
                self.write()
                self.done = True
                return None
        except Exception:
            import traceback
            self.error = traceback.format_exc()
            return None
        return 0.02

    def status(self):
        return dict(done=self.done, error=self.error, samples=f"{len(self.samples)}/{getattr(self, 'count', '?')}", last=self.log[-3:], seconds=round(time.time() - self.t0))

    # ------------------------------------------------------------ writing

    def write(self):
        import character_kit_file as kf
        return kf.write(self)
