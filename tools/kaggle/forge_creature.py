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
# paint variants of one shape (lunavore_p7 etc., 2026-10-30): one paint try is a gamble, so try a few and pick
for f, k in (("paint_seed.txt", "MESHFORGE_PAINT_SEED"), ("faces.txt", "MESHFORGE_MAX_FACES"), ("views.txt", "MESHFORGE_PAINT_VIEWS"), ("res.txt", "MESHFORGE_PAINT_RES")):
    if (src / f).exists():
        os.environ[k] = (src / f).read_text().strip()
times = {}
t = time.time()
shutil.copy(src / "prepared.png", run / "prepared.png")
shutil.copy(src / "prepared.png", run / "input.png")
if not ("--repaint" in sys.argv and (run / "mesh.glb").exists()):  # --repaint: keep the shape, redo the rest
    views = {k: Image.open(src / f"{k}.png") for k in ("front", "left", "back", "right") if (src / f"{k}.png").exists()}
    # 2mv: 30 steps, octree 380, seed 0. No view files: Hunyuan 2.1 from prepared.png alone (the finals, 2026-10-29:
    # Era3D's views gave twin heads, MV-Adapter's were rejected 2026-10-25, and Arnav ruled out Gemini views)
    # MESHFORGE_MAX_FACES: Zenithowl's 100k went into its feather spikes, leaving 613 faceted triangles on the face
    core.image_to_mesh_hunyuan(views or Image.open(src / "prepared.png"), run / "mesh.glb",
                               int(os.environ.get("MESHFORGE_MAX_FACES", 100000)),
                               seed=int((src / "seed.txt").read_text() if (src / "seed.txt").exists()
                                        else os.environ.get("MESHFORGE_SEED", 0)),  # another seed: a fresh generation
                               # octree.txt: same seed, finer surface grid (Salamagnus's tiny head was mush at 384)
                               octree=int((src / "octree.txt").read_text()) if (src / "octree.txt").exists() else None)
    core.unload_models()
    times["shape"] = round(time.time() - t, 1)
# P3-SAM's head guess picked Salamagnus's chest and all of Airadon, so heads are picked by eye on the front concept
# (head_pick.json: u, v, r as fractions of the cut-out's bounds). The mesh's X/Y bounds map onto those bounds, as in
# face_detail.head_crop; depth: a sphere touching the front-most (+z) surface there. forge.py reuses face/head.json
if (src / "head_pick.json").exists():
    import numpy as np
    import trimesh

    pk = json.loads((src / "head_pick.json").read_text())
    P = trimesh.load(str(run / "mesh.glb"), force="mesh").vertices
    (x0, y0, _), (x1, y1, _) = P.min(0), P.max(0)
    x, y, r = x0 + pk["u"] * (x1 - x0), y1 - pk["v"] * (y1 - y0), pk["r"] * (x1 - x0)
    z = P[np.hypot(P[:, 0] - x, P[:, 1] - y) < r, 2].max() - r
    (run / "face").mkdir(exist_ok=True)
    head = {"center": [x, y, float(z)], "radius": r}
    if "ref" in pk:  # head on the concept too, when the mesh doesn't stand in the concept's pose (face_detail.head_crop)
        head["ref"] = pk["ref"]
    (run / "face" / "head.json").write_text(json.dumps(head))
sym = None
if "shape" in times:  # new shapes only: drop fragments, mirror across the midline if body and head allow it
    import trimesh
    from meshforge import symmetry

    head = json.loads((run / "face" / "head.json").read_text()) if (run / "face" / "head.json").exists() else None
    shutil.copy(run / "mesh.glb", run / "mesh_raw.glb")  # re-mirror on the laptop once the head is picked on it
    m, dropped = symmetry.clean(trimesh.load(str(run / "mesh.glb"), force="mesh"))
    # no head pick, no mirror: without the head gate Zenithowl seed 0 was mirrored through the side of its turned head
    # (flat two-faced mask, no snout, 2026-10-30). mesh_raw.glb can be mirrored on the laptop once the head is picked
    if head:
        m, sym = symmetry.symmetrize(m, head, lopsided_ok=(src / "mirror_head").exists())  # forward-facing lopsided heads
    else:
        sym = {"mirrored": False, "reason": "no head pick"}
    sym["dropped_faces"] = dropped
    m.export(run / "mesh.glb")
if "--shape-only" in sys.argv:  # pick the best of several seeds by eye before spending GPU time on paint
    (run / "result.json").write_text(json.dumps({"ok": True, "times": times, "symmetry": sym}, indent=1))
    print(json.dumps({"ok": True, "times": times}))
    sys.exit(0)
t = time.time()
r = subprocess.run([sys.executable, str(MF / "forge.py"), "redo", str(run), "--from", "texture", "--game", "15000",
                    *(["--rig"] if "--rig" in sys.argv else []), "--no-preview"], capture_output=True, text=True,
                   encoding="utf-8", errors="replace")
(run / "redo.log").write_text(r.stderr, encoding="utf-8")
times["texture+face+game" + ("+rig" if "--rig" in sys.argv else "")] = round(time.time() - t, 1)
result = json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else {"ok": False, "error": r.stderr[-500:]}
result["times"] = times
result["symmetry"] = sym
(run / "result.json").write_text(json.dumps(result, indent=1))
print(json.dumps(result))
sys.exit(0 if result.get("ok") else 1)
