"""Benchmark the full pipeline on fixed creature images, so every change is measured the same way.

  python bench/benchmark.py <out_dir> [--images a.png b.png] [-- extra forge.py args]
Runs `forge.py image <img> --texture --game --rig` per image (one at a time), samples memory every 2 s (VRAM via
nvidia-smi, system RAM free and committed memory via GetPerformanceInfo), renders mesh.glb and game.glb with
bench/blender_review.py, and writes <out_dir>/results.json plus one summary line per image."""
import argparse
import ctypes
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import psutil
import trimesh

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from meshforge.core import BLENDER  # noqa: E402

IMAGES = [ROOT / "compare" / f"test_{n}.png" for n in ("creature", "dragon", "monster")]


class PerfInfo(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong)] + [(n, ctypes.c_size_t) for n in (
        "CommitTotal", "CommitLimit", "CommitPeak", "PhysicalTotal", "PhysicalAvailable", "SystemCache",
        "KernelTotal", "KernelPaged", "KernelNonpaged", "PageSize")] + [
        (n, ctypes.c_ulong) for n in ("HandleCount", "ProcessCount", "ThreadCount")]


def commit_pct():
    pi = PerfInfo(cb=ctypes.sizeof(PerfInfo))
    ctypes.windll.psapi.GetPerformanceInfo(ctypes.byref(pi), pi.cb)
    return 100 * pi.CommitTotal / pi.CommitLimit


def vram_mb():
    out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                         capture_output=True, text=True).stdout
    return int(out.split()[0]) if out.strip() else 0


def pieces(glb):
    m = trimesh.load(str(glb), force="mesh")
    m.merge_vertices(merge_tex=True, merge_norm=True)  # UV seams would otherwise count as cuts
    return len(np.bincount(trimesh.graph.connected_component_labels(m.face_adjacency, len(m.faces)))), len(m.faces)


ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--images", nargs="+", default=[str(p) for p in IMAGES])
argv = sys.argv[1:]
extra = argv[argv.index("--") + 1:] if "--" in argv else []
a = ap.parse_args(argv[: argv.index("--")] if "--" in argv else argv)
out = Path(a.out).resolve()
out.mkdir(parents=True, exist_ok=True)
results = []
for img in a.images:
    name = Path(img).stem
    samples, done, job = [], threading.Event(), []

    def tree_private():
        """Private GB of the forge process itself and of everything it started (paint, Era3D, Blender...). The venv's
        python.exe is a launcher, so forge is the biggest process in the tree whose command line has forge.py."""
        try:
            procs = [psutil.Process(job[0].pid)] + psutil.Process(job[0].pid).children(recursive=True)
            mem = {q: q.memory_info().private / 1e9 for q in procs}
            main = max((q for q in procs if "forge.py" in " ".join(q.cmdline())), key=mem.get)
            return mem[main], sum(m for q, m in mem.items() if "forge.py" not in " ".join(q.cmdline()))
        except (psutil.Error, IndexError, ValueError):
            return 0.0, 0.0

    def sample():
        while not done.is_set():
            samples.append((time.time() - t0, vram_mb(), psutil.virtual_memory().available / 1e9, commit_pct(),
                            *tree_private()))
            time.sleep(2)

    t0 = time.time()
    th = threading.Thread(target=sample, daemon=True)
    th.start()
    p = subprocess.Popen([sys.executable, str(ROOT / "forge.py"), "image", img, "--texture", "--game", "--rig",
                          "--out", str(out / name), *extra], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding="utf-8", errors="replace", env={**os.environ, "HF_HUB_OFFLINE": "1"})
    job.append(p)
    stdout = []
    threading.Thread(target=lambda: stdout.extend(p.stdout), daemon=True).start()
    with open(out / f"{name}.log", "w", encoding="utf-8") as log:  # each line stamped with seconds since start,
        for line in p.stderr:  # so the memory samples can be matched to pipeline stages
            log.write(f"{time.time() - t0:7.0f} {line}")
    p.wait()
    done.set()
    th.join()
    stdout = "".join(stdout).strip()
    res = json.loads(stdout.splitlines()[-1]) if stdout else {"ok": False}
    (out / f"{name}_mem.csv").write_text(
        "seconds,vram_mb,ram_free_gb,commit_pct,forge_private_gb,children_private_gb\n" + "".join(
            f"{s:.0f},{v},{a:.2f},{c:.1f},{f:.2f},{k:.2f}\n" for s, v, a, c, f, k in samples))
    _, v, avail, commit, _, _ = np.array(samples).T if samples else ([0],) * 6
    row = {"image": name, "ok": res.get("ok", False), "minutes": round((time.time() - t0) / 60, 1),
           "peak_vram_gb": round(max(v) / 1024, 2), "min_ram_free_gb": round(min(avail), 2),
           "peak_commit_pct": round(max(commit), 1), "joints": res.get("joints")}
    if row["ok"]:
        run = Path(res["glb"]).parent
        row["mesh_pieces"], row["mesh_faces"] = pieces(run / "mesh.glb")
        row["game_tris"] = res.get("game_tris")
        row["game_mb"] = round((run / "game.glb").stat().st_size / 1e6, 1)
        row["rigged_mb"] = round((run / "game_rigged.glb").stat().st_size / 1e6, 1)
        for g in ("mesh", "game"):
            subprocess.run([BLENDER, "-b", "-P", str(ROOT / "bench" / "blender_review.py"), "--", str(run / f"{g}.glb"),
                            str(out / "renders" / f"{name}_{g}")], capture_output=True)
    else:
        row["error"] = res.get("error") or (out / f"{name}.log").read_text(encoding="utf-8").strip().splitlines()[-1:]
    print(json.dumps(row), flush=True)
    results.append(row)
(out / "results.json").write_text(json.dumps({"extra_args": extra, "results": results}, indent=1))
