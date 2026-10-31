# Reshape a straight stick tail into a curl (Arnav, 2026-10-31, Zaratusk: "tail should curl ... make tail proper, edit it a
# little"). The tail's vertices (behind `base` along -Z, glTF frame) follow a centreline whose heading turns upward by
# `turn` degrees over the tail (slowly at first, then tighter), and thicken a little (the built tail is a 0.1-wide
# stick on a 1.6-wide body). Vertices keep their UVs, so the paint stays. Also writes the centreline points the rig
# puts its tail bones on (BIND_TAIL_PTS in forge_bind.py).
#   blender -b -P tools/blender/tail_curl.py -- in.glb out.glb pts.json '{"base":0.0,"length":1.0,"axis_y":-0.47,"turn":170,"thick":[1.7,1.2],"power":1.6}'
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

src, out, pts_out, opt = sys.argv[sys.argv.index("--") + 1:]
o = {"base": 0.0, "length": 1.0, "axis_y": -0.47, "turn": 170, "thick": [1.7, 1.2], "power": 1.6, **json.loads(opt)}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
mesh = next(ob for ob in bpy.context.scene.objects if ob.type == "MESH")
mesh.data.transform(mesh.matrix_world)  # bake the node's transform: the vertices must be in world (Blender) axes
mesh.matrix_world = Matrix()
v = np.array([tuple(p.co) for p in mesh.data.vertices])
g = np.c_[v[:, 0], v[:, 2], -v[:, 1]]  # Blender -> glTF (x, y up, z)

L, base, y0 = o["length"], o["base"], o["axis_y"]
turn = math.radians(o["turn"])
phi = lambda s: turn * (np.clip(s, 0, L) / L) ** o["power"]
ss = np.linspace(0, L, 400)
step = ss[1] - ss[0]
ang = phi(ss)
cy = np.r_[0, np.cumsum(np.sin(ang[:-1]) * step)]  # centreline up (y) and back (distance along -z)
cz = np.r_[0, np.cumsum(np.cos(ang[:-1]) * step)]
centre = lambda s: (np.interp(s, ss, cy), np.interp(s, ss, cz))

s = base - g[:, 2]  # distance back from the tail's root
tail = s > 0
a = np.clip(s[tail], 0, L * 1.02)
cyy, czz = centre(np.minimum(a, L))
extra = np.maximum(a - L, 0)
p = phi(a)
dx = g[tail, 0]
dy = g[tail, 1] - y0
ease = np.minimum(1, a / 0.08)  # thickening eases in from the root
thick = np.interp(np.minimum(a, L) / L, [0, 1], o["thick"]) * ease + (1 - ease)
dx, dy = dx * thick, dy * thick
ny, nz = np.cos(p), np.sin(p)  # normal of the centreline (up at the root, turning forward as the tail curls up)
ty, tz = np.sin(p), np.cos(p)  # heading (back at the root, up at the end of the curl)
g[tail, 0] = dx
g[tail, 1] = y0 + cyy + dy * ny + extra * ty
g[tail, 2] = base - czz + dy * nz - extra * tz
v2 = np.c_[g[:, 0], -g[:, 2], g[:, 1]]  # glTF -> Blender
for i, vert in enumerate(mesh.data.vertices):
    vert.co = v2[i]
mesh.data.update()
bpy.ops.object.select_all(action="DESELECT")
mesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True)

pts = []
for f in (0.1, 0.5):
    cy_, cz_ = centre(f * L)
    pts.append([0.0, y0 + float(cy_), base - float(cz_)])
Path(pts_out).write_text(json.dumps(pts))
print("TAIL", json.dumps({"moved": int(tail.sum()), "pts": pts}))
