# Scaldrin, the Steam Kappa (docs/designs/hearth-line.md). Cinderlet's fire met the rain: a
# round, calm bather with a steaming stone dish (the kappa's sara) sculpted into its crown, river
# stones down its back, steam-plume gills and a paddle tail ending in a puff of steam.
# Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V

VOXEL = 0.011
TEAL, DEEP, CREAM, TOE = '#2b8596', '#143f55', '#e6f3ee', '#eef6f2'
STONE, RIM, WATER, WARM = '#8d9ea8', '#9aa6ab', '#c4f1f0', '#ff9b45'
STEAM_ROOT, STEAM_TIP = '#d6ecf0', '#ffffff'
FORE = [(0.33 * s, -0.43, 0.06) for s in (1, -1)]
HIND = [(0.34 * s, 0.11, 0.06) for s in (1, -1)]
STONES = [((0, 0.36, 0.64), (0.10, 0.12, 0.06)), ((0, 0.12, 0.71), (0.12, 0.13, 0.065)), ((0, -0.12, 0.72), (0.10, 0.11, 0.06))]


def graph(ctx):
    P = {
        'tip': ((0, 0.93, 0.27), (0.11, 0.07)), 't2': ((0, 0.81, 0.29), (0.12, 0.08)), 't1': ((0, 0.66, 0.31), 0.15),
        't0': ((0, 0.49, 0.33), 0.2), 'hips': ((0, 0.26, 0.37), 0.3), 'mid': ((0, 0.0, 0.43), (0.34, 0.31)),
        'chest': ((0, -0.24, 0.5), 0.3), 'neck': ((0, -0.40, 0.56), 0.26),
    }
    E = [('tip', 't2'), ('t2', 't1'), ('t1', 't0'), ('t0', 'hips'), ('hips', 'mid'), ('mid', 'chest'), ('chest', 'neck')]
    for s, side in ((1, 'L'), (-1, 'R')):
        P['bu' + side] = ((0.2 * s, 0.27, 0.3), 0.17)
        P['bk' + side] = ((0.3 * s, 0.25, 0.17), 0.135)
        P['ba' + side] = ((0.33 * s, 0.21, 0.08), 0.115)
        P['bf' + side] = ((0.34 * s, 0.11, 0.06), 0.12)
        E += [('hips', 'bu' + side), ('bu' + side, 'bk' + side), ('bk' + side, 'ba' + side), ('ba' + side, 'bf' + side)]
        P['fu' + side] = ((0.2 * s, -0.28, 0.46), 0.16)
        P['fe' + side] = ((0.29 * s, -0.29, 0.3), 0.125)
        P['fw' + side] = ((0.32 * s, -0.33, 0.1), 0.11)
        P['fp' + side] = ((0.33 * s, -0.43, 0.06), 0.12)
        E += [('chest', 'fu' + side), ('fu' + side, 'fe' + side), ('fe' + side, 'fw' + side), ('fw' + side, 'fp' + side)]
    return {'points': P, 'edges': E}


def _eyes(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def _dish(ctx):
    e = _eyes(ctx)
    return V((0, e.y + 0.21, e.z + 0.14))


def blobs(ctx):
    e = _eyes(ctx)
    out = [
        ('head', (0, e.y + 0.21, e.z - 0.08), (0.29, 0.28, 0.24)),
        ('snout', (0, e.y + 0.03, e.z - 0.15), (0.21, 0.17, 0.12)),
        ('tailPuff', (0, 1.0, 0.3), (0.13, 0.12, 0.12)),
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, 0.09, 0.06))), (0.1, 0.09, 0.06)) for s in (1, -1)]
    for c, r in STONES:
        out.append(('stone', c, r))
    for x, y, z in FORE + HIND:
        for k in (-1, 0, 1):
            out.append(('toe', (x + k * 0.055, y - 0.065 + abs(k) * 0.02, 0.048), (0.05, 0.06, 0.046)))
    return out


def brushes(ctx):
    e, d, out = _eyes(ctx), _dish(ctx), []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.035, 0.08)), 0.085, 0.022))   # soft brow
        out.append((ey + V((0.08 * s, 0.05, -0.1)), 0.11, 0.0))       # no chubby cheeks
    out.append((e + V((0, 0.02, 0.05)), 0.06, -0.018))                  # dip between the brows
    # The sara: a raised stone rim round a sunken bowl in the crown.
    for k in range(16):
        a = k / 16 * math.tau
        out.append((d + V((math.cos(a) * 0.13, math.sin(a) * 0.13, 0)), 0.06, 0.028))
    out.append((d, 0.11, -0.05))
    return out


def fronds(ctx):
    """Steam: wisps rising from the dish, and soft plumes where the gills were."""
    e, d, out = _eyes(ctx), _dish(ctx), []

    def wisp(root, direction, length, r, wave, glow, puffy=False):
        dv = V(direction).normalized()
        side = dv.cross(V((0, 1, 0)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        pts = [tuple(V(root) + dv * length * t + side * math.sin(t * math.pi * 2.2) * wave) for t in (0.0, 0.2, 0.42, 0.64, 0.84, 1.0)]
        # Steam is puffy, not pointed: round swells along the wisp and a soft round end.
        radii = [r * 0.6, r * 1.15, r * 1.3, r * 1.1, r * 0.7, r * 0.2] if not puffy else [r * 0.7, r * 1.35, r * 0.95, r * 1.45, r * 1.1, r * 0.8]
        return {'pts': pts, 'radii': radii, 'root': STEAM_ROOT, 'tip': STEAM_TIP, 'glow': glow}

    for k, (dx, dy, length) in enumerate(((-0.05, 0.02, 0.3), (0.04, -0.03, 0.38), (0.0, 0.05, 0.24))):
        out.append(wisp(d + V((dx, dy, 0.0)), (dx * 1.5, 0.25 + dy, 1.0), length, 0.035, 0.05 * (1 if k % 2 else -1), 0.35))
    for s in (1, -1):
        base = e + V((0.21 * s, 0.2, -0.05))
        for i, (up, back, length) in enumerate(((0.6, 0.4, 0.24), (0.25, 0.55, 0.28), (-0.15, 0.45, 0.2))):
            out.append(wisp(base + V((0, 0, (1 - i) * 0.06)), (0.75 * s, back, up), length * 0.7, 0.04, 0.02 * s, 0.25, puffy=True))
    return out


def paint(ctx, p, n):
    d = _dish(ctx)
    h = V((p.x - d.x, p.y - d.y, 0)).length
    if abs(p.z - d.z) < 0.1 and n.z > 0.2:
        if h < 0.095:
            # Hot water, with the old fire still glowing warm at the bottom.
            return (WATER, WARM) if h < 0.05 else WATER
        if h < 0.17:
            return RIM
    for c, r in STONES:
        if ((p.x - c[0]) / r[0]) ** 2 + ((p.y - c[1]) / r[1]) ** 2 + ((p.z - c[2]) / r[2]) ** 2 < 1.25 and n.z > 0.2:
            return STONE
    if p.y > 0.9:
        return (TOE, '#1a2a2e')          # the steam puff on the tail, a faint glow
    if p.z < 0.09 and abs(p.x) > 0.2:
        return TOE
    if n.z < -0.3 and p.z < 0.52 and abs(p.x) < 0.27:
        return CREAM
    if n.z > 0.5 and p.y > -0.3 and math.sin(p.y * 13 + p.x * 4) > 0.55:
        return DEEP
    return TEAL
