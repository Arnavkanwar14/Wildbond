# Writes kernel_full/forge_full.ipynb: the whole mesh-forge pipeline on Kaggle (2mv shape, Paint 2.1, face detail,
# 15k game asset), the laptop's exact code (kit dataset) and the same upstream commits and weights, two creatures at
# a time (one per T4). The laptop only rigs afterwards (Arnav, 2026-10-29: "do most on kaggle", "same quality").
#   python tools/kaggle/make_full_notebook.py airadon salamagnus     (creatures alternate between GPU 0 and 1)
import json
import os
import sys
from pathlib import Path

CREATURES = sys.argv[1:] or ["airadon", "salamagnus"]
# upstream commits and weight revisions the laptop's mesh-forge runs (checked 2026-10-29)
REPOS = [("Hunyuan3D-2", "f8db63096c8282cb27354314d896feba5ba6ff8a"),
         ("Hunyuan3D-2.1", "82920d643c0dc2f7bfd7255f45f62d386edfe60c"),
         ("Hunyuan3D-Part", "e96be065375438962375b55326416291342958a7")]
PINS = {"diffusers": "0.35.2", "transformers": "4.57.6", "huggingface_hub": "0.36.2", "accelerate": "1.15.0",
        "trimesh": "5.1.1"}
# dry-run checked for linux / Python 3.13, ready-made wheels only (fpsample has none: tools/kaggle/stubs/fpsample.py)
REQS = ["diffusers", "transformers", "accelerate", "einops", "omegaconf", "trimesh", "pymeshlab", "pygltflib", "xatlas",
        "opencv-python", "spandrel", "timm", "pytorch-lightning==2.6.6", "scikit-image", "pybind11", "ninja", "psutil",
        "tqdm", "spconv-cu126==2.3.8", "cumm-cu126", "addict", "numba", "scikit-learn", "safetensors", "shapely"]

