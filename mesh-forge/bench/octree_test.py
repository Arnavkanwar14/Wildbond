"""F3: shape detail vs octree resolution, on a finished run's cached views (shape stage only, same seed).
  .venv/Scripts/python.exe bench/octree_test.py <run> [380:100000 512:100000 ...]
Writes <run>/octree/mesh_<octree>_<faces>.glb and prints seconds, peak VRAM (device-wide, desktop included) and
peak Windows commit per setting. Tripwire: commit > 90% or VRAM > 7.8 GB = drop the setting; the watcher kills the
process at 95% commit so the machine never pages to a halt."""
import ctypes
import json
import os
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import torch  # noqa: E402
from PIL import Image  # noqa: E402

from meshforge import core  # noqa: E402


class PerfInfo(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong)] + [(n, ctypes.c_size_t) for n in (
        "CommitTotal", "CommitLimit", "CommitPeak", "PhysicalTotal", "PhysicalAvailable", "SystemCache", "KernelTotal",
        "KernelPaged", "KernelNonpaged", "PageSize")] + [(n, ctypes.c_ulong) for n in ("Handles", "Processes", "Threads")]


def commit_pct():
    pi = PerfInfo()
    pi.cb = ctypes.sizeof(pi)
    ctypes.windll.psapi.GetPerformanceInfo(ctypes.byref(pi), pi.cb)
    return 100 * pi.CommitTotal / pi.CommitLimit


peak = {"commit": 0.0, "vram": 0.0}


def watch():
    while True:
        c = commit_pct()
        free, total = torch.cuda.mem_get_info()
        peak["commit"] = max(peak["commit"], c)
        peak["vram"] = max(peak["vram"], (total - free) / 1e9)
        if c > 95:
            print(f"ABORT commit {c:.0f}%", flush=True)
            os._exit(3)
        time.sleep(0.25)


run = Path(sys.argv[1]).resolve()
settings = [tuple(map(int, a.split(":"))) for a in sys.argv[2:]] or [(380, 100000), (512, 100000), (512, 200000)]
out = run / "octree"
out.mkdir(exist_ok=True)
views = {"front": Image.open(run / "prepared.png")}
for k, az in (("left", 90), ("back", 180), ("right", 270)):
    views[k] = core.cut_out(Image.open(run / f"view_{az}.png"))
threading.Thread(target=watch, daemon=True).start()
for oc, faces in settings:
    peak.update(commit=commit_pct(), vram=0.0)
    t0 = time.time()
    m = core.image_to_mesh_hunyuan(views, out / f"mesh_{oc}_{faces}.glb", faces, octree=oc)
    print("OCTREE " + json.dumps({"octree": oc, "faces": faces, "seconds": round(time.time() - t0, 1),
                                  "peak_vram_gb": round(peak["vram"], 2), "peak_commit_pct": round(peak["commit"], 1),
                                  "out_faces": len(m.faces)}), flush=True)
