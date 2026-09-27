# Mirebloom (docs/designs/wild.md): a bog-lantern lily sprite of the marsh. A squat round body on
# springy haunches, a wide friendly face, and a lily pad worn as a hat with one pink bloom opening
# on it, its heart glowing like a marsh light. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise
import lowbody_common as L

VOXEL = 0.006
SMOOTH = 24
BODY, BACK, BELLY, SPECK, TOE = '#5f8f3f', '#3d6a2b', '#dde6ad', '#4a7a32', '#cfe0a0'
PAD, PAD_DK, PETAL, PETAL_TIP, HEART, HEART_GLOW = '#4f8a3a', '#3a6a2a', '#f2a6c2', '#ffe0ec', '#ffe38a', '#ffb830'


def _pad(ctx):
    e = L.eyes_mid(ctx)
    return V((0, e.y + 0.1, e.z + 0.1))


def graph(ctx):
    return L.graph(ctx, 0.07, (0.06, 0.05), 0.055)


def blobs(ctx):
    e, pad = L.eyes_mid(ctx), _pad(ctx)
    hips, chest = L.bone(ctx, 'hips'), L.bone(ctx, 'chest')
    out = [
        # A squat pear of a body, sitting back on its haunches.
        ('body', tuple((hips + chest) / 2 + V((0, 0.02, 0.0))), (0.2, 0.2, 0.15)),
        ('haunchL', tuple(hips + V((0.13, 0.02, -0.04))), (0.1, 0.12, 0.09)),
        ('haunchR', tuple(hips + V((-0.13, 0.02, -0.04))), (0.1, 0.12, 0.09)),
        # A wide head; the game's eyes sit up on its top-front.
        ('head', (0, e.y + 0.11, e.z - 0.06), (0.2, 0.15, 0.13)),
        # The lily pad hat: a broad thin disc, tilted a little back.
        ('pad', tuple(pad), (0.2, 0.2, 0.02)),
    ]
    out += L.feet(ctx, (0.06, 0.07, 0.03))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.05 * s, 0.01, -0.06)), 0.05, 0.01))   # round cheek
    return out


def fronds(ctx):
    pad, out = _pad(ctx), []
    c = pad + V((0.05, 0.02, 0.02))
    # The bloom: eight petals cupped up round a glowing heart.
    for k in range(8):
        a = k / 8 * math.tau
        d = V((math.cos(a), math.sin(a), 0))
        pts = [tuple(c + d * 0.015), tuple(c + d * 0.045 + V((0, 0, 0.025))), tuple(c + d * 0.07 + V((0, 0, 0.06)))]
        out.append({'pts': pts, 'radii': [0.012, 0.02, 0.006], 'root': PETAL, 'tip': PETAL_TIP, 'glow': 0.15})
    out.append({'pts': [tuple(c), tuple(c + V((0, 0, 0.02))), tuple(c + V((0, 0, 0.03)))], 'radii': [0.014, 0.016, 0.006],
                'root': HEART, 'tip': HEART, 'glow': 1.0})
    # Drooping lily-leaf ears: a marsh sprite, not a frog.
    e = L.eyes_mid(ctx)
    for s in (1, -1):
        b = V((0.17 * s, e.y + 0.14, e.z - 0.02))
        pts = [b, b + V((0.07 * s, 0.03, 0.0)), b + V((0.14 * s, 0.06, -0.05)), b + V((0.18 * s, 0.08, -0.11))]
        out.append({'pts': [tuple(q) for q in pts], 'radii': [0.02, 0.045, 0.04, 0.006], 'root': PAD_DK, 'tip': PAD, 'glow': 0.0})
    # A reed tail: a stalk ending in a velvet cattail head.
    h = L.bone(ctx, 'hips')
    pts = [h + V((0, 0.12, 0.02)), h + V((0, 0.2, 0.08)), h + V((0, 0.24, 0.17)), h + V((0, 0.25, 0.22)), h + V((0, 0.25, 0.28))]
    out.append({'pts': [tuple(q) for q in pts], 'radii': [0.02, 0.012, 0.01, 0.028, 0.022], 'root': PAD_DK, 'tip': '#7a4a2a', 'glow': 0.0})
    # A mossy fringe along the jaw, like a beard of weed.
    for k in range(7):
        x = (k - 3) * 0.05
        b = V((x, e.y + 0.02 + abs(x) * 0.5, e.z - 0.15))
        out.append({'pts': [tuple(b), tuple(b + V((0, -0.01, -0.03))), tuple(b + V((0, 0.0, -0.05)))], 'radii': [0.014, 0.012, 0.004], 'root': PAD_DK, 'tip': SPECK, 'glow': 0.0})
    return out


def paint(ctx, p, n):
    e, pad = L.eyes_mid(ctx), _pad(ctx)
    if p.z < 0.035:
        return TOE
    # The pad: veins radiating from its middle, a notch (the lily's slit) at the back.
    if abs(p.z - pad.z) < 0.03 and V((p.x - pad.x, p.y - pad.y, 0)).length < 0.21:
        a = math.atan2(p.y - pad.y, p.x - pad.x)
        if abs(a - math.pi / 2) < 0.12:
            return PAD_DK
        return PAD_DK if abs(math.sin(a * 7)) < 0.08 else PAD
    if n.z < -0.3 or (p.y < e.y + 0.08 and p.z < e.z - 0.1):
        return BELLY
    if n.z > 0.3 and noise.noise(p * 30) > 0.45:
        return SPECK
    return BACK if n.z > 0.65 else BODY
