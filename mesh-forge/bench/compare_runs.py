"""Quality gate for speed changes: two bench/benchmark.py output dirs side by side.

  .venv/Scripts/python.exe bench/compare_runs.py <base_dir> <new_dir> [out.png]
Per image: a PNG with base above new (mesh clay = pure geometry, game.glb textured; 4 views each, from
bench/blender_review.py) and a table of the numbers (minutes, per-stage seconds from the timestamped log, peak
VRAM / commit, pieces, tris, joints). A speed change passes when the renders match and nothing but time and memory
moved. Writes out.png (default <new_dir>/compare.png)."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

STAGES = [("preparing image", "cut_out"), ("generating views", "views"), ("loading tencent/Hunyuan3D", "shape"),
          ("building shape", "shape"), ("painting", "texture"), ("face detail", "face"), ("making game asset", "game"),
          ("auto-rigging", "rig"), ("rendering preview", "preview")]

ORDER = list(dict.fromkeys(s for _, s in STAGES))


def stage_seconds(log: Path) -> dict:
    """Seconds per stage: each stage message starts a stage that runs until the next one (or the last line)."""
    marks, last = [], 0.0
    for line in log.read_text(encoding="utf-8", errors="replace").splitlines():
        t, _, msg = line.strip().partition(" ")
        try:
            last = float(t)
        except ValueError:
            continue
        name = next((s for p, s in STAGES if msg.startswith(p)), None)
        # stages only move forward: the face pass paints again, and that belongs to "face", not "texture"
        if name and (not marks or ORDER.index(name) > ORDER.index(marks[-1][1])):
            marks.append((last, name))
    out = {}
    for (t, name), nxt in zip(marks, [m[0] for m in marks[1:]] + [last]):
        out[name] = round(out.get(name, 0) + nxt - t)
    return out


def load(d: Path) -> dict:
    rows = {r["image"]: r for r in json.loads((d / "results.json").read_text())["results"]}
    for name, r in rows.items():
        if (d / f"{name}.log").exists():
            r["stages"] = stage_seconds(d / f"{name}.log")
    return rows


base_dir, new_dir = Path(sys.argv[1]), Path(sys.argv[2])
out = Path(sys.argv[3]) if len(sys.argv) > 3 else new_dir / "compare.png"
base, new = load(base_dir), load(new_dir)
font = ImageFont.truetype("arial.ttf", 22)
sheets = []
for name in [n for n in new if n in base]:
    b, n = base[name], new[name]
    print(f"== {name}")
    for k in ("ok", "minutes", "peak_vram_gb", "peak_commit_pct", "min_ram_free_gb", "mesh_pieces", "mesh_faces",
              "game_tris", "joints"):
        print(f"  {k:16s} {str(b.get(k)):>8s} -> {str(n.get(k)):>8s}")
    for s in dict.fromkeys(list(b.get("stages", {})) + list(n.get("stages", {}))):
        print(f"  {s + ' s':16s} {str(b['stages'].get(s)):>8s} -> {str(n['stages'].get(s)):>8s}")
    imgs = []
    for d, label in ((base_dir, f"base {b.get('minutes')} min"), (new_dir, f"new {n.get('minutes')} min")):
        row = [Image.open(d / "renders" / f"{name}_{g}" / f"{g}_{v}.png").convert("RGB")
               for g, v in (("mesh", "clay"), ("game", "turn")) if (d / "renders" / f"{name}_{g}" / f"{g}_{v}.png").exists()]
        if not row:
            continue
        w, h = sum(i.width for i in row), max(i.height for i in row)
        strip = Image.new("RGB", (w, h + 34), "white")
        x = 0
        for i in row:
            strip.paste(i, (x, 34))
            x += i.width
        ImageDraw.Draw(strip).text((8, 4), f"{name}: {label}", fill="black", font=font)
        imgs.append(strip)
    sheets += imgs
if sheets:
    sheet = Image.new("RGB", (max(i.width for i in sheets), sum(i.height for i in sheets)), "white")
    y = 0
    for i in sheets:
        sheet.paste(i, (0, y))
        y += i.height
    sheet.save(out)
    print(f"wrote {out}")
