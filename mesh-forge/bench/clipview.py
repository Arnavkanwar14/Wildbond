"""blender -b -P clipview.py -- rigged.glb out_prefix : render each glTF animation at 3 phases (front, workbench)."""
import sys

import bpy
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
mesh = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o.find_armature() is arm)
for o in bpy.context.scene.objects:
    if o.type == "MESH" and o is not mesh:
        o.hide_render = True
sc = bpy.context.scene
sc.render.engine = "BLENDER_WORKBENCH"
sc.display.shading.light = "STUDIO"
sc.display.shading.color_type = "TEXTURE"
sc.render.resolution_x = sc.render.resolution_y = 400
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = "ORTHO"
bb = [mesh.matrix_world @ Vector(c) for c in mesh.bound_box]
c = sum(bb, Vector()) / 8
size = max((max(p[i] for p in bb) - min(p[i] for p in bb)) for i in range(3))
cam.data.ortho_scale = size * 1.4
cam.location = c + Vector((size * 0.6, -size * 3, size * 0.4))
cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
arm.animation_data_create()
for act in bpy.data.actions:
    arm.animation_data.action = act
    if hasattr(arm.animation_data, "action_slot") and act.slots:
        arm.animation_data.action_slot = act.slots[0]
    f0, f1 = act.frame_range
    for k, ph in enumerate((0, 0.25, 0.5)):
        sc.frame_set(int(f0 + ph * (f1 - f0)))
        sc.render.filepath = f"{out}_{act.name}_{k}.png"
        bpy.ops.render.render(write_still=True)
print("CLIPS", [a.name for a in bpy.data.actions])
