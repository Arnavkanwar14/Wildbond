"""Blender clay renders side by side, one column per design, for picking between concepts:
    python tools/blender/compare.py lunavore lunavore_a lunavore_b lunavore_c
Rows are the three-quarter, side and face views; writes review/<first>-compare.png."""
import sys
from PIL import Image, ImageDraw
ids = sys.argv[1:]
d = 'C:/dev/Wildbond/review'
views = ['three', 'side', 'face']
cols = [[Image.open(f'{d}/{i}-blender-{v}.png').convert('RGB') for v in views] for i in ids]
w, h = cols[0][0].size
w2, h2 = w // 2, h // 2
s = Image.new('RGB', (w2 * len(ids) + 8 * (len(ids) - 1), h2 * len(views) + 30), '#111')
dr = ImageDraw.Draw(s)
for c, (i, col) in enumerate(zip(ids, cols)):
    x = c * (w2 + 8)
    dr.text((x + 8, 9), ('today: ' if c == 0 else f'{chr(64 + c)}: ') + i, fill='#e8c34e')
    for r, im in enumerate(col):
        s.paste(im.resize((w2, h2)), (x, 30 + r * h2))
out = f'{d}/{ids[0]}-compare.png'
s.save(out)
print(out)
