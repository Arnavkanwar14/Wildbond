# Creature refinement, stage 1 (CREATURE-PLAN CD6): turns the game's procedural body into a
# high-resolution sculpt and renders review shots.
#   blender -b --python tools/blender/refine.py -- zephling
# Reads assets/creatures/<id>-source.glb (scripts/checks/export-creature.mjs); writes
# assets/creatures/<id>-hi.blend and review/<id>-blender-<view>.png.
#
# 1. The skinned body is copied, voxel-remeshed into one surface and lightly smoothed.
# 2. Scripted brushes add the forms primitives cannot: a brow ridge over each eye, a dip between
#    them, cheek puffs, a nose tip with nostrils. Eye centres come from the exported eye whites.
# 3. Fur: elongated Voronoi grooves displaced into the body along its length, masked off the face.
import sys, os, math, bpy, bmesh
from mathutils import Vector, kdtree

ID = sys.argv[sys.argv.index('--') + 1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# Per-species settings: data/creatures*.json `authoring` = { nose: bool, surface: 'fur' | 'scales',
# grooves: strength multiplier }.
import json as _json
_species = {}
for _f in ('creatures.json', 'creatures-wild.json'):
    _species.update(_json.load(open(os.path.join(ROOT, 'data', _f), encoding='utf-8'))['species'])
AUTH = {'nose': False, 'surface': 'fur', 'grooves': 1.0, **_species[ID].get('authoring', {})}
SRC = os.path.join(ROOT, 'assets', 'creatures', f'{ID}-source.glb')
OUT = os.path.join(ROOT, 'assets', 'creatures', f'{ID}-hi.blend')
REVIEW = os.path.join(ROOT, 'review')
VOXEL = 0.0042

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
body = max((o for o in meshes if o.name.startswith('body')), key=lambda o: len(o.data.vertices))
eye_ref = next(o for o in meshes if o.name.startswith('eyeRef'))
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in meshes:
    if o not in (body, eye_ref):
        bpy.data.objects.remove(o)

# --- where the face is ---------------------------------------------------------------------------
# Eye whites are the near-white vertices of the reference; split them by side.
col = eye_ref.data.color_attributes[0]
mw = eye_ref.matrix_world
whites = []
for i, v in enumerate(eye_ref.data.vertices):
    c = col.data[i].color if col.domain == 'POINT' else None
    if c is None or (c[0] > 0.85 and c[1] > 0.85 and c[2] > 0.8):
        whites.append(mw @ v.co)
if col.domain != 'POINT':
    # Corner colours: fall back to every vertex weighted to the head bone near the front.
    whites = [mw @ v.co for v in eye_ref.data.vertices]
eyes = []
for side in (1, -1):
    pts = [p for p in whites if p.x * side > 0.01]
    # Keep the cluster nearest the front of the head (the chain hangs lower and further back).
    front = min(p.y for p in pts)
    pts = [p for p in pts if p.y < front + 0.08]
    c = sum(pts, Vector()) / len(pts)
    r = max((p - c).length for p in pts)
    eyes.append((c, r))
(eL, rL), (eR, rR) = eyes
er = (rL + rR) / 2 * 0.8
FWD, UP = Vector((0, -1, 0)), Vector((0, 0, 1))
print('[refine] eyes', eL, eR, 'r', er)

# --- one surface ---------------------------------------------------------------------------------
hi = body.copy()
hi.data = body.data.copy()
hi.name = f'{ID}_hi'
bpy.context.collection.objects.link(hi)
for m in list(hi.modifiers):
    hi.modifiers.remove(m)
hi.parent = None
hi.matrix_world = body.matrix_world.copy()
body.hide_render = True
eye_ref.hide_render = True
bpy.context.view_layer.objects.active = hi
bpy.ops.object.select_all(action='DESELECT')
hi.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
hi.data.remesh_voxel_size = VOXEL
hi.data.use_remesh_preserve_attributes = True
bpy.ops.object.voxel_remesh()
print('[refine] remeshed', len(hi.data.vertices), 'verts')

# --- scripted brushes ----------------------------------------------------------------------------
def brush(obj, centre, radius, amount, direction=None, mask=None):
    """Moves vertices within `radius` of `centre` by `amount` along their normal (or `direction`),
    with a smooth falloff: an inflate / deflate / grab stroke."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    for v in bm.verts:
        d = (v.co - centre).length
        if d >= radius:
            continue
        w = (1 - (d / radius) ** 2) ** 2
        if mask and not mask(v.co):
            continue
        v.co += (direction if direction is not None else v.normal) * amount * w
    bm.to_mesh(obj.data)
    bm.free()

def smooth(obj, factor=0.5, repeat=2):
    mod = obj.modifiers.new('smooth', 'SMOOTH')
    mod.factor, mod.iterations = factor, repeat
    bpy.ops.object.modifier_apply(modifier=mod.name)

mid = (eL + eR) / 2
side = (eL - eR).normalized()
smooth(hi, 0.5, 3)
for e, s in ((eL, 1), (eR, -1)):
    out = side * s
    brush(hi, e + UP * er * 1.35 + out * er * 0.15, er * 1.25, er * 0.34)         # brow ridge
    brush(hi, e - UP * er * 1.7 + out * er * 0.9, er * 1.6, er * 0.2)            # cheek puff
    # Socket rim: a raised ring just outside the eye, so the eye sits in the head, not on it.
    for k in range(14):
        a = k / 14 * math.tau
        brush(hi, e + (out * math.cos(a) + UP * math.sin(a)) * er * 1.2, er * 0.42, er * 0.12)
brush(hi, mid + UP * er * 0.7 + FWD * er * 0.2, er * 0.9, -er * 0.14)            # dip between the brows
# The snout tip: the most forward point on the centre line below the eyes. Flatten it a little;
# the nose itself is a separate dark piece set on it.
cands = [hi.matrix_world @ v.co for v in hi.data.vertices if abs(v.co.x) < er * 0.3 and mid.z - er * 3.5 < v.co.z < mid.z - er * 0.6]
nose = min(cands, key=lambda p: p.y) if cands else mid - UP * er * 1.5
if AUTH['nose']:
    brush(hi, nose, er * 0.7, -er * 0.12)
smooth(hi, 0.3, 1)
print('[refine] nose', nose)

# --- colour helpers ------------------------------------------------------------------------------
def hex_rgb(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb] + [1.0]

def paint_all(obj, rgba):
    name = hi.data.color_attributes[0].name
    ca = obj.data.color_attributes.get(name) or obj.data.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
    for d in ca.data:
        d.color = rgba

# --- the nose ------------------------------------------------------------------------------------
nz = None
if AUTH['nose']:
    # A rounded inverted triangle: a flattened sphere, wider at the top, pressed onto the snout.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1)
    nz = bpy.context.active_object
    nz.name = 'nose'
    for v in nz.data.vertices:
        t = (v.co.z + 1) / 2                      # 0 bottom .. 1 top
        v.co.x *= 0.55 + 0.45 * t
    nz.scale = (er * 0.42, er * 0.2, er * 0.26)
    nz.location = nose + UP * er * 0.18 + FWD * er * 0.12   # proud of the snout, so the bake sees it
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    paint_all(nz, hex_rgb('#1a2230'))
    bpy.ops.object.shade_smooth()

# The smooth body before grooves: tools/blender/bake.py reduces this to the game mesh and bakes
# the grooved one onto it.
base = hi.copy()
base.data = hi.data.copy()
base.name = f'{ID}_base'
bpy.context.collection.objects.link(base)
base.hide_render = True

# --- fur grooves ---------------------------------------------------------------------------------
# Elongated Voronoi cells read as combed clumps: stretched along the body on the torso and tail,
# down the limb on the legs. Masked off the face so the eyes and muzzle stay clean.
bones = arm.data.bones
leg_top = (arm.matrix_world @ bones['thighL'].head_local).z - 0.03 if 'thighL' in bones else -1e9
ears = [(arm.matrix_world @ arm.data.bones[n].head_local, arm.matrix_world @ arm.data.bones[n].tail_local) for n in ('earL', 'earR') if n in bones]
body_g = hi.vertex_groups.new(name='furBody')
leg_g = hi.vertex_groups.new(name='furLegs')
for v in hi.data.vertices:
    p = hi.matrix_world @ v.co
    face_w = min(1.0, max(0.0, ((p - mid).length - er * 2.2) / (er * 2.0)))
    leg_w = min(1.0, max(0.0, (leg_top - p.z) / 0.06))
    # Ears stay smooth: near either ear bone, no grooves.
    for eb in ears:
        t = max(0.0, min(1.0, (p - eb[0]).dot(eb[1] - eb[0]) / max(1e-6, (eb[1] - eb[0]).length_squared)))
        if (p - eb[0].lerp(eb[1], t)).length < 0.075:
            face_w = 0.0
    body_g.add([v.index], face_w * (1 - leg_w), 'REPLACE')
    leg_g.add([v.index], face_w * leg_w, 'REPLACE')

def grooves(group, stretch, strength, scale):
    # Wavy parallel bands (band noise), stretched so they run along the flow: combed strands.
    tex = bpy.data.textures.new('fur_' + group, 'WOOD')
    tex.wood_type = 'BANDNOISE'
    tex.noise_basis_2 = 'SIN'
    tex.turbulence = 6.0
    tex.noise_scale = scale
    axis = bpy.data.objects.new('axis_' + group, None)
    bpy.context.collection.objects.link(axis)
    axis.scale = stretch
    mod = hi.modifiers.new('fur_' + group, 'DISPLACE')
    mod.texture, mod.texture_coords, mod.texture_coords_object = tex, 'OBJECT', axis
    mod.strength, mod.mid_level, mod.vertex_group = strength, 0.55, group
    bpy.context.view_layer.objects.active = hi
    bpy.ops.object.modifier_apply(modifier=mod.name)

G = AUTH['grooves']
if AUTH['surface'] == 'none':
    pass   # smooth skin (the newt): no grooves at all
elif AUTH['surface'] == 'scales':
    # Scales: the edges between Voronoi cells (F2 - F1) pressed in, cells a little long along the body.
    tex = bpy.data.textures.new('scales', 'VORONOI')
    tex.distance_metric = 'DISTANCE'
    tex.color_mode = 'INTENSITY'
    tex.weight_1, tex.weight_2 = -1.0, 1.0
    tex.noise_scale = 0.022
    tex.contrast = 2.0
    axis = bpy.data.objects.new('axis_scales', None)
    bpy.context.collection.objects.link(axis)
    axis.scale = (1.0, 1.4, 1.0)
    mod = hi.modifiers.new('scales', 'DISPLACE')
    mod.texture, mod.texture_coords, mod.texture_coords_object = tex, 'OBJECT', axis
    mod.strength, mod.mid_level, mod.vertex_group = 0.0035 * G, 0.15, 'furBody'
    bpy.context.view_layer.objects.active = hi
    bpy.ops.object.modifier_apply(modifier='scales')
else:
    grooves('furBody', (0.05, 1.0, 0.05), 0.0045 * G, 0.35)
    grooves('furLegs', (0.05, 0.05, 1.0), 0.0035 * G, 0.35)
smooth(hi, 0.3, 1)

# --- fur locks -----------------------------------------------------------------------------------
# The game's tufts, rebuilt as smooth tapered curves (voxels melted them). Coordinates come in
# three.js Y-up; Blender is Z-up. Each root is pushed back into the body so it grows out of it.
import json
locks = json.load(open(os.path.join(ROOT, 'assets', 'creatures', f'{ID}-locks.json')))
lock_objs = []
locks_obj = None
for i, L in enumerate(locks):
    pts = [Vector((p[0], -p[2], p[1])) for p in L['pts']]
    d0 = (pts[1] - pts[0]).normalized()
    # Softer and curvier: the lock swells a little past its root, bends down along its length and
    # curls at a rounded tip instead of ending in a point.
    r0 = L['radii'][0]
    l = (pts[2] - pts[0]).length
    down = Vector((0, 0, -1))
    curl = (pts[2] - pts[1]).normalized()
    pts = [pts[0] - d0 * r0 * 0.9, pts[0], pts[1] + down * l * 0.06, pts[2] + down * l * 0.08, pts[2] + (curl + down * 1.4).normalized() * l * 0.22]
    radii = [r0 * 0.9, r0 * 1.05, r0 * 0.95, r0 * 0.6, r0 * 0.3]
    cu = bpy.data.curves.new(f'lock{i}', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 3
    cu.resolution_u = 8
    cu.use_fill_caps = True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(pts) - 1)
    for p, pt, rr in zip(sp.points, pts, radii):
        p.co = (pt.x, pt.y, pt.z, 1)
        p.radius = rr
    sp.use_endpoint_u = True
    sp.order_u = 3
    ob = bpy.data.objects.new(f'lock{i}', cu)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object
    paint_all(ob, hex_rgb(L['hex']))
    ob['bone'] = L['bone']
    lock_objs.append(ob)
if lock_objs:
    bpy.ops.object.select_all(action='DESELECT')
    for ob in lock_objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = lock_objs[0]
    bpy.ops.object.join()
    locks_obj = bpy.context.active_object
    locks_obj.name = f'{ID}_locks'
    bpy.ops.object.shade_smooth()
    print('[refine] locks', len(locks), 'verts', len(locks_obj.data.vertices))

# --- look & review renders -----------------------------------------------------------------------
mat = bpy.data.materials.new('clay')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
attr = nt.nodes.new('ShaderNodeVertexColor')
attr.layer_name = hi.data.color_attributes[0].name  # re-read: modifiers rebuilt the mesh
nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.85
hi.data.materials.clear()
hi.data.materials.append(mat)
for extra in [o for o in (locks_obj, nz) if o]:
    extra.data.materials.clear()
    extra.data.materials.append(mat)
ref_mat = bpy.data.materials.new('eyes')
ref_mat.use_nodes = True
a2 = ref_mat.node_tree.nodes.new('ShaderNodeVertexColor')
b2 = next(n for n in ref_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
ref_mat.node_tree.links.new(a2.outputs['Color'], b2.inputs['Base Color'])
b2.inputs['Roughness'].default_value = 0.2
eye_ref.data.materials.clear()
eye_ref.data.materials.append(ref_mat)
eye_ref.hide_render = False
for o in (hi, eye_ref):
    o.data.shade_smooth()

scene = bpy.context.scene
try:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE'
scene.render.resolution_x, scene.render.resolution_y = 900, 700
scene.world = bpy.data.worlds.new('w')
scene.world.use_nodes = True
next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND').inputs['Color'].default_value = (0.55, 0.6, 0.66, 1)
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.2
sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
bpy.context.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
bpy.context.collection.objects.link(cam)
scene.camera = cam

lo = Vector([min((hi.matrix_world @ v.co)[i] for v in hi.data.vertices) for i in range(3)])
hi_ = Vector([max((hi.matrix_world @ v.co)[i] for v in hi.data.vertices) for i in range(3)])
centre = (lo + hi_) / 2
size = (hi_ - lo).length
def shoot(name, eye, target, lens=50):
    cam.location = eye
    cam.data.lens = lens
    cam.rotation_euler = (target - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(REVIEW, f'{ID}-blender-{name}.png')
    bpy.ops.render.render(write_still=True)
head = mid - UP * er * 0.8
shoot('face', head + FWD * size * 0.55 + UP * size * 0.05 + side * size * 0.08, head, 60)
shoot('three', centre + FWD * size * 0.95 + side * size * 0.75 + UP * size * 0.35, centre, 50)
shoot('side', centre + side * size * 1.45, centre, 50)
shoot('back', centre - FWD * size * 0.9 + side * size * 0.6 + UP * size * 0.6, centre, 50)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('[refine] done', len(hi.data.vertices), 'verts')
