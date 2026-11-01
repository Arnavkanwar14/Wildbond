"""Hunyuan3D-Paint 2.1 (PBR: albedo + metallic + roughness) squeezed onto 8 GB: peak ~4.6 GB, ~3.5 min.
Usage: python meshforge/paint21.py <mesh.glb> <image> <out_dir> [--views 6] [--res 512] [--faces 100000]
Run as its own process by core.texture_mesh (its "utils" package would clash with Hunyuan 2.1 shape code, and the
process exit frees all its memory). Changes vs the stock pipeline: models load to RAM; the 3.9 GB UNet streams to the
GPU layer by layer; VAE/encoders use model offload; DINOv2-giant visits the GPU only for its forward pass; our
spandrel Real-ESRGAN replaces realesrgan/basicsr; bpy (only used for OBJ->GLB) is stubbed. It writes textured.obj +
PBR maps; meshforge/obj_pbr_to_glb.py turns them into a GLB."""
import argparse
import gc
import os
import sys
import time
import types
from pathlib import Path

import torch
import trimesh
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from meshforge import core

ap = argparse.ArgumentParser()
ap.add_argument("mesh")
ap.add_argument("image")
ap.add_argument("out")
ap.add_argument("--views", type=int, default=6)
ap.add_argument("--res", type=int, default=512)
ap.add_argument("--faces", type=int, default=100000)
a = ap.parse_args()
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
t0 = time.time()

mesh = trimesh.load(a.mesh, force="mesh")
sys.path.insert(0, str(core.HUNYUAN_DIR))
from hy3dgen.shapegen import FaceReducer

FaceReducer()(mesh, max_facenum=a.faces).export(str(out / "white.obj"))
core.cut_out(Image.open(a.image)).save(out / "input.png")

P21 = ROOT / "third_party" / "Hunyuan3D-2.1"
sys.modules["bpy"] = types.ModuleType("bpy")
sys.path.insert(0, str(P21 / "hy3dpaint"))
os.chdir(P21)  # its config paths are relative to the repo root
import textureGenPipeline as tg
from utils import multiview_utils

tg.imageSuperNet = lambda config: core._upscaler()
_mv_init = multiview_utils.multiviewDiffusionNet.__init__


def mv_init(self, config):
    config.device = "cpu"  # build everything in RAM...
    _mv_init(self, config)
    self.device = "cuda"
    # VAE and encoders: diffusers model offload (one on the GPU at a time). Its images go to vae.device, which
    # reads "cpu" until the offload hook moves the VAE, so send them to the GPU
    self.pipeline.enable_model_cpu_offload()
    enc = self.pipeline.vae.encode
    self.pipeline.vae.encode = lambda x, *args, **kw: enc(x.to("cuda"), *args, **kw)
    # UNet: whole-model offload peaks at 7.6 GB (3.9 GB of weights + activations), too close to 8 GB, and
    # accelerate's per-layer offload breaks it (Hunyuan reads learned prompt tokens straight off the model). So
    # stream it by hand: small weights owned by container modules (those tokens) live on the GPU, and each layer
    # with weights visits the GPU only for its own forward pass
    from accelerate.hooks import remove_hook_from_module

    unet = self.pipeline.unet
    remove_hook_from_module(unet)
    hooks = getattr(self.pipeline, "_all_hooks", [])  # unlink it from the offload chain (it would .to("cpu") it all)
    self.pipeline._all_hooks = [h for h in hooks if h.model is not unet]
    for h in self.pipeline._all_hooks:
        if getattr(h.hook, "prev_module_hook", None) is not None and h.hook.prev_module_hook.model is unet:
            h.hook.prev_module_hook = None
    layers = []
    for m in unet.modules():
        if any(True for _ in m.children()):
            for n, t in list(m.named_parameters(recurse=False)) + list(m.named_buffers(recurse=False)):
                t.data = t.data.to("cuda")
        elif any(True for _ in m.parameters(recurse=False)):
            layers.append(m)
    core.stream_to_gpu(layers, move_inputs=True)
    self.pipeline.vae.enable_slicing()  # decode the views one at a time
    if hasattr(self, "dino_v2"):
        # DINOv2-giant (1.1B) isn't in the offload chain: on the GPU only for its own forward
        core.stream_to_gpu([self.dino_v2])
    sizes = {n: m for n, m in self.pipeline.components.items() if isinstance(m, torch.nn.Module)}
    sizes["dino_v2"] = getattr(self, "dino_v2", None)
    print("PAINT models in RAM: " + ", ".join(
        f"{n} {sum(t.numel() * t.element_size() for t in m.parameters()) / 1e9:.2f} GB {next(m.parameters()).dtype}"
        for n, m in sizes.items() if isinstance(m, torch.nn.Module)), file=sys.stderr, flush=True)


