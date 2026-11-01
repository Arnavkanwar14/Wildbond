"""Real eyes: a shallow socket pressed into the face plus a separate almond eye part with a glowing (emissive) material
(runs in Blender, CPU only). Painted eyes looked stuck on (Zenithowl, 2026-10-30, Arnav: "eyes first, research how to
add eyes"): games use a separate eye in a recessed socket, so the face itself forms the lid rim; stylized eyes are
flat almonds, glowing ones emissive.

blender -b -P meshforge/blender_eye_mesh.py -- mesh.glb out.glb '{"u", "v", "len", "tilt", "x0", "iris", "glow",
    "pupil", "depth"}'
u, v, len, tilt, x0: as blender_eye_paint.py; open: almond height / length (the eye on the +x side ortho, head facing glTF +z). iris: bright centre,
glow: edge colour, pupil: slit colour (RGB 0-1). depth: socket depth as a fraction of len. Prints EYES {...}.
"""
import json
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, out, opt = sys.argv[sys.argv.index("--") + 1:]
opt = json.loads(opt)
iris, glow = np.array(opt.get("iris", (0.85, 1.0, 0.97))), np.array(opt.get("glow", (0.05, 0.6, 0.65)))
pupil, depth = np.array(opt.get("pupil", (0.01, 0.08, 0.1))), opt.get("depth", 0.05)
OPEN = opt.get("open", 0.62)  # almond half-height / half-length (0.42 read as a thin slit on Zenithowl)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
tgt = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mw, inv = tgt.matrix_world.copy(), tgt.matrix_world.inverted()
pts = np.array([mw @ v.co for v in tgt.data.vertices])
lo, hi = pts.min(0), pts.max(0)
span = max(hi[1] - lo[1], hi[2] - lo[2])
ey, ez = lo[1] + opt["u"] * (hi[1] - lo[1]), hi[2] - opt["v"] * (hi[2] - lo[2])
L = opt["len"] * span
t = np.radians(opt.get("tilt", 12))


def hits():
    tree = BVHTree.FromObject(tgt, bpy.context.evaluated_depsgraph_get())
    found = []
    for sx in (1, -1):
        if "x0" in opt:
            o, d = Vector((opt["x0"], ey, ez)), Vector((sx, 0, 0))
        else:
            o, d = Vector((hi[0] + 1 if sx > 0 else lo[0] - 1, ey, ez)), Vector((-sx, 0, 0))
        hit, nrm, _, _ = tree.ray_cast(inv @ o, inv.to_3x3() @ d)
        if hit:
            n = np.array((mw.to_3x3() @ nrm).normalized())
            if n[0] * sx < 0:  # hit from inside: the normal faces in
                n = -n
            fwd = np.array([0, -1, 0]) - n * -n[1]  # head forward (glTF +z = Blender -y) in the surface plane
            fwd /= np.linalg.norm(fwd)
            up = np.cross(n, fwd)
            up = up if up[2] > 0 else -up
            f2, u2 = fwd * np.cos(t) - up * np.sin(t), fwd * np.sin(t) + up * np.cos(t)  # back end (-fwd) rises
            found.append((np.array(mw @ hit), n, f2, u2, tree))
    return found


def almond(a, b):  # a along the eye (-1..1), b across; <1 inside
    lens = OPEN * np.clip(1 - a * a, 1e-6, None) ** 0.8
    return np.maximum(np.abs(b) / lens, np.abs(a))


# 1. sockets: press the face in inside a slightly larger almond, smooth falloff (the skin around becomes the lid)
eyes = hits()
co = np.array([v.co for v in tgt.data.vertices])
W = pts.copy()
for e, n, f, u, _ in eyes:
    d = W - e
    a, b, h = 2 * (d @ f) / L, 2 * (d @ u) / L, d @ n
    q = almond(a / 1.25, b / 1.25)
    w = np.clip((1.15 - q) / 0.4, 0, 1) * (np.abs(h) < 0.4 * L)
    W -= n * (depth * L * w * w * (3 - 2 * w))[:, None]
