"""Text/image -> 3D mesh pipeline (SDXL-Turbo + Hunyuan3D-2 or TripoSR). Only one model sits on the GPU at a time (8 GB VRAM)."""
import gc
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch
import trimesh
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
_tsr = None
_rembg_session = None


def log(*a):
    print(*a, file=sys.stderr, flush=True)  # stdout is reserved for the CLI's JSON line


def _free_gpu():
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def unload_models():
    global _tsr, _hunyuan
    _tsr = _hunyuan = None
    _free_gpu()


_hunyuan = None
_hunyuan_kind = None  # which Hunyuan variant _hunyuan holds: "2.1" or "mv"
HUNYUAN_DIR = ROOT / "third_party" / "Hunyuan3D-2"
HUNYUAN21_DIR = ROOT / "third_party" / "Hunyuan3D-2.1" / "hy3dshape"
MVADAPTER_DIR = ROOT / "third_party" / "MV-Adapter"


def stream_to_gpu(modules, move_inputs: bool = False):
    """Keep each module's weights in RAM and copy them to the GPU only for its own forward pass. The RAM copy is
    kept and reused: module.to("cpu") after every pass allocated a fresh copy each time, and over thousands of passes
    Python's memory grew to ~50 GB until Windows ran out of virtual memory. move_inputs: also move tensor args there."""
    for m in modules:
        pairs = [(t, t.data) for t in list(m.parameters()) + list(m.buffers())]

        def onload(m, args, pairs=pairs):
            for t, ram in pairs:
                t.data = ram.to(DEVICE, non_blocking=True)
            if move_inputs:
                return tuple(a.to(DEVICE) if torch.is_tensor(a) else a for a in args)

        def offload(m, args, out, pairs=pairs):
            for t, ram in pairs:
                t.data = ram  # drop the GPU copy, no new RAM allocation

        m.register_forward_pre_hook(onload)
        m.register_forward_hook(offload)


def _offload_by_hand(pipe):
    """Hunyuan3D-2.1's own enable_model_cpu_offload is broken (copied from diffusers, needs .components).
    Keep the parts in RAM; right before one runs it moves to the GPU and the others go back."""
    parts = [pipe.conditioner, pipe.model, pipe.vae]

    def to_gpu(active, *_):
        for m in parts:
            if m is not active and next(m.parameters()).is_cuda:
                m.to("cpu")
                torch.cuda.empty_cache()
        if not next(active.parameters()).is_cuda:
            active.to(DEVICE)

    # Each of the 48 MoE experts (~3.2 GB together) visits the GPU only for its own forward pass. Without this the
    # peak is ~6.9 GB, which plus the desktop's ~1 GB spills into system RAM (Windows sysmem fallback) instead of OOM.
    # The experts become a plain list so model.to() never carries them along; only the hooks below move them.
    experts = []
    for b in [b for b in pipe.model.modules() if type(b).__name__ == "MoEBlock"]:
        lst = list(b._modules.pop("experts"))
        b.__dict__["experts"] = lst
        experts += lst
    stream_to_gpu(experts)
    for m in parts:
        m.register_forward_pre_hook(to_gpu)
    pipe.device = torch.device(DEVICE)  # where the pipeline creates latents and noise
    pipe.offload_parts = parts


