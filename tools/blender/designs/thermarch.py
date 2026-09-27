# Thermarch, the Kappa King (docs/designs/finals.md): Scaldrin's final form, after Kuzenbo, king
# of the kappa. A kappa's shell has grown over its back and a hot spring sits in the shell, steam
# rising in columns; the head dish keeps its warm glow. Same skeleton as Scaldrin, shown 1.25x in
# game. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import scaldrin as S

VOXEL = 0.011
TEAL, DEEP, CREAM, TOE = '#1f6a78', '#0f3246', '#d8ebe4', '#e6f2ee'
SHELL, SEAM, RIM, WATER, WARM = '#3a5a52', '#1a2c2a', '#8d9aa0', '#bff0ee', '#ff9b45'
POOL = V((0, 0.08, 0.86))
graph = S.graph


def blobs(ctx):
    out = [b for b in S.blobs(ctx) if b[0] != 'stone']
    out += [
        # The shell: a broad dome over the whole back, flaring a little over the flanks.
        ('shell', (0, 0.06, 0.64), (0.4, 0.46, 0.22)),
        ('shellRim', (0, 0.06, 0.56), (0.44, 0.5, 0.1)),
        # A heavier jaw and neck: a king, not a bather.
        ('neckMass', (0, -0.38, 0.6), (0.26, 0.18, 0.2)),
    ]
    return out


def brushes(ctx):
    out = S.brushes(ctx)
    # The spring: a raised stone rim round a sunken pool in the top of the shell.
    for k in range(20):
        a = k / 20 * math.tau
        out.append((POOL + V((math.cos(a) * 0.2, math.sin(a) * 0.24, 0)), 0.08, 0.03))
    out.append((POOL, 0.19, -0.07))
    return out


def fronds(ctx):
    out = S.fronds(ctx)
    # Steam columns rising from the spring, taller and puffier than the dish's wisps.
    for k, (dx, dy, length) in enumerate(((-0.08, 0.04, 0.46), (0.07, -0.05, 0.58), (0.02, 0.12, 0.38))):
        root = POOL + V((dx, dy, -0.02))
        side = V((1, 0, 0))
        pts = [tuple(root + V((dx * 0.8 * t, 0.15 * length * t, length * t)) + side * math.sin(t * math.pi * 2.2) * 0.05 * (1 if k % 2 else -1))
               for t in (0.0, 0.2, 0.42, 0.64, 0.84, 1.0)]
        out.append({'pts': pts, 'radii': [0.04, 0.07, 0.055, 0.08, 0.065, 0.04], 'root': '#d6ecf0', 'tip': '#ffffff', 'glow': 0.3})
    return out


def paint(ctx, p, n):
    # The spring in the shell: hot water, glowing warm at its deepest.
    h = V(((p.x - POOL.x) / 1.0, (p.y - POOL.y) / 1.2, 0)).length
    if p.z > 0.72 and n.z > 0.3 and h < 0.24:
        if h < 0.15:
            return (WATER, WARM) if h < 0.08 else WATER
        return RIM
    # The shell: plates split by dark seams, over the back only.
    if p.z > 0.52 and n.z > -0.15 and -0.42 < p.y < 0.56 and not (p.y < -0.34 and p.z > 0.7):
        d, _ = noise.voronoi(V((p.x * 5, p.y * 5, p.z * 3)), distance_metric='DISTANCE')
        return SEAM if d[1] - d[0] < 0.06 else SHELL
    got = S.paint(ctx, p, n)
    swap = {S.TEAL: TEAL, S.DEEP: DEEP, S.CREAM: CREAM}
    if isinstance(got, str):
        return swap.get(got, got)
    return got
