# Writes kernel_mv/: MV-Adapter (SDXL image-to-multiview, Apache-2.0, ~14 GB VRAM so Kaggle T4) turns each final's
# concept into 6 orthographic views (azimuth 0/45/90/180/270/315), to replace Era3D's views, which gave twin heads and
# torn backs. Views only: they are checked by eye before any shape is built. Arnav, 2026-10-29: no Gemini.
#   python tools/kaggle/make_mv_notebook.py      (then: kaggle datasets create/version -p mv_ds; kernels push -p kernel_mv)
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
FINALS = "salamagnus thermarch airadon zaratusk zenithowl lunavore".split()
ds = HERE / "mv_ds"
ds.mkdir(exist_ok=True)
for cid in FINALS:
    shutil.copy(HERE.parents[1] / "assets" / "concepts" / f"{cid}_rgba.png", ds / f"{cid}_concept.png")
(ds / "dataset-metadata.json").write_text(json.dumps(
    {"title": "wildbond-final-concepts", "id": "arnavkanwar/wildbond-final-concepts", "licenses": [{"name": "other"}]}))

code = f"""import glob, os, subprocess, sys, time
def sh(cmd):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print('\\n'.join((r.stdout + r.stderr).strip().splitlines()[-8:]), flush=True)
    return r.returncode
sh('git clone -q https://github.com/huanngzh/MV-Adapter.git /kaggle/working/mva')
sh('pip install -q diffusers transformers peft accelerate einops omegaconf timm kornia safetensors sentencepiece')
os.makedirs('/kaggle/working/views', exist_ok=True)
for cid in {FINALS!r}:
    src = glob.glob(f'/kaggle/input/**/{{cid}}_concept.png', recursive=True)[0]
    t = time.time()
    rc = sh(f'cd /kaggle/working/mva && python -m scripts.inference_i2mv_sdxl --image {{src}} '
            f'--text "a fantasy creature, full body, game character, clean detailed design" --seed 0 '
            f'--output /kaggle/working/views/{{cid}}.png')
    print(f'[{{cid}}] rc={{rc}} {{round(time.time() - t)}} s', flush=True)
sh('rm -rf /kaggle/working/mva')
"""
nb = {"cells": [{"cell_type": "markdown", "metadata": {}, "source": "# Wildbond: MV-Adapter views for the finals"},
                {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": code}],
      "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}},
      "nbformat": 4, "nbformat_minor": 4}
k = HERE / "kernel_mv"
k.mkdir(exist_ok=True)
(k / "mv_views.ipynb").write_text(json.dumps(nb, indent=1), encoding="utf-8")
(k / "kernel-metadata.json").write_text(json.dumps(
    {"id": "arnavkanwar/wildbond-mv-views", "title": "wildbond-mv-views", "code_file": "mv_views.ipynb",
     "language": "python", "kernel_type": "notebook", "is_private": True, "enable_gpu": True, "enable_internet": True,
     "machine_shape": "NvidiaTeslaT4", "dataset_sources": ["arnavkanwar/wildbond-final-concepts"],
     "competition_sources": [], "kernel_sources": []}))
print(k)
