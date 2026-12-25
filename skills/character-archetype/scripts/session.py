"""Interactive helpers: reload the toolkit, clear built characters, sheets."""
import importlib
import sys

import bpy

sys.dont_write_bytecode = True


def reload_all():
    import archetype_core, build_character, controls, export_character, hairdo, mh_assets, shape_fields, strands, studio
    for m in (archetype_core, mh_assets, shape_fields, strands, hairdo, controls, export_character, build_character, studio):
        importlib.reload(m)
    return build_character, studio


def clear(materials=False):
    """Remove every character built by this toolkit (nothing else)."""
    for c in list(bpy.data.collections):
        if any(o.type == "ARMATURE" and "archetype" in o for o in c.objects):
            for o in list(c.objects):
                bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.collections.remove(c)
    for block in (bpy.data.meshes, bpy.data.armatures):
        for d in list(block):
            if d.users == 0:
                block.remove(d)
    if materials:
        for m in list(bpy.data.materials):
            if m.name.startswith("character_") and m.users == 0:
                bpy.data.materials.remove(m)


def sheet(studio, folder, name, height=1.3, x=0.0):
    studio.shot(folder + name + "_front.jpg", (x, 0, height * 0.5), 3.4, 0, size=(800, 1000))
    studio.shot(folder + name + "_34.jpg", (x, 0, height * 0.5), 3.4, 38, size=(800, 1000))
    studio.shot(folder + name + "_face.jpg", (x, -0.05, height * 0.855), 1.35, 14, size=(1000, 1000))


def lineup(bc, archetype, who, spacing=0.95, **kw):
    """Build a row of individuals. who: [(world, individual), ...]. Returns rigs."""
    rigs = []
    for i, (w, n) in enumerate(who):
        x = (i - (len(who) - 1) / 2) * spacing
        rigs.append(bc.build(archetype, w, n, location=(x, 0, 0), **kw)[0])
    return rigs


def fresh(bc, archetype, world, individual, **kw):
    """Clear everything the toolkit made and build one individual with controls."""
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.scene.frame_set(1)
    clear(True)
    for c in list(bpy.data.collections):
        if c.name.startswith("WGTS_"):
            for o in list(c.objects):
                bpy.data.objects.remove(o, do_unlink=True)
            bpy.data.collections.remove(c)
    for a in list(bpy.data.actions):
        if a.users == 0:
            bpy.data.actions.remove(a)
    rig, objs = bc.build(archetype, world, individual, controls=True, **kw)
    return rig, bpy.data.objects[rig.name + "_controls"], objs


def drift(mesh):
    """Largest vertex movement between rest and evaluated mesh, in metres."""
    import numpy as np
    e = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    a, b = (np.array([v.co[:] for v in m.vertices]) for m in (e, mesh.data))
    return float(abs(a - b).max())


def deliver(bc, archetype, world, individual, folder, **kw):
    """Build, animate and export one individual. Returns (file, check)."""
    import controls
    import export_character
    bpy.context.scene.render.fps = 30
    rig, ctl, _ = fresh(bc, archetype, world, individual, **kw)
    return export_character.export(rig, folder, clips(ctl, rig))


def clips(ctl, rig):
    """Every clip a docent has so far, ready for export."""
    import json
    import controls
    out = []
    for name, make, last in (("idle", controls.idle, 90), ("hop", controls.hop, 46), ("drop", controls.drop, 72), ("startle", controls.startle, 45), ("attend", controls.attend, controls.ATTEND[2]),
                             ("shy", controls.shy, 90), ("flirt", controls.flirt, 96),
                             *((n, lambda c, r, n=n: controls.gesture(c, r, n), controls.length(rig, n)) for n in json.loads(rig["gestures"]))):
        if rig.animation_data:
            rig.animation_data.action = None
        controls.rest(ctl)
        action = make(ctl, rig)
        controls.follow_arms(ctl, last)
        out.append((action, rig.animation_data.action, name, (1, last)))
    return out


def portraits(studio, rigs, path, turns=(14, 90, 165), size=(480, 560), distance=1.75, z=1.08):
    """Head-and-shoulders of each character alone. Files: path + turn index + character index."""
    for r in rigs:
        r.users_collection[0].hide_render = True
    for i, r in enumerate(rigs):
        r.users_collection[0].hide_render = False
        for j, a in enumerate(turns):
            studio.shot(f"{path}{j}{i}.jpg", (r.location.x, -0.02, z), distance, a, size=size)
        r.users_collection[0].hide_render = True
    for r in rigs:
        r.users_collection[0].hide_render = False


