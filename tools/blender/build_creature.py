# Hand-built creature bodies (docs/designs/*.md): the body is authored in Blender, not exported
# from the game's primitives.  blender -b --python tools/blender/build_creature.py -- embercoil_b
# Reads assets/creatures/<id>-source.glb (for the skeleton, the game's skinned body to copy
# weights from, and the eye positions) and tools/blender/designs/<design>.py; writes
# assets/creatures/<id>-hi.blend with <id>_hi / <id>_base, ready for tools/blender/bake.py, and
# review/<id>-blender-<view>.png.
#
# The body is a skin-modifier graph: points with radii joined by edges (spine, neck, legs to the
# ground, tail), so the torso, legs, feet and tail are one surface by construction. The head is an
# ellipsoid fitted round the game's eye positions (the in-game eyes must sit on it). Everything is
# voxel-remeshed into one mesh, smoothed, then shaped with scripted brushes and vertex-painted.
import sys, os, math, importlib.util, bpy, bmesh
from mathutils import Vector

ID = sys.argv[sys.argv.index('--') + 1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'assets', 'creatures', f'{ID}-source.glb')
OUT = os.path.join(ROOT, 'assets', 'creatures', f'{ID}-hi.blend')
REVIEW = os.path.join(ROOT, 'review')
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'designs'))   # shared design helpers
spec = importlib.util.spec_from_file_location('design', os.path.join(os.path.dirname(__file__), 'designs', f'{ID}.py'))
D = importlib.util.module_from_spec(spec)
spec.loader.exec_module(D)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
src = max((o for o in meshes if o.name.startswith('body')), key=lambda o: len(o.data.vertices))
eye_ref = next(o for o in meshes if o.name.startswith('eyeRef'))
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
for o in meshes:
    if o not in (src, eye_ref):
        bpy.data.objects.remove(o)
# The game's skinned body only lends its weights; keep it out of every render.
for o in (src, *src.children):
    o.hide_render = True
    o.hide_set(True)
eye_ref.hide_render = True
bone = lambda n: arm.matrix_world @ arm.data.bones[n].head_local
pts = [eye_ref.matrix_world @ v.co for v in eye_ref.data.vertices]
# The eye-white material also carries the collar and chain: keep only points up on the head.
if 'head' in arm.data.bones:
    hz = bone('head').z
    pts = [p for p in pts if p.z > hz - 0.12] or pts
eyes = {s: sum((p for p in pts if p.x * s > 0), Vector()) / max(1, sum(1 for p in pts if p.x * s > 0)) for s in (1, -1)}
ctx = {'bone': bone, 'eyes': eyes, 'V': Vector}

# --- the skin graph --------------------------------------------------------------------------
def skin_body(graph):
    """graph: {'points': {name: (xyz, radius)}, 'edges': [(a, b), ...]} -> mesh object."""
    names = list(graph['points'])
    me = bpy.data.meshes.new('skin')
    me.from_pydata([graph['points'][n][0] for n in names], [(names.index(a), names.index(b)) for a, b in graph['edges']], [])
    ob = bpy.data.objects.new('skin', me)
    bpy.context.collection.objects.link(ob)
    mod = ob.modifiers.new('skin', 'SKIN')
    mod.use_smooth_shade = True
    for i, n in enumerate(names):
        r = graph['points'][n][1]
        rx, ry = (r, r) if not isinstance(r, tuple) else r
        me.skin_vertices[0].data[i].radius = (rx, ry)
    me.skin_vertices[0].data[0].use_root = True
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = 2
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    return ob

def ellipsoid(name, centre, radii, seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=centre)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = radii
    bpy.ops.object.transform_apply(scale=True)
    return ob

