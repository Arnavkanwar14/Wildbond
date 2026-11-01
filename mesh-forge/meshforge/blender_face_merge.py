"""Bake a repainted head onto the full mesh's base-colour texture (runs in Blender, CPU only).

blender -b -P meshforge/blender_face_merge.py -- mesh.glb head_textured.obj out.glb '{"center", "radius", "fade"}'
center/radius: P3-SAM head sphere in glTF coordinates. Texels nearer than fade[0]*radius take the head paint, fading
to the old texture by fade[1]*radius. The head paint is matched to the old colours (mean/std per channel over the
blend region, mean only) so the neck shows no tone step. Prints one JSON line: FACE {"texels", "shift"}.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

src, head_obj, out, opt = sys.argv[sys.argv.index("--") + 1:]
opt = json.loads(opt)
gx, gy, gz = opt["center"]
centre = np.array([gx, -gz, gy])  # glTF Y-up -> Blender Z-up, as the importers do
f0, f1 = (f * opt["radius"] for f in opt["fade"])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
tgt = next(o for o in bpy.context.scene.objects if o.type == "MESH")
bpy.ops.wm.obj_import(filepath=head_obj)
head = next(o for o in bpy.context.scene.objects if o.type == "MESH" and o is not tgt)
for m in head.data.materials:  # Paint's metallic map (map_Pm) would bake its metal texels black (see blender_game.py)
    met = m.node_tree.nodes["Principled BSDF"].inputs["Metallic"]
    for l in list(met.links):
        m.node_tree.links.remove(l)
    met.default_value = 0.0
mat = tgt.active_material
bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
base = next(l.from_node.image for l in bsdf.inputs["Base Color"].links if l.from_node.type == "TEX_IMAGE")
w, h = base.size

sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
bk = sc.render.bake
bk.margin = 8


def target_image(name, float_buffer):
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=float_buffer)
    img.generated_color = (0, 0, 0, 0)
    if float_buffer:
        img.colorspace_settings.name = "Non-Color"
    return img


def active_node(material, img):
    node = material.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = img
    material.node_tree.nodes.active = node
    return node


def select(*objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[-1]


def pixels(img):
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(-1, 4)


# 1) world position of every texel: bake an emission shader that outputs the position
pos_mat = bpy.data.materials.new("pos")
pos_mat.use_nodes = True
nt = pos_mat.node_tree
nt.nodes.remove(nt.nodes["Principled BSDF"])
em = nt.nodes.new("ShaderNodeEmission")
nt.links.new(nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"], em.inputs["Color"])
nt.links.new(em.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
pos_img = target_image("pos", True)
active_node(pos_mat, pos_img)
tgt.data.materials[0] = pos_mat
select(tgt)
bpy.ops.object.bake(type="EMIT")
tgt.data.materials[0] = mat

# 2) the head paint, projected from the head mesh (same surface) onto the full mesh's UVs
bake_img = target_image("head_bake", False)
active_node(mat, bake_img)
dims = max(tgt.dimensions)
bk.use_selected_to_active = True
bk.cage_extrusion = 0.01 * dims
bk.max_ray_distance = 0.05 * dims
select(head, tgt)
bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
bake_img.filepath_raw = str(Path(head_obj).with_name("head_bake.png"))
bake_img.file_format = "PNG"
bake_img.save()

# 3) blend by distance from the head centre, colour-matched to the old texture
pos, new, old = pixels(pos_img), pixels(bake_img), pixels(base)
d = np.linalg.norm(pos[:, :3] - centre, axis=1)
t = np.clip((d - f0) / (f1 - f0), 0, 1)
hit = lambda p: (p[:, 3] > 0.5) | (np.abs(p[:, :3]).sum(1) > 0)  # texels the bake wrote (cleared to 0,0,0,0)
wt = (1 - t * t * (3 - 2 * t)) * hit(pos) * hit(new)
m = wt > 0.5
shift = [0.0, 0.0, 0.0]
if m.sum() > 100:
    # brightness only, capped: a per-channel shift recoloured Salamagnus's white face cyan because the sharper head
    # paint has more red than the old blurry one (2026-10-29). Matching the spread too would flatten the new detail
    s = float(np.clip(old[m, :3].mean() - new[m, :3].mean(), -0.08, 0.08))
    shift = [round(s, 3)] * 3
    new[:, :3] += s
old[:, :3] = old[:, :3] * (1 - wt[:, None]) + np.clip(new[:, :3], 0, 1) * wt[:, None]
base.pixels.foreach_set(old.ravel())
base.update()
base.pack()

for o in (head,):
    bpy.data.objects.remove(o, do_unlink=True)
for n in [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is bake_img]:
    mat.node_tree.nodes.remove(n)
select(tgt)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("FACE " + json.dumps({"texels": int(m.sum()), "texture": [w, h], "shift": shift}))
