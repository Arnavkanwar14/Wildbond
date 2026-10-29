# Runs forge_test.ipynb's own cells (shared code, single view, multi-view, paint, times) on this laptop, so the
# Kaggle run and the local run are the same code (Arnav, 2026-10-29: "do the same one on my device and compare").
# Skips the Kaggle install/build cells: mesh-forge's venv already has Hunyuan3D-2 and its extensions.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/local_test.py
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "out_local"
OUT.mkdir(exist_ok=True)
sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge/third_party/Hunyuan3D-2")

T0 = time.time(); TIMES = {}
def tick(name, t): TIMES[name] = round(time.time() - t, 1); print(f"[{name}] {TIMES[name]} s", flush=True)

ns = {"T0": T0, "TIMES": TIMES, "tick": tick, "time": time, "os": os, "IN": (HERE / "inputs").as_posix()}
cells = [c["source"] for c in json.load(open(HERE / "forge_test.ipynb", encoding="utf-8"))["cells"] if c["cell_type"] == "code"]
for src in cells[3:]:  # 0 = Kaggle inputs, 1 = install, 2 = build extensions
    src = src.replace("/kaggle/working/out", OUT.as_posix()).replace("/kaggle/working/wildbond_out", (HERE / "wildbond_out_local").as_posix())
    exec("\n".join(l for l in src.split("\n") if not l.lstrip().startswith(("!", "%"))), ns)
