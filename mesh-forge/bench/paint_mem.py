"""C3: memory of the Paint 2.1 process over time (its private bytes + system commit + free RAM), on a run's mesh.
  .venv/Scripts/python.exe bench/paint_mem.py <run> [extra paint21.py args]
Writes <run>/paint_mem/ (paint output) and prints peaks plus the stage at each peak."""
import ctypes
import subprocess
import sys
import threading
import time
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "bench"))


class PerfInfo(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_ulong)] + [(n, ctypes.c_size_t) for n in (
        "CommitTotal", "CommitLimit", "CommitPeak", "PhysicalTotal", "PhysicalAvailable", "SystemCache",
        "KernelTotal", "KernelPaged", "KernelNonpaged", "PageSize")] + [(n, ctypes.c_ulong) for n in "HPT"]


def commit():
    pi = PerfInfo(cb=ctypes.sizeof(PerfInfo))
    ctypes.windll.psapi.GetPerformanceInfo(ctypes.byref(pi), pi.cb)
    return pi.CommitTotal * pi.PageSize / 1e9, 100 * pi.CommitTotal / pi.CommitLimit


run = Path(sys.argv[1]).resolve()
c0, p0 = commit()
print(f"idle commit {c0:.1f} GB ({p0:.0f}%), free RAM {psutil.virtual_memory().available / 1e9:.1f} GB")
proc = subprocess.Popen([sys.executable, str(ROOT / "meshforge" / "paint21.py"), str(run / "mesh.glb"),
                         str(run / "prepared.png"), str(run / "paint_mem"), *sys.argv[2:]],
                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
t0, stage, rows = time.time(), ["start"], []


def read_err():
    for line in proc.stderr:
        line = line.strip()
        if line.startswith("PAINT"):
            print(line, flush=True)
        if line and "it/s]" not in line and "s/it]" not in line:
            stage[0] = line[:60]


threading.Thread(target=read_err, daemon=True).start()
pp = psutil.Process(proc.pid)
while proc.poll() is None:
    try:  # the venv's python.exe is a launcher: the real interpreter is its child
        priv = sum(q.memory_info().private for q in [pp, *pp.children(recursive=True)]) / 1e9
    except psutil.Error:
        continue
    c, pct = commit()
    rows.append((time.time() - t0, priv, c, pct, psutil.virtual_memory().available / 1e9, stage[0]))
    time.sleep(0.5)
out = proc.stdout.read().strip().splitlines()
print("result:", out[-1] if out else "?")
for r in rows[::20]:
    print(f"  {r[0]:5.0f} s  private {r[1]:5.1f} GB  commit {r[3]:4.0f}%  free {r[4]:4.1f} GB  {r[5]}")
for key, name in ((1, "paint private"), (3, "system commit %"), (4, "free RAM (min)")):
    r = (min if key == 4 else max)(rows, key=lambda r: r[key])
    print(f"{name}: {r[key]:.1f} at {r[0]:.0f} s ({r[5]})")