CELLS = [
("md", f"""# Wildbond forge: full mesh-forge pipeline on Kaggle
Creatures: {', '.join(CREATURES)}. Accelerator **GPU T4 x2**, Internet **On**, input dataset `wildbond-forge-kit`."""),
("code", f"""import time, os, glob, json, subprocess, sys, shutil, threading
T0 = time.time(); TIMES = {{}}
def tick(name, t): TIMES[name] = round(time.time() - t, 1); print(f"[{{name}}] {{TIMES[name]}} s", flush=True)
def sh(cmd):  # run, show the tail, stop the notebook on failure
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    out = (r.stdout + r.stderr).strip().splitlines()
    print('\\n'.join(out[-6:]), flush=True)
    if r.returncode: raise RuntimeError(f'failed ({{r.returncode}}): {{cmd[:120]}}')
    return r.stdout
CREATURES = {CREATURES!r}
print(sh('nvidia-smi --query-gpu=name,memory.total --format=csv; free -g | head -2'))
hits = glob.glob('/kaggle/input/**/forge_creature.py', recursive=True)
if not hits:  # the kit came up as a zip
    sh(f"cd /tmp && unzip -q -o {{glob.glob('/kaggle/input/**/kit.zip', recursive=True)[0]}} -d /tmp/kit")
    hits = glob.glob('/tmp/kit/**/forge_creature.py', recursive=True)
KIT = hits[0].rsplit('/', 1)[0]; print('kit:', KIT, sorted(os.listdir(KIT)))"""),
("code", f"""t = time.time()
sh("pip freeze | grep -i -E '^(numpy|torch|torchvision)==' > /tmp/pin.txt")
open('/tmp/pin.txt', 'a').write({''.join(f'{k}=={v}' + chr(10) for k, v in PINS.items())!r})
open('/tmp/req.txt', 'w').write({chr(10).join(REQS)!r})
sh('pip install -q -c /tmp/pin.txt -r /tmp/req.txt')
import importlib.metadata as md  # the pins must really be in place (run 5 failed silently on them)
for k, v in {PINS!r}.items(): assert md.version(k) == v, (k, md.version(k))
print({{k: md.version(k) for k in ('numpy', 'torch', 'diffusers', 'transformers', 'spconv-cu126', 'pymeshlab')}})
tick('install', t)"""),
("code", f"""t = time.time()
MF = '/tmp/mf'
sh(f'rm -rf {{MF}} && mkdir -p {{MF}}/third_party {{MF}}/models {{MF}}/outputs && cp -r {{KIT}}/meshforge {{KIT}}/forge.py {{MF}}/')
for name, sha in {REPOS!r}:  # the exact commits the laptop runs
    d = f'{{MF}}/third_party/{{name}}'
    sh(f'git init -q {{d}} && cd {{d}} && git fetch -q --depth 1 https://github.com/Tencent-Hunyuan/{{name}} {{sha}} && git checkout -q FETCH_HEAD')
# mesh-forge's shape-speed patch (its README): hierarchical volume decoding
vd = f'{{MF}}/third_party/Hunyuan3D-2/hy3dgen/shapegen/models/autoencoders/volume_decoders.py'
src = open(vd).read().replace('next_points = torch.stack(nidx, dim=1)\\n',
                              'next_points = torch.stack(nidx, dim=1).float()  # mesh-forge patch: int indices x int(resolution) = 0\\n')
open(vd, 'w').write(src); assert src.count('mesh-forge patch') == 2
import torch; cc = torch.cuda.get_device_capability(); os.environ['TORCH_CUDA_ARCH_LIST'] = f'{{cc[0]}}.{{cc[1]}}'
P = f'{{MF}}/third_party/Hunyuan3D-2.1/hy3dpaint'
sh(f'cd {{P}}/custom_rasterizer && pip install -q --no-build-isolation .')
# compile_mesh_painter.sh's command, with this python's own suffix (python3-config may name another python)
import sysconfig
sh(f"cd {{P}}/DifferentiableRenderer && c++ -O3 -Wall -shared -std=c++11 -fPIC $({{sys.executable}} -m pybind11 --includes) "
   f"mesh_inpaint_processor.cpp -o mesh_inpaint_processor{{sysconfig.get_config_var('EXT_SUFFIX')}} && ls mesh_inpaint_processor*.so")
tick('code + builds', t)"""),
("code", f"""t = time.time()
from huggingface_hub import snapshot_download, hf_hub_download
snapshot_download('tencent/Hunyuan3D-2mv', revision='3a761b539b29fe4ff64714813aa9560fd66f5de0',
                  allow_patterns=['hunyuan3d-dit-v2-mv/config.yaml', 'hunyuan3d-dit-v2-mv/model.fp16.safetensors'],
                  local_dir=os.path.expanduser('~/.cache/hy3dgen/tencent/Hunyuan3D-2mv'))
snapshot_download('tencent/Hunyuan3D-2.1', revision='0b94677654c57bb9a6b6845cd7b704ccf551d327',
                  allow_patterns=['hunyuan3d-paintpbr-v2-1/*'])  # the HF cache, where Paint 2.1 looks
# the 2.1 shape model, for creatures built from the concept alone (no view files; the finals, 2026-10-29)
snapshot_download('tencent/Hunyuan3D-2.1', revision='0b94677654c57bb9a6b6845cd7b704ccf551d327',
                  allow_patterns=['hunyuan3d-dit-v2-1/config.yaml', 'hunyuan3d-dit-v2-1/model.fp16.ckpt',
                                  'hunyuan3d-vae-v2-1/config.yaml'],
                  local_dir=os.path.expanduser('~/.cache/hy3dgen/tencent/Hunyuan3D-2.1'))
snapshot_download('facebook/dinov2-giant', revision='611a9d42f2335e0f921f1e313ad3c1b7178d206d',
                  allow_patterns=['config.json', 'model.safetensors', 'preprocessor_config.json'], local_dir=f'{{MF}}/models/dinov2-giant')
snapshot_download('tencent/Hunyuan3D-Part', revision='677174466c53571e8bacd5050dff5948734a1a4d',
                  allow_patterns=['p3sam/p3sam.safetensors'], local_dir=f'{{MF}}/models/p3sam')
hf_hub_download('facebook/sonata', 'sonata.pth', revision='df99897472c09f91ba9288da0a034aacffc0b010', local_dir=f'{{MF}}/models/sonata')
sh(f'wget -q -O {{MF}}/models/RealESRGAN_x4plus.pth https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth')
tick('weights', t); t = time.time()
sh('apt-get -qq update > /dev/null; apt-get -qq install -y libsm6 libxi6 libxrender1 libxkbcommon0 libxext6 libgl1 libegl1 > /dev/null')
sh('wget -q -O /tmp/blender.tar.xz https://download.blender.org/release/Blender4.5/blender-4.5.3-linux-x64.tar.xz && tar -xf /tmp/blender.tar.xz -C /tmp')
os.environ['BLENDER'] = '/tmp/blender-4.5.3-linux-x64/blender'
sh(f"{{os.environ['BLENDER']}} -b --version | head -1")
tick('blender', t)"""),
("code", f"""# mesh-forge runs P3-SAM with its own venv's python on the laptop; here every package is in one environment
p = f'{{MF}}/third_party/Hunyuan3D-Part/.venv/Scripts'; os.makedirs(p, exist_ok=True)
if not os.path.exists(f'{{p}}/python.exe'): os.symlink(sys.executable, f'{{p}}/python.exe')
os.environ['PYTHONPATH'] = f'{{KIT}}/stubs'  # fpsample stand-in for the P3-SAM process
# cumm/spconv call themselves "editable" when their parent folder holds a setup.py or .gitignore (Kaggle's
# dist-packages does) and then try to recompile at import (run 1 died in ninja): use the prebuilt wheels, as the laptop
os.environ['CUMM_DISABLE_JIT'] = os.environ['SPCONV_DISABLE_JIT'] = '1'
# one mesh-forge root per GPU (forge.py keeps a lock in <root>/outputs); code, models and repos are shared
for g in (0, 1):
    d = f'/tmp/mf{{g}}'; os.makedirs(f'{{d}}/outputs', exist_ok=True)
    for n in ('meshforge', 'forge.py', 'models', 'third_party'):
        if not os.path.exists(f'{{d}}/{{n}}'): os.symlink(f'{{MF}}/{{n}}', f'{{d}}/{{n}}')
# fail here, not 20 minutes in: every import each stage makes
CHECK = '''
import sys, types, os, inspect
sys.modules["torch_scatter"] = types.ModuleType("torch_scatter"); sys.modules["bpy"] = types.ModuleType("bpy")
import spconv.pytorch, custom_rasterizer, fpsample, spandrel
sys.path.insert(0, "/tmp/mf"); from meshforge import core
sys.path.insert(0, str(core.HUNYUAN_DIR)); from hy3dgen.shapegen.models.autoencoders import volume_decoders
assert "mesh-forge patch" in inspect.getsource(volume_decoders.HierarchicalVolumeDecoding)
P21 = "/tmp/mf/third_party/Hunyuan3D-2.1"; sys.path.insert(0, P21 + "/hy3dpaint"); os.chdir(P21)
import textureGenPipeline; from DifferentiableRenderer import mesh_inpaint_processor
print("CHECK OK paint")
'''
# P3-SAM in its own process, as mesh-forge runs it: both repos ship a "utils" package (run 2 clashed on utils.misc)
CHECK_PARTS = '''
import sys, types
sys.modules["torch_scatter"] = types.ModuleType("torch_scatter")
import spconv.pytorch, fpsample
HP = "/tmp/mf/third_party/Hunyuan3D-Part"
for s in ("P3-SAM", "P3-SAM/demo", "XPart/partgen"): sys.path.insert(0, f"{{HP}}/{{s}}")
from models import sonata; import auto_mask
print("CHECK OK parts")
'''
print(sh(f"{{sys.executable}} -c '{{CHECK}}'")); print(sh(f"{{sys.executable}} -c '{{CHECK_PARTS}}'"))"""),
("code", """import psutil
RUNS = '/kaggle/working/runs'; os.makedirs(RUNS, exist_ok=True)
PEAK = {'ram_gb': 0}; done = threading.Event()
def watch():
    while not done.is_set():
        PEAK['ram_gb'] = max(PEAK['ram_gb'], round(psutil.virtual_memory().used / 1e9, 1)); time.sleep(2)
def worker(g, ids, delay):
    time.sleep(delay)  # GPU 1 starts later, so the two paint steps (RAM-heavy) overlap less
    env = {**os.environ, 'CUDA_VISIBLE_DEVICES': str(g), 'MESHFORGE': f'/tmp/mf{g}', 'PYTHONIOENCODING': 'utf-8'}
    for cid in ids:
        t = time.time(); run = f'{RUNS}/{cid}'
        with open(f'{RUNS}/{cid}.log', 'w') as log:
            r = subprocess.run([sys.executable, f'{KIT}/forge_creature.py', f'{KIT}/creatures/{cid}', run], env=env,
                               stdout=subprocess.PIPE, stderr=log, text=True)
        TIMES[cid] = round(time.time() - t, 1)
        print(f'[{cid}] gpu{g} {"OK" if r.returncode == 0 else f"FAILED rc={r.returncode}"} {TIMES[cid]} s, peak RAM so far {PEAK["ram_gb"]} GB', flush=True)
        print((r.stdout.strip().splitlines() or ['(no result)'])[-1][:600], flush=True)
        if r.returncode:
            print(''.join(open(f'{RUNS}/{cid}.log', errors='replace').readlines()[-25:]), flush=True)
        else:  # paint intermediates are big; the laptop needs mesh.glb, game.glb + maps and face/head.json
            for p in (f'{run}/paint21', f'{run}/face/paint21'): shutil.rmtree(p, ignore_errors=True)
threading.Thread(target=watch, daemon=True).start()
jobs = [threading.Thread(target=worker, args=(g, CREATURES[g::2], 240 * g)) for g in (0, 1)]
for j in jobs: j.start()
for j in jobs: j.join()
done.set()"""),
("code", """TIMES['total'] = round(time.time() - T0, 1); TIMES['peak_ram_gb'] = PEAK['ram_gb']
json.dump(TIMES, open(f'{RUNS}/times.json', 'w'), indent=1); print(json.dumps(TIMES, indent=1))
print(sh(f'du -sh {RUNS}/*'))"""),
]

nb = {"nbformat": 4, "nbformat_minor": 5,
      "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"},
                   "language_info": {"name": "python"}},
      "cells": [{"cell_type": "markdown" if k == "md" else "code", "metadata": {}, "source": src,
                 **({} if k == "md" else {"outputs": [], "execution_count": None})} for k, src in CELLS]}
out = Path(__file__).with_name(os.environ.get("NB_DIR", "kernel_full")) / "forge_full.ipynb"  # NB_DIR: another kernel folder
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(nb, indent=1), encoding="utf-8")
print(out)
