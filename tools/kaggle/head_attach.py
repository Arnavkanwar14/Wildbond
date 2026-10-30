# Fit a separately built head onto a creature's body as its own part (Arnav, 2026-10-30, Salamagnus: "only fix the face
# part rest of body is good", "split it head and body like we do for rigging"). The head comes from a crop of the
# concept (face fills the frame, so shape and paint get the detail the full-body build can't). Body triangles in front
# of the neck cut are dropped; the head keeps a collar reaching `collar` x r behind the cut, pulled slightly inward so it
# sits inside the body's neck. Both parts keep their own paint; the rig later binds both to the same neck/head bones.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/head_attach.py body.glb head.glb head.json fit.json out.glb
# head.json: the body's head sphere {"center", "radius"} (glTF). fit.json: {"crop": [x0, y0, x1, y1] concept pixels the
# head image was cut from, "concept_bbox": [x0, y0, x1, y1] the concept cut-out's bounds, "crop_px": head image size,
# "forward": [1, 0, 0] the snout direction, "cut": distance behind the head centre in r, "collar": in r}
import json
import sys
from pathlib import Path

import numpy as np
import trimesh

body_p, head_p, hj, fj, out = sys.argv[1:6]
H, F = json.loads(Path(hj).read_text()), json.loads(Path(fj).read_text())
body, head = trimesh.load(body_p, force="mesh"), trimesh.load(head_p, force="mesh")
c, r = np.array(H["center"]), H["radius"]
# snout direction: body middle -> head, level (the longest point near the head is often a mane spike pointing BACK:
# Zenithowl's came out exactly reversed, 2026-10-30)
fwd = np.array(F["forward"], float) if "forward" in F else (c - body.vertices.mean(0)) * [1, 0, 1]
fwd /= np.linalg.norm(fwd)
cut, collar = F.get("cut", 0.9), F.get("collar", 0.35)

# 1. first placement from the images: head mesh bounds <-> the head's alpha box in the crop <-> concept <-> body bounds
(hx0, hy0, hz0), (hx1, hy1, hz1) = head.bounds
near = body.vertices[np.linalg.norm(body.vertices - c, axis=1) < r]
T = np.eye(4)
if "concept_bbox" in F:
    (bx0, by0, _), (bx1, by1, _) = body.bounds
    cx0, cy0, cx1, cy1 = F["concept_bbox"]
    px = lambda X, Y: (bx0 + (X - cx0) / (cx1 - cx0) * (bx1 - bx0), by1 - (Y - cy0) / (cy1 - cy0) * (by1 - by0))
    k = (F["crop"][2] - F["crop"][0]) / F["crop_px"]  # crop image px -> concept px
    ax0, ay0, ax1, ay1 = F["head_alpha_bbox"]
    X0, Y1 = px(F["crop"][0] + ax0 * k, F["crop"][1] + ay0 * k)
    X1, Y0 = px(F["crop"][0] + ax1 * k, F["crop"][1] + ay1 * k)
    s = (X1 - X0) / (hx1 - hx0)
    T[:3, 3] = [X0 - hx0 * s, Y1 - hy1 * s, near[:, 2].mean() - (hz0 + hz1) / 2 * s]
else:  # a body that doesn't stand in the concept's pose (Zenithowl's multi-view rebuild faces front): the head mesh's
    # width onto the old head's width around the head sphere, centred on it; ICP below does the rest
    wide = body.vertices[np.linalg.norm(body.vertices - c, axis=1) < 1.5 * r]
    s = np.ptp(wide[:, 0]) / (hx1 - hx0)
    T[:3, 3] = c - head.bounds.mean(0) * s
T[:3, :3] *= s
head.apply_transform(T)

# 2. refine: rigid + uniform scale ICP of the new face onto the old one (in front of the cut only). The head build can
# face another way than the body (Zenithowl's was ~40 deg off), so ICP starts from 12 turns about the vertical and the
# best fit wins
front = lambda v: (v - c) @ fwd > -cut * r
dst = body.sample(60000, seed=0)
dst = dst[front(dst) & (np.linalg.norm(dst - c, axis=1) < 2 * r)]
pts = head.sample(20000, seed=0)
pivot = head.bounds.mean(0)
best = None
for deg in F.get("turns", range(0, 360, 30)):  # "turns": limit the search (Zenithowl: the best fit at 90 faced sideways)
    Y = trimesh.transformations.rotation_matrix(np.radians(deg), [0, 1, 0], pivot)
    src = trimesh.transform_points(pts, Y)
    src = src[front(src)]
    if len(src) < 500:
        continue
    M, _, cost = trimesh.registration.icp(src, dst, max_iterations=60, scale=True)
    if best is None or cost < best[0]:
        best = (cost, M @ Y, deg)
cost, M, turn = best
head.apply_transform(M)

# 3. cut: body loses everything in front of the neck cut (near the head only); head keeps its collar, pulled inward
bd = (body.triangles_center - c) @ fwd
body.update_faces(~((bd > -cut * r) & (np.linalg.norm(body.triangles_center - c, axis=1) < 2.5 * r)))
body.remove_unreferenced_vertices()
hd = (head.triangles_center - c) @ fwd
head.update_faces(hd > -(cut + collar) * r)
head.remove_unreferenced_vertices()



def drop_loose(m, frac):
    w = m.copy()
    w.merge_vertices(merge_tex=True, merge_norm=True)  # UV seams split vertices; welding keeps the face order
    lab = trimesh.graph.connected_component_labels(w.face_adjacency, node_count=len(m.faces))
    keep = (np.bincount(lab) >= frac * len(m.faces))[lab]
    m.update_faces(keep)
    m.remove_unreferenced_vertices()
    return int((~keep).sum())


# the cut leaves chopped bits of the body's old crest floating, and can set crest bits of the head loose
dropped = {"head": drop_loose(head, 0.02), "body": drop_loose(body, 0.005)}
t = np.clip((-(head.vertices - c) @ fwd - (cut - 0.1) * r) / ((collar + 0.1) * r), 0, 1)  # 0 at the cut, 1 at the end
head.vertices = head.vertices - head.vertex_normals * (0.02 * r * t)[:, None]

sc = trimesh.Scene()
sc.add_geometry(body, geom_name="body")
sc.add_geometry(head, geom_name="head")
sc.export(out)
print(json.dumps({"turn_deg": turn, "forward": fwd.round(3).tolist(), "scale_first": round(float(s), 4), "icp_cost": round(float(cost), 5), "icp_scale": round(float(np.cbrt(np.linalg.det(M[:3, :3]))), 3),
                  "body_faces": len(body.faces), "head_faces": len(head.faces), "loose_faces_dropped": dropped}))