def load_hunyuan(mv: bool = False, shape: str = "2.1"):
    """Shape model: Hunyuan3D-2.1 for one image (shape="2.0": the older Hunyuan3D-2, kept as a fallback),
    Hunyuan3D-2mv (2.0 family, no 2.1 multi-view exists) for front/left/back/right views.
    Weights must already be in ~/.cache/hy3dgen (see README); never auto-download."""
    global _hunyuan, _hunyuan_kind, _tsr, _rembg_session
    kind = "mv" if mv else shape
    if _hunyuan is None or _hunyuan_kind != kind:
        repo, sub, ext = {"mv": ("tencent/Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv", "safetensors"),
                          "2.0": ("tencent/Hunyuan3D-2", "hunyuan3d-dit-v2-0", "safetensors"),
                          "2.1": ("tencent/Hunyuan3D-2.1", "hunyuan3d-dit-v2-1", "ckpt")}[kind]
        # without local weights the loaders fall back to snapshot_download, which pulls every duplicate format
        weights = Path.home() / f".cache/hy3dgen/{repo}/{sub}/model.fp16.{ext}"
        if not weights.exists():
            raise FileNotFoundError(f"{weights} missing; see README 'Hunyuan3D setup'")
        sys.path.insert(0, str(HUNYUAN_DIR))  # hy3dgen: post-processing, and the 2mv pipeline
        # rembg's onnxruntime session holds ~12 GB of commit: kept, loading 2mv on top hit 99% (paging)
        _tsr = _hunyuan = _rembg_session = None
        _free_gpu()
        log(f"loading {repo}...")
        if kind != "2.1":  # 2.0-family models fit on the GPU whole
            from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

            # the stock loader builds every module in fp32 in RAM and then casts: freed, that heap stayed committed
            # (+7.8 GB for the rest of the run, which tipped Paint 2.1 to 99%). Build in fp16 straight on the GPU
            torch.set_default_dtype(torch.float16)
            try:
                with torch.device(DEVICE):
                    _hunyuan = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(repo, subfolder=sub, device=DEVICE,
                                                                                 dtype=torch.float16)
            finally:
                torch.set_default_dtype(torch.float32)
            # hierarchical volume decoding: a coarse grid, then only cells near the surface. Same mesh (distance =
            # resampling noise on the fox), decode 105 s -> 9 s. Needs our one-line fix in volume_decoders.py (int grid
            # indices times an int-cast spacing put every point at one corner); without it, keep the dense decoder
            import inspect

            from hy3dgen.shapegen.models.autoencoders import volume_decoders

            if "mesh-forge patch" in inspect.getsource(volume_decoders.HierarchicalVolumeDecoding):
                _hunyuan.vae.enable_flashvdm_decoder(True, adaptive_kv_selection=False, mc_algo="mc")
            else:
                log("volume_decoders.py lacks the mesh-forge patch (README): slow dense shape decoding")
        else:
            sys.path.insert(0, str(HUNYUAN21_DIR))
            from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline

            # 3.3B parameters: build in RAM, then offload by hand (all on the GPU would need ~10 GB).
            # The stock loader reads the 7.4 GB checkpoint into RAM and builds the model in fp32 (13 GB) before
            # casting, ~45 GB of commit with the copies: memory-map the file and build in fp16 instead.
            load = torch.load
            torch.load = lambda *a, **k: load(*a, **{**k, "mmap": True})
            torch.set_default_dtype(torch.float16)
            try:
                _hunyuan = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(repo, device="cpu", dtype=torch.float16)
            finally:
                torch.load = load
                torch.set_default_dtype(torch.float32)
            _offload_by_hand(_hunyuan)
        _hunyuan_kind = kind
    return _hunyuan


ERA3D_PY = ROOT / "third_party" / "Era3D" / ".venv" / "Scripts" / "python.exe"
PARTS_PY = ROOT / "third_party" / "Hunyuan3D-Part" / ".venv" / "Scripts" / "python.exe"
PUP_PY = ROOT / "third_party" / "Puppeteer" / ".venv" / "Scripts" / "python.exe"


def make_views_era3d(img: Image.Image, out_dir: Path, seed: int = 600) -> dict:
    """Era3D: RGBA cut-out -> {azimuth: 512 px view} at 0/45/90/180/270/315, eye level. 3D-aware, so wings and tails
    stay attached between views (MV-Adapter's didn't); ~80 s, 5.7 GB. Runs bench/era3d_views.py in Era3D's own venv
    (it needs diffusers 0.26), which writes view_{az}.png into out_dir."""
    import subprocess

    global _rembg_session
    _rembg_session = None  # ~12 GB of commit the Era3D process needs
    _free_gpu()
    out_dir = Path(out_dir)
    img.save(out_dir / "era3d_input.png")
    r = subprocess.run([str(ERA3D_PY), str(ROOT / "bench" / "era3d_views.py"), str(out_dir / "era3d_input.png"),
                        str(out_dir), "--seed", str(seed)], capture_output=True, text=True, encoding="utf-8",
                       errors="replace")
    if r.returncode:
        raise RuntimeError("Era3D failed: " + r.stderr.strip().splitlines()[-1])
    return {az: Image.open(out_dir / f"view_{az}.png").convert("RGB") for az in (0, 45, 90, 180, 270, 315)}


