# Bramblehog (docs/designs/wild.md): a hedge spirit in the Green Man's line: a round little
# bush beast whose back is a bramble thicket, thorny vine loops, leaf tufts and a few ripe glowing
# berries, over a soft earthen face and stubby legs. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import lowbody_common as L

VOXEL = 0.005
SMOOTH = 24
BODY, BELLY, TOE, THICKET, THICKET_DK, VINE, LEAF, BERRY, BERRY_GLOW = '#8a6e4a', '#d8bf94', '#e0cca4', '#4f6a2c', '#34481c', '#5a4a26', '#7fae45', '#e0405a', '#a01830'


def _dome(ctx):
    hips, chest = L.bone(ctx, 'hips'), L.bone(ctx, 'chest')
    return (hips + chest) / 2 + V((0, 0.02, 0.07))


def graph(ctx):
    return L.graph(ctx, 0.06, (0.05, 0.042), 0.045, [0.03])


def blobs(ctx):
    e, dome = L.eyes_mid(ctx), _dome(ctx)
    out = [
        ('body', tuple(dome - V((0, 0, 0.06))), (0.18, 0.22, 0.13)),
        # The thicket: a lumpy dome of bramble over the whole back.
        ('thicket', tuple(dome), (0.2, 0.24, 0.13)),
        ('head', (0, e.y + 0.1, e.z - 0.03), (0.12, 0.12, 0.1)),
        ('snout', (0, e.y + 0.01, e.z - 0.06), (0.06, 0.06, 0.045)),
        ('nose', (0, e.y - 0.045, e.z - 0.05), (0.014, 0.011, 0.011)),
    ]
    for k in range(10):
        a = k * 2.39996
        r = 0.13 * math.sqrt((k + 0.5) / 10)
        out.append(('clump', tuple(dome + V((math.cos(a) * r, math.sin(a) * r * 1.2, 0.08 - r * 0.3))), (0.06, 0.06, 0.05)))
    out += L.feet(ctx, (0.045, 0.05, 0.025))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.04 * s, 0.01, -0.04)), 0.04, 0.009))   # round cheek
    return out


def displace(ctx, p, n):
    dome = _dome(ctx)
    if p.z > dome.z - 0.06 and n.z > 0.1:
        return max(0.0, noise.noise(p * 40)) * 0.012
    return 0.0


def _berries(ctx):
    dome = _dome(ctx)
    return [dome + V((math.cos(a) * 0.1, math.sin(a) * 0.12, 0.13)) for a in (0.4, 1.7, 2.9, 4.1, 5.3)]


def fronds(ctx):
    dome, out = _dome(ctx), []
    # Thorny vine loops arching out of the thicket.
    for k in range(7):
        a = k / 7 * math.tau + 0.2
        d = V((math.cos(a), math.sin(a) * 1.2, 0))
        root = dome + d * 0.1 + V((0, 0, 0.08))
        pts = [tuple(root), tuple(root + d * 0.04 + V((0, 0, 0.035))), tuple(root + d * 0.08 + V((0, 0, 0.035))), tuple(root + d * 0.1 + V((0, 0, 0.01)))]
        out.append({'pts': pts, 'radii': [0.012, 0.012, 0.011, 0.006], 'root': VINE, 'tip': LEAF, 'glow': 0.0})
    # Ripe berries on short stalks.
    for b in _berries(ctx):
        out.append({'pts': [tuple(b - V((0, 0, 0.02))), tuple(b), tuple(b + V((0, 0, 0.012)))], 'radii': [0.008, 0.03, 0.016],
                    'root': VINE, 'tip': BERRY, 'glow': 0.5})
    return out


def paint(ctx, p, n):
    e, dome = L.eyes_mid(ctx), _dome(ctx)
    if p.z < 0.03:
        return TOE
    if (p - V((0, e.y - 0.05, e.z - 0.05))).length < 0.018:
        return '#2a1a12'
    if p.z > dome.z - 0.04 and n.z > -0.05 and p.y > e.y + 0.14:
        f = noise.noise(p * 26)
        if f > 0.45:
            return LEAF
        return THICKET if f > -0.2 else THICKET_DK
    if n.z < -0.3 or (p.y < e.y + 0.05 and p.z < e.z - 0.05):
        return BELLY
    return BODY
