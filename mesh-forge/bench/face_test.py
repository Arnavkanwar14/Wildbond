"""Stage F test on a finished run: the face pass into <run>/face/ (the run itself is untouched), then face close-ups.

python bench/face_test.py outputs/<run>   (~6.5 min: P3-SAM 2.5, paint 3, bakes 2 x 20 s)
-> <run>/face/compare.png  rows: mesh, mesh+face, game (re-baked with today's code), game+face
"""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from meshforge import core  # noqa: E402
from meshforge.face_detail import face_detail  # noqa: E402

run = Path(sys.argv[1]).resolve()
work = run / "face"
src = run / "mesh_noface.glb" if (run / "mesh_noface.glb").exists() else run / "mesh.glb"
hj = work / "head.json"
print(face_detail(src, run / "prepared.png", work / "mesh.glb", work, json.loads(hj.read_text()) if hj.exists() else None))
core.game_asset(src, work / "game_base.glb")
core.game_asset(work / "mesh.glb", work / "game.glb")
r = subprocess.run([core.BLENDER, "-b", "-P", str(Path(__file__).parent / "facecrop.py"), "--", str(hj),
                    str(work / "compare.png"), str(src), str(work / "mesh.glb"), str(work / "game_base.glb"),
                    str(work / "game.glb")], capture_output=True, text=True, encoding="utf-8", errors="replace")
print(next((l for l in r.stdout.splitlines() if l.startswith("FACECROP")), r.stderr[-800:]))
