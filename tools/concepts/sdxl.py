# Concept images for the forged creatures (docs/FORGE-PLAN.md Stage 1). Runs in mesh-forge's venv, which
# has SDXL base 1.0, BiRefNet and Real-ESRGAN on disk:
#   <mesh-forge>\.venv\Scripts\python.exe tools/concepts/sdxl.py gen  <job.json> <out_dir>
#   <mesh-forge>\.venv\Scripts\python.exe tools/concepts/sdxl.py clean <png...>      (views from Era3D)
# job.json: {"subject": "...", "init": "<any picture>", "recolor": {"white": "#hex"}, "strengths": [0.5, ...],
#            "seeds": [...]}   (the style is always STYLE, below)
# With "init" it is img2img from that render (rows A, B, C... = strengths); without, text to image (row A).
# Every image is cleaned before anyone sees it: BiRefNet cut-out, stray blobs dropped, holes in the body
# filled, a 1 px fringe eaten, recentred on white. Writes <name>.png (clean, white) + <name>_rgba.png.
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

MF = Path(os.environ.get("MESHFORGE", r"C:\Users\Arnav\Projects\mesh-forge"))  # Kaggle: /tmp/mf
sys.path.insert(0, str(MF))

# Also 77 tokens max, most important first: what breaks Arnav's rules (sheets, real animals, existing Pokemon).
NEG = ("multiple creatures, character sheet, sprite sheet, multiple views, real animal, realistic elephant, photo, "
       "charmander, existing pokemon, text, watermark, cropped, extra limbs, extra heads, extra tails, deformed, "
       "blurry, lowres, scenery, cast shadow, human, plush toy, pedestal, base, bowl, purple")
FRAME = "full body, three-quarter view, white background, centered, no shadow"
# The house style (Arnav, 2026-10-28: "ensure same graphic style across all monsters"): every creature, from any
# starting picture (a 2D sketch, an old render), goes through the same prompt prefix, sampler and settings, so the
# whole roster comes out as one family of 3D toon renders. Jobs do not get their own style.
STYLE = "solo, one creature, official 3d pokemon game model render, smooth clean shapes, soft toon shading, vibrant colors"


def recolor(img: Image.Image, mapping: dict) -> Image.Image:
    """Repaints colour groups before the render pass, keeping the shading: "white" (bright, unsaturated), "red",
    "orange", "yellow", "blue"... (saturated hues) -> a target hex. img2img keeps the init's colours closely, so a
    design borrowed from another concept is recoloured to the creature's palette here."""
    import colorsys
    hsv = np.asarray(img.convert("HSV")).astype(np.float32) / 255
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    hue = {"red": (0.94, 0.04), "orange": (0.04, 0.11), "yellow": (0.11, 0.19), "green": (0.19, 0.45),
           "blue": (0.45, 0.75), "purple": (0.75, 0.94)}
    groups = {"white": (s < 0.18) & (v > 0.7)}
    for name, (a, b) in hue.items():
        groups[name] = (s >= 0.25) & (((h >= a) & (h < b)) if a < b else ((h >= a) | (h < b)))
    out = hsv.copy()
    for name, hexc in mapping.items():
        th, ts, tv = colorsys.rgb_to_hsv(*(int(hexc[i:i + 2], 16) / 255 for i in (1, 3, 5)))
        m = groups[name]
        ref = np.median(v[m]) if m.any() else 1
        out[..., 0][m], out[..., 1][m] = th, ts
        out[..., 2][m] = np.clip(v[m] / max(ref, 1e-3) * tv, 0, 1)   # same light and shade, new colour
    return Image.fromarray((out * 255).astype(np.uint8), "HSV").convert("RGB")