def make_views(img: Image.Image, seed: int = 0, steps: int = 50, text: str = "high quality", guidance: float = 3.0,
               ref_scale: float = 1.0) -> list:
    """MV-Adapter (SDXL): RGBA cut-out -> 6 orthographic 768 px views at azimuth 0/45/90/180/270/315.
    The stock script keeps everything on the GPU (~14 GB); sequential CPU offload makes it fit 8 GB."""
    import types

    from diffusers import AutoencoderKL
    from transformers import CLIPTextModel, CLIPTextModelWithProjection, CLIPTokenizer

    # mvadapter.utils imports nvdiffrast + its texture tools; we only need the camera helpers
    for m in ("nvdiffrast", "nvdiffrast.torch"):
        sys.modules.setdefault(m, types.ModuleType(m))
    mesh_utils = types.ModuleType("mvadapter.utils.mesh_utils")
    mesh_utils.__path__ = [str(MVADAPTER_DIR / "mvadapter/utils/mesh_utils")]
    mesh_utils = sys.modules.setdefault("mvadapter.utils.mesh_utils", mesh_utils)
    sys.path.insert(0, str(MVADAPTER_DIR))
    from mvadapter.pipelines.pipeline_mvadapter_i2mv_sdxl import MVAdapterI2MVSDXLPipeline
    from mvadapter.schedulers.scheduling_shift_snr import ShiftSNRScheduler
    from mvadapter.utils.mesh_utils.camera import get_orthogonal_camera

    mesh_utils.get_orthogonal_camera = get_orthogonal_camera  # the stock script imports it from the package
    from scripts.inference_i2mv_sdxl import run_pipeline

    unload_models()
    log("loading MV-Adapter (SDXL)...")
    f16 = dict(torch_dtype=torch.float16)
    turbo = "stabilityai/sdxl-turbo"  # same text encoders as SDXL base, already downloaded
    pipe = MVAdapterI2MVSDXLPipeline.from_pretrained(
        "stabilityai/stable-diffusion-xl-base-1.0", variant="fp16", **f16,
        vae=AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", **f16),
        text_encoder=CLIPTextModel.from_pretrained(turbo, subfolder="text_encoder", variant="fp16", **f16),
        text_encoder_2=CLIPTextModelWithProjection.from_pretrained(turbo, subfolder="text_encoder_2", variant="fp16", **f16),
        tokenizer=CLIPTokenizer.from_pretrained(turbo, subfolder="tokenizer"),
        tokenizer_2=CLIPTokenizer.from_pretrained(turbo, subfolder="tokenizer_2"),
    )
    pipe.scheduler = ShiftSNRScheduler.from_scheduler(pipe.scheduler, shift_mode="interpolated", shift_scale=8.0)
    pipe.init_custom_adapter(num_views=6)
    pipe.load_custom_adapter("huanngzh/mv-adapter", weight_name="mvadapter_i2mv_sdxl.safetensors")
    pipe.to(dtype=torch.float16)
    pipe.cond_encoder.to(DEVICE, torch.float16)  # small, and not managed by the offload hooks
    # whole-model offload OOMs (UNet weights 5 GB + 12 views of multi-view attention); stream layers instead
    pipe.enable_sequential_cpu_offload()
    pipe.enable_vae_slicing()
    # accelerate's offload hooks rebuild dict kwargs, so MV-Adapter's reference pass would fill a copy of its
    # cache dict and leave the original empty; never copy those kwargs
    import accelerate.hooks as hooks

    send = hooks.send_to_device
    keep = ["cross_attention_kwargs", "cache_hidden_states"]
    hooks.send_to_device = lambda t, d, non_blocking=False, skip_keys=None: send(
        t, d, non_blocking, ([skip_keys] if isinstance(skip_keys, str) else list(skip_keys or [])) + keep)
    try:
        views, _ = run_pipeline(pipe, num_views=6, text=text, image=img, height=768, width=768,
                                num_inference_steps=steps, guidance_scale=guidance, seed=seed, device=DEVICE,
                                reference_conditioning_scale=ref_scale)
    finally:
        hooks.send_to_device = send
    del pipe
    _free_gpu()
    return views


def _new_cut_session():
    """BiRefNet (MIT) via rembg: u2net dropped the fox's wing membranes and tail; BiRefNet keeps them. onnxruntime is
    CPU-only here (~10 s/image); its memory arena would hold ~20 GB of commit, so it's off."""
    import onnxruntime as ort
    import rembg

    opts = ort.SessionOptions()
    opts.enable_cpu_mem_arena = False
    return rembg.new_session("birefnet-general", sess_opts=opts)


