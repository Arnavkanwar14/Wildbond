"""Shape cleanup before paint: drop floating fragments, then mirror the better half across the left/right plane.

python -m meshforge.symmetry in.glb out.glb [head.json]
The mirror plane is vertical (glTF y up); its yaw and offset are searched, because side-on or 3/4 concepts give
meshes whose midline is not x = 0. The plane is the one whose mirror best matches the mesh; if
even that match is poor (asymmetric design), or the head (face/head.json) sits off that plane (head turned in the
concept: mirroring would give a two-faced half head), the mesh is only cleaned, not mirrored. The seam is left as
cut: neighbour averaging and Taubin smoothing both turned the slice's sliver triangles into a ridge (2026-10-29).
Prints one JSON line: SYM {"plane", "score", "kept", "mirrored", "dropped_faces"}.
"""
import json
import sys

import numpy as np
import trimesh
from scipy.spatial import cKDTree

MAX_SCORE = 0.03  # mean mirror distance / mesh height above which a mesh counts as asymmetric
# the same within 1.5 head radii, over the radius: Galefang (turned head, 0.11) got a doubled muzzle while its body
# passed; Mosstusk (0.075) and the starters (<= 0.04) mirrored cleanly (2026-10-29)
MAX_HEAD_SCORE = 0.08


def clean(mesh):
    # geometry only (paint comes later); mesh.split() copied a painted mesh's texture once per fragment and ran the
    # laptop out of RAM (2026-10-29), so fragments are dropped by component label instead
    mesh = trimesh.Trimesh(mesh.vertices, mesh.faces)
    labels = trimesh.graph.connected_component_labels(mesh.face_adjacency, len(mesh.faces))
    sizes = np.bincount(labels)
    keep = sizes[labels] >= 0.01 * len(mesh.faces)
    mesh.update_faces(keep)
    mesh.remove_unreferenced_vertices()
    return mesh, int((~keep).sum())


def mirror_score(pts, c, tree, h):
    m = pts.copy()
    m[:, 0] = 2 * c - m[:, 0]
    return float(tree.query(m)[0].mean() / h)


def half(mesh, c, sign):
    return trimesh.intersections.slice_mesh_plane(mesh, [sign, 0, 0], [c, 0, 0])


def yaw(deg):
    return trimesh.transformations.rotation_matrix(np.radians(deg), [0, 1, 0])


def smooth_seam(mesh, c, iters=15):
    """Mirrored halves meet at an angle and leave a crease on the plane x = c (Lunavore's snout, 2026-10-30). Umbrella
    smoothing in a band of 4 edges around the plane, fading out, equal on both sides so the mesh stays symmetric."""
    v = mesh.vertices.copy()
    w = np.clip(1 - np.abs(v[:, 0] - c) / (4 * mesh.edges_unique_length.mean()), 0, 1)[:, None]
    nb = mesh.vertex_neighbors
    for _ in range(iters):
        v += 0.5 * w * (np.array([v[n].mean(0) if n else v[i] for i, n in enumerate(nb)]) - v)
    mesh.vertices = v


def narrow_head(before, out, hc, r, c, info, n=20):
    """Give the mirrored head back its original width, slice by slice along the face (depth z): the snout's width is
    what makes a wolf read as a wolf. Scales x about the plane, fading out by 1.6 r, so the mesh stays symmetric."""
    edges = np.linspace(hc[2] - 1.2 * r, hc[2] + 1.6 * r, n + 1)
    mid, k = (edges[:-1] + edges[1:]) / 2, np.ones(n)
    for i in range(n):
        sl = lambda v: v[(np.linalg.norm(v - hc, axis=1) < 1.6 * r) & (v[:, 2] >= edges[i]) & (v[:, 2] < edges[i + 1])]
        b, o = sl(before), sl(out.vertices)
        if len(b) > 20 and len(o) > 20:
            k[i] = min(1.0, np.ptp(b[:, 0]) / np.ptp(o[:, 0]))
    v = out.vertices
    d = np.linalg.norm(v - hc, axis=1)
    t = np.clip((1.6 * r - d) / (0.6 * r), 0, 1)
    f = 1 - (1 - np.interp(v[:, 2], mid, k)) * t * t * (3 - 2 * t)  # interp: no steps between slices (Arnav: "this much width keep")
    v[:, 0] = c + (v[:, 0] - c) * f
    out.vertices = v
    info["head_width_kept"] = [round(float(x), 2) for x in k]


