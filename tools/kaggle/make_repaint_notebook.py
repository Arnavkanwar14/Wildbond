# Writes kernel_repaint/forge_repaint.ipynb: keeps the shapes the full sessions built (their outputs come in as
# kernel sources) and redoes paint (matte, 9 views), face detail on the hand-picked head and the game asset, two
# creatures at a time, 768 px paint (Kaggle T4). Reuses forge_full.ipynb's setup cells (run make_full_notebook.py first).
#   python tools/kaggle/make_repaint_notebook.py <creatures...>
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CREATURES = sys.argv[1:]
full = json.loads((HERE / "kernel_full" / "forge_full.ipynb").read_text(encoding="utf-8"))
cells = full["cells"]
info = cells[1]["source"]
cells[1] = {**cells[1], "source": info[:info.index("CREATURES = ")] + f"CREATURES = {CREATURES!r}"
            + info[info.index("\n", info.index("CREATURES = ")):]}
work = cells[6]["source"]
seed = """    for cid in ids:  # the shape from the full sessions
        os.makedirs(f'{RUNS}/{cid}', exist_ok=True)
        shutil.copy((glob.glob(f'/kaggle/input/**/runs/{cid.split("_")[0]}/mesh.glb', recursive=True) + glob.glob(f'/kaggle/input/**/{cid.split("_")[0]}_mesh.glb', recursive=True))[0], f'{RUNS}/{cid}/mesh.glb')
    for cid in ids:"""
work = work.replace("    for cid in ids:", seed, 1)
work = work.replace("'PYTHONIOENCODING': 'utf-8'}", "'PYTHONIOENCODING': 'utf-8', 'MESHFORGE_PAINT_VIEWS': '9', 'MESHFORGE_PAINT_RES': '768'}", 1)
work = work.replace("f'{KIT}/creatures/{cid}', run]", "f'{KIT}/creatures/{cid}', run, '--repaint']", 1)
assert work.count("--repaint") == 1 and work.count("MESHFORGE_PAINT_VIEWS") == 1 and "the shape from" in work
cells[6] = {**cells[6], "source": work}
cells[0] = {**cells[0], "source": f"# Wildbond forge: repaint (matte, 9 views at 768 px, picked heads)\nCreatures: {', '.join(CREATURES)}"}
out = HERE / "kernel_repaint" / "forge_repaint.ipynb"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps({**full, "cells": cells}, indent=1), encoding="utf-8")
print(out)
