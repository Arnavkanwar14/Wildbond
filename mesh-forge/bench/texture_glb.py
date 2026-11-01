"""Texture an existing shape: python bench/texture_glb.py <mesh.glb> <image> <out.glb> [--faces 100000] [--no-delight] [--full] [--upscale] [--tex 2048]"""
import argparse
import sys
from pathlib import Path

import trimesh
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from meshforge import core

ap = argparse.ArgumentParser()
ap.add_argument("mesh")
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--faces", type=int, default=100000)
ap.add_argument("--no-delight", action="store_true")
ap.add_argument("--full", action="store_true", help="non-turbo paint model")
ap.add_argument("--upscale", action="store_true", help="Real-ESRGAN x4 on the paint views")
ap.add_argument("--tex", type=int, default=2048)
a = ap.parse_args()
mesh = trimesh.load(a.mesh, force="mesh")
sys.path.insert(0, str(core.HUNYUAN_DIR))
from hy3dgen.shapegen import FaceReducer

mesh = FaceReducer()(mesh, max_facenum=a.faces)  # paint works on a decimated mesh, like forge.py
core.texture_mesh(mesh, core.cut_out(Image.open(a.image)), a.out, delight=not a.no_delight, full=a.full,
                  upscale=a.upscale, tex_size=a.tex)
print({"ok": True, "out": a.out, "faces": len(mesh.faces)})
