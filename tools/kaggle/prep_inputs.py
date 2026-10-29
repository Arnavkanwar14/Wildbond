# Builds tools/kaggle/creatures/<id>/ for forge_creature.py: RGBA front/left/back(/right) views for Hunyuan3D-2mv and
# prepared.png (the front: Paint 2.1's reference, and face detail maps the mesh onto it). Cut-outs happen here, on the
# laptop, so Kaggle and the laptop build from identical pixels (Arnav, 2026-10-29: "same quality on kaggle").
#   mesh-forge/.venv/Scripts/python.exe tools/kaggle/prep_inputs.py
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
C = ROOT / "assets" / "concepts"
OUT = Path(__file__).resolve().parent / "creatures"
sys.path.insert(0, "C:/Users/Arnav/Projects/mesh-forge")
from meshforge import core

# Era3D turnarounds (from finish_picks.py): the pick is view 0, so it is the front, as in forge.py
ERA3D = "salamagnus thermarch mosstusk airadon zaratusk galefang duskmaw zenithowl lunavore".split()
# front/side/back sheets: the side view faces image-left, which is Hunyuan's "left" (forge.py, azimuth 90)
SHEETS = "cinderlet embercoil scaldrin tuskit boulderhide zephling".split()

# head picked by eye on each front cut-out (2026-10-29; P3-SAM's guess hit Salamagnus's chest and all of Airadon):
# u, v = centre as a fraction of the alpha bounds (u right, v down), r = radius as a fraction of their width.
# forge_creature.py turns it into face/head.json for face detail, the game mesh and the rig
HEADS = {"salamagnus": (.89, .45, .09), "thermarch": (.15, .61, .09), "mosstusk": (.75, .42, .18),
         "airadon": (.32, .27, .13), "zaratusk": (.17, .80, .14), "galefang": (.80, .27, .16), "duskmaw": (.81, .29, .15),
         "zenithowl": (.27, .27, .12), "lunavore": (.10, .22, .10), "cinderlet": (.50, .38, .35),
         "embercoil": (.50, .22, .20), "scaldrin": (.51, .64, .20), "tuskit": (.50, .33, .30),
         "boulderhide": (.50, .42, .25), "zephling": (.50, .38, .38)}

# built from the concept alone (Hunyuan 2.1, prepared.png only, no view files): Era3D's views gave the finals twin heads
# and torn backs and Duskmaw a beak snout (2026-10-29); MV-Adapter was rejected 2026-10-25; Arnav ruled out Gemini views
CONCEPT_ONLY = "salamagnus thermarch airadon zaratusk zenithowl lunavore duskmaw".split()

for cid in ERA3D + SHEETS:
    d = OUT / cid
    d.mkdir(parents=True, exist_ok=True)
    if cid in CONCEPT_ONLY:
        for k in ("front", "left", "back", "right"):
            (d / f"{k}.png").unlink(missing_ok=True)
        views = {"front": Image.open(C / f"{cid}_rgba.png")}
    elif cid in ERA3D:
        v = C / "views" / cid
        views = {"front": Image.open(C / f"{cid}_rgba.png"), "left": Image.open(v / "view_90_rgba.png"),
                 "back": Image.open(v / "view_180_rgba.png"), "right": Image.open(v / "view_270_rgba.png")}
    else:
        views = {k: core.cut_out(Image.open(C / "views" / f"{cid}_{s}.png"))
                 for k, s in (("front", "front"), ("left", "side"), ("back", "back"))}
    for k, im in views.items():
        if cid not in CONCEPT_ONLY:
            im.convert("RGBA").save(d / f"{k}.png")
    views["front"].convert("RGBA").save(d / "prepared.png")
    u, v, r = HEADS[cid]
    (d / "head_pick.json").write_text(json.dumps({"u": u, "v": v, "r": r}))
    print(cid, sorted(views))

# contact sheet to check every side view really faces image-left
ids = ERA3D + SHEETS
sheet = Image.new("RGB", (4 * 200, len(ids) * 200), "white")
draw = ImageDraw.Draw(sheet)
for r, cid in enumerate(ids):
    for c, k in enumerate(("front", "left", "back", "right")):
        p = OUT / cid / f"{k}.png"
        if p.exists():
            im = Image.open(p).convert("RGBA")
            im.thumbnail((200, 200))
            sheet.paste(im, (c * 200, r * 200), im)
    draw.text((4, r * 200 + 4), cid, fill="black")
sheet.save(OUT.parent / "creatures_check.png")
