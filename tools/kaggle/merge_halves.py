# Fuse two shapes of one creature: `front` inside a box (glTF coordinates), `back` everywhere else (Arnav, 2026-10-29:
# Salamagnus's old Era3D head/neck/chest are better, the new Hunyuan 2.1 body and legs are better). Both come from the
# same concept, so they already line up. Both become signed-distance volumes on one grid and are blended across BAND
# around the box: a hard cut left a flat collar where the new body is wider than the old neck. Marching cubes, drop
# loose bits, decimate. Geometry only: the result gets repainted.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/merge_halves.py front.glb back.glb out.glb '{"min": [...], "max": [...]}'
import json
import sys

import numpy as np
import pymeshlab
import trimesh
from scipy import ndimage
from skimage.measure import marching_cubes

PITCH, BAND, FACES = 0.006, 0.2, 100000

front, back, out, box = sys.argv[1:5]
box = json.loads(box)
meshes = [trimesh.load(p, force="mesh") for p in (front, back)]
meshes = [trimesh.Trimesh(m.vertices, m.faces) for m in meshes]
lo = np.minimum(*[m.bounds[0] for m in meshes]) - 4 * PITCH
hi = np.maximum(*[m.bounds[1] for m in meshes]) + 4 * PITCH
shape = np.ceil((hi - lo) / PITCH).astype(int) + 1


def sdf(m):
    """Signed distance in grid units (negative inside): filled voxels, then distance transforms both ways."""
    v = m.voxelized(PITCH).fill()
    occ = np.zeros(shape, bool)
    idx = np.round((v.points - lo) / PITCH).astype(int)
    ok = np.all((idx >= 0) & (idx < shape), 1)
    occ[tuple(idx[ok].T)] = True
    return (ndimage.distance_transform_edt(~occ) - ndimage.distance_transform_edt(occ)).astype(np.float32)


d_front, d_back = (sdf(m) for m in meshes)
# weight of the front shape: 1 inside the box, 0 beyond BAND outside it, smooth in between
gap = np.zeros(shape, np.float32)
for i in range(3):  # distance outside the box, per axis (broadcast, no full coordinate grids)
    a = (lo[i] + PITCH * np.arange(shape[i])).astype(np.float32)
    g = np.maximum(box["min"][i] - a, a - box["max"][i]).reshape([-1 if k == i else 1 for k in range(3)])
    gap = np.maximum(gap, g)
t = np.clip(1 - gap / BAND, 0, 1)
w = t * t * (3 - 2 * t)
d = ndimage.gaussian_filter(w * d_front + (1 - w) * d_back, 1.0)  # binary voxels give a stepped field
verts, faces, _, _ = marching_cubes(d, 0.0)
mesh = trimesh.Trimesh(verts * PITCH + lo, faces[:, ::-1])
parts = mesh.split(only_watertight=False)
mesh = trimesh.util.concatenate([p for p in parts if len(p.faces) >= 0.01 * len(mesh.faces)])
ms = pymeshlab.MeshSet()
ms.add_mesh(pymeshlab.Mesh(mesh.vertices, mesh.faces))
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=FACES, preservenormal=True)
m = ms.current_mesh()
mesh = trimesh.Trimesh(m.vertex_matrix(), m.face_matrix())
trimesh.smoothing.filter_taubin(mesh, iterations=5)  # voxel steps
mesh.export(out)
print("MERGED", json.dumps({"faces": len(mesh.faces), "grid": shape.tolist()}))
