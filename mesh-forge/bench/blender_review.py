"""Render a .glb in Blender the same way every time, so our meshes and Meshy/Tripo meshes can be compared side by side.

blender -b -P bench/blender_review.py -- in.glb out_dir
Writes out_dir/<name>_turn.png (4 views, textured) and out_dir/<name>_clay.png (4 views, grey clay = pure geometry),
and prints one JSON line of mesh stats.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
src, out_dir = Path(args[0]).resolve(), Path(args[1]).resolve()  # Blender resolves relative render paths oddly
out_dir.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]

# normalise: fit in a unit box, sit on the ground, centred
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
obj = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
pts = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
s = 1.0 / max(hi - lo)
obj.location = -Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z)) * s
obj.scale = (s, s, s)
bpy.ops.object.transform_apply(location=True, scale=True)

# stats
bm = bmesh.new()
bm.from_mesh(obj.data)
stats = {
    "file": str(src),
    "vertices": len(bm.verts),
    "faces": len(bm.faces),
    "non_manifold_edges": sum(1 for e in bm.edges if not e.is_manifold),
    "boundary_edges": sum(1 for e in bm.edges if e.is_boundary),
    "has_uv": len(obj.data.uv_layers) > 0,
    "has_vertex_color": len(obj.data.color_attributes) > 0,
    "has_image_texture": any(
        n.type == "TEX_IMAGE" for m in obj.data.materials if m and m.use_nodes for n in m.node_tree.nodes
    ),
}
bm.free()

# vertex-colour meshes (TripoSR) import without a material that uses the colours; wire one up
if stats["has_vertex_color"] and not stats["has_image_texture"]:
    mat = bpy.data.materials.new("vcol")
    mat.use_nodes = True
    attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = obj.data.color_attributes[0].name
    mat.node_tree.links.new(attr.outputs["Color"], mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    obj.data.materials.clear()
    obj.data.materials.append(mat)
orig_mats = list(obj.data.materials)

# scene: neutral studio, 3 lights, grey floor
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"  # AgX (default) desaturates; Standard matches game engines
world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.8, 0.8, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.25
scene.world = world
# key light much stronger than fill so surface detail reads as shadow (equal light washes it out to white)
for name, loc, energy in [("key", (2, -2, 3), 150), ("fill", (-2.5, -1, 2), 30), ("rim", (0, 3, 2.5), 80)]:
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy, ld.size = energy, 2
    lo_ = bpy.data.objects.new(name, ld)
    lo_.location = loc
    lo_.rotation_euler = (Vector((0, 0, 0.5)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(lo_)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.lens = 50
scene.collection.objects.link(cam)
scene.camera = cam

clay = bpy.data.materials.new("clay")
clay.use_nodes = True
clay.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.6, 0.6, 0.62, 1)
clay.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.7


def render_views(tag):
    frames = []
    for i, az in enumerate([30, 120, 210, 300]):
        a = math.radians(az)
        cam.location = (2.0 * math.sin(a), -2.0 * math.cos(a), 1.1)
        cam.rotation_euler = (Vector((0, 0, 0.45)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        p = out_dir / f"_{tag}_{i}.png"
        scene.render.filepath = str(p)
        bpy.ops.render.render(write_still=True)
        frames.append(p)
    # stitch 4 frames into one strip
    imgs = [bpy.data.images.load(str(p)) for p in frames]
    w, h = imgs[0].size
    strip = bpy.data.images.new(f"{tag}_strip", w * 4, h)
    px = [0.0] * (w * 4 * h * 4)
    for k, im in enumerate(imgs):
        src_px = list(im.pixels)
        for y in range(h):
            row = src_px[y * w * 4 : (y + 1) * w * 4]
            start = (y * w * 4 + k * w) * 4
            px[start : start + w * 4] = row
    strip.pixels = px
    strip.filepath_raw = str(out_dir / f"{src.stem}_{tag}.png")
    strip.file_format = "PNG"
    strip.save()
    for p in frames:
        p.unlink()


render_views("turn")
obj.data.materials.clear()
obj.data.materials.append(clay)
render_views("clay")
print("STATS " + json.dumps(stats))
