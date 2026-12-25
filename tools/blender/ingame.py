"""A final form as the player sees it, one sheet: following in the village, battle send-out,
three-quarter review shot, and side by side with its mid form.
    python tools/blender/ingame.py salamagnus embercoil
Reads review/<id>-final-{follow,battle}.png (scripts/checks/final-shots.mjs), <id>-final-three/side
and <mid>-pilot-side or <mid>-now1023-side (scripts/checks/review.mjs)."""
import os, sys
from PIL import Image, ImageDraw
id_, mid = sys.argv[1], sys.argv[2]
d = 'C:/dev/Wildbond/review/'
def first(*names):
    return next(d + n for n in names if os.path.exists(d + n))
w = 800
follow = Image.open(d + f'{id_}-final-follow.png').convert('RGB')
h = int(follow.height * w / follow.width)
pair = Image.new('RGB', (w, h), '#111')
pair.paste(Image.open(first(f'{mid}-pilot-side.png', f'{mid}-now1023-side.png')).convert('RGB').resize((w // 2, h)), (0, 0))
pair.paste(Image.open(d + f'{id_}-final-side.png').convert('RGB').resize((w // 2, h)), (w // 2, 0))
tiles = [('following in the village', follow), ('battle send-out', Image.open(d + f'{id_}-final-battle.png').convert('RGB')),
         ('three-quarter', Image.open(d + f'{id_}-final-three.png').convert('RGB')), (f'side: {mid} (left) -> {id_} (right)', pair)]
S = Image.new('RGB', (w * 2, (h + 26) * 2), '#111')
dr = ImageDraw.Draw(S)
for i, (label, im) in enumerate(tiles):
    x, y = (i % 2) * w, (i // 2) * (h + 26)
    dr.text((x + 8, y + 6), f'{id_}: {label}', fill='#e8c34e')
    S.paste(im.resize((w, h)), (x, y + 26))
S.save(d + f'{id_}-ingame.png')
print(d + f'{id_}-ingame.png')
