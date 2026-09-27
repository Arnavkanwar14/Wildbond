# Vaelgrim, the Guardian of the Sealed Shrine (docs/GAME-PLAN.md): an antlered stag-wolf in
# chains. A great pale wolf-bodied guardian with a mossy mane grown over its shoulders, branching
# antlers whose tips glow gold, gold rune spirals on shoulder and haunch, a heavy brush tail. The
# game's own collar and chains stay. Its skeleton is the big quadruped (shoulder/fore/paw,
# thigh/hock/foot); every point is read from the bones. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise

VOXEL = 0.018
SMOOTH = 40
COAT, COAT_DK, BELLY, BACK, NOSE, PAW = '#cfc6b2', '#a89e88', '#efe6cf', '#7d735f', '#2a2420', '#8a806c'
MOSS, MOSS_DK, ANTLER, ANTLER_TIP, RUNE, RUNE_GLOW = '#6f8f4a', '#4a6a30', '#e8dcc0', '#ffe08a', '#e8c34e', '#c89a20'


def B(ctx, name):
    return V(ctx['bone'](name))


def eyes_mid(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def graph(ctx):
    P = {'hips': (tuple(B(ctx, 'hips')), 0.16), 'spine': (tuple(B(ctx, 'spine')), 0.16), 'chest': (tuple(B(ctx, 'chest')), 0.16),
         'neck': (tuple(B(ctx, 'neck')), 0.18), 't0': (tuple(B(ctx, 'tail0')), 0.14), 't1': (tuple(B(ctx, 'tail1')), 0.12),
         't2': (tuple(B(ctx, 'tail1') + V((0, 0.4, 0.1))), 0.1)}
    E = [('t2', 't1'), ('t1', 't0'), ('t0', 'hips'), ('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck')]
    for side in ('L', 'R'):
        sh, fo, pw = B(ctx, 'shoulder' + side), B(ctx, 'fore' + side), B(ctx, 'paw' + side)
        th, hk, ft = B(ctx, 'thigh' + side), B(ctx, 'hock' + side), B(ctx, 'foot' + side)
        P['sh' + side], P['fo' + side], P['pw' + side] = (tuple(sh), 0.18), (tuple(fo), 0.14), (tuple(pw), 0.12)
        P['fg' + side] = (tuple(V((pw.x, pw.y - 0.05, 0.1))), 0.14)
        P['th' + side], P['hk' + side], P['ft' + side] = (tuple(th), 0.2), (tuple(hk), 0.13), (tuple(ft), 0.12)
        P['hg' + side] = (tuple(V((ft.x, ft.y - 0.05, 0.1))), 0.14)
        E += [('chest', 'sh' + side), ('sh' + side, 'fo' + side), ('fo' + side, 'pw' + side), ('pw' + side, 'fg' + side),
              ('hips', 'th' + side), ('th' + side, 'hk' + side), ('hk' + side, 'ft' + side), ('ft' + side, 'hg' + side)]
    return {'points': P, 'edges': E}


def blobs(ctx):
    e = eyes_mid(ctx)
    out = [
        ('chestMass', (0, -0.5, 1.05), (0.42, 0.5, 0.45)),
        ('waist', (0, 0.05, 1.02), (0.34, 0.5, 0.32)),
        ('haunch', (0, 0.52, 1.0), (0.38, 0.36, 0.38)),
        ('neckMass', (0, -0.82, 1.38), (0.3, 0.3, 0.36)),
        # The mossy mane: a heavy ruff over neck and shoulders.
        ('mane', (0, -0.76, 1.56), (0.54, 0.44, 0.42)),
        ('maneBack', (0, -0.45, 1.4), (0.44, 0.3, 0.3)),
        ('skull', (0, e.y + 0.4, e.z - 0.08), (0.42, 0.42, 0.38)),
        ('muzzle', (0, e.y + 0.02, e.z - 0.24), (0.2, 0.3, 0.15)),
        ('jaw', (0, e.y + 0.08, e.z - 0.34), (0.17, 0.24, 0.08)),
        ('nose', (0, e.y - 0.26, e.z - 0.19), (0.075, 0.055, 0.055)),
        ('tailBrush', tuple(B(ctx, 'tail1') + V((0, 0.2, 0.05))), (0.2, 0.4, 0.2)),
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.02 * s, 0.1, 0.1))), (0.14, 0.12, 0.08)) for s in (1, -1)]
    for s in (1, -1):
        out.append(('peakEar', (0.27 * s, -0.97, 1.98), (0.12, 0.36, (0.25, -s * 0.35, 0))))
    for side in ('L', 'R'):
        for name in ('paw', 'foot'):
            b = B(ctx, name + side)
            out.append(('pawPad', (b.x, b.y - 0.1, 0.09), (0.17, 0.22, 0.09)))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.14 * s, 0.1, -0.12)), 0.16, -0.03))   # lean cheek
    return out


def fronds(ctx):
    out = []
    # Antlers: a main beam per side sweeping up, out and back, with three tines, gold at the tips.
    for s in (1, -1):
        root = V((0.16 * s, -1.08, 2.0))
        beam = [root, root + V((0.12 * s, 0.05, 0.3)), root + V((0.3 * s, 0.2, 0.55)), root + V((0.38 * s, 0.42, 0.72)), root + V((0.36 * s, 0.6, 0.8))]
        out.append({'pts': [tuple(p) for p in beam], 'radii': [0.07, 0.06, 0.05, 0.035, 0.012], 'root': ANTLER, 'tip': ANTLER_TIP, 'glow': 0.9})
        for i, d in ((1, V((0.05 * s, -0.12, 0.22))), (2, V((0.12 * s, -0.08, 0.26))), (3, V((0.02 * s, -0.04, 0.24)))):
            b = beam[i]
            pts = [b, b + d * 0.5 + V((0, 0, 0.02)), b + d]
            out.append({'pts': [tuple(p) for p in pts], 'radii': [0.04, 0.03, 0.008], 'root': ANTLER, 'tip': ANTLER_TIP, 'glow': 0.9})
    return out


def paint(ctx, p, n):
    e = eyes_mid(ctx)
    if p.z < 0.2:
        return PAW
    if (p - V((0, e.y - 0.26, e.z - 0.19))).length < 0.09:
        return NOSE
    # The mossy mane.
    if ((((p.x / 0.55) ** 2 + ((p.y + 0.76) / 0.45) ** 2 + ((p.z - 1.56) / 0.43) ** 2) < 1.08) or (((p.x / 0.45) ** 2 + ((p.y + 0.45) / 0.31) ** 2 + ((p.z - 1.4) / 0.31) ** 2) < 1.08)) and n.z > -0.3:
        return MOSS if noise.noise(p * 6) > -0.15 else MOSS_DK
    # Gold rune spirals on shoulder and haunch.
    for cy, cz in ((-0.55, 1.05), (0.52, 1.0)):
        if abs(n.x) > 0.55:
            dy, dz = p.y - cy, p.z - cz
            r, a = math.hypot(dy, dz), math.atan2(dz, dy)
            if 0.06 < r < 0.24 and abs(math.sin(a + r * 28)) < 0.14:
                return (RUNE, RUNE_GLOW)
    if n.z < -0.3 and p.z < 1.0:
        return BELLY
    if p.y < e.y + 0.2 and p.z < e.z - 0.22:
        return BELLY
    if n.z > 0.55 and p.y > -0.4:
        return BACK
    return COAT if n.z > -0.2 else COAT_DK
