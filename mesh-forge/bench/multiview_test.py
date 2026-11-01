"""Multi-view experiment: image -> MV-Adapter views (cached in out_dir) -> Hunyuan3D-2mv shape (no decimation).
Usage: python bench/multiview_test.py <image> <out_dir> [--left 90] [--front gen|orig] [--views-only] [--seed 0] [--use flbr]"""
import argparse
import sys
import time
from pathlib import Path

import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from meshforge import core

AZ = [0, 45, 90, 180, 270, 315]
ap = argparse.ArgumentParser()
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--left", type=int, default=90, help="azimuth whose view is Hunyuan's 'left' (creature faces image-left)")
ap.add_argument("--front", choices=["gen", "orig"], default="gen", help="front view: generated, or the original cut-out")
ap.add_argument("--views-only", action="store_true")
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--text", default="high quality")
ap.add_argument("--guidance", type=float, default=3.0)
ap.add_argument("--ref", type=float, default=1.0, help="reference_conditioning_scale")
ap.add_argument("--use", default="flbr", help="which views to feed 2mv: f=front l=left b=back r=right")
a = ap.parse_args()

out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()
cut = core.cut_out(Image.open(a.image))
if not (out / "view_0.png").exists():
    views = core.make_views(cut, seed=a.seed, text=a.text, guidance=a.guidance, ref_scale=a.ref)
    grid = Image.new("RGB", (768 * 6, 768))
    for az, v in zip(AZ, views):
        v.save(out / f"view_{az}.png")
        grid.paste(v, (AZ.index(az) * 768, 0))
    grid.resize((256 * 6, 256)).save(out / "views_grid.png")
    print({"views_seconds": round(time.time() - t0, 1), "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2)})
if a.views_only:
    sys.exit()

torch.cuda.reset_peak_memory_stats()
view = lambda az: core.cut_out(Image.open(out / f"view_{az}.png").convert("RGB"))
right = 270 if a.left == 90 else 90
images = {"front": cut if a.front == "orig" else view(0), "left": view(a.left), "back": view(180), "right": view(right)}
images = {k: v for k, v in images.items() if k[0] in a.use}
tag = f"mv_{a.front}_l{a.left}_{a.use}"
pipe = core.load_hunyuan(mv=True)
from hy3dgen.shapegen import DegenerateFaceRemover, FloaterRemover

mesh = pipe(image=images, num_inference_steps=30, octree_resolution=380, num_chunks=8000,
            generator=torch.manual_seed(a.seed))[0]
mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
mesh.export(str(out / f"{tag}.glb"))
print({"ok": True, "mesh": tag, "faces": len(mesh.faces),
       "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2), "seconds": round(time.time() - t0, 1)})
