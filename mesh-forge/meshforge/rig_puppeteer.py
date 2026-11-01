"""Auto-rigging experiment: Puppeteer (Apache-2.0) predicts a skeleton, then per-vertex skinning weights, for a mesh.
Upstream wants Linux + flash-attn + torch_scatter + torchrun/NCCL; here the skeleton model uses plain attention,
torch_scatter's scatter_mean/max are plain PyTorch, and the skinning model runs without DDP.
Runs in its own venv (torch via a .pth file from the main venv):
  third_party/Puppeteer/.venv/Scripts/python.exe meshforge/rig_puppeteer.py <mesh.glb|obj> <out_dir> --stage skeleton, then the same with --stage skin
(separate processes: both halves have their own "utils" package).
Writes <name>.obj (the mesh it rigged), skeleton/<name>_pred.txt (joints + hierarchy, RigNet format) and
final/<name>.txt (+ skin lines). Weights: see third_party/Puppeteer/{skeleton,skinning}/download.py (4 files used)."""
import argparse
import os
import runpy
import sys
import time
import types
from pathlib import Path

import torch
import trimesh

ROOT = Path(__file__).resolve().parent.parent
PUP = ROOT / "third_party" / "Puppeteer"
ap = argparse.ArgumentParser()
ap.add_argument("mesh")
ap.add_argument("out")
ap.add_argument("--stage", choices=["skeleton", "skin"], required=True)
a = ap.parse_args()
out = Path(a.out).resolve()
src = Path(a.mesh).resolve()
name = src.stem
(out / "mesh").mkdir(parents=True, exist_ok=True)
obj = out / "mesh" / f"{name}.obj"
if not obj.exists():
    m = trimesh.load(str(src), force="mesh")
    m.merge_vertices(merge_tex=True, merge_norm=True)
    trimesh.Trimesh(m.vertices, m.faces).export(str(obj))


def scatter(src, index, dim=-1, out=None, dim_size=None, reduce="mean"):
    dim = dim % src.dim()
    if index.dim() < src.dim():  # torch_scatter broadcasts a 1-D index along `dim`
        shape = [1] * src.dim()
        shape[dim] = -1
        index = index.view(shape)
    index = index.expand_as(src)
    if out is not None:  # torch_scatter: out is a zero buffer that fixes the output size
        size = list(out.shape)
    else:
        size = list(src.shape)
        size[dim] = dim_size if dim_size is not None else int(index.max()) + 1
    res = torch.zeros(size, dtype=src.dtype, device=src.device)
    return res.scatter_reduce_(dim, index, src, reduce, include_self=False)


ts = types.ModuleType("torch_scatter")
ts.scatter_mean = lambda src, index, dim=-1, out=None, dim_size=None: scatter(src, index, dim, out, dim_size, "mean")
ts.scatter_max = lambda src, index, dim=-1, out=None, dim_size=None: (scatter(src, index, dim, out, dim_size, "amax"),
                                                                      None)
sys.modules["torch_scatter"] = ts
# the checkpoints carry numpy training metadata; allow just those types (torch.load stays weights_only)
import numpy as np  # noqa: E402

import typing  # noqa: E402
from collections import defaultdict  # noqa: E402

import omegaconf  # noqa: E402
from omegaconf.base import ContainerMetadata, Metadata  # noqa: E402
from omegaconf.nodes import AnyNode  # noqa: E402

torch.serialization.add_safe_globals([(np.core.multiarray.scalar, "numpy.core.multiarray.scalar"), np.dtype,
                                      type(np.dtype("float64")), type(np.dtype("int64")), type(np.dtype("float32")),
                                      omegaconf.ListConfig, omegaconf.DictConfig, ContainerMetadata, Metadata,
                                      AnyNode, typing.Any, defaultdict, dict, list, int, argparse.Namespace])


def run(folder, script, argv):
    os.chdir(PUP / folder)
    sys.path.insert(0, str(PUP / folder))
    sys.argv = [script] + argv
    runpy.run_path(script, run_name="__main__")


