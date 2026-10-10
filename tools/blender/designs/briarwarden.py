# Briarwarden (docs/designs/wild-evos.md): Bramblehog grown into the Green Man, the face that
# peers out of the hedge: the thicket climbs into a leafy crown over the head and a beard of
# leaves under the jaw, and white hedge flowers bloom among the berries. Same skeleton, 1.3x.
from mathutils import Vector as V, noise
import bramblehog as B
import lowbody_common as L

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, displace, brushes = B.graph, B.displace, B.brushes
FLOWER = '#f6f2e6'


def blobs(ctx):
    e, dome = L.eyes_mid(ctx), B._dome(ctx)
    return B.blobs(ctx) + [('crown', (0, e.y + 0.14, e.z + 0.07), (0.15, 0.12, 0.08)),
                           ('thicketHigh', tuple(dome + V((0, 0, 0.06))), (0.17, 0.2, 0.1))]


def fronds(ctx):
    e, out = L.eyes_mid(ctx), B.fronds(ctx)
    for k in range(7):
        x = (k - 3) * 0.03
        b = V((x, e.y + 0.03 + abs(x) * 0.4, e.z - 0.09))
        pts = [tuple(b), tuple(b + V((x * 0.3, -0.01, -0.03))), tuple(b + V((x * 0.5, 0.0, -0.06)))]
        out.append({'pts': pts, 'radii': [0.012, 0.016, 0.003], 'root': B.THICKET_DK, 'tip': B.LEAF, 'glow': 0.0})
    for dx in (-0.08, -0.03, 0.03, 0.08):
        b = V((dx, e.y + 0.14, e.z + 0.13))
        out.append({'pts': [tuple(b), tuple(b + V((dx * 0.4, 0.02, 0.05))), tuple(b + V((dx * 0.7, 0.05, 0.08)))], 'radii': [0.014, 0.018, 0.003],
                    'root': B.THICKET, 'tip': B.LEAF, 'glow': 0.0})
    return out


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if p.z > e.z + 0.02 and p.y > e.y + 0.05 and n.z > 0.0:
        f = noise.noise(p * 26)
        return FLOWER if f > 0.62 else B.LEAF if f > 0.35 else B.THICKET
    got = B.paint(ctx, p, n)
    return FLOWER if got in (B.THICKET, B.LEAF) and noise.noise(p * 26) > 0.62 else got
