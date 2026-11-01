"""C2: where the 2mv shape stage spends its time, and faster volume decoders, on a finished run's cached views.
  .venv/Scripts/python.exe bench/shape_profile.py <run> [base hier flashvdm chunks=32000 ...]
Samples once (same seed / steps as forge; latents saved to <run>/shape_profile/latents.pt and reused), then decodes
the same latents with each setting (octree 380) and runs our clean-up. Per setting: decode + surface extraction
seconds, clean-up seconds, peak device VRAM (desktop included; > ~8.0 GB = spill into shared memory), and how far
the mesh is from the first setting's (mean / 99th percentile surface distance, % of the model size).
Writes <run>/shape_profile/mesh_<setting>.glb."""
import json
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np  # noqa: E402
import torch  # noqa: E402
from scipy.spatial import cKDTree  # noqa: E402
from PIL import Image  # noqa: E402

from meshforge import core  # noqa: E402

run = Path(sys.argv[1]).resolve()
settings = sys.argv[2:] or ["base", "hier", "flashvdm"]
out = run / "shape_profile"
out.mkdir(exist_ok=True)
peak = {"vram": 0.0}


def watch():
    while True:
        free, total = torch.cuda.mem_get_info()
        peak["vram"] = max(peak["vram"], (total - free) / 1e9)
        time.sleep(0.1)


lat_file = out / "latents.pt"
if not lat_file.exists():
    views = {"front": Image.open(run / "prepared.png")}
    for k, az in (("left", 90), ("back", 180), ("right", 270)):
        views[k] = core.cut_out(Image.open(run / f"view_{az}.png"))
pipe = core.load_hunyuan(mv=True)
threading.Thread(target=watch, daemon=True).start()
if lat_file.exists():
    latents = torch.load(lat_file).to(core.DEVICE)
else:
    t0 = time.time()
    latents = pipe(image=views, num_inference_steps=30, octree_resolution=380, num_chunks=8000,
                   generator=torch.manual_seed(0), output_type="latent")
    torch.save(latents.cpu(), lat_file)
    print("PROFILE " + json.dumps({"setting": "sampling", "seconds": round(time.time() - t0, 1),
                                   "peak_vram_gb": round(peak["vram"], 2)}), flush=True)
ref = None
for s in settings:
    if s == "hier":
        pipe.vae.enable_flashvdm_decoder(True, adaptive_kv_selection=False, mc_algo="mc")
    elif s == "flashvdm":
        pipe.vae.enable_flashvdm_decoder(True, adaptive_kv_selection=True, mc_algo="mc")
    else:
        pipe.vae.enable_flashvdm_decoder(False)
    chunks = int(s.split("=")[1]) if s.startswith("chunks=") else 8000
    core._free_gpu()
    peak["vram"] = 0.0
    torch.cuda.synchronize()
    t0 = time.time()
    try:
        with torch.inference_mode():
            raw = pipe._export(latents, "trimesh", 1.01, 0.0, chunks, 380, None)[0]
    except Exception as e:
        print("PROFILE " + json.dumps({"setting": s, "error": repr(e)[:300]}), flush=True)
        continue
    torch.cuda.synchronize()
    t1 = time.time()
    m = core.clean_shape(raw, 100000)
    m.export(str(out / f"mesh_{s}.glb"))
    row = {"setting": s, "decode_extract_s": round(t1 - t0, 1), "clean_s": round(time.time() - t1, 1),
           "peak_vram_gb": round(peak["vram"], 2), "faces": len(m.faces)}
    # nearest-point distance between dense surface samples, both ways (the floor is the sample spacing: the first
    # setting against a fresh sample of itself is printed as "noise")
    dense, pts = m.sample(200000), m.sample(30000)
    if ref is None:
        ref_tree, ref_pts, size = cKDTree(dense), pts, float(np.max(m.extents))
        d = ref_tree.query(m.sample(30000))[0] / size * 100
        row["noise_mean_pct"], row["noise_p99_pct"] = round(float(d.mean()), 3), round(float(np.percentile(d, 99)), 3)
        ref = m
    else:
        d = np.concatenate([ref_tree.query(pts)[0], cKDTree(dense).query(ref_pts)[0]]) / size * 100
        row["dist_mean_pct"], row["dist_p99_pct"] = round(float(d.mean()), 3), round(float(np.percentile(d, 99)), 3)
    print("PROFILE " + json.dumps(row), flush=True)
