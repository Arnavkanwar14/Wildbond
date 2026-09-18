# Wildbond — detailed hand-off plan (2026-09-19)

For the model that builds this next. It assumes you have read `CLAUDE.md` (rules and measured
facts), `docs/GAME-PLAN.md` (the design) and `docs/ELEVATION-PLAN.md` (the gap audit). This file
turns the audit's Phases A–G into tasks small enough to build, verify and commit one at a time.
Every task names its files, its data, the technique, and a check that a headless run can pass or
fail. Nothing here is built.

## How to work this plan

1. **One task, one commit.** Build the task, run its check, commit by explicit path with a plain
   message. Never `git add -A`. If a check fails, the task is not done; say so in the commit or
   don't commit.
2. **Verify on the GPU.** `node scripts/browser.mjs <check.mjs>` drives headless Brave on the RTX
   3050. Write each check into `scripts/checks/<task>.mjs` so it stays runnable. The dev server
   must be up: `curl -s -o /dev/null -w "%{http_code}" http://localhost:5180/src/main.js` must
   print 200, else start `npx vite` in the background from the repo root.
3. **Every number in `data/*.json`**, with a `_comment` naming the test it was tuned against.
4. **Screenshots are evidence.** Keep the audit set (`audit-<zone>-<hour>.png`) as the
   before-image; re-take after each phase with the same script (`scripts/checks/audit.mjs`, port
   the scratch script) and look at them before declaring a phase done.
5. **Pipelines are cached by shader text.** Any per-object constant in TSL compiles a new GPU
   pipeline. Use `uniform()`; pad array sizes; check
   `renderer._pipelines.programs.vertex.size` before and after a change (target ≤ 60 after
   boot). This bit the project three times already; see CLAUDE.md.
6. **Budget gate.** After every phase: `game.bench(120)` at 1904×935 in Emberwick, p95 ≤ 16.7 ms.
   If a phase breaks the budget, the phase is not done.
7. **Style gate.** After B, every new material goes through `src/render/stylized.js`. No new
   `MeshStandardNodeMaterial` with default lighting outside it.

Session budget: A 1, B 1, C 3, D 3, E 2, F 2, G 3 = 15 sessions. Order is fixed A→B→C→D→E→F→G
except that F1 (weather state) may be pulled forward any time because it fixes a real bug.

---

## Phase A — the image

### A1 Anti-aliasing
- Files: `src/render/renderer.js`, `data/render.json`.
- Do: after the bloom add, `node = smaa(node)` from `three/addons/tsl/display/SMAANode.js`;
  `render.antialias: "smaa" | "traa" | "none"` selects. TRAA needs a velocity MRT
  (`velocity` node in `mrt({...})`) — implement SMAA first, TRAA as a switch later.
- Check `checks/a1-aa.mjs`: screenshot a 300×200 crop of the lodge roof edge at 200% scale
  before/after; count edge pixels whose neighbours differ by > 40 luma; after ≤ 40% of before.

### A2 Colour grade per zone
- Files: new `src/render/grade.js`, `data/grade.json`, `renderer.js`, `world/sky.js`.
- Data shape:
  ```json
  { "default": { "lift": [0,0,0], "gamma": [1,1,1], "gain": [1,1,1], "saturation": 1.05,
      "shadowTint": "#3a4a6a", "highlightTint": "#ffe4b8", "tintAmount": 0.12, "vignette": 0.22 },
    "zones": { "sunmeadow": {...}, "mossglen": {...}, "silverrun": {...}, "cindersteps": {...},
               "shrine": {...}, "emberwick": {...} }, "blendSeconds": 2.5 }
  ```
- Do: one TSL function `grade(color, uniforms)`: lift/gamma/gain per channel, saturation via
  luma mix, split-tone by luma, vignette from screen UV. All values are `uniform()`s; the game
  lerps them toward the current zone's set every frame (`blendSeconds`). Apply after tone
  mapping, before SMAA.
- Check: screenshot Sunmeadow and Mossglen at 12:00; mean saturation (HSV S over the frame)
  must differ by ≥ 0.08 between the two, and neither frame's mean luma may exceed 0.72.

