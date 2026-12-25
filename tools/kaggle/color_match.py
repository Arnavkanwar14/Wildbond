# Pull a painted model's colours toward its concept's palette (Arnav, 2026-10-30: "put this through something that may
# fix the textures a little"; Zenithowl read as muddy gold next to its white/gold/cyan concept). Per-channel LAB
# histogram match of the painted texels to the concept's cut-out pixels, blended in by `strength` — moves the overall
# palette only, never where colour sits, so no new paint artefacts. CPU only.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/color_match.py mesh.glb concept.png out.glb [strength]
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image
from skimage import color, exposure

src, concept, out = sys.argv[1:4]
strength = float(sys.argv[4]) if len(sys.argv) > 4 else 0.6
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
io = str(Path(__file__).with_name("blender_tex_io.py"))
tmp = Path(tempfile.mkdtemp())
subprocess.run([blender, "-b", "-P", io, "--", "dump", src, str(tmp / "t")], capture_output=True, check=True)
pos, col = np.load(tmp / "t_pos.npy"), np.load(tmp / "t_col.npy")
used = pos[..., 3] > 0  # texels on the surface (the rest is atlas padding)

c = np.asarray(Image.open(concept).convert("RGBA"), np.float32) / 255
ref = color.rgb2lab(c[c[..., 3] > 0.5][:, :3][None])[0]
lab = color.rgb2lab(np.clip(col[used][:, :3], 0, 1)[None])[0]
matched = np.stack([exposure.match_histograms(lab[:, i], ref[:, i]) for i in range(3)], 1)
rgb = np.clip(color.lab2rgb((lab + strength * (matched - lab))[None])[0], 0, 1)
col[used, :3] = rgb
np.save(tmp / "c.npy", col)
r = subprocess.run([blender, "-b", "-P", io, "--", "apply", src, str(tmp / "c.npy"), out], capture_output=True, text=True)
print("ok" if "TEXIO apply" in r.stdout else r.stderr[-400:])
