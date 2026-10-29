# Renders concepts/status-tree.png: every starter line (starter -> two branch mid forms -> finals) with the
# approved concept, the one in progress, or a blank. Update N when Arnav picks (docs/ART-PICKS.md).
#   .venv/Scripts/python.exe tools/concepts/status_tree.py
from PIL import Image, ImageDraw, ImageFont

C = "concepts/"
N = {   # id: (name, image or None, status, note)   status: done | wip | todo
    "cinderlet": ("Cinderlet", "assets/concepts/cinderlet.png", "done", "starter"),
    "embercoil": ("Embercoil", "assets/concepts/embercoil.png", "done", "fire branch"),
    "scaldrin": ("Scaldrin", "assets/concepts/scaldrin.png", "done", "rain branch"),
    "salamagnus": ("Salamagnus", "assets/concepts/salamagnus.png", "done", "final"),
    "thermarch": ("Thermarch", "assets/concepts/thermarch.png", "done", "final"),
    "tuskit": ("Tuskit", "assets/concepts/tuskit.png", "done", "starter"),
    "boulderhide": ("Boulderhide", "assets/concepts/boulderhide.png", "done", "never-faint branch"),
    "mosstusk": ("Mosstusk", "assets/concepts/mosstusk.png", "done", "Mossglen branch"),
    "airadon": ("Airadon", "assets/concepts/airadon.png", "done", "final"),
    "zaratusk": ("Zaratusk", "assets/concepts/zaratusk.png", "done", "final"),
    "zephling": ("Zephling", "assets/concepts/zephling.png", "done", "starter"),
    "galefang": ("Galefang", "assets/concepts/galefang.png", "done", "wind branch"),
    "duskmaw": ("Duskmaw", "assets/concepts/duskmaw.png", "done", "night branch"),
    "zenithowl": ("Zenithowl", "assets/concepts/zenithowl.png", "done", "final"),
    "lunavore": ("Lunavore", "assets/concepts/lunavore.png", "done", "final"),
}
LINES = [("Hearth line", "cinderlet", [("embercoil", "salamagnus"), ("scaldrin", "thermarch")]),
         ("Tusk line", "tuskit", [("boulderhide", "airadon"), ("mosstusk", "zaratusk")]),
         ("Chain line", "zephling", [("galefang", "zenithowl"), ("duskmaw", "lunavore")])]
T, X = 220, [40, 340, 640]
COL = {"done": (46, 160, 90), "wip": (230, 150, 30), "todo": (170, 170, 170)}
TXT = {"done": "DECIDED", "wip": "IN PROGRESS", "todo": "NOT STARTED"}


def font(s):
    for f in ("arialbd.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(f, s)
        except OSError:
            pass
    return ImageFont.load_default()


F, Fs = font(20), font(14)
rowh = T + 60
img = Image.new("RGB", (X[2] + T + 40, 110 + len(LINES) * (2 * rowh + 70)), (250, 248, 244))
d = ImageDraw.Draw(img)
d.text((40, 20), "Wildbond starter lines - concept status", font=font(28), fill=(30, 30, 30))
lx = 40
for k in ("done", "wip", "todo"):
    d.rectangle([lx, 64, lx + 16, 80], fill=COL[k])
    d.text((lx + 22, 63), TXT[k], font=Fs, fill=(60, 60, 60))
    lx += 150


def tile(x, y, key):
    name, path, st, sub = N[key]
    d.rounded_rectangle([x - 4, y - 4, x + T + 4, y + T + 4], 14, outline=COL[st], width=6, fill=(255, 255, 255))
    if path:
        img.paste(Image.open(path).convert("RGB").resize((T, T), Image.LANCZOS), (x, y))
    else:
        d.text((x + T / 2, y + T / 2), "?", font=font(70), fill=(205, 205, 205), anchor="mm")
    d.text((x, y + T + 10), name, font=F, fill=(25, 25, 25))
    d.text((x, y + T + 34), f"{TXT[st]} - {sub}", font=Fs, fill=COL[st] if st != "todo" else (120, 120, 120))


y = 110
for title, start, branches in LINES:
    d.text((40, y), title, font=F, fill=(90, 60, 40))
    y += 32
    ys = [y, y + rowh]
    sy = (ys[0] + ys[1]) // 2
    tile(X[0], sy, start)
    for (mid, fin), by in zip(branches, ys):
        d.line([X[0] + T + 8, sy + T // 2, X[1] - 8, by + T // 2], fill=(150, 130, 110), width=4)
        d.line([X[1] + T + 8, by + T // 2, X[2] - 8, by + T // 2], fill=(150, 130, 110), width=4)
        tile(X[1], by, mid)
        tile(X[2], by, fin)
    y += 2 * rowh + 38
img.save("concepts/status-tree.png")