t0 = time.time()
if a.stage == "skeleton":
    import torch.nn.functional as F
    import transformers.models.opt.modeling_opt as mo
    from transformers.modeling_utils import PreTrainedModel

    # Puppeteer's OPT only runs in flash-attention mode. Keep that mode, skip the "is flash-attn installed" check,
    # and give OPT's flash path the same maths in PyTorch SDPA: causal (bottom-right, as flash-attn >= 2.1) + padding
    def flash_forward(q, k, v, attention_mask, query_length, dropout=0.0, is_causal=True, **kw):
        q, k, v = (t.transpose(1, 2) for t in (q, k, v))  # (B, S, H, D) -> (B, H, S, D)
        sq, sk = q.shape[2], k.shape[2]
        mask = torch.ones(sq, sk, dtype=torch.bool, device=q.device).tril(sk - sq) if is_causal else None
        if attention_mask is not None:  # (B, sk), 1 = real token
            pad = attention_mask[:, None, None, -sk:].bool()
            mask = pad if mask is None else mask & pad
        return F.scaled_dot_product_attention(q, k, v, attn_mask=mask).transpose(1, 2)

    mo._flash_attention_forward = flash_forward
    PreTrainedModel._check_and_enable_flash_attn_2 = classmethod(
        lambda cls, config, *args, **kw: (setattr(config, "_attn_implementation", "flash_attention_2"), config)[1])
    pw = types.ModuleType("data_utils.pyrender_wrapper")  # pyrender: only used for --save_render previews
    pw.PyRenderWrapper = None
    sys.modules["data_utils.pyrender_wrapper"] = pw
    run("skeleton", "demo.py", ["--input_path", str(obj), "--pretrained_weights",
                                "skeleton_ckpts/puppeteer_skeleton_w_diverse_pose.pth", "--output_dir", str(out),
                                "--save_name", "skeleton", "--input_pc_num", "8192", "--apply_marching_cubes",
                                "--joint_token", "--seq_shuffle"])
    print(f"SKELETON done {time.time() - t0:.1f}s peak {torch.cuda.max_memory_allocated() / 1e9:.2f} GB", flush=True)

if a.stage == "skin":
    import torch.nn as nn

    class NoDDP(nn.Module):  # single GPU: skip DistributedDataParallel (needs an NCCL process group)
        def __init__(self, module, **kw):
            super().__init__()
            self.module = module

    torch.nn.parallel.DistributedDataParallel = NoDDP
    import importlib.machinery

    boto3 = types.ModuleType("boto3")  # PartField imports it for S3 uploads only
    boto3.__spec__ = importlib.machinery.ModuleSpec("boto3", None)  # transformers probes find_spec("boto3")
    sys.modules["boto3"] = boto3
    skel = out / "skeletons"
    skel.mkdir(exist_ok=True)
    (skel / f"{name}.txt").write_text((out / "skeleton" / f"{name}_pred.txt").read_text())
    sys.path.insert(0, str(PUP / "skinning"))
    os.chdir(PUP / "skinning")
    import utils.misc as misc

    _init = misc.init_distributed_mode

    def init(args):
        _init(args)
        args.gpu = 0

    misc.init_distributed_mode = init
    torch.cuda.reset_peak_memory_stats()
    t1 = time.time()
    run("skinning", "main.py", ["--num_workers", "0", "--batch_size", "1", "--generate", "--save_skin_npy",
                                "--pretrained_weights", "skinning_ckpts/puppeteer_skin_w_diverse_pose_depth1.pth",
                                "--input_skel_folder", str(skel), "--mesh_folder", str(out / "mesh"),
                                "--post_filter", "--depth", "1", "--save_folder", str(out / "skin")])
    print(f"SKIN done {time.time() - t1:.1f}s peak {torch.cuda.max_memory_allocated() / 1e9:.2f} GB", flush=True)
