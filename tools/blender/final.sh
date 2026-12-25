#!/bin/sh
# One final form end to end: export its skeleton from the game (dev server on :5181), build the
# lofted body, bake on the GPU, install into public/models, and shoot it in the game.
#   sh tools/blender/final.sh salamagnus
set -e
ID=$1
B="/c/dev/tools/blender-5.2.2-windows-x64/blender.exe -t ${WILDBOND_BLENDER_THREADS:-8}"
URL="http://localhost:5181/?notitle"
cd "$(dirname "$0")/../.."
WILDBOND_IDS=$ID node scripts/browser.mjs scripts/checks/export-creature.mjs "$URL" | grep -E '"bytes"|rror' || true
$B -b --python tools/blender/build_creature.py -- "$ID" > "/tmp/build_$ID.log" 2>&1
grep -E "\[build\] (verts|done)|Error|Traceback" "/tmp/build_$ID.log" | tail -3
grep -q "\[build\] done" "/tmp/build_$ID.log" || { echo "build failed"; exit 1; }
$B -b --python tools/blender/bake.py -- "$ID" 2>&1 | grep -E "\[bake\]|Error|Traceback"
cp "assets/creatures/$ID.glb" "public/models/$ID.glb"
WILDBOND_IDS=$ID TAG=final node scripts/browser.mjs scripts/checks/review.mjs "$URL" | grep -E '"errors"'
WILDBOND_IDS=$ID node scripts/browser.mjs scripts/checks/final-shots.mjs "$URL" | grep -E '"size"|"ahead"|"right"|"mode"|"errors"'
echo "FINAL-DONE $ID"