### A3 Noon exposure and fog
- Files: `data/daynight.json`.
- Do: `sunIntensity` top stop 2.9 → 1.9; `exposure` at 30° 0.7 → 0.6; `fogDensity` at 20° and
  58° halved; `fogColor` at 22°/58° desaturated 30%. Re-tune `envIntensity` if the sky's PMREM
  brightens the ground again (it is very bright; 0.4 was measured right).
- Check: the noon Sunmeadow shot: mean luma ≤ 0.68 and the sky region (top 25%) mean blue
  channel ≥ 0.15 above red.

### A4 Blue hour, stars, moon
- Files: `src/world/sky.js`, `data/daynight.json`.
- Do: a second dome (`SphereGeometry(4400, 32, 16)`, `BackSide`, `MeshBasicNodeMaterial`,
  additive, `depthWrite:false`) whose colour is a gradient by view-direction elevation:
  `mix(horizonColor, zenithColor, smoothstep(0, 0.35, dir.y))` × `twilight` uniform, where
  `twilight = 1 − smoothstep(−1, −9, sunElevation)` × `smoothstep(2, −1, sunElevation)`. Stars:
  a point cloud (4000 `Points`, size by hash, twinkle by `sin(time·k+hash)`), opacity =
  `smoothstep(−4, −12, elevation)`. Moon: a disc sprite at the moon direction the sky already
  computes, with a `smoothstep` phase mask.
- Check: screenshots at 18.1 and 18.6: mean luma of the top half ≥ 0.06 at both; at 22:00 at
  least 200 pixels above luma 0.5 in the top half (stars).

### A5 Cascaded shadows
- Files: `src/world/sky.js`, `data/render.json`.
- Do: `CSMShadowNode` from `three/addons/csm/CSMShadowNode.js`; 3 cascades, `maxFar` 220,
  `mode: 'practical'`, map 2048; assign `light.shadow.shadowNode = csm`. Keep `PCFShadowMap`.
  Update cascades each frame with the camera. Remove the manual `span` box.
- Check: apprentice shadow at 4 m: the shadow's edge transition ≤ 6 px wide at 1080p; a hill
  at 150 m still darkens ≥ 0.1 luma relative to its lit side.

### A6 God rays, sharpen
- Files: `renderer.js`, `data/render.json` (`godrays: {enabled, intensity, samples}`, `sharpen`).
- Do: `GodraysNode` fed by the sun's screen position (project `sunDir·1000`), enabled only when
  sun elevation is 2–25°, intensity ramped by elevation; `SharpenNode(0.2)` last.
- Check: Mossglen at 17.4 shows ≥ 3% of pixels brighter than the same frame with god rays off.

### A7 Frame budget
- Files: `src/world/grass.js` (frustum + LOD, see D1 — do the frustum part now), `forest.js`
  (name patch), `src/render/stableSkinning.js` (extend to instanced buffers), `main.js`
  (pre-warm), `core/debug.js`, `data/render.json` (`debugDefault:false`, `devKeys:false`).
- Do:
  - Grass: instead of a camera-centred square, place blades in a trapezoid in camera space
    (the frustum on the ground plane): `cell = origin + forward·row·spacing + right·(col − N/2)·
    spacing·(0.4 + row/N)`. Same blade count covers only what is seen; then halve `radius`.
  - Forest: find why each chunk gets its own vertex program (diff two `programs.vertex` entries
    as `scratchpad/shader-diff.mjs` did); it is the `NodeBuffer_<id>` naming again or the
    instance count baked in. Patch by name like `stableSkinning.js`.
  - Pre-warm: at boot, behind the boot screen, `buildCreature(id)` for every species, add all
    to the scene at the camera's feet, render one frame, remove. Same for the arena/VFX.
  - Move `buildHeightfield` and `buildSurfaces` into a Worker (`src/world/worker.js`,
    transferable Float32Arrays). Boot target ≤ 2.0 s.
  - Debug overlay off by default; L and F only when `?dev` is in the URL.
