# The grown Tuskit body shared by Boulderhide and Mosstusk: a heavy barrel on four pillar legs
# with round toenailed feet, a real trunk, big ear flaps, a short tail with a tuft. Blender space:
# -Y forward, +Z up; positions follow the quadruped skeleton exported for these species.
from mathutils import Vector as V


def graph(ctx):
    P = {
        'tuft': ((0, 0.78, 0.58), 0.06), 'tail1': ((0, 0.67, 0.63), 0.055), 'tail0': ((0, 0.56, 0.62), 0.085),
        # A thin spine only: the skin modifier tears into webbing when thick points crowd
        # together, so the barrel itself is ellipsoids (torso_blobs) laid over this line.
        'rump': ((0, 0.44, 0.53), 0.1), 'hips': ((0, 0.27, 0.51), 0.1), 'spine': ((0, 0.0, 0.53), 0.1),
        'chest': ((0, -0.3, 0.56), 0.1), 'neck': ((0, -0.43, 0.72), 0.12),
        'snout': ((0, -0.66, 0.84), 0.15), 'tr0': ((0, -0.8, 0.76), 0.105), 'tr1': ((0, -0.93, 0.64), 0.085),
        'tr2': ((0, -1.03, 0.53), 0.07), 'trTip': ((0, -1.08, 0.46), 0.075),
    }
    E = [('tuft', 'tail1'), ('tail1', 'tail0'), ('tail0', 'rump'), ('rump', 'hips'), ('hips', 'spine'), ('spine', 'chest'),
         ('chest', 'neck'), ('neck', 'snout'), ('snout', 'tr0'), ('tr0', 'tr1'), ('tr1', 'tr2'), ('tr2', 'trTip')]
    for s, side in ((1, 'L'), (-1, 'R')):
        # Pillar legs: thick and nearly straight, ending in a round foot on the ground.
        P['fs' + side] = ((0.25 * s, -0.3, 0.44), 0.18)
        P['fe' + side] = ((0.26 * s, -0.31, 0.25), 0.155)
        P['ff' + side] = ((0.26 * s, -0.32, 0.08), 0.165)
        P['hs' + side] = ((0.25 * s, 0.28, 0.42), 0.19)
        P['hk' + side] = ((0.25 * s, 0.30, 0.22), 0.155)
        P['hf' + side] = ((0.25 * s, 0.28, 0.08), 0.165)
        E += [('chest', 'fs' + side), ('fs' + side, 'fe' + side), ('fe' + side, 'ff' + side),
              ('hips', 'hs' + side), ('hs' + side, 'hk' + side), ('hk' + side, 'hf' + side)]
    return {'points': P, 'edges': E}


def eyes_mid(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def head_blobs(ctx):
    e = eyes_mid(ctx)
    out = [
        # The barrel: haunch, belly and chest masses, overlapping into one smooth body.
        ('haunch', (0, 0.3, 0.55), (0.37, 0.3, 0.33)),
        ('belly', (0, 0.0, 0.53), (0.41, 0.38, 0.37)),
        ('chestMass', (0, -0.28, 0.58), (0.37, 0.28, 0.35)),
        ('neckMass', (0, -0.43, 0.74), (0.26, 0.2, 0.24)),
        # The head sits just behind the game's eyes, so they rest on its surface.
        ('head', (0, e.y + 0.33, e.z - 0.03), (0.3, 0.31, 0.29)),
    # A heavier skull: a brow boss over each eye instead of chubby cheeks.
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, 0.1, 0.08))), (0.12, 0.1, 0.07)) for s in (1, -1)]
    # Ear flaps: wide, thin, standing out from the sides of the head.
    for s in (1, -1):
        out.append(('ear', (0.38 * s, e.y + 0.38, e.z + 0.02), (0.17, 0.04, 0.2)))
    # Three round toenails at the front of each foot.
    for x, y in ((0.26, -0.32), (-0.26, -0.32), (0.25, 0.28), (-0.25, 0.28)):
        for k in (-1, 0, 1):
            out.append(('nail', (x + k * 0.075, y - 0.09 + abs(k) * 0.03, 0.06), (0.05, 0.045, 0.045)))
    return out


def head_brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.03, 0.08)), 0.1, 0.045))    # heavy brow ridge
        out.append((ey + V((0.1 * s, 0.06, -0.08)), 0.1, -0.02))   # lean cheek under the eye
    out.append((eyes_mid(ctx) + V((0, 0.06, 0.08)), 0.07, -0.02))   # a dip between the brows
    return out


def tusks(ctx, color):
    """Two big ivory tusks from either side of the trunk root, sweeping down, out and up."""
    e, out = eyes_mid(ctx), []
    for s in (1, -1):
        root = V((0.1 * s, e.y + 0.02, e.z - 0.2))
        pts = [root, root + V((0.05 * s, -0.12, -0.14)), root + V((0.1 * s, -0.27, -0.13)), root + V((0.11 * s, -0.36, 0.0))]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [0.045, 0.04, 0.028, 0.006], 'root': color, 'tip': color, 'glow': 0.0})
    return out


def is_nail(p):
    return p.z < 0.1 and ((abs(abs(p.x) - 0.26) < 0.14 and p.y < -0.4) or (abs(abs(p.x) - 0.25) < 0.14 and 0.08 < p.y < 0.2))


def is_ear_inner(ctx, p, n):
    e = eyes_mid(ctx)
    # The front face of each flap, inset from its rim.
    return abs(abs(p.x) - 0.38) < 0.13 and abs(p.z - (e.z + 0.02)) < 0.16 and abs(p.y - (e.y + 0.38)) < 0.05 and n.y < -0.6
