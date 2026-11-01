"""Generate candidate test images (SDXL-Turbo) for engine-vs-Meshy comparisons.
Usage: python bench/make_test_images.py <out_dir> "<prompt>" [n]"""
import sys
from pathlib import Path

import torch
from diffusers import StableDiffusionXLPipeline
from PIL import Image

out, prompt = Path(sys.argv[1]), sys.argv[2]
n = int(sys.argv[3]) if len(sys.argv) > 3 else 4
out.mkdir(parents=True, exist_ok=True)
pipe = StableDiffusionXLPipeline.from_pretrained("stabilityai/sdxl-turbo", torch_dtype=torch.float16, variant="fp16").to("cuda")
imgs = []
for seed in range(n):
    img = pipe(prompt, num_inference_steps=2, guidance_scale=0.0, width=512, height=512,
               generator=torch.Generator("cuda").manual_seed(seed)).images[0]
    img.save(out / f"seed{seed}.png")
    imgs.append(img)
grid = Image.new("RGB", (512 * n, 512), "white")
for i, im in enumerate(imgs):
    grid.paste(im, (512 * i, 0))
grid.save(out / "grid.png")
print("saved", out)
