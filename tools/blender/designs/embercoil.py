# Embercoil, the Salamander Elemental (docs/designs/hearth-line.md). Blender space: -Y forward,
# +Z up, metres of the game's export. Legs end on the ground (z ~0.05) in three-toed feet.
import math
from mathutils import Vector as V, noise

VOXEL = 0.011
RED, CREAM, CHAR, TOE = '#d8431c', '#ffd28a', '#3a1610', '#ffe0b0'
CRACK, CRACK_GLOW = '#ffb13a', '#ff9a1f'
FROND_ROOT, FROND_TIP = '#9a1c0a', '#ffe27a'
FORE = [(s, (0.29 * s, -0.44, 0.055)) for s in (1, -1)]
HIND = [(s, (0.30 * s, 0.12, 0.055)) for s in (1, -1)]


def graph(ctx):
    P = {
        'tip': ((0, 1.00, 0.33), 0.085), 't2': ((0, 0.85, 0.36), 0.10), 't1': ((0, 0.68, 0.39), 0.13),
        't0': ((0, 0.50, 0.41), 0.17), 'hips': ((0, 0.29, 0.43), 0.24), 'mid': ((0, 0.02, 0.52), (0.28, 0.26)),
        'chest': ((0, -0.25, 0.62), 0.27), 'neck': ((0, -0.42, 0.70), 0.235),
    }
    E = [('tip', 't2'), ('t2', 't1'), ('t1', 't0'), ('t0', 'hips'), ('hips', 'mid'), ('mid', 'chest'), ('chest', 'neck')]
    for s, side in ((1, 'L'), (-1, 'R')):
        P['bu' + side] = ((0.17 * s, 0.30, 0.36), 0.15)
        P['bk' + side] = ((0.27 * s, 0.28, 0.21), 0.12)
        P['ba' + side] = ((0.29 * s, 0.22, 0.08), 0.1)
        P['bf' + side] = ((0.30 * s, 0.12, 0.055), 0.105)
        E += [('hips', 'bu' + side), ('bu' + side, 'bk' + side), ('bk' + side, 'ba' + side), ('ba' + side, 'bf' + side)]
        P['fu' + side] = ((0.17 * s, -0.30, 0.58), 0.14)
        P['fe' + side] = ((0.25 * s, -0.30, 0.36), 0.11)
        P['fw' + side] = ((0.28 * s, -0.35, 0.10), 0.095)
        P['fp' + side] = ((0.29 * s, -0.44, 0.055), 0.105)
        E += [('chest', 'fu' + side), ('fu' + side, 'fe' + side), ('fe' + side, 'fw' + side), ('fw' + side, 'fp' + side)]
    return {'points': P, 'edges': E}


def _eyes(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def blobs(ctx):
    e = _eyes(ctx)
    out = [
        # A narrower skull with a longer snout: heraldic salamander, not a frog.
        ('head', (0, e.y + 0.2, e.z - 0.07), (0.25, 0.28, 0.22)),
        ('snout', (0, e.y + 0.0, e.z - 0.13), (0.19, 0.2, 0.12)),
        ('chestPuff', (0, -0.36, 0.52), (0.19, 0.14, 0.16)),
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, 0.09, 0.07))), (0.1, 0.09, 0.06)) for s in (1, -1)]
    # Three round toes fanned at the front of every foot, fused into it by the remesh.
    for s, (x, y, z) in FORE + HIND:
        for k in (-1, 0, 1):
            out.append(('toe', (x + k * 0.05, y - 0.06 + abs(k) * 0.02, 0.045), (0.045, 0.055, 0.042)))
    return out


def brushes(ctx):
    e, out = _eyes(ctx), []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.035, 0.085)), 0.085, 0.036))    # brow ridge, stronger
        out.append((ey + V((0.07 * s, 0.05, -0.10)), 0.10, -0.015))    # lean cheek
    out.append((e + V((0, 0.02, 0.05)), 0.06, -0.018))                  # dip between the brows
    return out


def fronds(ctx):
    """Flame fronds: three per side behind the cheeks, and a three-frond crest on the crown."""
    e, out = _eyes(ctx), []

    def frond(root, d, length, r, lean_up=0.35, wave=0.03):
        d = V(d).normalized()
        side = d.cross(V((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        # A flame tongue: narrow at the root, swelling, then licking to a point that curls
        # upward, with an S-shaped flicker sideways.
        pts = []
        ts = (0.0, 0.18, 0.4, 0.62, 0.82, 1.0)
        for t in ts:
            p = V(root) + d * length * t + V((0, 0, lean_up * length * t * t * 1.4)) + side * math.sin(t * math.pi * 2.0) * wave
            pts.append(tuple(p))
        return {'pts': pts, 'radii': [r * 0.55, r * 1.1, r * 1.25, r * 0.9, r * 0.45, r * 0.06], 'root': FROND_ROOT, 'tip': FROND_TIP, 'glow': 1.0}

    for s in (1, -1):
        base = e + V((0.19 * s, 0.19, -0.05))
        for i, (up, back, length) in enumerate(((0.55, 0.45, 0.30), (0.15, 0.55, 0.34), (-0.25, 0.45, 0.26))):
            out.append(frond(base + V((0, 0, (1 - i) * 0.06)), (0.8 * s, back, up), length, 0.042, 0.45, 0.05 * s))
    top = e + V((0, 0.2, 0.15))
    # The crest: one tall flame with a smaller tongue either side, like a heraldic crown of fire.
    for dx, length, r in ((-0.05, 0.2, 0.034), (0.0, 0.32, 0.05), (0.05, 0.2, 0.034)):
        out.append(frond(top + V((dx, 0, 0)), (dx * 4, 0.55, 0.9), length, r, 0.3, 0.035))
    return out


def paint(ctx, p, n):
    if p.z < 0.085 and abs(p.x) > 0.18:
        return TOE
    body = p.z > 0.28 and abs(p.x) < 0.3 and -0.3 < p.y < 0.55
    # The inner furnace: branching cracks where two Voronoi cells meet, on the flanks and belly.
    if body and abs(n.x) > 0.45 and p.z < 0.6:
        d, _ = noise.voronoi(V((p.x * 6, p.y * 5, p.z * 6)), distance_metric='DISTANCE')
        if d[1] - d[0] < 0.045:
            return (CRACK, CRACK_GLOW)
    if n.z < -0.35 and p.z < 0.62 and abs(p.x) < 0.24:
        return CREAM
    # Rounded charcoal saddles down the spine.
    if n.z > 0.35:
        for cy in (0.42, 0.18, -0.06):
            if (V((p.x * 1.4, p.y - cy, 0))).length < 0.1:
                return CHAR
    return RED
