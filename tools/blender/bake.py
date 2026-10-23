# Creature refinement, stage 3 (CREATURE-PLAN CD6): the game mesh.
#   blender -b --python tools/blender/bake.py -- zephling
# Reads assets/creatures/<id>-hi.blend (tools/blender/refine.py); writes assets/creatures/<id>.glb
# and review/<id>-bake-<view>.png.
#
# 1. The smooth body, the fur locks and the nose are reduced to a game budget and joined.
# 2. Smart-UV unwrap, then Cycles bakes the grooved sculpt onto it: base colour and a tangent
#    normal map, TEX px square.
# 3. Skin weights are copied from the game's own (lock-less) skinned body, so the mesh follows the
#    same skeleton; the .glb carries the armature and bone names for the game to bind by name.
import sys, os, math, bpy
from mathutils import Vector

ID = sys.argv[sys.argv.index('--') + 1]
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
HI = os.path.join(ROOT, 'assets', 'creatures', f'{ID}-hi.blend')
OUT = os.path.join(ROOT, 'assets', 'creatures', f'{ID}.glb')
REVIEW = os.path.join(ROOT, 'review')
TEX = 1024
BODY_FACES = 5000
LOCK_RATIO = 0.18
# Ambient occlusion multiplied into the colour map (2026-10-23): the game's toon ramp and its
# screen-space AO are far too soft at creature size to show where a leg meets the body or under
# the belly, so the smooth voxel bodies read as inflated balloons. 0 turns it off. AO_DISTANCE is
# how far (m) a crease looks for cover: local creases only, not the whole body shadowing itself.
AO_STRENGTH = float(os.environ.get('WILDBOND_AO', 0))   # opt-in until Arnav approves a before/after
AO_DISTANCE = 0.18

bpy.ops.wm.open_mainfile(filepath=HI)
ob = bpy.data.objects
hi, base, locks, nose = ob[f'{ID}_hi'], ob[f'{ID}_base'], ob.get(f'{ID}_locks'), ob.get('nose')
extras = [o for o in (locks, nose) if o]
src = max((o for o in ob if o.type == 'MESH' and o.name.startswith('body')), key=lambda o: len(o.data.vertices))
arm = next(o for o in ob if o.type == 'ARMATURE')

def only(*objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def dup(o, name):
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    bpy.context.collection.objects.link(c)
    return c

# --- 1. the low mesh -----------------------------------------------------------------------------
lo_body = dup(base, f'{ID}_lo')
dec = lo_body.modifiers.new('dec', 'DECIMATE')
dec.ratio = min(1.0, BODY_FACES / len(lo_body.data.polygons))
only(lo_body)
bpy.ops.object.modifier_apply(modifier='dec')
parts = [lo_body]
if locks:
    lo_locks = dup(locks, 'lo_locks')
    dec = lo_locks.modifiers.new('dec', 'DECIMATE')
    dec.ratio = LOCK_RATIO
    only(lo_locks)
    bpy.ops.object.modifier_apply(modifier='dec')
    parts.append(lo_locks)
if nose:
    parts.append(dup(nose, 'lo_nose'))
# Accents (fronds: tusks, flames, crests; the nose) are marked so the AO pass can leave them
# alone: thin parts tucked against the face shadowed to grey and the ivory tusks went muddy.
for part in parts:
    att = part.data.attributes.new('accent', 'INT', 'FACE')
    att.data.foreach_set('value', [0 if part is lo_body else 1] * len(part.data.polygons))
only(*parts, active=lo_body)
if len(parts) > 1:
    bpy.ops.object.join()
lo = bpy.context.active_object
lo.vertex_groups.clear()
for m in list(lo.modifiers):
    lo.modifiers.remove(m)
lo.data.shade_smooth()
for o in [lo, hi, *extras]:
    o.hide_render = False
print('[bake] low mesh', len(lo.data.vertices), 'verts', sum(len(p.vertices) - 2 for p in lo.data.polygons), 'tris')

# --- 2. UVs and bake -----------------------------------------------------------------------------
only(lo)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
# Texture space by real surface area: without this the 69 small fur locks took most of the map.
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=0.003)
bpy.ops.object.mode_set(mode='OBJECT')

