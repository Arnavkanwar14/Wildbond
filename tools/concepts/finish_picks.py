# Everything that happens to a concept once Arnav picks it, for several picks in one GPU job (Arnav, 2026-10-28:
# "i'll select all at once"): approve it into assets/concepts/, run the forge-ready gate, make its multi-view
# turnaround with mesh-forge's Era3D, and clean/upscale those views.
#   mesh-forge/.venv/Scripts/python.exe tools/concepts/finish_picks.py galefang=concepts/galefang_t2i/B37.png ...
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MF = Path("C:/Users/Arnav/Projects/mesh-forge")
PY = str(MF / ".venv/Scripts/python.exe")
ERA3D_PY = str(MF / "third_party/Era3D/.venv/Scripts/python.exe")
A = ROOT / "assets" / "concepts"

summary = {}
for arg in sys.argv[1:]:
    cid, src = arg.split("=", 1)
    src = (ROOT / src) if not Path(src).is_absolute() else Path(src)
    shutil.copy(src, A / f"{cid}.png")
    shutil.copy(src.with_name(src.stem + "_rgba.png"), A / f"{cid}_rgba.png")
    gate = subprocess.run([PY, str(ROOT / "tools/concepts/forge_ready.py"), cid], capture_output=True, text=True)
    print(gate.stdout.strip())
    verdict = json.loads(gate.stdout.strip().splitlines()[-1])[cid]
    out = ROOT / "concepts" / f"{cid}_views"
    shutil.rmtree(out, ignore_errors=True)
    subprocess.run([ERA3D_PY, "bench/era3d_views.py", str(A / f"{cid}_rgba.png"), str(out)], cwd=MF, check=True)
    views = sorted(str(p) for p in out.glob("view_*.png"))
    subprocess.run([PY, str(ROOT / "tools/concepts/sdxl.py"), "clean", *views], check=True)
    summary[cid] = {"forge_ready": verdict, "turnaround": str(out / "clean" / "turnaround.png")}
print(json.dumps(summary, indent=1))
