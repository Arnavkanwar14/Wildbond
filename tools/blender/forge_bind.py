# Bind a forged model (mesh-forge game.glb) to the GAME skeleton (docs/FORGE-PLAN.md stage 2; CLAUDE.md 2026-10-28:
# keep the game skeleton + clips, not mesh-forge's rig). Puppeteer's joints are used only as landmarks, by position:
# its labels can be wrong (Cinderlet's back legs came back as "tail", its head at the tail end).
#   blender -b -P tools/blender/forge_bind.py -- <id> game.glb game_rigged.glb head.json out.glb review.png
# 1. the mesh is turned to face -Y (head.json), scaled to the game body's length, set on the ground
# 2. the game skeleton's bones move onto the model: legs from Puppeteer's leg chains (front pair = nearer the head),
#    head pivot behind the head sphere, jaw under it, chest/hips over the leg tops, tail down the body's centre line
# 3. automatic (heat) weights; envelope fallback for anything left unweighted
# 4. review: rest + 3 test poses (stride, head turn + jaw open, tail swing), 3/4 view each
import json
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

cid, game, rigged, head_json, out, review = sys.argv[sys.argv.index("--") + 1:]
review = str(Path(review).resolve())
ROOT = Path(__file__).resolve().parents[2]
H = json.loads(Path(head_json).read_text())
hc = Vector((H["center"][0], -H["center"][2], H["center"][1]))  # glTF -> Blender
hr = H["radius"]

bpy.ops.wm.read_factory_settings(use_empty=True)


def load(p):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(p))
    return [o for o in bpy.data.objects if o not in before]


# Puppeteer joints (same frame as game.glb), then drop them
pj = {}
for o in load(rigged):
    if o.type == "ARMATURE":
        pj = {b.name: (o.matrix_world @ b.head_local, b.parent.name if b.parent else None) for b in o.data.bones}
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)

model = [o for o in load(game) if o.type == "MESH"][0]
model.data.transform(model.matrix_world)
model.matrix_world = Matrix()
# glTF splits vertices along UV seams; heat weighting needs one connected surface (UVs live on loops, so they survive)
bm = bmesh.new()
bm.from_mesh(model.data)
welded = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
welded -= len(bm.verts)
bm.to_mesh(model.data)
bm.free()
P = np.array([v.co for v in model.data.vertices])
lo, hi = P.min(0), P.max(0)

# 1. face -Y: the head sphere tells which end is the front (and whether it sits on x instead of y)
mid = (lo + hi) / 2
d = np.array(hc - Vector(mid))[:2]
yaw = math.atan2(d[0], -d[1])  # angle from -Y to the head direction
yaw = round(yaw / (math.pi / 2)) * (math.pi / 2)  # snap to an axis (meshes come axis-aligned)
# ...except when the build stands at an angle (Mosstusk stood diagonally, 2026-10-30): the feet's footprint gives the
# body's long axis, the head picks which end is the front
foot = P[P[:, 2] < lo[2] + 0.1 * (hi[2] - lo[2]), :2]
if len(foot) > 50 and not os.environ.get("BIND_NO_PCA"):  # a crouching biped (Zaratusk) spreads its feet sideways: PCA reads that as its length
    ax = np.linalg.svd(foot - foot.mean(0), full_matrices=False)[2][0]
    ax *= np.sign(ax @ d)
    pca = math.atan2(ax[0], -ax[1])
    if abs((pca - yaw + math.pi) % (2 * math.pi) - math.pi) > math.radians(25):  # small offsets are noise: keep the axis
        yaw = pca
R = Matrix.Rotation(-yaw, 4, "Z")
model.data.transform(R)
hc = R @ hc
pj = {k: (R @ v, p) for k, (v, p) in pj.items()}

src = load(ROOT / "assets" / "creatures" / f"{cid}-source.glb")
arm = next(o for o in src if o.type == "ARMATURE")
# leg bone names per body plan: lowbody (fup/flo/fft, bup/blo/bft) or quadruped (shoulder/fore/paw, thigh/hock/foot)
# or dragon (Salamagnus, Thermarch: two-bone legs fore/forePaw, hind/hindPaw; "-" = no middle bone, skipped)
DRAGON = "s0" in arm.data.bones
LEG = ({"f": ("fup", "flo", "fft"), "b": ("bup", "blo", "bft")} if "fupL" in arm.data.bones else
       {"f": ("fore", "-", "forePaw"), "b": ("hind", "-", "hindPaw")} if DRAGON else
       {"f": ("shoulder", "fore", "paw"), "b": ("thigh", "hock", "foot")})
