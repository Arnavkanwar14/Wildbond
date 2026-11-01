"""Game-ready low-poly from a textured high-poly .glb (runs in Blender, CPU only).

blender -b -P meshforge/blender_game.py -- in.glb out.glb [--tris 15000] [--tex 2048] [--low quads.obj]
Steps: merge + voxel remesh (clean single surface) -> decimate to --tris triangles -> Smart UV unwrap
-> bake base colour, a tangent-space normal map, ambient occlusion and curvature from the high-poly
-> GLB with colour, normal and an ORM map (R = AO, G = roughness estimated from curvature, B = metallic 0).
(QuadriFlow quads were tried: it rejects these meshes as non-manifold even after voxel remesh.) --low skips the
remesh + decimate and bakes onto a ready-made low-poly instead (core.game_asset passes Instant Meshes quads).
Prints one JSON line: {"ok", "tris", "seconds"}.
"""
import argparse
import json
import math
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("out")
ap.add_argument("--tris", type=int, default=15000)
ap.add_argument("--tex", type=int, default=2048)
ap.add_argument("--low", help="ready-made low-poly OBJ to bake onto")
ap.add_argument("--head", help="x,y,z,r head sphere (glTF coords, from the face pass): decimate it less")
ap.add_argument("--head-density", type=float, default=3.0, help="head triangle density vs the rest")
a = ap.parse_args(sys.argv[sys.argv.index("--") + 1 :])
t0 = time.time()
src, out = Path(a.src).resolve(), Path(a.out).resolve()

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
high = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
size = max(high.dimensions)
for m in high.data.materials:  # metal bakes to black in the diffuse colour pass: files without metallicFactor import
    met = m.node_tree.nodes["Principled BSDF"].inputs["Metallic"]  # as metal, and Paint 2.1's metallic map is ~1
    for l in list(met.links):  # on a third of the texels; the game asset is non-metal (ORM blue = 0) anyway
        m.node_tree.links.remove(l)
    met.default_value = 0.0

if a.low:
    bpy.ops.wm.obj_import(filepath=a.low)
    low = bpy.context.selected_objects[0]
    low.name = "low"
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.mode_set(mode="EDIT")  # Instant Meshes leaves small holes around spikes: close them
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=size * 1e-4)
    bpy.ops.mesh.fill_holes(sides=0)
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
else:
    # low-poly copy: weld UV-seam splits, voxel remesh to one clean surface, then decimate
    low = high.copy()
    low.data = high.data.copy()
    low.name = "low"
    bpy.context.scene.collection.objects.link(low)
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = low
    low.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=size * 1e-5)
    bpy.ops.object.mode_set(mode="OBJECT")
    low.data.remesh_voxel_size = size / 250
    bpy.ops.object.voxel_remesh()

    def decimate(tris, protect=None):
        mod = low.modifiers.new("dec", "DECIMATE")
        mod.ratio = min(1.0, tris / sum(len(p.vertices) - 2 for p in low.data.polygons))
        if protect:
            mod.vertex_group, mod.invert_vertex_group = protect, True
        bpy.ops.object.modifier_apply(modifier="dec")

    if a.head:  # the face is where people look. Decimate's vertex group works as an on/off shield (any weight keeps
        # the whole head), so: even decimation to density x the target, then shield the head and cut the rest
        hx, hy, hz, hr = map(float, a.head.split(","))
        # glTF Y-up -> Blender world, then into the mesh's own space (OBJ-made GLBs import with a 90 deg X rotation)
        hc = np.array(low.matrix_world.inverted() @ Vector((hx, -hz, hy)))
        hr /= low.matrix_world.to_scale()[0]

        def head_verts():
            co = np.empty(len(low.data.vertices) * 3)
            low.data.vertices.foreach_get("co", co)
            return np.nonzero(np.linalg.norm(co.reshape(-1, 3) - hc, axis=1) < hr)[0]

        # a big head (the fox's is ~1/4 of the surface) at 3x would take the whole budget and the shielded mesh
        # can't get down to the target (40k tris): cap the head at half the triangles
        share = len(head_verts()) / len(low.data.vertices)
        density = min(a.head_density, 0.5 / max(share, 1e-6))
        if density > 1.05:
            decimate(a.tris * density)
            low.vertex_groups.new(name="head").add(head_verts().tolist(), 1.0, "REPLACE")
            decimate(a.tris, "head")
            low.vertex_groups.remove(low.vertex_groups["head"])
        else:
            decimate(a.tris)
    else:
        decimate(a.tris)
