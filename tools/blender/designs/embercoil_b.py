# Embercoil, the Salamander Elemental (docs/designs/hearth-line.md). Blender space: -Y forward,
# +Z up, metres of the game's export. Legs end on the ground (z ~0.05) in wide feet.
import math
from mathutils import Vector as V

VOXEL = 0.011
RED, CREAM, CHAR, SEAM, TOE = '#d8431c', '#ffd28a', '#2e140e', '#ffa12a', '#ffcf8a'


def graph(ctx):
    P = {
        'tip': ((0, 1.00, 0.33), 0.085), 't2': ((0, 0.85, 0.36), 0.10), 't1': ((0, 0.68, 0.39), 0.13),
        't0': ((0, 0.50, 0.41), 0.17), 'hips': ((0, 0.29, 0.43), 0.24), 'mid': ((0, 0.02, 0.52), (0.28, 0.26)),
        'chest': ((0, -0.25, 0.62), 0.27), 'neck': ((0, -0.42, 0.70), 0.235),
    }
    E = [('tip', 't2'), ('t2', 't1'), ('t1', 't0'), ('t0', 'hips'), ('hips', 'mid'), ('mid', 'chest'), ('chest', 'neck')]
    for s, side in ((1, 'L'), (-1, 'R')):
        # Hind leg: thigh from the hips, knee, ankle, then a foot flat on the ground.
        P['bu' + side] = ((0.17 * s, 0.30, 0.36), 0.15)
        P['bk' + side] = ((0.27 * s, 0.28, 0.21), 0.12)
        P['ba' + side] = ((0.29 * s, 0.22, 0.08), 0.1)
        P['bf' + side] = ((0.30 * s, 0.12, 0.055), 0.105)
        E += [('hips', 'bu' + side), ('bu' + side, 'bk' + side), ('bk' + side, 'ba' + side), ('ba' + side, 'bf' + side)]
        # Foreleg: shoulder from the chest, elbow, wrist, paw on the ground.
        P['fu' + side] = ((0.17 * s, -0.30, 0.58), 0.14)
        P['fe' + side] = ((0.25 * s, -0.30, 0.36), 0.11)
        P['fw' + side] = ((0.28 * s, -0.35, 0.10), 0.095)
        P['fp' + side] = ((0.29 * s, -0.44, 0.055), 0.105)
        E += [('chest', 'fu' + side), ('fu' + side, 'fe' + side), ('fe' + side, 'fw' + side), ('fw' + side, 'fp' + side)]
    return {'points': P, 'edges': E}


def _eyes(ctx):
    e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
    return e


def blobs(ctx):
    e = _eyes(ctx)
    # The head wraps the game's eye positions: its front surface sits just behind the eyes.
    return [
        ('head', (0, e.y + 0.2, e.z - 0.08), (0.28, 0.27, 0.22)),
        ('snout', (0, e.y + 0.06, e.z - 0.13), (0.22, 0.17, 0.13)),
        ('chestPuff', (0, -0.36, 0.52), (0.19, 0.14, 0.16)),
    ]


def brushes(ctx):
    e, out = _eyes(ctx), []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.03, 0.09)), 0.08, 0.022))    # brow ridge
        out.append((ey + V((0.07 * s, 0.05, -0.10)), 0.10, 0.02))    # cheek
        out.append((V((0.30 * s, 0.13, 0.03)), 0.09, 0.012))        # hind foot spread
        out.append((V((0.30 * s, -0.46, 0.03)), 0.09, 0.012))       # fore foot spread
    out.append((e + V((0, 0.02, 0.05)), 0.06, -0.015))               # dip between the brows
    return out


def paint(ctx, p, n):
    if p.z < 0.075:
        return TOE
    body = p.z > 0.28 and abs(p.x) < 0.3
    if body and abs(n.x) > 0.55 and 0.35 < p.z < 0.7 and -0.2 < p.y < 0.45:
        # The inner furnace: glowing seams wrapping the flanks.
        if abs(math.sin(p.y * 15 + p.z * 5)) < 0.16:
            return SEAM
    if n.z < -0.35 and p.z < 0.62 and abs(p.x) < 0.24:
        return CREAM
    if n.z > 0.55 and p.y > -0.3 and math.sin(p.y * 16) > 0.35:
        return CHAR
    return RED