local = np.c_[W, np.ones(len(W))] @ np.array(inv).T
tgt.data.vertices.foreach_set("co", local[:, :3].ravel())
tgt.data.update()

# 2. eye texture: glow gradient, vertical slit pupil, highlight, thin upper lid line
S = 256
yy, xx = np.mgrid[0:S, 0:S]
A, B = 2 * xx / (S - 1) - 1, 2 * yy / (S - 1) - 1  # image x -> along the eye (front end at +1), y -> up
q = almond(A, B)
r = np.hypot(A * 1.0, B * 2.0)
img = glow[None, None] + (iris - glow)[None, None] * np.clip(1 - r, 0, 1)[..., None] ** 1.5
ph = 0.85 * OPEN
slit = (np.abs(A + 0.05) < 0.09 * np.sqrt(np.clip(1 - (B / ph) ** 2, 0, 1))) & (np.abs(B) < ph)
img[slit] = pupil
hl = np.hypot(A + 0.28, B - 0.3 * OPEN) < 0.1
img[hl] = (1, 1, 1)
lens = OPEN * np.clip(1 - A * A, 1e-6, None) ** 0.8
lash = ((B > 0) & (B / lens > 0.86)) | (np.abs(A) > 0.94)  # thin upper lid line only
img[lash] = (0.02, 0.03, 0.04)
px = np.concatenate([img, np.ones((S, S, 1))], -1).astype(np.float32)
tex = bpy.data.images.new("eye", S, S)
tex.pixels.foreach_set(px.ravel())
tex.pack()
mat = bpy.data.materials.new("eye")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
tn = nt.nodes.new("ShaderNodeTexImage")
tn.image = tex
nt.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tn.outputs["Color"], bsdf.inputs["Emission Color"])
bsdf.inputs["Emission Strength"].default_value = 2.0
bsdf.inputs["Roughness"].default_value = 0.3

# 3. eye parts: an almond grid laid onto the socket floor, a hair above it
made = []
for i, (e, n, f, u, _) in enumerate(hits()):
    tree = BVHTree.FromObject(tgt, bpy.context.evaluated_depsgraph_get())
    NA, NB = 40, 20
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new()
    grid = {}
    for ia in range(NA + 1):
        for ib in range(NB + 1):
            a, b = 2 * ia / NA - 1, 0.5 * (2 * ib / NB - 1)
            p = e + f * (a * L / 2) + u * (b * L / 2)
            hit, _, _, _ = tree.ray_cast(inv @ Vector(p + n * L), inv.to_3x3() @ Vector(-n))
            q3 = np.array(mw @ hit) if hit else p
            grid[ia, ib] = (bm.verts.new(q3 + n * 0.004 * L), (a + 1) / 2, b + 0.5)
    for ia in range(NA):
        for ib in range(NB):
            cs = [(ia, ib), (ia + 1, ib), (ia + 1, ib + 1), (ia, ib + 1)]
            if min(almond(2 * k[0] / NA - 1, 2 * (0.5 * (2 * k[1] / NB - 1))) for k in cs) > 1:
                continue
            face = bm.faces.new([grid[k][0] for k in cs])
            for loop, k in zip(face.loops, cs):
                loop[uv_l].uv = (grid[k][1], grid[k][2])
    me = bpy.data.meshes.new(f"eye{i}")
    bm.normal_update()
    bm.to_mesh(me)
    if (np.array(me.polygons[0].normal) @ n) < 0 if len(me.polygons) else False:
        for p in me.polygons:
            p.flip()
    ob = bpy.data.objects.new(f"eye{i}", me)
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    made.append(ob)

bpy.ops.object.select_all(action="DESELECT")
for o in [tgt] + made:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("EYES " + json.dumps({"eyes": [[round(float(x), 3) for x in e] for e, *_ in eyes],
                            "parts": [len(o.data.polygons) for o in made]}))
