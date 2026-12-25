# The lóng body for the Hearth line's finals (docs/FINALS-PLAN.md F3/F4), on the `dragon` skeleton
# (src/art/plans/dragon.js): a spine of thirteen bones s0 (tail) .. s12 (neck) in an S-curve that
# hovers, a head, whiskers, a pearl, four short legs. Like fenrir_grand.py it is built from LOFTS
# along the bones: dragon_common.py laid ellipsoids along the spine, which reads as a string of
# beads (the same "made up of circles" problem Arnav saw on the wolves).
#
# After the "nine resemblances": a snake's body, carp scales, a camel's long head, a stag's
# antlers, cow ears, eagle claws, whiskers, a mane, and the pearl under the jaw.
#   from lung_grand import make;  globals().update(make({...colours and knobs...}))
# Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise


def make(K):
    # ridge: 'flame' (a dorsal ridge of fire) or 'plates' (armour plates, Scaldrin's shell grown
    # up); beard: steam tongues under the jaw; cloud: a rain cloud riding above the back.
    k = {'girth': 1, 'muzzle': 1, 'mane': 1, 'antlers': 1, 'whiskers': 1, 'glow': 1.0,
         'ridge': 'flame', 'beard': 0, 'cloud': 0, **K}
    C = k['colors']

    def b(ctx, n):
        return V(ctx['bone'](n))

    def head(ctx):
        e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
        return e, (ctx['eyes'][1] - ctx['eyes'][-1]).length / 1.0   # dragon eyes sit 0.5 x headSize out

    def spine(ctx):
        """Points along the body centre, tail tip -> neck, with their 0..1 position."""
        pts = [b(ctx, f's{i}') for i in range(13)]
        tip = pts[0] + (pts[0] - pts[1]) * 1.6
        return [tip] + pts

    def width(t):
        """Body radius along the length: a thin tail tip swelling to a full chest near the front,
        narrowing a little into the neck."""
        g = k['girth'] * 0.17
        return g * (0.12 + 0.88 * math.sin(min(1.0, t * 1.2) * math.pi * 0.55) * (1 - 0.22 * max(0.0, (t - 0.85) / 0.15)))

    def graph(ctx):
        s = spine(ctx)
        return {'points': {'a': (tuple(s[6]), 0.04), 'b': (tuple(s[9]), 0.04)}, 'edges': [('a', 'b')]}

    def lofts(ctx):
        e, hs = head(ctx)
        s = spine(ctx)
        n = len(s)
        neck_end = e + V((0, hs * 0.85, -hs * 0.25))
        path = s + [s[-1].lerp(neck_end, 0.5), neck_end]
        radii = []
        for i in range(len(path)):
            t = min(1.0, i / (n - 1))
            r = width(t)
            radii.append((r, r * 1.08))
        m = k['muzzle']
        # A camel-long head: the snout runs well forward of the eyes to a broad, bulbous nose.
        muzzle = {'pts': [e + V((0, hs * 0.35, -hs * 0.2)), e + V((0, -hs * 0.45 * m, -hs * 0.32)), e + V((0, -hs * 1.05 * m, -hs * 0.3))],
                  'radii': [(hs * 0.55, hs * 0.45), (hs * 0.36, hs * 0.3), (hs * 0.3, hs * 0.26)]}
        jaw = {'pts': [e + V((0, hs * 0.35, -hs * 0.5)), e + V((0, -hs * 0.4 * m, -hs * 0.62)), e + V((0, -hs * 0.92 * m, -hs * 0.58))],
               'radii': [(hs * 0.42, hs * 0.2), (hs * 0.3, hs * 0.14), (hs * 0.2, hs * 0.1)]}
        out = [{'pts': path, 'radii': radii}, muzzle, jaw]
        for name in ('fore', 'hind'):
            for side in ('L', 'R'):
                top, paw = b(ctx, name + side), b(ctx, name + 'Paw' + side)
                g = width(0.7)
                out.append({'pts': [top + V((0, 0, g * 0.4)), top, top.lerp(paw, 0.55), paw],
                            'radii': [(g * 0.55, g * 0.6), (g * 0.5, g * 0.55), (g * 0.32, g * 0.34), (g * 0.24, g * 0.26)]})
        return out

    def blobs(ctx):
        e, hs = head(ctx)
        out = [('skull', tuple(e + V((0, hs * 0.55, -hs * 0.05))), (hs * 0.72, hs * 0.75, hs * 0.6)),
               # A broad, flat-topped nose pad; the round blob read as a red ball on the face.
               ('nose', tuple(e + V((0, -hs * 1.05 * k['muzzle'], -hs * 0.2))), (hs * 0.3, hs * 0.13, hs * 0.15))]
        for s in (1, -1):
            out.append(('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, hs * 0.12, hs * 0.2))), (hs * 0.24, hs * 0.22, hs * 0.13)))
            # Cow ears, out and back from the sides of the skull.
            out.append(('peakEar', (s * hs * 0.62, e.y + hs * 0.75, e.z + hs * 0.15), (hs * 0.13, hs * 0.42, (-1.0, -s * 1.0, 0))))
        pearl = b(ctx, 'pearl')
        out.append(('pearl', tuple(pearl), (hs * 0.24, hs * 0.24, hs * 0.24)))
        s_ = spine(ctx)
        if k['ridge'] == 'plates':
            # Armour plates down the spine, overlapping like the shell they grew from.
            for i in range(2, len(s_) - 1):
                t = i / (len(s_) - 1)
                w = width(t)
                out.append(('plate', tuple(s_[i] + V((0, 0, w * 0.8))), (w * 0.75, w * 0.95, w * 0.42)))
        if k['cloud']:
            # The Dragon King's rain cloud, riding above the middle of the back.
            mid = s_[len(s_) // 2] + V((0, 0, hs * 2.6))
            for dx, dy, dz, r in ((0, 0, 0, 1.0), (0.9, 0.3, -0.1, 0.75), (-0.9, -0.2, -0.1, 0.8), (0.4, -0.8, 0.15, 0.7),
                                  (-0.4, 0.8, 0.1, 0.72), (0, 0, 0.45, 0.65)):
                out.append(('cloud', tuple(mid + V((dx * hs, dy * hs, dz * hs))), (hs * 0.75 * r, hs * 0.7 * r, hs * 0.5 * r)))
        # A padded foot at the end of each leg for the talons to grow from; the leg alone ended
        # in a cut stump.
        g = width(0.7)
        for name in ('fore', 'hind'):
            for side in ('L', 'R'):
                paw = b(ctx, name + 'Paw' + side)
                out.append(('foot', tuple(paw + V((0, -g * 0.08, -g * 0.06))), (g * 0.32, g * 0.38, g * 0.22)))
        return out

    def brushes(ctx):
        e, hs = head(ctx)
        out = [(ctx['eyes'][s] + V((hs * 0.25 * s, hs * 0.2, -hs * 0.2)), hs * 0.25, -hs * 0.04) for s in (1, -1)]
        # Nostrils: two dents in the top of the nose pad.
        out += [(e + V((hs * 0.13 * s, -hs * 1.12 * k['muzzle'], -hs * 0.08)), hs * 0.08, -hs * 0.05) for s in (1, -1)]
        return out

    def frond(pts, radii, root, tip, glow):
        return {'pts': [tuple(p) for p in pts], 'radii': radii, 'root': root, 'tip': tip, 'glow': glow * k['glow']}

    def fronds(ctx):
        e, hs = head(ctx)
        s = spine(ctx)
        out = []
        # Stag antlers: a swept beam with two forward tines.
        ka = k['antlers'] * hs
        for sd in (1, -1):
            r = e + V((hs * 0.32 * sd, hs * 0.65, hs * 0.42))
            beam = [r, r + V((ka * 0.2 * sd, ka * 0.3, ka * 0.6)), r + V((ka * 0.42 * sd, ka * 0.85, ka * 1.05)), r + V((ka * 0.5 * sd, ka * 1.5, ka * 1.25)), r + V((ka * 0.5 * sd, ka * 1.95, ka * 1.3))]
            out.append(frond(beam, [hs * 0.13, hs * 0.11, hs * 0.09, hs * 0.06, 0.004], C['antler'], C['antlerTip'], 0.6))
            for i, d in ((1, V((ka * 0.1 * sd, -ka * 0.35, ka * 0.55))), (2, V((ka * 0.25 * sd, -ka * 0.2, ka * 0.6)))):
                out.append(frond([beam[i], beam[i] + d * 0.5, beam[i] + d], [hs * 0.07, hs * 0.05, 0.003], C['antler'], C['antlerTip'], 0.6))
        # Whiskers: long, from the sides of the nose, curling back and down.
        kw = k['whiskers'] * hs
        for sd in (1, -1):
            w0 = e + V((hs * 0.32 * sd, -hs * 0.95 * k['muzzle'], -hs * 0.32))
            pts = [w0 + V((kw * (0.6 * u) * sd, kw * 2.6 * u, -kw * 0.6 * math.sin(u * math.pi) - kw * 0.3 * u)) for u in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]
            out.append(frond(pts, [hs * 0.07, hs * 0.065, hs * 0.055, hs * 0.04, hs * 0.025, 0.003], C['flameRoot'], C['flameTip'], 1.0))
        # The mane: thick tongues streaming back from the crown, then a dorsal ridge down the body,
        # shrinking toward the tail.
        km = k['mane']
        crown = e + V((0, hs * 0.8, hs * 0.4))
        # Two rows of tongues off the crown and nape; four thin ones did not read as a mane.
        for row, (dy, lift) in enumerate(((0.0, 0.5), (hs * 0.5, 0.3))):
            for sx in (-0.5, -0.3, -0.1, 0.1, 0.3, 0.5):
                d = V((sx * 0.8, 1.0, lift)).normalized()
                ln = hs * (2.8 - row * 0.6) * km * (1 - abs(sx) * 0.4)
                base = crown + V((sx * hs * 0.9, dy, -row * hs * 0.15))
                pts = [base + d * ln * u + V((hs * 0.14 * math.sin(u * 5 + sx * 9), 0, hs * 0.1 * math.sin(u * 4))) for u in (0, 0.3, 0.6, 0.85, 1.0)]
                out.append(frond(pts, [hs * 0.2, hs * 0.24, hs * 0.18, hs * 0.08, 0.003], C['flameRoot'], C['flameTip'], 1.0))
        for i in range(1, len(s) - 1, 1):
            t = i / (len(s) - 1)
            if t < 0.2 or k['ridge'] != 'flame':
                continue
            p = s[i]
            up = width(t) * 0.9
            d = (s[i - 1] - s[i + 1]).normalized() * 0.8 + V((0, 0, 0.6))
            # The ridge grows toward the shoulders: the mane running on down the back.
            ln = hs * (0.6 + 1.7 * t * t) * km
            base = p + V((0, 0, up))
            mid = base + d * ln * 0.5 + V((0, 0, ln * 0.08))
            out.append(frond([base, mid, base + d * ln], [hs * 0.12 * (0.4 + t), hs * 0.1 * (0.4 + t), 0.003], C['flameRoot'], C['flameTip'], 1.0))
        if k['beard']:
            # A beard of steam: tongues falling from the chin and streaming back.
            chin = e + V((0, -hs * 0.25, -hs * 0.72))
            for sx in (-0.35, -0.12, 0.12, 0.35):
                d = V((sx * 0.6, 0.55, -0.85)).normalized()
                ln = hs * 1.4 * k['beard']
                pts = [chin + V((sx * hs, 0, 0)) + d * ln * u + V((hs * 0.08 * math.sin(u * 5 + sx * 7), 0, 0)) for u in (0, 0.35, 0.7, 1.0)]
                out.append(frond(pts, [hs * 0.12, hs * 0.13, hs * 0.07, 0.003], C['flameRoot'], C['flameTip'], 0.5))
        # The tail light: a tuft of flame at the tip.
        tip, before = s[0], s[1]
        dirn = (tip - before).normalized()
        for dx, dz in ((0, 0.5), (0.4, 0.1), (-0.4, 0.1), (0, -0.3)):
            d = (dirn + V((dx, 0, dz))).normalized()
            ln = hs * 1.3
            out.append(frond([tip, tip + d * ln * 0.5, tip + d * ln], [hs * 0.1, hs * 0.12, 0.003], C['flameRoot'], C['flameTip'], 1.0))
        # Eagle claws: three hooked talons forward and one back on every foot.
        for name in ('fore', 'hind'):
            for side in ('L', 'R'):
                paw = b(ctx, name + 'Paw' + side)
                g = width(0.7)
                for a, back in ((-0.45, 0), (0.0, 0), (0.45, 0), (0.0, 1)):
                    d = V((math.sin(a), -math.cos(a) if not back else 0.9, -0.2))
                    root = paw + d * g * 0.15
                    tip = root + d * g * 0.55 + V((0, 0, -g * 0.35))
                    out.append(frond([root, root.lerp(tip, 0.6) + V((0, 0, g * 0.08)), tip], [g * 0.1, g * 0.07, 0.003], C['claw'], C['claw'], 0.0))
        return out

    def paint(ctx, p, n):
        e, hs = head(ctx)
        if (p - b(ctx, 'pearl')).length < hs * 0.27:
            return (C['pearl'], C['pearlGlow'])
        s_ = spine(ctx)
        if k['cloud']:
            mid = s_[len(s_) // 2] + V((0, 0, hs * 2.6))
            if (p - mid).length < hs * 1.6 and p.z > mid.z - hs * 0.6:
                return C.get('cloudDk', '#9aa8b8') if n.z < -0.2 else C.get('cloud', '#e8eef4')
        if k['ridge'] == 'plates' and n.z > 0.5 and any((p - (q + V((0, 0, width(i / (len(s_) - 1)) * 0.8)))).length < width(i / (len(s_) - 1)) * 0.9 for i, q in enumerate(s_) if 2 <= i < len(s_) - 1):
            return C.get('plate', C['bodyDk'])
        if p.y < e.y - hs * 0.9 * k['muzzle']:
            return C['body']                                         # a clean nose
        # Underside: a gold scute belly in bands across the body.
        if n.z < -0.4:
            return C['bellyDk'] if int((p.y + 5) * 14) % 2 else C['belly']
        # Carp scales: the rims of Voronoi cells, stretched along the body.
        d, _ = noise.voronoi(V((p.x * 18, p.y * 12, p.z * 18)), distance_metric='DISTANCE')
        if n.z > -0.2 and d[1] - d[0] < 0.07:
            return C['scale']
        return C['body'] if n.z > -0.1 else C['bodyDk']

    return {'graph': graph, 'lofts': lofts, 'blobs': blobs, 'brushes': brushes, 'fronds': fronds, 'paint': paint,
            'VOXEL': 0.01, 'SMOOTH': 28}
