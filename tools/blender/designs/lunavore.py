# Lunavore, Hati the Moon-Eater (docs/designs/finals.md): Duskmaw's final form. Hati finally
# swallows the moon: an eclipse rises behind its head, a dark disc with a glowing silver corona;
# its horns have grown into swept crescents, and the shadow-flame mane is heavier. Same skeleton
# as Duskmaw, shown 1.25x in game. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V
import wolf_common as W
import duskmaw as D

VOXEL = 0.009
SMOOTH = 45
BODY, BACK, DISC, CORONA, CORONA_GLOW = '#221f3c', '#0e0c1c', '#08070f', '#e8e0ff', '#b8a8ff'
HORN, HORN_TIP = '#2a2440', '#d8ccff'
graph = W.graph


def _halo(ctx):
    e = W.eyes_mid(ctx)
    return V((0, e.y + 0.46, e.z + 0.2)), 0.27


def blobs(ctx):
    c, r = _halo(ctx)
    return W.body_blobs(ctx) + W.fenrir_blobs(ctx) + W.ears(ctx, 0.45) + [
        ('chestKeel', (0, -0.36, 0.6), (0.17, 0.14, 0.18)),
        ('neckRuff', (0, -0.3, 0.8), (0.17, 0.15, 0.13)),
        # The eclipsed moon: a dark disc standing behind the head.
        ('disc', tuple(c), (r, 0.025, r)),
    ]


def brushes(ctx):
    return W.head_brushes(ctx)


def fronds(ctx):
    e, (c, r) = W.eyes_mid(ctx), _halo(ctx)
    out = D.fronds(ctx) + W.fangs(ctx) + W.gleipnir(ctx, '#e8e0ff')
    # The corona: four glowing arcs round the disc's rim, a little proud of it.
    for q in range(4):
        pts = []
        for k in range(8):
            a = (q + k / 7) * math.tau / 4
            pts.append(tuple(c + V((math.cos(a) * (r + 0.02), -0.03, math.sin(a) * (r + 0.02)))))
        out.append({'pts': pts, 'radii': [0.024] * 8, 'root': CORONA, 'tip': CORONA, 'glow': 1.0})
    # Crescent horns: sweeping up and back from the brow, curling forward at the tip.
    for s in (1, -1):
        root = V((0.08 * s, e.y + 0.18, e.z + 0.12))
        pts = [root, root + V((0.04 * s, 0.08, 0.12)), root + V((0.08 * s, 0.2, 0.2)), root + V((0.1 * s, 0.32, 0.2)), root + V((0.1 * s, 0.38, 0.12))]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [0.04, 0.036, 0.03, 0.02, 0.005], 'root': HORN, 'tip': HORN_TIP, 'glow': 0.5})
    return out


def paint(ctx, p, n):
    c, r = _halo(ctx)
    if abs(p.y - c.y) < 0.05 and math.hypot(p.x - c.x, p.z - c.z) < r + 0.01 and p.z > c.z - r * 0.55:
        return DISC
    got = D.paint(ctx, p, n)
    swap = {D.BODY: BODY, D.BACK: BACK}
    return swap.get(got, got) if isinstance(got, str) else got
