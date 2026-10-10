# Oneirmoth (docs/designs/wild-evos.md): Hollowmoth grown into one of the Oneiroi, the dark-winged
# spirits who fly out of Erebos each night to carry dreams. The mask gains a third, glowing dream-
# eye; a crest of dark plumes rises from the hood; dream smoke trails from the abdomen tip. The
# game's torn wings stay. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import hollowmoth as B

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes = B.graph, B.brushes
EYE3 = V((0, B.HEAD.y - 0.07, B.HEAD.z + 0.045))


def blobs(ctx):
    return B.blobs(ctx) + [('hoodPeak', (0, -0.1, 1.36), (0.07, 0.07, 0.06))]


def fronds(ctx):
    out = B.fronds(ctx)
    for dx, length in ((-0.035, 0.14), (0.0, 0.19), (0.035, 0.14)):
        b = V((dx, -0.1, 1.39))
        pts = [tuple(b), tuple(b + V((dx * 0.6, 0.04, 0.07))), tuple(b + V((dx, 0.1, length * 0.8))), tuple(b + V((dx * 1.2, 0.17, length)))]
        out.append({'pts': pts, 'radii': [0.016, 0.018, 0.012, 0.003], 'root': B.DUSK_DK, 'tip': B.BAND, 'glow': 0.5})
    b = V((0, 0.33, 1.2))
    pts = [tuple(b + V((0.02 * math.sin(t * 7), 0.24 * t, 0.04 * math.sin(t * 5)))) for t in (0, 0.25, 0.5, 0.75, 1.0)]
    out.append({'pts': pts, 'radii': [0.01, 0.018, 0.02, 0.014, 0.004], 'root': B.BAND, 'tip': '#e8e0ff', 'glow': 0.9})
    return out


def paint(ctx, p, n):
    d = (p - EYE3).length
    if d < 0.018 and n.y < -0.3:
        return ('#ffffff', '#b89cff') if d > 0.008 else ('#6a4ab8', '#6a4ab8')
    return B.paint(ctx, p, n)
