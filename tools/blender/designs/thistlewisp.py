# Thistlewisp (docs/designs/wild.md): a will-o'-the-wisp born from thistle-down. A soft round
# seed core with a face, a crown of glowing silk filaments that each end in a tiny parachute of
# fluff, two leaf arms and a stalk trailing below to a glowing seed bead. Puff skeleton: core
# ~0.62 m up, tuft above, arms at the sides, stem0/stem1 below. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise

VOXEL = 0.006
SMOOTH = 30
FLUFF, FLUFF_DK, CHEEK, LEAF, LEAF_DK = '#f3eee2', '#d9cfb8', '#f6d2c8', '#7fae55', '#557f36'
SILK, SILK_TIP, BEAD, BEAD_GLOW = '#e8f4ef', '#9ff0dc', '#bff6ea', '#5fd8c0'
CORE = V((0, 0.01, 0.63))


def graph(ctx):
    # A thin line only; the core is an ellipsoid. The stalk is a curve (fronds).
    P = {'top': ((0, 0.01, 0.7), 0.04), 'mid': ((0, 0.01, 0.6), 0.05), 'low': ((0, 0.01, 0.52), 0.04)}
    return {'points': P, 'edges': [('top', 'mid'), ('mid', 'low')]}


def blobs(ctx):
    out = [
        ('core', tuple(CORE), (0.165, 0.155, 0.152)),
        # A soft fluffy crown on top, where the filaments root.
        ('crown', (0, 0.03, 0.73), (0.13, 0.12, 0.07)),
        # The seed tip underneath, where the stalk leaves the body.
        ('seed', (0, 0.01, 0.48), (0.05, 0.05, 0.05)),
    ]
    # Leaf arms: a small pointed leaf either side.
    for s in (1, -1):
        out.append(('leaf', (0.175 * s, -0.02, 0.6), (0.06, 0.03, 0.035)))
        out.append(('peakLeaf', (0.22 * s, -0.02, 0.6), (0.028, 0.08, (0, s * 1.5708, 0))))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.04 * s, 0.01, -0.05)), 0.05, 0.012))   # round cheeks (a baby-stage wild)
    return out


def fronds(ctx):
    out = []
    # Silk filaments over the top and back, Fibonacci-spread, arcing outward like a seed clock,
    # each ending in a round puff of down.
    n = 22
    for i in range(n):
        y = 1 - (i + 0.5) / n * 0.95
        r = math.sqrt(max(0.0, 1 - y * y))
        a = i * 2.39996
        d = V((math.cos(a) * r, math.sin(a) * r, y)).normalized()
        if d.y < -0.45 and d.z < 0.7:         # keep the face clear
            continue
        root = CORE + V((d.x * 0.15, d.y * 0.14, d.z * 0.14))
        length = 0.14 + 0.04 * ((i * 7) % 5) / 4
        side = V((d.x, d.y, 0)).normalized() if abs(d.z) < 0.99 else V((1, 0, 0))
        pts = [tuple(root + d * length * t + side * 0.05 * t * t - V((0, 0, 0.03 * t * t))) for t in (0.0, 0.4, 0.75, 0.86, 0.93, 1.0)]
        out.append({'pts': pts, 'radii': [0.006, 0.0045, 0.004, 0.017, 0.02, 0.012], 'root': SILK, 'tip': SILK_TIP, 'glow': 0.6})
    # The stalk trailing below to a glowing seed bead.
    pts = [(0, 0.01, 0.48), (0, 0.025, 0.4), (0, 0.035, 0.33), (0, 0.04, 0.3), (0, 0.042, 0.28), (0, 0.043, 0.265)]
    out.append({'pts': pts, 'radii': [0.02, 0.014, 0.012, 0.028, 0.03, 0.02], 'root': LEAF_DK, 'tip': BEAD, 'glow': 0.8})
    return out


def paint(ctx, p, n):
    if abs(p.x) > 0.16 and abs(p.z - 0.6) < 0.06:
        return LEAF if p.z > 0.6 else LEAF_DK
    if p.z < 0.5:
        return LEAF_DK
    e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
    # Soft pink cheeks under the eyes.
    for s in (1, -1):
        c = ctx['eyes'][s] + V((0.035 * s, -0.005, -0.055))
        if (p - c).length < 0.03 and n.y < -0.3:
            return CHEEK
    # Fluffy, a little darker toward the back and underside.
    if n.z < -0.45:
        return FLUFF_DK
    return FLUFF
