"""Old vs new, view by view: python scripts/compare.py zephling pass7 model3"""
import sys
from PIL import Image, ImageDraw
id_, a, b = sys.argv[1:4]
d = 'C:/dev/Wildbond/review'
views = ['face', 'three', 'side']
rows = [(Image.open(f'{d}/{id_}-{a}-{v}.png').convert('RGB'), Image.open(f'{d}/{id_}-{b}-{v}.png').convert('RGB')) for v in views]
w, h = rows[0][0].size
s = Image.new('RGB', (w * 2 + 12, h * len(rows) + 40), '#111')
dr = ImageDraw.Draw(s)
dr.text((10, 12), f'OLD ({a})', fill='#e8c34e')
dr.text((w + 22, 12), f'NEW ({b})', fill='#e8c34e')
for i, (l, r) in enumerate(rows):
    s.paste(l, (0, 40 + i * h))
    s.paste(r, (w + 12, 40 + i * h))
s.save(f'{d}/{id_}-{a}-vs-{b}.png')
print(f'{d}/{id_}-{a}-vs-{b}.png')
