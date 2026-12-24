"""Preview renders: neutral studio, framed on one or more characters."""
import math

import bpy
from mathutils import Vector


def setup(size=(900, 1100), samples=48):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in [e.identifier for e in type(sc.render).bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "JPEG"
    sc.eevee.taa_render_samples = samples
    if hasattr(sc.eevee, "use_raytracing"):
        sc.eevee.use_raytracing = True
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    w = sc.world or bpy.data.worlds.new("World")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.20, 0.21, 0.24, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    if "studio" not in bpy.data.collections:
        c = bpy.data.collections.new("studio")
        sc.collection.children.link(c)
        for name, loc, energy, area, colour in (
            ("key", (-1.8, -2.6, 2.5), 120, 1.2, (1, 0.94, 0.86)),
            ("fill", (2.4, -2.0, 1.3), 35, 2.0, (0.8, 0.88, 1)),
            ("rim", (1.2, 2.2, 2.4), 130, 1.0, (1, 0.96, 0.9)),
        ):
            l = bpy.data.lights.new("studio_" + name, "AREA")
            l.energy, l.size, l.color = energy, area, colour
            o = bpy.data.objects.new("studio_" + name, l)
            o.location = loc
            o.rotation_euler = (Vector((0, 0, 0.8)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
            c.objects.link(o)
        me = bpy.data.meshes.new("studio_floor")
        me.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
        m = bpy.data.materials.new("studio_floor")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.16, 0.18, 1)
        me.materials.append(m)
        c.objects.link(bpy.data.objects.new("studio_floor", me))
        cam = bpy.data.objects.new("studio_camera", bpy.data.cameras.new("studio_camera"))
        c.objects.link(cam)
    for n in ("Light", "Camera"):
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n])
    sc.camera = bpy.data.objects["studio_camera"]
    return sc.camera


def shot(path, target, distance, turn=0.0, pitch=4.0, lens=70, size=None):
    """Render looking at target from `turn` degrees off the front (+ = its left)."""
    cam = bpy.context.scene.camera
    for name, x in (("key", -1.8), ("fill", 2.4), ("rim", 1.2)):  # lights travel with the subject
        bpy.data.objects["studio_" + name].location.x = x + target[0]
    if size:
        bpy.context.scene.render.resolution_x, bpy.context.scene.render.resolution_y = size
    a, p = math.radians(turn), math.radians(pitch)
    d = Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p)))
    cam.location = Vector(target) + d * distance
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