def loft(name, pts, radii, ring=28):
    """A smooth tube swept along a path, its elliptical cross-section changing continuously:
    pts are path points, radii one (width, depth) pair per point. The ellipsoid-and-skin bodies
    read as a pile of balls (Arnav: "the body is made up of circles"); a loft makes a deep chest,
    a tucked waist and a strong haunch ONE surface. The cross-section frame is carried along the
    path by parallel transport, so it never twists where the path turns from level to upright."""
    P = [Vector(q) for q in pts]
    R = [tuple(r) if isinstance(r, (tuple, list)) else (r, r) for r in radii]
    n = len(P)
    S = max(24, (n - 1) * 10)
    def cr(a, b, c, d, t):   # Catmull-Rom between b and c
        return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3)
    cs, rs = [], []
    for k in range(S + 1):
        u = k / S * (n - 1)
        i = min(n - 2, int(u))
        t = u - i
        a, b_, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(n - 1, i + 2)]
        cs.append(cr(a, b_, c, d, t))
        w = t * t * (3 - 2 * t)
        rs.append((R[i][0] + (R[i + 1][0] - R[i][0]) * w, R[i][1] + (R[i + 1][1] - R[i][1]) * w))
    bm = bmesh.new()
    rings, side = [], None
    for k, c in enumerate(cs):
        tan = (cs[min(S, k + 1)] - cs[max(0, k - 1)]).normalized()
        if side is None:
            ref = Vector((0, 0, 1)) if abs(tan.z) < 0.9 else Vector((0, -1, 0))
            side = tan.cross(ref).normalized()
        else:
            side = (side - tan * side.dot(tan)).normalized()
        up = side.cross(tan).normalized()
        rx, rz = rs[k]
        rings.append([bm.verts.new(c + side * rx * math.cos(a) + up * rz * math.sin(a))
                      for a in [j / ring * math.tau for j in range(ring)]])
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(ring):
            bm.faces.new((r0[j], r0[(j + 1) % ring], r1[(j + 1) % ring], r1[j]))
    for r, c in ((rings[0], cs[0]), (rings[-1], cs[-1])):
        mid = bm.verts.new(c)
        for j in range(ring):
            bm.faces.new((r[j], r[(j + 1) % ring], mid))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob

parts = [skin_body(D.graph(ctx))]
for i, L in enumerate(getattr(D, 'lofts', lambda c: [])(ctx)):
    parts.append(loft(f'loft{i}', L['pts'], L['radii']))
def cone(name, centre, radius, height, tilt=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=radius, radius2=radius * 0.08, depth=height, location=centre, rotation=tilt)
    ob = bpy.context.active_object
    ob.name = name
    return ob

for b in D.blobs(ctx):
    # ('peak...', centre, (radius, height[, tilt])) is a cone; anything else an ellipsoid.
    if b[0].startswith('peak'):
        parts.append(cone(b[0], b[1], b[2][0], b[2][1], b[2][2] if len(b[2]) > 2 else (0, 0, 0)))
    else:
        parts.append(ellipsoid(*b))
bpy.ops.object.select_all(action='DESELECT')
for p in parts:
    p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
hi = bpy.context.active_object
hi.name = f'{ID}_hi'
hi.data.remesh_voxel_size = D.VOXEL
bpy.ops.object.voxel_remesh()
sm = hi.modifiers.new('smooth', 'CORRECTIVE_SMOOTH')
sm.factor, sm.iterations, sm.smooth_type = 0.8, getattr(D, 'SMOOTH', 12), 'LENGTH_WEIGHTED'
bpy.ops.object.modifier_apply(modifier='smooth')

# --- scripted brushes ------------------------------------------------------------------------
def brush(centre, radius, amount, direction=None):
    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bm.normal_update()
    for v in bm.verts:
        d = (v.co - centre).length
        if d < radius:
            w = (1 - (d / radius) ** 2) ** 2
            v.co += (direction if direction is not None else v.normal) * amount * w
    bm.to_mesh(hi.data)
    bm.free()
for args in D.brushes(ctx):
    brush(*args)
if hasattr(D, 'displace'):
    # Per-vertex relief along the normal, from the design (e.g. craggy rock faces).
    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * D.displace(ctx, v.co, v.normal)
    bm.to_mesh(hi.data)
    bm.free()
base = hi.copy()
base.data = hi.data.copy()
base.name = f'{ID}_base'
bpy.context.collection.objects.link(base)
base.hide_render = True

# --- colour ----------------------------------------------------------------------------------
def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]
BLACK = [0, 0, 0, 1]
for ob in (hi, base):
    ca = ob.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    ga = ob.data.color_attributes.new('Glow', 'FLOAT_COLOR', 'POINT')
    ob.data.update()
    for i, v in enumerate(ob.data.vertices):
        # paint() returns a colour, or (colour, glow colour) for parts that light up.
        got = D.paint(ctx, ob.matrix_world @ v.co, v.normal)
        col, glow = got if isinstance(got, tuple) else (got, None)
        ca.data[i].color = lin(col)
        ga.data[i].color = lin(glow) if glow else BLACK
