"""Measures whether each final form reads as a new creature, not its mid form scaled up
(docs/FINALS-PLAN.md section 5). Reads review.mjs shots:

    .venv/Scripts/python scripts/finals-check.py now1023

For each pair it keys the creature out of the `mask` shot (review.mjs draws it flat magenta with
fog off; keying the black `sil` shot picked up distant trees and blue-coated villagers, and
diffing against the normal shot lost every dark-coated creature),
normalises both outlines to the same height, stands them on the same ground point and reports
how much they overlap (intersection over union), twice: the whole outline, and the body mass
with thin parts stripped off. Target: neither overlap above 60% against its mid form (and, for
the wolves, Vaelgrim). Writes review/finals-<tag>.png, the outlines
laid over each other: mid in blue, final in orange, shared in white.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

D = 'C:/dev/Wildbond/review'
TAG = sys.argv[1] if len(sys.argv) > 1 else 'now'
# The Hearth pairs are shown but not judged: from the side, any long horizontal body scaled to
# the same height overlaps any other about 45% - the lóng blockout scored the same against
# Embercoil (42-47%) as today's newt-shaped Salamagnus (44-49%). Judge the dragons by eye and by
# their own rules (hovering clear of the grass, raised head, the wave along the body).
EYE_ONLY = {'salamagnus', 'thermarch'}
PAIRS = [('embercoil', 'salamagnus'), ('scaldrin', 'thermarch'), ('boulderhide', 'airadon'),
         ('mosstusk', 'zaratusk'), ('galefang', 'zenithowl'), ('duskmaw', 'lunavore'),
         ('vaelgrim', 'zenithowl'), ('vaelgrim', 'lunavore')]
LIMIT = 0.60
H = 240


def mask(id_):
    im = np.asarray(Image.open(f'{D}/{id_}-{TAG}-mask.png').convert('RGB')).astype(np.int16)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    m = (r > 170) & (b > 170) & (g < 110)
    # Keep the biggest blob: grass swaying between the two shots leaves specks.
    return largest(m)


def largest(m):
    lab = np.zeros(m.shape, np.int32)
    best, best_n, n = 0, 0, 0
    for y, x in zip(*np.nonzero(m)):
        if lab[y, x]:
            continue
        n += 1
        stack, count = [(y, x)], 0
        lab[y, x] = n
        while stack:
            cy, cx = stack.pop()
            count += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < m.shape[0] and 0 <= nx < m.shape[1] and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n
                    stack.append((ny, nx))
        if count > best_n:
            best, best_n = n, count
    return lab == best


def normalise(m):
    """Crop to the outline, scale to height H, and stand it bottom-centre on a fixed canvas."""
    ys, xs = np.nonzero(m)
    crop = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape
    nw = max(1, round(w * H / h))
    im = Image.fromarray((crop * 255).astype(np.uint8)).resize((nw, H), Image.NEAREST)
    canvas = np.zeros((H, H * 4), bool)
    x0 = canvas.shape[1] // 2 - nw // 2
    canvas[:, max(0, x0):max(0, x0) + nw] = np.asarray(im)[:, :min(nw, canvas.shape[1] - max(0, x0))] > 127
    return canvas, w / h


def core(m):
    """The body mass alone: thin parts (spikes, tails, whiskers, ribbons, wing blades) removed
    by an opening about a tenth of the height wide. Whole-outline overlap let a reskin pass -
    a longer tail or a set of wing blades changed the box enough to dilute the shared body."""
    k = 2 * round(H * 0.05) + 1
    im = Image.fromarray((m * 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))) > 127


def iou(a, b):
    """Best overlap over a horizontal slide: standing both on their box centres let a long tail
    or a wing pull the final's body off its mid form's, and a plain reskin scored 54%."""
    best = 0.0
    for dx in range(-H, H + 1, 4):
        sb = np.roll(b, dx, axis=1)
        best = max(best, (a & sb).sum() / max(1, (a | sb).sum()))
    return best


rows, tiles = [], []
for a, b in PAIRS:
    try:
        ma, ra = normalise(mask(a))
        mb, rb = normalise(mask(b))
    except FileNotFoundError as e:
        rows.append(f'{a:12s} -> {b:12s}  missing shot: {e.filename.split("/")[-1]}')
        continue
    whole = iou(ma, mb)
    body = iou(core(ma), core(mb))
    ok = 'eye ' if b in EYE_ONLY else ('ok  ' if max(whole, body) <= LIMIT else 'FAIL')
    rows.append(f'{a:12s} -> {b:12s}  outline {whole:4.0%}  body {body:4.0%}  {ok}  aspect {ra:.2f} -> {rb:.2f}')
    iou_ = body
    img = np.zeros(ma.shape + (3,), np.uint8)
    img[ma & ~mb] = (70, 130, 230)
    img[mb & ~ma] = (240, 150, 50)
    img[ma & mb] = (235, 235, 235)
    ys, xs = np.nonzero(ma | mb)
    tiles.append((f'{a} -> {b}  outline {whole:.0%}  body {body:.0%}', Image.fromarray(img[:, xs.min():xs.max() + 1])))

print(f'Final forms vs what they must not look like (limit {LIMIT:.0%} overlap), tag {TAG}')
print('\n'.join('  ' + r for r in rows))
if tiles:
    w = max(t[1].width for t in tiles) + 20
    sheet = Image.new('RGB', (w * 2, (H + 30) * ((len(tiles) + 1) // 2)), '#111')
    dr = ImageDraw.Draw(sheet)
    for i, (label, t) in enumerate(tiles):
        x, y = (i % 2) * w + 10, (i // 2) * (H + 30)
        dr.text((x, y + 6), label, fill='#e8c34e')
        sheet.paste(t, (x, y + 28))
    sheet.save(f'{D}/finals-{TAG}.png')
    print(f'  sheet: review/finals-{TAG}.png')
