# Remove small colour specks from a creature's head paint: Paint 2.1 sprays red/orange dots around Salamagnus's eyes
# and cheeks (2026-10-30, Arnav: "face needs much better work"). Inside the head sphere (x grow), coloured islands
# smaller than max_island texels take the colour of the nearest uncoloured texel; big markings (crest, stripes) stay.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/face_clean.py mesh.glb out.glb head.json [max_island] [grow]
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy import ndimage

src, out, hj = sys.argv[1:4]
max_island = int(sys.argv[4]) if len(sys.argv) > 4 else 800
grow = float(sys.argv[5]) if len(sys.argv) > 5 else 1.4
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
io = str(Path(__file__).with_name("blender_tex_io.py"))
tmp = Path(tempfile.mkdtemp())
subprocess.run([blender, "-b", "-P", io, "--", "dump", src, str(tmp / "t")], capture_output=True, check=True)
pos, col = np.load(tmp / "t_pos.npy"), np.load(tmp / "t_col.npy")

head = json.loads(Path(hj).read_text())
c = np.array(head["center"])
c = np.array([c[0], -c[2], c[1]])  # glTF Y-up -> Blender Z-up, as the baked positions
inside = (pos[..., 3] > 0) & (np.linalg.norm(pos[..., :3] - c, axis=-1) < grow * head["radius"])
rgb = col[..., :3]
coloured = inside & (rgb.max(-1) - rgb.min(-1) > 0.25)  # red/orange/yellow, not the white/grey skin
lab, n = ndimage.label(coloured, np.ones((3, 3)))
size = np.bincount(lab.ravel())
small = coloured & (size[lab] < max_island)
_, (iy, ix) = ndimage.distance_transform_edt(coloured | ~inside, return_indices=True)  # nearest plain head texel
col[small, :3] = rgb[iy[small], ix[small]]
np.save(tmp / "clean.npy", col)
r = subprocess.run([blender, "-b", "-P", io, "--", "apply", src, str(tmp / "clean.npy"), out], capture_output=True,
                   text=True)
print(json.dumps({"head_texels": int(inside.sum()), "islands": int(n), "removed_islands": int(len(np.unique(lab[small]))),
                  "removed_texels": int(small.sum()), "ok": "TEXIO apply" in r.stdout}))
