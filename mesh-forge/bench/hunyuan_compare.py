"""Hunyuan3D-2 shape-only quality experiments (no texture: the paint stage needs a CUDA compiler).
Usage: python bench/hunyuan_compare.py <image> <out_dir> [--steps 30] [--octree 380] [--guidance 5.0] [--seed 0] [--cond 518]"""
import argparse
import sys
import time
from pathlib import Path

import torch
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from meshforge import core

ap = argparse.ArgumentParser()
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--steps", type=int, default=30)
ap.add_argument("--octree", type=int, default=380)
ap.add_argument("--guidance", type=float, default=5.0)
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--chunks", type=int, default=8000, help="points per decoding batch (lower = less VRAM)")
ap.add_argument("--cond", type=int, default=518, help="DINOv2 input size (trained at 518; multiples of 14)")
a = ap.parse_args()

out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()
img = core.cut_out(Image.open(a.image))
img.save(out / "input_rgba.png")

pipe = core.load_hunyuan()
if a.cond != 518:
    # feed DINOv2 a bigger image: more patches for small details (out of training distribution, experiment)
    from torchvision import transforms
    enc = pipe.conditioner.main_image_encoder
    pipe.image_processor.size = a.cond
    enc.transform.transforms[0] = transforms.Resize(a.cond, transforms.InterpolationMode.BILINEAR, antialias=True)
    enc.transform.transforms[1] = transforms.CenterCrop(a.cond)
    enc.num_patches = (a.cond // 14) ** 2 + int(enc.use_cls_token)
from hy3dgen.shapegen import DegenerateFaceRemover, FloaterRemover

mesh = pipe(image=img, num_inference_steps=a.steps, octree_resolution=a.octree, guidance_scale=a.guidance,
            num_chunks=a.chunks, generator=torch.manual_seed(a.seed))[0]
mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
mesh.export(str(out / "mesh.glb"))
print({"ok": True, **vars(a), "faces": len(mesh.faces),
       "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2), "seconds": round(time.time() - t0, 1)})
