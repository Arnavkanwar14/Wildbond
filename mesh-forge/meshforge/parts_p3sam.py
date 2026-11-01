"""Part segmentation: Hunyuan3D-Part's P3-SAM splits a mesh into parts (head, limbs, wings...) and writes a
per-face part id. Upstream wants Linux + flash-attn + torch_scatter; here Sonata runs its own non-flash attention path
and torch_scatter.segment_csr is plain PyTorch. spconv comes from the spconv-cu126 wheel (works on Blackwell).
Runs in its own venv (torch via a .pth file from the main venv):
  third_party/Hunyuan3D-Part/.venv/Scripts/python.exe meshforge/parts_p3sam.py <mesh.glb> <out_dir> [--post 1]
core.quad_remesh uses the "head" it reports (centre + radius) to give the face denser quads.
Weights: models/p3sam/p3sam/p3sam.safetensors (tencent/Hunyuan3D-Part), models/sonata/sonata.pth (facebook/sonata).
Writes parts.glb (faces coloured by part), face_ids.npy, and prints one JSON line ("PARTS {...}")."""
import argparse
import json
import os
import sys
import time
import types
from pathlib import Path

import numpy as np
import torch
import trimesh

ROOT = Path(__file__).resolve().parent.parent
HP = ROOT / "third_party" / "Hunyuan3D-Part"
ap = argparse.ArgumentParser()
ap.add_argument("mesh")
ap.add_argument("out")
ap.add_argument("--post", type=int, default=1, help="merge tiny parts into neighbours")
ap.add_argument("--seed", type=int, default=42)
ap.add_argument("--timers", action="store_true", help="print P3-SAM's per-step timings")
a = ap.parse_args()
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
src = Path(a.mesh).resolve()
t0 = time.time()


def segment_csr(src, indptr, reduce="sum"):  # torch_scatter.segment_csr along dim 0
    seg = torch.repeat_interleave(torch.arange(len(indptr) - 1, device=src.device), indptr.diff())
    res = torch.zeros((len(indptr) - 1, *src.shape[1:]), dtype=src.dtype, device=src.device)
    if reduce in ("sum", "add"):
        return res.index_add_(0, seg, src)
    return res.index_reduce_(0, seg, src, {"mean": "mean", "max": "amax", "min": "amin"}[reduce], include_self=False)


sys.modules["torch_scatter"] = types.ModuleType("torch_scatter")
sys.modules["torch_scatter"].segment_csr = segment_csr

sys.path.insert(0, str(HP / "P3-SAM"))
sys.path.insert(0, str(HP / "P3-SAM" / "demo"))
sys.path.insert(0, str(HP / "XPart" / "partgen"))
from models import sonata  # noqa: E402  (XPart/partgen/models/sonata)

_load = sonata.load
# local weights, and Sonata's built-in non-flash attention (no flash-attn on Windows)
sonata.load = lambda name="sonata", repo_id=None, download_root=None, custom_config=None, ckpt_only=False: _load(
    str(ROOT / "models" / "sonata" / "sonata.pth"), custom_config={**(custom_config or {}), "enable_flash": False},
    ckpt_only=ckpt_only)
import auto_mask  # noqa: E402

auto_mask.Timer.STATE = a.timers
auto_mask.set_seed(a.seed)
am = auto_mask.AutoMask(str(ROOT / "models" / "p3sam" / "p3sam" / "p3sam.safetensors"))
mesh = trimesh.load(str(src), force="mesh")
t1 = time.time()
aabb, face_ids, mesh = am.predict_aabb(mesh, save_path=str(out), post_process=bool(a.post), save_mid_res=False,
                                       show_info=False, seed=a.seed, is_parallel=False,
                                       # 400 prompts x 100k points. 4 per batch peaks at 6.9 GB, which with the
                                       # desktop overflows the 8 GB into shared memory: 14 min on the ghoul. 2 per
                                       # batch peaks at 3.8 GB: 1 min, same parts (fewer prompts or points lose the
                                       # ghoul's head)
                                       prompt_bs=2)
np.save(out / "face_ids.npy", face_ids)
rng = np.random.default_rng(0)
ids = np.unique(face_ids)
palette = {i: rng.integers(40, 255, 3) for i in ids}
colours = np.array([palette[i] if i >= 0 else (0, 0, 0) for i in face_ids], dtype=np.uint8)
seg = trimesh.Trimesh(mesh.vertices, mesh.faces, process=False)
seg.visual.face_colors = np.c_[colours, np.full(len(colours), 255, np.uint8)]
seg.export(str(out / "parts.glb"))
sizes = np.bincount(face_ids[face_ids >= 0])
# head = the highest part that isn't flat (wings, fins and a long body+tail come out flat; heads are round)
head, area = None, mesh.area_faces
for i in ids[ids >= 0]:
    f = face_ids == i
    v = mesh.vertices[np.unique(mesh.faces[f])]
    if area[f].sum() < 0.03 * area.sum() or len(v) < 10:
        continue
    std = np.sqrt(np.maximum(np.linalg.eigvalsh(np.cov(v.T)), 0))
    c = v.mean(0)
    if std[0] / std[2] >= 0.3 and (head is None or c[1] > head["center"][1]):
        head = {"center": c.tolist(), "radius": float(np.percentile(np.linalg.norm(v - c, axis=1), 90))}
print("PARTS " + json.dumps({"head": head, "ok": True, "parts": int((ids >= 0).sum()), "unlabelled_faces": int((face_ids < 0).sum()),
                  "biggest_parts": sorted(sizes.tolist(), reverse=True)[:12], "seg_seconds": round(time.time() - t1, 1),
                  "seconds": round(time.time() - t0, 1),
                  "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2)}))