gbody = max((o for o in src if o.type == "MESH" and o.name.startswith("body")), key=lambda o: len(o.data.vertices))
G = np.array([gbody.matrix_world @ v.co for v in gbody.data.vertices])
for o in src:
    if o.type == "MESH":
        bpy.data.objects.remove(o)

P = np.array([v.co for v in model.data.vertices])
lo, hi = P.min(0), P.max(0)
s = (G[:, 1].max() - G[:, 1].min()) / (hi[1] - lo[1])  # game body length
t = Vector((-(lo[0] + hi[0]) / 2 * s, G[:, 1].min() - lo[1] * s, -lo[2] * s))
M = Matrix.Translation(t) @ Matrix.Scale(s, 4)
model.data.transform(M)
hc, hr = M @ hc, hr * s
pj = {k: (M @ v, p) for k, (v, p) in pj.items()}
P = np.array([v.co for v in model.data.vertices])
lo, hi = P.min(0), P.max(0)

# 2. landmarks. Leg chains: Puppeteer chains that end near the ground, off the centre line
kids = {}
for k, (_, p) in pj.items():
    kids.setdefault(p, []).append(k)


def chain(start):
    c = [start]
    while len(kids.get(c[-1], [])) == 1:
        c.append(kids[c[-1]][0])
    return c


height = hi[2] - lo[2]
legs = []
for k, (v, p) in pj.items():
    if p in pj and len(kids[p]) > 1:  # chains that branch off (Tuskit's front legs hang off the spine, not the root)
        c = chain(k)
        end = pj[c[-1]][0]
        if end.z < lo[2] + 0.3 * height and abs(pj[c[0]][0].x) > 0.15 * (hi[0] - lo[0]):
            legs.append([pj[j][0] for j in c])
legs.sort(key=lambda c: c[0].y)  # front (head at -Y) first
# BIND_GROUND_LEGS=1 (and dragons) skip Puppeteer's legs: they came back on the fins and tail for Scaldrin and
# Airadon (2026-10-30), so all four legs stand on the mesh's own ground contacts
GROUND = bool(os.environ.get("BIND_GROUND_LEGS")) or DRAGON
if GROUND:
    legs = []
front, back = legs[:2], legs[2:4]
if len(legs) < 4:  # Puppeteer missed legs (7 of 10 creatures on 2026-10-30): split what it found by body half, and
    # stand any missing pair on the mesh's own ground contact in that half
    midy = (lo[1] + hi[1]) / 2
    gy = P[P[:, 2] < lo[2] + 0.08 * height, 1]
    if GROUND and len(gy):  # between the front and back feet (a long tail moves the body's middle back)
        midy = (gy.min() + gy.max()) / 2
    front, back = [c for c in legs if c[0].y < midy], [c for c in legs if c[0].y >= midy]
    for pair, half in ((front, P[:, 1] < midy), (back, P[:, 1] >= midy)):
        if pair:
            continue
        g = P[half & (P[:, 2] < lo[2] + 0.08 * height) & (P[:, 0] > 0.05 * (hi[0] - lo[0]))]
        if len(g) == 0:  # that half doesn't touch the ground (a tail end): its lowest off-centre points
            g = P[half & (P[:, 0] > 0.05 * (hi[0] - lo[0]))]
            g = g[g[:, 2] < np.percentile(g[:, 2], 3)]
        foot = Vector(g.mean(0))
        m = half & (np.abs(P[:, 1] - foot.y) < 0.05 * (hi[1] - lo[1])) & (np.abs(P[:, 0] - foot.x) < 0.1 * (hi[0] - lo[0]))
        pair.append([Vector((foot.x, foot.y, float(np.percentile(P[m, 2], 70)) if m.any() else mid[2])), foot])
