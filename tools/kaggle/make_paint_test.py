# Writes kernel_paint/paint_test.ipynb: Paint 2.1 at 768 px on Salamagnus's finished mesh, on Kaggle's 16 GB T4s
# (on the laptop's 8 GB it spills into shared memory and stalls). GPU 0 paints 9 views, GPU 1 6 views, to see what
# resolution and view count each add. Reuses forge_full.ipynb's setup cells (run make_full_notebook.py first).
#   python tools/kaggle/make_paint_test.py
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
full = json.loads((HERE / "kernel_full" / "forge_full.ipynb").read_text(encoding="utf-8"))
setup = full["cells"][1:6]  # info, install, code + builds, weights + Blender, import checks
PAINT = """MESH = glob.glob('/kaggle/input/**/salamagnus_mesh.glb', recursive=True)[0]
OUT = '/kaggle/working/paint'; os.makedirs(OUT, exist_ok=True)
def paint(g, views):
    t = time.time(); d = f'/tmp/p{g}'; tag = f'r768_v{views}'
    env = {**os.environ, 'CUDA_VISIBLE_DEVICES': str(g), 'PYTHONIOENCODING': 'utf-8'}
    r = subprocess.run([sys.executable, f'{MF}/meshforge/paint21.py', MESH, f'{KIT}/creatures/salamagnus/prepared.png', d,
                        '--views', str(views), '--res', '768'], env=env, capture_output=True, text=True)
    print(f'[{tag}] gpu{g} rc={r.returncode} {round(time.time() - t)} s', r.stdout[-300:], flush=True)
    if r.returncode: print(r.stderr[-3000:], flush=True); return
    sh(f"{os.environ['BLENDER']} -b -P {MF}/meshforge/obj_pbr_to_glb.py -- {d}/textured.obj {OUT}/salamagnus_{tag}.glb")
    shutil.copy(f'{d}/textured.jpg', f'{OUT}/albedo_{tag}.jpg')
jobs = [threading.Thread(target=paint, args=(g, v)) for g, v in ((0, 9), (1, 6))]
for j in jobs: j.start()
for j in jobs: j.join()
print(sh(f'ls -la {OUT}'))"""
cells = [{"cell_type": "markdown", "metadata": {}, "source": "# Wildbond: Paint 2.1 at 768 px test (Salamagnus)"},
         *setup, {"cell_type": "code", "metadata": {}, "source": PAINT, "outputs": [], "execution_count": None}]
out = HERE / "kernel_paint" / "paint_test.ipynb"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps({**full, "cells": cells}, indent=1), encoding="utf-8")
print(out)
