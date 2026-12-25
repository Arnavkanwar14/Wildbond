# The grown-up Fenrir body (docs/FINALS-PLAN.md, F2/F4): the Chain line's finals, built from the
# SKELETON instead of fixed coordinates, and from LOFTS instead of a pile of ellipsoids.
#  - wolf_common.py places every leg and mass at hard numbers drawn for Galefang/Duskmaw's
#    skeleton, which is why a final could only ever be its mid form scaled up. Here every path
#    runs through the exported bones, so a new stance in data/*.json gives a matching body.
#  - Ellipsoids over a skin skeleton read as a body "made up of circles" (Arnav, 2026-10-23).
#    The torso, muzzle, legs and tail are lofts (build_creature.py loft): one continuous surface
#    each, a deep chest tapering to a tucked waist and a strong haunch.
#
# A design module calls make(K) with its knobs and exports what build_creature.py reads:
#   from fenrir_grand import make;  globals().update(make({'muzzle': 1.3, ...}))
# Knobs (default 1, hump 0): muzzle, ruff, hump, paw, chest, tail, horns, moon, ears, stars;
# wings (0 = none; ribbons along the skeleton's wing bones) and sun (a medallion at the throat).
# K['colors'] overrides the palette below (Lunavore's night colours are the default).
# Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise

BODY, BACK, BELLY, PAW = '#221f3c', '#0e0c1c', '#6f6a96', '#16132a'
NOSE, MOON, STAR = '#0a0612', '#eef0ff', '#d8ccff'
HORN, HORN_TIP, RIBBON, FANG = '#2a2440', '#d8ccff', '#e8e0ff', '#f4efe4'


