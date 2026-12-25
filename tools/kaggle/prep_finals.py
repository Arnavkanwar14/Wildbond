# Builds creatures/<id>/ for the finals from Arnav's Gemini view cells (gemini/cells/<id>_<view>.png), replacing their
# Era3D views, which gave twin heads and torn backs (2026-10-29). Only true front/side/back views are used: a 3/4
# "side" is dropped, the one side profile is mirrored for the other side, and a back that shows a face is dropped.
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/prep_finals.py
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

HERE = Path(__file__).resolve().parent
CELLS = HERE / "gemini" / "cells"
sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge")
from meshforge import core

# side: which way the head points in <id>_left90.png ("L" = image-left = Hunyuan's "left"), None = no true profile
FINALS = {"salamagnus": {"side": "R", "back": True}, "zaratusk": {"side": "L", "back": True},
          "lunavore": {"side": "L", "back": False}, "airadon": {"side": None, "back": True},
          "zenithowl": {"side": None, "back": True}}

for cid, o in FINALS.items():
    d = HERE / "creatures" / cid
    for old in d.glob("*.png"):
        old.unlink()
    views = {"front": core.cut_out(Image.open(CELLS / f"{cid}_front.png"))}
    if o["back"]:
        views["back"] = core.cut_out(Image.open(CELLS / f"{cid}_back.png"))
    if o["side"]:
        side = core.cut_out(Image.open(CELLS / f"{cid}_left90.png"))
        flip = ImageOps.mirror(side)
        views["left"], views["right"] = (side, flip) if o["side"] == "L" else (flip, side)
    for k, im in views.items():
        im.convert("RGBA").save(d / f"{k}.png")
    views["front"].convert("RGBA").save(d / "prepared.png")
    print(cid, sorted(views))

# fronts with a 10% grid over the alpha bounds, for picking heads (u, v, r) by eye
ids = list(FINALS)
sheet = Image.new("RGB", (len(ids) * 300, 300), "white")
draw = ImageDraw.Draw(sheet)
for i, cid in enumerate(ids):
    im = Image.open(HERE / "creatures" / cid / "prepared.png")
    im = im.crop(im.getchannel("A").getbbox())
    im.thumbnail((300, 300))
    sheet.paste(im, (i * 300, 0), im)
    w, h = im.size
    for f in range(1, 10):
        col = (255, 0, 0) if f == 5 else (255, 170, 170)
        draw.line([(i * 300 + f * w / 10, 0), (i * 300 + f * w / 10, h)], fill=col)
        draw.line([(i * 300, f * h / 10), (i * 300 + w, f * h / 10)], fill=col)
    draw.text((i * 300 + 4, 4), cid, fill="blue")
sheet.save(HERE / "gemini" / "finals_fronts_grid.png")
