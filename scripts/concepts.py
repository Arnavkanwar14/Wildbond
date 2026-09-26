"""Concept options side by side: python scripts/concepts.py cinderlet_a cinderlet_b cinderlet_c"""
import sys, json
from PIL import Image, ImageDraw
ids = sys.argv[1:]
d = 'C:/dev/Wildbond/review'
names = json.load(open('C:/dev/Wildbond/data/concepts.json', encoding='utf-8'))['species']
views = ['three', 'face', 'side']
cols = [[Image.open(f'{d}/{i}-concept-{v}.png').convert('RGB') for v in views] for i in ids]
w, h = cols[0][0].size
s = Image.new('RGB', (w * len(ids) + 10 * (len(ids) - 1), h * len(views) + 40), '#111')
dr = ImageDraw.Draw(s)
for c, (i, col) in enumerate(zip(ids, cols)):
    x = c * (w + 10)
    dr.text((x + 10, 12), f'{chr(65 + c)}. {names[i]["name"]}', fill='#e8c34e')
    for r, im in enumerate(col):
        s.paste(im, (x, 40 + r * h))
out = f'{d}/{ids[0].split("_")[0]}-concepts.png'
s.save(out)
print(out)
