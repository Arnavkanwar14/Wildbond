#!/bin/sh
# Rebuilds one species' authored body end to end: export from the game (dev server on :5180),
# sculpt, bake, and install into public/models. Usage: sh tools/blender/rebuild.sh zephling
set -e
ID=$1
# -t caps Blender's CPU threads so a build leaves the machine usable (bakes run on the GPU).
B="/c/dev/tools/blender-5.2.2-windows-x64/blender.exe -t ${WILDBOND_BLENDER_THREADS:-8}"
cd "$(dirname "$0")/../.."
WILDBOND_IDS=$ID node scripts/browser.mjs scripts/checks/export-creature.mjs | head -6
$B -b --python tools/blender/refine.py -- "$ID" > /tmp/refine.log 2>&1
grep -E "\[refine\]|Error|Traceback" /tmp/refine.log
grep -q "\[refine\] done" /tmp/refine.log || { echo "refine failed"; exit 1; }
$B -b --python tools/blender/bake.py -- "$ID" 2>&1 | grep -E "\[bake\]|Error|Traceback"
cp "assets/creatures/$ID.glb" "public/models/$ID.glb"