bpy.ops.object.shade_smooth()

# fresh UVs for the low-poly
while low.data.uv_layers:
    low.data.uv_layers.remove(low.data.uv_layers[0])
low.data.uv_layers.new(name="UVMap")
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003)
bpy.ops.object.mode_set(mode="OBJECT")

# material with two bake targets
low.data.materials.clear()
mat = bpy.data.materials.new("game")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
imgs = {}
for kind in ("color", "normal", "ao", "curv"):
    img = bpy.data.images.new(f"{out.stem}_{kind}", a.tex, a.tex, alpha=False)
    if kind != "color":
        img.colorspace_settings.name = "Non-Color"
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    imgs[kind] = (img, node)
low.data.materials.append(mat)

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 1
bake = scene.render.bake
bake.use_selected_to_active = True
# Instant Meshes quads (--low) lose small spikes, so the high-poly can sit further from them: rays reach further
reach = 3 if a.low else 1
bake.cage_extrusion = size * 0.01 * reach
bake.max_ray_distance = size * 0.03 * reach
bake.margin = 8

bpy.ops.object.select_all(action="DESELECT")
high.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
# curvature: the high-poly's Cycles "pointiness" (0.5 = flat, higher = convex ridge) as emission, baked like a colour
for m in high.data.materials:
    mnt = m.node_tree
    geo = mnt.nodes.new("ShaderNodeNewGeometry")
    pb = mnt.nodes["Principled BSDF"]
    mnt.links.new(geo.outputs["Pointiness"], pb.inputs["Emission Color"])
    pb.inputs["Emission Strength"].default_value = 1.0
for kind, btype in (("color", "DIFFUSE"), ("normal", "NORMAL"), ("ao", "AO"), ("curv", "EMIT")):
    img, node = imgs[kind]
    nt.nodes.active = node
    scene.cycles.samples = 32 if btype == "AO" else 1
    if btype == "DIFFUSE":
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    elif btype == "NORMAL":
        bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    else:
        bpy.ops.object.bake(type=btype)
    if kind in ("color", "normal"):
        img.filepath_raw = str(out.with_name(f"{out.stem}_{kind}.png"))
        img.file_format = "PNG"
        img.save()

# ORM: R = AO, G = roughness (convex ridges like horns and claws shinier, crevices rougher), B = metallic 0
px = lambda img: np.array(img.pixels[:], dtype=np.float32).reshape(a.tex, a.tex, 4)
ao, curv = px(imgs["ao"][0])[..., 0], px(imgs["curv"][0])[..., 0]
rough = np.clip(0.8 - 2.0 * (curv - 0.5) + 0.15 * (1 - ao), 0.35, 0.95)
orm = bpy.data.images.new(f"{out.stem}_orm", a.tex, a.tex, alpha=False)
orm.colorspace_settings.name = "Non-Color"
orm.pixels.foreach_set(np.stack([ao, rough, np.zeros_like(ao), np.ones_like(ao)], -1).ravel())
orm.filepath_raw = str(out.with_name(f"{out.stem}_orm.png"))
orm.file_format = "PNG"
orm.save()

# wire the maps into the material, drop the high-poly, export
nt.links.new(imgs["color"][1].outputs["Color"], bsdf.inputs["Base Color"])
nmap = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(imgs["normal"][1].outputs["Color"], nmap.inputs["Color"])
nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
orm_node = nt.nodes.new("ShaderNodeTexImage")
orm_node.image = orm
sep = nt.nodes.new("ShaderNodeSeparateColor")
nt.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
gltf = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")  # the glTF exporter reads Occlusion from this
gltf.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
gnode = nt.nodes.new("ShaderNodeGroup")
gnode.node_tree = gltf
nt.links.new(sep.outputs["Red"], gnode.inputs["Occlusion"])
bpy.data.objects.remove(high, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT")
low.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True)

tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
info = {"ok": True, "tris": tris, "seconds": round(time.time() - t0, 1)}
if a.head:
    info["head_tris"] = sum(len(p.vertices) - 2 for p in low.data.polygons if (np.array(p.center) - hc).dot(
        np.array(p.center) - hc) < hr * hr)
print("GAME " + json.dumps(info))
