"""Concept art for Wildbond creatures with the local Stable Diffusion 1.5 (MonsterRPG's forge
pipeline, its .venv and its style words). Loads the model once, draws several seeds per
creature, writes review/concepts-ai/<id>_<seed>.png and a contact sheet per creature.

    "C:/Users/bifro/OneDrive/Desktop/MonsterRPG/.venv/Scripts/python.exe" tools/concepts/sd_concepts.py

Every prompt carries the game's own look (chibi, big anime eyes, soft rounded forms) and the
family traits of its line, so an evolution still reads as its starter grown up. Keep prompts
short: CLIP truncates at 77 tokens and the style words fill most of that.
"""
import sys
from pathlib import Path

FORGE = Path("C:/Users/bifro/OneDrive/Desktop/MonsterRPG/tools")
sys.path.insert(0, str(FORGE))
import forge_ai  # noqa: E402  (style words and negatives, proven in that project)

OUT = Path(__file__).resolve().parents[2] / "review" / "concepts-ai"
SEEDS = [11, 23, 37, 52, 68, 81]
STYLE = ("cute chibi monster, big head, huge anime eyes with highlights, soft rounded body, "
         "stylised toon game creature, cel shaded, full body side view, plain white background")
CREATURES = {
    "embercoil": "fire axolotl monster, red orange skin, cream belly, flaming gills around head, "
                 "row of small flames along its back, flame on tail tip, four stubby legs",
    "scaldrin": "blue newt monster, teal skin, cream belly, white steam puffs for gills, "
                "white steam plumes along its back, steam wisp on tail tip, four stubby legs",
}


def main():
    import torch
    from diffusers import StableDiffusionPipeline
    from PIL import Image, ImageDraw
    pipe = StableDiffusionPipeline.from_pretrained("stable-diffusion-v1-5/stable-diffusion-v1-5",
                                                   torch_dtype=torch.float16, safety_checker=None)
    pipe.enable_sequential_cpu_offload()
    pipe.enable_attention_slicing("max")
    pipe.vae.enable_slicing()
    OUT.mkdir(parents=True, exist_ok=True)
    only = sys.argv[1:] or list(CREATURES)
    for cid in only:
        shots = []
        for seed in SEEDS:
            prompt = "%s, %s" % (CREATURES[cid], STYLE)
            g = torch.Generator(device="cpu").manual_seed(seed)
            img = pipe(prompt, negative_prompt=forge_ai.CONCEPT_NEGATIVE + ", realistic, adult, lanky",
                       num_inference_steps=30, guidance_scale=7.5, generator=g).images[0]
            path = OUT / ("%s_%d.png" % (cid, seed))
            img.save(path)
            shots.append((seed, img))
            print("SAVED", path, flush=True)
        sheet = Image.new("RGB", (512 * 3, 540 * 2), "#111")
        d = ImageDraw.Draw(sheet)
        for i, (seed, img) in enumerate(shots):
            x, y = (i % 3) * 512, (i // 3) * 540
            sheet.paste(img, (x, y + 28))
            d.text((x + 8, y + 8), "%s  %d. seed %d" % (cid, i + 1, seed), fill="#e8c34e")
        sheet.save(OUT / ("%s_sheet.png" % cid))
        print("SHEET", OUT / ("%s_sheet.png" % cid), flush=True)


if __name__ == "__main__":
    main()
