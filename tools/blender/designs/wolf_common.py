# The grown Zephling body shared by Galefang and Duskmaw: a lean, deep-chested wolf with long
# legs, a real muzzle, tall ears and a full tail, following the quadruped skeleton exported for
# these species. Blender space: -Y forward, +Z up. Masses are ellipsoids over a thin skin spine
# (thick crowded skin points tear into webbing); legs and tail are skin chains.
import math
from mathutils import Vector as V


def graph(ctx):
    P = {
        'rump': ((0, 0.36, 0.56), 0.08), 'hips': ((0, 0.26, 0.55), 0.08), 'spine': ((0, 0.0, 0.57), 0.08),
        'chest': ((0, -0.28, 0.6), 0.08), 'neck': ((0, -0.42, 0.74), 0.09),
        't0': ((0, 0.44, 0.6), 0.07), 't1': ((0, 0.6, 0.66), 0.075), 't2': ((0, 0.76, 0.7), 0.07),
    }
    E = [('t2', 't1'), ('t1', 't0'), ('t0', 'rump'), ('rump', 'hips'), ('hips', 'spine'), ('spine', 'chest'), ('chest', 'neck')]
    for s, side in ((1, 'L'), (-1, 'R')):
        # Forelegs straight and strong; hind legs with a real hock bend. Paws flat on the ground.
        P['fs' + side] = ((0.15 * s, -0.28, 0.5), 0.1)
        P['fe' + side] = ((0.155 * s, -0.3, 0.3), 0.075)
        P['fw' + side] = ((0.155 * s, -0.3, 0.12), 0.06)
        P['fp' + side] = ((0.155 * s, -0.34, 0.05), 0.075)
        P['hs' + side] = ((0.15 * s, 0.26, 0.47), 0.12)
        P['hk' + side] = ((0.155 * s, 0.33, 0.25), 0.075)
        P['hw' + side] = ((0.155 * s, 0.28, 0.12), 0.06)
        P['hp' + side] = ((0.155 * s, 0.24, 0.05), 0.075)
        E += [('chest', 'fs' + side), ('fs' + side, 'fe' + side), ('fe' + side, 'fw' + side), ('fw' + side, 'fp' + side),
              ('hips', 'hs' + side), ('hs' + side, 'hk' + side), ('hk' + side, 'hw' + side), ('hw' + side, 'hp' + side)]
    return {'points': P, 'edges': E}


def eyes_mid(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def body_blobs(ctx):
    e = eyes_mid(ctx)
    out = [
        # Deep chest tapering to a tucked waist and neat haunches: lean, not a barrel.
        ('chestMass', (0, -0.24, 0.6), (0.19, 0.24, 0.2)),
        ('waist', (0, 0.02, 0.6), (0.16, 0.26, 0.16)),
        ('haunch', (0, 0.25, 0.59), (0.17, 0.18, 0.17)),
        ('neckMass', (0, -0.38, 0.74), (0.15, 0.16, 0.18)),
        # Head: the skull behind the eyes, a longer muzzle in front, a jaw under it.
        # The game's eyes sit on the front of this skull.
        ('skull', (0, e.y + 0.2, e.z - 0.05), (0.21, 0.2, 0.19)),
        ('muzzle', (0, e.y - 0.02, e.z - 0.12), (0.1, 0.15, 0.08)),
        ('jaw', (0, e.y + 0.03, e.z - 0.18), (0.085, 0.12, 0.05)),
        ('nose', (0, e.y - 0.16, e.z - 0.09), (0.035, 0.028, 0.026)),
        # A full brush tail: three swelling puffs along the tail line.
        # A full brush tail: one long tapered mass, thicker toward the end, like a fox brush.
        ('tailRoot', (0, 0.5, 0.63), (0.07, 0.13, 0.07)),
        ('tailBrush', (0, 0.7, 0.69), (0.1, 0.18, 0.1)),
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, 0.06, 0.06))), (0.065, 0.07, 0.045)) for s in (1, -1)]
    for s, x in ((1, 0.155), (-1, -0.155)):
        for y in (-0.34, 0.24):
            out.append(('paw', (x, y - 0.03, 0.045), (0.07, 0.09, 0.045)))
    return out


