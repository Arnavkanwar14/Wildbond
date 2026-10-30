# Repaint a model with clean concept-style materials instead of the AI paint's smudgy colours (Arnav, 2026-10-30,
# Zenithowl: "hair details seem smudged", "use different textures for paint similar to the concept", "make sure not all
# is metal, fur parts are what they relate to"). Every texel gets a part class from its colour (gold / white / cyan /
# dark) and, for gold, from the shape: smooth flat panels are armour plates (metal), lumpy tufts are fur (matte). Each
# class gets one colour picked from the concept plus baked ambient occlusion, so tufts read by their shape instead of
# by painted blotches. Also writes a flat part map for review. CPU only.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/concept_paint.py mesh.glb concept.png out.glb partmap.glb [head.json]
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy.spatial import cKDTree
from skimage import color

src, concept, out, partmap = sys.argv[1:5]
H = json.loads(Path(sys.argv[5]).read_text()) if len(sys.argv) > 5 else None  # the head sphere (glTF)
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
io = str(Path(__file__).with_name("blender_tex_io.py"))
tmp = Path(tempfile.mkdtemp())
for mode in ("dump", "ao"):
    subprocess.run([blender, "-b", "-P", io, "--", mode, src, str(tmp / "t")], capture_output=True, check=True)
pos, col, ao = np.load(tmp / "t_pos.npy"), np.load(tmp / "t_col.npy"), np.load(tmp / "t_ao.npy")
used = pos[..., 3] > 0
P, C = pos[used][:, :3], np.clip(col[used][:, :3], 0, 1)

GOLD_METAL, GOLD_FUR, WHITE, CYAN, DARK = range(5)


def colour_class(rgb):  # rgb: n x 3 in 0-1
    hsv = color.rgb2hsv(rgb[None])[0]
    h, s, v = hsv.T
    k = np.full(len(rgb), GOLD_FUR)
    k[(s < 0.2) & (v > 0.62)] = WHITE
    k[(h > 0.42) & (h < 0.7) & (s > 0.25)] = CYAN
    k[v < 0.2] = DARK
    return k


# one colour per class from the concept (median of its pixels in that class); fur gold a little less saturated
c = np.asarray(Image.open(concept).convert("RGBA"), np.float32) / 255
cp = c[c[..., 3] > 0.5][:, :3]
ck = colour_class(cp)
med = lambda i, d: np.median(cp[ck == i], 0) if (ck == i).sum() > 50 else np.array(d)  # colour_class's gold is GOLD_FUR
hc = color.rgb2hsv(cp[None])[0]
rich = (hc[:, 0] > 0.08) & (hc[:, 0] < 0.17) & (hc[:, 1] > 0.45) & (hc[:, 2] > 0.45)  # grey highlights made it khaki
gold = cp[rich][(cp[rich].sum(1) >= np.percentile(cp[rich].sum(1), 70))].mean(0) if rich.sum() > 50 else     np.array((0.9, 0.7, 0.3))  # the lit gold, not the shaded half (the median read muddy brown)
pal = np.array([gold, (gold * 0.75 + gold.mean() * 0.25) * 0.92, med(WHITE, (0.92, 0.93, 0.95)),
                med(CYAN, (0.2, 0.65, 0.85)), med(DARK, (0.1, 0.1, 0.12))])

# shape: how flat the surface is around each point (|mean normal| of the neighbours, 1 = flat panel)
m = trimesh.load(src, force="mesh")
S, fi = trimesh.sample.sample_surface_even(m, 80000, seed=0)
N = m.face_normals[fi]
st = cKDTree(S)
_, nb = st.query(S, 32, workers=-1)
flat = np.linalg.norm(N[nb].mean(1), axis=1)


def vote(k, nbr):  # majority class among each point's neighbours
    return np.stack([(k[nbr] == j).sum(1) for j in range(5)], 1).argmax(1)


# per texel (sample-level classes gave jagged edges): its own colour class, smoothed by its 3D neighbours twice
Pg = np.c_[P[:, 0], P[:, 2], -P[:, 1]]  # texel coords are Blender's frame (z up); trimesh is glTF (y up)
_, tn = cKDTree(Pg).query(Pg, 16, workers=-1)
K = vote(vote(colour_class(C), tn), tn)
_, sn = st.query(Pg, 4, workers=-1)
hc, hr = (np.array(H["center"]), H["radius"]) if H else (None, 0)
on_head = np.linalg.norm(Pg - hc, axis=1) < 1.5 * hr if H else np.zeros(len(Pg), bool)
K[(K == GOLD_FUR) & (flat[sn].mean(1) > 0.93) & ~on_head] = GOLD_METAL  # head gold stays fur (the mane)
K = vote(K, tn)


def value_noise(x, seed):  # smooth 3D value noise in 0-1, trilinear on a hashed integer lattice
    i, f = np.floor(x).astype(np.int64), x - np.floor(x)
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791 ^ seed
                v = ((h * 2654435761) % 4294967296) / 4294967296
                out = out + v * np.where(dx, f[:, 0], 1 - f[:, 0]) * np.where(dy, f[:, 1], 1 - f[:, 1]) *                     np.where(dz, f[:, 2], 1 - f[:, 2])
    return out


# hair strands: tufts point away from the head (or body) centre, so noise of the direction from that centre is constant
# along a tuft and varies across it - fine streaks running down every spike
ctr = np.where(on_head[:, None], hc if H else Pg.mean(0), Pg.mean(0))
d = Pg - ctr
d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
strand = 0.65 * value_noise(d * 160, 1) + 0.35 * value_noise(d * 420, 2)
fur = (K == GOLD_FUR) | (K == WHITE)
occ = ao[used]
shade = np.where(K == GOLD_METAL, 0.6 + 0.4 * occ, 0.45 + 0.55 * occ)
shade = shade * np.where(fur, 0.78 + 0.44 * strand, 1)
rgb = np.clip(pal[K] * shade[:, None], 0, 1)
mr = np.array([(0.3, 0.8), (0.78, 0.0), (0.7, 0.0), (0.18, 0.25), (0.5, 0.0)])[K]  # roughness, metallic per class
out_col, out_mr = col.copy(), np.zeros_like(col)
out_col[used, :3] = rgb
out_mr[..., 3] = 1
out_mr[used, 1], out_mr[used, 2] = mr[:, 0], mr[:, 1]
np.save(tmp / "c.npy", out_col)
np.save(tmp / "mr.npy", out_mr)
r = subprocess.run([blender, "-b", "-P", io, "--", "apply", src, str(tmp / "c.npy"), out, str(tmp / "mr.npy")],
                   capture_output=True, text=True)
show = np.array([(1, 0.85, 0.1), (0.8, 0.4, 0.1), (1, 1, 1), (0.1, 0.8, 1), (0.05, 0.05, 0.05)])  # part map colours
pm = col.copy()
pm[used, :3] = show[K]
np.save(tmp / "p.npy", pm)
r2 = subprocess.run([blender, "-b", "-P", io, "--", "apply", src, str(tmp / "p.npy"), partmap], capture_output=True,
                    text=True)
print(json.dumps({"ok": "TEXIO apply" in r.stdout and "TEXIO apply" in r2.stdout,
                  "share": {n: round(float((K == i).mean()), 3) for i, n in
                            enumerate(("gold_metal", "gold_fur", "white", "cyan", "dark"))},
                  "palette": pal.round(3).tolist()}) if "TEXIO apply" in r.stdout else r.stderr[-600:])
