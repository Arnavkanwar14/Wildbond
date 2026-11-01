"""Symmetric face paint: find the head's own mirror plane, then copy its better side across (blender_face_mirror.py).

python -m meshforge.face_mirror mesh.glb out.glb head.json
The plane is vertical (glTF y up) and searched near the head only (yaw and offset), as in symmetry.py but local, so
a creature whose head is turned still gets a plane through its face. The kept side is the one facing the camera of
the concept (+z), which Paint 2.1 sees best.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree

from meshforge import core
from meshforge.face_detail import FADE
from meshforge.symmetry import mirror_score, yaw


def head_plane(mesh, head):
    c, r = np.array(head["center"]), head["radius"]
    pts = mesh.sample(60000, seed=0)
    pts = pts[np.linalg.norm(pts - c, axis=1) < 1.5 * r]
    best = (np.inf, 0, 0)
    for a in range(0, 180, 3):
        p = trimesh.transform_points(pts, yaw(-a))
        cx = trimesh.transform_points([c], yaw(-a))[0][0]
        tree = cKDTree(p)
        for off in np.linspace(cx - 0.4 * r, cx + 0.4 * r, 17):
            best = min(best, (mirror_score(p, off, tree, r), a, off))
    score, a, off = best
    n = trimesh.transform_points([[1, 0, 0]], yaw(a))[0] - trimesh.transform_points([[0, 0, 0]], yaw(a))[0]
    point = trimesh.transform_points([[off, 0, 0]], yaw(a))[0]
    if n[2] < 0:  # keep the side facing the concept's camera (+z)
        n = -n
    return {"normal": n.tolist(), "point": point.tolist(), "score": round(float(score), 3), "yaw": a}


if __name__ == "__main__":
    src, out, hj = sys.argv[1:4]
    head = json.loads(Path(hj).read_text())
    plane = head_plane(trimesh.load(src, force="mesh"), head)
    opt = {**head, **plane, "fade": FADE}
    r = subprocess.run([str(core.BLENDER), "-b", "-P", str(Path(__file__).with_name("blender_face_mirror.py")), "--",
                        src, out, json.dumps(opt)], capture_output=True, text=True)
    line = next((l for l in r.stdout.splitlines() if l.startswith("MIRROR ")), None)
    print(json.dumps({"plane": plane, "mirror": json.loads(line[7:]) if line else r.stderr[-400:]}))
