# The lóng body shared by the Hearth line's finals (docs/designs/finals.md): a Chinese dragon
# after the "nine resemblances": a long serpent body and tail, four short eagle-clawed legs, a
# camel-long head with a bulbous nose, cow ears, stag antlers, long whiskers, a flowing mane, a
# dorsal ridge, carp scales, a scute-banded belly and a pearl under the jaw. Everything is read
# from the exported lowbody bones (built long for these species). Blender space: -Y fwd, +Z up.
import math
from mathutils import Vector as V, noise
import lowbody_common as L


def graph(ctx):
    g = L.graph(ctx, 0.08, (0.085, 0.07), 0.065, [0.09, 0.075, 0.05])
    chest, t2 = L.bone(ctx, 'chest'), L.bone(ctx, 'tail2')
    e = L.eyes_mid(ctx)
    g['points']['neck'] = (tuple(chest.lerp(V((0, e.y + 0.2, e.z - 0.06)), 0.5)), 0.08)
    g['points']['tip'] = (tuple(t2 + V((0, 0.35, 0.02))), 0.03)
    g['edges'] += [('chest', 'neck'), ('t2', 'tip')]
    return g


def _wave(t, amp=0.035):
    return V((0, 0, amp * math.sin(t * math.tau * 1.5)))


def spine(ctx, n=44):
    """Points along the top line of the body from the neck to the tail tip, with the S-wave."""
    e = L.eyes_mid(ctx)
    path = [V((0, e.y + 0.25, e.z + 0.02)), L.bone(ctx, 'chest'), L.bone(ctx, 'hips'), L.bone(ctx, 'tail0'), L.bone(ctx, 'tail1'), L.bone(ctx, 'tail2'), L.bone(ctx, 'tail2') + V((0, 0.35, 0.02))]
    out = []
    for k in range(n):
        t = k / (n - 1) * (len(path) - 1)
        i = min(len(path) - 2, int(t))
        out.append((path[i].lerp(path[i + 1], t - i) + _wave(k / (n - 1)), k / (n - 1)))
    return out


def radius_at(t):
    """Body radius along the spine: full at the chest and belly, tapering down the tail."""
    return 0.14 if t < 0.3 else max(0.035, 0.14 - (t - 0.3) * 0.16)


def blobs(ctx):
    e = L.eyes_mid(ctx)
    out = []
    for p, t in spine(ctx):
        r = radius_at(t)
        out.append(('body', tuple(p), (r * 1.05, r * 1.7, r)))
    out += [
        # A camel-long head: skull behind the eyes, a long snout with a bulbous nose, a jaw.
        ('skull', (0, e.y + 0.12, e.z - 0.01), (0.19, 0.17, 0.15)),
        ('snout', (0, e.y - 0.08, e.z - 0.07), (0.12, 0.2, 0.085)),
        ('nose', (0, e.y - 0.24, e.z - 0.04), (0.085, 0.06, 0.065)),
        ('jaw', (0, e.y - 0.04, e.z - 0.15), (0.1, 0.19, 0.045)),
    ] + [('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, 0.04, 0.06))), (0.07, 0.07, 0.04)) for s in (1, -1)]
    for s in (1, -1):
        out.append(('peakEar', (0.14 * s, e.y + 0.2, e.z + 0.07), (0.045, 0.14, (-0.9, -s * 0.9, 0))))
    out.append(('pearl', (0, e.y + 0.02, e.z - 0.23), (0.045, 0.045, 0.045)))
    out += L.feet(ctx, (0.065, 0.08, 0.035))
    # Strong upper legs: shoulders and haunches bulge out of the serpent body.
    for f in ('f', 'b'):
        for side in ('L', 'R'):
            up, lo = L.bone(ctx, f'{f}up{side}'), L.bone(ctx, f'{f}lo{side}')
            out.append(('thigh', tuple(up.lerp(lo, 0.4)), (0.09, 0.1, 0.11)))
    # Eagle claws: three toes on every foot.
    for f in ('f', 'b'):
        for side in ('L', 'R'):
            ft = L.bone(ctx, f'{f}ft{side}')
            for k in (-1, 0, 1):
                out.append(('toe', (ft.x + k * 0.03, ft.y - 0.06 + abs(k) * 0.012, 0.025), (0.018, 0.028, 0.02)))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.06 * s, 0.03, -0.06)), 0.07, -0.015))   # lean cheek
    return out


