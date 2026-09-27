# Rillfin (docs/designs/wild.md): after the nix, the river spirit of northern tales, as a small
# stream sprite. A slim smooth body, a round head with fin frills for ears, a ridge fin down the
# back, and a long tail ending in a ribbon paddle; river-pebble speckles. Blender space: -Y fwd.
import math
from mathutils import Vector as V, noise
import lowbody_common as L

VOXEL = 0.005
SMOOTH = 24
BODY, BACK, BELLY, SPECK, FIN, FIN_TIP, TOE = '#4f9ec4', '#2f6f96', '#dff2f4', '#9fd8e8', '#7fd8e0', '#d8fbff', '#e8f6f8'


def graph(ctx):
    return L.graph(ctx, 0.05, (0.04, 0.032), 0.04, [0.055, 0.045, 0.03])


def blobs(ctx):
    e = L.eyes_mid(ctx)
    hips, chest = L.bone(ctx, 'hips'), L.bone(ctx, 'chest')
    mid = (hips + chest) / 2
    out = [
        ('body', tuple(mid + V((0, 0, 0.01))), (0.11, 0.24, 0.085)),
        ('chestMass', tuple(chest + V((0, -0.03, 0.01))), (0.1, 0.1, 0.085)),
        ('head', (0, e.y + 0.08, e.z - 0.02), (0.12, 0.12, 0.1)),
        ('snout', (0, e.y + 0.0, e.z - 0.06), (0.08, 0.07, 0.05)),
        # The paddle at the tail's end: a flat wide ribbon.
        ('paddle', tuple(L.bone(ctx, 'tail2') + V((0, 0.1, 0.01))), (0.09, 0.08, 0.018)),
    ]
    out += L.feet(ctx, (0.045, 0.05, 0.025))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.04 * s, 0.01, -0.04)), 0.04, 0.008))   # round cheek
    return out


def fronds(ctx):
    e, out = L.eyes_mid(ctx), []
    # Fin frills for ears: three soft spines per side sweeping back, webbed by their thickness.
    for s in (1, -1):
        base = e + V((0.1 * s, 0.1, 0.0))
        for up, length in ((0.5, 0.13), (0.15, 0.15), (-0.2, 0.11)):
            d = V((0.7 * s, 0.7, up)).normalized()
            pts = [tuple(base + d * length * t + V((0, 0, 0.02 * t * t))) for t in (0, 0.35, 0.7, 1.0)]
            out.append({'pts': pts, 'radii': [0.018, 0.02, 0.014, 0.003], 'root': FIN, 'tip': FIN_TIP, 'glow': 0.35})
    # A low ridge fin along the back, as a row of short soft spines.
    chest, hips = L.bone(ctx, 'chest'), L.bone(ctx, 'hips')
    for k in range(6):
        t = k / 5
        b = chest.lerp(hips, t) + V((0, 0, 0.075))
        pts = [tuple(b), tuple(b + V((0, 0.03, 0.04))), tuple(b + V((0, 0.06, 0.05)))]
        out.append({'pts': pts, 'radii': [0.012, 0.009, 0.002], 'root': FIN, 'tip': FIN_TIP, 'glow': 0.25})
    return out


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if p.z < 0.03:
        return TOE
    if p.y > L.bone(ctx, 'tail2').y + 0.02:
        return FIN if abs(math.sin(p.x * 70)) > 0.3 else FIN_TIP
    if n.z < -0.3 or (p.y < e.y + 0.04 and p.z < e.z - 0.05):
        return BELLY
    # River-pebble speckles over the back.
    if n.z > 0.3 and noise.noise(p * 45) > 0.55:
        return SPECK
    return BACK if n.z > 0.6 else BODY
