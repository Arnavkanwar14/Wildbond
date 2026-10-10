# Zaratusk, the Living Island (docs/designs/finals.md): Mosstusk's final form, the Zaratan grown
# to its full age. The mossy hill is a whole island now, with an old tree whose canopy spreads
# over the back and hangs glowing lantern fruit. Roots run from the island down its legs, and
# a root coils round each tusk. Same skeleton as Mosstusk, shown 1.25x in game. Blender space:
# -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import elephant_common as E

VOXEL = 0.012
BODY, BELLY, BACK = '#4a5536', '#a8a886', '#2e3a1e'
MOSS, MOSS_DK, BARK, LEAF, LEAF_DK, FRUIT, FRUIT_GLOW = '#6fa040', '#4a7a2c', '#5a3c24', '#4f9a34', '#3a7a26', '#ffe38a', '#ffb830'
NAIL, INNER, IVORY = '#e8dfc0', '#6a5a44', '#e8dfc0'
TREE = V((0.02, 0.04, 1.02))
FRUITS = [(0.22, -0.02, 1.36), (-0.2, 0.1, 1.34), (0.08, -0.2, 1.33), (-0.06, 0.26, 1.35), (0.26, 0.2, 1.32)]
graph = E.graph


def blobs(ctx):
    out = E.head_blobs(ctx) + E.behemoth_blobs(ctx)
    out += [
        ('hill', (0, 0.03, 0.84), (0.4, 0.46, 0.22)),
        ('mound', (0.22, 0.3, 0.82), (0.16, 0.15, 0.11)),
        ('mound', (-0.2, -0.24, 0.84), (0.16, 0.14, 0.11)),
        # The canopy: a broad crown of leaf clumps spreading over the whole back.
        ('canopy', (TREE.x, TREE.y, TREE.z + 0.46), (0.26, 0.26, 0.16)),
        ('canopy', (TREE.x + 0.2, TREE.y + 0.06, TREE.z + 0.38), (0.17, 0.17, 0.12)),
        ('canopy', (TREE.x - 0.2, TREE.y - 0.02, TREE.z + 0.38), (0.17, 0.17, 0.12)),
        ('canopy', (TREE.x + 0.04, TREE.y + 0.24, TREE.z + 0.36), (0.16, 0.15, 0.11)),
        ('canopy', (TREE.x - 0.02, TREE.y - 0.22, TREE.z + 0.36), (0.16, 0.15, 0.11)),
    ]
    # Lantern fruit hanging under the canopy's edge.
    out += [('fruit', f, (0.04, 0.04, 0.05)) for f in FRUITS]
    return out


def brushes(ctx):
    return E.head_brushes(ctx)


def fronds(ctx):
    e = E.eyes_mid(ctx)
    out = E.tusks(ctx, IVORY) + E.cedar_tail(ctx, BARK, LEAF_DK)
    # The trunk: thick, a little twisted, rising from the island into the canopy.
    out.append({'pts': [tuple(TREE + V((0, 0, -0.1))), tuple(TREE + V((0.03, 0.01, 0.1))), tuple(TREE + V((-0.02, 0, 0.26))), tuple(TREE + V((0, 0, 0.4)))],
                'radii': [0.09, 0.065, 0.055, 0.05], 'root': BARK, 'tip': BARK, 'glow': 0.0})
    # Roots from the island's edge down the outside of each leg to the ground.
    for sx in (1, -1):
        for ly in (-0.31, 0.29):
            top = V((0.3 * sx, ly, 0.78))
            pts = [top, top + V((0.06 * sx, 0.02, -0.18)), top + V((0.09 * sx, -0.01, -0.4)), V((0.34 * sx, ly + 0.02, 0.2)), V((0.36 * sx, ly, 0.08))]
            out.append({'pts': [tuple(p) for p in pts], 'radii': [0.03, 0.028, 0.024, 0.02, 0.012], 'root': BARK, 'tip': BARK, 'glow': 0.0})
    # A root coiled round each tusk, root to tip.
    for s in (1, -1):
        root = V((0.1 * s, e.y + 0.02, e.z - 0.2))
        path = [root, root + V((0.05 * s, -0.12, -0.14)), root + V((0.1 * s, -0.27, -0.13)), root + V((0.11 * s, -0.33, -0.04))]
        pts = []
        for k in range(10):
            t = k / 9
            i = min(2, int(t * 3))
            q = path[i].lerp(path[i + 1], t * 3 - i)
            a = t * math.tau * 2
            pts.append(tuple(q + V((math.cos(a) * 0.045, 0, math.sin(a) * 0.045))))
        out.append({'pts': pts, 'radii': [0.016] * 9 + [0.006], 'root': BARK, 'tip': MOSS_DK, 'glow': 0.0})
    return out


def paint(ctx, p, n):
    if E.is_nail(p):
        return NAIL
    if E.is_ear_inner(ctx, p, n):
        return INNER
    if E.is_bronze(p, n) and p.z < 0.72:
        return E.BRONZE if n.z > -0.2 else E.BRONZE_DK
    for f in FRUITS:
        if (p - V(f)).length < 0.065:
            return (FRUIT, FRUIT_GLOW)
    if p.z > 1.2 and V((p.x - TREE.x, p.y - TREE.y, 0)).length < 0.5:
        return LEAF if noise.noise(p * 10) > -0.25 else LEAF_DK
    if p.z > 0.72 and n.z > -0.1 and p.y > -0.4:
        edge = noise.noise(p * 9) * 0.05
        if p.z > 0.76 + edge:
            return MOSS if noise.noise(p * 14) > -0.2 else MOSS_DK
    if n.z < -0.35 and p.z < 0.52:
        return BELLY
    # Bark-like streaks down the legs, as if the roots had grown into the hide.
    if p.z < 0.45 and abs(p.x) > 0.14 and math.sin(p.x * 60 + noise.noise(p * 6) * 3) > 0.7:
        return BACK
    return BODY
