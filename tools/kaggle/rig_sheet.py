# Rig review sheet from forge_bind.py's renders: 4 poses + weight map (side and top) and a bone colour legend.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/rig_sheet.py review/<id>_bind.png
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

base = Path(sys.argv[1])
W = 500
tags = [("0", "rest"), ("1", "stride (legs)"), ("2", "head turn + jaw open"), ("3", "tail swing"), ("w", "weight map")]
leg = json.loads(base.with_name(base.stem + "_legend.json").read_text())
s = Image.new("RGB", (W * 5 + 220, W * 2), (40, 40, 40))
d = ImageDraw.Draw(s)
for i, (t, lab) in enumerate(tags):
    for j, v in enumerate(("side", "top")):
        s.paste(Image.open(base.with_name(f"{base.stem}_{t}_{v}.png")).resize((W, W)), (i * W, j * W))
        d.text((i * W + 8, j * W + 8), f"{lab} / {v}", fill=(255, 255, 0))
for k, (n, e) in enumerate(sorted(leg.items(), key=lambda x: -x[1]["verts"])):
    c = tuple(int(255 * min(1, x ** (1 / 2.2))) for x in e["rgb"])
    d.rectangle([W * 5 + 10, 10 + k * 22, W * 5 + 30, 28 + k * 22], fill=c)
    d.text((W * 5 + 36, 12 + k * 22), f"{n} {e['verts']}", fill=(255, 255, 255))
s.save(base)
