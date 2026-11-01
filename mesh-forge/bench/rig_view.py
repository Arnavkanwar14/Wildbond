"""blender -b -P rigview.py -- mesh.obj skin.txt out_prefix
Builds an armature from a RigNet-format skin txt, renders rest (x-ray + bones) and a test pose (front/side)."""
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

mesh_p, skin_p, out = sys.argv[sys.argv.index("--") + 1:]
L = open(skin_p).read().split("\n")
conv = lambda p: Vector((p[0], -p[2], p[1]))  # glTF Y-up -> Blender Z-up, same as the OBJ importer
J = {l.split()[1]: conv([float(x) for x in l.split()[2:5]]) for l in L if l.startswith("joints")}
H = [l.split()[1:] for l in L if l.startswith("hier")]
root = [l.split()[1] for l in L if l.startswith("root")][0]
kids = {}
par = {}
for p, c in H:
    kids.setdefault(p, []).append(c)
    par[c] = p

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=mesh_p)
mesh = bpy.context.selected_objects[0]
size = max(mesh.dimensions)

arm_data = bpy.data.armatures.new("rig")
arm = bpy.data.objects.new("rig", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
for n, h in J.items():
    b = arm_data.edit_bones.new(n)
    b.head = h
    if n in kids:
        b.tail = sum((J[c] for c in kids[n]), Vector()) / len(kids[n])
    else:
        b.tail = h + (h - J[par[n]]) * 0.4 if n in par else h + Vector((0, 0, 0.05))
    if (b.tail - b.head).length < size * 0.01:
        b.tail = b.head + Vector((0, 0, size * 0.02))
for c, p in par.items():
    arm_data.edit_bones[c].parent = arm_data.edit_bones[p]
bpy.ops.object.mode_set(mode="OBJECT")

for n in J:
    mesh.vertex_groups.new(name=n)
for l in L:
    if l.startswith("skin"):
        s = l.split()
        for i in range(2, len(s), 2):
            mesh.vertex_groups[s[i]].add([int(s[1])], float(s[i + 1]), "REPLACE")
mesh.modifiers.new("arm", "ARMATURE").object = arm
mesh.parent = arm

# stick-figure of the skeleton as real geometry, so it shows in renders
def sticks(name):
    bm_v, bm_e = [], []
    for c, p in par.items():
        bm_v += [J[p], J[c]]
        bm_e.append((len(bm_v) - 2, len(bm_v) - 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(bm_v, bm_e, [])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    sk = ob.modifiers.new("skin", "SKIN")
    for v in me.skin_vertices[0].data:
        v.radius = (size * 0.006, size * 0.006)
    mat = bpy.data.materials.new("red")
    mat.diffuse_color = (0.9, 0.1, 0.1, 1)
    ob.data.materials.append(mat)
    return ob

sk = sticks("bones")
balls = []
for n, h in J.items():
    bpy.ops.mesh.primitive_uv_sphere_add(radius=size * (0.02 if n == root else 0.012), location=h)
    o = bpy.context.object
    o.data.materials.append(bpy.data.materials["red"])
    balls.append(o)

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x = scene.render.resolution_y = 700
sh = scene.display.shading
sh.light = "STUDIO"
sh.color_type = "MATERIAL"
mm = bpy.data.materials.new("clay")
mm.diffuse_color = (0.75, 0.72, 0.68, 1)
mesh.data.materials.clear()
mesh.data.materials.append(mm)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = size * 1.15
c = Vector(np.array(mesh.bound_box).mean(0))


def shot(view, path, xray):
    sh.show_xray = xray
    sh.xray_alpha = 0.35
    d = {"front": Vector((0, -1, 0)), "side": Vector((1, 0, 0)), "top": Vector((0, 0, 1))}[view]
    cam.location = c + d * size * 3
    cam.rotation_euler = (-d).to_track_quat("-Z", "Z" if view == "top" else "Y").to_euler() if view != "top" else (0, 0, 0)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


for v in ("front", "side"):
    shot(v, f"{out}_rest_{v}.png", True)
for o in [sk] + balls:
    o.hide_render = True

# test pose: bend the head chain, both top chains (wings) and the longest chain from the root (tail?)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
pb = arm.pose.bones
bend = {"joint16": (25, "X"), "joint3": (-35, "Y"), "joint25": (35, "Y"), "joint12": (30, "X"), "joint22": (-30, "X")}
for n, (deg, ax) in bend.items():
    if n in pb:
        pb[n].rotation_mode = "XYZ"
        setattr(pb[n].rotation_euler, ax.lower(), math.radians(deg))
bpy.ops.object.mode_set(mode="OBJECT")
for v in ("front", "side"):
    shot(v, f"{out}_pose_{v}.png", False)
print("RIGVIEW ok")
