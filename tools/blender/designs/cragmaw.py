# Cragmaw (docs/designs/wild.md): after the tatzelwurm, the Alpine rock-worm, as a lava lizard.
# Long and low, a heavy underbite jaw, a crest of broken rock spikes down its spine with magma
# glowing in the cracks between them, and glowing bands down a long tail. Blender space: -Y fwd.
import math
from mathutils import Vector as V, noise
import lowbody_common as L

VOXEL = 0.007
SMOOTH = 24
ROCK, ROCK_DK, BELLY, SPIKE, MAGMA, MAGMA_GLOW, TOE = '#3b3634', '#1e1b1a', '#6d625a', '#2a2624', '#ff8a3a', '#ff5a1a', '#8a7e74'


def graph(ctx):
    return L.graph(ctx, 0.06, (0.05, 0.042), 0.05, [0.075, 0.055, 0.035])


def _spine(ctx):
    """Points along the top of the back from the neck to the tail's middle."""
    chest, hips, t1 = L.bone(ctx, 'chest'), L.bone(ctx, 'hips'), L.bone(ctx, 'tail1')
    pts = []
    for k in range(9):
        t = k / 8
        b = chest.lerp(hips, t * 1.6) if t < 0.625 else hips.lerp(t1, (t - 0.625) / 0.375)
        pts.append(b + V((0, 0, 0.12 - 0.05 * t)))
    return pts


def blobs(ctx):
    e = L.eyes_mid(ctx)
    hips, chest = L.bone(ctx, 'hips'), L.bone(ctx, 'chest')
    out = [
        ('body', tuple((hips + chest) / 2 + V((0, 0, 0.01))), (0.16, 0.36, 0.11)),
        ('chestMass', tuple(chest + V((0, -0.05, 0.01))), (0.14, 0.14, 0.12)),
        ('head', (0, e.y + 0.11, e.z - 0.04), (0.14, 0.15, 0.1)),
        # The heavy underbite jaw, wider than the skull.
        ('jaw', (0, e.y + 0.02, e.z - 0.12), (0.15, 0.12, 0.06)),
        ('brow', (0, e.y + 0.06, e.z + 0.04), (0.13, 0.06, 0.04)),
    ]
    # The rock crest: broken spikes leaning back.
    for k, b in enumerate(_spine(ctx)):
        h = 0.18 - 0.014 * abs(k - 3)
        out.append(('peakSpike', tuple(b + V((0, 0, 0.03))), (0.05, h, (-0.45, 0, 0))))
    out += L.feet(ctx, (0.05, 0.06, 0.028))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.02 * s, 0.02, 0.05)), 0.05, 0.02))   # heavy brow ridge
    return out


def fronds(ctx):
    # Two lower tusks jutting up from the underbite.
    e, out = L.eyes_mid(ctx), []
    for s in (1, -1):
        b = V((0.07 * s, e.y - 0.03, e.z - 0.1))
        out.append({'pts': [tuple(b), tuple(b + V((0.005 * s, -0.01, 0.03))), tuple(b + V((0.0, -0.015, 0.05)))],
                    'radii': [0.016, 0.011, 0.002], 'root': '#efe3cf', 'tip': '#efe3cf', 'glow': 0.0})
    return out


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if p.z < 0.03:
        return TOE
    # Spikes: dark rock, magma in the cracks at their feet.
    for b in _spine(ctx):
        d = V((p.x - b.x, p.y - b.y, 0)).length
        if d < 0.05 and p.z > b.z - 0.04:
            return SPIKE if p.z > b.z - 0.01 else (MAGMA, MAGMA_GLOW)
    # Glowing bands down the tail.
    hips = L.bone(ctx, 'hips')
    if p.y > hips.y + 0.12 and abs(math.sin((p.y - hips.y) * 22)) < 0.14 and n.z > -0.2:
        return (MAGMA, MAGMA_GLOW)
    # Magma veins over the back.
    if n.z > 0.3:
        d, _ = noise.voronoi(V((p.x * 8, p.y * 6, p.z * 8)), distance_metric='DISTANCE')
        if d[1] - d[0] < 0.035:
            return (MAGMA, MAGMA_GLOW)
    if n.z < -0.35 or (p.y < e.y + 0.08 and p.z < e.z - 0.09):
        return BELLY
    return ROCK if n.z > -0.1 else ROCK_DK