- Check: `game.bench(120)` in Emberwick at 1904×935: p95 ≤ 16.7 ms; boot `timings.total`
  ≤ 2000; `programs.vertex.size` ≤ 60; first `debugBattle` open frame ≤ 100 ms.

---

## Phase B — one stylized surface model

### B1 `src/render/stylized.js`
- Exports `stylizedMaterial({ kind: 'physical'|'standard', outline: bool, ...opts })` that
  returns a node material with these nodes wired:
  - Diffuse ramp: replace lighting via `material.lightsNode`/a custom `LightingModel`
    subclassing `PhysicalLightingModel` and overriding `direct()`:
    `ndl = dot(normal, lightDir)`; `band = smoothstep(0.35−0.08, 0.35+0.08, ndl)·0.7 +
    smoothstep(0.65−0.08, 0.65+0.08, ndl)·0.3`; diffuse = `lightColor·band·albedo`.
  - Warm/cool: `albedo·mix(coolTint, warmTint, band)` with tints as uniforms fed from
    `daynight.json` (`warmTint` by elevation ramp, `coolTint` = sky ambient).
  - Rim: keep creatureKit's Fresnel; expose `rimColor`, `rimStrength` uniforms.
  - Specular: keep GGX but multiply by `specularScale` uniform (default 0.35); fur/hair kinds
    get an anisotropic stretch via `normal` perturbation along a tangent uniform.
  - Painted texture: `brush(worldPos, scale, dir)` = `mx_worley_noise_float(p·scale)` warped by
    `mx_noise_float` along `dir`; multiply albedo by `0.92 + 0.16·brush`. Use it for plaster,
    bark, rock, ground and creature skin.
- Outline: `OutlineNode` from `three/addons/tsl/display/OutlineNode.js`, selected objects =
  creatures + apprentice, edge thickness 1.5 px, colour = darkened albedo (multiply 0.35), not
  black. Alternative if OutlineNode is too costly: inverted-hull back-face mesh per SkinnedMesh
  with `positionNode = positionLocal + normalLocal·thickness` (thickness scaled by view depth).
- Check: `checks/b1-style.mjs`: one screenshot at 17.4 of the lineup with a cottage behind;
  no pixel region on a creature body has specular luma > 0.95 (no chrome); outlines present
  (≥ 1% of creature bounding-box pixels are ≤ 0.2 luma at edges).

### B2 Migrate materials
- creatureKit, apprentice, buildings/village, trees (bark + leaves), terrain, river (keep
  its own but pass through the grade), vfx (unlit — leave).
- Check: `programs.fragment.size` grows by ≤ 8; frame budget holds.

---

## Phase C — creatures v3

### C1 SDF bodies
- Files: new `src/art/sdf.js`, `src/art/sculpt.js`; each plan gains a `body(spec)` returning
  a list of SDF primitives; `creatureKit.sculptBody(prims, res)`.
- Do: SDF primitives `capsule(a,b,r)`, `ellipsoid(c,radii)`, `cone(a,b,r0,r1)`, `torus`,
  combined with `smin(a,b,k)` (polynomial, `k` = 0.08–0.2 m). Evaluate on a grid (48³, bounds
  from the primitives + margin) with the `MarchingCubes` addon (`three/addons/objects/
  MarchingCubes.js`) or a direct marching-cubes over the field (write it; 80 lines). Then 2
  Laplacian smoothing passes, `mergeVertices`, `computeVertexNormals`, skin with the existing
  inverse-distance weights (falloff 3). Vertex colours by `paint()` as now. Cache per species.
  Build cost target ≤ 40 ms per species (48³ = 110k samples; fine).
- Per plan, the primitives: serpent = a capsule chain along the spine + head ellipsoid + snout;
  quadruped = torso capsule + hump ellipsoid + neck capsule + head ellipsoid + muzzle + 4 leg
  capsule pairs + paw ellipsoids + tail chain; lowbody, moth, puff, mushroom likewise.
  Parts that stay meshes: eyes, horns, fins, wings, quills, plates, whiskers, collar, lantern.
