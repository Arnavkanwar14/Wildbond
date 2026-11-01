"""DeepMesh experiment: an autoregressive "artist mesh" generator (0.5B, Apache-2.0) that rebuilds a clean low-poly
triangle mesh from a point cloud sampled off our high-poly. Upstream needs Linux + flash-attn/xformers/apex kernels;
here each kernel is swapped for the same maths in plain PyTorch, and it runs on one GPU without torchrun/DDP.
  python bench/deepmesh_run.py <mesh.glb> <out_dir> [--steps 90000] [--temperature 0.5] [--seed 0]
Weights: models/deepmesh/pytorch_model.bin (zzzrw/DeepMesh). Writes deepmesh.obj + prints one JSON line."""
import argparse
import importlib.machinery
import json
import os
import sys
import time
import types
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
import trimesh

ROOT = Path(__file__).resolve().parent.parent
DM = ROOT / "third_party" / "DeepMesh"
ap = argparse.ArgumentParser()
ap.add_argument("mesh")
ap.add_argument("out")
ap.add_argument("--steps", type=int, default=90000)
ap.add_argument("--temperature", type=float, default=0.5)
ap.add_argument("--seed", type=int, default=0)
a = ap.parse_args()
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
src = Path(a.mesh).resolve()
t0 = time.time()


def stub(name, **attrs):
    m = types.ModuleType(name)
    m.__spec__ = importlib.machinery.ModuleSpec(name, None)  # transformers probes find_spec("flash_attn")
    m.__dict__.update(attrs)
    sys.modules[name] = m
    return m


def flash_attn_func(q, k, v, dropout_p=0.0, softmax_scale=None, causal=False):
    # flash-attn layout is (B, S, H, D); its causal mask is aligned bottom-right when q is shorter than k (KV cache)
    q, k, v = (t.transpose(1, 2) for t in (q, k, v))
    sq, sk = q.shape[2], k.shape[2]
    mask = torch.ones(sq, sk, dtype=torch.bool, device=q.device).tril(sk - sq) if causal and sq > 1 else None
    return F.scaled_dot_product_attention(q, k, v, attn_mask=mask, scale=softmax_scale).transpose(1, 2)


class SwiGLU(torch.nn.Module):  # xformers.ops.SwiGLU with _pack_weights=False: same parameter names
    def __init__(self, in_features, hidden_features, out_features=None, bias=True, _pack_weights=True):
        super().__init__()
        self.w1 = torch.nn.Linear(in_features, hidden_features, bias=bias)
        self.w2 = torch.nn.Linear(in_features, hidden_features, bias=bias)
        self.w3 = torch.nn.Linear(hidden_features, out_features or in_features, bias=bias)

    def forward(self, x):
        return self.w3(F.silu(self.w1(x)) * self.w2(x))


def apply_rotary(x1, x2, cos, sin, o1, o2, conj):  # flash-attn's rotary_emb kernel
    sin = -sin if conj else sin
    r1, r2 = x1 * cos - x2 * sin, x1 * sin + x2 * cos
    o1.copy_(r1)
    o2.copy_(r2)


stub("flash_attn", flash_attn_func=flash_attn_func)
xf = stub("xformers")
xf.ops = stub("xformers.ops", SwiGLU=SwiGLU)
stub("rotary_emb", apply_rotary=apply_rotary)
stub("dropout_layer_norm")
stub("xentropy_cuda_lib")
stub("open3d")
if "lightning" not in sys.modules:
    try:
        import lightning  # noqa: F401
    except ImportError:
        stub("lightning")
        stub("lightning.fabric")
        stub("lightning.fabric.loggers", CSVLogger=object)

sys.path.insert(0, str(DM))
os.chdir(DM)  # miche/shapevae-256.yaml is loaded by relative path
stub("lit_gpt").__path__ = [str(DM / "lit_gpt")]  # skip its __init__: only a "lightning nightly" version check
import lit_gpt.model  # noqa: F401  (first, as its __init__ does: config.py and model.py import each other)
import lit_gpt.model_cache as mc
import lit_gpt.rmsnorm as rn
from lit_gpt.model_cache import Config, GPTCache
from sft.datasets.data_utils import to_mesh
from sft.datasets.dataset import sample_pc
from sft.datasets.serializaiton import deserialize

mc.FlashAttention2Available = True
rn.FusedRMSNorm.forward = lambda self, x: (x.float() * torch.rsqrt(x.float().pow(2).mean(-1, keepdim=True) + self.eps)
                                           ).to(x.dtype) * self.weight
import sample as dm_sample  # its ar_sample_kvcache loop; the rest of sample.py only runs under __main__

torch.manual_seed(a.seed)
np.random.seed(a.seed)
# DeepMesh expects the shape centred with its longest half-extent ~0.95 (like its examples)
m = trimesh.load(str(src), force="mesh")
m.merge_vertices(merge_tex=True, merge_norm=True)
center = m.bounds.mean(0)
scale = 0.95 / np.abs(m.vertices - center).max()
v = (m.vertices - center) * scale
pc = torch.tensor(sample_pc(v, m.faces, pc_num=16384, with_normal=True))[None].cuda()

config = Config.from_name("Diff_LLaMA_551M")
config.padded_vocab_size = (2 * 4 ** 3) + (8 ** 3) + (16 ** 3) + 1 + 1
config.block_size = 270000
model = GPTCache(config)
state = torch.load(str(ROOT / "models" / "deepmesh" / "pytorch_model.bin"), map_location="cpu", weights_only=False,
                   mmap=True)
missing, unexpected = model.load_state_dict(state, strict=False)
del state
print("missing", len(missing), missing[:5], "unexpected", len(unexpected), unexpected[:5], flush=True)
model = model.to("cuda", torch.bfloat16).eval()
t1 = time.time()
with torch.inference_mode():
    ids, last = dm_sample.ar_sample_kvcache(model, prompt=torch.tensor([[4736]], device="cuda"), pc=pc,
                                            window_size=9000, temperature=a.temperature, context_length=a.steps)
code = ids[0][1:]
end = (code >= 4737).nonzero()
code = (code[: end[0, 0].item()] if end.numel() else code).cpu().numpy().astype(np.int64)
verts = deserialize(code)[..., [2, 1, 0]]
faces = torch.arange(1, len(verts) + 1).view(-1, 3)
mesh = to_mesh(verts, faces, transpose=False, post_process=True)
mesh.vertices = mesh.vertices / scale + center  # back to the input's frame
mesh.export(str(out / "deepmesh.obj"))
print(json.dumps({"ok": True, "faces": len(mesh.faces), "vertices": len(mesh.vertices), "tokens": int(last),
                  "finished": bool(end.numel()), "gen_seconds": round(time.time() - t1, 1),
                  "seconds": round(time.time() - t0, 1),
                  "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2)}))
