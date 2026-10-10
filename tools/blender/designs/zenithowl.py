# Zenithowl, Sköll at the Zenith (docs/designs/finals.md): Galefang's final form. Sköll finally
# catches the sun: wings of wind ribbons stream from its shoulders because it runs the sky
# itself, and a golden sun medallion blazes on its chest under the broken collar. Same skeleton as
# Galefang, shown 1.25x in game. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V
import wolf_common as W
import galefang as G

VOXEL = 0.009
SMOOTH = 45
BODY, BELLY, BACK, NOSE, PAW = '#2f4f78', '#e6eef2', '#182a44', '#141a24', '#dfe8ee'
SUN, SUN_GLOW, WING_ROOT, WING_TIP = '#ffd25a', '#ffa21a', '#d8f4fa', '#ffe07a'
MEDAL = V((0, -0.5, 0.6))
graph = W.graph


def blobs(ctx):
    e = W.eyes_mid(ctx)
    return W.body_blobs(ctx) + W.fenrir_blobs(ctx) + W.ears(ctx, 0.3) + [
        # A deeper chest and heavier shoulders to carry the wings.
        ('chestKeel', (0, -0.36, 0.6), (0.17, 0.14, 0.18)),
        ('shoulderL', (0.12, -0.22, 0.72), (0.1, 0.14, 0.09)),
        ('shoulderR', (-0.12, -0.22, 0.72), (0.1, 0.14, 0.09)),
        # The sun medallion: a thick disc on the chest.
        ('medal', tuple(MEDAL), (0.085, 0.03, 0.085)),
        # A ruff of fur standing up behind the ears.
        ('ruff', (0, e.y + 0.4, e.z - 0.02), (0.2, 0.1, 0.16)),
    ]


def brushes(ctx):
    return W.head_brushes(ctx)


def fronds(ctx):
    out = G.fronds(ctx) + W.fangs(ctx) + W.gleipnir(ctx, '#ffd25a')

    def ribbon(root, d, length, r, wave, lift):
        d = V(d).normalized()
        side = d.cross(V((0, 0, 1)))
        side = side.normalized() if side.length > 1e-3 else V((1, 0, 0))
        pts = [tuple(V(root) + d * length * t + side * math.sin(t * math.pi * 1.6) * wave + V((0, 0, lift * math.sin(t * math.pi * 0.7))))
               for t in (0, 0.2, 0.4, 0.6, 0.8, 1.0)]
        return {'pts': pts, 'radii': [r, r * 1.25, r * 1.15, r * 0.9, r * 0.55, r * 0.08], 'root': WING_ROOT, 'tip': WING_TIP, 'glow': 0.7}

    # The wings: five long wind feathers per side fanning up, out and back from the shoulders.
    for s in (1, -1):
        root = V((0.13 * s, -0.2, 0.76))
        for i, (up, out_, back, length) in enumerate(((0.9, 0.5, 0.25, 0.62), (0.65, 0.7, 0.4, 0.66), (0.4, 0.8, 0.6, 0.62),
                                                      (0.15, 0.7, 0.8, 0.54), (-0.05, 0.55, 0.95, 0.44))):
            out.append(ribbon(root + V((0, i * 0.03, -i * 0.01)), (out_ * s, back, up), length, 0.03, 0.03 * s, 0.06))
    return out


def paint(ctx, p, n):
    # The sun: a gold disc with a ring of rays painted round it on the chest.
    d = p - MEDAL
    r = math.hypot(d.x, d.z)
    if p.y < MEDAL.y + 0.05 and n.y < -0.3:
        if r < 0.075:
            return (SUN, SUN_GLOW)
        a = math.atan2(d.z, d.x)
        if r < 0.13 and abs(math.sin(a * 6)) > 0.8:
            return (SUN, SUN_GLOW)
    got = G.paint(ctx, p, n)
    swap = {G.BODY: BODY, G.BACK: BACK}
    return swap.get(got, got) if isinstance(got, str) else got