def symmetrize(mesh, head=None, lopsided_ok=False):
    """lopsided_ok: mirror a forward-facing head on the midline even when its own halves differ (Lunavore,
    2026-10-30: "face not symmetrical"); the head-score gate is for turned heads (Galefang's two-faced head)."""
    pts0 = mesh.sample(5000, seed=0)
    h = mesh.extents[1]
    best = (np.inf, 0, 0)
    for a in range(0, 180, 5):  # rotate so the candidate plane normal is x, then search the offset
        pts = trimesh.transform_points(pts0, yaw(-a))
        tree = cKDTree(pts)
        lo, hi = pts.min(0), pts.max(0)
        mid, w = (lo[0] + hi[0]) / 2, hi[0] - lo[0]
        for c in np.linspace(mid - 0.15 * w, mid + 0.15 * w, 31):
            best = min(best, (mirror_score(pts, c, tree, h), a, c))
    score, a, c = float(best[0]), int(best[1]), float(best[2])
    mesh = mesh.copy()
    mesh.apply_transform(yaw(-a))
    w = mesh.extents[0]
    info = {"yaw": a, "plane": round(c, 4), "score": round(score, 4), "mirrored": score <= MAX_SCORE}
    if head is not None:
        hc = trimesh.transform_points([head["center"]], yaw(-a))[0]
        r = head["radius"]
        pts = trimesh.transform_points(pts0, yaw(-a))
        near = pts[np.linalg.norm(pts - hc, axis=1) < 1.5 * r]
        hs = mirror_score(near, c, cKDTree(pts), r) if len(near) > 50 else np.inf
        info.update(head_off=round(abs(hc[0] - c) / r, 2), head_score=round(float(hs), 3))
        info["mirrored"] = bool(info["mirrored"] and abs(hc[0] - c) <= 0.25 * r and (lopsided_ok or hs <= MAX_HEAD_SCORE))
    if not info["mirrored"]:
        mesh.apply_transform(yaw(a))
        return mesh, info
    # keep the half with less surface: smears and torn flaps add area, the mirror of a clean half has none
    halves = {s: half(mesh, c, s) for s in (1, -1)}
    s = min(halves, key=lambda k: halves[k].area)
    keep = halves[s]
    b = keep.copy()
    b.apply_transform(trimesh.transformations.reflection_matrix([c, 0, 0], [1, 0, 0]))
    # A reflection flips the winding, but trimesh's apply_transform already flips the faces back when the matrix has
    # a negative determinant. An unconditional invert() here turned the mirrored half inside out (2026-11-03: 9 wild
    # creatures painted half black, and Galefang's "camo" hidden side was this too). Compare with the kept half's
    # reflected normals instead, so it is right whichever way trimesh behaves.
    want = keep.face_normals * np.array([-1.0, 1.0, 1.0])
    if float((b.face_normals * want).sum(1).mean()) < 0:
        b.invert()
    out = trimesh.util.concatenate([keep, b])
    out.merge_vertices()
    smooth_seam(out, c)
    if head is not None:  # mirroring doubles the head's wider side: Lunavore's snout came out cow-wide (2026-10-30)
        narrow_head(mesh.vertices, out, trimesh.transform_points([head["center"]], yaw(-a))[0], head["radius"], c, info)
    out.apply_transform(yaw(a))
    info["kept"] = "+x" if s == 1 else "-x"
    return out, info


if __name__ == "__main__":
    src, dst = sys.argv[1:3]
    mesh = trimesh.load(src, force="mesh")
    mesh, dropped = clean(mesh)
    head = json.loads(open(sys.argv[3]).read()) if len(sys.argv) > 3 else None
    mesh, info = symmetrize(mesh, head)
    mesh.export(dst)
    print("SYM " + json.dumps({**info, "dropped_faces": int(dropped)}))
