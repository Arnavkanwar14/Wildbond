"""Rigged GLB from game.glb + Puppeteer's skeleton and skin weights (runs in Blender, CPU only).

blender -b -P meshforge/blender_rig.py -- game.glb rig_mesh.obj skin.txt out.glb ['{"center", "radius"}']
rig_mesh.obj is the welded copy of game.glb that Puppeteer rigged (same positions, its own vertex order); skin.txt is
RigNet format (joints / root / hier / skin lines, glTF Y-up frame). Each game.glb vertex takes the weights of the
rig-mesh vertex at the same spot. The GLB (armature + skinned mesh, rest pose) loads in Blender and three.js.
Prints one JSON line: {"ok", "joints", "seconds"}.
"""
import json
import math
import os
import sys
import time
from collections import Counter

import bpy
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

src, rig_obj, skin_txt, out, *opt = sys.argv[sys.argv.index("--") + 1:]
head = json.loads(opt[0]) if opt else None  # P3-SAM head sphere from the face pass (glTF coords)
t0 = time.time()
conv = lambda p: Vector((p[0], -p[2], p[1]))  # glTF Y-up -> Blender Z-up, as the glTF importer does
L = open(skin_txt).read().split("\n")
J = {l.split()[1]: conv([float(x) for x in l.split()[2:5]]) for l in L if l.startswith("joints")}
par = {c: p for p, c in (l.split()[1:] for l in L if l.startswith("hier"))}
kids = {}
for c, p in par.items():
    kids.setdefault(p, []).append(c)
rig_v = [conv([float(x) for x in l.split()[1:4]]) for l in open(rig_obj) if l.startswith("v ")]
weights = {}  # rig-mesh vertex -> [(joint, w)]
for l in L:
    if l.startswith("skin"):
        s = l.split()
        weights[int(s[1])] = [(s[i], float(s[i + 1])) for i in range(2, len(s), 2)]

root = next(l.split()[1] for l in L if l.startswith("root"))
# naming, clips and edits all assume the creature faces -Y. A creature drawn side-on (the ghoul) faces +-X: take the
# hips -> head direction, snap it to an axis, and build the skeleton in a turned frame where it faces -Y; the armature
# object carries the turn back, so the rig still lines up with game.glb. No head known: assume -Y (wing tips mislead)
yaw = 0.0
if head:
    d = conv(head["center"]) - J[root]
    if d.xy.length > 0.25 * (max(p.z for p in J.values()) - min(p.z for p in J.values())):
        yaw = (90 if d.x > 0 else -90) if abs(d.x) > abs(d.y) else (0 if d.y < 0 else 180)
turn = Matrix.Rotation(math.radians(yaw), 4, "Z")
J = {n: turn.inverted() @ p for n, p in J.items()}


