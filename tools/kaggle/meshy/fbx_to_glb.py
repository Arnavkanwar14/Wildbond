# Meshy FBX + its map PNGs -> one glb with a Principled material (the game bake reads the material's images).
#   blender -b -P tools/kaggle/meshy/fbx_to_glb.py -- model.fbx base.png normal.png rough.png metal.png out.glb
import sys

import bpy

fbx, base, nrm, rough, metal, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
ob = next(o for o in bpy.context.scene.objects if o.type == "MESH")
m = bpy.data.materials.new("meshy")
m.use_nodes = True
nt = m.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
outn = nt.nodes.new("ShaderNodeOutputMaterial")
nt.links.new(bsdf.outputs["BSDF"], outn.inputs["Surface"])


def tex(path, nonc):
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(path)
    if nonc:
        t.image.colorspace_settings.name = "Non-Color"
    return t


nt.links.new(tex(base, False).outputs["Color"], bsdf.inputs["Base Color"])
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(tex(nrm, True).outputs["Color"], nm.inputs["Color"])
nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
nt.links.new(tex(rough, True).outputs["Color"], bsdf.inputs["Roughness"])
nt.links.new(tex(metal, True).outputs["Color"], bsdf.inputs["Metallic"])
ob.data.materials.clear()
ob.data.materials.append(m)
bpy.ops.object.select_all(action="DESELECT")
ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("MESHY", len(ob.data.polygons), [round(x, 2) for x in ob.dimensions])
