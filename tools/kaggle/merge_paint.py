# Paint for a merge_halves.py shape, copied from the two painted sources instead of repainted (Arnav, 2026-10-30:
# Paint 2.1 on Salamagnus's merged shape gave red/white blotches; the old front and the new back were both liked).
# Bakes each source's base colour onto target's UVs (selected-to-active), then blends them with merge_halves' box weight.
#   blender -b -P tools/kaggle/merge_paint.py -- target.glb front.glb back.glb out.glb '{"min": [...], "max": [...]}'
import json
import sys

import bpy
import numpy as np

tgt_p, front_p, back_p, out, box = sys.argv[sys.argv.index("--") + 1:]
box = json.loads(box)
BAND, RAY = 0.2, 0.08  # BAND as in merge_halves.py; RAY: the shapes differ by up to a few cm at the seam

bpy.ops.wm.read_factory_settings(use_empty=True)


def load(p):
    bpy.ops.import_scene.gltf(filepath=p)
    return next(o for o in bpy.context.selected_objects if o.type == "MESH")


tgt, front, back = load(tgt_p), load(front_p), load(back_p)
mat = tgt.active_material
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
base = next(l.from_node.image for l in bsdf.inputs["Base Color"].links if l.from_node.type == "TEX_IMAGE")
w, h = base.size
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
sc.render.bake.margin = 8


def bake(src, kind, image_name, float_buf=False):
    """Bake into a fresh image on the target's UVs; src None = the target itself (position)."""
    img = bpy.data.images.new(image_name, w, h, alpha=True, float_buffer=float_buf)
    img.colorspace_settings.name = "Non-Color" if float_buf else "sRGB"
    img.generated_color = (0, 0, 0, 0)  # texels no ray reached keep alpha 0
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = img
    mat.node_tree.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    if src:
        src.select_set(True)
    tgt.select_set(True)
    bpy.context.view_layer.objects.active = tgt
    sc.render.bake.use_selected_to_active = bool(src)
    sc.render.bake.cage_extrusion = RAY
    sc.render.bake.max_ray_distance = RAY * 2
    if kind == "DIFFUSE":
        sc.render.bake.use_pass_direct = sc.render.bake.use_pass_indirect = False
        sc.render.bake.use_pass_color = True
    bpy.ops.object.bake(type=kind)
    mat.node_tree.nodes.remove(node)
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(-1, 4)


col_f = bake(front, "DIFFUSE", "front")
col_b = bake(back, "DIFFUSE", "back")
# texel positions on the target: temporary emission of the geometry position
links = mat.node_tree.links
em = mat.node_tree.nodes.new("ShaderNodeEmission")
links.new(mat.node_tree.nodes.new("ShaderNodeNewGeometry").outputs["Position"], em.inputs["Color"])
outn = next(n for n in mat.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
old_surface = outn.inputs["Surface"].links[0].from_socket
links.new(em.outputs["Emission"], outn.inputs["Surface"])
pos = bake(None, "EMIT", "pos", True)[:, :3]
links.new(old_surface, outn.inputs["Surface"])

g = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], 1)  # Blender Z-up -> glTF Y-up, the box's frame
gap = np.max(np.maximum(np.array(box["min"]) - g, g - np.array(box["max"])), 1).clip(0)
t = np.clip(1 - gap / BAND, 0, 1)
wt = (t * t * (3 - 2 * t))[:, None]
mix = col_f[:, :3] * wt + col_b[:, :3] * (1 - wt)
# a texel one source's ray missed (alpha 0) takes the other's colour
mix = np.where(col_f[:, 3:] < 0.5, col_b[:, :3], np.where(col_b[:, 3:] < 0.5, col_f[:, :3], mix))
px = np.empty(w * h * 4, np.float32)
base.pixels.foreach_get(px)
px = px.reshape(-1, 4)
hit = (col_f[:, 3] > 0.5) | (col_b[:, 3] > 0.5)
px[hit, :3] = mix[hit]
base.pixels.foreach_set(px.ravel())
base.update()
base.pack()
for o in (front, back):
    bpy.data.objects.remove(o)
bpy.ops.object.select_all(action="DESELECT")
tgt.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("MERGEPAINT " + json.dumps({"texels": int(hit.sum()), "front_share": round(float(wt[hit].mean()), 3)}))