def name_joints():
    """Puppeteer's joints are joint0..N: name them by where they sit (Blender frame: +Z up, the creature faces -Y,
    its left is +X). The trunk runs from the root to the head (spine, neck, head). Every other chain is classed by its
    end and where it joins: ends near the ground and drops down more than out = leg; joins the root or first spine
    joint = tail; joins the neck/head = ear if it rises more than it reaches out, else arm; tip above its joint = wing
    (spike if short); else arm. A long chain off a limb's shoulder is a limb of its own. A branch off a limb is a finger (arm), toe (leg) or more of the same (wing). Side suffix .L/.R
    (Blender's convention, so its mirror tools work): two arms/legs off the same trunk joint are a pair (one class,
    the outer one each side), branches take their limb's side, others go by which side of the middle they sit.
    A second chain with the same name gets a letter: wing.Lb, wing.Lc."""
    xs, zs = [p.x for p in J.values()], [p.z for p in J.values()]
    # sides split at the middle of the skeleton: the root joint can sit well off-centre (the ghoul's is at its back)
    w, h, cx, ground = max(xs) - min(xs), max(zs) - min(zs), (max(xs) + min(xs)) / 2, min(zs)
    leaves = [n for n in J if n not in kids]
    central = [l for l in leaves if abs(J[l].x - cx) < 0.2 * w] or leaves
    trunk = [max(central, key=lambda l: J[l].z)]
    if head:  # a hunched creature's highest point can be a shoulder (the ghoul): end the trunk at the known head
        hc = turn.inverted() @ conv(head["center"])
        near = min(leaves, key=lambda l: (J[l] - hc).length)
        if (J[near] - hc).length < 1.5 * head["radius"]:
            trunk = [near]
    while trunk[-1] != root:
        trunk.append(par[trunk[-1]])
    trunk = trunk[::-1]  # root ... head
    names = {root: "hips"}
    for i, n in enumerate(trunk[1:], 1):
        names[n] = "head" if i == len(trunk) - 1 else "neck" if i == len(trunk) - 2 and i > 1 else f"spine.{i:02d}"
    length = lambda chain, joint: sum((J[b] - J[a]).length for a, b in zip([joint] + chain, chain))
    chains, owner = [], dict.fromkeys(trunk)  # chains: [joints outward, joint it hangs off, class, side offset, limb]
    for leaf in sorted(leaves, key=lambda l: -(J[l] - J[root]).length):  # long chains first
        if leaf in owner:
            continue
        chain = [leaf]
        while par[chain[-1]] not in owner:
            chain.append(par[chain[-1]])
        chain, joint = chain[::-1], par[chain[-1]]  # chain runs outward from the joint it hangs off
        up = owner[joint]
        if up is not None and chains[up][4] is None and chains[up][0].index(joint) < 2 and length(
                chain, joint) > 0.5 * length(chains[up][0], chains[up][1]):  # a whole limb Puppeteer hung off another
            joint, up = chains[up][1], None  # limb's shoulder (the ghoul's far arm): a limb of that trunk joint
        end, att = J[leaf], J[joint]
        if up is not None:  # a branch off a limb belongs to that limb (class set below, once pairs are settled)
            cls = None
        elif end.z < ground + 0.15 * h and (end - att).xy.length < att.z - end.z:  # drops down, not out (a tail
            cls = "leg"  # lying on the ground also ends low)
        elif joint in trunk[:2]:
            cls = "tail"
        elif joint in trunk[-2:]:  # ears rise from the head; a humanoid's arms also join at the neck when the trunk
            rise = end.z - att.z  # is short (Seymour), but they hang down or reach out
            cls = "ear" if rise > 0 and (end - att).xy.length < rise else "arm"
        elif end.z > att.z:  # a short rise off the back is a spike or hump, not a wing (no flap clip for it)
            cls = "wing" if (end - att).length > 0.3 * h else "spike"
        else:
            cls = "arm"
        chains.append([chain, joint, cls, sum(J[n].x for n in chain) / len(chain) - cx, up])
        owner.update(dict.fromkeys(chain, len(chains) - 1))
    sides = {}
    # a creature seen at an angle can have both hind legs left of the middle: pair chains off the same trunk joint
    for joint, kinds in [(j, k) for j in trunk for k in (("arm", "leg"), ("wing",), ("ear",))]:
        limbs = [i for i, c in enumerate(chains) if c[1] == joint and c[4] is None and c[2] in kinds]
        if len(limbs) > 1:
            r, l = min(limbs, key=lambda i: chains[i][3]), max(limbs, key=lambda i: chains[i][3])
            if chains[l][3] - chains[r][3] > 0.05 * w:
                sides[r], sides[l] = ".R", ".L"
                chains[r][2] = chains[l][2] = chains[min(r, l)][2]  # a crawler's front pair: one reaches the ground
    used = set()
    for i, (chain, _, cls, mx, up) in enumerate(chains):
        if up is not None:
            cls = chains[i][2] = {"arm": "finger", "leg": "toe"}.get(chains[up][2], chains[up][2])
        if i not in sides:
            sides[i] = sides[up] if up is not None else "" if abs(mx) < 0.05 * w else ".L" if mx > 0 else ".R"
        base, k = cls + sides[i], 0
        while base in used:
            base, k = cls + sides[i] + "bcdefghijklmnopqrstuvwxyz"[k], k + 1
        used.add(base)
        for j, n in enumerate(chain, 1):
            names[n] = f"{base}.{j:02d}"
    return names


names = name_joints()
J = {names[n]: p for n, p in J.items()}
par = {names[c]: names[p] for c, p in par.items()}
kids = {names[p]: [names[c] for c in cs] for p, cs in kids.items()}
weights = {i: [(names[n], w) for n, w in ws] for i, ws in weights.items()}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
mesh = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
size = max(mesh.dimensions)

arm = bpy.data.objects.new("rig", bpy.data.armatures.new("rig"))
bpy.context.scene.collection.objects.link(arm)
arm.matrix_world = turn
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
for n, h in J.items():  # bone runs from its joint to the mean of its child joints (end bones carry on the parent's way)
    b = eb.new(n)
    b.head = h
    if n in kids:
        b.tail = sum((J[c] for c in kids[n]), Vector()) / len(kids[n])
    else:
        b.tail = h + (h - J[par[n]]) * 0.4 if n in par else h + Vector((0, 0, size * 0.05))
    if (b.tail - b.head).length < size * 0.01:
        b.tail = b.head + Vector((0, 0, size * 0.02))
for c, p in par.items():
    eb[c].parent = eb[p]
bpy.ops.object.mode_set(mode="OBJECT")