L = {}
mirrored = []
for name, pair in (("f", front), ("b", back)):
    # one leg of a pair can come back wrong (Cinderlet's right hind foot sat on the tail base, mid-body), so keep the
    # leg whose foot is lowest (on the ground) and mirror it: the shapes are symmetric
    c = min(pair, key=lambda c: c[-1].z)
    top, foot = c[0], c[-1]
    knee = c[len(c) // 2] if len(c) > 2 else top.lerp(foot, 0.5)
    for side, sx in (("L", 1), ("R", -1)):  # Blender +X is the creature's left when it faces -Y
        f = lambda v: Vector((abs(v.x) * sx, v.y, v.z))
        up, lo_, ft = LEG[name]
        L[up + side], L[lo_ + side], L[ft + side] = f(top), f(knee), f(foot)
    other = [o for o in pair if o is not c]
    if other and (abs(other[0][-1].z - foot.z) > 0.08 * height or abs(abs(other[0][-1].x) - abs(foot.x)) > 0.1 * (hi[0] - lo[0])):
        mirrored.append(name)


def centre_z(y):  # body centre height at a slice across the body
    m = np.abs(P[:, 1] - y) < 0.03 * (hi[1] - lo[1])
    m &= np.abs(P[:, 0]) < 0.25 * (hi[0] - lo[0])
    return float((P[m, 2].min() + P[m, 2].max()) / 2) if m.any() else float(mid[2])


fy = L[LEG["f"][0] + "L"].y
by = L[LEG["b"][0] + "L"].y
L["chest"] = Vector((0, fy, centre_z(fy)))
L["hips"] = Vector((0, by, centre_z(by)))
L["head"] = Vector((0, hc.y + 0.75 * hr, hc.z - 0.1 * hr))  # neck pivot: behind the head sphere
L["jaw"] = Vector((0, hc.y + 0.1 * hr, hc.z - 0.45 * hr))
L["spine"] = L["hips"].lerp(L["chest"], 0.5)  # quadruped only (bones not in this skeleton are skipped below)
L["neck"] = L["chest"].lerp(L["head"], 0.5)
if DRAGON:  # the spine chain s0..s12 keeps its game position along the body, centred in the model's body
    for b in arm.data.bones:
        if b.name[0] == "s" and b.name[1:].isdigit():
            y = (arm.matrix_world @ b.head_local).y
            L[b.name] = Vector((0, y, centre_z(min(max(y, lo[1]), hi[1]))))
L = {k: v for k, v in L.items() if k in arm.data.bones or k == "root"}
tip = hi[1]
tails = sorted(b.name for b in arm.data.bones if b.name.startswith("tail"))
if os.environ.get("BIND_NO_TAIL"):  # no real tail (Airadon): tail bones on its rump swung the hips side to side
    tails = []
y0 = by + 0.35 * (tip - by)
for i, n in enumerate(tails):
    y = y0 + (tip - y0) * i / len(tails)
    L[n] = Vector((0, y, centre_z(y)))
if os.environ.get("BIND_TAIL_PTS"):  # a curled tail (tail_curl.py): the tail bones follow its centreline, not a straight line
    for n, q in zip(tails, json.loads(Path(os.environ["BIND_TAIL_PTS"]).read_text())):
        L[n] = M @ (R @ Vector((q[0], -q[2], q[1])))  # glTF -> Blender, then the same turn/scale/lift as the mesh
L["root"] = Vector((0, 0, 0))

bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
eb = arm.data.edit_bones
inv = arm.matrix_world.inverted()
for b in eb:
    b.use_connect = False
for n, p in L.items():
    if n in eb:
        eb[n].head = inv @ p
for b in eb:  # tails point at the (single) child, or keep the bone's own length along its old direction
    ch = [c for c in b.children if c.name in L]
    if len(ch) == 1:
        b.tail = ch[0].head
    elif b.name in L:
        b.tail = b.head + (b.tail - b.head).normalized() * 0.05
    if (b.tail - b.head).length < 1e-4:
        b.tail = b.head + Vector((0, 0, 0.02))
bpy.ops.object.mode_set(mode="OBJECT")
for b in arm.data.bones:
    b.use_deform = b.name in L and b.name != "root"

# 3. weights
bpy.ops.object.select_all(action="DESELECT")
model.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
groups = {g.index for g in model.vertex_groups}
empty = sum(1 for v in model.data.vertices if not any(g.group in groups and g.weight > 1e-3 for g in v.groups))
fallback = False
# BIND_PROXY=1 always weights through the proxy: heat weights on thin blade feet split one piece between two bones
# and tore it on a stride (Scaldrin, Airadon, 2026-10-30)
if empty > 0.02 * len(model.data.vertices) or os.environ.get("BIND_PROXY"):  # heat weighting fails on non-manifold AI meshes
    # (Tuskit: 7510 unweighted; envelopes then tore the body on a head turn.) Weight a voxel-remeshed copy, which is
    # one closed surface, and copy its weights to the nearest point of the real mesh
    for g in list(model.vertex_groups):
        model.vertex_groups.remove(g)
    proxy = model.copy()
    proxy.data = model.data.copy()
    bpy.context.scene.collection.objects.link(proxy)
    for m in list(proxy.modifiers):
        proxy.modifiers.remove(m)
    proxy.data.remesh_voxel_size = float(max(hi - lo)) / 140
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = proxy
    proxy.select_set(True)
    bpy.ops.object.voxel_remesh()
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for g in proxy.vertex_groups:
        model.vertex_groups.new(name=g.name)
    dt = model.modifiers.new("dt", "DATA_TRANSFER")
    dt.object = proxy
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    dt.layers_vgroup_select_src = "ALL"
    dt.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = model
    model.select_set(True)
    bpy.ops.object.modifier_move_to_index(modifier="dt", index=0)
    bpy.ops.object.modifier_apply(modifier="dt")
    bpy.data.objects.remove(proxy)
    groups = {g.index for g in model.vertex_groups}
    empty = sum(1 for v in model.data.vertices if not any(g.group in groups and g.weight > 1e-3 for g in v.groups))
    fallback = "proxy"

if os.environ.get("BIND_STIFF_FEET"):  # long blade feet fan out when the foot bone bends (Scaldrin, Airadon,
    # 2026-10-30): the foot follows its lower leg instead
    for side in "LR":
        for leg in LEG.values():
            src, dst = model.vertex_groups.get(leg[2] + side), model.vertex_groups.get(leg[1] + side)
            if not (src and dst):
                continue
            for v in model.data.vertices:
                w = next((g.weight for g in v.groups if g.group == src.index), 0)
                if w:
                    dst.add([v.index], w, "ADD")
            model.vertex_groups.remove(src)
bpy.ops.object.select_all(action="DESELECT")
model.select_set(True)
arm.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_animations=False)

