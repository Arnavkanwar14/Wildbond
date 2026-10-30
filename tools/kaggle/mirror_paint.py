# Copy the good side's paint onto the other side of a mirrored (exactly symmetric) shape. Paint 2.1 only sees the
# concept's side and invents the hidden one: Galefang's hidden side and back came out gold/cyan camo and the face split
# down the middle (2026-10-30). The plane is searched near the x midline of the painted mesh; keep +1 or -1 is the side
# whose paint stays (the shape's symmetry "kept" side matched the good paint for Galefang). CPU only (Blender bake).
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/mirror_paint.py in.glb out.glb +1|-1
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge")
from meshforge import core
from meshforge.symmetry import mirror_score

src, out, keep = sys.argv[1], sys.argv[2], float(sys.argv[3])
m = trimesh.load(src, force="mesh")
lo, hi = m.bounds
d = float(np.linalg.norm(hi - lo))
pts = m.sample(60000, seed=0)
tree = cKDTree(pts)
mid = (lo[0] + hi[0]) / 2
score, off = min((mirror_score(pts, o, tree, d / 4), o) for o in np.linspace(mid - 0.02 * d, mid + 0.02 * d, 41))
opt = {"center": ((lo + hi) / 2).tolist(), "radius": d, "fade": [2, 3], "normal": [keep, 0, 0], "point": [off, 0, 0]}
r = subprocess.run([str(core.BLENDER), "-b", "-P", str(Path(core.__file__).with_name("blender_face_mirror.py")), "--",
                    src, out, json.dumps(opt)], capture_output=True, text=True)
line = next((l for l in r.stdout.splitlines() if l.startswith("MIRROR ")), None)
print(json.dumps({"plane_x": round(float(off), 4), "score": round(float(score), 4),
                  "mirror": json.loads(line[7:]) if line else r.stderr[-400:]}))
