"""Edit a finished run without regenerating it: retexture, part edits, recolour, new clips, rescale/origin.
Writes <run>/edits/<name>/ with a run's layout (mesh.glb, game.glb, game_rigged.glb, prepared.png, preview.png),
so an edit can itself be edited. Called by `forge.py edit`; see PLAN.md Stage E."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import torch
from PIL import Image

from meshforge import core

FILES = ("mesh.glb", "game.glb", "game_rigged.glb")


def img2img(prepared: Image.Image, prompt: str, seed: int = 0, strength: float = 0.5) -> Image.Image:
    """SDXL-Turbo image-to-image from the run's own cut-out, so the new look keeps the silhouette the shape was
    built from (a fresh text-to-image picture would not line up with the mesh)."""
    from diffusers import StableDiffusionXLImg2ImgPipeline

    core.unload_models()
    core.log("loading SDXL-Turbo (img2img)...")
    pipe = StableDiffusionXLImg2ImgPipeline.from_pretrained(
        "stabilityai/sdxl-turbo", torch_dtype=torch.float16, variant="fp16").to(core.DEVICE)
    base = Image.new("RGB", prepared.size, "white")
    base.paste(prepared, mask=prepared.split()[3] if prepared.mode == "RGBA" else None)
    gen = torch.Generator(core.DEVICE).manual_seed(seed)
    # turbo needs steps * strength >= 1
    out = pipe(f"{prompt}, same character, same pose, full body, plain white background", image=base.resize((512, 512)),
               strength=strength, num_inference_steps=max(2, round(1 / strength)), guidance_scale=0.0,
               generator=gen).images[0]
    del pipe
    core._free_gpu()
    return out.resize(prepared.size)


def _tris(glb) -> int:
    import trimesh

    return len(trimesh.load(str(glb), force="mesh").faces)


def edit_run(src: Path, dst: Path, ops: dict, stage) -> dict:
    """ops keys: retexture_image, retexture_prompt, seed, part, stretch, hue, sat, val, clips, height, origin.
    stage(name, message) reports progress (forge.py's status.json)."""
    src, dst = Path(src), Path(dst)
    dst.mkdir(parents=True, exist_ok=True)
    base = src
    if ops.get("retexture_image") or ops.get("retexture_prompt"):
        stage("retexture", "retexturing (new look on the same shape)...")
        if ops.get("retexture_image"):
            new = core.cut_out(Image.open(ops["retexture_image"]))
        else:
            new = core.cut_out(img2img(Image.open(src / "prepared.png"), ops["retexture_prompt"], ops.get("seed", 0)))
        new.save(dst / "prepared.png")
        core.texture_mesh_pbr(src / "mesh.glb", dst / "prepared.png", dst / "mesh.glb", dst / "paint21")
        if (src / "game.glb").exists():  # new texture -> new bake; new low-poly topology -> new skin weights
            core.game_asset(dst / "mesh.glb", dst / "game.glb", _tris(src / "game.glb"))
            if (src / "game_rigged.glb").exists():
                core.rig_asset(dst / "game.glb", dst / "game_rigged.glb", dst / "rig")
        base = dst
    blender_keys = ("part", "stretch", "hue", "sat", "val", "clips", "height", "origin")
    defaults = {"hue": 0, "sat": 1, "val": 1}  # no-op values: a file with only these is copied, not re-exported
    bops = {k: ops[k] for k in blender_keys if ops.get(k) not in (None, {}, []) and ops.get(k) != defaults.get(k)}
    rig_only = {"part", "stretch", "clips"}
    report = {}
    if bops:
        stage("edit", "editing GLBs (Blender)...")
    for f in FILES:
        if not (base / f).exists():
            continue
        fops = bops if f == "game_rigged.glb" else {k: v for k, v in bops.items() if k not in rig_only}
        if not fops:
            if base != dst:
                shutil.copy2(base / f, dst / f)
            continue
        (dst / "ops.json").write_text(json.dumps(fops))
        r = subprocess.run([core.BLENDER, "-b", "-P", str(Path(core.__file__).parent / "blender_edit.py"), "--",
                            str(base / f), str(dst / f), str(dst / "ops.json")], capture_output=True, text=True,
                           encoding="utf-8", errors="replace", env={**os.environ, "CUDA_VISIBLE_DEVICES": "-1"})
        line = next((l for l in r.stdout.splitlines() if l.startswith("EDIT ")), None)
        if not line:
            raise RuntimeError(f"Blender edit of {f} failed: " + (r.stderr or r.stdout)[-500:])
        report[f] = json.loads(line[5:])
    for f in ("input.png", "prepared.png"):  # keep what later redo / retexture steps need
        if (src / f).exists() and not (dst / f).exists():
            shutil.copy2(src / f, dst / f)
    result = {"ok": True, "run": str(dst), "edited_from": str(src), "ops": ops, "blender": report}
    for f, key in zip(FILES, ("glb", "game_glb", "rigged_glb")):
        if (dst / f).exists():
            result[key] = str(dst / f)
    rigged = report.get("game_rigged.glb", {})
    if rigged.get("clips"):
        result["clips"] = rigged["clips"]
    return result
