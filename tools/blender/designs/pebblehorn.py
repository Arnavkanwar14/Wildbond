# Pebblehorn (docs/designs/wild.md): after the karkadann, the one-horned beast of Persian tales,
# made small and made of stone. A stubby barrel body under overlapping stone shell plates, a big
# chibi head with a single rock horn on the brow, round stone-toed feet. Blender space: -Y forward.
from mathutils import Vector as V, noise
import lowbody_common as L

VOXEL = 0.006
SMOOTH = 24
HIDE, HIDE_DK, BELLY, PLATE, PLATE_DK, HORN, HORN_TIP, TOE = '#9a8468', '#6e5c46', '#d8c8a8', '#8e8a80', '#5e5a52', '#b8ab94', '#e8e0cc', '#e4d8bc'


def graph(ctx):
    return L.graph(ctx, 0.07, (0.075, 0.06), 0.065, [0.05])


def blobs(ctx):
    e = L.eyes_mid(ctx)
    hips, chest = L.bone(ctx, 'hips'), L.bone(ctx, 'chest')
    mid = (hips + chest) / 2
    out = [
        ('barrel', tuple(mid + V((0, 0, 0.02))), (0.2, 0.26, 0.17)),
        ('chestMass', tuple(chest + V((0, -0.04, 0.0))), (0.17, 0.15, 0.15)),
        # A big baby head: the game's eyes sit on its front.
        ('head', (0, e.y + 0.1, e.z - 0.02), (0.15, 0.14, 0.13)),
        ('snout', (0, e.y + 0.0, e.z - 0.08), (0.1, 0.08, 0.065)),
        # The single rock horn on the brow, leaning forward a little.
        ('peakHorn', (0, e.y + 0.07, e.z + 0.14), (0.05, 0.16, (0.35, 0, 0))),
        ('hornBase', (0, e.y + 0.08, e.z + 0.08), (0.06, 0.05, 0.04)),
        ('tailStub', tuple(L.bone(ctx, 'tail0') + V((0, 0.03, 0.03))), (0.05, 0.06, 0.045)),
    ]
    # Overlapping shell plates down the back: three rows of flattened stones.
    for k, y in enumerate((-0.14, -0.03, 0.08, 0.19)):
        z = mid.z + 0.15 - abs(y - mid.y) * 0.25
        out.append(('plate', (0, y, z), (0.15, 0.08, 0.05)))
        for s in (1, -1):
            out.append(('plate', (0.12 * s, y + 0.04, z - 0.05), (0.08, 0.07, 0.04)))
    out += L.feet(ctx, (0.065, 0.075, 0.04))
    return out


def brushes(ctx):
    out = []
    for s in (1, -1):
        ey = ctx['eyes'][s]
        out.append((ey + V((0.03 * s, 0.01, 0.05)), 0.05, 0.012))    # small brow
        out.append((ey + V((0.05 * s, 0.01, -0.05)), 0.05, 0.01))    # round cheek (a baby)
    return out


def displace(ctx, p, n):
    # Rough stone on the plates and the horn; smooth hide elsewhere.
    if p.z > 0.4 and n.z > 0.2 and -0.25 < p.y < 0.3:
        return noise.noise(p * 30) * 0.004
    return 0.0


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if p.z < 0.05:
        return TOE
    if p.z > e.z + 0.07 and p.y < e.y + 0.14 and abs(p.x) < 0.07:
        return HORN_TIP if p.z > e.z + 0.17 else HORN
    if p.z > 0.4 and n.z > 0.15 and -0.25 < p.y < 0.32:
        return PLATE if n.z > 0.55 or noise.noise(p * 12) > 0 else PLATE_DK
    if n.z < -0.35 or (p.y < e.y + 0.05 and p.z < e.z - 0.06):
        return BELLY
    return HIDE if n.z > -0.2 else HIDE_DK
