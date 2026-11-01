# Writes kernel_concepts/: a Kaggle notebook that renders concept boards with tools/concepts/sdxl.py on two T4s,
# without mesh-forge on disk. sdxl.py only needs mesh-forge for its BiRefNet cut-out (meshforge.core._birefnet_gpu),
# so the notebook writes a small stand-in meshforge/core.py that loads the open BiRefNet weights itself.
# sdxl.py and the job files are embedded in the notebook, so no dataset upload is needed.
#
#   python tools/kaggle/make_concepts_notebook.py <kaggle-user> <job-id> [<job-id> ...]
#   kaggle kernels push -p tools/kaggle/kernel_concepts
#   kaggle kernels status <kaggle-user>/wildbond-concepts
#   kaggle kernels output <kaggle-user>/wildbond-concepts -p concepts/kaggle      (boards/<id>.png + every image)
#
# A job id is a file name in tools/concepts without .json (e.g. pebblehorn_t2i). Jobs alternate between the two
# GPUs; each GPU runs its jobs one after another (one SDXL pipeline per GPU at a time).
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONCEPTS = HERE.parent / "concepts"
OUT = HERE / "kernel_concepts"

# Pins that worked on Kaggle's py3.13 image (CLAUDE.md, 2026-10-29). BiRefNet's remote code needs kornia/einops/timm.
PIP = "diffusers==0.35.2 transformers==4.57.6 accelerate kornia einops timm"

SHIM = '''# Stand-in for mesh-forge's core module: only the BiRefNet cut-out that tools/concepts/sdxl.py imports.
import numpy as np
import torch
from PIL import Image


def _birefnet_gpu():
    from torchvision import transforms
    from transformers import AutoModelForImageSegmentation
    net = AutoModelForImageSegmentation.from_pretrained("ZhengPeng7/BiRefNet", trust_remote_code=True)
    net = net.to("cuda").half().eval()
    tf = transforms.Compose([transforms.Resize((1024, 1024)), transforms.ToTensor(),
                             transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])])

    def cut(img):
        x = tf(img.convert("RGB")).unsqueeze(0).to("cuda").half()
        with torch.no_grad():
            p = net(x)[-1].sigmoid().float().cpu()[0, 0].numpy()
        return Image.fromarray((p * 255).astype(np.uint8)).resize(img.size, Image.BILINEAR)
    return cut


def _upscaler():
    raise RuntimeError("no upscaler on Kaggle: only needed for 512 px Era3D views, not concept boards")
'''


def cell(kind, src):
    c = {"cell_type": kind, "metadata": {}, "source": src}
    if kind == "code":
        c.update(execution_count=None, outputs=[])
    return c


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__ or "usage: make_concepts_notebook.py <kaggle-user> <job-id> ...")
    user, ids = sys.argv[1], sys.argv[2:]
    jobs = {i: json.loads((CONCEPTS / f"{i}.json").read_text(encoding="utf-8")) for i in ids}
    sdxl = (CONCEPTS / "sdxl.py").read_text(encoding="utf-8")
    split = [ids[0::2], ids[1::2]]

    cells = [
        cell("markdown", f"# Wildbond concept boards\n{len(ids)} boards: {', '.join(ids)}"),
        cell("code", f"!pip install -q {PIP}"),
        cell("code", "\n".join([
            "import json, os, pathlib",
            "W = pathlib.Path('/kaggle/working'); T = pathlib.Path('/tmp/wb')",
            "(T / 'mf' / 'meshforge').mkdir(parents=True, exist_ok=True); (T / 'jobs').mkdir(exist_ok=True)",
            f"(T / 'sdxl.py').write_text({sdxl!r})",
            f"(T / 'mf' / 'meshforge' / '__init__.py').write_text('')",
            f"(T / 'mf' / 'meshforge' / 'core.py').write_text({SHIM!r})",
            f"JOBS = {json.dumps(jobs)}",
            "for k, v in JOBS.items(): (T / 'jobs' / f'{k}.json').write_text(json.dumps(v))",
            f"SPLIT = {json.dumps(split)}",
            "print('ready', len(JOBS), 'jobs', [len(s) for s in SPLIT])",
        ])),
        cell("code", "\n".join([
            "# Download every model once before the two GPUs start, so they don't race on the HF cache.",
            "from huggingface_hub import snapshot_download",
            "snapshot_download('stabilityai/stable-diffusion-xl-base-1.0', allow_patterns=['unet/*fp16*', 'unet/config.json', 'scheduler/*'])",
            "snapshot_download('stabilityai/sdxl-turbo', allow_patterns=['*.json', '*.txt', 'text_encoder*/*fp16*', 'tokenizer*/*'])",
            "snapshot_download('madebyollin/sdxl-vae-fp16-fix')",
            "snapshot_download('ZhengPeng7/BiRefNet')",
        ])),
        cell("code", "\n".join([
            "# One background runner per GPU; each does its jobs in order and logs to /kaggle/working/logs.",
            "import subprocess, sys, time",
            "(W / 'logs').mkdir(exist_ok=True)",
            "procs = []",
            "for gpu, ids in enumerate(SPLIT):",
            "    if not ids: continue",
            "    cmd = ' && '.join(f'{sys.executable} {T}/sdxl.py gen {T}/jobs/{i}.json {W}/out/{i}' for i in ids)",
            "    env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(gpu), MESHFORGE=str(T / 'mf'))",
            "    procs.append(subprocess.Popen(cmd, shell=True, env=env, stdout=open(W / 'logs' / f'gpu{gpu}.log', 'w'), stderr=subprocess.STDOUT))",
            "t0 = time.time()",
            "while any(p.poll() is None for p in procs):",
            "    time.sleep(120)",
            "    made = sum(1 for _ in (W / 'out').rglob('*_raw.png')) if (W / 'out').exists() else 0",
            "    print(f'{(time.time() - t0) / 60:.0f} min: {made} images', flush=True)",
            "print('exit codes', [p.returncode for p in procs])",
            "for g in range(len(procs)): print((W / 'logs' / f'gpu{g}.log').read_text()[-3000:])",
        ])),
        cell("code", "\n".join([
            "# Boards side by side for picking: boards/<job>.png (rows A-D = the four takes, columns = seeds).",
            "import shutil",
            "(W / 'boards').mkdir(exist_ok=True)",
            "for b in sorted((W / 'out').glob('*/board.png')):",
            "    shutil.copy(b, W / 'boards' / f'{b.parent.name}.png')",
            "print(sorted(p.name for p in (W / 'boards').iterdir()))",
        ])),
    ]
    nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}},
          "nbformat": 4, "nbformat_minor": 5}
    OUT.mkdir(exist_ok=True)
    (OUT / "concepts.ipynb").write_text(json.dumps(nb, indent=1), encoding="utf-8")
    meta = {"id": f"{user}/wildbond-concepts", "title": "wildbond-concepts", "code_file": "concepts.ipynb",
            "language": "python", "kernel_type": "notebook", "is_private": True, "enable_gpu": True,
            "enable_internet": True, "machine_shape": "NvidiaTeslaT4", "dataset_sources": [],
            "competition_sources": [], "kernel_sources": []}
    (OUT / "kernel-metadata.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print(f"wrote {OUT} ({len(ids)} jobs, GPU0 {len(split[0])} / GPU1 {len(split[1])})")


if __name__ == "__main__":
    main()
