# Join a head_attach.py result (body + head) into one mesh and close the neck cut, for the game export (Arnav,
# 2026-10-30, Salamagnus): its voxel remesh needs a closed surface, the open cut gave white speckles or shards.
#   blender -b -P tools/kaggle/blender_join_head.py -- attached.glb joined.glb
import sys, bpy
a = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=a[0])
ms = [o for o in bpy.context.scene.objects if o.type == "MESH"]
for o in ms: o.select_set(True)
bpy.context.view_layer.objects.active = ms[0]; bpy.ops.object.join()
o = bpy.context.view_layer.objects.active
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=max(o.dimensions) * 1e-5)
bpy.ops.mesh.select_all(action="DESELECT"); bpy.ops.mesh.select_non_manifold(extend=False, use_wire=False, use_boundary=True, use_multi_face=False, use_non_contiguous=False, use_verts=False)
bpy.ops.mesh.fill_holes(sides=0)
bpy.ops.object.mode_set(mode="OBJECT")
import bmesh; bm = bmesh.new(); bm.from_mesh(o.data); print("JOINED", len(ms), "boundary_left", sum(1 for e in bm.edges if e.is_boundary))
bpy.ops.export_scene.gltf(filepath=a[1], export_format="GLB")