- Check `checks/c1-bodies.mjs`: lineup close-ups (existing script) — for each species, count
  distinct connected surfaces in a silhouette mask of the body material only: must be 1.

### C2 Faces
- Files: `data/faces.json`, `src/art/face.js`, `creatureKit.addFace()`, `animator` hook.
- Data: per plan defaults + per species override: `mouth: {kind:'line'|'open'|'beak', width,
  y, z, teeth}`, `brows: {size, angle}`, `lids: {blinkEvery:[2,6], blinkMs:120}`,
  `pupilTrack: 0.2`.
- Do: mouth = a thin dark torus segment (line) or an ellipsoid cavity with a dark material and
  tooth cones; eyelids = a sclera-coloured half-shell over each eye that scales in Y for blink
  and tilts with `expression`; brows = small boxes on `brow` bones. Expression states in
  `data/faces.json` as bone poses (`idle, alert, hurt, angry, happy`); `creature.express(name)`
  lerps to the pose over 120 ms; the battle controller calls it on `hit`, `use`, `faint`,
  `sealed`, `level`. Pupils: per frame, rotate the eye bone toward a target (camera in the
  lineup/companion, the foe in battle) clamped to `pupilTrack` radians.
- Check: a close-up of Zephling shows a mouth region ≥ 60 dark pixels below the eyes; a 3 s
  capture at 10 fps shows at least one frame with eyelids ≥ 50% closed.

### C3 Skin patterns
- Files: `creatureKit.js` (`creatureMaterials`), `data/creatures*.json` (`skin: {pattern,
  scale, contrast}`).
- Do, in the shared stylized material, selected by a `pattern` uniform (int) so all species
  share one shader: `scales` (hex cells: `mx_worley` on a hex-warped `uv` from `positionLocal`
  projected along the body axis), `fur` (anisotropic streak noise + stronger rim), `chitin`
  (specularScale 1.2, cells), `smooth` (none), `stripes/spots` from `mx_noise` thresholded,
  colour = `mix(body, back, mask)`. Accent glow stays.
- Check: `programs.fragment.size` unchanged after adding all patterns (one shader).

### C4 Proportions pass
- Data only (`creatures.json`, `creatures-wild.json`): head ≥ 0.35 × body length, eyes ≥ 0.2 ×
  head, feet wide, one exaggerated feature. Judge in the lineup; record the pass in CLAUDE.md.
- Check: silhouette test with a fresh viewer (Arnav): ≥ 10 of 12 types guessed.

### C5 Motion
- Files: plans' clips, `src/anim/animator.js` (add `squash(bone, amount)` helper), battle
  controller (choose attack clip by move type).
- Do: idle = breath (chest scale Y ±3%) + weight shifts; hit = squash 0.85/stretch 1.1 for
  120 ms then recover; jump/attack anticipation (crouch 0.15 s before the lunge); clips named
  `attack-fire`, `attack-earth`, … per species with a generic fallback; head look-at bone
  driven each frame by `creature.lookAt(target, weight)`; idle variations: every 6–10 s play a
  `fidget` one-shot (ear flick, shake, sniff) chosen per plan.
- Check: `checks/c5-motion.mjs`: play `attack-fire` on Cinderlet and capture 12 frames; the
  root's Z travel must show a backward move ≥ 0.05 m before the forward lunge.

### C6 Vaelgrim and the finals
- New plan `guardian.js` (stag-wolf: quadruped v3 plan + antlers via `tube` splines + three chain
  loops with a `broken` flag each), spec in `creatures-wild.json`, stats + `surge` in
  `species-stats.json`. Final forms: silhouettes only — a `journal` entry renders a black
  side-view of Lung Wei, Gorrunn, Fenrekk built from the same plans at stage 3 sizes.
- Check: Vaelgrim builds in ≤ 60 ms and stands ≤ 2.6 m tall in the lineup.

---

## Phase D — foliage, terrain, water

