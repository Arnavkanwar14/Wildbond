"""Paint 2.1 output (textured.obj + textured.jpg / _metallic.jpg / _roughness.jpg) -> one GLB with PBR maps.
blender -b -P meshforge/obj_pbr_to_glb.py -- <textured.obj> <out.glb>"""
import sys
from pathlib import Path

import bpy

src, out = (Path(p).resolve() for p in sys.argv[sys.argv.index("--") + 1:][:2])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=str(src))
obj = [o for o in bpy.context.scene.objects if o.type == "MESH"][0]
mat = bpy.data.materials.new("pbr")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
for suffix, socket, colour in (("", "Base Color", True), ("_metallic", "Metallic", False),
                               ("_roughness", "Roughness", False)):
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(str(src.with_name(f"{src.stem}{suffix}.jpg")))
    if not colour:
        node.image.colorspace_settings.name = "Non-Color"
    # the maps are greyscale; the glTF exporter packs roughness (G) and metallic (B) into one image
    nt.links.new(node.outputs["Color"], bsdf.inputs[socket])
obj.data.materials.clear()
obj.data.materials.append(mat)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB")
print("GLB", out)
