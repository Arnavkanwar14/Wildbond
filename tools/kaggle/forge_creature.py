# One creature through mesh-forge, the same way on the laptop and on Kaggle (Arnav, 2026-10-29: "same quality on
# kaggle"): Hunyuan3D-2mv shape from creatures/<id>/ views (forge.py's defaults), then forge.py redo for Paint 2.1,
# face detail and the 15k game asset, plus the Puppeteer rig where it is set up (the laptop).
#   <mesh-forge python> tools/kaggle/forge_creature.py <creatures/id dir> <run dir> [--rig]
#   MESHFORGE=<mesh-forge folder> (default the laptop's)
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

MF = Path(os.environ.get("MESHFORGE", "C:/Users/Arnav/Projects/mesh-forge"))
sys.path.insert(0, str(MF))
from meshforge import core

src, run = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
run.mkdir(parents=True, exist_ok=True)
times = {}
t = time.time()
views = {k: Image.open(src / f"{k}.png") for k in ("front", "left", "back", "right") if (src / f"{k}.png").exists()}
shutil.copy(src / "prepared.png", run / "prepared.png")
shutil.copy(src / "prepared.png", run / "input.png")
mesh = core.image_to_mesh_hunyuan(views, run / "mesh.glb", 100000)  # 2mv: 30 steps, octree 380, seed 0
core.unload_models()
times["shape"] = round(time.time() - t, 1)
t = time.time()
r = subprocess.run([sys.executable, str(MF / "forge.py"), "redo", str(run), "--from", "texture", "--game", "15000",
                    *(["--rig"] if "--rig" in sys.argv else []), "--no-preview"], capture_output=True, text=True,
                   encoding="utf-8", errors="replace")
(run / "redo.log").write_text(r.stderr, encoding="utf-8")
times["texture+face+game" + ("+rig" if "--rig" in sys.argv else "")] = round(time.time() - t, 1)
result = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {"ok": False, "error": r.stderr[-500:]}
result["times"] = times
(run / "result.json").write_text(json.dumps(result, indent=1))
print(json.dumps(result))
sys.exit(0 if result.get("ok") else 1)