### D1 Grass v2
- Files: `src/world/grass.js`, `data/vegetation.json`, new `src/world/trample.js`.
- Do: blade geometry = 5 segments, width curve `pow(1−t, 0.55)`, tip bent by `t²·bend`;
  clumping: `alive` × `smoothstep(0.3, 0.7, mx_worley(cell·0.35))`; root colour = ground
  texture sample at the blade's uv (pass `surfaces.albedo` layer by splat weights) mixed 60/40
  with the blade root colour; flowers: every 40th blade in meadow becomes a 3-quad flower head
  (colour from a per-zone palette); trample: a 128×128 R8 texture covering 64 m around the
  player, decayed 0.4/s, stamped by the apprentice, companion and wild creatures each step
  (CPU `Uint8Array` → `needsUpdate`), sampled to bend blades flat (`h·(1−0.8·trample)` and
  lean away from the stamp direction). LOD by `dist`: segments are baked at 5; drop `alive`
  for odd instance rows beyond 30 m and use billboarded 2-quad tufts beyond 30 m via a second
  cheaper instanced mesh.
- Check: in-view blades ≤ 160k (count `alive > 0` on the CPU side estimate = instanceCount ×
  live fraction from a readback of a 64-cell sample), Sunmeadow frame ≤ 14 ms median, a
  screenshot shows ≥ 200 flower-coloured pixels.

### D2 Trees v2
- Files: `src/art/trees.js`, `forest.js`, `data/vegetation.json`.
- Do: canopy = 24–40 leaf cards (quads, 1.2–2.2 m) placed on the clump spheres, oriented
  outward with random roll, with a procedural leaf-cluster alpha texture (64×64 RGBA
  DataTexture: 6–9 leaf blobs from noise, alpha-tested at 0.5, `alphaToCoverage` on);
  spherical normals per card from the clump centre; translucency: `emissive = leafColor·
  pow(max(dot(view, sun), 0), 4)·0.25`; trunks: `tube()` spline with root flare (3 root
  capsules) and 3–5 branch tubes toward clumps; variation: scale 0.6–1.4, colour hue ±0.03;
  far LOD: beyond 120 m swap chunks to a 2-quad cross billboard mesh with a baked
  orthographic side render of one shape (render-to-texture once at boot). Bushes: 3 card
  clumps 0.8 m, placed on `grass` splat at forest edges; ferns in `forest`; fallen logs
  (tube + branch stubs) and mushrooms (mushroom plan without a face) 1 per 400 m² in forest.
- Check: a Mossglen screenshot: canopy pixels have ≥ 3 distinct luma bands (card overlap);
  frame ≤ 16.7 p95; draw calls ≤ 400.

### D3 Terrain v2
- Files: `heightfield.js` (+worker), `surfaces.js`, `terrain.js`, `data/surfaces.json`,
  `data/hearthvale.json`.
- Do: thermal erosion (30 iterations, talus 0.6 slope) and 2 hydraulic passes (simple droplet
  model, 20k droplets) in the worker after `rawHeight`; keep roads/plazas/river carving after
  erosion. Rock strata: `strata` pattern gets 3 band scales and a moss layer painted on
  low-slope ledges (`smoothstep(0.55, 0.35, slope)` × height < 30). Cinder Steps: terrace
  risers exaggerated to 1.5 m with a 0.3 m lip; rust/ash tint by height. Snow tint above 45 m
  blended by slope. Far blend: `mix(albedo, macroColor(zone), smoothstep(120, 320, dist))`.
  All ground patterns go through the B1 brush.
- Check: Cinder Steps at 17.4: ≥ 4 horizontal luma discontinuities in a vertical scanline
  through the terraces; shrine and rim screenshots show ≥ 3 distinct hues.

### D4 Rocks
- Files: new `src/art/rocks.js`, `src/world/scatter.js`, `data/scatter.json`.
- Do: 8 rock shapes from SDF (3–5 ellipsoids `smin`, then `mx_noise` displacement, flat bottom)
  at 3 sizes; instanced per chunk; placed by `slope ∈ [0.3, 0.9]` or `rock` splat, plus river
  banks; physics cylinders for the two larger sizes. The Boulder gate = 5 large rocks in a wall.
