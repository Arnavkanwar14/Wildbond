# Glowcap (docs/designs/wild.md): a fairy-ring sprite with a kodama's calm. A plump pale stem
# body with the face, a wide amber cap with a curled lip and glowing spots that pulse, fine gills
# underneath, root-toed feet and stubby arms; a sprout on top. Mushroom skeleton: hips 0.06, stem
# to ~0.3, cap above. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise

VOXEL = 0.004
SMOOTH = 24
STEM, STEM_DK, CHEEK, ROOT = '#efe3c8', '#d6c6a2', '#f2c8a8', '#a8865a'
CAP, CAP_TOP, GILL, GILL_DK, SPOT, SPOT_GLOW, SPROUT = '#c28f2a', '#8f5f1a', '#e8d3a6', '#c9b07e', '#ffe38a', '#ffc23a', '#7fae55'
CAPC = V((0, 0.01, 0.35))
SPOTS = []
for i in range(9):
    a = i * 2.39996 + 0.4
    r = 0.06 + 0.12 * math.sqrt((i + 0.5) / 9)
    SPOTS.append((a, r, 0.024 + 0.008 * (i % 3) / 2))


def graph(ctx):
    P = {'h': ((0, 0, 0.07), 0.06), 'm': ((0, 0, 0.16), 0.07), 't': ((0, 0, 0.26), 0.06)}
    return {'points': P, 'edges': [('h', 'm'), ('m', 't')]}


def cap_top(x, y):
    """Height of the cap's upper surface over (x, y), from its ellipsoid."""
    u = ((x - CAPC.x) / 0.215) ** 2 + ((y - CAPC.y) / 0.215) ** 2
    return CAPC.z + 0.1 * math.sqrt(max(0.0, 1 - u))


def blobs(ctx):
    out = [
        ('body', (0, -0.005, 0.185), (0.105, 0.1, 0.125)),
        ('cap', tuple(CAPC), (0.215, 0.215, 0.1)),
        ('capUnder', (0, 0.01, 0.305), (0.17, 0.17, 0.035)),
    ]
    # The curled lip round the cap's edge.
    for k in range(18):
        a = k / 18 * math.tau
        out.append(('lip', (math.cos(a) * 0.195, 0.01 + math.sin(a) * 0.195, 0.33), (0.035, 0.035, 0.028)))
    # Root-toed feet and stubby arms.
    for s in (1, -1):
        out.append(('foot', (0.05 * s, -0.02, 0.03), (0.048, 0.062, 0.032)))
        for k in (-1, 0, 1):
            out.append(('toe', (0.05 * s + k * 0.026, -0.075, 0.022), (0.016, 0.022, 0.016)))
        out.append(('arm', (0.108 * s, -0.005, 0.17), (0.03, 0.03, 0.045)))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.03 * s, 0.005, -0.04)), 0.035, 0.008))   # soft cheeks
    return out


def fronds(ctx):
    # A little sprout on the crown: a stalk and two leaves.
    top = V((0.02, 0.03, cap_top(0.02, 0.03) - 0.005))
    out = [{'pts': [tuple(top), tuple(top + V((0, 0, 0.03))), tuple(top + V((0.005, 0.005, 0.055)))], 'radii': [0.008, 0.007, 0.006], 'root': SPROUT, 'tip': SPROUT, 'glow': 0.0}]
    for s in (1, -1):
        b = top + V((0.005, 0.005, 0.055))
        out.append({'pts': [tuple(b), tuple(b + V((0.02 * s, 0, 0.012))), tuple(b + V((0.04 * s, 0.004, 0.012))), tuple(b + V((0.05 * s, 0.004, 0.006)))],
                    'radii': [0.004, 0.014, 0.012, 0.003], 'root': SPROUT, 'tip': SPROUT, 'glow': 0.0})
    return out


def paint(ctx, p, n):
    h = V((p.x - CAPC.x, p.y - CAPC.y, 0)).length
    on_cap = p.z > 0.27 and h > 0.0 and (p.z > 0.3 or h > 0.12)
    if p.z > 0.28 and h < 0.24:
        if n.z < -0.35 and h < 0.19:
            # Gills: fine radial lines under the cap.
            a = math.atan2(p.y - CAPC.y, p.x - CAPC.x)
            return GILL_DK if abs(math.sin(a * 28)) > 0.75 else GILL
        if p.z > 0.4 and h < 0.06 and p.z > cap_top(p.x, p.y) - 0.01:
            return SPROUT if p.z > cap_top(p.x, p.y) + 0.005 else CAP_TOP
        # Glowing spots on the upper cap.
        for a, r, sz in SPOTS:
            c = V((CAPC.x + math.cos(a) * r, CAPC.y + math.sin(a) * r, 0))
            if V((p.x - c.x, p.y - c.y, 0)).length < sz and n.z > 0.1:
                return (SPOT, SPOT_GLOW)
        if on_cap:
            t = max(0.0, min(1.0, (p.z - 0.31) / 0.12))
            return CAP_TOP if t > 0.55 + noise.noise(p * 30) * 0.08 else CAP
    if p.z < 0.06:
        return ROOT if n.z < 0.3 or p.y < -0.06 else STEM_DK
    for s in (1, -1):
        c = ctx['eyes'][s] + V((0.03 * s, -0.004, -0.04))
        if (p - c).length < 0.022 and n.y < -0.3:
            return CHEEK
    return STEM if n.z > -0.3 else STEM_DK