def _birefnet_gpu():
    """The same BiRefNet weights in torch fp16 on the GPU (models/birefnet, from ZhengPeng7/BiRefNet). Returns
    img -> L alpha mask, with rembg's exact pre/post-processing (1024 px LANCZOS, ImageNet normalise, sigmoid,
    min-max). Its code imports kornia only for a training loss: stubbed so that isn't a dependency."""
    import types

    from transformers import AutoModelForImageSegmentation

    if "kornia" not in sys.modules:
        k, f = types.ModuleType("kornia"), types.ModuleType("kornia.filters")
        k.filters, f.laplacian = f, None
        sys.modules.update({"kornia": k, "kornia.filters": f})
    model = AutoModelForImageSegmentation.from_pretrained(
        str(ROOT / "models" / "birefnet"), trust_remote_code=True)
    model = model.half().cuda().eval()
    mean, std = np.array([0.485, 0.456, 0.406]), np.array([0.229, 0.224, 0.225])

    def run(img: Image.Image) -> Image.Image:
        x = np.array(img.convert("RGB").resize((1024, 1024), Image.LANCZOS), dtype=np.float32)
        x = (x / max(x.max(), 1e-6) - mean) / std
        with torch.no_grad():
            t = torch.from_numpy(x.transpose(2, 0, 1)[None].astype(np.float32)).half().cuda()
            p = model(t)[-1].sigmoid()[0, 0].float().cpu().numpy()
        p = (p - p.min()) / max(p.max() - p.min(), 1e-6)
        return Image.fromarray((p * 255).astype(np.uint8)).resize(img.size, Image.LANCZOS)

    return run


def cut_out(img: Image.Image) -> Image.Image:
    """RGBA cut-out of the main object (Hunyuan wants transparency, not TripoSR's grey background)."""
    global _rembg_session
    if img.mode == "RGBA" and np.array(img)[:, :, 3].min() < 255:
        return img
    import rembg

    if _rembg_session is None:  # GPU: same masks (mean diff < 1/255 on the fox views and dragon), 0.3 s vs ~11 s
        gpu = torch.cuda.is_available() and (ROOT / "models" / "birefnet" / "model.safetensors").exists()
        _rembg_session = _birefnet_gpu() if gpu else _new_cut_session()
    if callable(_rembg_session):
        out = img.convert("RGB")
        out.putalpha(_rembg_session(img))
        return out
    return rembg.remove(img.convert("RGB"), session=_rembg_session)


def image_to_mesh_hunyuan(img, out_glb, max_faces: int = 100000, steps: int = None, seed: int = 0,
                          shape: str = "2.1", octree: int | None = None):
    """img: one RGBA image (Hunyuan3D-2.1, or 2.0 with shape="2.0"; 50 steps), or a
    {"front"/"left"/"back"/"right": RGBA image} dict (Hunyuan3D-2mv, 30 steps)."""
    mv = isinstance(img, dict)
    pipe = load_hunyuan(mv=mv, shape=shape)  # first: it puts hy3dgen on sys.path

    def run():
        return pipe(image=img, num_inference_steps=steps or (30 if mv else 50), octree_resolution=octree or (380 if mv else 384),
                    num_chunks=8000, generator=torch.manual_seed(seed))[0]

    try:
        mesh = run()
    except torch.OutOfMemoryError:
        # 2.1 peaks at ~6.9 of 8 GB, so another app grabbing VRAM (a 3D viewer, a game) can tip it over: retry once
        log("out of GPU memory, clearing and retrying once...")
        for m in getattr(pipe, "offload_parts", []):
            m.to("cpu")
        _free_gpu()
        mesh = run()
    mesh = clean_shape(mesh, max_faces)
    mesh.export(str(out_glb))
    return mesh


def clean_shape(mesh, max_faces: int):
    """Hunyuan's raw marching-cubes mesh -> no floaters or degenerate faces, max_faces faces, one main piece."""
    from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer, FloaterRemover

    mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
    mesh = FaceReducer()(mesh, max_facenum=max_faces)
    # FloaterRemover keeps big detached chunks (the fox's tail fin floated off the tail): keep pieces >= 10% of faces
    label = trimesh.graph.connected_component_labels(mesh.face_adjacency, len(mesh.faces))
    sizes = np.bincount(label)
    if (sizes < 0.1 * len(mesh.faces)).any():
        log(f"dropping {int((sizes < 0.1 * len(mesh.faces)).sum())} loose piece(s)")
        mesh.update_faces(sizes[label] >= 0.1 * len(mesh.faces))
        mesh.remove_unreferenced_vertices()
    return mesh


