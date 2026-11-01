"""blender -b -P bench/glbinfo.py -- file.glb : one JSON line INFO {bones, clips, size (Blender XYZ, m), min_z,
centre_xy, base_colour (mean RGB of each base-colour texture)} to check edits without eyeballing."""
import json
import sys

import bpy
import numpy as np
from mathutils import Vector

src = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = bpy.context.scene.objects
arm = next((o for o in objs if o.type == "ARMATURE"), None)
shapes = {pb.custom_shape for pb in arm.pose.bones if pb.custom_shape} if arm else set()  # importer's bone display
meshes = [o for o in objs if o.type == "MESH" and o not in shapes]
if arm:
    arm.data.pose_position = "REST"
bpy.context.view_layer.update()
pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = [min(p[i] for p in pts) for i in range(3)]
hi = [max(p[i] for p in pts) for i in range(3)]
cols = []
for mat in bpy.data.materials:
    for node in (mat.node_tree.nodes if mat.use_nodes else []):
        if node.type == "BSDF_PRINCIPLED":
            for l in node.inputs["Base Color"].links:
                if l.from_node.type == "TEX_IMAGE" and l.from_node.image:
                    px = np.empty(len(l.from_node.image.pixels), np.float32)
                    l.from_node.image.pixels.foreach_get(px)
                    cols.append(px.reshape(-1, 4)[:, :3].mean(0).round(3).tolist())
print("INFO " + json.dumps({"bones": sorted(b.name for b in arm.data.bones) if arm else [],
                            "clips": sorted(a.name for a in bpy.data.actions),
                            "size": [round(hi[i] - lo[i], 3) for i in range(3)], "min_z": round(lo[2], 3),
                            "centre_xy": [round((hi[i] + lo[i]) / 2, 3) for i in range(2)], "base_colour": cols}))
