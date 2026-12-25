# Repaint eyes and nostrils symmetrically on a face whose painted eyes are in the wrong place (Arnav, 2026-10-30,
# Zaratusk after face_sym.py: "nose weird, eyes too close"). The source paint put its one clean eye almost on the
# head's centre line, so mirroring can't space them. Old red eye paint and dark nostril paint near the face are
# replaced by the surrounding skin colour, then two eyes (red with a dark rim) and two nostrils are painted at
# mirror-image spots, each snapped to the outermost surface on its own side. CPU only.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/face_marks.py mesh.glb head.json out.glb '{"normal", "tip", ...}'
# normal/tip: the face plane from face_sym.py (glTF). eye: [back, up, out] from the tip in head radii; sizes in radii.
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from skimage import color

src, hj, out, opt = sys.argv[1], sys.argv[2], sys.argv[3], json.loads(sys.argv[4])
H = json.loads(Path(hj).read_text())
c, r = np.array(H["center"]), H["radius"]
n, tip = np.array(opt["normal"], float), np.array(opt["tip"], float)
n /= np.linalg.norm(n)
up = np.array([0, 1.0, 0])
fwd = np.cross(n, up)
fwd *= np.sign((tip - c) @ fwd)
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
io = str(Path(__file__).with_name("blender_tex_io.py"))
tmp = Path(tempfile.mkdtemp())
subprocess.run([blender, "-b", "-P", io, "--", "dump", src, str(tmp / "t")], capture_output=True, check=True)
pos, col = np.load(tmp / "t_pos.npy"), np.load(tmp / "t_col.npy")
used = pos[..., 3] > 0
P = pos[used][:, :3]
C = np.clip(col[used][:, :3], 0, 1)
Pg = np.c_[P[:, 0], P[:, 2], -P[:, 1]]  # texel positions are Blender's frame (z up)
f, u, s = (Pg - tip) @ fwd, (Pg - tip) @ up, (Pg - tip) @ n  # forward (0 at the tip, negative behind), up, side
face = np.linalg.norm(Pg - c, axis=1) < 1.6 * r

# 1. erase: red eye paint above the mouth, dark paint at the nose -> mean of the nearest clean texels
hsv = color.rgb2hsv(C[None])[0]
red = face & ((hsv[:, 0] < 0.04) | (hsv[:, 0] > 0.94)) & (hsv[:, 1] > 0.45) & (u > -0.02 * r)
dark = face & (hsv[:, 2] < 0.3) & (f > -0.25 * r)
clean = face & ~red & ~dark
nb = cKDTree(Pg[clean]).query(Pg[red | dark], 40, workers=-1)[1]
C[red | dark] = C[clean][nb].mean(1)


def snap(back, height, outward):  # the outermost texel on that side at that spot (forward/up in radii)
    near = face & (np.abs(f + back * r) < 0.04 * r) & (np.abs(u - height * r) < 0.04 * r) & (s * np.sign(outward) > 0)
    i = np.flatnonzero(near)
    return i[np.argmax(np.abs(s[i]))] if len(i) else None


info = {"erased": int((red | dark).sum())}
ex, ey, eo = opt.get("eye", [0.45, 0.25, 1])
ea, eb = opt.get("eye_size", [0.13, 0.06])  # half length (along forward) and half height, radii
for side in (1, -1):
    k = snap(ex, ey, side)
    if k is None:
        continue
    e = ((f - f[k]) / (ea * r)) ** 2 + ((u - u[k] + 0.3 * (f - f[k])) / (eb * r)) ** 2  # slanted almond
    on = face & (s * side > 0.5 * abs(s[k])) & (np.abs(s - s[k]) < 0.25 * r)
    C[on & (e < 1.7)] = (0.08, 0.05, 0.05)  # dark rim
    C[on & (e < 1.0)] = (0.95, 0.12, 0.08)  # glowing red eye
    C[on & (e < 0.25)] = (1.0, 0.55, 0.35)  # hot centre
    info[f"eye{side:+d}"] = Pg[k].round(3).tolist()
nf, no, nr = opt.get("nostril", [0.03, 0.07, 0.035])  # back from the tip, out from the centre line, radius (radii)
for side in (1, -1):
    k = np.flatnonzero(face & (f > -0.3 * r))
    k = k[np.argmin(np.linalg.norm(np.c_[f[k] + nf * r, s[k] - side * no * r, u[k] - 0.0 * r], axis=1))]
    C[face & (np.linalg.norm(Pg - Pg[k], axis=1) < nr * r)] = (0.07, 0.06, 0.06)
col[used, :3] = C
np.save(tmp / "c.npy", col)
rr = subprocess.run([blender, "-b", "-P", io, "--", "apply", src, str(tmp / "c.npy"), out], capture_output=True,
                    text=True)
print(json.dumps(info) if "TEXIO apply" in rr.stdout else rr.stderr[-600:])
