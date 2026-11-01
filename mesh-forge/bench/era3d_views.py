"""Era3D multi-view experiment: a 3D-aware view generator (6 views at eye level, 512 px), as an alternative to
MV-Adapter. Writes view_{0,45,90,180,270,315}.png + views_grid.png to out_dir, so bench/multiview_test.py can then
build the Hunyuan3D-2mv shape from them (it reuses views already in the folder).
Runs in Era3D's own venv (diffusers 0.26; torch comes from the main venv via a .pth file):
  third_party/Era3D/.venv/Scripts/python.exe bench/era3d_views.py <cut-out RGBA png> <out_dir> [--seed 600] [--crop 420]"""
import argparse
import os
import sys
import time
from pathlib import Path

import torch
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ERA3D = ROOT / "third_party" / "Era3D"
ap = argparse.ArgumentParser()
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--seed", type=int, default=600)
ap.add_argument("--crop", type=int, default=420, help="creature size inside the 512 px input (Era3D suggests 400-420)")
ap.add_argument("--steps", type=int, default=40)
ap.add_argument("--guidance", type=float, default=3.0)
a = ap.parse_args()
img = Image.open(a.image).convert("RGBA")
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()

sys.path.insert(0, str(ERA3D))
os.chdir(ERA3D)  # the fixed prompt embeddings are loaded by relative path
# Era3D's non-xformers attention builds the full attention matrix (15 GB). No xformers wheel fits torch 2.11, so
# stand in a tiny "xformers" whose memory_efficient_attention is PyTorch's own SDPA (same maths, low memory).
import types

import diffusers.utils.import_utils as iu
import torch.nn.functional as F

xf = types.ModuleType("xformers")
xf.__version__ = "0.0.23"
xf.ops = types.ModuleType("xformers.ops")
# 4-D inputs, or SDPA falls back to the plain kernel that builds the full matrix again
xf.ops.memory_efficient_attention = lambda q, k, v, attn_bias=None, **kw: F.scaled_dot_product_attention(
    q[None], k[None], v[None], attn_mask=None if attn_bias is None else attn_bias[None])[0]
sys.modules["xformers"], sys.modules["xformers.ops"] = xf, xf.ops
iu._xformers_available = True
from einops import rearrange
from mvdiffusion.data.single_image_dataset import SingleImageDataset
from mvdiffusion.pipelines.pipeline_mvdiffusion_unclip import StableUnCLIPImg2ImgPipeline

batch = SingleImageDataset(root_dir="", num_views=6, img_wh=[512, 512], bg_color="white", crop_size=a.crop,
                           single_image=img, prompt_embeds_path="mvdiffusion/data/fixed_prompt_embeds_6view")[0]
pipe = StableUnCLIPImg2ImgPipeline.from_pretrained(str(ROOT / "models" / "era3d-512-6view"), torch_dtype=torch.float16)
pipe.unet.enable_xformers_memory_efficient_attention()
pipe.vae.enable_slicing()  # decode the 24 images one at a time (all at once runs out of 8 GB)
pipe.to("cuda")
pipe.set_progress_bar_config(disable=True)
# one batch: 6 normal maps + 6 colour views, all denoised together so they stay consistent
imgs_in = torch.cat([batch["imgs_in"][None]] * 2, dim=0)
imgs_in = rearrange(imgs_in, "B Nv C H W -> (B Nv) C H W")
prompt = torch.cat([batch["normal_prompt_embeddings"][None], batch["color_prompt_embeddings"][None]], dim=0)
prompt = rearrange(prompt, "B Nv N C -> (B Nv) N C")
with torch.autocast("cuda"):
    res = pipe(imgs_in, None, prompt_embeds=prompt, generator=torch.Generator("cuda").manual_seed(a.seed),
               guidance_scale=a.guidance, output_type="pt", num_images_per_prompt=1, num_inference_steps=a.steps,
               eta=1.0).images
colors = res[res.shape[0] // 2:]
# Era3D order: front, front_right, right, back, left, front_left
AZ = [0, 45, 90, 180, 270, 315]
grid = Image.new("RGB", (512 * 6, 512))
for i, az in enumerate(AZ):
    v = Image.fromarray(colors[i].mul(255).add(0.5).clamp(0, 255).permute(1, 2, 0).to("cpu", torch.uint8).numpy())
    v.save(out / f"view_{az}.png")
    grid.paste(v, (i * 512, 0))
grid.resize((256 * 6, 256)).save(out / "views_grid.png")
print({"ok": True, "views_seconds": round(time.time() - t0, 1),
       "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2)})
