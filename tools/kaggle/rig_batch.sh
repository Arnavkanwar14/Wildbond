# Rig finished creatures one at a time: Puppeteer landmarks (laptop GPU, OK'd 2026-10-30), then forge_bind onto the
# game skeleton, then the review sheet. Arnav, 2026-10-30: "yes start rigging them" (after the Cinderlet slice).
#   bash tools/kaggle/rig_batch.sh id:game.glb:mesh.glb:head.json ...
MF=/c/Users/Arnav/Projects/mesh-forge; P=$MF/.venv/Scripts/python.exe; B=~/Blender/blender-4.5.3-windows-x64/blender.exe
cd "$(dirname "$0")"
for item in "$@"; do
  IFS=: read -r id game mesh head <<< "$item"
  d=rig/$id; mkdir -p $d/face
  cp "$game" $d/game.glb; cp "$mesh" $d/mesh.glb; cp "$head" $d/face/head.json
  t=$(date +%s)
  (cd $MF && $P forge.py redo "C:/dev/Wildbond/tools/kaggle/$d" --from rig --no-preview) | tail -1 | cut -c1-200
  $B -b -P ../blender/forge_bind.py -- $id $d/game.glb $d/game_rigged.glb $d/face/head.json rig/out/$id.glb review/${id}_bind.png 2>&1 | grep -E "^BIND|Error|Traceback" | cut -c1-300
  $P rig_sheet.py review/${id}_bind.png | tail -1
  echo "DONE $id $(( $(date +%s) - t ))s"
done
