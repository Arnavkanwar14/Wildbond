# Duskmaw, the Moon-Chaser (docs/designs/chain-line.md): Hati, son of Fenrir, the wolf who hunts
# the moon across the night sky. Deep indigo coat scattered with glowing stars, a pale crescent
# moon on its brow, a mane of shadow flames, short swept horns; the broken chain of its line.
import math
from mathutils import Vector as V, noise
import wolf_common as W

VOXEL = 0.009
SMOOTH = 45
BODY, BELLY, BACK, NOSE, PAW = '#2e2b4e', '#8d88b4', '#16132a', '#0c0a14', '#6f6a96'
MOON, MOON_GLOW, STAR, STAR_GLOW = '#f1ecff', '#b8a8ff', '#e8e0ff', '#a08cff'
SHADOW_ROOT, SHADOW_TIP, HORN = '#1a1430', '#b69cff', '#2a2440'
graph = W.graph


def blobs(ctx):
    e = W.eyes_mid(ctx)
    horns = [('peakHorn', (0.07 * s, e.y + 0.2, e.z + 0.14), (0.035, 0.16, (-0.9, -s * 0.25, 0))) for s in (1, -1)]
    return W.body_blobs(ctx) + W.ears(ctx, 0.45) + horns


def brushes(ctx):
    return W.head_brushes(ctx)


def fronds(ctx):
    """Shadow flames: a mane licking up and back from the neck, and a flame at the tail end."""
    e, out = W.eyes_mid(ctx), []

    def flame(root, d, length, r, wave):
        d = V(d).normalized()
        side = d.cross(V((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        pts = [tuple(V(root) + d * length * t + side * math.sin(t * math.pi * 2) * wave + V((0, 0, 0.12 * length * t * t))) for t in (0, 0.2, 0.42, 0.64, 0.84, 1.0)]
        return {'pts': pts, 'radii': [r * 0.6, r * 1.2, r * 1.2, r * 0.85, r * 0.45, r * 0.05], 'root': SHADOW_ROOT, 'tip': SHADOW_TIP, 'glow': 0.9}

    for i, (x, z, up, length) in enumerate(((0.0, 0.9, 0.45, 0.32), (0.07, 0.85, 0.35, 0.28), (-0.07, 0.85, 0.35, 0.28),
                                            (0.1, 0.78, 0.25, 0.22), (-0.1, 0.78, 0.25, 0.22), (0.0, 0.8, 0.5, 0.24))):
        out.append(flame(V((x, e.y + 0.36 + (0.08 if i == 5 else 0), z)), (x * 1.5, 1.0, up), length, 0.034, 0.03 * (1 if i % 2 else -1)))
    out.append(flame(V((0, 0.86, 0.72)), (0, 0.8, 0.6), 0.26, 0.05, 0.03))
    return out


def paint(ctx, p, n):
    e = W.eyes_mid(ctx)
    if W.is_nose(ctx, p):
        return NOSE
    if W.is_paw(p):
        return PAW
    # The crescent moon on the brow: a disc minus an offset disc.
    if p.y < e.y + 0.3 and n.y < -0.2 and p.z > e.z + 0.03:
        dx, dz = p.x, p.z - (e.z + 0.12)
        if dx * dx + dz * dz < 0.055 ** 2 and (dx - 0.025) ** 2 + (dz - 0.015) ** 2 > 0.045 ** 2:
            return (MOON, MOON_GLOW)
    if p.z > e.z + 0.1 and abs(p.x) > 0.04 and p.y > e.y + 0.3:
        return HORN if p.z > e.z + 0.2 else BACK
    # Stars scattered over the back and flanks.
    if n.z > -0.2 and p.z > 0.5 and p.y > -0.3:
        if noise.noise(p * 40) > 0.62:
            return (STAR, STAR_GLOW)
    if n.z < -0.25 and p.z < 0.62:
        return BELLY
    if p.y < e.y + 0.12 and p.z < e.z - 0.1 - (p.y - e.y) * 0.15:
        return BELLY
    if n.z > 0.5 and p.z > 0.6:
        return BACK
    return BODY