multiview_utils.multiviewDiffusionNet.__init__ = mv_init
_mv_call = multiview_utils.multiviewDiffusionNet.__call__


class _Seeded:
    """Paint 2.1 hard-codes seed 0 for its view diffusion; MESHFORGE_PAINT_SEED swaps the generator so a creature
    whose paint came out blotchy (Lunavore's camo specks, 2026-10-30) can be repainted on the same shape."""

    def __init__(self, pipe, seed):
        self._pipe, self._seed = pipe, seed

    def __getattr__(self, name):
        return getattr(self._pipe, name)

    def __call__(self, *args, **kw):
        kw["generator"] = torch.Generator(device=self._pipe.device).manual_seed(self._seed)
        return self._pipe(*args, **kw)


def mv_call(self, *args, **kw):
    seed = int(os.environ.get("MESHFORGE_PAINT_SEED", 0))
    if seed:
        self.pipeline = _Seeded(self.pipeline, seed)
    out = _mv_call(self, *args, **kw)
    # it runs once; upscaling and baking come after and add ~7 GB of RAM, so drop the ~11 GB of diffusion models
    # first (with them kept, the process peaked at 24.5 GB committed on a 16 GB machine)
    del self.pipeline
    self.__dict__.pop("dino_v2", None)
    gc.collect()
    torch.cuda.empty_cache()
    return out


multiview_utils.multiviewDiffusionNet.__call__ = mv_call

cfg = tg.Hunyuan3DPaintConfig(max_num_view=a.views, resolution=a.res)
cfg.dino_ckpt_path = str(ROOT / "models" / "dinov2-giant")
load = torch.load  # memory-map the .bin weights so they aren't also copied into RAM while loading (-1.7 GB)
torch.load = lambda *args, **kw: load(*args, **{**kw, "mmap": True})
try:
    paint = tg.Hunyuan3DPaintPipeline(cfg)
finally:
    torch.load = load
# keep what each camera painted (Arnav, 2026-10-30: "are diff view angles ok itself that we are feeding"): every
# view but the concept's own is the AI's guess, so a sheet of them shows which angle smeared the face. Saved next to
# the paint folder, which the Kaggle runs delete
bake = paint.view_processor.bake_from_multiview


def bake_and_keep(views, elevs, azims, *rest, **kw):
    sheet = out.parent / ("paint_views.png" if out.name == "paint21" else out.name + "_views.png")
    if not sheet.exists():
        from PIL import ImageDraw
        n, s = len(views), 384
        cols = min(n, 6)
        img = Image.new("RGB", (cols * s, -(-n // cols) * s), "white")
        for i, (v, e, z) in enumerate(zip(views, elevs, azims)):
            img.paste(v.convert("RGB").resize((s, s)), (i % cols * s, i // cols * s))
            ImageDraw.Draw(img).text((i % cols * s + 6, i // cols * s + 6), f"azim {z} elev {e}", fill="black")
        img.save(sheet)
    return bake(views, elevs, azims, *rest, **kw)


paint.view_processor.bake_from_multiview = bake_and_keep
obj = paint(mesh_path=str(out / "white.obj"), image_path=str(out / "input.png"),
            output_mesh_path=str(out / "textured.obj"), use_remesh=False, save_glb=False)
# Paint 2.1's maps come out at roughness ~0.2 and a little metallic, which renders creatures as glossy plastic
# (Arnav, 2026-10-29: "white areas look glassy"): lift roughness to 0.55-0.95 and drop metallic, as game_asset does
import numpy as np

for suffix, remap in (("_roughness", lambda r: 0.55 + 0.4 * r), ("_metallic", lambda m: m * 0)):
    p = out / f"textured{suffix}.jpg"
    if p.exists():
        m = np.asarray(Image.open(p).convert("L"), np.float32) / 255
        Image.fromarray((remap(m) * 255).clip(0, 255).astype(np.uint8)).save(p, quality=95)
print({"ok": True, "obj": obj, "files": sorted(p.name for p in out.iterdir()),
       "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2), "seconds": round(time.time() - t0, 1)})