def ears(ctx, tilt=0.35):
    """Tall pointed ears standing up and slightly out from the skull."""
    e = eyes_mid(ctx)
    return [('peakEar', (0.11 * s, e.y + 0.24, e.z + 0.16), (0.065, 0.2, (0.2, -s * tilt, 0))) for s in (1, -1)]


def head_brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.02, 0.06)), 0.07, 0.03))    # brow ridge
        out.append((ey + V((0.07 * s, 0.05, -0.06)), 0.07, -0.012))  # lean cheek
    out.append((eyes_mid(ctx) + V((0, 0.04, 0.06)), 0.05, -0.015))   # a dip between the brows
    return out


def is_nose(ctx, p):
    e = eyes_mid(ctx)
    return (p - V((0, e.y - 0.16, e.z - 0.09))).length < 0.04


def is_paw(p):
    return p.z < 0.08


# --- Fenrir (the Chain line's finals, docs/designs/finals.md): the wolf whose jaws gape from earth
# to sky, bound not by iron but by Gleipnir, a silk ribbon of six impossible things - now snapped.
def fenrir_blobs(ctx):
    """A huge head and jaw, a deep chest and shoulder ruff, and great forepaws over the shared body."""
    e = eyes_mid(ctx)
    out = [
        ('chestKeel', (0, -0.3, 0.6), (0.22, 0.2, 0.24)),
        ('ruff', (0, -0.32, 0.8), (0.24, 0.2, 0.18)),
        ('skullBig', (0, e.y + 0.2, e.z - 0.03), (0.24, 0.22, 0.2)),
        ('jawBig', (0, e.y + 0.0, e.z - 0.17), (0.11, 0.16, 0.06)),
    ]
    for s in (1, -1):
        out.append(('bigPaw', (0.155 * s, -0.4, 0.05), (0.09, 0.11, 0.055)))
        out.append(('foreArm', (0.155 * s, -0.3, 0.32), (0.085, 0.09, 0.14)))
    return out


def fangs(ctx, color='#f4efe4'):
    e, out = eyes_mid(ctx), []
    for s in (1, -1):
        b = V((0.045 * s, e.y - 0.1, e.z - 0.13))
        out.append({'pts': [tuple(b), tuple(b + V((0, -0.005, -0.03))), tuple(b + V((0, 0.0, -0.055)))], 'radii': [0.014, 0.01, 0.002], 'root': color, 'tip': color, 'glow': 0.0})
    return out


def gleipnir(ctx, color, glow=1.0):
    """The snapped silk ribbon: a loop round the neck with a torn end streaming back, and a
    ribbon wound round the left foreleg."""
    out = []
    c, r = V((0, -0.36, 0.76)), 0.27
    loop = [c + V((math.cos(a) * r, math.sin(a) * 0.06, math.sin(a) * r * 0.9 + 0.02 * math.cos(a * 3))) for a in [k / 14 * math.tau * 0.92 for k in range(14)]]
    out.append({'pts': [tuple(p) for p in loop], 'radii': [0.028] * 14, 'root': color, 'tip': color, 'glow': glow})
    end = loop[-1]
    tail = [end + V((0.02 * math.sin(t * 6), 0.3 * t, -0.08 * t + 0.03 * math.sin(t * 9))) for t in (0, 0.25, 0.5, 0.75, 1.0)]
    out.append({'pts': [tuple(p) for p in tail], 'radii': [0.02, 0.02, 0.018, 0.014, 0.004], 'root': color, 'tip': color, 'glow': glow})
    leg = [V((0.155 + 0.105 * math.cos(a), -0.3 + 0.105 * math.sin(a), 0.22 + a * 0.02)) for a in [k / 10 * math.tau * 1.6 for k in range(10)]]
    out.append({'pts': [tuple(p) for p in leg], 'radii': [0.022] * 10, 'root': color, 'tip': color, 'glow': glow})
    return out
