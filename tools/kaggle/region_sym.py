# Make one region of a model symmetric in shape AND paint (Arnav, 2026-10-31, Zenithowl: "use one side and overall on
# other"). Copying paint alone speckles where the two sides' shapes differ, so first every vertex on the bad side near
# the region moves onto the mirror image of the good side's surface (full inside 1 r, fading out by 1.6 r), then
# blender_face_mirror copies the good side's paint across. Mirror plane: x = 0 (glTF).
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/region_sym.py mesh.glb out.glb cx cy cz radius [+1|-1]
# keep +1: copy the +X side onto -X (the default), -1 the other way round
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge")
from meshforge import core

src, out = sys.argv[1], sys.argv[2]
c, r = np.array(sys.argv[3:6], float), float(sys.argv[6])
keep = float(sys.argv[7]) if len(sys.argv) > 7 else 1.0
n, p0 = np.array([keep, 0, 0]), np.zeros(3)
m = trimesh.load(src, force="mesh")
V = m.vertices.copy()
side = (V - p0) @ n
d = np.linalg.norm(V - c, axis=1)
w = np.clip((1.6 * r - d) / (0.6 * r), 0, 1)
w = w * w * (3 - 2 * w)
bad = np.flatnonzero((side < 0) & (w > 0))
good = m.submesh([np.flatnonzero(((m.triangles_center - p0) @ n > 0) & (np.linalg.norm(m.triangles_center - c, axis=1) < 2.2 * r))], append=True)
mir = V[bad] - 2 * side[bad, None] * n
gp = good.sample(300000, seed=0)
dist, gi = cKDTree(gp).query(mir, workers=-1)
q = gp[gi]
q = q - 2 * ((q - p0) @ n)[:, None] * n
V[bad] = V[bad] * (1 - w[bad, None]) + q * w[bad, None]
m.vertices = V
tmp = Path(out).with_suffix(".shape.glb")
m.export(tmp)
opt = {"center": c.tolist(), "radius": r, "normal": n.tolist(), "point": p0.tolist(), "fade": [1.6, 2.2], "reach": 0.15}
rr = subprocess.run([str(core.BLENDER), "-b", "-P", str(Path(core.__file__).with_name("blender_face_mirror.py")), "--", str(tmp), out, json.dumps(opt)], capture_output=True, text=True)
line = next((l for l in rr.stdout.splitlines() if l.startswith("MIRROR ")), None)
print(json.dumps({"moved": int(len(bad)), "median_move": round(float(np.median(dist)), 4), "mirror": json.loads(line[7:]) if line else rr.stderr[-400:]}))
