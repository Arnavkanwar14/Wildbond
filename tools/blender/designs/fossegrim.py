# Fossegrim (docs/designs/wild-evos.md): Rillfin grown into the waterfall fiddler of Norwegian
# tales, the nix who plays in the falls: long flowing fin frills like strings, a tall sail fin
# down the back, and a flowing water mane. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import rillfin as B
import lowbody_common as L

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes, blobs, paint = B.graph, B.brushes, B.blobs, B.paint


def fronds(ctx):
    e, out = L.eyes_mid(ctx), []
    for s in (1, -1):
        base = e + V((0.1 * s, 0.1, 0.0))
        for up, length in ((0.55, 0.22), (0.2, 0.26), (-0.15, 0.2)):
            d = V((0.55 * s, 0.8, up)).normalized()
            pts = [tuple(base + d * length * t + V((0, 0, 0.04 * math.sin(t * math.pi)))) for t in (0, 0.3, 0.6, 0.85, 1.0)]
            out.append({'pts': pts, 'radii': [0.018, 0.02, 0.016, 0.01, 0.003], 'root': B.FIN, 'tip': B.FIN_TIP, 'glow': 0.5})
    chest, hips = L.bone(ctx, 'chest'), L.bone(ctx, 'hips')
    for k in range(9):
        t = k / 8
        b = chest.lerp(hips, t) + V((0, 0, 0.075))
        h = 0.07 + 0.08 * math.sin((1 - t) * math.pi * 0.8)
        out.append({'pts': [tuple(b), tuple(b + V((0, 0.03, h * 0.7))), tuple(b + V((0, 0.07, h)))], 'radii': [0.012, 0.01, 0.003],
                    'root': B.FIN, 'tip': B.FIN_TIP, 'glow': 0.4})
    for dx in (-0.05, 0.0, 0.05):
        b = e + V((dx, 0.16, 0.06))
        pts = [tuple(b), tuple(b + V((dx * 0.3, 0.08, 0.02))), tuple(b + V((dx * 0.5, 0.16, -0.01))), tuple(b + V((dx * 0.6, 0.22, -0.04)))]
        out.append({'pts': pts, 'radii': [0.02, 0.022, 0.016, 0.004], 'root': B.BODY, 'tip': B.FIN_TIP, 'glow': 0.3})
    return out