def clean(img: Image.Image, cutter) -> tuple[Image.Image, Image.Image]:
    a = np.asarray(cutter(img)).astype(np.float32) / 255
    solid = a > 0.5
    lab, n = ndimage.label(solid)
    if n:
        sizes = ndimage.sum(solid, lab, range(1, n + 1))
        # Keep the main creature plus small pieces right beside it (a detached flame tip); specks, floaters and
        # any second creature (sprite-sheet layouts) go.
        main = 1 + int(np.argmax(sizes))
        ys, xs = np.nonzero(lab == main)
        pad = 0.08 * max(np.ptp(ys), np.ptp(xs))
        y0, y1, x0, x1 = ys.min() - pad, ys.max() + pad, xs.min() - pad, xs.max() + pad
        objs = ndimage.find_objects(lab)
        ok = [i + 1 for i, s in enumerate(objs) if i + 1 == main or (
            sizes[i] >= 0.002 * sizes.max() and sizes[i] < 0.25 * sizes.max()
            and s[0].start >= y0 and s[0].stop <= y1 and s[1].start >= x0 and s[1].stop <= x1)]
        keep = np.isin(lab, ok)
        keep = ndimage.binary_fill_holes(keep)                                  # see-through holes in the body close
        near = ndimage.binary_dilation(keep, iterations=3)
        a = np.where(keep, np.maximum(a, 1.0), np.where(near, a, 0))
    a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3))).astype(np.float32) / 255
    rgba = np.dstack([np.asarray(img.convert("RGB")), (a * 255).astype(np.uint8)])
    cut = Image.fromarray(rgba, "RGBA")
    box = cut.getbbox()
    cut = cut.crop(box)
    side = int(max(cut.size) / 0.86)                                            # creature fills ~86% of the frame
    sq = Image.new("RGBA", (side, side), (255, 255, 255, 0))
    sq.paste(cut, ((side - cut.width) // 2, (side - cut.height) // 2))
    sq = sq.resize((1024, 1024), Image.LANCZOS)
    white = Image.alpha_composite(Image.new("RGBA", sq.size, (255, 255, 255, 255)), sq).convert("RGB")
    return white, sq


def pose_outline(img: Image.Image, cutter, flip: bool = False) -> Image.Image:
    """The ControlNet guide for "pose": the picture's silhouette, cleaned and centred like every concept, then
    smoothed (spikes, fins and horns rounded off) and traced as a white outline on black."""
    rgba = clean(img, cutter)[1]
    if flip:
        rgba = rgba.transpose(Image.FLIP_LEFT_RIGHT)
    m = np.asarray(rgba.getchannel("A")) > 127
    # r=9 merged the four legs into one blob; 6 rounds the spikes but keeps the legs apart.
    m = ndimage.binary_closing(ndimage.binary_opening(m, iterations=6), iterations=2)
    m = ndimage.gaussian_filter(m.astype(np.float32), 2) > 0.5
    edge = m ^ ndimage.binary_erosion(m, iterations=3)
    return Image.fromarray((edge * 255).astype(np.uint8)).convert("RGB")


def sheet(paths, out, cols, label=True):
    ims = [Image.open(p).convert("RGB").resize((384, 384), Image.LANCZOS) for p in paths]
    rows = (len(ims) + cols - 1) // cols
    s = Image.new("RGB", (cols * 384, rows * 384), "white")
    d = ImageDraw.Draw(s)
    for i, (im, p) in enumerate(zip(ims, paths)):
        s.paste(im, ((i % cols) * 384, (i // cols) * 384))
        if label:
            d.text(((i % cols) * 384 + 8, (i // cols) * 384 + 6), Path(p).stem, fill=(90, 90, 90))
    s.save(out)


def gpu_lock():
    """One SDXL job at a time: two at once overflow 8 GB and both crawl (~250 s/step, 2026-10-28). The OS lock
    on concepts/.gpu.lock is released when the process dies, so a crash never leaves it stuck."""
    try:
        import msvcrt
    except ImportError:  # Kaggle (Linux): one job per kernel anyway
        return None
    path = Path(__file__).resolve().parents[2] / "concepts" / ".gpu.lock"
    path.parent.mkdir(exist_ok=True)
    f = open(path, "a+")
    try:
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        print(json.dumps({"ok": False, "error": "busy: another concept job holds the GPU"}))
        sys.exit(2)
    return f


def main():
    lock = gpu_lock()  # noqa: F841 (held for the life of the process)
    from meshforge.core import _birefnet_gpu
    mode = sys.argv[1]
    if mode == "gen":
        job, out = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")), Path(sys.argv[3])
        out.mkdir(parents=True, exist_ok=True)
        from diffusers import (AutoencoderKL, EulerDiscreteScheduler, StableDiffusionXLImg2ImgPipeline,
                               StableDiffusionXLPipeline, UNet2DConditionModel)
        cutter = _birefnet_gpu()
        # Only SDXL base's UNet is on disk. Turbo is a distilled UNet with base's exact text encoders, so borrow
        # those (and their tokenizers) from the Turbo download instead of fetching base's again.
        base = "stabilityai/stable-diffusion-xl-base-1.0"
        vae = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=torch.float16)
        unet = UNet2DConditionModel.from_pretrained(base, subfolder="unet", torch_dtype=torch.float16, variant="fp16")
        sched = EulerDiscreteScheduler.from_pretrained(base, subfolder="scheduler")
        pipe = StableDiffusionXLPipeline.from_pretrained("stabilityai/sdxl-turbo", unet=unet, vae=vae, scheduler=sched,
                                                         torch_dtype=torch.float16, variant="fp16")
        init = None
        if job.get("init"):
            # Start from our own in-game render, cleaned and centred on white, so the design stays ours and SDXL
            # only re-renders it: each strength is one row, from "close to it" to "reimagined".
            src = Image.open(job["init"]).convert("RGB")
            if job.get("erase"):
                # "erase": boxes (fractions of the picture) to drop: a second pose touching the one we want, a
                # stand. Cut out first, put it on white, then paint the boxes white, so they become background
                # (painting the raw grey backdrop left a grey slab the cutter kept, Scaldrin C11).
                a = cutter(src)
                src = Image.composite(src, Image.new("RGB", src.size, "white"), a)
                d = ImageDraw.Draw(src)
                for x0, y0, x1, y1 in job["erase"]:
                    d.rectangle([x0 * src.width, y0 * src.height, x1 * src.width, y1 * src.height], fill="white")
            init, rgba = clean(src, cutter)
            if job.get("recolor"):   # only inside the creature: the white background stays white
                rgba = Image.merge("RGBA", (*recolor(rgba.convert("RGB"), job["recolor"]).split(), rgba.getchannel("A")))
                init = Image.alpha_composite(Image.new("RGBA", rgba.size, (255, 255, 255, 255)), rgba).convert("RGB")
            pipe = StableDiffusionXLImg2ImgPipeline(**pipe.components)
        control = None
        if job.get("pose"):
            # "pose": a picture whose POSE we want (Arnav OK'd the canny ControlNet, 2026-10-28). Only its smoothed
            # outline is used, so the pose carries over but not its spikes, fins or face; the look comes from
            # "init" (img2img) and the prompt. Embercoil C51 sat; this stands it up in the same design.
            from diffusers import (ControlNetModel, StableDiffusionXLControlNetImg2ImgPipeline,
                                   StableDiffusionXLControlNetPipeline)
            control = pose_outline(Image.open(job["pose"]).convert("RGB"), cutter, job.get("pose_flip", False))
            control.save(out / "pose.png")
            # The "-small" ControlNet (320 MB): the full 2.5 GB one plus the UNet overflowed 8 GB VRAM (40 s/step).
            cn = ControlNetModel.from_pretrained("diffusers/controlnet-canny-sdxl-1.0-small", torch_dtype=torch.float16,
                                                 variant="fp16")
            kind = StableDiffusionXLControlNetImg2ImgPipeline if init else StableDiffusionXLControlNetPipeline
            pipe = kind(**{k: v for k, v in pipe.components.items() if k in ("vae", "text_encoder", "text_encoder_2",
                        "tokenizer", "tokenizer_2", "unet", "scheduler")}, controlnet=cn)
        pipe.enable_model_cpu_offload()
        # CLIP reads 77 tokens: style first and the frame short, so neither is cut off.
        # Rows are either strengths (img2img) or "subjects": different takes on the same monster.
        rows = [(job["subject"], s) for s in job["strengths"]] if init else [(s, None) for s in job.get("subjects", [job.get("subject")])]
        print("tokens", [len(pipe.tokenizer(f"{STYLE}, {s}, {FRAME}").input_ids) for s, _ in rows], flush=True)
        raws = []
        for row, (subject, strength) in enumerate(rows):
            prompt = f"{STYLE}, {subject}, {FRAME}"
            for seed in job["seeds"]:
                g = torch.Generator("cpu").manual_seed(seed)
                args = dict(image=init, strength=strength) if init else dict(width=1024, height=1024)
                if control is not None:
                    if init:
                        args["control_image"] = control
                    else:
                        args["image"] = control
                    args["controlnet_conditioning_scale"] = job.get("pose_scale", 0.7)
                im = pipe(prompt, negative_prompt=NEG, num_inference_steps=36, guidance_scale=6.5, generator=g,
                          **args).images[0]
                p = out / f"{'ABCDEFG'[row]}{seed}_raw.png"
                im.save(p)
                raws.append(p)
                print("made", p.name, flush=True)
        del pipe
        torch.cuda.empty_cache()
    else:
        raws = [Path(p) for p in sys.argv[2:]]
        out = raws[0].parent if raws[0].stem.endswith("_raw") else raws[0].parent / "clean"
        out.mkdir(exist_ok=True)
        cutter = _birefnet_gpu()
    up = None
    done = []
    if mode == "gen" and init is not None:
        init.save(out / "init.png")
    for p in raws:
        im = Image.open(p).convert("RGB")
        if im.width < 1024:   # Era3D views are 512 px: Real-ESRGAN x4 first, so the cleanup works on real detail
            if up is None:
                from meshforge.core import _upscaler
                up = _upscaler()
            im = up(im)
        white, rgba = clean(im, cutter)
        stem = p.stem.removesuffix("_raw")
        white.save(out / f"{stem}.png")
        rgba.save(out / f"{stem}_rgba.png")
        done.append(out / f"{stem}.png")
    if mode == "gen":
        sheet(done, out / "board.png", cols=len(json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))["seeds"]))
    elif out == raws[0].parent:   # re-cleaning a gen folder's raws
        sheet(done, out / "board.png", cols=3)
    else:
        sheet(done, out / "turnaround.png", cols=len(done), label=False)
    print(json.dumps({"ok": True, "images": [str(p) for p in done]}))


if __name__ == "__main__":
    main()
