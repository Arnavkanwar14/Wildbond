# Is a concept picture fit to become a 3D model? (Arnav, 2026-10-28: "ensure the pictures we feed in the
# mesh-forge are proper for making a model".) Checks a picked <id>_rgba.png against what mesh-forge's Hunyuan3D
# and Era3D need, and writes assets/concepts/<id>_forge.png, the exact file to hand to forge.py. mesh-forge
# takes an RGBA picture's own alpha as the cut-out, so this file IS the model's silhouette.
#   .venv/Scripts/python.exe tools/concepts/forge_ready.py cinderlet embercoil zephling
# Prints one line per check (PASS / WARN / FAIL) and a JSON summary. FAIL means don't forge it yet.
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]


def check(rgba: Image.Image):
    a = np.asarray(rgba.getchannel("A")).astype(np.float32) / 255
    rgb = np.asarray(rgba.convert("RGB")).astype(np.float32) / 255
    solid = a > 0.5
    H, W = solid.shape
    out = []

    def add(name, status, detail):
        out.append((name, status, detail))

    # 1. Resolution: Hunyuan conditions on 518 px, but the face pass crops the head and upscales it.
    add("resolution", "PASS" if min(H, W) >= 1024 else "WARN", f"{W}x{H} (want >= 1024)")
    # 2. One creature, in one piece: loose bits become floating junk (mesh-forge drops pieces < 10% of faces).
    lab, n = ndimage.label(solid)
    sizes = np.sort(ndimage.sum(solid, lab, range(1, n + 1)))[::-1] if n else np.array([0])
    loose = int((sizes[1:] > 0.002 * sizes[0]).sum())
    add("one piece", "PASS" if loose == 0 else ("WARN" if loose <= 2 else "FAIL"),
        f"{loose} detached part(s) besides the body")
    # 3. Whole body in frame: anything touching the edge was cropped and will be missing from the model.
    edge = solid[0].any() or solid[-1].any() or solid[:, 0].any() or solid[:, -1].any()
    add("not cropped", "FAIL" if edge else "PASS", "touches the frame edge" if edge else "margin all round")
    # 4. Size in frame: Era3D wants the creature ~80-82% of the frame (its default crop 420/512).
    ys, xs = np.nonzero(solid)
    fill = max(np.ptp(ys), np.ptp(xs)) / max(H, W)
    add("size in frame", "PASS" if 0.7 <= fill <= 0.92 else "WARN", f"{fill:.0%} of the frame")
    # 5. Clean edge: a wide band of half-transparent pixels (haze, glow, smoke) turns into a lumpy shell.
    soft = ((a > 0.08) & (a < 0.92)).sum() / max(solid.sum(), 1)
    add("clean edge", "PASS" if soft < 0.04 else ("WARN" if soft < 0.08 else "FAIL"), f"{soft:.1%} soft pixels")
    # 6. Standing on its feet: one long unbroken run across the bottom rows is a stand or pedestal, or the
    #    creature sitting/lying on the ground. Either way it's not four separate feet, and the game's skeleton
    #    walks it on its legs (Embercoil C51 sat, and failed here).
    bot = solid[ys.max() - max(3, int(0.04 * np.ptp(ys))): ys.max() + 1]
    run = max((max((len(r) for r in "".join("1" if v else "0" for v in row).split("0")), default=0) for row in bot), default=0)
    base = run / max(np.ptp(xs), 1)
    add("on its feet", "PASS" if base < 0.45 else ("WARN" if base < 0.6 else "FAIL"),
        f"widest bottom run {base:.0%} of body width" + ("" if base < 0.45 else " (a stand, or sitting/lying)"))
    # 7. Thin parts: what an opening at ~1% of the body size removes is too thin to survive as geometry
    #    (whiskers, wispy fins). Those are better as the game's procedural accents.
    r = max(2, int(0.01 * max(np.ptp(ys), np.ptp(xs))))
    opened = ndimage.binary_opening(solid, iterations=r)
    thin = 1 - opened.sum() / max(solid.sum(), 1)
    add("thin parts", "PASS" if thin < 0.05 else ("WARN" if thin < 0.1 else "FAIL"), f"{thin:.1%} of the body is hair-thin")
    # 8. Light: dark creatures lose their face in Hunyuan (mesh-forge: "brightening dark faces" helps).
    lum = (rgb[solid] @ np.array([0.2126, 0.7152, 0.0722])).mean()
    add("brightness", "PASS" if lum >= 0.3 else "WARN", f"mean luminance {lum:.2f} (want >= 0.30)")
    return out, lum


def prep(rgba: Image.Image, lum: float) -> Image.Image:
    """The forge input: the cut-out recentred at 82% of a 1024 square (Era3D's framing), brightened if dark."""
    box = rgba.getbbox()
    cut = rgba.crop(box)
    side = int(max(cut.size) / 0.82)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(cut, ((side - cut.width) // 2, (side - cut.height) // 2))
    sq = sq.resize((1024, 1024), Image.LANCZOS)
    if lum < 0.3:
        rgb = ImageEnhance.Brightness(sq.convert("RGB")).enhance(min(1.6, 0.34 / max(lum, 0.05)))
        sq = Image.merge("RGBA", (*rgb.split(), sq.getchannel("A")))
    return sq


def main():
    summary = {}
    for name in sys.argv[1:]:
        p = Path(name)
        if not p.exists():
            p = ROOT / "assets" / "concepts" / f"{name}_rgba.png"
        rgba = Image.open(p).convert("RGBA")
        results, lum = check(rgba)
        worst = "FAIL" if any(s == "FAIL" for _, s, _ in results) else ("WARN" if any(s == "WARN" for _, s, _ in results) else "PASS")
        print(f"\n{p.stem}: {worst}")
        for n, s, d in results:
            print(f"  {s:4}  {n:14} {d}")
        stem = p.stem.removesuffix("_rgba")
        if worst != "FAIL":
            dst = p.parent / f"{stem}_forge.png"
            prep(rgba, lum).save(dst)
            print(f"  -> {dst}")
        summary[stem] = worst
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
