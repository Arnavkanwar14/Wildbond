"""Make the face's paint symmetric: copy the head's better side onto the other side (runs in Blender, CPU only).

blender -b -P meshforge/blender_face_mirror.py -- mesh.glb out.glb '{"center", "radius", "fade", "normal", "point"}'
center/radius: the head sphere (glTF). normal/point: the head's own mirror plane (glTF), from meshforge.face_mirror.
Texels on the plane's negative side within fade[0]*radius take the colour of the texel nearest their mirror image,
fading back to their own paint by fade[1]*radius. Prints one JSON line: MIRROR {"texels", "hit"}.
"""
import json
import sys

import bpy
import numpy as np

src, out, opt = sys.argv[sys.argv.index("--") + 1:]
opt = json.loads(opt)
G2B = lambda v: np.array([v[0], -v[2], v[1]])  # glTF Y-up -> Blender Z-up
centre, n, p0 = G2B(opt["center"]), G2B(opt["normal"]), G2B(opt["point"])
n = n / np.linalg.norm(n)
r = opt["radius"]
f0, f1 = (f * r for f in opt["fade"])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
tgt = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mat = tgt.active_material
bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
base = next(l.from_node.image for l in bsdf.inputs["Base Color"].links if l.from_node.type == "TEX_IMAGE")
w, h = base.size

sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
sc.render.bake.margin = 8

# world position of every texel (as blender_face_merge.py)
pm = bpy.data.materials.new("pos")
pm.use_nodes = True
nt = pm.node_tree
nt.nodes.remove(nt.nodes["Principled BSDF"])
em = nt.nodes.new("ShaderNodeEmission")
nt.links.new(nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"], em.inputs["Color"])
nt.links.new(em.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
img = bpy.data.images.new("pos", w, h, alpha=True, float_buffer=True)
img.colorspace_settings.name = "Non-Color"
img.generated_color = (0, 0, 0, 0)
node = nt.nodes.new("ShaderNodeTexImage")
node.image = img
nt.nodes.active = node
tgt.data.materials[0] = pm
bpy.ops.object.select_all(action="DESELECT")
tgt.select_set(True)
bpy.context.view_layer.objects.active = tgt
bpy.ops.object.bake(type="EMIT")
tgt.data.materials[0] = mat
pos = np.empty(w * h * 4, np.float32)
img.pixels.foreach_get(pos)
pos = pos.reshape(-1, 4)[:, :3]
col = np.empty(w * h * 4, np.float32)
base.pixels.foreach_get(col)
col = col.reshape(-1, 4)

hit = np.abs(pos).sum(1) > 0
d = np.linalg.norm(pos - centre, axis=1)
side = (pos - p0) @ n
near = hit & (d < f1 * 1.1)
good = near & (side > 0)
bad = np.flatnonzero(near & (side < 0) & (d < f1))

# nearest good texel to each bad texel's mirror image (an exact hash-cell match found only 6% on Zaratusk)
from mathutils import kdtree

gi = np.flatnonzero(good)
tree = kdtree.KDTree(len(gi))
for k, p in enumerate(pos[gi]):
    tree.insert(p, k)
tree.balance()
mir = pos[bad] - 2 * side[bad, None] * n
near_k = np.array([tree.find(m) for m in mir], dtype=object)
dist = np.array([f[2] for f in near_k], np.float32)
found = dist < r * opt.get("reach", 0.05)  # mirror image lands on the surface, not in a hole or off the head
# (Zaratusk's lumpy brow: 0.05 left a third of the bad side unpainted, so face_sym.py passes 0.15)
src_i = gi[np.array([f[1] for f in near_k])[found]]
dst_i = bad[found]
t = np.clip((d[dst_i] - f0) / (f1 - f0), 0, 1)
wt = (1 - t * t * (3 - 2 * t))[:, None]
col[dst_i, :3] = col[dst_i, :3] * (1 - wt) + col[src_i, :3] * wt
base.pixels.foreach_set(col.ravel())
base.update()
base.pack()
bpy.ops.object.select_all(action="DESELECT")
tgt.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("MIRROR " + json.dumps({"texels": int(len(bad)), "hit": int(found.sum())}))
