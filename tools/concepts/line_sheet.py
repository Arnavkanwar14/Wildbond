# One pick sheet per line board: every image with a big label (row letter + seed) and the creature's name beside
# each row, so Arnav can answer "galeclock C37" straight from the picture. Reads the job's "rows" (creature id
# per subject row) and the cleaned images in concepts/<job>/. Writes concepts/picks/<job>.png.
#   <mesh-forge>\.venv\Scripts\python.exe tools/concepts/line_sheet.py thistlewisp_line vaelgrim_t2i ...
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
T, SIDE, HEAD = 400, 190, 70


def font(s):
    try:
        return ImageFont.truetype("arialbd.ttf", s)
    except OSError:
        return ImageFont.load_default()


for name in sys.argv[1:]:
    job = json.loads((ROOT / "tools/concepts" / f"{name}.json").read_text(encoding="utf-8"))
    rows, seeds = job["rows"], job["seeds"]
    img = Image.new("RGB", (SIDE + T * len(seeds), HEAD + T * len(rows)), (250, 248, 244))
    d = ImageDraw.Draw(img)
    title = " -> ".join(dict.fromkeys(r.capitalize() for r in rows))
    d.text((16, 16), f"{title}   (board {name})", font=font(30), fill=(30, 30, 30))
    for r, cid in enumerate(rows):
        y = HEAD + r * T
        d.text((14, y + T // 2 - 30), cid.capitalize(), font=font(26), fill=(30, 30, 30))
        d.text((14, y + T // 2 + 6), f"row {'ABCDEFG'[r]}", font=font(20), fill=(120, 120, 120))
        for c, seed in enumerate(seeds):
            tag = f"{'ABCDEFG'[r]}{seed}"
            p = ROOT / "concepts" / name / f"{tag}.png"
            x = SIDE + c * T
            if p.exists():
                img.paste(Image.open(p).convert("RGB").resize((T - 8, T - 8), Image.LANCZOS), (x + 4, y + 4))
            d.rectangle([x + 4, y + 4, x + T - 5, y + T - 5], outline=(215, 210, 200), width=2)
            d.rectangle([x + 10, y + 10, x + 92, y + 48], fill=(30, 30, 30))
            d.text((x + 51, y + 29), tag, font=font(28), fill=(255, 255, 255), anchor="mm")
    out = ROOT / "concepts" / "picks" / f"{name}.png"
    out.parent.mkdir(exist_ok=True)
    img.save(out)
    print(out)
