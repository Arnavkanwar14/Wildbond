# Paint leg_swap.py's patch from the two source parts (selected-to-active bake: each texel takes the nearest surface),
# then export it together with the untouched old body.
#   blender -b -P tools/kaggle/blender_patch_paint.py -- patch.glb src_old.glb src_new.glb body.glb out.glb
import json
import sys

import bpy

patch_p, src_old, src_new, body_p, out = sys.argv[sys.argv.index("--") + 1:]
RAY = 0.1  # the patch sits up to a few cm off both sources (0.06 left grey misses on the fillets)

bpy.ops.wm.read_factory_settings(use_empty=True)


def load(p):
    bpy.ops.import_scene.gltf(filepath=p)
    return [o for o in bpy.context.selected_objects if o.type == "MESH"]


patch = load(patch_p)[0]
sources = load(src_old) + load(src_new)
mat = patch.active_material
node = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE")
img = node.image
img.generated_color = (0.5, 0.5, 0.5, 1)
mat.node_tree.nodes.active = node
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
b = sc.render.bake
b.use_selected_to_active, b.cage_extrusion, b.max_ray_distance, b.margin = True, RAY, 2 * RAY, 8
b.use_pass_direct = b.use_pass_indirect = False
b.use_pass_color = True
bpy.ops.object.select_all(action="DESELECT")
for o in sources:
    o.select_set(True)
patch.select_set(True)
bpy.context.view_layer.objects.active = patch
bpy.ops.object.bake(type="DIFFUSE")
img.pack()
for o in sources:
    bpy.data.objects.remove(o)
body = load(body_p)
bpy.ops.object.select_all(action="DESELECT")
for o in body + [patch]:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("PATCH " + json.dumps({"sources": len(sources), "texture": list(img.size)}))
