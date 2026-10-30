# Make a lopsided face symmetric in shape AND paint (Arnav, 2026-10-30, Zaratusk: "left side not good, do the symmetry
# pass here for face"). meshforge.face_mirror only copies paint, but Zaratusk's bad side also has a different shape (an
# extra plate, a smeared eye socket). The head's own mirror plane (face_mirror.head_plane, works for a turned head);
# every vertex on the bad side near the head moves onto the mirror image of the good side's surface (full inside 1 r,
# fading out by 1.6 r, so the mesh stays one piece), then blender_face_mirror copies the good side's paint across.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/face_sym.py mesh.glb head.json out.glb +1|-1
# keep +1: the side the plane normal points to (face_mirror's choice: the side facing the concept camera), -1 the other
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge")
from meshforge import core

src, hj, out, keep = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
head = json.loads(Path(hj).read_text())
c, r = np.array(head["center"]), head["radius"]
m = trimesh.load(src, force="mesh")
# the plane must run along the snout: face_mirror.head_plane on Zaratusk's bowed, half-buried head found a plane cutting
# the face front-to-back (normal 30 deg off the snout direction), and a free offset put the plane next to the good eye
# (Arnav: "eyes too close, nose weird"). So the plane goes through the snout tip (the front-most 0.3% of the head's
# points along forward = body middle -> head, level) and only its turn is searched, within 25 deg, by mirrored distance
fwd = (c - m.vertices.mean(0)) * [1, 0, 1]
fwd /= np.linalg.norm(fwd)
pts = m.sample(60000, seed=0)
pts = pts[np.linalg.norm(pts - c, axis=1) < 1.2 * r]
t = (pts - c) @ fwd
tip = pts[t >= np.percentile(t, 99.7)].mean(0)
tree = cKDTree(pts)
side0 = np.cross([0, 1, 0], fwd)
best = (np.inf, None)
for a in np.radians(np.arange(-25, 26, 1)):
    nn = side0 * np.cos(a) + fwd * np.sin(a)
    refl = pts - 2 * ((pts - tip) @ nn)[:, None] * nn
    sc = float(np.mean(np.minimum(tree.query(refl, workers=-1)[0], 0.25 * r))) / r
    if sc < best[0]:
        best = (sc, nn)
plane = {"score": round(best[0], 3), "normal": best[1].round(3).tolist(), "tip": tip.round(3).tolist()}
n, p0 = best[1] * keep, tip

V = m.vertices.copy()
side = (V - p0) @ n
d = np.linalg.norm(V - c, axis=1)
w = np.clip((1.6 * r - d) / (0.6 * r), 0, 1)
w = w * w * (3 - 2 * w)
bad = np.flatnonzero((side < 0) & (w > 0))
# the good half only, so the closest point is never on the bad half itself
good = m.submesh([np.flatnonzero(((m.triangles_center - p0) @ n > 0) & (np.linalg.norm(m.triangles_center - c, axis=1) < 2.2 * r))], append=True)
mir = V[bad] - 2 * side[bad, None] * n
gp = good.sample(300000, seed=0)  # dense surface sample (no rtree for closest_point)
dist, gi = cKDTree(gp).query(mir, workers=-1)
q = gp[gi]
q = q - 2 * ((q - p0) @ n)[:, None] * n  # back across the plane
V[bad] = V[bad] * (1 - w[bad, None]) + q * w[bad, None]
m.vertices = V
tmp = Path(out).with_suffix(".shape.glb")
m.export(tmp)

opt = {**head, "normal": n.tolist(), "point": p0.tolist(), "fade": [1.6, 2.2], "reach": 0.15}  # paint reaches further back than the shape: the eye smear ran along the brow
rr = subprocess.run([str(core.BLENDER), "-b", "-P", str(Path(core.__file__).with_name("blender_face_mirror.py")), "--",
                     str(tmp), out, json.dumps(opt)], capture_output=True, text=True)
line = next((l for l in rr.stdout.splitlines() if l.startswith("MIRROR ")), None)
print(json.dumps({"plane": plane, "keep": keep, "moved": int(len(bad)), "median_move": round(float(np.median(dist)), 4),
                  "mirror": json.loads(line[7:]) if line else rr.stderr[-400:]}))
