"""Stitches Blender review renders: python tools/blender/sheet.py zephling blender2"""
import sys
from PIL import Image, ImageDraw
id_, tag = sys.argv[1], sys.argv[2]
d = 'C:/dev/Wildbond/review'
ims = [Image.open(f'{d}/{id_}-blender-{v}.png').convert('RGB') for v in ['face', 'three', 'side', 'back']]
w, h = ims[0].size
s = Image.new('RGB', (w * 2, h * 2 + 28), '#111')
ImageDraw.Draw(s).text((10, 8), f'{id_} - {tag} (face | three-quarter / side | back)', fill='#e8c34e')
for i, im in enumerate(ims):
    s.paste(im, ((i % 2) * w, 28 + (i // 2) * h))
s.save(f'{d}/{id_}-{tag}-sheet.png')
print(f'{d}/{id_}-{tag}-sheet.png')
