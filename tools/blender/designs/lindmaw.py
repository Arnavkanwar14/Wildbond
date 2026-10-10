# Lindmaw (docs/designs/wild-evos.md): in the Alpine tales a tatzelwurm may grow into a lindworm.
# Cragmaw grown long and terrible: a taller crest of magma-veined spikes, wing-like frills of rock
# at the shoulders, a horned brow, and more of its body split by glowing magma. Same skeleton, 1.3x.
from mathutils import Vector as V
import cragmaw as B
import lowbody_common as L

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes, paint = B.graph, B.brushes, B.paint


def blobs(ctx):
    e, chest = L.eyes_mid(ctx), L.bone(ctx, 'chest')
    out = [b if b[0] != 'peakSpike' else ('peakSpike', b[1], (b[2][0] * 1.2, b[2][1] * 1.5, b[2][2])) for b in B.blobs(ctx)]
    for s in (1, -1):
        out.append(('peakFrill', tuple(chest + V((0.12 * s, 0.02, 0.1))), (0.06, 0.24, (-0.6, -s * 0.9, 0))))
        out.append(('peakBrowHorn', (0.07 * s, e.y + 0.08, e.z + 0.07), (0.035, 0.16, (-1.0, -s * 0.4, 0))))
    return out


def fronds(ctx):
    return B.fronds(ctx)