def image(name, non_color=False):
    img = bpy.data.images.new(name, TEX, TEX, alpha=False, float_buffer=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    return img

col_img, nrm_img, glow_img = image(f'{ID}_color'), image(f'{ID}_normal', True), image(f'{ID}_glow')
mat = bpy.data.materials.new(f'{ID}_body')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
col_node = nt.nodes.new('ShaderNodeTexImage')
col_node.image = col_img
nrm_node = nt.nodes.new('ShaderNodeTexImage')
nrm_node.image = nrm_img
glow_node = nt.nodes.new('ShaderNodeTexImage')
glow_node.image = glow_img
nmap = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(col_node.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(nrm_node.outputs['Color'], nmap.inputs['Color'])
nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value = 0.85
lo.data.materials.clear()
lo.data.materials.append(mat)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
# Bake on the GPU (2026-10-24, new machine: RTX 5060, OptiX and CUDA both visible to Blender):
# the CPU is busy with the voxel builds, often several at once. WILDBOND_BAKE_DEVICE=CPU forces
# the old path; any GPU failure falls back to it.
scene.cycles.device = 'CPU'
if os.environ.get('WILDBOND_BAKE_DEVICE', 'GPU').upper() != 'CPU':
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = 'GPU'
                break
        except TypeError:
            continue
print('[bake] device', scene.cycles.device, bpy.context.preferences.addons['cycles'].preferences.compute_device_type)
scene.cycles.samples = 4
bake = scene.render.bake
bake.use_selected_to_active = True
bake.cage_extrusion = 0.012
bake.max_ray_distance = 0.04
bake.margin = 6

def bake_into(node, kind, **kw):
    nt.nodes.active = node
    only(hi, *extras, lo, active=lo)
    bpy.ops.object.bake(type=kind, **kw)

bake_into(col_node, 'DIFFUSE', pass_filter={'COLOR'})
if AO_STRENGTH > 0:
    # Baked on the low mesh alone: the sculpt, locks and eye meshes sit within a centimetre of its
    # surface, so leaving them in the scene would shadow everything black.
    import numpy as np
    ao_img = image(f'{ID}_ao', True)
    ao_node = nt.nodes.new('ShaderNodeTexImage')
    ao_node.image = ao_img
    nt.nodes.active = ao_node
    hidden = {o.name: o.hide_render for o in bpy.data.objects if o.type == 'MESH'}
    for o in bpy.data.objects:
        if o.type == 'MESH' and o is not lo:
            o.hide_render = True
    # Accent faces bake into a throwaway image through a second material, so their part of the
    # AO map keeps its white fill and they are not darkened at all.
    ao_img.generated_color = (1, 1, 1, 1)
    junk = bpy.data.images.new('ao_junk', 64, 64)
    amat = bpy.data.materials.new('accent_ao')
    amat.use_nodes = True
    jn = amat.node_tree.nodes.new('ShaderNodeTexImage')
    jn.image = junk
    amat.node_tree.nodes.active = jn
    lo.data.materials.append(amat)
    acc = [0] * len(lo.data.polygons)
    lo.data.attributes['accent'].data.foreach_get('value', acc)
    lo.data.polygons.foreach_set('material_index', acc)
    if scene.world is None:
        scene.world = bpy.data.worlds.new('bake')
    scene.world.light_settings.distance = AO_DISTANCE
    bake.use_selected_to_active = False
    scene.cycles.samples = 96
    only(lo)
    bpy.ops.object.bake(type='AO')
    scene.cycles.samples = 4
    bake.use_selected_to_active = True
    for name, was in hidden.items():
        bpy.data.objects[name].hide_render = was
    lo.data.polygons.foreach_set('material_index', [0] * len(lo.data.polygons))
    lo.data.materials.pop(index=1)
    c = np.empty(TEX * TEX * 4, dtype=np.float32)
    a = np.empty(TEX * TEX * 4, dtype=np.float32)
    col_img.pixels.foreach_get(c)
    ao_img.pixels.foreach_get(a)
    c = c.reshape(-1, 4)
    shade = 1.0 - AO_STRENGTH * (1.0 - a.reshape(-1, 4)[:, :1])
    # The colour map is sRGB-encoded: darken in linear light, or the shadow comes out about
    # twice as strong as asked for (the first try greyed the whole body).
    rgb = c[:, :3]
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4) * shade
    c[:, :3] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(np.maximum(lin, 0), 1 / 2.4) - 0.055)
    col_img.pixels.foreach_set(c.ravel())
    nt.nodes.remove(ao_node)
    print('[bake] ao', AO_STRENGTH, 'mean shade', round(float(shade.mean()), 3))
