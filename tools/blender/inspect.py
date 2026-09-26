# Imports a creature source .glb and prints what arrived: objects, vertex counts, bones, size.
#   blender -b --python tools/blender/inspect.py -- assets/creatures/zephling-source.glb
import sys, bpy
from mathutils import Vector
path = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=path)
for o in bpy.data.objects:
    line = f'{o.type:9} {o.name:24}'
    if o.type == 'MESH':
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        size = [round(max(p[i] for p in pts) - min(p[i] for p in pts), 3) for i in range(3)]
        line += f' verts {len(o.data.vertices):6} faces {len(o.data.polygons):6} groups {len(o.vertex_groups):3} size {size} colors {[a.name for a in o.data.color_attributes]}'
    if o.type == 'ARMATURE':
        line += f' bones {len(o.data.bones)}: ' + ' '.join(b.name for b in o.data.bones)
    print(line)
