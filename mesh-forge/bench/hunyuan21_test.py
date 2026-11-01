"""Hunyuan3D-2.1 shape experiment on 8 GB: loads on CPU, then model CPU offload (conditioner -> DiT -> VAE, one on the GPU at a time).
Usage: python bench/hunyuan21_test.py <image> <out_dir> [--steps 50] [--octree 384] [--guidance 5.0] [--seed 0] [--chunks 8000]"""
import argparse
import sys
import time
from pathlib import Path

import torch
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "third_party" / "Hunyuan3D-2.1" / "hy3dshape"))
from meshforge import core

ap = argparse.ArgumentParser()
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--steps", type=int, default=50)
ap.add_argument("--octree", type=int, default=384)
ap.add_argument("--guidance", type=float, default=5.0)
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--chunks", type=int, default=8000)
a = ap.parse_args()

out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()
img = core.cut_out(Image.open(a.image))
img.save(out / "input_rgba.png")

from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline
from hy3dshape.postprocessors import DegenerateFaceRemover, FloaterRemover

pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained("tencent/Hunyuan3D-2.1", device="cpu", dtype=torch.float16)
# its enable_model_cpu_offload is broken (copied from diffusers, needs .components), so offload by hand:
# right before a part runs, it moves to the GPU and the other two go back to RAM
parts = [pipe.conditioner, pipe.model, pipe.vae]


def to_gpu(active, *_):
    for m in parts:
        if m is not active and next(m.parameters()).is_cuda:
            m.to("cpu")
            torch.cuda.empty_cache()
    if not next(active.parameters()).is_cuda:
        active.to("cuda")


for m in parts:
    m.register_forward_pre_hook(to_gpu)
pipe.device = torch.device("cuda")  # where the pipeline creates latents and noise
mesh = pipe(image=img, num_inference_steps=a.steps, octree_resolution=a.octree, guidance_scale=a.guidance,
            num_chunks=a.chunks, generator=torch.manual_seed(a.seed))[0]
mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
mesh.export(str(out / "mesh.glb"))
print({"ok": True, "model": "2.1", **vars(a), "faces": len(mesh.faces),
       "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2), "seconds": round(time.time() - t0, 1)})
