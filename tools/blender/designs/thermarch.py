# Thermarch, the Dragon King (docs/designs/finals.md): Scaldrin's final form, after Longwang, the
# dragon kings of the waters who command rain. A long lóng body in jade-teal carp scales with a
# pale scute belly, pearl-white antlers, trailing steam whiskers, a mane and dorsal ridge of steam
# (Cinderlet's gills and coals turned to steam), a steam tuft on the tail, and the pearl of the
# waters under its jaw, still warm with the hearth fire inside. Built on dragon_common.
from mathutils import Vector as V
import dragon_common as D
import lowbody_common as L

VOXEL = 0.011
SMOOTH = 30
TEAL, TEAL_DK, SCALE, PALE, PALE_DK, TOE, CLAW = '#1f7a82', '#12505a', '#176068', '#e6f2ea', '#b8d8cc', '#eef6f2', '#1a2a2e'
STEAM_ROOT, STEAM_TIP, ANTLER, ANTLER_TIP, PEARL, PEARL_GLOW = '#cfe8ec', '#ffffff', '#e8e0cc', '#bff6ff', '#f4fbff', '#ff9b45'
graph, blobs, brushes = D.graph, D.blobs, D.brushes


def fronds(ctx):
    return (D.antlers(ctx, ANTLER, ANTLER_TIP, 0.4) + D.whiskers(ctx, STEAM_ROOT, STEAM_TIP, 0.3)
            + D.mane(ctx, STEAM_ROOT, STEAM_TIP, 0.3, up=0.9) + D.tail_tuft(ctx, STEAM_ROOT, STEAM_TIP, 0.3))


def paint(ctx, p, n):
    e = L.eyes_mid(ctx)
    if D.is_pearl(ctx, p):
        return (PEARL, PEARL_GLOW)
    if p.z < 0.045:
        return CLAW if p.y < -0.5 or 0.3 < p.y < 0.45 else TOE
    if D.belly(ctx, p, n):
        return PALE_DK if int(p.y * 18) % 2 else PALE
    if p.y < e.y - 0.15:
        return TEAL
    if n.z > -0.2 and D.scale_mark(p, n):
        return SCALE
    return TEAL if n.z > -0.1 else TEAL_DK
