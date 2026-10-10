# Obakandle (docs/designs/wild-evos.md): Emberfly's lantern has become a chochin-obake, the old
# paper lantern that comes alive: bigger, split by a wide grinning tear down each side with the
# candle flame lolling out like a tongue, one big painted eye above the grin. The moth head and
# fluffy collar stay; the game's wings still flap. Same skeleton, shown 1.3x.
import math
from mathutils import Vector as V
import emberfly as B

VOXEL, SMOOTH = B.VOXEL, B.SMOOTH
graph, brushes, displace = B.graph, B.brushes, B.displace
LAN = V((0, 0.16, 1.03))


def blobs(ctx):
    out = [b for b in B.blobs(ctx) if b[0] not in ('lantern', 'lanternMid', 'capBack')]
    out += [('lantern', tuple(LAN), (0.09, 0.12, 0.09)), ('lanternMid', tuple(LAN), (0.095, 0.085, 0.095)),
            ('capBack', (0, 0.285, 1.02), (0.055, 0.025, 0.055))]
    return out


def fronds(ctx):
    g = LAN + V((0.093, 0.0, -0.01))
    tongue = [tuple(g), tuple(g + V((0.03, 0.0, -0.015))), tuple(g + V((0.05, 0.01, -0.05))), tuple(g + V((0.045, 0.02, -0.08)))]
    return [{'pts': tongue, 'radii': [0.02, 0.026, 0.02, 0.004], 'root': '#ff6a2a', 'tip': '#ffe07a', 'glow': 1.0},
            {'pts': [(0, 0.3, 1.015), (0, 0.325, 0.99), (0, 0.34, 0.965), (0, 0.35, 0.94)], 'radii': [0.012, 0.018, 0.013, 0.002],
             'root': B.PAPER, 'tip': B.COLLAR_TIP, 'glow': 1.0}]


def paint(ctx, p, n):
    if 0.058 < p.y <= 0.27:
        for s in (1, -1):
            if p.x * s > 0.05:
                dy, dz = p.y - LAN.y, p.z - (LAN.z - 0.005)
                if abs(dz + 0.03 * math.cos(dy * 14)) < 0.012 and abs(dy) < 0.075:
                    return ('#2a0806', '#ff4a10')               # the grinning tear, fire behind it
                r2 = (dy + 0.02) ** 2 + (dz - 0.04) ** 2
                if r2 < 0.022 ** 2:
                    return '#fff4e0' if r2 > 0.01 ** 2 else '#1a0806'   # one big painted eye
        if abs(math.sin((p.y - 0.06) * 32)) < 0.06:
            return B.RIB
        return (B.PAPER, B.PAPER_GLOW)
    if p.y > 0.27:
        return B.CAP
    return B.paint(ctx, p, n)
