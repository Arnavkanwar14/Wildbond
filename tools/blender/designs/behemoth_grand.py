# The grown-up Behemoth body (docs/FINALS-PLAN.md F4): the Tusk line's finals, Airadon and
# Zaratusk. Like fenrir_grand.py it is lofted THROUGH THE SKELETON - elephant_common.py placed
# every mass at hard numbers drawn for Boulderhide/Mosstusk, so the finals were their mid forms
# scaled up, and ellipsoid piles read as "a body made of circles" (Arnav, 2026-10-23).
# Job 40: "his bones are tubes of bronze, his limbs like bars of iron": a deep barrel on straight
# pillar legs that flare into broad round feet, a trunk lofted down its own bones, big ear flaps.
#
# A design calls make(K): K['colors'] plus knobs (tusks: 2 or 4; bands: bronze leg bands) and
# optional hooks K['blobs'](ctx, H), K['fronds'](ctx, H), K['paint'](ctx, p, n, H) for its
# signature (summit, tree...). H is the helper dict make() passes them: b, girth, head, back.
# Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V


def make(K):
    k = {'tusks': 2, 'bands': 0, 'tuskLen': 1.0, **K}
    C = k['colors']

    def b(ctx, n):
        return V(ctx['bone'](n))

    def girth(ctx):
        return (b(ctx, 'shoulderL') - b(ctx, 'shoulderR')).length / 2 / 0.62

    def head(ctx):
        e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
        return e, (ctx['eyes'][1] - ctx['eyes'][-1]).length / 0.92

    def back(ctx):
        """The top of the back over the middle of the barrel - where a summit or a tree stands."""
        g = girth(ctx)
        return b(ctx, 'spine') + V((0, 0.0, g * 0.98))

    def ground(p, g, ahead, h=0.0):
        return V((p.x, p.y - g * ahead, 0.05 + h))

    H = {'b': b, 'girth': girth, 'head': head, 'back': back}

    def graph(ctx):
        g = girth(ctx)
        return {'points': {'hips': (tuple(b(ctx, 'hips')), g * 0.2), 'chest': (tuple(b(ctx, 'chest')), g * 0.2)},
                'edges': [('hips', 'chest')]}

    def lofts(ctx):
        g = girth(ctx)
        e, hs = head(ctx)
        hips, spine, chest, neck = (b(ctx, n) for n in ('hips', 'spine', 'chest', 'neck'))
        skull = e + V((0, hs * 0.7, -hs * 0.05))
        # The barrel: deep and nearly as wide as it is tall, a rounded rump, heavy shoulders, a
        # short thick neck into the back of the skull.
        out = [{
            'pts': [hips + V((0, g * 0.75, -g * 0.05)), hips + V((0, g * 0.1, 0)), spine, chest + V((0, -g * 0.1, 0)),
                    chest + V((0, -g * 0.45, g * 0.05)), neck, neck.lerp(skull, 0.6), skull + V((0, hs * 0.15, 0))],
            'radii': [(g * 0.62, g * 0.62), (g * 0.92, g * 0.95), (g * 0.98, g * 1.0), (g * 0.98, g * 1.02),
                      (g * 0.82, g * 0.86), (g * 0.62, g * 0.66), (hs * 0.75, hs * 0.75), (hs * 0.7, hs * 0.72)],
        }]
        # The trunk, lofted down its own bones and tapering to the tip.
        tr = [b(ctx, f'trunk{i}') for i in range(3)]
        tip = tr[2] + (tr[2] - tr[1]) * 1.1
        out.append({'pts': [e + V((0, -hs * 0.15, -hs * 0.2)), tr[0], tr[1], tr[2], tip],
                    'radii': [(hs * 0.42, hs * 0.38), (hs * 0.3, hs * 0.28), (hs * 0.22, hs * 0.21), (hs * 0.16, hs * 0.15), (hs * 0.13, hs * 0.12)]})
        for side in ('L', 'R'):
            sh, el, pw = b(ctx, 'shoulder' + side), b(ctx, 'fore' + side), b(ctx, 'paw' + side)
            th, hk, ft = b(ctx, 'thigh' + side), b(ctx, 'hock' + side), b(ctx, 'foot' + side)
            # Pillars: straight and thick, a little narrower at the knee, flaring into the foot.
            out.append({'pts': [sh + V((0, 0, g * 0.25)), sh, el, el.lerp(pw, 0.7), ground(pw, g, 0.02, g * 0.12)],
                        'radii': [(g * 0.42, g * 0.46), (g * 0.4, g * 0.44), (g * 0.33, g * 0.35), (g * 0.31, g * 0.33), (g * 0.37, g * 0.39)]})
            out.append({'pts': [th + V((0, 0, g * 0.25)), th, hk, hk.lerp(ft, 0.7), ground(ft, g, 0.0, g * 0.12)],
                        'radii': [(g * 0.46, g * 0.52), (g * 0.44, g * 0.5), (g * 0.33, g * 0.36), (g * 0.31, g * 0.33), (g * 0.36, g * 0.38)]})
        t0, t1 = b(ctx, 'tail0'), b(ctx, 'tail1')
        out.append({'pts': [t0, t1, t1 + (t1 - t0) * 0.6], 'radii': [(g * 0.1, g * 0.1), (g * 0.07, g * 0.07), (g * 0.05, g * 0.05)]})
        return out

    def blobs(ctx):
        g = girth(ctx)
        e, hs = head(ctx)
        out = [('skull', tuple(e + V((0, hs * 0.68, 0))), (hs * 0.85, hs * 0.82, hs * 0.85))]
        for s in (1, -1):
            # A heavy brow boss over each eye, and the great ear flaps.
            out.append(('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, hs * 0.2, hs * 0.22))), (hs * 0.3, hs * 0.26, hs * 0.18)))
            out.append(('ear', (s * hs * 1.15, e.y + hs * 0.95, e.z + hs * 0.05), (hs * 0.55, hs * 0.1, hs * 0.68)))
        for side in ('L', 'R'):
            for foot, ahead in ((b(ctx, 'paw' + side), 0.02), (b(ctx, 'foot' + side), 0.0)):
                # Toenails: three flat crescents half sunk into the front of each foot.
                f = ground(foot, g, ahead, g * 0.06)
                for t in (-1, 0, 1):
                    out.append(('nail', tuple(f + V((t * g * 0.17, -g * 0.33 + abs(t) * g * 0.05, 0))), (g * 0.1, g * 0.05, g * 0.08)))
        if 'blobs' in K:
            out += K['blobs'](ctx, H)
        return out

    def brushes(ctx):
        e, hs = head(ctx)
        out = []
        for s in (1, -1):
            ey = ctx['eyes'][s]
            out.append((ey + V((0.02 * s, hs * 0.08, hs * 0.24)), hs * 0.3, hs * 0.08))    # heavy brow ridge
            out.append((ey + V((hs * 0.3 * s, hs * 0.2, -hs * 0.25)), hs * 0.3, -hs * 0.05))  # lean cheek
        return out

    def fronds(ctx):
        e, hs = head(ctx)
        g = girth(ctx)
        out = []
        # Tusks: sweeping down, out and up from beside the trunk root; four for a king.
        pairs = [(1.0, 0.0)] if k['tusks'] == 2 else [(1.0, 0.0), (0.7, 0.35)]
        for size, lift in pairs:
            L = hs * 1.25 * k['tuskLen'] * size
            for s in (1, -1):
                root = e + V((hs * (0.32 + lift * 0.25) * s, -hs * 0.05, -hs * (0.65 - lift)))
                pts = [root, root + V((L * 0.12 * s, -L * 0.35, -L * 0.42)), root + V((L * 0.28 * s, -L * 0.8, -L * 0.35)), root + V((L * 0.34 * s, -L * 1.05, 0.0))]
                out.append({'pts': [tuple(p) for p in pts], 'radii': [hs * 0.15 * size, hs * 0.13 * size, hs * 0.09 * size, 0.004], 'root': C['ivory'], 'tip': C['ivory'], 'glow': 0.0})
        # The tail tuft.
        t1, t0 = b(ctx, 'tail1'), b(ctx, 'tail0')
        end = t1 + (t1 - t0) * 0.6
        for dx in (-0.4, 0.0, 0.4):
            d = ((t1 - t0).normalized() + V((dx, 0, -0.3))).normalized()
            out.append({'pts': [tuple(end), tuple(end + d * g * 0.25), tuple(end + d * g * 0.45)], 'radii': [g * 0.05, g * 0.05, 0.003], 'root': C['back'], 'tip': C['back'], 'glow': 0.0})
        if 'fronds' in K:
            out += K['fronds'](ctx, H)
        return out

    def paint(ctx, p, n):
        g = girth(ctx)
        if 'paint' in K:
            got = K['paint'](ctx, p, n, H)
            if got:
                return got
        if p.z < 0.05 + g * 0.2 and n.y < -0.3:
            return C['nail']
        e, hs = head(ctx)
        # The inside of the ear flaps.
        if abs(abs(p.x) - hs * 1.15) < hs * 0.5 and abs(p.y - (e.y + hs * 0.95)) < hs * 0.08 and n.y < -0.5:
            return C['inner']
        legs = p.z < b(ctx, 'spine').z - g * 0.9 and abs(abs(p.x) - g * 0.62) < g * 0.45
        if k['bands'] and legs and any(abs(p.z - z) < g * 0.07 for z in (g * 0.5, g * 1.05)):
            # "Limbs like bars of iron": bronze bands round the pillars.
            return C['bronze']
        if n.z < -0.45:
            return C['belly']
        return C['back'] if n.z > 0.6 else C['body']

    return {'graph': graph, 'lofts': lofts, 'blobs': blobs, 'brushes': brushes, 'fronds': fronds, 'paint': paint,
            'VOXEL': 0.011, 'SMOOTH': 30}
