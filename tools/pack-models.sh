#!/bin/sh
# Packs forged creature models for the game (UPGRADE-PLAN step 5, 2026-12-05): meshopt geometry
# (-cc), KTX2/Basis textures (ETC1S for colour and glow, UASTC for normal maps), node names kept
# (-kn: the game binds the body to its skeleton by bone name), no quantization (-noq: creatures.js
# reads raw float positions). Measured: 168 MB -> 61 MB on disk, 670 MB -> 168 MB of GPU textures,
# same boot time, faces and joints identical.
# Run after a forge writes a new PNG model into public/models/forged. Files already packed are skipped
# (packing twice would re-encode the textures and lose quality).
#   sh tools/pack-models.sh                 every forged model
#   sh tools/pack-models.sh tuskit zephling some
GLTFPACK=${GLTFPACK:-/c/dev/tools/gltfpack/gltfpack.exe}
cd "$(dirname "$0")/.." || exit 1
ids="$*"
[ -z "$ids" ] && ids=$(ls public/models/forged/*.glb | xargs -n1 basename | sed 's/\.glb$//')
for id in $ids; do
  f=public/models/forged/$id.glb
  if head -c 4000 "$f" | grep -q KHR_texture_basisu; then echo "$id: already packed"; continue; fi
  "$GLTFPACK" -i "$f" -o "$f.packed.glb" -tc -tu normal -cc -kn -noq && mv "$f.packed.glb" "$f" && echo "$id: packed $(du -h "$f" | cut -f1)"
done