print('[build] verts', len(hi.data.vertices))

# --- fronds: flame gills and crests as smooth tapered curves (too thin for the voxel remesh) ----
locks = []
for i, F in enumerate(getattr(D, 'fronds', lambda c: [])(ctx)):
    cu = bpy.data.curves.new(f'frond{i}', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth, cu.bevel_resolution, cu.resolution_u, cu.use_fill_caps = 1.0, 4, 10, True
    sp = cu.splines.new('NURBS')
    sp.points.add(len(F['pts']) - 1)
    for p, xyz, r in zip(sp.points, F['pts'], F['radii']):
        p.co = (*xyz, 1)
        p.radius = r
    sp.use_endpoint_u, sp.order_u = True, 3
    fo = bpy.data.objects.new(f'frond{i}', cu)
    bpy.context.collection.objects.link(fo)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = fo
    fo.select_set(True)
    bpy.ops.object.convert(target='MESH')
    fo = bpy.context.active_object
    # Colour runs root -> tip by distance from the root point; the tip half glows.
    root = Vector(F['pts'][0])
    span = max((Vector(q) - root).length for q in F['pts'])
    ca = fo.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    ga = fo.data.color_attributes.new('Glow', 'FLOAT_COLOR', 'POINT')
    c0, c1 = lin(F['root']), lin(F['tip'])
    for k, v in enumerate(fo.data.vertices):
        t = min(1.0, (v.co - root).length / span) ** 1.3
        c = [a + (b - a) * t for a, b in zip(c0, c1)]
        ca.data[k].color = c
        g = max(0.0, (t - 0.25) / 0.75) * F.get('glow', 1.0)
        ga.data[k].color = [c1[0] * g, c1[1] * g, c1[2] * g, 1]
    locks.append(fo)
if locks:
    bpy.ops.object.select_all(action='DESELECT')
    for fo in locks:
        fo.select_set(True)
    bpy.context.view_layer.objects.active = locks[0]
    bpy.ops.object.join()
    lk = bpy.context.active_object
    lk.name = f'{ID}_locks'
    lk.data.shade_smooth()
    print('[build] fronds', len(locks))

# --- review renders (clay with vertex colour) ------------------------------------------------
mat = bpy.data.materials.new('clay')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
vc = nt.nodes.new('ShaderNodeVertexColor')
vc.layer_name = 'Color'
nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.8
gc = nt.nodes.new('ShaderNodeVertexColor')
gc.layer_name = 'Glow'
nt.links.new(gc.outputs['Color'], bsdf.inputs['Emission Color'])
bsdf.inputs['Emission Strength'].default_value = 1.0
for ob in [hi, base] + ([bpy.data.objects[f'{ID}_locks']] if f'{ID}_locks' in bpy.data.objects else []):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    ob.data.shade_smooth()
eye_ref.hide_render = False
print('[build] rendering', [o.name for o in bpy.data.objects if o.type == 'MESH' and not o.hide_render])
em = bpy.data.materials.new('eyes')
em.use_nodes = True
en = em.node_tree
ev = en.nodes.new('ShaderNodeVertexColor')
en.links.new(ev.outputs['Color'], next(n for n in en.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
eye_ref.data.materials.clear()
eye_ref.data.materials.append(em)
scene = bpy.context.scene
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
ws = [hi.matrix_world @ v.co for v in hi.data.vertices]
lo_ = Vector([min(p[i] for p in ws) for i in range(3)])
hi_ = Vector([max(p[i] for p in ws) for i in range(3)])
c, size = (lo_ + hi_) / 2, (hi_ - lo_).length
F, U, S = Vector((0, -1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
def shoot(name, eye, target, lens=50):
    cam.location = eye
    cam.data.lens = lens
    cam.rotation_euler = (target - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(REVIEW, f'{ID}-blender-{name}.png')
    bpy.ops.render.render(write_still=True)
head = (eyes[1] + eyes[-1]) / 2
shoot('face', head + F * size * 0.6 + U * size * 0.05 + S * size * 0.12, head - U * 0.05, 55)
shoot('three', c + F * size * 0.9 + S * size * 0.75 + U * size * 0.35, c, 50)
shoot('side', c + S * size * 1.4, c, 50)
shoot('back', c - F * size * 0.9 + S * size * 0.6 + U * size * 0.55, c, 50)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('[build] done')