# 4. review poses (armature-space rotations about each bone's head)
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE_NEXT"
sc.render.resolution_x = sc.render.resolution_y = 600
sc.render.film_transparent = False
w = bpy.data.worlds.new("w")
sc.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.5, 0.5, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 1.0
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.rotation_euler = (0.8, 0.2, 0.6)
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
sc.collection.objects.link(cam)
sc.camera = cam
c = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2))
span = max(hi - lo)
cam.data.ortho_scale = span * 1.5
VIEWS = {"side": (Vector((1, 0, 0)), (math.pi / 2, 0, math.pi / 2)), "top": (Vector((0, 0, 1)), (0, 0, 0))}


def aim(view):
    d, rot = VIEWS[view]
    cam.location = c + d * span * 3
    cam.rotation_euler = rot


def pose(rots):
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix()
    bpy.context.view_layer.update()
    for n, axis, deg in rots:
        pb = arm.pose.bones.get(n)
        if not pb:
            continue
        h = pb.head.copy()
        pb.matrix = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ pb.matrix
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")


shots = [("rest", []),
         ("stride", [(LEG["f"][0] + "L", "X", 35), (LEG["f"][0] + "R", "X", -30), (LEG["b"][0] + "L", "X", -30),
                     (LEG["b"][0] + "R", "X", 35)]),
         ("head turn + jaw", [("head", "Z", 30), ("jaw", "X", -25)]),
         ("tail swing", [(n, "Z", 25) for n in tails])]
files = []


def shoot(tag):
    for view in VIEWS:
        aim(view)
        sc.render.filepath = str(Path(review).with_name(f"{Path(review).stem}_{tag}_{view}.png"))
        bpy.ops.render.render(write_still=True)
        files.append(sc.render.filepath)


for i, (name, rots) in enumerate(shots):
    pose(rots)
    shoot(i)

# weight map: every vertex in its main bone's colour (leaks show as a stray colour)
pose([])
names = [g.name for g in model.vertex_groups]
rng = np.random.default_rng(3)
pal = {n: rng.uniform(0.15, 1, 3) for n in names}
ca = model.data.color_attributes.new("bone", "FLOAT_COLOR", "POINT")
for v in model.data.vertices:
    g = max(v.groups, key=lambda g: g.weight, default=None)
    ca.data[v.index].color = (*pal[names[g.group]], 1) if g else (1, 0, 1, 1)
wm = bpy.data.materials.new("weights")
wm.use_nodes = True
at = wm.node_tree.nodes.new("ShaderNodeAttribute")
at.attribute_name = "bone"
wm.node_tree.links.new(at.outputs["Color"], wm.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
model.data.materials.clear()
model.data.materials.append(wm)
shoot("w")
share = {}
for v in model.data.vertices:
    g = max(v.groups, key=lambda g: g.weight, default=None)
    if g:
        share[names[g.group]] = share.get(names[g.group], 0) + 1
Path(review).with_name(f"{Path(review).stem}_legend.json").write_text(json.dumps(
    {n: {"rgb": [round(float(x), 3) for x in pal[n]], "verts": share.get(n, 0)} for n in names}))
print("BIND " + json.dumps({"scale": round(s, 4), "yaw_deg": round(math.degrees(yaw)), "legs": len(legs), "bad_leg_mirrored": mirrored, "welded": welded,
                            "unweighted_after_auto": empty, "envelope_fallback": fallback, "shots": files,
                            "deform_bones": sorted(n for n in L if n != "root")}))