- Check: ≥ 300 rocks placed; frame budget holds.

### D5 Water v2
- Files: `river.js`, `data/water.json`, `renderer.js` (SSR pass).
- Do: `rippleScale` 0.35 → 0.14, `rippleStrength` 0.12 → 0.06, foam only where `depth < 0.25`
  or near rock instances (pass rock positions as a small texture); reflection: `SSRNode`
  (`three/addons/tsl/display/SSRNode.js`) on the scene pass with metalness/roughness from the
  MRT, applied only to water via a mask (river writes 1 to a `mask` MRT target); if SSR
  costs > 2 ms, fall back to a planar reflector at the river's mean height. Refraction: sample
  the scene colour texture at uv offset by the ripple normal ×0.02, mixed by depth. Caustics:
  a scrolling `mx_worley` on the bed (add to terrain emissive where `riverMask > 0`, depth < 1).
  Waterfall at the source: a vertical ribbon with the river shader, faster flow, plus a mist
  particle emitter. Wade ripples: rings around the apprentice when `splatAt().sand > 0.3` and
  the feet are below water.
- Check: Silverrun at 12: the water region's mean luma ≤ 0.6 and hue within 20° of the deep
  colour; at least one 40×40 region of the river shows the tree line inverted (reflection).

---

## Phase E — a lived-in world

### E1 Props kit and scatter
- Files: new `src/art/props.js` (barrel, crate, stall, banner, sign, brazier, column, chain,
  laundry line, flower box, stepping stone), `data/props.json` (placements per zone, in the
  `emberwick.json` style), `scatter.js` handles auto-placed ones (signposts at road forks from
  `hearthvale.roads` endpoints; stepping stones along the river where it crosses a road).
- Check: Emberwick square shows ≥ 12 prop instances; the square's ground is a `cobble` layer
  (add to `SPLAT`? no — paint `road` with a `cobble` pattern variant selected by plaza mask).

### E2 Smoke, fire, light
- Chimney smoke: 1 emitter per chimney (the vfx particle pool, grey, slow rise, wind drift).
  Braziers on Cinder Steps reuse the hearth flame. Fireflies in Mossglen at night: 200 points
  with sine drift and blink. Butterflies in Sunmeadow by day: 60 two-quad flappers on random
  walks. Birds: 3–5 flocks of 8 boids over meadows; a flock flushes when the player enters
  4 m of a ground-resting flock.
- Check: standing still 20 s in Emberwick at day: ≥ 3 moving things in frame (diff of
  consecutive screenshots shows ≥ 3 separate changed regions > 100 px).

### E3 Villagers and dialogue
- Files: `src/actors/npc.js` (apprentice rig with `data/npcs.json` colour/height variants),
  `src/ui/dialogue.js` + CSS, `data/dialogue.json`.
- Do: 3 villagers with idle loops (sweeping, sitting, leaning) and a 2 m interact radius; E
  opens a dialogue box in the Seal Card style with a portrait (a render-to-texture of the NPC
  head) and 1–3 lines; quests in G3 hang off this.
- Check: pressing E near the innkeeper opens the box; Escape closes; the player is frozen
  meanwhile and unfrozen after.

### E4 Ruins, shrine, gates dressing
- Mossglen: 6 fallen columns and 2 standing ones with a seal ring; Cinder Steps: iron rails
  along terrace edges, braziers every 30 m on the cliff road; Shrine: a raised dais (lathe),
  4 pillars, 3 chain runs to the dais, the broken seal ring above; gates: brambles (thorn
  tubes, `grass` splat mask), boulders (D4), the gust bridge gap (chasm exists).
- Check: shrine screenshot at 17.4 shows ≥ 3 distinct structures above the ground plane.

### E5 Creatures respect the world
- `wild.walkable` and `companion` also test `physics.ray` down + a short horizontal ray
  against static colliders; treat a hit within 0.6 m as blocked. Battle: `arena.anchor` tests
  the camera arc at 5 points; if any is blocked, shift the arena 2 m along the axis away from
  the blocker and retest (max 3 tries).
