# Galeclock (docs/designs/wild-evos.md): Thistlewisp grown into the whole seed-clock, the
# will-o'-the-wisp that leads travellers astray: a full sphere of glowing down all round a calmer
# core, two big leaf wings, a longer stalk with a lantern seed. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import thistlewisp as T

VOXEL, SMOOTH = T.VOXEL, T.SMOOTH
CORE = T.CORE
graph, brushes = T.graph, T.brushes


def blobs(ctx):
    out = [b for b in T.blobs(ctx) if b[0] not in ('leaf', 'peakLeaf')]
    for s in (1, -1):
        out.append(('leaf', (0.2 * s, 0.0, 0.62), (0.09, 0.03, 0.05)))
        out.append(('peakLeaf', (0.3 * s, 0.01, 0.64), (0.045, 0.13, (0, s * 1.35, 0))))
    return out


def fronds(ctx):
    out = []
    n = 40
    for i in range(n):
        y = 1 - (i + 0.5) / n * 1.7
        r = math.sqrt(max(0.0, 1 - y * y))
        a = i * 2.39996
        d = V((math.cos(a) * r, math.sin(a) * r, y)).normalized()
        if d.y < -0.55 and abs(d.z) < 0.55:      # keep the face clear
            continue
        root = CORE + V((d.x * 0.15, d.y * 0.14, d.z * 0.14))
        length = 0.2 + 0.05 * ((i * 7) % 5) / 4
        pts = [tuple(root + d * length * t) for t in (0.0, 0.45, 0.8, 0.9, 0.96, 1.0)]
        out.append({'pts': pts, 'radii': [0.006, 0.005, 0.004, 0.018, 0.021, 0.012], 'root': T.SILK, 'tip': T.SILK_TIP, 'glow': 0.8})
    pts = [(0, 0.01, 0.48), (0, 0.03, 0.38), (0, 0.04, 0.28), (0, 0.045, 0.2), (0, 0.046, 0.17), (0, 0.047, 0.15)]
    out.append({'pts': pts, 'radii': [0.022, 0.015, 0.013, 0.034, 0.036, 0.02], 'root': T.LEAF_DK, 'tip': T.BEAD, 'glow': 1.0})
    return out


def paint(ctx, p, n):
    if abs(p.x) > 0.16 and abs(p.z - 0.62) < 0.07:
        return T.LEAF if p.z > 0.62 else T.LEAF_DK
    return T.paint(ctx, p, n)
