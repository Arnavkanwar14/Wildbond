# Texture in/out for face_clean.py (Blender's Python has no scipy, so the image work runs outside it).
#   blender -b -P tools/kaggle/blender_tex_io.py -- dump mesh.glb out_prefix   -> _pos.npy (texel world pos), _col.npy
#   blender -b -P tools/kaggle/blender_tex_io.py -- ao mesh.glb out_prefix   -> _ao.npy (baked ambient occlusion)
#   blender -b -P tools/kaggle/blender_tex_io.py -- apply mesh.glb col.npy out.glb [mr.npy]  (mr: G roughness, B metallic)
import sys

import bpy
import numpy as np

mode, src, *rest = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
tgt = next(o for o in bpy.context.scene.objects if o.type == "MESH")
mat = tgt.active_material
bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
base = next(l.from_node.image for l in bsdf.inputs["Base Color"].links if l.from_node.type == "TEX_IMAGE")
w, h = base.size

if mode in ("dump", "ao"):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 1 if mode == "dump" else 32
    sc.render.bake.margin = 8
    pm = bpy.data.materials.new("pos")  # world position of every texel (as blender_eye_paint.py)
    pm.use_nodes = True
    nt = pm.node_tree
    nt.nodes.remove(nt.nodes["Principled BSDF"])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(nt.nodes.new("ShaderNodeNewGeometry").outputs["Position"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], nt.nodes["Material Output"].inputs["Surface"])
    img = bpy.data.images.new("pos", w, h, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.generated_color = (0, 0, 0, 0)
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = img
    nt.nodes.active = node
    tgt.data.materials[0] = pm
    bpy.ops.object.select_all(action="DESELECT")
    tgt.select_set(True)
    bpy.context.view_layer.objects.active = tgt
    bpy.ops.object.bake(type="EMIT" if mode == "dump" else "AO")
    if mode == "ao":
        ao = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(ao)
        np.save(rest[0] + "_ao.npy", ao.reshape(h, w, 4)[..., 0])
        print("TEXIO", mode, w, h)
        sys.exit(0)
    pos = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(pos)
    col = np.empty(w * h * 4, np.float32)
    base.pixels.foreach_get(col)
    np.save(rest[0] + "_pos.npy", pos.reshape(h, w, 4))
    np.save(rest[0] + "_col.npy", col.reshape(h, w, 4))
else:
    col, out, *mr = rest
    base.pixels.foreach_set(np.load(col).ravel())
    base.update()
    base.pack()
    if mr:  # a metallic-roughness texture (glTF layout), so metal plates and matte fur can differ
        nt = mat.node_tree
        im = bpy.data.images.new("mr", w, h)
        im.colorspace_settings.name = "Non-Color"
        im.pixels.foreach_set(np.load(mr[0]).ravel())
        im.pack()
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = im
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        for k in ("Roughness", "Metallic"):
            for l in list(bsdf.inputs[k].links):
                nt.links.remove(l)
        nt.links.new(tn.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    bpy.ops.object.select_all(action="DESELECT")
    tgt.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)
print("TEXIO", mode, w, h)
