# Salamagnus, the Torch Dragon (docs/designs/finals.md): Embercoil's final form, after Zhulong,
# the red torch dragon of Chinese myth whose eyes open day and whose breath is flame. A long lóng
# body in crimson carp scales with a gold scute belly, ember-tipped stag antlers, flame whiskers,
# a mane and dorsal ridge of fire (Cinderlet's gills and coals grown up), a flame tuft on the tail
# (its tail light), and a molten pearl under the jaw. Built on dragon_common. Blender space.
from mathutils import Vector as V
import dragon_common as D
import lowbody_common as L

VOXEL = 0.011
SMOOTH = 30
RED, RED_DK, SCALE, GOLD, GOLD_DK, TOE, CLAW = '#b8281a', '#7a140c', '#8e1c10', '#f2b24a', '#c47a22', '#f4d0a0', '#2a1410'
FLAME_ROOT, FLAME_TIP, ANTLER, ANTLER_TIP, PEARL, PEARL_GLOW = '#c2260e', '#ffe07a', '#3a1a12', '#ffb03a', '#ffe8a0', '#ffa21a'
graph, blobs, brushes = D.graph, D.blobs, D.brushes


def fronds(ctx):
    return (D.antlers(ctx, ANTLER, ANTLER_TIP, 0.8) + D.whiskers(ctx, FLAME_ROOT, FLAME_TIP, 1.0)
            + D.mane(ctx, FLAME_ROOT, FLAME_TIP, 1.0) + D.tail_tuft(ctx, FLAME_ROOT, FLAME_TIP, 1.0))


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if D.is_pearl(ctx, p):
        return (PEARL, PEARL_GLOW)
    if p.z < 0.045:
        return CLAW if p.y < -0.5 or 0.3 < p.y < 0.45 else TOE
    if D.belly(ctx, p, n):
        return GOLD_DK if int(p.y * 18) % 2 else GOLD      # scute bands
    if p.y < e.y - 0.15:
        return RED                                        # the nose, clean
    if n.z > -0.2 and D.scale_mark(p, n):
        return SCALE
    return RED if n.z > -0.1 else RED_DK
