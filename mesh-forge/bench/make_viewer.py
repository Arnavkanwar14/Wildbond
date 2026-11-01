"""Writes compare/viewer.html: a rotatable 3D viewer for every .glb under compare/.
Serve it: python -m http.server 8765 --directory compare, then open http://localhost:8765/viewer.html"""
import json
from pathlib import Path

here = Path(__file__).resolve().parent.parent / "compare"
glbs = sorted(str(p.relative_to(here)).replace("\\", "/") for p in here.rglob("*.glb"))
(here / "viewer.html").write_text(f"""<!doctype html><html><head><meta charset="utf-8"><title>mesh-forge viewer</title>
<script type="module" src="https://unpkg.com/@google/model-viewer@3.5.0/dist/model-viewer.min.js"></script>
<style>body{{margin:0;font-family:sans-serif;background:#2b2b2b;color:#eee}}#bar{{padding:8px}}select{{font-size:15px;max-width:95vw}}
model-viewer{{width:100vw;height:calc(100vh - 50px);background:#555}}</style></head><body>
<div id="bar"><select id="s"></select> <label><input type="checkbox" id="c"> clay (no texture)</label></div>
<model-viewer id="m" camera-controls auto-rotate shadow-intensity="1" exposure="1.1"></model-viewer>
<script>const g={json.dumps(glbs)},s=document.getElementById('s'),m=document.getElementById('m'),c=document.getElementById('c');
g.forEach(p=>s.add(new Option(p,p)));const pick=new URLSearchParams(location.search).get('f');if(pick)s.value=pick;
const load=()=>{{m.src=s.value}};s.onchange=load;load();
m.addEventListener('load',()=>{{for(const mat of m.model.materials){{const t=mat.pbrMetallicRoughness.baseColorTexture;
if(c.checked){{t.setTexture(null);mat.pbrMetallicRoughness.setBaseColorFactor([.75,.75,.77,1])}}}}}});c.onchange=load;</script></body></html>""")
print(len(glbs), "models")
