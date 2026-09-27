# Shared body for the small wild lowbody species (Pebblehorn, Rillfin, Mirebloom, Bramblehog,
# Cragmaw): the skin graph is read from the species' own exported bones, so one helper fits every
# size. A thin spine (hips -> chest), tail bones if any, and four legs down to the ground; masses,
# heads and signature parts are ellipsoids added by each design. Blender space: -Y forward, +Z up.
from mathutils import Vector as V


def bone(ctx, name):
    try:
        return V(ctx['bone'](name))
    except KeyError:
        return None


def eyes_mid(ctx):
    return (ctx['eyes'][1] + ctx['eyes'][-1]) / 2


def graph(ctx, spine_r, leg_r, foot_r, tail_r=None):
    """spine_r: radius along the spine; leg_r: (upper, lower); foot_r: foot radius; tail_r: radii
    for tail0, tail1, ... (as many as the skeleton has)."""
    P, E = {}, []
    P['hips'] = (tuple(bone(ctx, 'hips')), spine_r)
    P['chest'] = (tuple(bone(ctx, 'chest')), spine_r)
    E.append(('hips', 'chest'))
    prev = 'hips'
    for i, r in enumerate(tail_r or []):
        b = bone(ctx, f'tail{i}')
        if b is None:
            break
        P[f't{i}'] = (tuple(b), r)
        E.append((prev, f't{i}'))
        prev = f't{i}'
    for f, root in (('f', 'chest'), ('b', 'hips')):
        for side in ('L', 'R'):
            up, lo, ft = bone(ctx, f'{f}up{side}'), bone(ctx, f'{f}lo{side}'), bone(ctx, f'{f}ft{side}')
            ground = V((ft.x, ft.y - 0.015, max(0.025, foot_r * 0.6)))
            P[f'{f}u{side}'] = (tuple(up), leg_r[0])
            P[f'{f}l{side}'] = (tuple(lo), leg_r[1])
            P[f'{f}g{side}'] = (tuple(ground), foot_r)
            E += [(root, f'{f}u{side}'), (f'{f}u{side}', f'{f}l{side}'), (f'{f}l{side}', f'{f}g{side}')]
    return {'points': P, 'edges': E}


def feet(ctx, size):
    """A round foot blob on the ground under every leg, (rx, ry, rz) = size."""
    out = []
    for f in ('f', 'b'):
        for side in ('L', 'R'):
            ft = bone(ctx, f'{f}ft{side}')
            out.append(('foot', (ft.x, ft.y - size[1] * 0.3, size[2]), size))
    return out


def is_foot(ctx, p, h):
    return p.z < h
