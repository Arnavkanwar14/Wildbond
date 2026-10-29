# Writes forge_test.ipynb: a Kaggle notebook that builds one creature (Tuskit) as a textured 3D model two ways, from
# one picture (Hunyuan3D-2) and from front/left/back views (Hunyuan3D-2mv), with the same settings as mesh-forge's
# core.py, to compare quality and speed against the local RTX 5060 (Arnav, 2026-10-29: "try both ways on kaggle").
#   python tools/kaggle/make_notebook.py
import json
from pathlib import Path

CELLS = [
("md", """# Wildbond forge test: single view vs multi-view (Hunyuan3D-2 / 2mv + Paint turbo)
Settings: **Accelerator = GPU T4 x2** (or P100), **Internet = On**.
**Add Input:** the `wildbond-tuskit` dataset (tuskit_single / front / left / back .png).
Then **Run All**. Outputs land in `/kaggle/working` (download `wildbond_out.zip`)."""),
("code", """import time, os, glob
T0 = time.time(); TIMES = {}
def tick(name, t): TIMES[name] = round(time.time() - t, 1); print(f"[{name}] {TIMES[name]} s")
!nvidia-smi --query-gpu=name,memory.total --format=csv
IN = glob.glob('/kaggle/input/**/tuskit_single.png', recursive=True)[0].rsplit('/', 1)[0]; print('inputs:', IN, os.listdir(IN))"""),
("code", """t = time.time()
!git clone -q --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2 /tmp/Hunyuan3D-2
%cd /tmp/Hunyuan3D-2
# keep Kaggle's own torch/torchvision/numpy: drop them from the requirements and pin them, or a dependency swaps
# numpy under the running kernel (run 2 died with "cannot import name '_slice' from numpy._core.umath")
!grep -v -i -E '^(torch|torchvision)' requirements.txt > /tmp/req.txt && pip freeze | grep -i -E '^(numpy|torch|torchvision)==' > /tmp/pin.txt
# the paint code subclasses diffusers/transformers internals: pin mesh-forge's local diffusers, and the last 4.x
# transformers (local 4.44.2 needs a tokenizers with no Python 3.13 wheel; run 5). Dry-run checked for linux/py3.13.
!printf 'diffusers==0.35.2\\ntransformers==4.57.6\\nhuggingface_hub==0.36.2\\naccelerate==1.15.0\\n' >> /tmp/pin.txt && cat /tmp/pin.txt
!pip install -q -c /tmp/pin.txt -r /tmp/req.txt pybind11 ninja
!pip list 2>/dev/null | grep -i -E '^(diffusers|transformers|huggingface.hub|accelerate|numpy|torch) '
# Kaggle's newer diffusers refuses the repo's own paint pipeline.py without trust_remote_code (run 3)
!sed -i 's/torch_dtype=torch.float16)/torch_dtype=torch.float16, trust_remote_code=True)/' hy3dgen/texgen/utils/multiview_utils.py
import sys; sys.path.insert(0, '/tmp/Hunyuan3D-2')  # hy3dgen importable without a kernel restart
tick('install', t)"""),
("code", """t = time.time()
import torch; cc = torch.cuda.get_device_capability(); os.environ['TORCH_CUDA_ARCH_LIST'] = f'{cc[0]}.{cc[1]}'
%cd /tmp/Hunyuan3D-2/hy3dgen/texgen/custom_rasterizer
!pip install -q --no-build-isolation . 2>&1 | tail -3
%cd /tmp/Hunyuan3D-2/hy3dgen/texgen/differentiable_renderer
# mesh_render.py imports mesh_processor from its own folder: build it in place
!python setup.py build_ext --inplace 2>&1 | tail -2
%cd /kaggle/working
import custom_rasterizer, hy3dgen.texgen.differentiable_renderer.mesh_processor  # fail here, not mid-paint
import hy3dgen.texgen, hy3dgen.texgen.hunyuanpaint.pipeline  # the paint code's diffusers/transformers imports too
tick('build extensions', t)"""),
("code", """import numpy as np, trimesh, torch
from PIL import Image
from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline, FloaterRemover, DegenerateFaceRemover, FaceReducer
OUT = '/kaggle/working/out'; os.makedirs(OUT, exist_ok=True)

def clean_shape(mesh, max_faces=100000):
    # same as mesh-forge core.clean_shape: drop floaters/degenerates, reduce, keep pieces >= 10% of faces
    mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
    mesh = FaceReducer()(mesh, max_facenum=max_faces)
    label = trimesh.graph.connected_component_labels(mesh.face_adjacency, len(mesh.faces))
    sizes = np.bincount(label)
    if (sizes < 0.1 * len(mesh.faces)).any():
        mesh.update_faces(sizes[label] >= 0.1 * len(mesh.faces)); mesh.remove_unreferenced_vertices()
    return mesh

def shape(repo, sub, image, steps, octree, name):
    t = time.time()
    pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(repo, subfolder=sub, variant='fp16')
    tick(f'{name}: load shape model', t); t = time.time()
    mesh = pipe(image=image, num_inference_steps=steps, octree_resolution=octree, num_chunks=8000,
                generator=torch.manual_seed(0))[0]
    mesh = clean_shape(mesh); mesh.export(f'{OUT}/tuskit_{name}_shape.glb')
    tick(f'{name}: shape', t); print(name, len(mesh.faces), 'faces')
    del pipe; torch.cuda.empty_cache()
    return mesh

single = Image.open(f'{IN}/tuskit_single.png').convert('RGBA')
views = {k: Image.open(f'{IN}/tuskit_{k}.png').convert('RGBA') for k in ('front', 'left', 'back')}"""),
("code", """mesh_single = shape('tencent/Hunyuan3D-2', 'hunyuan3d-dit-v2-0', single, 50, 384, 'single')"""),
("code", """mesh_mv = shape('tencent/Hunyuan3D-2mv', 'hunyuan3d-dit-v2-mv', views, 30, 380, 'multiview')"""),
("code", """from hy3dgen.texgen import Hunyuan3DPaintPipeline
t = time.time()
paint = Hunyuan3DPaintPipeline.from_pretrained('tencent/Hunyuan3D-2', subfolder='hunyuan3d-paint-v2-0-turbo')
paint.enable_model_cpu_offload()
tick('load paint model', t)
import traceback
for name, mesh in (('single', mesh_single), ('multiview', mesh_mv)):
    t = time.time()
    try:  # one failed paint must not lose the other, or the zip below
        textured = paint(mesh, image=single)
        textured.visual.material.metallicFactor = 0.0  # glTF defaults to metal without it
        textured.export(f'{OUT}/tuskit_{name}.glb')
        tick(f'{name}: paint', t)
    except Exception:
        traceback.print_exc(); TIMES[f'{name}: paint'] = 'FAILED'"""),
("code", """import json, shutil
TIMES['total'] = round(time.time() - T0, 1)
json.dump(TIMES, open(f'{OUT}/times.json', 'w'), indent=1); print(json.dumps(TIMES, indent=1))
shutil.make_archive('/kaggle/working/wildbond_out', 'zip', OUT)
!ls -la /kaggle/working/out /kaggle/working/wildbond_out.zip"""),
]

nb = {"nbformat": 4, "nbformat_minor": 5,
      "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"},
                   "language_info": {"name": "python"}},
      "cells": [{"cell_type": "markdown" if k == "md" else "code", "metadata": {}, "source": src,
                 **({} if k == "md" else {"outputs": [], "execution_count": None})} for k, src in CELLS]}
out = Path(__file__).with_name("forge_test.ipynb")
out.write_text(json.dumps(nb, indent=1), encoding="utf-8")
print(out)