def antlers(ctx, root_c, tip_c, glow):
    e, out = L.eyes_mid(ctx), []
    for s in (1, -1):
        r = V((0.08 * s, e.y + 0.17, e.z + 0.11))
        beam = [r, r + V((0.05 * s, 0.06, 0.12)), r + V((0.1 * s, 0.16, 0.22)), r + V((0.12 * s, 0.3, 0.28)), r + V((0.12 * s, 0.4, 0.3))]
        out.append({'pts': [tuple(p) for p in beam], 'radii': [0.03, 0.026, 0.02, 0.013, 0.004], 'root': root_c, 'tip': tip_c, 'glow': glow})
        for i, d in ((1, V((0.03 * s, -0.08, 0.12))), (2, V((0.07 * s, -0.04, 0.13)))):
            b = beam[i]
            out.append({'pts': [tuple(b), tuple(b + d * 0.5), tuple(b + d)], 'radii': [0.016, 0.012, 0.003], 'root': root_c, 'tip': tip_c, 'glow': glow})
    return out


def whiskers(ctx, root_c, tip_c, glow):
    e, out = L.eyes_mid(ctx), []
    for s in (1, -1):
        b = V((0.06 * s, e.y - 0.22, e.z - 0.05))
        pts = [b + V((0.08 * s * t, 0.25 * t, -0.08 * math.sin(t * math.pi) - 0.05 * t)) for t in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]
        pts = [p + V((0.03 * s * math.sin(i * 1.6), 0, 0)) for i, p in enumerate(pts)]
        out.append({'pts': [tuple(p) for p in pts], 'radii': [0.02, 0.018, 0.015, 0.012, 0.008, 0.003], 'root': root_c, 'tip': tip_c, 'glow': glow})
    return out


def mane(ctx, root_c, tip_c, glow, count=9, length=0.3, up=0.7):
    """Flowing tongues along the back of the head and neck, and a ridge of fins down the spine."""
    out = []
    pts = spine(ctx)
    for k, (p, t) in enumerate(pts):
        if t > 0.9:
            break
        head = t < 0.12
        if not head and k % 3:
            continue
        L_ = length * (1.4 if head else 0.6) * (1.0 if t < 0.5 else 0.7)
        r = radius_at(t)
        base = p + V((0, 0, r * 0.85))
        for sx in ((-0.07, -0.025, 0.025, 0.07) if head else (0.0,)):
            d = V((sx * 3, 0.8, up)).normalized()
            q = [base + V((sx, 0, 0)) + d * L_ * u + V((0.02 * math.sin(u * 6 + k), 0, 0)) for u in (0, 0.3, 0.6, 0.85, 1.0)]
            out.append({'pts': [tuple(v) for v in q], 'radii': [0.018, 0.022, 0.017, 0.009, 0.002], 'root': root_c, 'tip': tip_c, 'glow': glow})
    return out


def tail_tuft(ctx, root_c, tip_c, glow):
    t2 = L.bone(ctx, 'tail2') + V((0, 0.3, 0.02))
    out = []
    for dx, dz, length in ((0, 0.4, 0.28), (0.05, 0.1, 0.22), (-0.05, 0.1, 0.22), (0, -0.2, 0.18)):
        d = V((dx * 4, 1.0, dz)).normalized()
        q = [t2 + d * length * u + V((0, 0, 0.03 * math.sin(u * 5))) for u in (0, 0.3, 0.6, 0.85, 1.0)]
        out.append({'pts': [tuple(v) for v in q], 'radii': [0.02, 0.03, 0.025, 0.012, 0.002], 'root': root_c, 'tip': tip_c, 'glow': glow})
    return out


def is_pearl(ctx, p):
    e = L.eyes_mid(ctx)
    return (p - V((0, e.y + 0.02, e.z - 0.23))).length < 0.055


def scale_mark(p, n):
    """True on the dark rim of a carp scale: the edges of Voronoi cells, stretched along the body."""
    d, _ = noise.voronoi(V((p.x * 16, p.y * 11, p.z * 16)), distance_metric='DISTANCE')
    return d[1] - d[0] < 0.07


def belly(ctx, p, n):
    return n.z < -0.35 and p.z < 0.45