def make(K):
    k = {'muzzle': 1, 'ruff': 1, 'hump': 0, 'paw': 1, 'chest': 1, 'tail': 1, 'horns': 1, 'moon': 1, 'ears': 1,
         'stars': 1, 'wings': 0, 'sun': 0, **K}
    C = {'body': BODY, 'back': BACK, 'belly': BELLY, 'paw': PAW, 'nose': NOSE, 'moon': MOON, 'star': STAR,
         'horn': HORN, 'hornTip': HORN_TIP, 'ribbon': RIBBON, 'fang': FANG, 'wing': '#e8f6ff', 'wingTip': '#9fe4ff',
         'sun': '#ffd25a', 'sunGlow': '#ffb020', **K.get('colors', {})}

    def b(ctx, n):
        return V(ctx['bone'](n))

    def girth(ctx):
        # The quadruped puts each shoulder 0.62 x girth out from the spine.
        return (b(ctx, 'shoulderL') - b(ctx, 'shoulderR')).length / 2 / 0.62

    def head(ctx):
        """Eye midpoint, and a head size from the eyes' spread (0.46 x headSize each side)."""
        e = (ctx['eyes'][1] + ctx['eyes'][-1]) / 2
        return e, (ctx['eyes'][1] - ctx['eyes'][-1]).length / 0.92

    def ground(p, g, ahead, h=0.0):
        # Under the paw bone: 5 cm up for a standing creature (identical to the old fixed 0.05),
        # and up in the air with the paw for a hovering one - a fixed height gave a flyer stilts.
        return V((p.x, p.y - g * ahead, max(0.05, p.z - 0.075) + h))

    def skull(ctx):
        e, hs = head(ctx)
        return e + V((0, hs * 0.72, -hs * 0.18))

    def graph(ctx):
        # A thin spine hidden inside the torso loft: the skin modifier still has to have a graph.
        g = girth(ctx)
        return {'points': {'hips': (tuple(b(ctx, 'hips')), g * 0.2), 'chest': (tuple(b(ctx, 'chest')), g * 0.2)},
                'edges': [('hips', 'chest')]}

    def lofts(ctx):
        g = girth(ctx)
        e, hs = head(ctx)
        hips, spine, chest, neck = (b(ctx, n) for n in ('hips', 'spine', 'chest', 'neck'))
        t0, t1 = b(ctx, 'tail0'), b(ctx, 'tail1')
        kc, m = k['chest'], k['muzzle']
        sk = skull(ctx)
        # Torso: rump -> haunch -> tucked waist -> deep chest -> brisket -> neck -> back of skull.
        # The centreline drops at the chest so the belly line falls deep there and rises at the
        # waist, as on a running hound.
        torso = {
            'pts': [hips + V((0, g * 0.75, g * 0.05)), hips + V((0, g * 0.15, 0)), spine + V((0, 0, g * 0.06)),
                    chest + V((0, g * 0.1, -g * 0.12)), chest + V((0, -g * 0.35, -g * 0.08)),
                    neck + V((0, 0, -g * 0.02)), neck.lerp(sk, 0.55), sk + V((0, hs * 0.2, -hs * 0.05))],
            'radii': [(g * 0.45, g * 0.42), (g * 0.66, g * 0.68), (g * 0.52, g * 0.5), (g * 0.68 * kc, g * 0.92 * kc),
                      (g * 0.62 * kc, g * 0.78 * kc), (g * 0.5, g * 0.56), (g * 0.44, g * 0.46), (hs * 0.62, hs * 0.6)],
        }
        # The muzzle: a long tapering wedge from the cheeks to the nose; the jaw a narrower one under it.
        muzzle = {
            'pts': [e + V((0, hs * 0.18, -hs * 0.28)), e + V((0, -hs * 0.4 * m, -hs * 0.38)), e + V((0, -hs * 0.92 * m, -hs * 0.4))],
            'radii': [(hs * 0.56, hs * 0.48), (hs * 0.36, hs * 0.3), (hs * 0.2, hs * 0.19)],
        }
        jaw = {
            'pts': [e + V((0, hs * 0.2, -hs * 0.55)), e + V((0, -hs * 0.35 * m, -hs * 0.66)), e + V((0, -hs * 0.72 * m, -hs * 0.62))],
            'radii': [(hs * 0.42, hs * 0.22), (hs * 0.28, hs * 0.16), (hs * 0.15, hs * 0.1)],
        }
        out = [torso, muzzle, jaw]
        for side in ('L', 'R'):
            sh, el, pw = b(ctx, 'shoulder' + side), b(ctx, 'fore' + side), b(ctx, 'paw' + side)
            th, hk, ft = b(ctx, 'thigh' + side), b(ctx, 'hock' + side), b(ctx, 'foot' + side)
            # Foreleg: a muscled shoulder blade tapering straight down to a slim wrist.
            out.append({'pts': [sh + V((0, g * 0.05, g * 0.3)), sh, el, el.lerp(pw, 0.8), ground(pw, g, 0.1, g * 0.08)],
                        'radii': [(g * 0.3, g * 0.42), (g * 0.34, g * 0.42), (g * 0.24, g * 0.27), (g * 0.16, g * 0.18), (g * 0.17, g * 0.2)]})
            # Hind leg: a broad haunch and thigh down to a sharp hock, then a slim cannon.
            out.append({'pts': [th + V((0, -g * 0.05, g * 0.3)), th, th.lerp(hk, 0.5) + V((0, -g * 0.08, 0)), hk, hk.lerp(ft, 0.7), ground(ft, g, 0.06, g * 0.08)],
                        'radii': [(g * 0.34, g * 0.55), (g * 0.4, g * 0.6), (g * 0.3, g * 0.42), (g * 0.17, g * 0.2), (g * 0.14, g * 0.16), (g * 0.16, g * 0.19)]})
        # Tail: a full brush swelling from a slim root and tapering to a point.
        kt = k['tail']
        d = t1 - t0
        out.append({'pts': [t0 + V((0, -g * 0.1, 0)), t0.lerp(t1, 0.5), t1, t1 + d * 0.5, t1 + d * 0.9],
                    'radii': [(g * 0.16, g * 0.16), (g * 0.26 * kt, g * 0.28 * kt), (g * 0.34 * kt, g * 0.36 * kt), (g * 0.26 * kt, g * 0.28 * kt), (g * 0.04, g * 0.04)]})
        if k['hump']:
            # A heavy shoulder hump: the front of the body bigger than the rear.
            out.append({'pts': [spine + V((0, -g * 0.1, g * 0.4)), chest + V((0, 0, g * 0.55)), neck + V((0, g * 0.15, g * 0.45))],
                        'radii': [(g * 0.4, g * 0.2), (g * 0.6, g * 0.35 * k['hump'] * 3), (g * 0.4, g * 0.25)]})
        return out

    def moon(ctx):
        """The moon Hati swallows: a crescent behind the head, its bite facing the jaws."""
        e, hs = head(ctx)
        return e + V((0, hs * 1.7, hs * 0.9)), hs * 1.0 * k['moon']

    def blobs(ctx):
        g = girth(ctx)
        e, hs = head(ctx)
        sk = skull(ctx)
        out = [('skull', tuple(sk), (hs * 0.8, hs * 0.82, hs * 0.72)),
               ('nose', tuple(e + V((0, -hs * 0.97 * k['muzzle'], -hs * 0.33))), (hs * 0.15, hs * 0.11, hs * 0.11))]
        for s in (1, -1):
            out.append(('brow', tuple(ctx['eyes'][s] + V((-0.01 * s, hs * 0.16, hs * 0.22))), (hs * 0.25, hs * 0.24, hs * 0.14)))
            ke = k['ears']
            out.append(('peakEar', (s * hs * 0.46, sk.y + hs * 0.1, sk.z + hs * 0.6 + hs * 0.2 * (ke - 1)), (hs * 0.22 * ke, hs * 0.76 * ke, (0.25, -s * 0.4, 0))))
        if k['sun']:
            c, gg = sun_at(ctx)
            out.append(('sun', tuple(c), (gg * 0.28, gg * 0.08, gg * 0.28)))
        for side in ('L', 'R'):
            for foot, big in ((b(ctx, 'paw' + side), 1.0), (b(ctx, 'foot' + side), 0.92)):
                # A domed paw with four toes in front.
                c = ground(foot, g, 0.16, g * 0.04)
                out.append(('paw', tuple(c), (g * 0.22 * k['paw'] * big, g * 0.28 * k['paw'] * big, g * 0.16 * big)))
                for t in (-1.5, -0.5, 0.5, 1.5):
                    out.append(('toe', tuple(c + V((t * g * 0.1 * k['paw'], -g * 0.22 * k['paw'], -g * 0.06))), (g * 0.07 * k['paw'], g * 0.085 * k['paw'], g * 0.075)))
        return out

    def sun_at(ctx):
        g = girth(ctx)
        return b(ctx, 'neck').lerp(b(ctx, 'chest'), 0.5) + V((0, -g * 0.85, -g * 0.1)), g

    def brushes(ctx):
        e, hs = head(ctx)
        out = []
        for s in (1, -1):
            ey = ctx['eyes'][s]
            out.append((ey + V((0.02 * s, hs * 0.08, hs * 0.22)), hs * 0.26, hs * 0.08))   # brow ridge
            out.append((ey + V((hs * 0.26 * s, hs * 0.18, -hs * 0.22)), hs * 0.26, -hs * 0.04))  # lean cheek
        return out

    def fronds(ctx):
        g = girth(ctx)
        e, hs = head(ctx)
        nk, ch = b(ctx, 'neck'), b(ctx, 'chest')
        out = []
        # The ruff: a soft collar of fur. Thick, short tufts in three staggered rows round the nape
        # and shoulders, dark at the root and lilac at the tip so they read as fur catching the
        # light - long thin dark ones read as a row of spikes along the back.
        kr = k['ruff']
        for row, (along, n_) in enumerate(((0.0, 13), (0.3, 12), (0.6, 11))):
            base = nk.lerp(ch, along)
            for i in range(n_):
                a = math.radians(-120 + (i + 0.5 * (row % 2)) * (240 / (n_ - 1 + 0.5 * (row % 2))))
                if abs(a) > math.radians(120):
                    continue
                root = base + V((math.sin(a) * g * 0.52, 0, math.cos(a) * g * 0.58))
                out_dir = V((math.sin(a) * 0.7, 0.75, math.cos(a) * 0.55)).normalized()
                ln = g * (0.5 - row * 0.08) * kr * (1 - abs(a) * 0.12)
                pts = [root, root + out_dir * ln * 0.55 + V((0, 0, ln * 0.06)), root + out_dir * ln + V((0, ln * 0.2, -ln * 0.12))]
                out.append({'pts': [tuple(p) for p in pts], 'radii': [g * 0.17, g * 0.15, 0.006], 'root': C['body'], 'tip': C['belly'], 'glow': 0.0})
        if k['moon']:
            # A glowing crescent, thick in the middle and sharp at both horns, opening toward the
            # jaws. A black disc in a glowing ring read as a black hole, not a moon.
            c, r = moon(ctx)
            arc = [c + V((math.cos(a) * r, 0.0, math.sin(a) * r)) for a in [math.radians(40 + j * 280 / 16) for j in range(17)]]
            radii = [r * 0.22 * math.sin(math.pi * j / 16) + 0.004 for j in range(17)]
            out.append({'pts': [tuple(p) for p in arc], 'radii': radii, 'root': C['moon'], 'tip': C['moon'], 'glow': 1.0})
        if k['horns']:
            # Crescent horns: up and back from the brow, curling forward at the tip.
            hr = hs * k['horns']
            for s in (1, -1):
                root = e + V((hs * 0.32 * s, hs * 0.7, hs * 0.48))
                pts = [root, root + V((hr * 0.15 * s, hr * 0.3, hr * 0.45)), root + V((hr * 0.3 * s, hr * 0.75, hr * 0.75)),
                       root + V((hr * 0.38 * s, hr * 1.2, hr * 0.75)), root + V((hr * 0.38 * s, hr * 1.42, hr * 0.45))]
                out.append({'pts': [tuple(p) for p in pts], 'radii': [hs * 0.15, hs * 0.13, hs * 0.11, hs * 0.07, 0.005], 'root': C['horn'], 'tip': C['hornTip'], 'glow': 0.5})
        for s in (1, -1):
            f = e + V((hs * 0.17 * s, -hs * 0.78 * k['muzzle'], -hs * 0.56))
            out.append({'pts': [tuple(f), tuple(f + V((0, -0.005, -hs * 0.12))), tuple(f + V((0, 0, -hs * 0.22)))], 'radii': [hs * 0.055, hs * 0.04, 0.002], 'root': C['fang'], 'tip': C['fang'], 'glow': 0.0})
        if k['wings']:
            # Wind-ribbon wings: a fan of long streamers along the wing bones, white at the shoulder
            # and sky-blue at the tips, each one trailing lower and further back than the last.
            for side in ('L', 'R'):
                w0, w1, w2 = (b(ctx, f'wing{side}{i}') for i in range(3))
                for r_ in range(7):
                    drop = V((0, r_ * g * 0.28, -r_ * g * 0.12))
                    tipx = (w2 - w1) * (1.0 + 0.15 * r_)
                    pts = [w0 + V((0, r_ * g * 0.05, 0)), w1 + drop * 0.6, w2 + drop, w2 + tipx * 0.6 + drop * 1.3]
                    out.append({'pts': [tuple(p) for p in pts], 'radii': [g * 0.11, g * 0.1, g * 0.07, 0.004],
                                'root': C['wing'], 'tip': C['wingTip'], 'glow': 0.35})
        if k['sun']:
            # Sun rays round the medallion at the throat - Skoll has caught the sun.
            c = b(ctx, 'neck').lerp(b(ctx, 'chest'), 0.5) + V((0, -g * 0.85, -g * 0.1))
            for j in range(10):
                a = j / 10 * math.tau
                d = V((math.cos(a), -0.25, math.sin(a))).normalized()
                out.append({'pts': [tuple(c + d * g * 0.28), tuple(c + d * g * 0.5)], 'radii': [g * 0.05, 0.003],
                            'root': C['sun'], 'tip': C['sun'], 'glow': 1.0})
        # Gleipnir, the snapped silk ribbon: a loop round the neck with its torn end streaming back.
        # It sits just in front of the fur collar and is thick enough to read - hidden under the
        # ruff it was lost, and it is the line's carried trait.
        c, r = nk + V((0, -g * 0.22, -g * 0.05)), g * 0.7
        loop = [c + V((math.cos(a) * r, math.sin(a) * 0.05, math.sin(a) * r * 0.95)) for a in [j / 14 * math.tau * 0.92 for j in range(14)]]
        out.append({'pts': [tuple(p) for p in loop], 'radii': [g * 0.1] * 14, 'root': C['ribbon'], 'tip': C['ribbon'], 'glow': 1.0})
        end = loop[-1]
        tail = [end + V((0.02 * math.sin(t * 6), g * 1.1 * t, -g * 0.3 * t)) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        out.append({'pts': [tuple(p) for p in tail], 'radii': [g * 0.09, g * 0.09, g * 0.075, g * 0.05, 0.004], 'root': C['ribbon'], 'tip': C['ribbon'], 'glow': 1.0})
        return out

    def paint(ctx, p, n):
        e, hs = head(ctx)
        if k['sun']:
            c, gg = sun_at(ctx)
            if (p - c).length < gg * 0.33:
                return (C['sun'], C['sunGlow'])
        if (p - (e + V((0, -hs * 0.97 * k['muzzle'], -hs * 0.33)))).length < hs * 0.17:
            return C['nose']
        sole = min(max(0.05, b(ctx, n_).z - 0.075) for n_ in ('pawL', 'pawR', 'footL', 'footR'))
        if p.z < sole + 0.05:
            return C['paw']
        if n.z < -0.45:
            return C['belly']
        # The starfield coat: rare small bright points, on the back and flanks.
        if k['stars'] and n.z > -0.1 and noise.noise(p * 70) > 0.7:
            return (C['star'], C['star'])
        return C['back'] if n.z > 0.55 else C['body']

    return {'graph': graph, 'lofts': lofts, 'blobs': blobs, 'brushes': brushes, 'fronds': fronds, 'paint': paint,
            'VOXEL': 0.009, 'SMOOTH': 30}
