# Monocrag (docs/designs/wild-evos.md): Pebblehorn grown into the full karkadann: "the build of a
# buffalo... a black, scaly skin... three yellow hooves on each foot... a single horn bent upward".
# A heavier stone body with dark plated scales, a great upswept horn of pale stone, and gold hooves.
# Same skeleton, shown 1.3x.
from mathutils import Vector as V, noise
import pebblehorn as B
import lowbody_common as L

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes, displace = B.graph, B.brushes, B.displace
HIDE, HIDE_DK, PLATE, HOOF = '#4a4440', '#2a2624', '#5a5650', '#e8b84a'


def blobs(ctx):
    e, chest = L.eyes_mid(ctx), L.bone(ctx, 'chest')
    out = [b for b in B.blobs(ctx) if b[0] != 'peakHorn']
    out += [('peakHorn', (0, e.y + 0.02, e.z + 0.2), (0.07, 0.3, (0.55, 0, 0))),
            ('hump', tuple(chest + V((0, 0.02, 0.16))), (0.17, 0.14, 0.1)),
            ('dewlap', (0, e.y + 0.1, e.z - 0.13), (0.08, 0.07, 0.06))]
    return out


def fronds(ctx):
    return []


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if p.z < 0.05:
        return HOOF
    got = B.paint(ctx, p, n)
    swap = {B.HIDE: HIDE, B.HIDE_DK: HIDE_DK, B.PLATE: PLATE}
    return swap.get(got, got)