def hair_lab(bc, studio, archetype, styles, path, age=0.88, world=9, individual=1, **kw):
    """The same docent in several hairstyles, photographed front, side and back."""
    import contextlib
    import io
    with contextlib.redirect_stdout(io.StringIO()):
        clear()
        same = {"age": age, "hair.part": 0.35, "hair.lean": 0, "hair.out": 0.05, "hair.wave": 0.05, "hair.curl": 0, "hair.flick": 0.05,
                "hair.length": 1, "hair.volume": 1, "hair.locks": 1, "hair.neck": 1, "hair.chin": 0.8, "hair.streak": 0}
        rigs = [bc.build(archetype, world, individual, location=(i * 0.9, 0, 0), name=f"lab_{n}",
                         overrides=dict(same, **{"hair.style": n}), **kw)[0] for i, n in enumerate(styles)]
        portraits(studio, rigs, path, turns=(14, 75, 155), size=(400, 440), distance=1.95, z=1.16)
    return rigs


def clear_view(rig):
    """Share of the ears, lobes and face that head hair hides, seen from the front,
    the quarter and the side. Lines of sight blocked by the body itself do not count."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    part = {o.name.rsplit(".", 1)[1]: o.data for o in rig.users_collection[0].objects if o.type == "MESH" and "." in o.name}
    body, hair = part["body"], part["hair"]
    names = {g.index: g.name for g in bpy.data.objects[rig.name + ".body"].vertex_groups}
    # brows and lashes are the short strands low on the face: leave out everything the eye bones' height covers
    eye = rig.data.bones["eye_l"].head_local
    solid = BVHTree.FromPolygons([v.co for v in body.vertices], [p.vertices for p in body.polygons])
    co = [v.co for v in hair.vertices]
    face_y = rig.data.bones["ear_01_l"].head_local.y
    keep = [p.vertices for p in hair.polygons if not (co[p.vertices[0]].y < face_y - 0.045 and abs(co[p.vertices[0]].z - eye.z) < 0.07)]
    locks = BVHTree.FromPolygons(co, keep)
    groups = {"ear": [], "lobe": [], "face": []}
    for v in body.vertices:
        w = {names[g.group]: g.weight for g in v.groups}
        for s in "lr":
            if sum(x for n, x in w.items() if n.startswith("ear_lobe") and n.endswith(s)) > 0.5:
                groups["lobe"].append(v)
            elif w.get("ear_01_" + s, 0) > 0.5:
                groups["ear"].append(v)
        if v.co.y < face_y - 0.06 and eye.z - 0.10 < v.co.z < eye.z + 0.06:
            groups["face"].append(v)
    out = {}
    for name, verts in groups.items():
        for view, d in (("front", (0, -1)), ("quarter", (0.7, -0.7)), ("side", (1, 0))):
            seen = hidden = 0
            for v in verts[:: max(1, len(verts) // 400)]:
                x = 1 if v.co.x > 0 else -1
                ray = Vector((d[0] * x, d[1], 0)).normalized()
                p = v.co + v.normal * 0.002
                if v.normal.dot(ray) < 0.1 or solid.ray_cast(p, ray)[0] is not None:
                    continue
                seen += 1
                hidden += locks.ray_cast(p, ray)[0] is not None
            out[f"{name} {view}"] = round(hidden / seen, 3) if seen else None
    return out


def reexport(rig, folder):
    """Make the clips afresh for a character standing in the scene, and export it."""
    import contextlib
    import io
    import controls
    import export_character
    ctl = bpy.data.objects[rig.name + "_controls"]
    # every frame would otherwise work out all the other characters as well
    own = {c.name for c in rig.users_collection}
    others = [c for c in bpy.data.collections if c.name.startswith("docent_w") and c.name not in own and not c.hide_viewport]
    for c in others:
        c.hide_viewport = True
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            file, check = export_character.export(rig, folder, clips(ctl, rig))
    finally:
        for c in others:
            c.hide_viewport = False
    ctl.animation_data_clear()
    rig.animation_data.action = None
    controls.zero(rig)
    controls.rest(ctl)
    controls.stand(ctl)
    controls.straighten(ctl)
    return check


def settle_in_scene(bc, archetype, world, individual, location, folder, **kw):
    """Build with controls, export with every clip, and leave it standing in the scene."""
    import contextlib
    import io
    import controls
    import export_character
    with contextlib.redirect_stdout(io.StringIO()):
        bpy.context.scene.frame_set(1)
        rig = bc.build(archetype, world, individual, location=location, controls=True, **kw)[0]
        ctl = bpy.data.objects[rig.name + "_controls"]
        file, check = export_character.export(rig, folder, clips(ctl, rig))
    ctl.animation_data_clear()
    rig.animation_data.action = None
    controls.zero(rig)
    for a in list(bpy.data.actions):
        if a.users == 0:
            bpy.data.actions.remove(a)
    controls.rest(ctl)
    controls.stand(ctl)
    controls.straighten(ctl)
    return rig, check


# joints whose hair is not part of a hairstyle bust; fingers and toes have names of their own
LIMBS = ("arm", "hand", "thigh", "calf", "foot", "ball", "toe", "index", "middle", "ring", "pinky", "thumb")


def hair_bust(bc, archetype, style, folder, world=9, individual=1, age=0.88, **kw):
    """One inventory hairstyle as an asset of its own: head, shoulders and hair with
    its movements, no body or facial shapes. Writes GLB, recipe and provenance."""
    import contextlib
    import io
    import json
    import os

    import bmesh
    import export_character
    import hairdo
    same = {"age": age, "hair.part": 0.35, "hair.lean": 0, "hair.out": 0.05, "hair.wave": 0.05, "hair.curl": 0, "hair.flick": 0.05,
            "hair.length": 1, "hair.volume": 1, "hair.locks": 1, "hair.neck": 1, "hair.chin": 0.8, "hair.streak": 0}
    name = f"docent_hair_{style}"
    with contextlib.redirect_stdout(io.StringIO()):
        rig, objs = bc.build(archetype, world, individual, name=name, overrides=dict(same, **{"hair.style": style}), **kw)
        floor = rig.data.bones["spine_02"].head_local.z
        for o in list(objs):
            part = o.name.rsplit(".", 1)[1]
            if part not in ("body", "bodice", "eyes", "hair"):
                bpy.data.objects.remove(o, do_unlink=True)
                continue
            keys = o.data.shape_keys
            if keys:
                keys.animation_data_clear()
                for k in list(keys.key_blocks)[1:]:
                    if k.name in hairdo.STATES:
                        k.value = 0
                    else:
                        o.shape_key_remove(k)
                if len(keys.key_blocks) == 1:
                    o.shape_key_clear()
            bm = bmesh.new()
            bm.from_mesh(o.data)
            gone = []
            for f in bm.faces:
                c = f.calc_center_median()
                if part in ("body", "bodice") and (c.z < floor or part == "body" and abs(c.x) > 0.17):
                    gone.append(f)
            if part == "hair":  # arm and leg hair goes with the arms and legs
                limb = {g.index for g in o.vertex_groups if any(w in g.name for w in LIMBS)}
                lay = bm.verts.layers.deform.active
                gone += [f for f in bm.faces if sum(x for g, x in f.verts[0][lay].items() if g in limb) > 0.4]
            bmesh.ops.delete(bm, geom=gone, context="FACES")
            bm.to_mesh(o.data)
            bm.free()
        glb, check = export_character.export(rig, folder)
    check["ok"] = check["morphs"] == len(hairdo.STATES) and not check["morphs_on"] and len(check["joints"]) == 1
    recipe = {"schema": "fracto-hairstyle/1", "style": style, "weights": bc.core.load_archetype(archetype)["inventory"][style],
              "shown_on": {"archetype": "docent", "world": world, "individual": individual, "overrides": same},
              "movements": list(hairdo.STATES)}
    with open(os.path.join(os.path.dirname(glb), "hairstyle.json"), "w", encoding="utf-8") as f:
        json.dump(recipe, f, indent=2)
    prov = export_character.provenance(rig)
    prov["parts"] = [p for p in prov["parts"] if "ARKit" not in p["part"]]  # removed above
    with open(os.path.join(os.path.dirname(glb), "fracto-provenance.json"), "w", encoding="utf-8") as f:
        json.dump(prov, f, indent=2)
    os.remove(os.path.join(os.path.dirname(glb), "genome.json"))
    c = rig.users_collection[0]
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(c)
    return glb, check
