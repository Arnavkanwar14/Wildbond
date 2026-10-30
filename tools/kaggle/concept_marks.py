# Bring a painted model's colour back to its concept (Arnav, 2026-10-30, Cinderlet: "is it same shade of orange", "fix
# colour, add the swirls"). Paint 2.1 de-lights the views it paints from, so a glossy, brightly lit concept comes back
# as a darker albedo (Cinderlet: value 0.70 vs 0.89), and small marks the front view can't see get lost. Two fixes,
# CPU only:
#   --hsv HMAX,DH,DS,DV  texels with hue < HMAX and saturation > 0.5 get hue + DH, saturation x DS, value x DV
#   --marks side.png     dark low-saturation marks on the concept's side view (creature faces image-left) are projected
#                        onto both flanks (the nearest surface along x only), skipping the head part (eyes) and feet
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/concept_marks.py mesh.glb out.glb head.json [--hsv ...] [--marks ...]
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from skimage import color

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("out")
ap.add_argument("head")
ap.add_argument("--hsv")
ap.add_argument("--marks")
a = ap.parse_args()
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
io = str(Path(__file__).with_name("blender_tex_io.py"))
tmp = Path(tempfile.mkdtemp())
subprocess.run([blender, "-b", "-P", io, "--", "dump", a.src, str(tmp / "t")], capture_output=True, check=True)
pos, col = np.load(tmp / "t_pos.npy"), np.load(tmp / "t_col.npy")
used = pos[..., 3] > 0
P, C = pos[used][:, :3], np.clip(col[used][:, :3], 0, 1)  # P in Blender coords (z up)
info = {}

if a.hsv:
    hmax, dh, ds, dv = map(float, a.hsv.split(","))
    hsv = color.rgb2hsv(C[None])[0]
    m = (hsv[:, 0] < hmax) & (hsv[:, 1] > 0.5)
    hsv[m, 0] = (hsv[m, 0] + dh) % 1
    hsv[m, 1] = np.clip(hsv[m, 1] * ds, 0, 1)
    hsv[m, 2] = np.clip(hsv[m, 2] * dv, 0, 1)
    C = color.hsv2rgb(hsv[None])[0]
    info["recoloured"] = round(float(m.mean()), 3)

if a.marks:
    im = np.asarray(Image.open(a.marks).convert("RGBA"), np.float32) / 255
    ys, xs = np.nonzero(im[..., 3] > 0.5)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    hsv = color.rgb2hsv(im[..., :3])
    mark = (im[..., 3] > 0.5) & (hsv[..., 1] < 0.3) & (hsv[..., 2] > 0.15) & (hsv[..., 2] < 0.6)
    u = (np.arange(im.shape[1]) - x0) / (x1 - x0)
    v = (np.arange(im.shape[0]) - y0) / (y1 - y0)
    mark &= (u[None, :] > 0.33) & (v[:, None] > 0.38) & (v[:, None] < 0.78)  # flank only: not the head (eyes), the
    # shadows between the back spikes, or the dark feet
    lo, hi = P.min(0), P.max(0)
    hc = json.loads(Path(a.head).read_text())["center"]
    front_neg = -hc[2] < (lo[1] + hi[1]) / 2  # glTF +z is Blender -y: is the head at Blender -y?
    U = (P[:, 1] - lo[1]) / (hi[1] - lo[1])
    U = U if front_neg else 1 - U
    V = (hi[2] - P[:, 2]) / (hi[2] - lo[2])
    px = np.clip((x0 + U * (x1 - x0)).round().astype(int), 0, im.shape[1] - 1)
    py = np.clip((y0 + V * (y1 - y0)).round().astype(int), 0, im.shape[0] - 1)
    hit = mark[py, px]
    # only the surface a side camera sees: within a small depth of the outermost texel in each (y, z) cell
    cell = py * im.shape[1] + px
    mid = (lo[0] + hi[0]) / 2
    seen = np.zeros(len(P), bool)
    for s in (1, -1):
        side = (P[:, 0] - mid) * s > 0
        depth = np.full(im.shape[0] * im.shape[1], -np.inf)
        np.maximum.at(depth, cell[side], (P[side, 0] - mid) * s)
        seen |= side & ((P[:, 0] - mid) * s > depth[cell] - 0.02 * (hi[0] - lo[0]))
    paint = hit & seen
    C[paint] = np.median(im[mark][:, :3], 0)  # the concept's own mark colour
    info["marked"] = round(float(paint.mean()), 4)

col[used, :3] = C
np.save(tmp / "c.npy", col)
r = subprocess.run([blender, "-b", "-P", io, "--", "apply", a.src, str(tmp / "c.npy"), a.out], capture_output=True,
                   text=True)
print(json.dumps(info) if "TEXIO apply" in r.stdout else r.stderr[-600:])