# a claw resting on a foot comes out of the game mesh's voxel remesh fused to it, and Puppeteer weights each side to
# its own limb (some vertices half and half): in any pose the faces between them stretch into a long streak (the
# ghoul's walk). "Far" = bones more than 1.2 x height apart along the skeleton (claw-foot 1.6-2.5; real joins are
# closer: crotch ~0.15, a robe between the knees ~0.7, a hand on the thigh ~0.9 (Seymour), ear-wing ~0.9 (dragon)).
# Each vertex drops influences far from its main bone, then faces whose corners follow far bones are deleted.
def up_path(n):
    out = [n]
    while out[-1] in par:
        out.append(par[out[-1]])
    return out


far, height = {}, max(p.z for p in J.values()) - min(p.z for p in J.values())


def is_far(a, b):  # the bone path a -> common ancestor -> b is long
    if (a, b) not in far:
        pa, pb = up_path(a), up_path(b)
        lca = next(n for n in pa if n in pb)
        far[a, b] = sum(sum((J[p[i]] - J[p[i + 1]]).length for i in range(p.index(lca))) for p in (pa, pb)) > 1.2 * height
    return far[a, b]


for i, ws in weights.items():
    top = max(ws, key=lambda x: x[1])[0]
    keep = [(n, w) for n, w in ws if not is_far(top, n)]
    weights[i] = [(n, w / sum(w for _, w in keep)) for n, w in keep]

kd = KDTree(len(rig_v))
for i, v in enumerate(rig_v):
    kd.insert(v, i)
kd.balance()
mw = mesh.matrix_world
vw = [weights.get(kd.find(mw @ v.co)[1], []) for v in mesh.data.vertices]
dom = lambda ws: max(ws, key=lambda x: x[1])[0] if ws else None


def far_face(p):
    ds = {dom(vw[i]) for i in p.vertices} - {None}
    return any(is_far(x, y) for x in ds for y in ds)


polys = mesh.data.polygons
bridges = {p.index for p in polys if far_face(p)}
# Usually nothing is fused: Puppeteer weighted the claw tips to the foot they touch (a dragon's tail tip to its arm),
# and the cut leaves them as loose bits riding the wrong bone. A piece the cut sets loose was attached only through
# far bones, so it is mis-weighted: it takes the weights of the part it was cut from and its faces stay (up to 10% of
# the mesh, so a body cut in half stays cut). Vertices are welded by position: glTF splits them at UV seams
key = {}
vid = [key.setdefault(tuple(round(c, 6) for c in v.co), len(key)) for v in mesh.data.vertices]
up = list(range(len(key)))


def find(k):
    while up[k] != k:
        up[k] = up[up[k]]
        k = up[k]
    return k


for p in polys:
    if p.index not in bridges:
        for i in p.vertices[1:]:
            up[find(vid[i])] = find(vid[p.vertices[0]])
size = Counter(find(k) for k in range(len(key)))
small = lambda i: size[find(vid[i])] < 0.1 * len(key)
donors = {}  # island -> the vertices it was cut from
for p in polys:
    if p.index in bridges:
        for i in p.vertices:
            if small(i):
                donors.setdefault(find(vid[i]), []).extend(j for j in p.vertices if not small(j))
for island, ds in donors.items():
    if ds:
        main = Counter(dom(vw[j]) for j in ds).most_common(1)[0][0]
        ws = vw[next(j for j in ds if dom(vw[j]) == main)]
        for i in range(len(vw)):
            if find(vid[i]) == island:
                vw[i] = ws
bridges = [i for i in bridges if far_face(polys[i])]
groups = {n: mesh.vertex_groups.new(name=n) for n in J}
for v, ws in zip(mesh.data.vertices, vw):
    for n, w in ws:
        groups[n].add([v.index], w, "REPLACE")
import bmesh  # noqa: E402

bm = bmesh.new()
bm.from_mesh(mesh.data)
bm.faces.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.faces[i] for i in bridges], context="FACES")  # edges and corners nothing else uses too
bm.to_mesh(mesh.data)
bm.free()
mesh.parent = arm
mesh.matrix_parent_inverse = arm.matrix_world.inverted()  # the mesh stays where it is
mesh.modifiers.new("rig", "ARMATURE").object = arm


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blender_clips import add_clips  # noqa: E402  (procedural clips, shared with blender_edit.py)

clips = add_clips(arm, ["idle", "wing_flap", "tail_sway"])

bpy.ops.object.select_all(action="DESELECT")
arm.select_set(True)
mesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_skins=True,
                          export_animations=True, export_animation_mode="NLA_TRACKS")
print("RIG " + json.dumps({"ok": True, "joints": len(J), "bones": sorted(J), "clips": clips, "facing_turn": yaw,
                           "torn_faces": len(bridges),
                           "seconds": round(time.time() - t0, 1)}))
