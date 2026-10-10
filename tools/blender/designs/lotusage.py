# Lotusage (docs/designs/wild-evos.md): Mirebloom grown into the marsh sage: the lily pad has
# become a wide lotus with three blooms, its leaf ears longer, its weed beard a long moss beard,
# and its cattail tail taller. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import mirebloom as B
import lowbody_common as L

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes, paint = B.graph, B.brushes, B.paint


def blobs(ctx):
    pad = B._pad(ctx)
    return [b if b[0] != 'pad' else ('pad', tuple(pad), (0.26, 0.26, 0.022)) for b in B.blobs(ctx)]


def fronds(ctx):
    pad, out = B._pad(ctx), []
    for c in (pad + V((0.06, 0.02, 0.02)), pad + V((-0.1, 0.08, 0.02)), pad + V((0.02, 0.14, 0.02))):
        for k in range(8):
            a = k / 8 * math.tau
            d = V((math.cos(a), math.sin(a), 0))
            pts = [tuple(c + d * 0.015), tuple(c + d * 0.045 + V((0, 0, 0.025))), tuple(c + d * 0.07 + V((0, 0, 0.06)))]
            out.append({'pts': pts, 'radii': [0.012, 0.02, 0.006], 'root': B.PETAL, 'tip': B.PETAL_TIP, 'glow': 0.15})
        out.append({'pts': [tuple(c), tuple(c + V((0, 0, 0.02))), tuple(c + V((0, 0, 0.03)))], 'radii': [0.014, 0.016, 0.006],
                    'root': B.HEART, 'tip': B.HEART, 'glow': 1.0})
    e = L.eyes_mid(ctx)
    for s in (1, -1):
        b = V((0.17 * s, e.y + 0.14, e.z - 0.02))
        pts = [b, b + V((0.09 * s, 0.03, 0.0)), b + V((0.18 * s, 0.07, -0.07)), b + V((0.23 * s, 0.1, -0.16))]
        out.append({'pts': [tuple(q) for q in pts], 'radii': [0.02, 0.05, 0.045, 0.006], 'root': B.PAD_DK, 'tip': B.PAD, 'glow': 0.0})
    h = L.bone(ctx, 'hips')
    pts = [h + V((0, 0.12, 0.02)), h + V((0, 0.2, 0.1)), h + V((0, 0.24, 0.24)), h + V((0, 0.25, 0.31)), h + V((0, 0.25, 0.39))]
    out.append({'pts': [tuple(q) for q in pts], 'radii': [0.022, 0.013, 0.011, 0.032, 0.024], 'root': B.PAD_DK, 'tip': '#7a4a2a', 'glow': 0.0})
    for k in range(9):
        x = (k - 4) * 0.04
        b = V((x, e.y + 0.02 + abs(x) * 0.5, e.z - 0.15))
        length = 0.12 - abs(x) * 0.3
        out.append({'pts': [tuple(b), tuple(b + V((0, -0.01, -length * 0.5))), tuple(b + V((0, 0.0, -length)))], 'radii': [0.016, 0.013, 0.004],
                    'root': B.PAD_DK, 'tip': B.SPECK, 'glow': 0.0})
    return out