def _upscaler():
    """Real-ESRGAN x4 (models/RealESRGAN_x4plus.pth, loaded with spandrel): sharpens the 512 px paint views."""
    from spandrel import ModelLoader

    net = ModelLoader().load_from_file(str(ROOT / "models" / "RealESRGAN_x4plus.pth")).model.to(DEVICE).half().eval()

    @torch.no_grad()
    def up(im: Image.Image) -> Image.Image:
        x = torch.from_numpy(np.asarray(im.convert("RGB"))).permute(2, 0, 1)[None].to(DEVICE).half() / 255
        y = net(x).clamp(0, 1)[0].permute(1, 2, 0).float().cpu().numpy()
        return Image.fromarray((y * 255).round().astype(np.uint8))

    return up


def _no_delight(im: Image.Image) -> Image.Image:
    """Stand-in for the delight model: same 512 px RGB-on-white output, lighting kept (for clean, evenly lit renders)."""
    im = im.resize((512, 512))
    if im.mode == "RGBA":
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    return im.convert("RGB")


def texture_mesh(mesh, img: Image.Image, out_glb, delight: bool = True, full: bool = False, upscale: bool = False,
                 tex_size: int = 2048):
    """Hunyuan3D-Paint: de-light the image, paint 6 views, bake a UV texture.
    full = the non-turbo paint model (slower, sharper); upscale = Real-ESRGAN x4 on the 512 px views before baking.
    Needs the compiled custom_rasterizer + mesh_processor extensions (see README)."""
    global _hunyuan, _tsr
    _hunyuan = _tsr = None  # shape model off the GPU first; paint models are offloaded to CPU between steps
    _free_gpu()
    sys.path.insert(0, str(HUNYUAN_DIR))
    from hy3dgen.texgen import Hunyuan3DPaintPipeline

    log("loading Hunyuan3D-Paint...")
    paint = Hunyuan3DPaintPipeline.from_pretrained(
        "tencent/Hunyuan3D-2", subfolder="hunyuan3d-paint-v2-0" if full else "hunyuan3d-paint-v2-0-turbo")
    paint.enable_model_cpu_offload()
    if tex_size != paint.config.texture_size:
        paint.config.texture_size = tex_size
        paint.render.set_default_texture_resolution(tex_size)
    if not delight:
        paint.models["delight_model"] = _no_delight
    if upscale:
        mv, up = paint.models["multiview_model"], _upscaler()
        paint.models["multiview_model"] = lambda *a: [up(v) for v in mv(*a)]
    log("painting texture...")
    textured = paint(mesh, image=img)
    del paint
    _free_gpu()
    # without metallicFactor glTF defaults to 1.0, so engines would render the creature as metal
    textured.visual.material.metallicFactor = 0.0
    textured.export(str(out_glb))
    return textured


