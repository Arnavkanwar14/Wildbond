# Galefang, the Sky-Runner (docs/designs/chain-line.md): Sköll, son of Fenrir, the wolf who runs
# across the sky after the sun. Zephling's wind flecks became a streaming mane of wind ribbons and
# a banner tail; it still wears the broken collar and chain of its line.
import math
from mathutils import Vector as V
import wolf_common as W

VOXEL = 0.009
SMOOTH = 45
BODY, BELLY, BACK, NOSE, PAW = '#3f5f86', '#dfeaf0', '#223650', '#141a24', '#d8e4ec'
WIND_ROOT, WIND_TIP, SWIRL = '#bfe8f0', '#7ff0dc', '#7ff0dc'
graph = W.graph


def blobs(ctx):
    return W.body_blobs(ctx) + W.ears(ctx)


def brushes(ctx):
    return W.head_brushes(ctx)


def fronds(ctx):
    """Wind ribbons: a mane streaming back from the neck and shoulders, and a banner tail."""
    e = W.eyes_mid(ctx)
    out = []

    def ribbon(root, d, length, r, wave, glow=0.6):
        d = V(d).normalized()
        side = d.cross(V((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        pts = [tuple(V(root) + d * length * t + side * math.sin(t * math.pi * 2.4) * wave + V((0, 0, 0.05 * math.sin(t * math.pi)))) for t in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]
        return {'pts': pts, 'radii': [r, r * 1.1, r * 0.95, r * 0.75, r * 0.45, r * 0.08], 'root': WIND_ROOT, 'tip': WIND_TIP, 'glow': glow}

    # The mane: long, thin wind ribbons flowing back along the neck and over the shoulders.
    for i, (x, z, up, length) in enumerate(((0.0, 0.9, 0.12, 0.5), (0.06, 0.86, 0.05, 0.44), (-0.06, 0.86, 0.05, 0.44),
                                            (0.11, 0.8, -0.05, 0.36), (-0.11, 0.8, -0.05, 0.36))):
        root = V((x, e.y + 0.34, z))
        out.append(ribbon(root, (x * 1.5, 1.0, up), length, 0.024, 0.045 * (1 if i % 2 else -1)))
    # The banner tail: ribbons streaming from the tail brush.
    for k, (dx, up, length) in enumerate(((0.0, 0.25, 0.4), (0.05, 0.05, 0.32), (-0.05, 0.1, 0.3))):
        out.append(ribbon(V((dx, 0.84, 0.72)), (dx * 3, 1.0, up), length, 0.022, 0.05 * (1 if k % 2 else -1), 0.5))
    return out


def paint(ctx, p, n):
    if W.is_nose(ctx, p):
        return NOSE
    if W.is_paw(p):
        return PAW
    # Wind swirls on the shoulders and haunches: glowing spiral arcs.
    for cy, cz in ((-0.26, 0.62), (0.26, 0.6)):
        if abs(n.x) > 0.5:
            dy, dz = p.y - cy, p.z - cz
            r = math.hypot(dy, dz)
            a = math.atan2(dz, dy)
            if 0.04 < r < 0.12 and abs(math.sin(a * 1 + r * 55)) < 0.2:
                return (SWIRL, '#3fa89a')
    e = W.eyes_mid(ctx)
    if n.z < -0.25 and p.z < 0.62:
        return BELLY
    # A clean pale mask: the lower muzzle and throat, bounded by one smooth line.
    if p.y < e.y + 0.12 and p.z < e.z - 0.1 - (p.y - e.y) * 0.15:
        return BELLY
    if n.z > 0.5 and p.z > 0.6:
        return BACK
    return BODY