bake_into(nrm_node, 'NORMAL', normal_space='TANGENT')
# Glow: only sources that carry a Glow colour layer emit; the rest bake black.
has_glow = any('Glow' in o.data.color_attributes for o in (hi, *extras))
if has_glow:
    bake_into(glow_node, 'EMIT')
    nt.links.new(glow_node.outputs['Color'], bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = 1.0
for img in (col_img, nrm_img) + ((glow_img,) if has_glow else ()):
    img.filepath_raw = os.path.join(ROOT, 'assets', 'creatures', f'{img.name}.png')
    img.file_format = 'PNG'
    img.save()
print('[bake] textures baked')

# --- 3. skin -------------------------------------------------------------------------------------
# Copy weights from the game's skinned body (same bind pose), then bind to the same armature.
for g in src.vertex_groups:
    lo.vertex_groups.new(name=g.name)
dt = lo.modifiers.new('weights', 'DATA_TRANSFER')
dt.object = src
dt.use_vert_data = True
dt.data_types_verts = {'VGROUP_WEIGHTS'}
dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'
dt.layers_vgroup_select_dst = 'NAME'
only(lo)
bpy.ops.object.modifier_apply(modifier='weights')
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
lo.parent = arm
lo.matrix_parent_inverse = arm.matrix_world.inverted()
am = lo.modifiers.new('armature', 'ARMATURE')
am.object = arm

# --- export --------------------------------------------------------------------------------------
only(arm, lo, active=lo)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_skins=True, export_animations=False,
                          export_yup=True, export_image_format='AUTO')
print('[bake] exported', OUT, os.path.getsize(OUT), 'bytes')

# --- review renders of the baked game mesh -------------------------------------------------------
for o in ob:
    if o.type == 'MESH':
        o.hide_render = o not in (lo,) and not o.name.startswith('eyeRef')
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE'
cam = ob['cam']
for view in ('face', 'three', 'side', 'back'):
    pass
# Reuse refine.py's camera placements: they were the last four renders; re-derive them simply.
lo_pts = [lo.matrix_world @ v.co for v in lo.data.vertices]
lo_min = Vector([min(p[i] for p in lo_pts) for i in range(3)])
lo_max = Vector([max(p[i] for p in lo_pts) for i in range(3)])
centre, size = (lo_min + lo_max) / 2, (lo_max - lo_min).length
FWD, UP, SIDE = Vector((0, -1, 0)), Vector((0, 0, 1)), Vector((1, 0, 0))
head = Vector((0, lo_min.y + size * 0.12, lo_min.z + (lo_max.z - lo_min.z) * 0.62))
def shoot(name, eye, target, lens=50):
    cam.location = eye
    cam.data.lens = lens
    cam.rotation_euler = (target - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(REVIEW, f'{ID}-blender-{name}.png')
    bpy.ops.render.render(write_still=True)
shoot('face', head + FWD * size * 0.55 + UP * size * 0.05 + SIDE * size * 0.08, head, 60)
shoot('three', centre + FWD * size * 0.95 + SIDE * size * 0.75 + UP * size * 0.35, centre, 50)
shoot('side', centre + SIDE * size * 1.45, centre, 50)
shoot('back', centre - FWD * size * 0.9 + SIDE * size * 0.6 + UP * size * 0.6, centre, 50)
print('[bake] done')
