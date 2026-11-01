# mesh-forge setup and option reference (the original README, kept in full)


Free, local text/image → 3D mesh (`.glb`), in the spirit of Meshy / Tripo.
Runs on a single 8 GB NVIDIA GPU.

- **Image → 3D (default):** [Hunyuan3D-2](https://github.com/Tencent/Hunyuan3D-2) shape model: best geometry, ~3–5 min, ~6 GB VRAM, add `--texture` for PBR texture maps: colour, roughness and metallic (+~4 min, 4.6 GB peak)
- **Image → 3D (fast):** [TripoSR](https://github.com/VAST-AI-Research/TripoSR) (MIT), vendored in `tsr/` with Windows fixes: ~20 s, rougher, vertex colours
- **Text → image:** [SDXL-Turbo](https://huggingface.co/stabilityai/sdxl-turbo) (1 step), then the image → 3D path
- Background removal: `rembg` with BiRefNet (`birefnet-general`, MIT)

## Setup (Windows, Python 3.11, NVIDIA GPU)

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

`requirements.txt` pulls torch from the CUDA 12.8 index, which RTX 50-series (Blackwell) cards need.
Model weights download from Hugging Face on first run (TripoSR ~1.7 GB, SDXL-Turbo ~7 GB).

### Hunyuan3D-2 setup (default engine)

Hunyuan's own loader downloads every weight format (~23 GB). Fetch just the two files it uses (~5.1 GB) instead:

```powershell
git clone https://github.com/Tencent/Hunyuan3D-2 third_party\Hunyuan3D-2
.venv\Scripts\python.exe -c "from huggingface_hub import hf_hub_download as d; import os; [d('tencent/Hunyuan3D-2', f'{s}/{f}', local_dir=os.path.expanduser('~/.cache/hy3dgen/tencent/Hunyuan3D-2')) for s in ('hunyuan3d-dit-v2-0','hunyuan3d-vae-v2-0') for f in ('config.yaml','model.fp16.safetensors')]"
```

### Texture setup (`--texture`, optional)

`--texture` uses Hunyuan3D-Paint 2.1 (PBR: albedo + metallic + roughness), run by `meshforge/paint21.py` in its own process. Peak VRAM is about 4.6 GB: the 3.9 GB UNet and DINOv2-giant stream to the GPU layer by layer. A texture takes about 3.5 minutes, plus a Blender step that writes the GLB. Setup: clone `https://github.com/Tencent/Hunyuan3D-2.1` into `third_party/Hunyuan3D-2.1`. Then `snapshot_download('tencent/Hunyuan3D-2.1', allow_patterns=['hunyuan3d-paintpbr-v2-1/*'])` and download `facebook/dinov2-giant` to `models/dinov2-giant`. Build `hy3dpaint/DifferentiableRenderer` the same way as step 4 below. It reuses the `custom_rasterizer` built there.

Shape speed patch (Hunyuan3D-2 repo, 2026-10-27): in `hy3dgen/shapegen/models/autoencoders/volume_decoders.py`, both lines `next_points = torch.stack(nidx, dim=1)` become `next_points = torch.stack(nidx, dim=1).float()  # mesh-forge patch: int indices x int(resolution) = 0`. This turns on hierarchical shape decoding (105 s -> 9 s, same mesh). Without it, `core.load_hunyuan` logs a warning and uses the slow dense decoder.

`--paint 2.0` falls back to Hunyuan3D-Paint 2.0 (colour only, 7.2 GB peak, ~5 min), which needs the steps below:

Needs about 10 GB more disk and two compiled extensions. The build tools are free: CUDA Toolkit 12.8 and VS 2022 Build Tools (C++ workload). Peak VRAM is about 7.2 GB, so it fits 8 GB. Each texture takes about 5 minutes.

1. Download weights (~10 GB). Use `snapshot_download` with `local_dir=~/.cache/hy3dgen/tencent/Hunyuan3D-2` and `allow_patterns=['hunyuan3d-delight-v2-0/*', 'hunyuan3d-paint-v2-0-turbo/*']`. Skip `hunyuan3d-paint-v2-0-turbo/unet/diffusion_pytorch_model.bin` (7.3 GB) and use the safetensors copy instead.
2. Patch the paint UNet loader `~/.cache/hy3dgen/.../hunyuan3d-paint-v2-0-turbo/unet/modules.py` in `from_pretrained`. When the `.bin` is missing, `safetensors.torch.load_file` the `.safetensors` instead, drop keys containing `image_proj_model` or `_ip.`, then `load_state_dict(strict=True)`.
3. Patch `hy3dgen/texgen/custom_rasterizer/lib/custom_rasterizer_kernel/rasterizer.h`. Under `#ifdef __CUDACC__`, include `<torch/types.h>` plus `<torch/csrc/autograd/generated/variable_factories.h>` instead of `<torch/extension.h>`. This works around nvcc + MSVC "'std': ambiguous symbol".
4. Build from an x64 VS prompt (`vcvars64.bat`) with `CUDA_HOME` set to `...\CUDA\v12.8`, `TORCH_CUDA_ARCH_LIST=12.0` (RTX 50xx) and `DISTUTILS_USE_SDK=1`:
   - `cd hy3dgen\texgen\custom_rasterizer` then `pip install --no-build-isolation .`
   - `cd hy3dgen\texgen\differentiable_renderer` then `python setup.py build_ext --inplace`

### Game asset (`--game [TRIS]`, optional)

Writes `game.glb` next to `mesh.glb`. The steps are a voxel remesh, a decimate to TRIS triangles (default 15000), a Smart UV unwrap, then baking from the high-poly: a 2048 colour map, a tangent-space normal map and an ORM map (R = ambient occlusion, G = roughness estimated from curvature, B = metallic 0, the packing Unity, Unreal and glTF read). It runs in headless Blender on the CPU and takes about 45 s. It needs Blender 4.5 at `~/Blender/blender-4.5.3-windows-x64/blender.exe`, or set the `BLENDER` env var. Use it with `--texture`; without one the colour map is plain grey. Standalone: `blender -b -P meshforge/blender_game.py -- in.glb out.glb --tris 15000`.

Add `--quads` for an all-quad low-poly with even edge flow, the kind riggers and modellers want, instead of the decimated triangles. Instant Meshes (`pynanoinstantmeshes`, CPU, under 1 s) builds it, then the same maps are baked onto it. To keep the face, P3-SAM part segmentation first finds the head (~2.5 min, ~6.9 GB VRAM). The head is then temporarily blown up 3x before remeshing, so it gets ~3x smaller quads and the eyes and muzzle survive. The trade-off at the same triangle budget: the rest gets coarser, so tail spikes and wing edges come out simpler than with decimation. Raise the budget (`--game 25000`) if they matter. Without P3-SAM set up, quads stay even, and the face comes out lumpy.

P3-SAM setup (for `--quads`): clone `https://github.com/Tencent-Hunyuan/Hunyuan3D-Part` into `third_party/Hunyuan3D-Part`. Make a venv there and add a `.pth` file pointing at the main venv's site-packages (torch is shared, as with Era3D). Install `spconv-cu126 addict fpsample numba scikit-learn` into it. Download `p3sam/p3sam.safetensors` from `tencent/Hunyuan3D-Part` into `models/p3sam`, and `sonata.pth` from `facebook/sonata` into `models/sonata`. Licence: Tencent Hunyuan 3D-Part Community License (not valid in the EU, UK or South Korea).

### Auto-rig (`--rig`, optional)

With `--game`, `--rig` also writes `game_rigged.glb`: the game mesh with a skeleton and skin weights, ready to pose or animate in Blender or three.js (`SkinnedMesh`). [Puppeteer](https://github.com/Seed3D/Puppeteer) (Apache-2.0) predicts the joints (~45 s, 3 GB VRAM) and then the weights (~1 min, 6.1 GB), and Blender writes the GLB. On the fox it found 27 joints: head, both wings, arms, legs and a tail chain. Joint names are generic (`joint0`...), with no left/right labels.

Setup: clone Puppeteer into `third_party/Puppeteer`. Make a venv there with a `.pth` to the main venv (as for Era3D), and install `lightning==2.2.* vtk` plus its `requirements.txt` minus flash-attn, torch_scatter and pyrender. Run its two `download.py` scripts (4 checkpoints, ~11 GB). Then make the junction `skinning/third_partys/Michelangelo` -> `skeleton/third_partys/Michelangelo`. `meshforge/rig_puppeteer.py` swaps flash-attn, torch_scatter and DDP for plain PyTorch.

### Multi-view setup (`--multiview`, on by default)

Era3D, a 3D-aware view generator, turns the cut-out into 6 eye-level views (0/45/90/180/270/315°, 512 px). Wings and tails stay attached between views. Hunyuan3D-2mv then builds the shape from your real image as the front, plus Era3D's left, back and right views. Views take about 80 s at 5.7 GB VRAM, and the shape takes about 5.5 min. On the fox this beat single-image 2.1: two clean wings, two legs and a natural tail. (MV-Adapter was used before, but its views broke wings and tails apart.)

Era3D needs diffusers 0.26, so it gets its own small venv that reuses the main venv's CUDA torch through a `.pth` file:

```powershell
git clone --depth 1 https://github.com/pengHTYX/Era3D third_party\Era3D
C:\Users\Arnav\AppData\Local\Programs\Python\Python311\python.exe -m venv third_party\Era3D\.venv
Set-Content third_party\Era3D\.venv\Lib\site-packages\zz_main_venv.pth "$PWD\.venv\Lib\site-packages"
third_party\Era3D\.venv\Scripts\python.exe -m pip install diffusers==0.26.0 transformers==4.37.2 huggingface_hub==0.24.6 accelerate==0.27.2 "tokenizers>=0.14,<0.16" omegaconf einops icecream
```

Then download the weights:
- `pengHTYX/MacLab-Era3D-512-6view` (4 GB) into `models/era3d-512-6view`
- `tencent/Hunyuan3D-2mv`: `hunyuan3d-dit-v2-mv/{config.yaml, model.fp16.safetensors}` into `~/.cache/hy3dgen/tencent/Hunyuan3D-2mv`

xformers isn't needed: `bench/era3d_views.py` routes Era3D's attention through PyTorch's SDPA.

To look at results in 3D, run `python bench/make_viewer.py`, then `python -m http.server 8765 --directory compare`, and open http://localhost:8765/viewer.html.

## Usage

```powershell
.venv\Scripts\python.exe forge.py image examples\chair.png
.venv\Scripts\python.exe forge.py text "a red wooden treasure chest" --seed 3
```

Each run creates `outputs/<timestamp>_<name>/` containing `input.png`, `prepared.png`, `mesh.glb` and `preview.png`.
Progress goes to stderr. The last stdout line is JSON, so scripts and AI agents can parse it:

```json
{"ok": true, "glb": "...mesh.glb", "preview": "...preview.png", "vertices": 42076, "faces": 84156, "seconds": 23.6}
```

Options: `--engine hunyuan|triposr` (default hunyuan), `--faces N` (hunyuan, default 100000), `--texture` (hunyuan, PBR texture maps, see Texture setup), `--paint 2.1|2.0` (texture model, default 2.1), `--multiview/--no-multiview` (hunyuan, generates side/back views first, on by default, see Multi-view setup), `--game [TRIS]` (also writes a low-poly `game.glb` with baked maps, see Game asset), `--quads` (all-quad game mesh), `--rig` (rigged game_rigged.glb, see Auto-rig), `--res` (triposr marching-cubes resolution, default 256), `--seed` (text only), `--out DIR`, `--no-preview`.

## Notes

- Only one model sits on the GPU at a time: SDXL-Turbo is unloaded before TripoSR loads.
- Licenses: TripoSR is MIT (see `tsr/LICENSE`). SDXL-Turbo uses the Stability AI Community License. Hunyuan3D-2 uses the Tencent Hunyuan 3D 2.0 Community License: commercial use is allowed, Tencent claims no rights in outputs, but it is not licensed in the EU, UK or South Korea, and products with over 1M monthly users need a separate licence. Era3D code is AGPL-3.0: fine for this local tool, but check before shipping it inside a product.
- Roadmap: see `PLAN.md`.
