# Mosstusk, the Island Beast (docs/designs/tusk-line.md): the Zaratan / Aspidochelone, the beast
# so old that earth and forest grew on its back until sailors took it for an island. Tuskit's
# pebble shell became a mossy hill with a little tree, ferns and a glowing flower.
from mathutils import Vector as V, noise
import elephant_common as E

VOXEL = 0.012
BODY, BELLY, BACK = '#556240', '#b8b894', '#394624'
MOSS, MOSS_DK, BARK, LEAF, BLOOM, NAIL, INNER = '#7fb04a', '#5a8a34', '#6b4a2e', '#5fae3a', '#ffe38a', '#efe6c8', '#7a6a50'
TREE = V((0.05, 0.02, 1.02))
graph = E.graph


def blobs(ctx):
    out = E.head_blobs(ctx)
    # The island: a mossy hill over the whole back, with smaller mounds.
    out += [
        ('hill', (0, 0.03, 0.82), (0.36, 0.42, 0.2)),
        ('mound', (0.2, 0.28, 0.8), (0.14, 0.14, 0.1)),
        ('mound', (-0.18, -0.22, 0.82), (0.15, 0.13, 0.1)),
        # The tree canopy: a cluster of round leaf clumps.
        ('canopy', (TREE.x, TREE.y, TREE.z + 0.26), (0.19, 0.18, 0.14)),
        ('canopy', (TREE.x + 0.12, TREE.y + 0.05, TREE.z + 0.2), (0.12, 0.12, 0.1)),
        ('canopy', (TREE.x - 0.11, TREE.y - 0.04, TREE.z + 0.21), (0.12, 0.12, 0.1)),
        # A glowing flower at the front of the hill.
        ('bloom', (-0.12, -0.34, 0.9), (0.05, 0.05, 0.04)),
    ]
    return out


def brushes(ctx):
    return E.head_brushes(ctx)


def fronds(ctx):
    """The trunk of the tree and a few fern curls: too thin for the voxel remesh, so curves."""
    out = E.tusks(ctx, '#e8dfc0') + [{'pts': [tuple(TREE + V((0, 0, -0.08))), tuple(TREE + V((0.02, 0, 0.08))), tuple(TREE + V((0, 0.01, 0.2)))],
            'radii': [0.05, 0.035, 0.03], 'root': BARK, 'tip': BARK, 'glow': 0.0}]
    for x, y, dx in ((0.26, -0.05, 1), (-0.26, 0.12, -1), (0.1, 0.38, 1)):
        root = V((x, y, 0.84))
        pts = [root, root + V((dx * 0.05, 0, 0.1)), root + V((dx * 0.12, 0.02, 0.15)), root + V((dx * 0.14, 0.02, 0.1))]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [0.022, 0.02, 0.016, 0.01], 'root': MOSS_DK, 'tip': LEAF, 'glow': 0.0})
    return out


def paint(ctx, p, n):
    if E.is_nail(p):
        return NAIL
    if E.is_ear_inner(ctx, p, n):
        return INNER
    if (p - V((-0.12, -0.34, 0.9))).length < 0.065:
        return (BLOOM, '#a07a10')
    if p.z > 1.1 and V((p.x - TREE.x, p.y - TREE.y, 0)).length < 0.3:
        return LEAF
    # The mossy island over the back, blotchy at its edge where it meets the hide.
    if p.z > 0.72 and n.z > -0.1 and p.y > -0.38:   # the back only, not the head
        edge = noise.noise(p * 9) * 0.05
        if p.z > 0.76 + edge:
            return MOSS if noise.noise(p * 14) > -0.2 else MOSS_DK
    if n.z < -0.35 and p.z < 0.52:
        return BELLY
    return BODY