def texture_mesh_pbr(src_glb, image_path, out_glb, work_dir) -> trimesh.Trimesh:
    """image_path: the RGBA cut-out (so the paint process doesn't run rembg again). Hunyuan3D-Paint 2.1: albedo + roughness + metallic maps (Paint 2.0 only gives colour). Runs meshforge/paint21.py
    as its own process (~3.5 min, peak ~4.6 GB), then Blender packs the OBJ + maps into out_glb."""
    import subprocess

    global _hunyuan, _tsr, _rembg_session
    # free the GPU for the paint process: shape model, and rembg's onnxruntime memory (torch can't release that)
    _hunyuan = _tsr = _rembg_session = None
    _free_gpu()
    work_dir = Path(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    log("painting PBR texture (Hunyuan3D-Paint 2.1)...")
    # MESHFORGE_PAINT_VIEWS=9 adds Paint 2.1's +-20 degree views, which reach under the body (6 leaves the belly to
    # inpainting smears); unset, runs stay as they were
    views = ["--views", os.environ["MESHFORGE_PAINT_VIEWS"]] if os.environ.get("MESHFORGE_PAINT_VIEWS") else []
    # MESHFORGE_PAINT_RES=768: crisper trim and no smeared blotches, but needs a 16 GB GPU (the laptop's 8 GB stalls)
    views += ["--res", os.environ["MESHFORGE_PAINT_RES"]] if os.environ.get("MESHFORGE_PAINT_RES") else []
    # MESHFORGE_MAX_FACES: paint21 cut every shape back to 100k, undoing the shape step's 250k (Zenithowl, 2026-10-30)
    views += ["--faces", os.environ["MESHFORGE_MAX_FACES"]] if os.environ.get("MESHFORGE_MAX_FACES") else []
    r = subprocess.run([sys.executable, str(Path(__file__).parent / "paint21.py"), str(src_glb), str(image_path),
                        str(work_dir), *views], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode or not (work_dir / "textured.obj").exists():
        raise RuntimeError("Paint 2.1 failed: " + (r.stderr.strip().splitlines() or ["?"])[-1])
    r = subprocess.run([BLENDER, "-b", "-P", str(Path(__file__).parent / "obj_pbr_to_glb.py"), "--",
                        str(work_dir / "textured.obj"), str(out_glb)], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env={**os.environ, "CUDA_VISIBLE_DEVICES": "-1"})
    if "GLB " not in r.stdout:
        raise RuntimeError("OBJ -> GLB failed: " + (r.stderr.strip().splitlines() or ["?"])[-1])
    return trimesh.load(str(out_glb), force="mesh")


BLENDER = os.environ.get("BLENDER", str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe"))


def find_head(src_glb, work_dir) -> dict | None:
    """Head centre + radius from P3-SAM part segmentation (own venv, ~2.5 min, peak ~6.9 GB). None if not set up."""
    import subprocess

    if not PARTS_PY.exists():
        log("P3-SAM not set up (see README), quads stay even")
        return None
    global _hunyuan, _tsr, _rembg_session
    _hunyuan = _tsr = _rembg_session = None  # it needs ~6.9 of the 8 GB
    _free_gpu()
    log("finding the head (P3-SAM part segmentation)...")
    r = subprocess.run([str(PARTS_PY), str(Path(__file__).parent / "parts_p3sam.py"), str(src_glb), str(work_dir)],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    line = next((l for l in r.stdout.splitlines() if l.startswith("PARTS ")), None)
    if not line:
        raise RuntimeError("P3-SAM failed: " + (r.stderr.strip().splitlines() or ["?"])[-1])
    return json.loads(line[6:])["head"]


def _focus_warp(v, center, radius, scale=3.0, inverse=False):
    """Blow the sphere around center up by `scale` (smoothly back to 1x just outside it), or undo that. Remeshing the
    blown-up mesh with even quads gives quads `scale` times smaller there once it is shrunk back."""
    d = v - center
    r = np.linalg.norm(d, axis=1)
    grid = np.linspace(0, r.max() + 1e-6 if not inverse else r.max() + 1, 20000)
    t = np.clip((grid - radius) / (0.4 * radius), 0, 1)
    slope = scale + (1 - scale) * t * t * (3 - 2 * t)
    g = np.concatenate([[0], np.cumsum((slope[1:] + slope[:-1]) / 2 * np.diff(grid))])
    nr = np.interp(r, g, grid) if inverse else np.interp(r, grid, g)
    return center + d * (nr / np.maximum(r, 1e-12))[:, None]


def quad_remesh(src_glb, out_obj, tris: int, head: dict | None = None) -> Path:
    """All-quad low-poly with even edge flow (Instant Meshes, CPU, <1 s), written as OBJ to keep the quads.
    head (from find_head): ~3x smaller quads on the head, so eyes and muzzle survive (rest gets coarser)."""
    import pynanoinstantmeshes as nim

    m = trimesh.load(str(src_glb), force="mesh")
    m.merge_vertices(merge_tex=True, merge_norm=True)  # weld UV-seam splits or the seams tear open
    verts = m.vertices
    if head:
        c = np.array(head["center"])
        verts = _focus_warp(verts, c, head["radius"])
    # it ends with a 1 -> 4 subdivision into pure quads, so tris/8 vertices gives ~tris/2 quads = tris triangles
    v, f = nim.remesh(verts.astype(np.float32), m.faces.astype(np.uint32), tris // 8, deterministic=True)
    if head:
        v = _focus_warp(np.asarray(v, np.float64), c, head["radius"], inverse=True)
    # it also leaves ~100 scraps of a few faces around spikes (they render as black specks): keep real parts only
    tri = trimesh.Trimesh(v, np.concatenate([f[:, :3], f[:, [0, 2, 3]]]), process=False)
    label = trimesh.graph.connected_component_labels(tri.face_adjacency, len(tri.faces))[: len(f)]
    sizes = np.bincount(label)
    f = f[sizes[label] >= 0.01 * len(f)]
    with open(out_obj, "w") as fh:
        fh.writelines(f"v {x} {y} {z}\n" for x, y, z in v)
        fh.writelines(f"f {a + 1} {b + 1} {c + 1} {d + 1}\n" for a, b, c, d in f)
    return Path(out_obj)


def game_asset(src_glb, out_glb, tris: int = 15000, tex: int = 2048, quads: bool = False, head: dict | None = None,
               head_density: float = 3.0) -> dict:
    """Low-poly game version in headless Blender (CPU): remesh -> decimate (or Instant Meshes quads) -> UV -> bake
    colour + normal maps. head (face pass head.json): decimate the face less."""
    import subprocess

    log(f"making game asset ({tris} tris{', quads' if quads else ''}, Blender)...")
    low = []
    if quads:
        head = head or find_head(src_glb, Path(out_glb).with_name("parts"))
        low = ["--low", str(quad_remesh(src_glb, Path(out_glb).with_name("game_quads.obj"), tris, head))]
    elif head:
        # "=" form: the value can start with "-", which argparse would take for an option
        low = ["--head=" + ",".join(map(str, [*head["center"], head["radius"]])), "--head-density", str(head_density)]
    r = subprocess.run([BLENDER, "-b", "-P", str(Path(__file__).parent / "blender_game.py"), "--",
                        str(src_glb), str(out_glb), "--tris", str(tris), "--tex", str(tex), *low],
                       capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "CUDA_VISIBLE_DEVICES": "-1"})  # CPU bake: keep Blender off the GPU
    line = next((l for l in r.stdout.splitlines() if l.startswith("GAME ")), None)
    if not line:
        raise RuntimeError("Blender game export failed: " + (r.stderr or r.stdout)[-500:])
    return json.loads(line[5:])


def rig_asset(game_glb, out_glb, work_dir, head: dict | None = None) -> dict:
    """Auto-rig the game mesh with Puppeteer (own venv): skeleton (~45 s, 3 GB) then skin weights (~1 min, 6.1 GB),
    then Blender writes a GLB with the armature and skinned mesh."""
    import subprocess

    if not PUP_PY.exists():
        raise RuntimeError("Puppeteer not set up (see README)")
    global _hunyuan, _tsr, _rembg_session
    _hunyuan = _tsr = _rembg_session = None  # skinning needs ~6.1 of the 8 GB
    _free_gpu()
    work_dir, name = Path(work_dir), Path(game_glb).stem
    for stage in ("skeleton", "skin"):  # separate processes: both halves ship their own "utils" package
        log(f"auto-rigging: {stage} (Puppeteer)...")
        r = subprocess.run([str(PUP_PY), str(Path(__file__).parent / "rig_puppeteer.py"), str(game_glb),
                            str(work_dir), "--stage", stage], capture_output=True, text=True, encoding="utf-8",
                           errors="replace")
        if r.returncode:
            raise RuntimeError(f"Puppeteer {stage} failed: " + (r.stderr.strip().splitlines() or ["?"])[-1])
    r = subprocess.run([BLENDER, "-b", "-P", str(Path(__file__).parent / "blender_rig.py"), "--", str(game_glb),
                        str(work_dir / "mesh" / f"{name}.obj"),
                        str(work_dir / "skin" / "generate" / f"{name}_skin.txt"), str(out_glb),
                        *([json.dumps(head)] if head else [])],  # head: names the trunk right on hunched creatures
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    line = next((l for l in r.stdout.splitlines() if l.startswith("RIG ")), None)
    if not line:
        raise RuntimeError("Blender rig export failed: " + (r.stderr or r.stdout)[-500:])
    return json.loads(line[4:])


def load_tsr():
    global _tsr, _hunyuan
    if _tsr is None:
        from tsr.system import TSR

        _hunyuan = None
        _free_gpu()
        log("loading TripoSR...")
        _tsr = TSR.from_pretrained("stabilityai/TripoSR", config_name="config.yaml", weight_name="model.ckpt")
        _tsr.renderer.set_chunk_size(8192)
        _tsr.to(DEVICE)
    return _tsr


def text_to_image(prompt: str, seed: int = 0) -> Image.Image:
    # direct class import: AutoPipeline pulls in every pipeline, some need a newer transformers than our pin
    from diffusers import StableDiffusionXLPipeline

    unload_models()
    log("loading SDXL-Turbo...")
    pipe = StableDiffusionXLPipeline.from_pretrained(
        "stabilityai/sdxl-turbo", torch_dtype=torch.float16, variant="fp16"
    ).to(DEVICE)
    # TripoSR wants one centred object on a plain background
    full = f"{prompt}, single object, centered, full view, plain white background, 3d render"
    gen = torch.Generator(DEVICE).manual_seed(seed)
    img = pipe(full, num_inference_steps=1, guidance_scale=0.0, width=512, height=512, generator=gen).images[0]
    del pipe
    _free_gpu()
    return img


def prepare_image(img: Image.Image) -> Image.Image:
    """Cut out the object (unless the image already has transparency) and put it on grey, as TripoSR expects."""
    from tsr.utils import resize_foreground

    cut = resize_foreground(cut_out(img), 0.85)
    arr = np.array(cut).astype(np.float32) / 255.0
    arr = arr[:, :, :3] * arr[:, :, 3:4] + (1 - arr[:, :, 3:4]) * 0.5
    return Image.fromarray((arr * 255).astype(np.uint8))


def image_to_mesh(img: Image.Image, out_glb, resolution: int = 256):
    model = load_tsr()
    with torch.no_grad():
        codes = model([img], device=DEVICE)
    from tsr.utils import to_gradio_3d_orientation

    mesh = model.extract_mesh(codes, True, resolution=resolution)[0]
    mesh = to_gradio_3d_orientation(mesh)  # glTF is Y-up; raw TripoSR output lies on its side in Blender/engines
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [0, 1, 0]))  # face glTF +Z, like Hunyuan
    # glTF vertex colours are linear; TripoSR gives sRGB, which looks washed out unless converted
    c = mesh.visual.vertex_colors[:, :3] / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    mesh.visual.vertex_colors[:, :3] = np.round(lin * 255).astype(np.uint8)
    mesh.export(str(out_glb))
    return mesh


def render_preview(glb, png):
    """Three-angle PNG of the mesh so a human (or Claude) can eyeball the result."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from mpl_toolkits.mplot3d.art3d import Poly3DCollection

    m = trimesh.load(str(glb), force="mesh")
    if m.visual.kind == "texture":
        m.visual = m.visual.to_color()  # sample the UV texture to per-vertex colour for this quick preview
    m.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [1, 0, 0]))  # glTF Y-up -> matplotlib Z-up
    m.apply_translation(-m.bounds.mean(0))
    fc = m.visual.face_colors[:, :3] / 255.0 if m.visual.kind else np.full((len(m.faces), 3), 0.7)
    fc = np.where(fc <= 0.0031308, fc * 12.92, 1.055 * fc ** (1 / 2.4) - 0.055)  # linear -> sRGB for display
    n = m.face_normals
    r = (m.bounds[1] - m.bounds[0]).max() / 2
    fig = plt.figure(figsize=(12, 4))
    for i, az in enumerate([225, 270, 0]):  # three-quarter, front (glTF +Z ends up facing -Y here), side
        ax = fig.add_subplot(1, 3, i + 1, projection="3d")
        t = np.radians(az)
        d = np.array([np.cos(t), np.sin(t), 0.4])
        vis = (n @ (d / np.linalg.norm(d))) > 0
        shade = 0.5 + 0.5 * np.clip(n[vis] @ np.array([0.3, -0.5, 0.8]), 0, 1)
        col = np.clip(fc[vis] * shade[:, None], 0, 1)
        # edges in the face colour close the hairline gaps that otherwise let hidden parts show through
        ax.add_collection3d(
            Poly3DCollection(m.vertices[m.faces[vis]], facecolors=col, edgecolors=col, linewidths=0.4)
        )
        ax.set_xlim(-r, r)
        ax.set_ylim(-r, r)
        ax.set_zlim(-r, r)
        ax.view_init(elev=20, azim=az)
        ax.set_axis_off()
    plt.tight_layout()
    plt.savefig(str(png), dpi=100)
    plt.close(fig)
