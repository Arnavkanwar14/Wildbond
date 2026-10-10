# Airadon, King of the Directions (docs/designs/finals.md): Boulderhide's final form, after
# Airavata, the white elephant king of the Diggajas. Pale granite hide, four tusks; the mountain
# range has become one great summit girdled by a ring of cloud, a gold crystal vein glowing in the
# rock. Same skeleton as Boulderhide, shown 1.25x in game. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import elephant_common as E

VOXEL = 0.012
BODY, BELLY, BACK = '#aaa396', '#d8d1c2', '#7c756a'
IVORY, GOLD, GOLD_GLOW = '#f6eed8', '#f0c050', '#c08a10'
STONE, STONE_DK, SNOW, CLOUD, NAIL, INNER = '#5e6474', '#3c4050', '#f8f8f4', '#f4f6fa', '#f2ead4', '#9a8a7a'
SUMMIT = V((0, 0.02, 1.02))
CLOUD_Z = 0.98
graph = E.graph


def blobs(ctx):
    out = E.head_blobs(ctx) + E.behemoth_blobs(ctx)
    out += [
        # One great summit with two shoulders, rock heaped round its feet.
        ('peakSummit', tuple(SUMMIT + V((0, 0, 0.12))), (0.32, 0.8)),
        ('peakShoulder', (0.17, 0.24, 0.92), (0.18, 0.3, (0.3, -0.35, 0))),
        ('peakShoulder', (-0.16, -0.2, 0.92), (0.17, 0.28, (-0.3, 0.3, 0))),
        ('rock', (0.22, -0.02, 0.84), (0.15, 0.17, 0.1)),
        ('rock', (-0.22, 0.12, 0.84), (0.15, 0.16, 0.1)),
        ('rock', (0, 0.36, 0.82), (0.17, 0.13, 0.1)),
        # A crown of gold on the brow, the mark of the king.
        ('crest', (0, E.eyes_mid(ctx).y + 0.16, E.eyes_mid(ctx).z + 0.2), (0.07, 0.05, 0.06)),
    ]
    # The cloud ring: soft puffs girdling the summit, part way up.
    for k in range(9):
        a = k / 9 * math.tau + 0.3
        r = 0.27 + 0.03 * math.sin(k * 2.3)
        out.append(('cloud', (math.cos(a) * r, SUMMIT.y + math.sin(a) * r * 1.15, CLOUD_Z + 0.02 * math.sin(k * 1.7)),
                    (0.1, 0.1, 0.065)))
    return out


def brushes(ctx):
    return E.head_brushes(ctx)


def fronds(ctx):
    # Four tusks: the great pair, and a shorter pair set above and outside them.
    out = E.tusks(ctx, IVORY) + E.cedar_tail(ctx, '#5a4a3a', '#4a6a3a')
    e = E.eyes_mid(ctx)
    for s in (1, -1):
        root = V((0.17 * s, e.y + 0.06, e.z - 0.12))
        pts = [root, root + V((0.06 * s, -0.08, -0.08)), root + V((0.11 * s, -0.17, -0.05)), root + V((0.12 * s, -0.22, 0.04))]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [0.032, 0.028, 0.02, 0.005], 'root': IVORY, 'tip': IVORY, 'glow': 0.0})
    return out


def displace(ctx, p, n):
    # Crags on the rock only; the cloud stays soft.
    if p.z > 0.82 and abs(p.x) < 0.36 and -0.36 < p.y < 0.48 and not _cloud(p):
        f = noise.noise(p * 11) * 0.6 + noise.noise(p * 25) * 0.4
        return -abs(f) * 0.034 + 0.012
    return 0.0


def _cloud(p):
    r = V((p.x - SUMMIT.x, (p.y - SUMMIT.y) / 1.15, 0)).length
    return abs(p.z - CLOUD_Z) < 0.08 and 0.17 < r < 0.4


def paint(ctx, p, n):
    e = E.eyes_mid(ctx)
    if E.is_nail(p):
        return NAIL
    if E.is_ear_inner(ctx, p, n):
        return INNER
    if E.is_bronze(p, n):
        return (E.BRONZE, '#3a2408') if n.z > -0.2 else E.BRONZE_DK
    if (p - V((0, e.y + 0.16, e.z + 0.2))).length < 0.085:
        return (GOLD, GOLD_GLOW)
    if p.z > 0.8 and abs(p.x) < 0.42 and -0.42 < p.y < 0.5:
        if _cloud(p):
            return CLOUD
        if p.z > 1.42:
            return SNOW
        # A vein of gold crystal winding up the summit.
        a = math.atan2(p.y - SUMMIT.y, p.x - SUMMIT.x)
        if p.z > 0.9 and abs(math.sin(a * 1.0 + p.z * 9.0)) < 0.09:
            return (GOLD, GOLD_GLOW)
        return STONE if n.z > 0.2 else STONE_DK
    if n.z < -0.35 and p.z < 0.52:
        return BELLY
    if n.z > 0.55:
        return BACK
    return BODY
