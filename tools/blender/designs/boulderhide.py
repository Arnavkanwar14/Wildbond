# Boulderhide, the World-Bearer (docs/designs/tusk-line.md): Tuskit's pebble shell grown into a
# small mountain range carried on its back, like the Diggajas, the elephants of the directions
# that hold up the world. A gold forehead ornament marks it as one of them.
from mathutils import Vector as V, noise
import elephant_common as E

VOXEL = 0.012
BODY, BELLY, BACK = '#6a5646', '#b9a283', '#3d3129'
IVORY = '#f1e6cc'
STONE, STONE_DK, SNOW, GOLD, NAIL, INNER = '#8c857a', '#5f5a52', '#f4f4f0', '#e8b84a', '#efe2c4', '#8a6a58'
graph = E.graph


def blobs(ctx):
    out = E.head_blobs(ctx)
    # The mountain range: three peaks with boulders heaped round their feet.
    out += [
        ('peak0', (0, 0.04, 0.95), (0.25, 0.38)),
        ('peak1', (0.15, 0.26, 0.88), (0.18, 0.26, (0.25, -0.3, 0))),
        ('peak2', (-0.14, -0.18, 0.88), (0.18, 0.25, (-0.3, 0.25, 0))),
        ('rock', (0.2, -0.05, 0.82), (0.14, 0.16, 0.1)),
        ('rock', (-0.2, 0.14, 0.82), (0.15, 0.15, 0.1)),
        ('rock', (0, 0.34, 0.8), (0.16, 0.12, 0.1)),
    ]
    return out


def brushes(ctx):
    return E.head_brushes(ctx)


def fronds(ctx):
    return E.tusks(ctx, IVORY)


def displace(ctx, p, n):
    # Crags: faceted, broken rock on the mountains (layered noise, sharpened), nothing elsewhere.
    if p.z > 0.8 and abs(p.x) < 0.34 and -0.34 < p.y < 0.46:
        f = noise.noise(p * 11) * 0.6 + noise.noise(p * 25) * 0.4
        return -abs(f) * 0.03 + 0.012
    return 0.0


def paint(ctx, p, n):
    e = E.eyes_mid(ctx)
    if E.is_nail(p):
        return NAIL
    if E.is_ear_inner(ctx, p, n):
        return INNER
    # The mountains: stone, darker in the clefts, snow on the tops.
    if p.z > 0.78 and abs(p.x) < 0.34 and -0.34 < p.y < 0.46:
        if p.z > 1.03:
            return SNOW
        return STONE if n.z > 0.2 else STONE_DK
    # The Diggaja's gold ornament on the forehead, between the eyes and above the trunk.
    # A teardrop of gold pointing down between the eyes.
    gx, gz = abs(p.x) / 0.07, (p.z - (e.z + 0.1)) / 0.1
    if p.y < e.y + 0.25 and n.y < -0.3 and gx * gx + gz * gz * (1.6 if gz > 0 else 0.7) < 1:
        return (GOLD, '#4a3208')
    if n.z < -0.35 and p.z < 0.52:
        return BELLY
    return BODY
