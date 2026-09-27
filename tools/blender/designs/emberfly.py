# Emberfly (docs/designs/wild.md): after the hinotama, the floating fire-spirits of Japanese
# folklore. A small moth-winged spirit whose abdomen is a paper lantern with the fire glowing
# through its ribs, a fluffy ember collar round the neck, a little flame tassel at the lantern's
# end. Only the body is authored; the game's own wings and antennae stay (they flap and sway).
# Moth skeleton: body ~1.05 m up, head forward (-Y), abd0/abd1 back. Blender space: -Y forward.
import math
from mathutils import Vector as V, noise

VOXEL = 0.004
SMOOTH = 20
BROWN, BROWN_DK, FACE, COLLAR, COLLAR_TIP = '#5a2e18', '#361a0c', '#8a5a36', '#e8a24a', '#ffd27a'
PAPER, PAPER_GLOW, RIB, CAP = '#e8483a', '#ff6a2a', '#8a2016', '#1e120c'   # a red chochin, not a striped insect
HEAD = V((0, -0.104, 1.076))


def graph(ctx):
    P = {'h': ((0, -0.1, 1.075), 0.03), 't': ((0, -0.02, 1.07), 0.035), 'a0': ((0, 0.07, 1.045), 0.035),
         'a1': ((0, 0.16, 1.03), 0.035), 'a2': ((0, 0.24, 1.02), 0.02)}
    return {'points': P, 'edges': [('h', 't'), ('t', 'a0'), ('a0', 'a1'), ('a1', 'a2')]}


def blobs(ctx):
    return [
        ('head', tuple(HEAD), (0.062, 0.058, 0.058)),
        ('thorax', (0, -0.02, 1.072), (0.068, 0.07, 0.066)),
        # The ember collar: a fluffy ruff between head and thorax.
        ('collar', (0, -0.058, 1.074), (0.082, 0.035, 0.074)),
        # The lantern: a paper body between two dark caps.
        # A barrel, not a waisted insect abdomen: two overlapping masses give straight sides.
        ('capFront', (0, 0.052, 1.043), (0.05, 0.022, 0.05)),
        ('lantern', (0, 0.15, 1.032), (0.07, 0.105, 0.07)),
        ('lanternMid', (0, 0.15, 1.032), (0.075, 0.072, 0.075)),
        ('capBack', (0, 0.252, 1.02), (0.045, 0.022, 0.045)),
    ]


def displace(ctx, p, n):
    # Soft fluffy lumps on the collar.
    if -0.08 < p.y < -0.035:
        return max(0.0, noise.noise(p * 90)) * 0.008
    return 0.0


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.025 * s, 0.01, -0.03)), 0.028, 0.006))   # soft cheeks
    return out


def fronds(ctx):
    # A flame tassel hanging from the lantern's back cap.
    out = [{'pts': [(0, 0.262, 1.018), (0, 0.285, 1.0), (0, 0.3, 0.982), (0, 0.312, 0.962)],
            'radii': [0.01, 0.016, 0.012, 0.002], 'root': PAPER, 'tip': COLLAR_TIP, 'glow': 1.0}]
    return out


def paint(ctx, p, n):
    if p.y > 0.236:
        return CAP
    if 0.058 < p.y <= 0.236:
        # Paper between dark ribs; the fire shows through the paper.
        if abs(math.sin((p.y - 0.06) * 40)) < 0.07:
            return RIB
        return (PAPER, PAPER_GLOW)
    if 0.04 < p.y <= 0.058:
        return CAP
    if -0.075 < p.y < -0.04:
        return COLLAR if noise.noise(p * 120) > -0.3 else COLLAR_TIP
    # A paler face mask round the eyes and mouth.
    if p.y < -0.12 and n.y < -0.4:
        return FACE
    return BROWN if n.z > -0.3 else BROWN_DK