- Check: spawn 10 creatures in Emberwick with `spawnAt`, simulate 60 s with `loop.advance`;
  none ends inside a building footprint (`village.footprints`).

---

## Phase F — weather, sky, sound

### F1 Weather state machine (fixes Scaldrin)
- Files: new `src/world/weather.js`, `data/weather.json`, `main.js` (`game.weather` becomes
  `weather.state`), battle context reads it.
- Data: states `clear | overcast | rain | mist`, per-zone weights, `minutes: [15, 25]`,
  transition 20 s. Rain: 6000 GPU particles (a streak instanced mesh under a 40 m box around
  the camera, positions from a hash + time, wrapped), wet ground: terrain `roughness·(1−0.5·
  wet)` and a darker albedo, water ripple strength ×2, grade darker/desaturated, sun
  intensity ×0.5, fog ×1.6. Mist: fog ×2.2 and a low ground fog plane. Cloud shadows: a
  scrolling `mx_noise` texture multiplied into the sun's contribution (a `shadowIntensity`
  trick: multiply `directLight` in the stylized lighting model by the cloud sample).
- Check: `weather.force('rain')`, then a Cinderlet at 13 with `winsRain: 2` wins a battle →
  `evolve` event to Scaldrin. And with the machine running at ×20 speed, rain occurs within a
  simulated 20 minutes.

### F2 Ambience and music
- Files: `src/audio/ambience.js`, `src/audio/music.js`, `data/audio.json`.
- Do: ambience beds per zone/time from filtered noise + LFOs (wind, birds = short sine chirps
  with random intervals, crickets = 4 kHz pulses, river = band-passed noise scaled by distance
  to the river polyline); music: generative — per zone a scale (E minor pentatonic matches the
  chimes), a 4-bar chord loop, a melody voice walking the scale with rhythm templates, a pad,
  a soft drum (noise bursts) only in battle; crossfade on zone/battle change over 3 s. Footsteps
  by `splatAt` (grass = soft noise burst, road = click, sand = hiss) on stride keyframes;
  creature calls: formant synth (2 bandpass filters over a sawtooth, pitch by 1/height) played on
  `use`, `hit`, `faint` and on wild `react`.
- Check: an `AnalyserNode` reads non-silence in explore and a different spectrum centroid in
  battle; footstep count over 5 s of walking ≈ stride count ± 1.

---

## Phase G — battle juice, screens, content

### G1 Move VFX and camera
- Files: `src/battle/vfx.js` (sprite particles: `Points` with a procedural 64×64 soft-disc /
  spark / leaf atlas; ribbon trails as a strip mesh following a spline), new `src/battle/
  moves-vfx.js` mapping move type → recipe in `data/movefx.json`, `arena.js` (camera cuts).
- Recipes: fire = a ribbon coil around the target + ember sprites + orange light flash; water
  = a sheet (curved quad with the river shader) sweeping through + droplets; grass = leaf
  sprites in a spiral + a root decal; wind = 3 slash arcs (ribbons) + dust; earth = a crack
  decal (a quad projected on the ground with an SDF crack texture) + rock chunks; void = a
  dark smear (negative-blend sprites) + a purple flash; origin = 3 light beams.
  Camera: on Perfect, cut to a 0.35 s low three-quarter close-up of the attacker then back;
  on Surge, an orbit cut; on seal, follow the card; 120 ms `timeScale 0.25` slow-mo on
  Perfect (the loop gets a `timeScale`); dust puffs at feet on lunges; victory pose clip.
- Check: a scripted battle with `autoGrade='perfect'` captures a frame within 100 ms of `hit`
  showing ≥ 500 pixels of the move-type colour near the target; the camera position differs
  by ≥ 1 m from the anchor during the cut.

### G2 Screens
- Files: `src/ui/title.js`, `pause.js`, `settings.js`, `hud.js`, `map.js`, `menus.css`,
  `data/settings.json` (defaults), `save.js` (settings persisted separately).
