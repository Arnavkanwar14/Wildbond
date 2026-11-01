"""Edit a finished GLB in place of regenerating it (runs in Blender, CPU only).

blender -b -P meshforge/blender_edit.py -- in.glb out.glb ops.json
ops.json: {"part": {"wing": 1.3}, "stretch": {"tail": 1.5}, "hue": 140, "sat": 1.0, "val": 1.0,
           "clips": ["walk"], "height": 1.8, "origin": "feet"}   (every key optional)
Applied in this order: part edits -> recolour -> new clips -> rescale/origin. Part edits and clips need a rig
(game_rigged.glb); recolour and rescale work on any of our GLBs. Prints one JSON line: EDIT {"ok", "clips", ...}.
"""
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blender_clips as bc  # noqa: E402

src, out, ops_path = sys.argv[sys.argv.index("--") + 1:]
ops = json.load(open(ops_path))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene
arm = next((o for o in sc.objects if o.type == "ARMATURE"), None)
if arm:  # the importer adds an Icosphere as the bones' display shape: it would be exported and measured as a mesh
    shapes = {pb.custom_shape for pb in arm.pose.bones if pb.custom_shape}
    for pb in arm.pose.bones:
        pb.custom_shape = None
    for o in shapes:
        bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in sc.objects if o.type == "MESH"]
report = {"ok": True}


def tracks_mute(mute):
    if arm and arm.animation_data:
        arm.animation_data.action = None
        for t in arm.animation_data.nla_tracks:
            t.mute = mute


def keep_imported_clips():
    """Make sure every imported animation sits in an NLA track named after it, so the export keeps it."""
    ad = arm.animation_data_create()
    have = {s.action.name for t in ad.nla_tracks for s in t.strips if s.action}
    for act in list(bpy.data.actions):
        if act.name not in have:
            t = ad.nla_tracks.new()
            t.strips.new(act.name, int(act.frame_range[0]), act)
    ad.action = None
    for t in ad.nla_tracks:
        if t.strips and t.strips[0].action:
            t.name = t.strips[0].action.name


def matches(n, key):  # "wing" -> every wing chain; "wing.L" -> the left wing ("wing.Lb" too); "neck" -> neck
    c = bc.chain(n)
    return n.split(".")[0] == key or c == key or c[:-1] == key and c[-1] in "bcdefghijklmnopqrstuvwxyz"


def edit_parts(part, stretch):
    """Pose the chains (part: uniform scale from the chain's first bone; stretch: each bone longer along itself, its
    children not inheriting that scale), bake the pose into the mesh, then make it the new rest pose."""
    tracks_mute(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix()
    changed = []
    for key, s in part.items():
        for pb in arm.pose.bones:
            if matches(pb.name, key) and not (pb.parent and matches(pb.parent.name, key)):
                pb.scale = (s, s, s)
    for key, s in stretch.items():
        for pb in arm.pose.bones:
            if matches(pb.name, key):
                pb.scale = (pb.scale[0], pb.scale[1] * s, pb.scale[2])
                for child in pb.bone.children:
                    child.inherit_scale = "NONE"
                    changed.append(child.name)
    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")
    for m in meshes:
        mod = next((md for md in m.modifiers if md.type == "ARMATURE" and md.object is arm), None)
        if mod:
            name = mod.name
            bpy.context.view_layer.objects.active = m
            bpy.ops.object.modifier_apply(modifier=name)
            m.modifiers.new(name, "ARMATURE").object = arm
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for n in changed:
        arm.data.bones[n].inherit_scale = "FULL"
    tracks_mute(False)
    report["parts"] = {"part": part, "stretch": stretch}


def _rgb_to_hsv(rgb):
    mx, mn = rgb.max(1), rgb.min(1)
    d = mx - mn
    h = np.zeros(len(rgb), np.float32)
    nz = d > 1e-6
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    for cond, val in ((nz & (mx == r), (g - b) / np.where(nz, d, 1) % 6),
                      (nz & (mx == g) & (mx != r), (b - r) / np.where(nz, d, 1) + 2),
                      (nz & (mx == b) & (mx != r) & (mx != g), (r - g) / np.where(nz, d, 1) + 4)):
        h = np.where(cond, val / 6, h)
    s = np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1), 0)
    return h % 1, s, mx


def _hsv_to_rgb(h, s, v):
    i = np.floor(h * 6).astype(int) % 6
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    sel = [(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]
    rgb = np.zeros((len(h), 3), np.float32)
    for k, (r, g, b) in enumerate(sel):
        m = i == k
        rgb[m] = np.stack([r[m], g[m], b[m]], 1)
    return rgb


def recolour(hue, sat, val):
    """Shift the base-colour textures only; normal/metallic/roughness maps are left alone."""
    imgs = set()
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            todo = [l.from_node for l in node.inputs["Base Color"].links]
            while todo:  # walk upstream: the importer may put a mix/vertex-colour node in between
                n = todo.pop()
                if n.type == "TEX_IMAGE" and n.image:
                    imgs.add(n.image)
                todo += [l.from_node for inp in n.inputs for l in inp.links]
    for img in imgs:
        px = np.empty(len(img.pixels), np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(-1, 4)
        h, s, v = _rgb_to_hsv(px[:, :3])
        px[:, :3] = _hsv_to_rgb((h + hue / 360) % 1, np.clip(s * sat, 0, 1), np.clip(v * val, 0, 1))
        img.pixels.foreach_set(px.ravel())
        img.update()
        img.pack()  # the exporter writes the packed (edited) pixels
    report["recoloured"] = sorted(i.name for i in imgs)


def rescale(height, origin):
    """Scale to `height` (Blender Z, metres) and move the origin to the feet (bottom centre) or the centre."""
    if arm:
        arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    f = height / (hi.z - lo.z) if height else 1.0
    c = (lo + hi) / 2
    shift = Vector((-c.x, -c.y, -lo.z)) if origin == "feet" else -c if origin == "center" else Vector()
    for o in sc.objects:
        if o.parent is None:
            o.matrix_world = Matrix.Translation(shift * f) @ Matrix.Scale(f, 4) @ o.matrix_world
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = arm or meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    if arm:
        arm.data.pose_position = "POSE"
    report["size"] = [round((hi[i] - lo[i]) * f, 3) for i in range(3)]


if arm:
    keep_imported_clips()
if ops.get("part") or ops.get("stretch"):
    if not arm:
        raise SystemExit("part edits need a rigged GLB")
    edit_parts(ops.get("part") or {}, ops.get("stretch") or {})
if ops.get("hue") or ops.get("sat", 1) != 1 or ops.get("val", 1) != 1:
    recolour(ops.get("hue", 0), ops.get("sat", 1), ops.get("val", 1))
if ops.get("clips"):
    if not arm:
        raise SystemExit("new clips need a rigged GLB")
    report["added_clips"] = bc.add_clips(arm, ops["clips"])
if ops.get("height") or ops.get("origin"):
    rescale(ops.get("height"), ops.get("origin"))
if arm:
    report["clips"] = [t.name for t in arm.animation_data.nla_tracks] if arm.animation_data else []
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_skins=True, export_animations=bool(arm),
                          **({"export_animation_mode": "NLA_TRACKS"} if arm else {}))
print("EDIT " + json.dumps(report))
