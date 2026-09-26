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

parts = [skin_body(D.graph(ctx))]
for name, centre, radii in D.blobs(ctx):
    parts.append(ellipsoid(name, centre, radii))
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
sm.factor, sm.iterations, sm.smooth_type = 0.8, 12, 'LENGTH_WEIGHTED'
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
for ob in (hi, base):
    ca = ob.data.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    ob.data.update()
    for i, v in enumerate(ob.data.vertices):
        ca.data[i].color = lin(D.paint(ctx, ob.matrix_world @ v.co, v.normal))
print('[build] verts', len(hi.data.vertices))

# --- review renders (clay with vertex colour) ------------------------------------------------
mat = bpy.data.materials.new('clay')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
vc = nt.nodes.new('ShaderNodeVertexColor')
vc.layer_name = 'Color'
nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.8
for ob in (hi, base):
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
