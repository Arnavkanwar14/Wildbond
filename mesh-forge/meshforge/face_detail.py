"""Face detail pass (PLAN.md Stage F1): repaint the head alone at ~5x the texels, then blend it into mesh.glb.
Paint 2.1 paints 6 views of the whole creature at 512 px, so the head gets ~60-100 px per view and comes out soft.
Here the head submesh (P3-SAM head sphere) fills those views, the reference is the input image cropped to the head
and upscaled, and Blender bakes the result back onto the full mesh's UVs with a soft fade at the neck
(meshforge/blender_face_merge.py). Paint keeps mesh coordinates, so no alignment step is needed."""
import json
import os
import subprocess
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image

from meshforge import core

SUB = 1.3  # head submesh radius (x head radius); the blend fades out by FADE so the painted edge is never shown
FADE = (0.95, 1.2)


def head_crop(prepared: Image.Image, mesh: trimesh.Trimesh, head: dict, size: int = 1024) -> Image.Image:
    """The head's square in the front image: the mesh's X/Y bounds map onto the cut-out's alpha bounds (the front
    view looks down -Z with +Y up), upscaled with Real-ESRGAN to `size`."""
    a = np.asarray(prepared.convert("RGBA"))[:, :, 3]
    ys, xs = np.nonzero(a > 16)
    if "ref" in head:
        # the head picked on the image itself ({u, v, r}: fractions of the alpha bounds), for meshes that don't stand
        # in the image's pose (Hunyuan 2.1 turned Lunavore's 3/4 concept side-on, so the mapping below missed the head)
        w = xs.max() - xs.min()
        cx, cy = xs.min() + head["ref"]["u"] * w, ys.min() + head["ref"]["v"] * (ys.max() - ys.min())
        half = SUB * head["ref"]["r"] * w
    else:
        (x0, y0, _), (x1, y1, _) = mesh.bounds
        sx, sy = (xs.max() - xs.min()) / (x1 - x0), (ys.max() - ys.min()) / (y1 - y0)
        cx = xs.min() + (head["center"][0] - x0) * sx
        cy = ys.min() + (y1 - head["center"][1]) * sy
        half = SUB * head["radius"] * max(sx, sy)
    box = [int(round(v)) for v in (cx - half, cy - half, cx + half, cy + half)]
    crop = prepared.convert("RGBA").crop(box)  # out-of-image area comes back transparent
    up = core._upscaler()
    rgb = up(Image.alpha_composite(Image.new("RGBA", crop.size, "white"), crop))
    del up
    core._free_gpu()
    out = rgb.convert("RGBA")
    out.putalpha(crop.split()[3].resize(rgb.size, Image.LANCZOS))
    return out.resize((size, size), Image.LANCZOS)


def face_detail(src_glb, prepared_png, out_glb, work_dir, head: dict | None = None) -> dict:
    """mesh.glb (Paint 2.1 output) -> out_glb with a repainted head. Returns {"ok", "head", ...} or {"ok": False,
    "skipped": reason} when no head is found (then out_glb is not written)."""
    work_dir = Path(work_dir)
    work_dir.mkdir(parents=True, exist_ok=True)
    head = head or core.find_head(src_glb, work_dir / "parts")
    if not head:
        return {"ok": False, "skipped": "no head found"}
    (work_dir / "head.json").write_text(json.dumps(head))
    mesh = trimesh.load(str(src_glb), force="mesh")
    c = np.array(head["center"])
    keep = np.linalg.norm(mesh.triangles_center - c, axis=1) < SUB * head["radius"]
    sub = mesh.submesh([np.nonzero(keep)[0]], append=True)
    sub.export(str(work_dir / "head.glb"))
    core.log("cropping the head from the input image...")
    head_crop(Image.open(prepared_png), mesh, head).save(work_dir / "head_ref.png")
    core.texture_mesh_pbr(work_dir / "head.glb", work_dir / "head_ref.png", work_dir / "head_painted.glb",
                          work_dir / "paint21")
    core.log("blending the head texture into the full mesh (Blender bake)...")
    r = subprocess.run([core.BLENDER, "-b", "-P", str(Path(__file__).parent / "blender_face_merge.py"), "--",
                        str(src_glb), str(work_dir / "paint21" / "textured.obj"), str(out_glb),
                        json.dumps({"center": head["center"], "radius": head["radius"], "fade": FADE})],
                       capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "CUDA_VISIBLE_DEVICES": "-1"})
    line = next((l for l in r.stdout.splitlines() if l.startswith("FACE ")), None)
    if not line:
        raise RuntimeError("face merge failed: " + (r.stderr or r.stdout)[-500:])
    return {"ok": True, "head": head, "head_faces": int(keep.sum()), **json.loads(line[5:])}
