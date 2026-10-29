# Swap one body region (e.g. back legs) from another shape, keeping everything else's original triangles and paint
# (Arnav, 2026-10-30, Salamagnus: keep the old 768 build, "just fix the back legs"; the whole-body SDF merge melted the
# front spikes). Old triangles stay outside the regions; inside, a signed-distance patch fuses `new`'s part onto the
# old body (smooth union, so the two separately generated shapes join), gets UVs and is painted by blender_patch_paint.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/leg_swap.py old.glb new.glb regions.json out_dir
# regions.json: {"old_remove": [...], "new_take": [...]}, each entry a box {"min", "max"} or a slanted cut
# {"line": [x1, y1, x2, y2], "xmin", "xmax"} (everything below the line), glTF coordinates.
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pymeshlab
import trimesh
import xatlas
from PIL import Image
from scipy import ndimage
from skimage.measure import marching_cubes

PITCH, K, PATCH, OVERLAP, FACES, TEX = 0.006, 0.03, 0.06, 0.03, 40000, 2048
old_p, new_p, reg_p, out = sys.argv[1:5]
R = json.loads(Path(reg_p).read_text())
out = Path(out)
out.mkdir(parents=True, exist_ok=True)


def inside(c, entries, grow=0.0):
    m = np.zeros(len(c), bool)
    for b in entries:
        if "line" in b:
            x1, y1, x2, y2 = b["line"]
            m |= ((c[:, 1] < y1 + (c[:, 0] - x1) * (y2 - y1) / (x2 - x1) + grow)
                  & (c[:, 0] >= b["xmin"] - grow) & (c[:, 0] <= b["xmax"] + grow))
        else:
            m |= np.all((c >= np.array(b["min"]) - grow) & (c <= np.array(b["max"]) + grow), 1)
    return m


def welded_pieces(m, min_share):
    """Drop loose bits (labels on a welded copy: UV seams split a textured mesh's vertices)."""
    w = trimesh.Trimesh(m.vertices, m.faces)
    lab = trimesh.graph.connected_component_labels(w.face_adjacency, len(m.faces))
    m.update_faces(np.bincount(lab)[lab] >= min_share * len(m.faces))
    m.remove_unreferenced_vertices()
    return m


old = trimesh.load(old_p, force="mesh")
new = trimesh.load(new_p, force="mesh")
regions = R["old_remove"] + R["new_take"]

# 1. the old body outside the regions (plus a little), original triangles and paint
body = old.submesh([np.flatnonzero(~inside(old.triangles_center, R["old_remove"], PATCH - OVERLAP))], append=True)
welded_pieces(body, 0.02).export(out / "body.glb")
# sources for the patch paint: old minus the removed part, new's taken part
welded_pieces(old.submesh([np.flatnonzero(~inside(old.triangles_center, R["old_remove"]))], append=True), 0.005
              ).export(out / "src_old.glb")
welded_pieces(new.submesh([np.flatnonzero(inside(new.triangles_center, R["new_take"]))], append=True), 0.02
              ).export(out / "src_new.glb")

# 2. the patch: smooth union of (old without old_remove) and (new inside new_take), only near the regions
lo = np.minimum(old.bounds[0], new.bounds[0]) - 4 * PITCH
hi = np.maximum(old.bounds[1], new.bounds[1]) + 4 * PITCH
shape = np.ceil((hi - lo) / PITCH).astype(int) + 1
grid = [lo[i] + PITCH * np.arange(shape[i]) for i in range(3)]


def sdf(m):
    v = trimesh.Trimesh(m.vertices, m.faces).voxelized(PITCH).fill()
    occ = np.zeros(shape, bool)
    idx = np.round((v.points - lo) / PITCH).astype(int)
    ok = np.all((idx >= 0) & (idx < shape), 1)
    occ[tuple(idx[ok].T)] = True
    return ((ndimage.distance_transform_edt(~occ) - ndimage.distance_transform_edt(occ)) * PITCH).astype(np.float32)


def region_mask(entries):
    pts = np.stack(np.meshgrid(*grid, indexing="ij"), -1).reshape(-1, 3)
    return inside(pts, entries).reshape(shape)


BIG = 1.0
d_old = np.where(region_mask(R["old_remove"]), BIG, sdf(old))
d_new = np.where(region_mask(R["new_take"]), sdf(new), BIG)
h = np.clip(0.5 + 0.5 * (d_new - d_old) / K, 0, 1)
d = d_new * (1 - h) + d_old * h - K * h * (1 - h)  # smooth minimum: a fillet where the legs meet the body
d = ndimage.gaussian_filter(d, 1.0)
verts, faces, _, _ = marching_cubes(d, -0.5 * PITCH)  # a hair outside the old surface: hides the body's cut edge
patch = trimesh.Trimesh(verts * PITCH + lo, faces[:, ::-1])
patch.update_faces(inside(patch.triangles_center, regions, PATCH))
patch.remove_unreferenced_vertices()
patch = welded_pieces(patch, 0.02)
ms = pymeshlab.MeshSet()
ms.add_mesh(pymeshlab.Mesh(patch.vertices, patch.faces))
ms.meshing_decimation_quadric_edge_collapse(targetfacenum=FACES, preservenormal=True)
m = ms.current_mesh()
patch = trimesh.Trimesh(m.vertex_matrix(), m.face_matrix())
trimesh.smoothing.filter_taubin(patch, iterations=5)
vmap, ind, uv = xatlas.parametrize(patch.vertices, patch.faces)
patch = trimesh.Trimesh(patch.vertices[vmap], ind, process=False,
                        visual=trimesh.visual.TextureVisuals(uv=uv, image=Image.new("RGB", (TEX, TEX), (128, 128, 128))))
patch.export(out / "patch_blank.glb")

# 3. paint the patch from both sources (nearest surface), then join with the body
blender = str(Path.home() / "Blender/blender-4.5.3-windows-x64/blender.exe")
r = subprocess.run([blender, "-b", "-P", str(Path(__file__).with_name("blender_patch_paint.py")), "--",
                    str(out / "patch_blank.glb"), str(out / "src_old.glb"), str(out / "src_new.glb"),
                    str(out / "body.glb"), str(out / "mesh.glb")], capture_output=True, text=True)
line = next((l for l in r.stdout.splitlines() if l.startswith("PATCH ")), r.stderr[-600:])
print(json.dumps({"body_faces": len(body.faces), "patch_faces": len(patch.faces)}), line)
