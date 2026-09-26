"""Stitches review shots into one labelled sheet: python scripts/sheet.py zephling before"""
import sys
from PIL import Image, ImageDraw
id_, tag = sys.argv[1], sys.argv[2]
d = 'C:/dev/Wildbond/review'
views = ['face', 'three', 'side', 'sil']
ims = [Image.open(f'{d}/{id_}-{tag}-{v}.png').convert('RGB') for v in views]
w, h = ims[0].size
sheet = Image.new('RGB', (w * 2, h * 2 + 28), '#111')
draw = ImageDraw.Draw(sheet)
draw.text((10, 8), f'{id_} - {tag}   (face | three-quarter / side | silhouette)', fill='#e8c34e')
for i, im in enumerate(ims):
    sheet.paste(im, ((i % 2) * w, 28 + (i // 2) * h))
sheet.save(f'{d}/{id_}-{tag}-sheet.png')
print(f'{d}/{id_}-{tag}-sheet.png')
