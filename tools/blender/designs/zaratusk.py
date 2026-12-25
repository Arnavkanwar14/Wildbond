# Zaratusk, the Living Island (docs/designs/finals.md, docs/FINALS-PLAN.md): Mosstusk's final form,
# the Zaratan grown to its full age. Wide and low, and the TREE is the silhouette: an old trunk
# rising from a mossy island on its back, a canopy spreading far wider than the body, glowing
# lantern fruit, and roots running down from the island over its legs. From across the field it
# reads as a walking island. Built on behemoth_grand.py; the previous version is in git history.
import math
from mathutils import Vector as V, noise
from behemoth_grand import make

MOSS, MOSS_DK, BARK, LEAF, LEAF_DK, FRUIT, FRUIT_GLOW = '#6fa040', '#4a7a2c', '#5a3c24', '#4f9a34', '#3a7a26', '#ffe38a', '#ffb830'


def _tree(ctx, H):
    g = H['girth'](ctx)
    base = H['back'](ctx)
    return base, base + V((0.0, g * 0.1, g * 2.1)), g


def blobs(ctx, H):
    base, crown, g = _tree(ctx, H)
    out = [('hill', tuple(base + V((0, 0, -g * 0.05))), (g * 0.95, g * 1.1, g * 0.38)),
           ('mound', tuple(base + V((g * 0.5, g * 0.6, -g * 0.08))), (g * 0.38, g * 0.36, g * 0.24)),
           ('mound', tuple(base + V((-g * 0.48, -g * 0.55, -g * 0.06))), (g * 0.38, g * 0.34, g * 0.24))]
    # The canopy: a broad, flattened crown of leaf clumps, far wider than the body.
    for i in range(14):
        a = i / 14 * math.tau
        ring = 1.5 if i % 2 else 1.0
        out.append(('leaf', tuple(crown + V((math.cos(a) * g * ring, math.sin(a) * g * ring, (0.15 if i % 2 else 0.35) * g))),
                    (g * 0.78, g * 0.74, g * 0.5)))
    out.append(('leafTop', tuple(crown + V((0, 0, g * 0.55))), (g * 1.05, g * 1.0, g * 0.6)))
    # Lantern fruit hanging under the canopy's rim.
    for i in range(6):
        a = (i + 0.5) / 6 * math.tau
        out.append(('fruit', tuple(crown + V((math.cos(a) * g * 1.75, math.sin(a) * g * 1.75, -g * 0.45))), (g * 0.13, g * 0.13, g * 0.17)))
    return out


def fronds(ctx, H):
    base, crown, g = _tree(ctx, H)
    b = H['b']
    out = []
    # The old trunk, leaning a little, with two great limbs into the canopy.
    trunk = [base, base + V((g * 0.08, 0, g * 0.8)), base + V((-g * 0.05, g * 0.05, g * 1.5)), crown]
    out.append({'pts': [tuple(p) for p in trunk], 'radii': [g * 0.34, g * 0.27, g * 0.22, g * 0.16], 'root': BARK, 'tip': BARK, 'glow': 0.0})
    for s in (1, -1):
        limb = [trunk[2], trunk[2] + V((s * g * 0.5, g * 0.2 * s, g * 0.35)), crown + V((s * g * 1.1, g * 0.3 * s, g * 0.1))]
        out.append({'pts': [tuple(p) for p in limb], 'radii': [g * 0.14, g * 0.1, g * 0.05], 'root': BARK, 'tip': BARK, 'glow': 0.0})
    # Roots running from the island down over each leg.
    for side in ('L', 'R'):
        for top in (b(ctx, 'shoulder' + side), b(ctx, 'thigh' + side)):
            s = 1 if side == 'L' else -1
            start = base + V((s * g * 0.6, (top.y - base.y) * 0.6, -g * 0.15))
            pts = [start, top + V((s * g * 0.45, 0, g * 0.25)), top + V((s * g * 0.43, -g * 0.1, -g * 0.35)), V((top.x + s * g * 0.36, top.y - g * 0.15, g * 0.25))]
            out.append({'pts': [tuple(p) for p in pts], 'radii': [g * 0.09, g * 0.075, g * 0.06, 0.004], 'root': BARK, 'tip': BARK, 'glow': 0.0})
    return out


def paint(ctx, p, n, H):
    base, crown, g = _tree(ctx, H)
    if p.z > crown.z - g * 0.75 and math.hypot(p.x - crown.x, p.y - crown.y) < g * 2.6:
        for i in range(6):
            a = (i + 0.5) / 6 * math.tau
            if (p - (crown + V((math.cos(a) * g * 1.75, math.sin(a) * g * 1.75, -g * 0.45)))).length < g * 0.22:
                return (FRUIT, FRUIT_GLOW)
        return LEAF if n.z > 0.1 or noise.noise(p * 9) > 0.1 else LEAF_DK
    if p.z > base.z - g * 0.45 and abs(p.x) < g * 1.1 and abs(p.y - base.y) < g * 1.3:
        return MOSS if n.z > 0.3 else MOSS_DK
    return None


globals().update(make({
    'colors': {'body': '#4a5536', 'belly': '#a8a886', 'back': '#2e3a1e', 'ivory': '#e8dfc0', 'nail': '#e8dfc0',
               'inner': '#6a5a44', 'bronze': '#5a3c24'},
    'tusks': 2, 'bands': 0, 'tuskLen': 1.0,
    'blobs': blobs, 'fronds': fronds, 'paint': paint,
}))
