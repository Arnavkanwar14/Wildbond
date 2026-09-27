# Hollowmoth (docs/designs/wild.md): after Psyche, the soul that the Greeks pictured as a moth.
# A dusk-dark, hooded body with a pale bone mask for a face, a hollow in its chest where a violet
# soul-light glows, and a tapering abdomen ringed with faint glowing bands. Only the body is
# authored; the game's own torn wings and antennae stay. Moth skeleton: body ~1.25 m up, head
# forward (-Y), abd0/abd1 back. Blender space: -Y forward, +Z up.
import math
from mathutils import Vector as V, noise

VOXEL = 0.005
SMOOTH = 20
DUSK, DUSK_DK, HOOD, MASK, MASK_SH = '#2a2140', '#150f22', '#3a2d58', '#e8e0ee', '#b8aecb'
SOUL, SOUL_GLOW, BAND, BAND_GLOW = '#d8c8ff', '#9f7cf0', '#8a6ad0', '#6a4ab8'
HEAD = V((0, -0.14, 1.282))
HOLLOW = V((0, -0.085, 1.26))


def graph(ctx):
    P = {'h': ((0, -0.14, 1.28), 0.04), 't': ((0, -0.03, 1.27), 0.045), 'a0': ((0, 0.09, 1.245), 0.045),
         'a1': ((0, 0.21, 1.225), 0.04), 'a2': ((0, 0.32, 1.205), 0.015)}
    return {'points': P, 'edges': [('h', 't'), ('t', 'a0'), ('a0', 'a1'), ('a1', 'a2')]}


def blobs(ctx):
    return [
        ('head', tuple(HEAD), (0.08, 0.075, 0.075)),
        # The hood: a fluffy cowl over the back of the head, framing the mask.
        ('hood', (0, -0.1, 1.3), (0.1, 0.07, 0.085)),
        ('thorax', (0, -0.02, 1.27), (0.09, 0.09, 0.085)),
        # The abdomen: long, tapering, a little plump.
        ('abd', (0, 0.15, 1.235), (0.07, 0.16, 0.068)),
        ('abdTip', (0, 0.29, 1.212), (0.035, 0.06, 0.035)),
    ]


def brushes(ctx):
    # The hollow: a round cavity in the front of the chest, below the mask.
    return [(HOLLOW + V((0, -0.02, -0.02)), 0.045, -0.03)]


def fronds(ctx):
    # A wisp of soul-light rising out of the hollow and curling back.
    return [{'pts': [tuple(HOLLOW + V((0, -0.01, -0.02))), tuple(HOLLOW + V((0.01, -0.05, 0.0))), tuple(HOLLOW + V((0.0, -0.07, 0.03))), tuple(HOLLOW + V((-0.01, -0.06, 0.055)))],
             'radii': [0.012, 0.014, 0.009, 0.002], 'root': SOUL, 'tip': '#ffffff', 'glow': 1.0}]


def paint(ctx, p, n):
    # The soul-light at the bottom of the hollow.
    if (p - (HOLLOW + V((0, 0.005, -0.02)))).length < 0.03:
        return (SOUL, SOUL_GLOW)
    # The mask: the front of the face, pale bone, shaded at its rim.
    if p.y < HEAD.y - 0.02 and n.y < -0.35 and abs(p.z - HEAD.z) < 0.07:
        return MASK if n.y < -0.6 else MASK_SH
    # Faint glowing bands round the abdomen.
    if p.y > 0.06 and abs(math.sin((p.y - 0.06) * 42)) < 0.12:
        return (BAND, BAND_GLOW)
    if p.y < -0.04 and p.z > HEAD.z and n.z > 0.2:
        return HOOD
    return DUSK if n.z > -0.3 else DUSK_DK
