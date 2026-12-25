# Airadon, King of the Directions (docs/designs/finals.md, docs/FINALS-PLAN.md): Boulderhide's
# final form, after Airavata, the white elephant king of the Diggajas. Tall and monumental on
# pillar legs banded in bronze (Job 40's Behemoth), pale granite hide, FOUR tusks, and Boulderhide's
# mountain range grown into one great summit on its back, girdled by a ring of cloud, with a vein
# of gold crystal glowing in the rock. The forehead gold stays. Built on behemoth_grand.py.
# The previous version (Boulderhide's skeleton at 1.5x) is in git history.
import math
from mathutils import Vector as V, noise
from behemoth_grand import make

STONE, STONE_DK, SNOW, CLOUD, GOLD, GOLD_GLOW = '#5e6474', '#3c4050', '#f8f8f4', '#f4f6fa', '#f0c050', '#c08a10'


def _summit(ctx, H):
    g = H['girth'](ctx)
    return H['back'](ctx), g


def blobs(ctx, H):
    top, g = _summit(ctx, H)
    return [
        # One great summit with two shoulders, and rock heaped round its feet.
        ('peakSummit', tuple(top + V((0, 0, g * 0.55))), (g * 0.62, g * 1.6)),
        ('peakShoulder', tuple(top + V((g * 0.38, g * 0.45, g * 0.25))), (g * 0.38, g * 0.75, (0.3, -0.35, 0))),
        ('peakShoulder', tuple(top + V((-g * 0.35, -g * 0.42, g * 0.25))), (g * 0.36, g * 0.7, (-0.3, 0.3, 0))),
        ('rock', tuple(top + V((g * 0.5, -g * 0.1, 0))), (g * 0.32, g * 0.36, g * 0.2)),
        ('rock', tuple(top + V((-g * 0.48, g * 0.25, 0))), (g * 0.3, g * 0.3, g * 0.2)),
    ]


def fronds(ctx, H):
    top, g = _summit(ctx, H)
    c, r = top + V((0, 0, g * 0.85)), g * 0.95
    out = []
    # The ring of cloud girdling the summit: three soft overlapping bands, slightly tilted.
    for q, tilt in ((0, 0.12), (1, -0.08), (2, 0.04)):
        pts = [c + V((math.cos(a) * r * (1 + 0.04 * q), math.sin(a) * r * (1 + 0.04 * q), math.sin(a * 2 + q) * g * 0.06 + math.cos(a) * tilt * r))
               for a in [j / 18 * math.tau for j in range(19)]]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [g * 0.13] * 19, 'root': CLOUD, 'tip': CLOUD, 'glow': 0.15})
    return out


def paint(ctx, p, n, H):
    top, g = _summit(ctx, H)
    e, hs = H['head'](ctx)
    if p.z > top.z - g * 0.15 and abs(p.x) < g * 1.0 and abs(p.y - top.y) < g * 1.0:
        if p.z > top.z + g * 1.6:
            return SNOW
        # A vein of gold crystal winding up the rock.
        if abs(math.sin((p.z - top.z) * 9 + p.x * 6) - p.y * 2.5 + noise.noise(p * 8) * 0.4) < 0.12:
            return (GOLD, GOLD_GLOW)
        return STONE if n.z > 0.2 else STONE_DK
    # The Diggaja's gold teardrop on the forehead, between the eyes and above the trunk.
    gx, gz = abs(p.x) / (hs * 0.25), (p.z - (e.z + hs * 0.35)) / (hs * 0.35)
    if p.y < e.y + hs * 0.6 and n.y < -0.3 and gx * gx + gz * gz * (1.6 if gz > 0 else 0.7) < 1:
        return (GOLD, '#4a3208')
    return None


globals().update(make({
    'colors': {'body': '#aaa396', 'belly': '#d8d1c2', 'back': '#7c756a', 'ivory': '#f6eed8', 'nail': '#f2ead4',
               'inner': '#9a8a7a', 'bronze': '#c8923a'},
    'tusks': 4, 'bands': 1, 'tuskLen': 1.15,
    'blobs': blobs, 'fronds': fronds, 'paint': paint,
}))
