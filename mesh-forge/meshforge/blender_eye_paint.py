"""Paint eyes into the texture where the AI paint lost them (runs in Blender, CPU only).

blender -b -P meshforge/blender_eye_paint.py -- mesh.glb out.glb '{"u", "v", "len", "tilt", "iris", "glow"}'
u, v: the eye on the mesh's +x side ortho render, framed on the mesh bounds (head facing glTF +z, image-left), as
fractions of the image. len: eye length as a fraction of that image's larger side. tilt: degrees the eye's back end
rises. iris/glow/rim: RGB 0-1. The point is found by casting from +x and from -x, so both eyes get painted (Arnav,
2026-10-30: Lunavore's face pass gave white patches, "no eyes?"). Prints one JSON line: EYES {"eyes", "texels"}.
"""
import json
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, out, opt = sys.argv[sys.argv.index("--") + 1:]
opt = json.loads(opt)
iris, glow, rim = np.array(opt.get("iris", (0.92, 0.96, 1.0))), np.array(opt.get("glow", (0.35, 0.7, 1.0))), np.array(opt.get("rim", (0.03, 0.04, 0.08)))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
tgt = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mat = tgt.active_material
bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
base = next(l.from_node.image for l in bsdf.inputs["Base Color"].links if l.from_node.type == "TEX_IMAGE")
w, h = base.size

# the side render's framing (ortho.py): image-left is Blender lo.y (glTF +z), top is hi.z
pts = np.array([tgt.matrix_world @ v.co for v in tgt.data.vertices])
lo, hi = pts.min(0), pts.max(0)
span = max(hi[1] - lo[1], hi[2] - lo[2])
ey, ez = lo[1] + opt["u"] * (hi[1] - lo[1]), hi[2] - opt["v"] * (hi[2] - lo[2])
L = opt["len"] * span

bm_tree = BVHTree.FromObject(tgt, bpy.context.evaluated_depsgraph_get())  # local space: the importer rotates the object
mw, inv = tgt.matrix_world, tgt.matrix_world.inverted()
eyes = []
for sx in (1, -1):  # cast inwards from +x, then from -x; with "x0" (Blender x inside the head) outwards from there,
    # so a wing or arm in front of the face can't catch the ray (Zenithowl, 2026-10-30)
    if "x0" in opt:
        o, d = inv @ Vector((opt["x0"], ey, ez)), inv.to_3x3() @ Vector((sx, 0, 0))
    else:
        o, d = inv @ Vector((hi[0] + 1 if sx > 0 else lo[0] - 1, ey, ez)), inv.to_3x3() @ Vector((-sx, 0, 0))
    hit, nrm, _, _ = bm_tree.ray_cast(o, d)
    if hit:
        n = (mw.to_3x3() @ nrm).normalized()
        eyes.append((np.array(mw @ hit), np.array(n), sx))

sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 1
sc.render.bake.margin = 8
# world position of every texel (as blender_face_mirror.py)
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

painted = 0
t = np.radians(opt.get("tilt", 12))
for e, n, sx in eyes:
    fwd = np.array([0, -1, 0]) - n * n[1] * -1  # glTF +z is Blender -y: the head's forward, in the surface plane
    fwd /= np.linalg.norm(fwd)
    up = np.cross(n, fwd) * sx  # same screen-up on both sides
    if up[2] < 0:
        up = -up
    d = pos - e
    near = (np.abs(d @ n) < 0.5 * L) & (np.linalg.norm(d, axis=1) < L)
    i = np.flatnonzero(near)
    a, b = d[i] @ fwd, d[i] @ up
    a, b = a * np.cos(t) + b * np.sin(t), -a * np.sin(t) + b * np.cos(t)  # back end (-fwd) rises by tilt
    x = 2 * a / L
    lens = 0.32 * L * np.clip(1 - x * x, 0, None)  # almond: half-height 0.16 L at the middle, 0 at the corners
    q = np.where(lens > 0, np.abs(b) / np.maximum(lens, 1e-9), 9)
    q = np.maximum(q, np.abs(x))  # normalised distance from the centre, 1 at the outline
    c = np.where(q[:, None] < 0.55, iris, np.where(q[:, None] < 0.85, glow, rim))
    wgt = np.clip((1.15 - q) / 0.15, 0, 1)[:, None]  # soft outer edge
    col[i, :3] = col[i, :3] * (1 - wgt) + c * wgt
    painted += int((wgt > 0).sum())

base.pixels.foreach_set(col.ravel())
base.update()
base.pack()
bpy.ops.object.select_all(action="DESELECT")
tgt.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("EYES " + json.dumps({"eyes": [[round(float(v), 3) for v in e] for e, _, _ in eyes], "texels": painted}))