- Title: the valley at dawn from the fly cam with a slow drift, the seal ring drawing (reuse
  the boot SVG), New Game / Continue / Settings. Pause (Escape): resume, journal, settings,
  title. Settings: master/music/sfx volume, timing assist (grants Resonant when the press is
  within 2× the window), reduced motion, resolution scale (0.6–1.0 via `setPixelRatio`), key
  remap (records the next key for an action, writes `controls` overrides to the save). HUD:
  zone name banner on entry (2.5 s), party bar (4 seals with HP arcs), Seal Card count, a day
  dial; a map (M): a canvas drawn from the heightfield heights + splat colours + zones, with
  the player, waystones and gates marked. Gamepad parity in every screen.
- Check: each screen opens and closes via keyboard and via the simulated gamepad code path;
  a remapped key works in explore; timing assist turns a 720 ms press into `resonant`.

### G3 Content
- Gates: `src/world/gates.js` — a gate is a physics collider + prop cluster; near it, if the
  party has the type, E plays the ability (Burn: the brambles catch fire and shrink; Smash:
  boulders crack and fall; Gust: a wind bridge of particles appears and the apprentice is
  carried across on a spline) and the gate's `flags` entry is set. Waystones: E heals, saves,
  and lists other visited waystones to travel to. Vaelgrim: a scripted battle at the dais,
  `foes: [vaelgrim]` with phase HP thresholds (66%, 33%) firing `phase` events: a chain snaps
  (mesh part hidden + VFX), stats rise, a new intent set. Not sealable; winning `calms`
  (custom end text) and sets `flags.guardianCalmed`; the epilogue: a 20 s dawn fly-over with
  text cards, then the title. Quests: 3 villager errands (find X creature, seal Y, bring Z back)
  tracked in the HUD. Nicknames in the journal. Storage at the lodge only (walk to it).
  Balance: run `scripts/sim-battles.mjs` (new; the engine in Node, 200 fights per matchup at
  parity, random timing at 50% resonant) and tune `species-stats.json` until median turns are
  3–5 and no wild species wins > 65% at parity.
- Check: from each egg, a scripted run (`checks/g3-slice.mjs`) reaches `flags.guardianCalmed`
  using only game actions (`debugBattle` allowed for fights, gates opened by the real ability
  path) in ≤ 6 minutes of simulated time.

---

## Files this plan creates or rewrites (for orientation)
```
src/render/   grade.js  stylized.js  (renderer.js rewired: smaa, grade, godrays, ssr, sharpen)
src/world/    worker.js  weather.js  scatter.js  trample.js  gates.js  (sky, grass, forest,
              terrain, river, heightfield, village updated)
src/art/      sdf.js  sculpt.js  face.js  rocks.js  props.js  plans/guardian.js
src/actors/   npc.js
src/audio/    ambience.js  music.js
src/battle/   moves-vfx.js  (vfx, arena, controller updated)
src/ui/       title.js  pause.js  settings.js  hud.js  map.js  dialogue.js
data/         grade.json  faces.json  scatter.json  props.json  npcs.json  dialogue.json
              weather.json  audio.json  movefx.json  settings.json  (others updated)
scripts/      checks/*.mjs  sim-battles.mjs
```

## Pitfalls the last sessions hit (read before touching TSL)
- `.neg()` does not exist: `float(0).sub(x)`. Assignable varyings: `varyingProperty`.
- `vertexColor()` is vec4; take `.rgb`. `vec4(a.rgb, 1)` not `vec4(a, 1)` for a vec4 `a`.
- float32 textures are not filterable; use half floats.
- `aoPass.scale` is an exponent; never 0.
- Rapier: `world.step()` before any ray sees new colliders; nudge vertical rays off-grid.
- Per-species constants → new pipelines; uniforms and padded arrays only.
- Headless Brave viewport is 1904×935 at `--window-size=1920,1080`; clip shots to it.
- `game.loop.stop()` before `bench()` or the loop's own frames pollute the timing.
