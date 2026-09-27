# Salamagnus, the Salamander King (docs/designs/finals.md): Embercoil's final form. The fire
# elemental grown into a heraldic king of the blaze: a five-flame crown, a ridge of obsidian
# spines with burning tips where the coals were, the inner furnace broken wide open in the flanks
# and a forge-heart glowing through a grille on the chest. Same skeleton as Embercoil, shown
# 1.25x in game. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import embercoil as B

VOXEL = 0.011
RED, CREAM, OBSIDIAN, TOE, BACKRED = '#a8261a', '#f0b070', '#1c0c0a', '#f4d0a0', '#6e1810'
CRACK, CRACK_GLOW, CORE, CORE_GLOW = '#ffc23a', '#ff8a12', '#ffe07a', '#ffae2a'
graph = B.graph
# The top of the back along the spine (y -> z of the skin surface), for placing and painting spines.
BACK = [(-0.3, 0.9), (0.0, 0.8), (0.2, 0.72), (0.38, 0.64), (0.56, 0.56)]
SPINES = [(-0.2, 0.2), (0.0, 0.25), (0.2, 0.21), (0.38, 0.16), (0.54, 0.12)]


def back_z(y):
    for (y0, z0), (y1, z1) in zip(BACK, BACK[1:]):
        if y <= y1:
            t = max(0.0, min(1.0, (y - y0) / (y1 - y0)))
            return z0 + (z1 - z0) * t
    return BACK[-1][1]


def blobs(ctx):
    out = B.blobs(ctx)
    out += [
        # A proud, deep chest: the heraldic salamander rampant.
        ('chestKeel', (0, -0.42, 0.5), (0.22, 0.14, 0.2)),
        # Obsidian shoulder plates over the forelegs.
        ('shoulderL', (0.22, -0.26, 0.66), (0.13, 0.16, 0.1)),
        ('shoulderR', (-0.22, -0.26, 0.66), (0.13, 0.16, 0.1)),
    ]
    # The coals became a ridge of volcanic spines, leaning back.
    for y, h in SPINES:
        out.append(('peakSpine', (0, y, back_z(y) + h * 0.3), (0.065, h, (-0.45, 0, 0))))
    return out


def brushes(ctx):
    return B.brushes(ctx)


def fronds(ctx):
    e = B._eyes(ctx)
    out = []

    def flame(root, d, length, r, lean_up, wave, glow=1.0):
        d = V(d).normalized()
        side = d.cross(V((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        pts = [tuple(V(root) + d * length * t + V((0, 0, lean_up * length * t * t * 1.4)) + side * math.sin(t * math.pi * 2.0) * wave)
               for t in (0.0, 0.18, 0.4, 0.62, 0.82, 1.0)]
        return {'pts': pts, 'radii': [r * 0.55, r * 1.1, r * 1.25, r * 0.9, r * 0.45, r * 0.06], 'root': '#8a1408', 'tip': '#ffe27a', 'glow': glow}

    # Gill fronds, longer than Embercoil's: three per side sweeping back like a lion's mane of fire.
    for s in (1, -1):
        base = e + V((0.19 * s, 0.19, -0.05))
        for i, (up, back, length) in enumerate(((0.55, 0.5, 0.4), (0.15, 0.6, 0.46), (-0.25, 0.5, 0.34))):
            out.append(flame(base + V((0, 0, (1 - i) * 0.06)), (0.8 * s, back, up), length, 0.05, 0.45, 0.05 * s))
    # The crown: five flames fanned round the top of the skull, the middle one tallest.
    top = e + V((0, 0.2, 0.15))
    for dx, length, r in ((-0.12, 0.26, 0.036), (-0.06, 0.34, 0.044), (0.0, 0.46, 0.058), (0.06, 0.34, 0.044), (0.12, 0.26, 0.036)):
        out.append(flame(top + V((dx, abs(dx) * 0.4, -abs(dx) * 0.3)), (dx * 5, 0.45, 0.9), length, r, 0.3, 0.035))
    # The tail torch: a real blaze at the tail end.
    tip = V((0, 1.0, 0.36))
    for dx, length, r in ((-0.04, 0.26, 0.05), (0.0, 0.38, 0.07), (0.04, 0.26, 0.05)):
        out.append(flame(tip + V((dx, 0, 0)), (dx * 5, 0.35, 1.0), length, r, 0.2, 0.03))
    return out


def paint(ctx, p, n):
    if p.z < 0.085 and abs(p.x) > 0.18:
        return TOE
    # The spines: obsidian, burning at the tips.
    bz = back_z(p.y)
    if abs(p.x) < 0.08 and p.z > bz + 0.03 and -0.3 < p.y < 0.66:
        return (CORE, CORE_GLOW) if p.z > bz + 0.12 else OBSIDIAN
    # Shoulder plates.
    for s in (1, -1):
        if ((p.x - 0.22 * s) / 0.14) ** 2 + ((p.y + 0.26) / 0.17) ** 2 + ((p.z - 0.66) / 0.11) ** 2 < 1.1 and n.z > 0.1:
            return OBSIDIAN
    # The furnace breaking through: a few long glowing seams low on the flanks and belly.
    body = 0.2 < p.z < 0.58 and abs(p.x) < 0.34 and -0.35 < p.y < 0.55
    if body and (abs(n.x) > 0.45 or n.z < -0.3):
        d, _ = noise.voronoi(V((p.x * 3.5, p.y * 3, p.z * 3.5)), distance_metric='DISTANCE')
        if d[1] - d[0] < 0.035:
            return (CRACK, CRACK_GLOW)
    if n.z < -0.35 and p.z < 0.62 and abs(p.x) < 0.24:
        return CREAM
    if n.z > 0.5 and -0.25 < p.y < 0.6:
        return BACKRED
    return RED
