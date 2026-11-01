"""Face close-ups for judging face detail (PLAN.md Stage F0): one row per GLB, front + 3/4 + clay front.

blender -b -P bench/facecrop.py -- head.json out.png a.glb [b.glb ...]
head.json: {"center", "radius"} in glTF coordinates (meshforge/face_detail.py writes it; core.find_head returns it).
All GLBs must share the run's coordinates (mesh.glb, game.glb and edits of them do).
"""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
head = json.load(open(args[0]))
out, glbs = Path(args[1]).resolve(), [str(Path(p).resolve()) for p in args[2:]]
gx, gy, gz = head["center"]
c, r = Vector((gx, -gz, gy)), head["radius"]
S = 384


def render(tag):
    sc = bpy.context.scene
    sc.render.filepath = str(out.with_name(f"_{tag}.png"))
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(sc.render.filepath)
    px = np.array(img.pixels[:], np.float32).reshape(S, S, 4)
    Path(sc.render.filepath).unlink()
    return px


rows = []
for g in glbs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=g)
    sc = bpy.context.scene
    for o in [o for o in sc.objects if o.type == "ARMATURE"]:
        o.data.pose_position = "REST"
        for s in {pb.custom_shape for pb in o.pose.bones if pb.custom_shape}:  # importer's bone display shape
            bpy.data.objects.remove(s, do_unlink=True)
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.render.resolution_x = sc.render.resolution_y = S
    sc.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.8, 0.8, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    sc.world = world
    key = bpy.data.objects.new("key", bpy.data.lights.new("key", "SUN"))
    key.data.energy = 3
    key.rotation_euler = (math.radians(50), 0, math.radians(-30))
    sc.collection.objects.link(key)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 85
    sc.collection.objects.link(cam)
    sc.camera = cam
    row = []
    for tag, az in (("front", 0), ("34", 40), ("clay", 0)):
        if tag == "clay":
            clay = bpy.data.materials.new("clay")
            clay.use_nodes = True
            clay.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.6, 0.6, 0.62, 1)
            for o in sc.objects:
                if o.type == "MESH":
                    o.data.materials.clear()
                    o.data.materials.append(clay)
        a = math.radians(az)
        dist = r * 2.6 / math.tan(cam.data.angle / 2) / 2 + r
        cam.location = c + Vector((dist * math.sin(a), -dist * math.cos(a), 0.15 * r))
        cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
        row.append(render(tag))
    rows.append(np.concatenate(row, 1))
grid = np.concatenate(rows[::-1], 0)  # Blender images are bottom-up: first GLB ends on top
img = bpy.data.images.new("grid", grid.shape[1], grid.shape[0])
img.pixels.foreach_set(grid.ravel())
img.filepath_raw = str(out)
img.file_format = "PNG"
img.save()
print("FACECROP", out, [Path(g).name for g in glbs])
