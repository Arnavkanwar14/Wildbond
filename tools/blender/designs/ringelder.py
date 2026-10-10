# Ringelder (docs/designs/wild-evos.md): Glowcap grown old, the keeper of a fairy ring. Its cap
# sprouts a ring of little glowing mushrooms round the brim, like the ring the fairies dance in,
# and a long beard of pale mycelium threads hangs from its chin. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import glowcap as B

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes = B.graph, B.brushes
RING = [(math.cos(a) * 0.2, 0.01 + math.sin(a) * 0.2) for a in [k / 7 * math.tau + 0.2 for k in range(7)]]


def blobs(ctx):
    out = B.blobs(ctx)
    for x, y in RING:
        out.append(('ringStem', (x, y, 0.37), (0.014, 0.014, 0.03)))
        out.append(('ringCap', (x, y, 0.405), (0.035, 0.035, 0.022)))
    return out


def fronds(ctx):
    out = B.fronds(ctx)
    e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
    for k in range(9):
        x = (k - 4) * 0.018
        b = V((x, e.y + 0.012 + abs(x) * 0.4, e.z - 0.07))
        length = 0.07 - abs(x) * 0.5
        pts = [tuple(b), tuple(b + V((x * 0.2, -0.004, -length * 0.5))), tuple(b + V((x * 0.35, 0.004, -length)))]
        out.append({'pts': pts, 'radii': [0.008, 0.007, 0.002], 'root': '#f2ead2', 'tip': '#ffffff', 'glow': 0.2})
    return out


def paint(ctx, p, n):
    for x, y in RING:
        if math.hypot(p.x - x, p.y - y) < 0.045 and p.z > 0.35:
            return (B.SPOT, B.SPOT_GLOW) if p.z > 0.395 else B.STEM
    return B.paint(ctx, p, n)
