# The Kaggle forge run for the wild roster (2026-11-02), on Rishabh's Kaggle account. Builds, from the repo alone:
#   tools/kaggle/wild_kit/      the kit dataset: kit.zip (mesh-forge's meshforge/ + forge.py, forge_creature.py, the
#                               fpsample stub, creatures/<id>/ inputs) + dataset-metadata.json
#   tools/kaggle/kernel_wild/   the notebook (make_full_notebook.py's cells) + kernel-metadata.json
#   python tools/kaggle/make_wild_kit.py <kaggle-user> [id ...]          (default: every id in PICKS)
#   kaggle datasets create -p tools/kaggle/wild_kit         (later: kaggle datasets version -p ... -m "msg")
#   kaggle kernels push -p tools/kaggle/kernel_wild
# Every wild creature is built from its concept alone (Hunyuan 2.1): no front/side/back views exist, and the recipe's
# rule 2 takes 2.1 for compact bodies. prepared.png is the forge gate's <id>_forge.png (recentred, dark ones brightened).
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
C = ROOT / "assets" / "concepts"
MF = ROOT / "mesh-forge"

# Cragmaw was re-picked on its mesh (2026-11-03): Hunyuan 2.1 turned the 3/4 concept to face +z, so the concept-
# space pick (.85, .38) landed on no vertex and the run failed. Pick on the mesh front when a concept is side-on.
# head picked by eye on each cut-out (u, v = centre as a fraction of the alpha bounds, r = radius as a fraction of
# their width), covering eyes + brow + snout (recipe: a tiny pick on the muzzle gave Duskmaw blob eyes)
PICKS = {
    "thistlewisp": (.45, .38, .32), "galeclock": (.50, .55, .15), "glowcap": (.50, .42, .30),
    "ringelder": (.50, .45, .32), "bramblehog": (.50, .28, .32), "briarwarden": (.38, .42, .25),
    "rillfin": (.82, .33, .17), "fossegrim": (.88, .12, .10), "mirebloom": (.50, .35, .30),
    "lotusage": (.50, .35, .30), "pebblehorn": (.32, .48, .20), "monocrag": (.82, .42, .15),
    "cragmaw": (.50, .45, .17), "lindmaw": (.85, .33, .14),
    # moth redo (v2 boards, 2026-11-02)
    "emberfly": (.40, .60, .20), "obakandle": (.50, .38, .25), "hollowmoth": (.50, .32, .25),
    "oneirmoth": (.50, .30, .15),
}
# spikes, crests, filaments and beards: 100k faces went into Zenithowl's spikes and left its face faceted (recipe)
SPIKY = {"thistlewisp", "galeclock", "ringelder", "bramblehog", "briarwarden", "fossegrim", "monocrag", "cragmaw",
         "lindmaw", "obakandle", "oneirmoth"}


def main():
    user = sys.argv[1]
    ids = sys.argv[2:] or list(PICKS)
    kit = HERE / "wild_kit"
    shutil.rmtree(kit, ignore_errors=True)
    stage = kit / "_stage"
    shutil.copytree(MF / "meshforge", stage / "meshforge", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copy(MF / "forge.py", stage / "forge.py")
    shutil.copy(HERE / "forge_creature.py", stage / "forge_creature.py")
    shutil.copytree(HERE / "stubs", stage / "stubs")
    for cid in ids:
        d = stage / "creatures" / cid
        d.mkdir(parents=True)
        shutil.copy(C / f"{cid}_forge.png", d / "prepared.png")
        u, v, r = PICKS[cid]
        (d / "head_pick.json").write_text(json.dumps({"u": u, "v": v, "r": r}))
        (d / "res.txt").write_text("768")      # paint at 768 px: crisper trim, no smeared blotches (Kaggle only)
        (d / "views.txt").write_text("9")      # 9 paint views reach under the body
        if cid in SPIKY:
            (d / "faces.txt").write_text("250000")
    with zipfile.ZipFile(kit / "kit.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(stage.rglob("*")):
            if p.is_file():
                z.write(p, p.relative_to(stage))
    shutil.rmtree(stage)
    (kit / "dataset-metadata.json").write_text(json.dumps(
        {"title": "wildbond-wild-kit", "id": f"{user}/wildbond-wild-kit", "licenses": [{"name": "other"}]}, indent=1))

    nb_dir = "kernel_wild"
    subprocess.run([sys.executable, str(HERE / "make_full_notebook.py"), *ids], check=True,
                   env={**os.environ, "NB_DIR": nb_dir})
    (HERE / nb_dir / "kernel-metadata.json").write_text(json.dumps(
        {"id": f"{user}/wildbond-wild-forge", "title": "wildbond-wild-forge", "code_file": "forge_full.ipynb",
         "language": "python", "kernel_type": "notebook", "is_private": True, "enable_gpu": True,
         "enable_internet": True, "machine_shape": "NvidiaTeslaT4", "dataset_sources": [f"{user}/wildbond-wild-kit"],
         "competition_sources": [], "kernel_sources": []}, indent=1))
    print(f"kit: {kit / 'kit.zip'} ({(kit / 'kit.zip').stat().st_size / 1e6:.1f} MB, {len(ids)} creatures)")


if __name__ == "__main__":
    main()
