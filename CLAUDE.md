# CLAUDE.md — Wildbond

Read this, `docs/GAME-PLAN.md`, `docs/ELEVATION-PLAN.md` (the gap audit) and `docs/HANDOFF-PLAN.md` (the task-level build plan) before proposing anything. Decisions here are settled.

## What this is
Wildbond (working title) is a monster-bonding RPG in the browser, set in the valley of
Hearthvale. It supersedes two earlier builds, which are kept only as references and must not
be copied from:
- `Desktop\MonsterRPG` — the Godot 4 original. Its **concepts** carry over.
- `Desktop\MonsterRPG3D` — a three.js rebuild of that game. Arnav rejected its map, UI and
  character on 2026-09-14 as "too similar to before", and asked for a complete revamp.

## Locked decisions (2026-09-14)

| Decision | Choice | Reason |
|---|---|---|
| Renderer | three.js **0.186.0 pinned exactly**, `WebGPURenderer` + TSL | WebGPU verified in Arnav's Brave (Chrome 153). TSL changes between releases, hence the exact pin. Falls back to WebGL 2 automatically. |
| Physics | `@dimforge/rapier3d-compat` **0.20.0** | Sculpted terrain needs slopes, steps, heightfield collision and a character controller. |
| Build | Vite 7, vanilla JS ES modules | Instant reload. |
| Audio | WebAudio, synthesized | No audio files ship. |
| UI | DOM + CSS, no framework | |
| Assets | **100% procedural, generated in code** | No downloads, nothing from either earlier build. |
| Combat | Turn-based, 1v1, party of 4, **Resonance timing windows** | Input matters every turn. |
| Encounters | **Visible roaming creatures with temperaments** | No random tall-grass encounters. |
| Types | 8 plain strings: fire water grass wind earth origin void neutral | Never an enum. Starters (fire/earth/wind) are neutral to each other on purpose. |
| Gates | Field abilities belong to a TYPE, not a species | Every gate must be openable from any starter. |

## Carried concepts (from the Godot design, by Arnav)
- Starter lines: Cinderlet (serpent → Chinese dragon, fire), Tuskit (calf → behemoth, earth),
  Zephling (cub → Fenrir, wind). Carried features: whiskers, tusks, chain.
- Branching evolution **earned by play, never rolled**, with the conditions visible in the journal.
- Seal Cards for catching. Cubic XP curve. The damage and catch formulas from `battle.gd`.

## Rejected — do not re-propose
- Reusing the map, UI, character, creatures or code from either earlier build.
- Low-poly flat shading. Quality comes from light, materials and post-processing.
- Babylon.js, Godot web export, Unity/Unreal, React Three Fiber (reasons in `docs/GAME-PLAN.md`).
- Random invisible encounters.

## Hard rules
- **No tunable number in a .js file.** Content and tuning live in `data/*.json`.
- Every stage ends playable, verified on the real GPU, and committed before the next begins.
  `node scripts/browser.mjs <check.mjs>` drives headless Brave on the RTX 3050 in a throwaway
  profile - that counts, and it leaves the browser Arnav is using alone (he stopped two sessions
  that drove his own tab). The Claude in-app browser does not count: it has no GPU.
- Verify with `game.bench()`-style synchronous timing: a backgrounded tab fires no
  `requestAnimationFrame`, so on-screen FPS reads zero there. Nothing gameplay-critical may
  wait on an animation frame.

## Layout
```
data/          all tuning and content (JSON)
src/core/      loop, input, modes, debug overlay
src/render/    renderer + post-processing
src/world/     terrain, zones, water, grass, scatter, sky, village
src/physics/   Rapier world + character controller
src/actors/    player, companion, wild creatures
src/art/       procedural geometry, rigs, creature builder
src/battle/    engine (pure logic), arena, timing, UI
src/audio/     synth
src/game/      party, evolution, save
scripts/       headless real-GPU checks (browser.mjs)
```

## Progress
- **2026-09-14** Plan written (`docs/GAME-PLAN.md`), published as an artifact.
- **Stages 1-3 DONE, verified in Brave, committed `374b095`.** Terrain, surfaces, GPU grass,
  forest, river, sky + day/night, the apprentice (walk 3.6 m/s, run 7.6 m/s, idle), follow
  camera, Emberwick village with night lighting. Whole frame 6.0 ms median / 10.6 ms p95.
- **Stage 4 IN PROGRESS** - creature builder (`src/art/creatures.js`: serpent + quadruped
  plans), lineup view on L, starter bases judged through three passes. Wild behaviour
  (`src/actors/wild.js`) and companion verified 2026-09-14: 5 spawns in 7 s at 47-72 m, levels
  in band, dusk-only species excluded by day; skittish creature went graze -> react -> flee;
  crouched approach from behind fired `ambush: true`.
- **2026-09-14 Stage 4 creatures committed.** 9 wild designs on four new body plans
  (`src/art/plans/`: moth, puff, mushroom, lowbody) sharing `src/art/creatureKit.js`; all 12 judged
  in the lineup (L, viewed from the lodge side). Lineup stall fixed (see measured facts). Lighting
  rebalanced (day environment 1.0 -> 0.4) and GTAO denoised after close-ups showed pale, grainy
  creatures. Known art debt: bodies are intersecting primitives (Cragmaw's head reads as two
  balloons); a sculpted smooth-blend pass is planned for Stage 8.

- **2026-09-14 Stage 5 core battles committed.** Pure engine (`src/battle/engine.js`, generator
  turns that yield events and timing requests; 16 Node tests, `npm test`), staged in the world
  where the encounter happens (`arena.js`: side camera, hit-stop, punch, trodden grass clearing),
  effects (`vfx.js`, one instanced particle mesh, warmed at boot), radial Seal Card UI
  (`src/ui/battle.js`), synthesised SFX from recipes (`data/sfx.json`). Verified in headless
  Brave: menu with effectiveness and foe intent, perfect strike and brace, a seal that held, and a
  charged defeat that heals the party and returns you to the hearth. Decisions: a good press
  lands the hit at the press, anything else at ring close, no press = plain at 690 ms; presses are
  graded by the key event's timestamp; the party is a stand-in trio (zephling, cinderlet, tuskit
  Lv5, `progression.debugParty`) until the Stage 6 egg prologue; foes have no Bond; fleeing
  leaves the creature in the world with an engage cooldown. Still to do in Stage 5: tuning pass
  from play, camera framing per creature size, a pause/settings path out of battle.

- **2026-09-19 Stage 6 committed (`7785e6c`)**: egg prologue, tallies, branching evolution with
  six middle forms, journal, localStorage save. Verified headless: hatch, night-win evolution to
  Duskmaw, reload keeps it. **Whole-project scan done; `docs/ELEVATION-PLAN.md` (Phases A-G)
  replaces Stages 7-8.** Build A (image) first, then B (stylized surface), then C (creatures v3).

- **2026-09-19 Phase A (image) committed.** SMAA + sharpen after an in-chain tone map
  (`renderOutput`, `pipeline.outputColorTransform=false`); per-zone colour grade
  (`src/render/grade.js`, `data/grade.json`); noon exposure/fog fix; twilight dome, stars and
  moon (`sky.js`); debug overlay and L/F keys behind `?dev`; creature shaders warmed in batches
  after boot; forest instancing hand-rolled (16 ms -> 5.5 ms); uniform buffers named by layout
  (557 -> 48 vertex programs). Check: `node scripts/browser.mjs scripts/checks/a-image.mjs`.
  Open: p95 at 1584x755 is 18-26 ms (noisy), 1080p budget needs Phase D grass LOD; CSM parked.

- **2026-09-19 Phase B (stylized surface) committed.** `src/render/stylized.js` + `data/style.json`:
  `stylize(material)` wraps the material's own lighting model so direct light follows a feathered
  two-step ramp with a sky-tinted cool fill (specular, sheen, shadows kept; one shared set of
  uniforms, so no new shaders); `brush()` paints Worley strokes on bind-pose position; inverted-hull
  ink outlines on creatures and the apprentice only. Applied to creatures, apprentice, trees,
  village and terrain. Lineup moved to the south half of the square (18 species, 3 rows).
  Check: `node scripts/browser.mjs scripts/checks/b-style.mjs`. Next: Phase C (creatures v3).

- **2026-09-19 Phase C1 (sculpted bodies) committed.** Body ellipsoids and tubes carry a distance
  description (`src/art/sdf.js`, kept in sync by a patched `BufferGeometry.applyMatrix4`); the kit's
  `assemble` blends them with a smooth minimum and re-meshes one surface with naive surface nets
  (`src/art/sculpt.js`), colours and skin weights taken from the nearest original pieces, cached per
  species. Thin pieces (ears, speckles) stay separate. 8-32k triangles per creature. Check:
  `scripts/checks/c1-bodies.mjs`. Next: C2 faces.

- **2026-09-19 Phase C2 (faces) committed.** `src/art/face.js` + `data/faces.json`: eyelids that blink
  every 2-6 s, brows, and a smile/open mouth, all small meshes parented to the head bone (no extra
  skinning). The mouth is seated on the sculpted skin by a ray cast from in front of the face, so
  one number per plan (how far below the eyes) places it. Expressions idle / alert / angry / hurt /
  happy / faint; battles drive them on use, hit, faint and level-up. Outlines now on bodies only.
  Check: `scripts/checks/c2-faces.mjs`. Next: C3 skin patterns, C5 motion.

- **2026-09-19 Phase C5 (procedural motion) committed.** `data/motion.json`; in `buildCreature`:
  breathing, a squash-and-stretch spring on the root bone's scale (no clip animates scale, so it
  never fights a clip), a fidget hop at rest, and a head look-at layered after the clip. Battles
  kick attack/hit/level; combatants watch each other; lineup creatures watch the camera. The
  look-at restores the clip pose first when a clip does not key the head (else it accumulates).
  Check: `scripts/checks/c5-motion.mjs`.

- **2026-09-19 Phase C3 (skin patterns) committed.** Scales (Worley cell borders), fur streaks, spots
  and stripes, all computed in the one creature body shader and weighted by per-species uniforms
  (`style.patterns` in `data/style.json`), on bind-pose position. Spec objects get `id` stamped once
  in `creatures.js` - never spread a spec into a new object: the spec object keys the per-species
  material and sculpt caches. Phase C remaining: C4 proportions pass, C6 Vaelgrim (moved to G3).

- **2026-09-19 Phase D1/D2 start committed.** Grass v2: rounded elliptical blades, Worley clumps,
  wildflowers (white/yellow/pink, more in the meadow), stylized light; more green in meadow tips.
  Trees: canopy normals bent further toward clump centres (`trees.canopyRound` 0.88) so a clump
  lights as one soft volume under the cel ramp. Measured: 17.8 ms median / 20.4 p95 at 1584x755.
  Remaining in D: trample trails, leaf cards, terrain erosion + terraces, rocks, water v2.

- **2026-09-19 Stutter fix committed.** Arnav saw 50 fps with a hitch every ~2 s. Causes, measured:
  (1) the sky's PMREM refresh made a new environment texture every 4 s, rebuilding every
  material (876 ms) - now renders into one reused target; (2) each species' first spawn built its
  shaders (150-200 ms, 3.9 s on a cold cache) because the boot warm-up called `gfx.render()`
  directly, which draws nothing (the scene pass draws once per LOOP frame). The warm-up now runs
  after `loop.start()` under the loading screen and waits for real loop frames
  (`drawnFrames`); creatures come from a pool (`takeCreature`/`releaseCreature` in creatures.js),
  and lids/open mouths are forced visible during warm-up. Live probe after: median 10.5 ms, p99
  15 ms, zero shader builds in play. Cost: warm-up takes ~28 s on a COLD shader cache (fresh
  profile), far less once the browser has cached pipelines. Unverified after this change: a full
  battle run (`scripts/checks/c5-motion.mjs` must wait for `timings.warm`).
- **D1 finished (2026-09-19, Opus):** Sunmeadow meadow blades moved to yellow-green (#3f5424/#a9c45a,
  greenInMeadow 0.72) and its grade softened - noon read as straw. Trample (`src/world/trample.js`):
  world-anchored WRAPPING 128x128 R8 texture over 64 m (no data shifting as the player moves), CPU
  stamp+decay per frame, blades flatten and lean down its gradient; decay 0.15/s (0.3 faded before
  a camera saw it). Grass LOD: dense layer within 14 m + a 0.34 m-spacing wider-blade ring out to
  32 m, crossfaded; `grass.mesh` is now a Group of both. Sunmeadow noon 15.4 -> 12.0 ms median.
  MEASURED: the laptop GPU sometimes runs throttled - the same view read 27 ms in one run and
  15 ms in the next. Always compare A/B inside ONE page session (scripts/checks/meadow-repeat.mjs
  alternates 5x), never across runs. Canvas readback returns zeros while the loop runs; judge
  colour from page.shot screenshots (scripts/checks/tone.mjs).
- **D2 part 1 - leaf cards (2026-09-19):** oak/birch crowns = solid clump shrunk to 0.78 + camera-
  facing leaf-cluster billboards (procedural 64px sprite, alphaTest, corner offsets spread along
  cameraWorldMatrix columns 0/1 in the vertex shader). Cards cast no shadow, collapse on the
  crown's far side (backCull) and beyond 70-95 m. MEASURED: the B1 `brush()` Worley is expensive
  per fragment - on alpha-cut cards it cost ~2 ms of a +2.7 ms total; without it cards cost +0.7 ms.
  Do not put brush() on high-overdraw surfaces; it is a suspect for terrain fragment cost too.
- **Brush baked (2026-09-19):** `brush(position, which, normal)` now samples a 256px tileable
  warped-Worley texture triplanar (3 reads) instead of a per-pixel 3D mx_worley (27 cells). A/B in
  one session: terrain brush cost 3.5-4 ms (Sunmeadow), canopy brush 3.5 ms (Mossglen). After:
  Mossglen 15.2 -> 10.4 ms, forest close-up 15.4 -> 10.5 ms, look unchanged in screenshots. Pass
  the normal in the SAME space as the position (bindNormal with bindPosition, normalWorld with
  world positions, default normalLocal). Checks c1/c2/c5 now wait for `timings.warm`.
- **Resting (2026-09-19, user bug "cant heal on campfire"):** it was never built. Now within
  `emberwick.rest.radius` of the hearth or a waystone, a prompt shows and E (`interact`) heals the
  whole party and saves (`game.rest()`). Waystone travel is still G3. Check: scripts/checks/rest.mjs.
- **D2 part 2 (2026-09-19):** sprite atlas (left leaf cluster, right fir tuft); pines get needle
  cards on each tier's drooping rim + half-way up (read as fluffy firs, not stacked cones); bushes
  (`variants.bush`, collider 0 = walk-through, cardDensity/cardGrow boosts) on the forest-edge band
  (forest splat 0.18-0.5 via new biome `maxWeight`) and sparsely in grass. 172 bushes. All cards
  together ~1.5-2 ms; frames 11-12 ms in forest views. MEASURED: with Arnav's own game tab open
  and the battery at 7%, the GPU sat in P5 at 922 MHz and headless frames read 100+ ms - check
  `nvidia-smi` (pstate, utilization) before trusting any timing. `d2-look.mjs` = screenshots only.
- **Grass rows fixed (2026-09-19, seen from the follow camera):** blade seeds used a float cell
  id up to 67M; above 2^24 floats step by 4, so neighbouring cells shared a seed and the meadow
  grew in ploughed rows. Ids now wrap at 2048 per axis (< 2^24). Any TSL `hash()` seed must stay
  under 16.7M. Judge grass from scripts/checks/grass-look.mjs (player camera), not the fly camera.
- **Project moved to `C:\dev\Wildbond` (2026-09-19, Arnav: "dont keep project in onedrive").** The
  Desktop is OneDrive-synced; OneDrive had grown to 21 GB committed memory, leaving 1.6 GB free, and
  WebGPU pipeline creation failed (`DXC compile failed with E_OUTOFMEMORY`) -> device lost, black
  screen. If headless checks go black or read 100+ ms, check free memory and `nvidia-smi` first.
  No GitHub remote yet: this folder is the only copy. Start: `cd C:\dev\Wildbond; npm.cmd run dev`
  (PowerShell blocks npm.ps1; use npm.cmd).
- **D3 (2026-09-19):** terrain rock detail normals are now triplanar like its albedo - top-only
  normals smeared cliffs into vertical 'wood grain' (shrine cliff). Moss on flat low rock ledges
  and snow on gentle ground above 44 m (`data/surfaces.json` moss/snow), no extra texture reads.
  **Erosion TRIED AND DROPPED:** particle hydraulic erosion on the 1 m heightfield (70k-160k
  droplets, 0.4-1.1 s boot) flattened the valley floor's small relief into sediment blotches, left
  a few spike/pit cells, and never cut readable gullies (needs ~10x the droplets = seconds of
  boot). Judge terrain shape with scripts/checks/d3-hillshade.mjs, not hazy in-game views.
- **D4 rocks (2026-09-19):** `src/art/rocks.js` - icosahedron cut by 7-11 random planes (big flat
  facets), squashed, flat base, flat-shaded, moss cap on up-facing facets. Rocks are forest
  VARIANTS (rockSmall/Medium/Large) so they reuse the hand-rolled instancing, chunk culling and
  colliders (rocks size the collider from the shape; small = walk-through). New biome keys:
  `slope` [min,max], `river` [min,max] m from the river centre line, `allowSand`, `maxSlope`.
  `trees.walls` places set pieces: the Boulder Gate = 5 large rocks across the road, tagged
  `gate: 'boulders'` for G3 Smash. 1109 rocks, +1-3 ms. c5 check now waits for battle entry
  (it raced and passed/failed by luck).
- **D5 water (2026-09-19):** river depth is now per PIXEL from the field height texture - the
  ribbon has only two vertices across, both on the banks, so the old per-vertex depth was negative
  everywhere (the river rendered as one flat shore colour). Refraction via viewportSharedTexture
  (bed shown through shallows, as emissive), caustic lines from the two ripple noises, foam edge
  and a churned pool, stylize(). Waterfall = a streaked ribbon laid over the slope above the
  source; river point [-93.9,-223.8] added so the channel is carved up to the fall. MEASURED:
  pow(1-|n1-n2|, k) went NaN (|n1-n2| reaches 2) = black blobs - clamp before pow. SSR skipped:
  the river is always seen at a glance angle under trees, and the env map + refraction read well.
- **Polish P1-P3 (2026-09-24):** P1 - the night sky's first draw froze ~100 ms at the first dusk;
  warm-up now also draws hours `render.warm.hours`; every audit spot's median is under 16.7 ms
  (the audit's 29 ms dusk was that hitch plus a throttled GPU). P2 - creatures already had a
  fresnel rim; the apprentice now gets one (`apprentice.rim`). P3 - apprentice v2: hood down, big
  head (0.158 m) with painted eyes/catchlights/brows/blush, hair cap + fringe + tuft, open blue
  jacket lined rust-red, cream shirt, belt/pouch/satchel strap. FIXED: `lathe()` gaps were centred
  on the LEFT side (start PI/2 + gap/2; lathe angle 0 is +Z) - the old cloak's opening was never
  at the front. Check: scripts/checks/p3-apprentice.mjs.
- **Polish P4-P5 (2026-09-24):** P4 battle staging - arena slides off house footprints and trees
  (`layout.clearRadius/treeClear`), small species scaled up to `layout.minHeight`, camera
  `camera.yawDeg` behind the side-on line. P5 - evolved quadrupeds get signature parts
  (galefang wind mane, duskmaw swept horns + back blades, mosstusk moss + sapling, boulderhide
  crag ridge), stage-1 heads x1.22 / eyes x1.12, Cinderlet's whiskers moved below the eyes.
  MEASURED: `Box3.setFromObject` on a creature reads ~114 m (face parts ride bones; skinned
  bounds are unposed) - use `creatureExtent(c)` from creatures.js. Checks: p4-battle.mjs,
  p5-creatures.mjs (side view; parts hide behind ears head-on).
- **Polish P6-P7 (2026-09-24):** P6 - river ribbon overhang 3 -> 10 m: it ended while the bank was
  still under the surface (a straight slab edge); now the depth fade + foam draws the shore. P7 -
  `src/world/fire.js`: crossed noise-flame ribbons, instanced sparks and smoke billboarded in the
  vertex shader (cameraWorldMatrix columns), replacing the cone. No new pipelines after warm-up.
- **Polish P8 done (2026-09-24):** `src/art/props.js` (barrel, crate, stacks, sacks, flower tub,
  stall, notice board, washing line) built with the buildings' `Kit` and merged into the village
  mesh - no new pipelines, one draw; `Kit.push(geo, surface, hex)` takes a colour override.
  Placements in `emberwick.clutter` relative to house footprints. Villagers (`src/actors/npc.js`,
  `data/npcs.json`): `buildApprentice({ palette, height, villager })`, turn to face you, E opens a
  dialogue box (player frozen; Esc/E through lines). ~23 draws each; hidden beyond drawDistance.
  Only jacket/pants/hair/skin/shirt cast shadows on characters now. MEASURED: when Arnav's own
  game tab is open the GPU sits at 96% and headless timings are useless - count draw calls
  (`renderer.info.render.drawCalls`) instead, or ask him to close the tab.
- **E2 ambient life (2026-09-24):** `src/world/life.js` + `data/life.json`: chimney smoke (houses now
  report `village.chimneys`), butterfly swarms in Sunmeadow, firefly swarms in Mossglen at night,
  bird flocks - one instanced mesh each, all motion in the vertex shader, ~0 ms (A/B). Spread
  evenly they were invisible; they live in swarms. FIXED: AO read a normal MRT target that every
  see-through quad overwrote -> a dark square behind each smoke puff/firefly. AO + denoise now
  rebuild normals from depth (`ao(depth, null, camera)`), no normal target at all. Fragment-stage
  reads of instanced attributes came out 0: compute per-instance fades with `varying()`.
  Villagers A/B ~1 ms in the square. Checks: e2-life.mjs, e2-cost.mjs.
- **E4 landmarks (2026-09-24):** `src/world/landmarks.js` + `data/landmarks.json`, merged on the village
  material (`village.material`): Mossglen colonnade with seal ring and fallen columns, shrine dais
  with 4 pillars (one fallen), 3 chains to the broken glowing seal, braziers every 30 m up the cliff
  road (small hearth fires), a leafy thorn thicket at the Bramble Gate (with colliders), and the
  broken Gust Bridge (abutment found by walking out to the chasm lip - the lip is ~12 m from the
  chasm centre line, not the nominal 7). Forests keep `hearthvale.clearings` open. Not done: Cinder
  iron rails. NOTE: a "hung boot" in checks was the dev server not running - curl it first.
- **E5 + a boot freeze (2026-09-24):** wild creatures and the companion test a knee-high horizontal
  ray (`src/actors/obstacle.js`, `behaviour.obstacles`); a steep-faced hit blocks (companion slides
  along walls). e5-respect: creatures entering houses 3 -> 0. FOUND ON THE WAY: `Loop.tick` clamped
  only large positive frame gaps; the first rAF after `loop.start()` carries a timestamp from
  before start (long boot frames), giving ~-2 s, so the sim (physics, input, creatures) sat frozen
  ~2 s after every load while rendering continued. Now clamped at 0. Also: Rapier rays see nothing
  new until a `world.step()` - checks that stop the loop must step physics once.
- **F1 weather (2026-09-24):** `src/world/weather.js` + `data/weather.json`: clear/overcast/rain/mist
  picked per zone every 3-7 min, 20 s blends. Drives sun/ambient/exposure, fog (a per-state FLOOR -
  the clear-noon density is so light that 7x of it was invisible), sky dome cloud cover, grade
  saturation (passed INTO grade.update's target - scaling the uniform after the grade eases
  compounded every frame toward grey), terrain wetness (darker, slightly glossier - x0.45
  roughness read as a mirror), and 7000 camera-box rain streaks in the vertex shader (~0 ms).
  `game.weather` is now the machine's state: a battle won in rain counts winsRain, so Scaldrin
  is reachable (f1-weather.mjs: 0 -> 1). `game.weatherSystem.force(name, instant)` for checks.
- **Budget watch (2026-09-25):** after E/F the village read 17.6 ms noon / 19.6 ms dusk with Arnav's
  GPU 43% busy elsewhere. budget-split.mjs (5 alternated pairs, medians) put the forest first
  (~6 ms in that view), point lights ~2 ms. Solid clumps under the leaf cards dropped to icosa
  detail 1 (`cards.clumpDetail`): forest 1.13M -> 0.79M tris, drawn twice (shadow pass), same look.
  Re-measure on a quiet GPU before more cuts; candidates: far billboard LOD for trees (D2), no
  shadow casting for trees beyond ~60 m.
- **F2 soundscape (2026-09-25):** `src/audio/soundscape.js` + `data/audio.json` on the Sfx context:
  wind/river/rain noise beds (river by distance to the polyline), birdsong by day, crickets at
  night, generative E-minor-pentatonic music (explore pad + plucks; battle 128 bpm with bass and
  drums, 3 s crossfade, darker at night), footsteps per stride coloured by the ground's main
  splat, formant creature cries (battle use/faint, wild `react`). f2-sound.mjs: explore rms
  0.012, battle centroid differs, 18 steps / 17.7 m. Headless audio needs
  `--autoplay-policy=no-user-gesture-required` (added to browser.mjs). Levels are untested by
  ear - Arnav should judge the mix.
- **G1 move VFX (2026-09-25):** `vfx.signature()` + `data/movefx.json`: per-type particle patterns
  from the shared pool (fire coil, water sweep, grass spiral, wind slashes, earth chunks, origin
  beams, void implode) plus a ground shockwave ring; Perfect/crit hits x1.5 and `arena.cut()` - a
  0.75 s close-up on the attacker (camera moved 3.9 m in g1-vfx.mjs), no new pipelines. Not done
  from the plan: ribbons/decals/sheet meshes, timeScale slow-mo (hit-stop covers it), seal-card
  follow cam. SEEN: the move-info card (bottom centre) sits over the foe - fix in G2 layout.
- **G2 screens (2026-09-25):** `src/ui/screens.js` + `data/settings.json`: title over a slow valley
  orbit (Continue / New game with an erase confirm / Settings; New game reloads straight past the
  title via sessionStorage), Esc pause (resume, journal, map, settings, save, save-and-title),
  settings persisted apart from the save (master/music/world/effects volume, render resolution,
  reduced camera motion = no battle cuts/punches), zone name banner on entering an area, M map
  drawn once from splat colours + hill shade with gates, rest spots and the player. Battle menu
  details now stack above the wheel (they covered the foe). AUTOMATION: checks open
  `/?notitle` (browser.mjs default) - pass `http://localhost:5180/` to test the title itself.
  Not done from G2: key remap, timing assist, party HP bar/day dial HUD.
- **G3 gates (2026-09-25):** `src/world/gates.js` + `data/gates.json`. Near a closed gate, a party
  creature of its type shows `E · <name>: Burn/Smash/Gust`: brambles (now their own mesh in
  landmarks.js, with colliders) burn and shrink away; the Boulder Gate's forest placements (they
  record their instance slots + colliders) shake and sink; the Gust Bridge raises a glowing arced
  wind bridge between the chasm lips, then E at either lip rides it across. `flags.gates` saves
  and is re-applied on load. g3-gates.mjs: all three open, roads clear, ride moves 29 m.
  Still open in G3: waystone travel, Vaelgrim + epilogue, villager errands, balance sim.
- **G3 Vaelgrim + epilogue (2026-09-25):** `src/world/guardian.js` + `data/guardian.json`. Vaelgrim (origin, quadruped,
  in creatures-wild.json but never spawned) sleeps on the dais; E within 13 m starts a battle 11 m off the dais
  (`wild:false, canFlee:false`). Engine `phases` option: HP share <= at -> `phase` event, `monster.boost` multiplies
  atk/def/spd (HP untouched), moves swap; controller hangs 3 chains (Kit + village material, no new shader) and
  hides one per phase. Win sets flags.guardianCalmed, releases the dais creature, plays a 20 s dawn fly-over
  with cards, then the title. `screens.hideBanner()` fixes the zone banner freezing on screen during battles.
  Level 14 is untuned until the balance sim. Check: scripts/checks/g3-guardian.mjs.
  Still open in G3: waystone travel, villager errands, balance sim.
- **G3 waystones (2026-09-25):** five more waystones (landmarks.json `waystones.list`, one per zone, built with
  `buildWaystone` onto the landmark mesh, each with a 5 m hearthvale clearing). Walking within 9 m attunes one
  (`flags.waystones`, Emberwick attuned from the start). Resting at any waystone heals, saves, then opens
  `screens.travel()`, a list of the other attuned stones; travel places the apprentice 2.5 m off the stone and
  sets `player.cam.initialised = false` so the camera snaps there instead of sweeping across the map.
  Check: scripts/checks/g3-waystones.mjs. Still open in G3: villager errands, balance sim.
- **G3 errands (2026-09-25):** `src/world/errands.js` + `data/errands.json`. One errand per villager: Tobin =
  see a Rillfin (game.seen), Marra = seal a Glowcap (game.caught), Ysolde = fetch the ink crate at Cinder Steps
  (E by the crate). `errands.talk(spec)` returns the lines to show and advances `flags.errands` (active ->
  carrying -> done); rewards are Seal Cards. Tracker top-right, hidden in battle, refreshed after every battle.
  Check: scripts/checks/g3-errands.mjs. Still open in G3: balance sim (scripts/sim-battles.mjs) + g3-slice.
- **G3 balance (2026-09-25):** `node scripts/sim-battles.mjs` runs the engine in Node (200 fights per starter x
  wild matchup at the wild's zone level, 50% Resonant timing, strongest move 80% of the time) plus Vaelgrim vs a
  party of three at Lv 13. Tuned: bramblehog hp 66, mirebloom hp 70 def 68, rillfin hp 56 def 54, hollowmoth
  hp 58 atk 58 and Hollow Wail at 9 (was 8). Decision: a 2-turn median is accepted when the starter is super
  effective (at Lv 5-7 stats barely move HP; that fast KO is the type reward). Result: every matchup in 3-5
  turns otherwise, no wild over 65% (Hollowmoth 47% was 63%); Vaelgrim Lv 14 stays: 60-71% win for sloppy play,
  8-10 turns. Still open in G3: scripts/checks/g3-slice.mjs (egg -> guardianCalmed per egg).
- **G3 slice (2026-09-25):** `EGG=0|1|2 node scripts/browser.mjs scripts/checks/g3-slice.mjs` hatches, seals
  wind+earth, grinds via debugBattle (autoGrade resonant), opens boulders + gust bridge with E, rides it, wakes
  Vaelgrim; fast-forwards with loop.advance(0.1) + setTimeout(0) so promises settle. Moves between places are
  placeAt (stand-in for walking; the play-test bot must walk). Vaelgrim retuned hp 170 atk 66 (was 130/78: a
  3-turn boss). Results: cinderlet 5.6 min, zephling 5.1, tuskit 6.1 (lost once, won the retry). G3 done.
- **Creature plan (2026-09-25):** docs/CREATURE-PLAN.md (CD1-CD9). Decided: improve the procedural pipeline first
  (eyes, colour, fur, anatomy), then pilot one Blender-authored hero (Zephling) behind a decision gate. Local AI
  image-to-3D is out on 4 GB VRAM (TRELLIS.2 floor ~6 GB, Hunyuan3D-2mini ~5 GB); web AI 3D is reference-only.
- **Zephling redesign + Blender pilot (2026-09-26):** procedural passes (anime eyes via `spec.eyes`, fluff locks,
  head/snout shape, socks, tail tip, iron collar + swinging chain bone, matte `finish`, per-species `sculpt`,
  creature outline 0.009) approved by Arnav. Shell fur was tried and REJECTED by Arnav ("very weird"): removed.
  Blender 5.2.2 portable in C:\dev	ools (MCP add-on installed, telemetry off; scripts run headless instead).
  Pipeline: scripts/checks/export-creature.mjs (body glb + locks json) -> tools/blender/refine.py (voxel sculpt,
  face brushes, strand grooves, curve locks) -> tools/blender/bake.py (18k-tri mesh, 1k colour+normal bake,
  weights from the game body) -> public/models/<id>.glb; `spec.model` swaps the body in buildCreature, bound
  to the procedural skeleton by bone name. Eyes/face/chain stay procedural. Review: scripts/checks/review.mjs +
  scripts/sheet.py. Gotcha: a check's own import('/src/art/creatures.js') is a separate module instance - call
  preloadModels() there too. Waiting on Arnav's verdict (authored vs procedural) before other species.
- **Cinderlet + Tuskit authored (2026-09-26):** Arnav approved the Blender route for key creatures. Scripts are now
  per-species via `authoring` in creatures.json ({nose, surface: fur|scales, grooves}); run
  `sh tools/blender/rebuild.sh <id>` (dev server up). Serpent plan gained headShape/snout/eyeSpread/eyeForward,
  hornSize (swept horns), tailFlame (glow); quadruped gained stoneCap. Tuskit cheek tufts removed (outlined locks
  read as dark scribbles on a brown body). Next key creatures: the six stage-2 forms and Vaelgrim.
- **Concept-first redesign (2026-09-26):** Arnav: polishing the old designs was not enough ("only texture and detail
  improved"). New rule: each key creature gets 3 concept blockouts in data/concepts.json (dev-only, merged in
  creatures.js when import.meta.env.DEV), reviewed with scripts/concepts.py, before any Blender build.
  Cinderlet direction chosen: A "Hearth Newt" (lowbody plan: ember axolotl gills, kettle coals, raised chest,
  toes, tail flame) -> concept cinderlet_a2 under review. Its evolutions (Embercoil, Scaldrin) must follow.
- **Starters final (2026-09-26):** Arnav's picks: Zephling = the Blender-built version (unchanged); Cinderlet =
  Hearth Newt v2 (lowbody, authoring.surface 'none' = smooth skin); Tuskit = Pebble Calf (quadruped + pebbles,
  flap inner ears). Concepts promoted into creatures.json (name/line/stage kept). Next: redesign their six
  evolutions to match (Embercoil/Scaldrin must become grown newts), concepts first.
- **Blender skills installed (2026-09-26, Arnav approved):** ~/.claude/skills/blender-image-to-3d (MIT, donth77:
  reference image -> gated, measured build; scripts in its scripts/; set BLENDER_BIN=C:/dev/tools/blender-5.2.2-windows-x64/blender.exe)
  plus arjun988 guidance skills creature-artist, stylized-style, sculpting, retopology. Sources cloned in C:/dev/tools.
  Plan: use the image-to-3d gates (silhouette IoU, proportions, weight tests) for the Embercoil B / Scaldrin A builds.
- **Hand-built creatures (2026-09-26):** Arnav: no AI generators; hand-build in Blender from myth/legend/Pokemon/
  Aniimo inspiration, never real animals; keep the chibi game style. Pipeline: design brief in docs/designs/,
  tools/blender/designs/<id>.py (skin-modifier graph over the game skeleton so legs/feet/tail are one surface,
  blobs, brushes, fronds, paint(p,n)->colour or (colour, glow)) -> build_creature.py -> bake.py (colour, normal,
  glow maps) -> public/models. Glow map drives emissive in modelMaterial. Embercoil (Salamander Elemental) and
  Scaldrin (Steam Kappa) approved and live; their designs are the concept ids embercoil_b / scaldrin_a.
- **Evolution look rule (2026-09-26):** Arnav: mid-stage evos must look "a little cool", not baby-cute. Base
  forms keep big eyes + smile; stage 2 gets `faceIdle` (half lids, lowered brow, no smile, see face.js), smaller
  eyes (~0.8), a brow shelf instead of cheek puffs, a strong signature (tusks, crags), darker palette.
- **Roster rebalance (2026-10-10):** `scripts/sim-roster.mjs` reported 10 problems; now
  "Everything inside the targets". Fixes: (1) the check itself fought each pair ONE way, and only
  the player side picks its best move while the foe runs the engine AI - so it measured who was
  player (zenithowl read 99% against the type that counters it). `duel()` now plays both sides and
  averages; trust nothing from the old one-way numbers. (2) Single-type learnsets meant a counter
  type was an auto-loss (boulderhide 1% vs mosstusk): new neutral moves Headbutt (60, learned 16)
  for every species and Crash Charge (85, 18) for anything with an 80+ move, plus Duststorm (wind
  65) for the earth bulls boulderhide/airadon. Headbutt at 12 let a Lv12 wild one-shot a Lv5
  starter - keep it at 16. (3) Type multipliers softened 2.0/0.5 -> 1.7/0.65. (4) Stat trims
  (lindmaw, cragmaw, zenithowl) and lifts (thistlewisp, rillfin, emberfly, galeclock, boulderhide,
  galefang); mosstusk lost its earth coverage move. NOTE: four move slots means added moves push
  old ones out (a Lv30 zephling no longer knows quick-jab) - a learnset sort must keep each
  level's original order, or the UI's move order changes.
- **E1 wayside done (2026-10-10):** `src/world/scatter.js` places props from the map itself and
  merges them into the village mesh/material (one draw, no new shader): a signpost at every road
  junction (arms point along each road) and stepping stones where a road crosses the river. The
  crossing is now a FORD - `hearthvale.river.ford` raises the bed to 0.4 m under the surface over
  a 7 m radius, because the river is 3 m deep there and stones just drowned. Emberwick square is
  cobbled: `surfaces.cobble` reads the baked brush's cell field ONCE (no per-pixel noise) where
  the plaza's road layer is painted. Two gotchas: the painterly bake is domain-warped, so cobbles
  need `brushCells(xz, scale, 0)` (the unwarped bake) or the stones squirm; and the cell field is
  0 at a cell's heart, 1 at its edge, so joints are the HIGH values.
- **Do not edit watched source while a long headless check runs (2026-10-10):** editing main.js
  mid-run made Vite reload the page and killed a 6-minute g3-slice ("Inspected target navigated
  or closed"). Park source edits, or run the check first.
- **Guardian retuned (2026-10-10):** the rebalance softened type multipliers but `sim-roster`
  EXCLUDES vaelgrim from the round robin, so the boss silently got harder: a g3-slice run lost to
  it twice before winning, and a lone Lv13 lead won only 22-27%. New section 4b sims each starter
  lead at 13 vs vaelgrim at its own level (band 40-85%). Vaelgrim hp 170->150, def 80->72,
  atk 66->62, phase boosts 1.15/1.3 -> 1.1/1.2. MEASURED: raising its spd 58 -> 66 crossed a
  turn-order threshold and halved cinderlet's odds (50% -> 25%) - move boss speed in small steps.
  After: 43/52/83% and the egg-0 slice calms it on the FIRST try, 5.3 simulated minutes.
- **Guardian, honest numbers (2026-10-11):** section 4b first simmed vaelgrim at the PLAYER's
  level 13; it actually fights at `guardian.level` 14 with phase boosts, so the sim flattered the
  player (83% for zephling while a real slice run lost three times). `fight(a, b, level, foeLevel)`
  now takes the boss's own level. Retuned on the truthful numbers: hp 124, atk 57, def 66 (was
  170/66/80 before all this), boosts 1.1/1.15 -> solo lead 40/61/86% for cinderlet/tuskit/zephling.
  MEASURED: 6 points of boss HP swings those rates by ~13 points, and 60-fight samples swing 6, so
  4b runs 240 fights and tuning moves in steps of 2-3. Slice results, all FIRST-try boss wins:
  egg0 5.4 min, egg1 6.7, egg2 5.1. Egg 1 (tuskit, 6-turn fights) varies 5.8-6.7 min run to run
  because the bot's wild-encounter route varies - over 6 min there is route luck, not difficulty.
- **Polish round 1 (2026-10-11, review-then-fix on scripts/checks/audit.mjs shots):**
  (1) The apprentice's HAIR, not his face, was the problem: the follow camera shows the back of
  his head almost always and it was one smooth sphere - a bald brown ball. `apprentice.hair` adds
  7 overlapping back locks, a 5-lump ragged nape and a short tied tail with a scarf-gold band.
  (2) NIGHT was daylight-green under a red sky. Cause (found by toggling each light source at
  18.3, not by guessing): the sky's prefiltered ENVIRONMENT, `envIntensity` 0.22-0.28 below the
  horizon. Now 0.05-0.14 at night; dusk reads as silhouettes with the lantern pooling gold on the
  grass. Exposure and sun/ambient tweaks did nothing visible first - the IBL was the whole story.
  A/B in one session: the change costs 0 ms (16.8 vs 16.9).
  MEASURED: at 18.3 the sun is already 4.6 deg BELOW the horizon (night mode, moonlight 0.3), and
  audit frame times swing 12 -> 16 ms purely with the laptop's power state (GPU at 1147 of
  2100 MHz on battery) - always A/B inside one session before blaming a change.
- **Polish round 2 - camera (2026-10-11):** on the Cinder Steps the follow camera sat INSIDE the
  apprentice (the screen filled with his shoulder): a slope behind him pulled the ray hit short
  and the code allowed `minDistance * 0.5` = 1 m from his shoulder. Now minDistance is a hard
  floor and `camera.closeLift` (1.8 m) raises the camera as it is squeezed, so it looks down over
  him. TRIED AND REJECTED: a three-ray collision fan to catch trunks the centre ray slips past -
  it squeezed the camera at every trunk in Mossglen (near top-down through the whole forest),
  which is worse than the occasional trunk in frame. The note is in followCamera.js.
- **Polish round 3 (2026-10-11/12):** grass blades 0.058 m on an elliptical profile read as tulip
  leaves from the follow camera; now 0.040 m with `grass.taper` 0.85 and spacing 0.165 - it reads
  as grass AND costs less (narrower blades = less fill: grass is ~0.4 ms in the meadow view).
  Forest floor lifted (#67713f base) and day sky ambient warmed to #cfd9d2 at 1.0, because
  SHADED ground is lit by the hemisphere light alone and a cold blue sky made it read blue-grey.
  MEASURED while hunting that: at runtime `renderer.shadowMap.enabled = false` and
  `aoPass.scale.value = 0` DO NOT change the image (shadows and AO live in the compiled node
  graph), so those toggles are useless as probes - hide the caster meshes instead.
  Mossglen shadow floor TRIED AND DROPPED (2026-11-09): stylize()'s direct() can reach the light's
  unshadowed colour (`data.lightNode.baseColorNode` when `shadowColorNode` is set - verified it is,
  for every shadowed sun build) and add a share back as diffuse. It ran, cost 0 ms, and changed the
  Mossglen ground by <1% even at floor 1.0: the canopy casts no visible dappled shadow there, so the
  "dark because shadowed" premise is stale (cool.amount 0.34 + warm ambient fixed the darkness).
  Mossglen at 11:00 clear reads TEAL-GREY (ground mean RGB 32,62,58), from its grade's shadowTint
  #4f7a74 + the cool fill - judge that with Arnav before touching it. GOTCHAS found on the way:
  weather rolls per zone with 20 s blends, so a shot taken seconds after `placeAt` drifts toward
  mist/overcast - call `weatherSystem.force('clear', true)` and settle first; and a check can
  measure its own PNGs by passing them base64 to `page.eval` and averaging a 2D OffscreenCanvas
  (no PIL/numpy on this machine).
- **Companion keeps out of the water (2026-10-12):** it trailed into the river at the Silverrun
  bank. `Companion.slot()` now tries the other shoulder, then straight behind, skipping any spot
  where `wade()` is deeper than FOLLOW.maxWade. The test must use `halfWidth + water.overhang`:
  the water mesh overhangs the banks, so a spot that is "dry" by halfWidth alone is still visibly
  in the shallows.
- **NEXT:** every phase of `docs/HANDOFF-PLAN.md` (A-G) and POLISH-PLAN (P1-P8) is done, and all
  nine wild evolutions are built. Open: re-run `EGG=0|1|2 g3-slice` after any balance change (all three eggs verified 2026-10-11); C4 proportions pass (data-only, judge
  in the lineup). Optional leftovers: D2 (tube trunks, ferns, logs, mushrooms, far LOD), D3
  (Cinder riser lips, far macro colour), E1 extra clutter. Nothing else in the plans is unbuilt.
- 2026-11-09 start hour: a new game starts at 08:00 (daynight.startHour, was 16.9 = night ~1.5 real min after hatching). Emberflies (dusk) and night-win evolutions now come ~6 real minutes later; play-full/g3-slice set the hour themselves. Check: scripts/checks/start-hour.mjs.
- 2026-11-09 production build: play-full passes against `npx vite preview --port 4173` (pass http://localhost:4173/?notitle&quality=medium). dist is 260 MB, 168 MB of it public/models/forged - trim before any web release. Check bots must pick only affordable moves (Focus): S.best in play-full/g3-slice.
- 2026-11-09 forest floor: ferns, fallen logs, mushroom clusters are forest VARIANTS (src/art/floor.js, data/vegetation.json) drawn with the bark material - no new shader. A biome with `seed` uses its own RNG so new biomes never move existing trees/boulders. Variant `castShadow: false` skips the shadow pass; a shape returning `box` gets a yaw-turned box collider (logs). Moss on logs above normal.y 0.72 only: lower read as an all-green tube from eye level. Villagers say their own lines after a finished errand. Audit gotcha: placing the apprentice 2 m from the Cinder waystone squeezes the camera over it (intended closeLift, not a bug).
- 2026-11-09 terrain edges + far colour: a `curve` vertex attribute (ring-mean height minus vertex height, radius 1 m) drives riser lips (convex, beside rock, not on flat dome tops) and darker slope feet; far colour = two-octave noise picking cool/warm multipliers normalised to unit luminance (sRGB hex multipliers would darken the view), rising with camera distance. `game.terrainDetail` uniform (0/1) toggles both for A/B: 0 ms. Gotcha: a wide/low-threshold lip turned whole Cinder treads tan and gave meadow hollows sandy crater rims - keep the rock gate and flatTop fade.
- 2026-11-09 trees: trunks/branches are tube() geometry (trees.trunks in vegetation.json; roots radial 5 x 3 samples - richer settings added 460k triangles). Far LOD is per instance in forest.js's vertex shader, not chunk swaps: leaf clumps carry `centre`/`grow` and swell back from cards.shell to full size across cards.farFade (far crowns were 78% size and thin); bark carries `fade` (1 for variants with farCull) and shrinks past trees.lod.floorFade (Low 30-45, Medium 55-75, High 75-100). forest.js adds the attributes to any shape missing them so every geometry shares one shader (63 programs, unchanged). Measured: forest ~2.8 ms GPU at a Mossglen edge (was 2.2 before trunks/floor), 0.1-0.8 ms in open views. Trunk close-ups: scripts/checks/forest-cost.mjs picks an oak with nothing solid within 3.5 m of the camera (other picks put the camera inside a crown or bush).
- 2026-11-09 boot performance (measured, cold shader cache, headless): boot 4.9 -> 3.5 s, warm-up 34.5 -> 11.3 s. (1) The warm-up compiled the 21 dev-only concept blockouts too: it now warms creatures.js PLAYABLE_IDS (34). (2) Every species was SCULPTED (sdf.js/sculpt.js surface nets, ~340 ms each, 11.6 s total) and then useModel replaced that body with the authored glb: buildCreature now builds model species inside creatureKit `withoutSculpt()` (face parts move <= 18 mm; exportCreature, authored:false, still sculpts for the Blender pipeline). (3) heightfield grids + ground surface bytes run in src/world/genWorker.js (buildHeightfield(cfg, pre) rebuilds samplers over transferred arrays; src/art/surfaceBytes.js has no renderer import); heights/splat fingerprints and texture hashes identical. GLB parsing needs the main thread, so starting model loads early did nothing until generation left it. What remains of the warm-up (~10.8 s) is GPU pipeline compilation on a cold cache. Tools: scripts/checks/boot-times.mjs (timings + world fingerprint), warm-profile.mjs (CDP CPU profile by function/file), face-seat.mjs (face part positions to diff).

## Parallel workstreams - abandoned 2026-09-14
Three background agents (battle engine, audio, battle UI) produced nothing: two hit the usage
limit, one stalled. That work is done inline, in stage order; their reserved paths are free.

## Measured facts future sessions must not relearn
- Rapier 0.20 has no `updateSceneQueries`: rays see nothing until `world.step()`.
- A vertical ray exactly on a heightfield vertex can miss; nudge off-grid (`RAY_NUDGE`).
- Physics grid must match the render grid: 2 m physics under 1 m visuals disagreed by 0.77 m.
- TSL: no `.neg()` (use `float(0).sub(x)`); assignable varyings are `varyingProperty(type, name)`;
  `vertexColor()` is RGBA, so use `.rgb` inside `vec4(...)`.
- float32 textures are not linearly filterable without a device feature; heights use half floats.
- `RenderPipeline`'s final pass resets `renderer.info`, so draw-call counts read 1. Time frames with
  `device.queue.onSubmittedWorkDone()` (see `game.bench`) - that works in a hidden tab too.
- The first benchmark after boot includes pipeline compilation (measured 121 ms, then ~6 ms).
- PlaneGeometry winding: the river ribbon faced down and was culled until the indices were flipped.
- Boot is ~5 s, 3.3 s of it CPU texture/heightfield generation - move to a worker in Stage 8.
- No GitHub remote exists yet; commits are local until Arnav creates the repo (`gh` is not installed).
- `TaskStop` on an `npx vite` task kills the npx wrapper but the vite child keeps the port. Check
  `netstat -ano | grep LISTENING`, confirm the PID's command line, then `taskkill //PID <pid> //T //F`.
- Commit by explicit path while background agents are writing into the repo - `git add -A` would
  sweep in their unfinished files.
- **GPU pipelines are cached by shader text.** Anything that changes the WGSL per object compiles
  new pipelines synchronously (85-350 ms each on a cold cache). Three causes found and fixed for
  creatures: TSL constants (`color('#hex')`, `.mul(0.3)`) are inlined, so per-species values are
  `uniform()`s; the skinning bone array is sized by bone count, so skeletons pad to
  `render.skinBoneSlots`; and three 0.186 names each skeleton's bone buffer `NodeBuffer_<id>`,
  patched in `src/render/stableSkinning.js`. The 12-creature lineup went from 110 new vertex
  programs and a 30 s+ stall to 4 vertex / 5 fragment programs and one 2.5 s frame.
  Find the cause by diffing new `renderer._pipelines.programs` entries, not by guessing.
- InstancedMesh with <= 1000 instances bakes its count into a uniform-buffer array and has the
  same `NodeBuffer_<id>` naming, so every forest chunk has its own vertex shader (~370 vertex vs
  37 fragment programs at boot). A cold-cache boot, and first sight of new chunks, stall - Stage 8.
- The sky's PMREM environment is very bright: `envIntensity` 1.0 by day washed the valley pastel
  and made dark creatures look chrome. 0.4 by day (compared 1.0 / 0.4 / 0.25 side by side).
- GTAO needs the denoise node or skin reads grainy. `aoPass.scale` is an exponent
  (`pow(ao, scale)`); 0 gives `pow(0, 0)` artefacts, so never use it to switch AO off.
- SkyMesh goes near-black once the sun is below the horizon: sun elevation -1 to -6 degrees (about
  24 s of real time per day) looks brown-black whatever the light ramps say. Covered by the
  additive twilight dome (sky.js); tuned to a blue hour 2026-11-09 (daynight.json twilight zenith
  #1a3c9e, sunBias 0.75 - see its comment). The dome is ADDED over SkyMesh's leftover red, so a
  zenith colour reads redder than its hex: judge with scripts/checks/blue-hour.mjs means, not hex.
- Headless Brave with `--window-size=1600,900` has a 1600 x 755 viewport; clip screenshots to it.
- Every uniform-buffer array (`buffer()`, `referenceBuffer`) is named `NodeBuffer_<node id>` in WGSL, so
  each *object* with one compiles its own pipeline: skeletons AND InstancedMesh (<= 1024 instances
  use a uniform array sized by count). `src/render/stableSkinning.js` names them by type/length/group.
- three's InstancedMesh vertex path (uniform-array index + per-vertex `inverse(mat3)` for normals)
  cost the forest 16 ms for ~1 M triangles. Trees now carry `inst` (xyz + scale) and `yaw`
  attributes and place themselves (`src/world/forest.js`); chunk bounds are set by hand.
- `CSMShadowNode` (3 cascades) throws `AssignNode ... reading 'build'` at shader build in 0.186 with
  this scene; `render.shadow.cascades: 1` keeps the single map. Retry after a three upgrade only.
- A full-screen additive dome costs ~2 ms even when its colour is zero: toggle `visible`.
- TSL colours from JSON must go through `color(hex)`; `vec3('#hex')` emits invalid WGSL.
- Bench noise between headless runs is +-30%; compare A/B inside one run (`cost-probe.mjs` style).
- Tube and lathe pieces came out wound inward. Invisible with normal lighting, but a back-face
  outline hull then painted over the whole body. `part()` now flips any piece with negative
  signed volume and any piece whose normals point at its centroid (`orientOutward`).
- To restyle lighting without a custom material, wrap `material.setupLightingModel` and rescale
  `lightColor` inside the model's `direct()`; add a `customProgramCacheKey` suffix so the wrapped
  and unwrapped variants never share a cached program.
- The dev server does not survive a session: check `http://localhost:5180/src/main.js` before a
  headless check, and start `npx vite` in the background if it fails (a dead server looks like a
  boot that never finishes).
- Drive battles in checks with `game.debugBattle(species, level, opening)`, `game.battle.autoGrade`
  and `game.battle.autoChoose`; `game.battle.log` holds the event types played.
- The headless loop runs `requestAnimationFrame`, so `game.bench()` measures its own frames plus
  the game loop's unless the check calls `game.loop.stop()` first.
- Evolution tree (Arnav 2026-09-26): each starter branches into two mid forms, and each mid form has exactly one final form (level 26, docs/designs/finals.md). A final uses its mid form's skeleton, and `spec.scale` 1.25 grows it in game on the root bone.
- No AI 3D generators (Tripo, Hunyuan, SD): Arnav said no again on 2026-09-28. Every creature is hand-built in tools/blender/designs/*.py. Wild lowbody species share lowbody_common.py, which reads their exported bones.
- A hand-built body replaces only meshes on the body material. Accent/glow parts (lowbody crest, horns, gills, lily pad; puff filaments; mushroom spots; quadruped mane/horns/plates) still draw, so set them to 0/false when the sculpt carries them. `filaments` and `spots` now use `??` so 0 works.
- The headless game boot times out (5 min) while several Blender bakes run, so run review/export checks one at a time after the builds. The review camera now aims at a hovering creature's head.
- A check URL passed to `scripts/browser.mjs` must keep `?notitle` (the default URL has it): without it the title screen stays up, the egg screen never opens, the player is frozen and every world interaction in the check silently does nothing. `scripts/checks/play-full.mjs` now waits for `prologue.active` so that failure names itself.
- Long checks (play-full.mjs plays a whole game) must be served with `WILDBOND_NO_HMR=1 WILDBOND_PORT=5181 npx vite`: the Windows watcher fires change events for files nothing edited, and each one reloads the page out from under the run.
- Evolution with two earned branches (2026-10-12, Arnav chose this): the battle asks which path to take (`choose-evolution`, `Roster.evolutionChoices`), because the first-met branch silently won and most creatures meet a typeShare branch by default - with the day starting at 16:54 every Zephling became Duskmaw and Galefang was unreachable. Checks pick with `battle.autoEvolve`.
- **New machine (2026-10-17):** Lenovo LOQ, RTX 5060 Laptop 8 GB (Blackwell), i7-13700HX. Plan for what is left: docs/NEXT-PLAN.md (quality presets first, so 5060-level visuals never break weaker GPUs). First audit was on BATTERY and matched the old 3050 (village 17.3, dusk 18.0 ms) - re-measure plugged in before tuning anything.
- **Finals v2 (Arnav, 2026-10-23):** final forms must look grown up and majestic, not like their mid form scaled up - this REPLACES the 2026-09-26 rule "a final uses its mid form's skeleton". Myths/line identities in docs/designs/finals.md stay. Plan: docs/FINALS-PLAN.md (silhouette overlap with the mid form <= 60%, new dragon body type, grand quadruped proportions, pilots Lunavore + Salamagnus before the rest).
- **Finals v2 decisions (Arnav, 2026-10-23):** followers stay FULL size in the world (fix the world around them, do not shrink them); Zenithowl FLIES (hover + wing beats); pilot order open (Lunavore, Salamagnus); wild finals get a lighter pass afterwards (F7).
- **Lofted bodies (2026-10-23, after Arnav: "the body is made up of circles"):** build_creature.py has `lofts(ctx)` - smooth tubes swept along a path with a changing elliptical section (parallel-transported frame). fenrir_grand.py (wolf finals) and lung_grand.py (dragon finals) build torso, legs, muzzle and tail from lofts THROUGH THE SKELETON BONES, so new proportions in data give a matching body. Ellipsoid piles (wolf_common, dragon_common) are the old way - do not extend them. Concepts are judged as Blender clay renders (tools/blender/compare.py), not procedural blockouts: the procedural kit is chibi-only (a bigger `snout` ball swallows the eyes, eyeSize < 0.7 sinks them).
- **Lunavore pilot built (2026-10-24):** Arnav picked concept B (Moon Hound) with C's chest. creatures.json lunavore now has its own skeleton (hip 0.72, carriage 0.45, tailSet 0.55, gait stately) at scale 1.35 (not 1.6: the frame itself is bigger), designs/lunavore.py is a fenrir_grand variant. Big companions (length x scale > 0.9 m) walk ALONGSIDE the apprentice (companion.js FOLLOW.bigFrom): trailing behind, a full-size final stood between him and the camera. bake.py bakes on the GPU (OptiX); rebuild.sh caps Blender at 8 CPU threads.
- Forged creatures (Arnav, 2026-10-28): current models are 'kiddish'; revamp starter lines with mesh-forge (C:\Users\Arnav\Projects\mesh-forge) from SDXL concept images, keep old models on the side (public/models stays, new go to public/models/forged/, ?models=legacy). Keep the GAME skeleton + clips (bind game.glb to it), not mesh-forge's rig. Plan: docs/FORGE-PLAN.md. Supersedes 'hand-built, no AI generators'.
- Concept art (2026-10-28): every concept board is tailored to Arnav's picks - read docs/ART-PICKS.md first and update it after each pick. One house style: tools/concepts/sdxl.py STYLE.
- Concept turnarounds: for the 5 decided creatures use Arnav's own front/side/back views in assets/concepts/views/ (Hunyuan3D-2mv) instead of Era3D-generated views (2026-10-28).
- Concept picks: queue all boards in one job; Arnav picks all at once; finish with tools/concepts/finish_picks.py (2026-10-28).
- Kaggle forge test (2026-10-29): tools/kaggle notebook runs Hunyuan3D-2 single view + 2mv multi-view + Paint turbo on Kaggle T4; pins diffusers 0.35.2 / transformers 4.57.6 (Kaggle's newer ones break the paint code; 4.44.2 has no py3.13 tokenizers wheel). Tuskit: laptop 9.7 min vs Kaggle 20 min (incl. ~4 min setup); same shapes, so Kaggle is for running in parallel, not for quality.
- Kaggle full forge (2026-10-29): tools/kaggle/make_full_notebook.py runs the laptop's exact mesh-forge (kit dataset = meshforge/ + forge.py + forge_creature.py + prep_inputs.py cut-outs) on Kaggle T4 x2, two creatures at once (peak RAM 25.7 of ~31 GB): 2mv shape + Paint 2.1 + face detail + 15k game asset; laptop then only rigs. Parity checked on Airadon (same faces/tris/head, renders match). Needs CUMM_DISABLE_JIT/SPCONV_DISABLE_JIT=1, an fpsample stub (no py3.13 wheel), and Paint 2.1 + P3-SAM in separate processes (both ship 'utils'). Times: laptop 10.2 min/creature, Kaggle ~17 min/creature per GPU.
- Texture/face fixes (2026-10-29): Paint 2.1 maps are remapped matte in mesh-forge paint21.py (roughness 0.55-0.95, metallic 0; it rendered as glossy plastic); Kaggle/laptop paint uses MESHFORGE_PAINT_VIEWS=9. P3-SAM's automatic head was wrong (Salamagnus's chest, all of Airadon), so heads are hand-picked per creature in tools/kaggle/prep_inputs.py HEADS -> face/head.json. blender_face_merge now shifts brightness only (per-channel matching turned faces cyan). Multiple reference images don't help: Paint 2.1 only conditions on the first. 768 px paint stalls on the laptop's 8 GB; on Kaggle it gives crisper trim and no smeared blotches (~20 min/creature incl. face), so Kaggle repaints use MESHFORGE_PAINT_RES=768 (kernels wildbond-repaint768a/b). Repaint existing shapes with forge_creature.py --repaint / make_repaint_notebook.py.
- Face mirroring tried and dropped (2026-10-29): copying the visible half of the face onto the hidden half (vertical symmetry plane fitted to the head mesh) picked wrong planes on 3/4-pose heads and blotched the far side; with 9 paint views + the hand-picked head the far side is already painted properly. Review heads from 4 sides (0/90/180/270) before accepting a creature.
- 2026-10-29: meshforge/symmetry.py cleans shapes before paint (drops fragments, mirrors across the searched midline only if body score <=0.03 AND head score <=0.08, else leaves as is: Galefang's turned head got a doubled muzzle). No seam smoothing (averaging/Taubin made ridges). Messy backs come from Era3D views, not paint: rebuild finals from front/side/back views (Gemini cells or SDXL sheets like the starters).
- 2026-10-29: Projecting the input views (front/side/back) onto the painted texture was tried and dropped: the Hunyuan mesh doesn't line up with the drawings (Cinderlet got double eyes and dotted speckle). Backs/sides get fixed by symmetric shapes (symmetry.py) + repaint, not by projection.
- 2026-10-29: Arnav: no Gemini views for the finals; the pipeline must make its own. Don't retry MV-Adapter views (rejected 2026-10-25 in mesh-forge: wings detach, tails flatten). Next candidate: single-image Hunyuan 2.1 from the concept + symmetry.py.
- 2026-10-29: docs/CREATURE-RECIPE.md is the creature-making rulebook (choices + evidence, mistakes + fixes, per-creature decisions). Read it before making or fixing any creature; update it whenever a choice or lesson changes (Arnav asked for this so the rest of the world's monsters can be made automatically).
- Merged shapes (merge_halves.py) get their paint copied from both sources with tools/kaggle/merge_paint.py, never repainted (2026-10-30). Spiky creatures: MESHFORGE_MAX_FACES=250000 (Zenithowl/Galefang faces were faceted at 100k).
- 2026-10-30: don't patch body parts across generations (merge/leg swap abandoned); regenerate several seeds shape-only (--shape-only, seed.txt), pick the best, then paint. paint21 used to cap meshes at 100k — MESHFORGE_MAX_FACES now reaches it.
- (2026-10-31, Arnav) Zaratusk's long tail stays; when rigging it, build a tail chain that CURLS (not a straight stick). Zenithowl (zenithowl_v2) face and tail paint need more work. Thermarch/finals paint: texture ONE good side view, then mirror it onto the other side (symmetry), then reuse that on the other finals. Paint view angles are fine (see paint_views.png); the blotches come from merging/baking.
- 2026-11-07 (Arnav): shippable animation = Mesh2Motion CC0 clips retargeted by tools/blender/m2m_retarget.py into data/clips/<rig>/, picked per species with "clips" in creatures.json (?noclips shows the old ones). UniMate is NOT shippable (CC BY-NC weights, disputed Truebones data); Puppeteer's animation step needs NC helpers (CoTracker3, Video-Depth-Anything L). Zenithowl uses dragon clips (verified). Zaratusk: horse clips deform its crouching-biped body; kaiju clips retargeted but untested (paused, Arnav: models on hold).
- 2026-11-07: graphics tiers Low/Medium/High (data/quality.json, merged over render.json + vegetation.json at boot by src/render/quality.js, imported first in main.js). Medium must stay identical to the old 3050 baseline (empty override). Tier changes apply on restart; first run benches at the title. ?quality=low|medium|high forces one.
- 2026-11-07: saves are 3 slots (localStorage wildbond.save.1-3, active slot in wildbond.slot; the old single wildbond.save migrates to slot 1). Title: Continue / Load game / New game / Settings; per slot: load, export .json, import .json, delete (confirmed). Never save on pagehide while game.atTitle (the loaded game isn't the slot being opened). Test: scripts/checks/save-slots.mjs.
- 2026-11-07 battle: Clair Obscur-style rules (Focus, basic Strike, chains, parry+counter, dodge, Break, support moves, ring speeds) live in engine.js and data only; tune with scripts/sim-roster.mjs (targets: starters 55-80% vs Vaelgrim lone lead, finals 65-80%) via the shared average player scripts/sim-play.mjs. Type chart = each element beats two, falls to two (docs/BATTLE-PLAN.md) - user-approved, don't change.
- 2026-11-07 boss balance: give Vaelgrim's kit at least one move super-effective against each starter type, or the one it can't touch runs away with the fight (wind had none: zephling 83%). Leaf Nip replaced Mud Kick. sim-roster's fixed seed means any species change shifts all later numbers a few points.
- 2026-11-09 errand markers: errands.updateMarks() places DOM badges ("!" unoffered, "?" goal met) over villagers and an objective arrow (nearest mapMark; hidden within arriveRadius or inside a creature goal's zone), tuning in errands.json `markers`. Marks need the villager DRAWN (npcs drawDistance 45 m from the camera) - a hidden villager's head bone is stale. CSS `display:flex` beats the `hidden` attribute: add `[hidden]{display:none}` for any flex/grid overlay. Checks that read `localStorage['wildbond.save']` broke with save slots - read `wildbond.save.<wildbond.slot>` (fixed in g3-errands/gates/guardian/waystones, rest).
- 2026-11-09 move forgetting: with four moves known, the engine yields `choose-forget` (after level-ups and evolutions) and the battle shows a picker (new move card on top, four moves, "keep them"). Answer = index to forget (the new move takes that slot), -1 = don't learn, NO answer = forget the oldest - which is what sims and `autoChoose` checks get, so their results did not move. `roster.gainXp/evolve` only defer with `{ ask: true }`; direct callers (play-full, tests) keep the old auto-forget. Checks set `battle.autoForget`, or answer the wheel themselves (forget-move.mjs) to reach the real picker.
- 2026-11-09 placement audit: `scripts/checks/placement.mjs` compares every placed object's underside (src/world/placed.js `record()`/`underside()`, `game.placed` + `forest.feet`) with the ground. Before: 1181 over the limits - Gust Bridge abutments hung 25 m over the chasm, large rocks on cliffs showed their flat bases (up to 4 m), the mill's fixed 1.85 m plinth floated 1.3 m on the river bank, the shrine dais 1.5 m, fallen drums/brazier legs/stepping stones were seated on one centre sample. After: 0 floating. Fixes: forest placements stand on the LOWEST ground under their shape and are skipped if that sinks them more than `avoid.maxSeat` (171 cliff-face rocks dropped: large 137 -> 74), house plinths reach `plinthSink` below the lowest corner/edge, dais skirt (`shrine.skirtSink`), bridge piers down the cliff (`gustBridge.pierSink`), lying columns/braziers/stones settled with `gapUnder()`. "Sunk" counts are by design (plinths, trunks, embedded rocks).
- 2026-11-09 map + main quest: M map draws roads/river/zone, village and landmark labels into a cached base canvas once (223 ms first open), then per open (16 ms) gates (gold bar closed / green ring open), waystones (filled attuned / dim), errand marks, the main-quest star and the player arrow; styling in settings.json `map`. Main quest = src/world/quest.js + data/quests.json, read from existing flags plus the new `flags.shrineReached` (first entry to the shrine zone) and `flags.questTracked` (journal Quest tab toggle: the arrow always points at the quest). Current step = first not done; among shut gates one the party's types can open comes first. The tracker shows a Main Quest section over Errands; `errands.objective()` lets the quest compete with errands (nearest wins) unless tracked. errand-marks.mjs finishes the quest in its setup so it still tests errands alone. Check: scripts/checks/main-quest.mjs (pass: true).
- 2026-11-09 POLISH2 plan: docs/POLISH2-PLAN.md (11 items: Bramble Gate root cause = quest names gates the party cannot open/reach and never says where a type lives; doors sunk 0.35 m into plinths + lodge porch posts in the door line; river walked on its 2 m bed at full speed; unexplained battle UI; seal ring 180 ms band with early lock; camera, per-move animation, dialogue, guidance, apprentice/villager design). Evidence: scripts/checks/polish2-probe.mjs. Nothing built until Arnav approves; work order 9,10,7,6,8,1,11,2,3,4,5.
- 2026-11-09 POLISH2 #9 Bramble Gate: gates.json `behind` (zones a shut gate locks) + `requires` (gustbridge needs boulders). quest.current() offers only reachable gates: party ready > fainted > stored > type findable; a findable gate shows 'Find a fire creature' with species/zone/time from spawns.json and the map mark on that zone. Gate prompts add the same why/where. Embers rise from the thorns when the party can burn them. Check: scripts/checks/p2-bramble.mjs.
- 2026-11-09 POLISH2 #10 doors: door + frame stand on the plinth (emberwick.json house.plinthTop 0.35; they were at floor y 0, hidden behind the ledge), `house.treads` stone steps reach down to the plinth foot, lodge porch posts moved to the roof corners (house.porchPost [2.0, 1.4]): 0.72 m clear of a 40-degree approach. Check: scripts/checks/p2-doors.mjs; placement floating still 0.
- 2026-11-09 POLISH2 #7 water: src/world/depth.js waterAt/floatY shared by apprentice, companion, wild. Wading slows to wade.minSpeed by slowAt with splashes + a ripple ring (vfx.ripple reuses the battle shockwave ring); past swim.depth he swims (1.7 m/s, no run/jump, walk clip slowed, pitched) and is DRAWN floating (curr.y = max(bed, surface - swim.float 0.98)) while the Rapier body walks the bed. Creatures float at creatureFloat x height; non-water wild types treat deep water as a wall. Check: scripts/checks/p2-water.mjs (programs unchanged 72/91).
- 2026-11-09 POLISH2 #6 battle help: src/ui/battleHelp.js + data/tips.json - key legend (keys from live bindings), one-time tips marked seen only when SHOWN (flags.tipsSeen; queued ones return next battle), journal Battle tab glossary. Settings: timingAssist off|wider (battle.json assist.wider 1.5 round impactMs)|auto, textScale (CSS zoom via --ui-scale on HUD panels only - the ring is positioned in screen px), highContrastRings, key rows -> settings.remap -> input.remap() (pad/mouse kept). Off grades identically (checked 0-820 ms). Check: scripts/checks/p2-battle-help.mjs.
- 2026-11-09 POLISH2 #8 seal count-in: battle.json seal.countIn [-400,-200,0] ms round impactMs on the ring clock - a tick (sfx countTick/countGo), a target pulse and a brightening card on each beat (setTimeout from the ring's startWall; measured 205/412/619 ms); the first seal.bigHintTimes throws (flags.sealThrows) show a large 'press on the third beat'. Windows unchanged; seal-only leniency NOT built (Arnav kept the rules). Check: scripts/checks/p2-seal.mjs (freezes the loop for its picture: shots lag ~1 s).
- 2026-11-09 POLISH2 #1 camera: auto-follow (camera.json recentre: after 1.5 s without look input, yaw eases behind his movement at rate 0.6/s; 1.2 orbited ~2 rad/s while strafing; setting "Camera follows you"); collision is one 0.25 m Rapier sphere cast (physics.sphereCast) - on 400 Mossglen lines it hit 86 vs the ray's 57, the extra hits all trunks the ray slipped past (32 caught), walk squeeze 7 vs 8 frames. Battle arena spots also avoid village props along the camera line (arena.json propClear/propKinds): 10 square battles clear by >= 1.85 m. Headless checks run with --mute-audio (Arnav: "MUTE SOUNDS"). Check: scripts/checks/p2-camera.mjs.
- 2026-11-09 POLISH2 #11 move motion: data/moveanim.json styles lunge/slam/spin/breath/rear-cast/projectile, keyed in ms from the ring's contact; every attacking move has `anim` in moves.json. Arena.perform() moves the creature's whole GROUP (offset, yaw, pitch) instead of a bone layer in creatures.js - it layers over any clip and keeps clear of the uncommitted finals edits there. Contact styles stop `reach` 0.25 m from the foe's front (creatureExtent), small or big foe, either side; bolts land 17 ms (one frame) after contact; breath is a jet that grows to the foe, not homing particles (those barely showed). Programs 72/91 unchanged. Check: scripts/checks/p2-moveanim.mjs (48 strip frames p2-move-<species>-<style>-<n>.png).
- 2026-11-10 POLISH2 #2 dialogue: npc.js Dialogue types each line (settings textSpeed slow/normal/fast/instant -> npcs.json dialogue.typeMs; E shows the rest, E again advances) with a voice blip every 2 letters (villager voice {recipe blipWarm|blipDry|blipBright, pitch}), the villager's head nods while it types, and FollowCamera.shot frames an over-the-shoulder close-up (villager head at screen x 0.5) behind letterbox bars until Esc/the end. Villager `say` sets (calmed, gate:<id>, rain, night - first that holds) replace `lines`; lines[0] stays the greeting because errands keep it. Lines rewritten to voices (Marra warm/nosy, Tobin slow/dry, Ysolde quick/mercantile). Sfx filters take `from`, not `freq` (a non-finite value threw and froze the dialogue). Check: scripts/checks/p2-dialogue.mjs.
- 2026-11-13 POLISH2 #3 guidance: settings `guidance` full|light|off, Light is the default. Light = villager marks only within errands.json markers.lightRadius (15 m), the arrow only while the journal tracks the quest and without a distance, and a villager's one-time nudge after quests.json nudgeAfter (360 s of play) on one step (flags.nudges, kept in the journal's Quest tab). Off = journal only (no marks, arrow, tracker or map marks). main-quest.mjs and errand-marks.mjs set Full themselves. Check: scripts/checks/p2-guidance.mjs.
- 2026-11-13 NEXT-LEVEL plan: docs/NEXT-LEVEL-PLAN.md (five tracks, evidence from scripts/checks/nl-battle-probe, nl-world-probe, nl-ui, nl-sightline). Arnav approved work-list items 1-11 (X1 guidance, B0 real boss measurement, U1-U4 overlap fixes, C1 concept queue, G2 shrine beacon, G1 playable opening with X4/X5, C2 Kaggle shape wave, B1 + B2, C3 heads + paint wave, U9 HUD strip + day dial with X7, U5-U7 + the B5 picker matchup). Items 12-25 are NOT approved yet. Each item is its own session. MEASURED: sim-roster 4b fights Vaelgrim WITHOUT phases (63/64/68%); with phases, as in game, a lone Lv 13 lead wins 35/35/44% - do not trust the 57-68% figures until B0 lands.
- 2026-11-13 B0 landed: sim-roster 4b now fights Vaelgrim as the game does (`wild: false`, `guardian.phases`) and FAILS its 55-80% band honestly: lone Lv 13 lead cinderlet 28% (median 3 turns), tuskit 34% (5), zephling 45% (4), 240 fights each, seed 7 (was 62/57/68% without phases; the probe's pooled 900 fights read 35%). NOT retuned - Arnav decides: tune the boss down or change the target. Party of three at Lv 13 (sim-battles) still wins 100%. Both sims print what happens inside fights via sim-play.mjs `playOut`/`tallyLine`: wild fights Break 0%, support 1% of actions, Focus left 4.3 of 6; boss fights Break 2-11%, support 4-5%, Focus left ~2. Sections 1-4 and the wild table are byte-identical to before (same rng order).
- 2026-11-13 Vaelgrim retuned on the with-phases numbers (Arnav: "retune the boss"): species-stats hp 124->96, atk 57->42, def 66->60; phases untouched. sim-roster 4b: cinderlet 61% (3 turns), tuskit 63% (5), zephling 75% (4), "Everything inside the targets"; a 3000-fight run reads 62/68/74. MEASURED: softer phase boosts lift zephling far more than the others (boost multiplies spd, a turn-order threshold), atk alone plateaus near 55%, and 240-fight samples swing +-6 (the same stats read 51% and 59% for cinderlet) - sweep with 2000+ fights before trusting a step. EGG=0 g3-slice: boss calmed first try, but in 2 turns with the bot's always-Resonant party of three - the boss may now feel short for a full party; eggs 1/2 not re-run.
- 2026-11-13 battle system research (Arnav asked: real-time like Aniimo/Palworld instead of turn-based?): docs/BATTLE-SYSTEM-RESEARCH.md. Recommendation = keep the reactive turn-based fight and add real-time in the FIELD (seal without a battle, no-cut fight start, send the companion, apprentice dodge; ~30 h); real-time command (Legends Z-A style) is possible at ~150 h and discards the turn engine, its tests and the Focus/Break tuning - trial one fight (16-20 h) before committing; become-the-creature and fight-beside-them are not recommended. Also holds the story spine (chain or bond, the Seal Card turn, three acts, prologue beats) and release milestones M1-M7. AWAITING Arnav's choice: the turn-based decision stays locked until he says otherwise.
- 2026-11-15 U1-U4 overlaps: `errands.setCovered(on)` is the ONE place a screen hides the quest/errand tracker (folded into `refresh()` beside the Guidance setting) - main.js's explore render sets it while the egg screen is up (until its fade ends), the journal is open or a dialogue runs, and the battle mode change sets it; never write `errands.el.hidden` elsewhere. It follows on the next DRAWN frame, so checks wait for it. The objective arrow also hides under the journal. A notice raised as a dialogue opens (New errand / Errand done) is held and re-shown when the dialogue ends. Battle tips show only while the wheel waits (`help.setOpen` from `choose()`; closed by `commit()` and `showRing()`): tips triggered during a ring queue UNSEEN for the next wheel, so ring tips now read after the first ring, not during it. Check: scripts/checks/nl-ui-overlap.mjs (13 assertions). Seen, not fixed: the hatch notice peeks over the journal's top edge if J is pressed within its 7 s.
- 2026-11-22 real-time command fight TRIAL (Arnav: "lets try ZA style for trial"): opt-in with `?live` only (B spawns a Bramblehog ahead; touching a wild creature starts a live fight instead of a battle). The turn-based lock stays until Arnav judges it. Rules = src/battle/live.js (pure step function, no THREE), staging = src/battle/liveMode.js, all tuning data/live.json; nothing writes to the party/save/XP (stand-in Lv 5 creatures). Lv 5 kits were all power-40 free moves, so live.json `kits` gives each starter 4 existing moves of different styles; moves.json/learnsets/battle.json untouched. Balance: `node scripts/sim-live.mjs` (5 bots; mash and walkaway must sit 15+ points under average): average 80-89% in 22-35 s, mash 1-10%, expert 98-100% (foeAi.damage 5.4). Foe damage vs Zephling is turned down in data (grass x1.7 on wind) so the trial judges the system, not the matchup. MEASURED staging traps: with the follow camera behind him, camera, apprentice, creature and foe sat on ONE screen line (ndc x 0 for all) - the creature now heels `ally.heelAngle` to his side and the camera eases `camera.yawOffset` off the apprentice-foe line unless the mouse moved; meadow grass hid both fighters until cleared (`grassClear`); the foe is scaled up like the turn arena. Space never jumps in a live fight (`player.noJump`); the parry reads `parryAction` (jump = Space/Pad0) because Mouse0 is on resonate and a click to grab the mouse burnt the parry. A hit resolves after the late side of the windows (else late presses were dead). An evolved/caught lead fights as its line's base kit; the companion is rebuilt on exit (a held faint stayed on it). Check: `node scripts/browser.mjs scripts/checks/live-trial.mjs "http://localhost:5180/?notitle&live"` (win, loss when left alone, programs 73/93 unchanged); live-probe.mjs prints screen positions.
- 2026-11-22 live trial gameplay pass (Arnav: "test run improve gameplay"): scripts/checks/live-playtest.mjs plays with REAL keys and human timing (SEED, EGG) and records screen cover, ring time, dead time and every foe outcome. FOUND: whether a ring hit depended on what the CREATURE was doing, not on the player - left alone it ran out of rings (returning to heel after a move: 72-89% of ignored rings missed) or was stuck in them while running in (walking saved 5-17%); a first fix (ring follows, then locks) did NOT cure it: in game ignored rings still missed 61%. RULE NOW (live.js stepAlly): while a foe ring is locked the creature does what you do - stand and it holds (is hit), STEP and it breaks off any move and dashes the way you walk at ally.breakSpeed; only a step that STARTS after the lock counts (walking non-stop would otherwise dodge everything: strafe bot won 97-100%). The ring follows the creature until foeAi.lockBefore 0.6 s before impact (0.55 was a cliff: walk escapes fell to ~55%). Also per-body radii + separate(), foe stepBack after contact moves, hpScale.foeVs / foeAi.damageVs per starter (foeAi.damage is unused while damageVs covers all three), cooldowns x1.5. sim-live (bots react to the LOCK: human 0.2-0.46 s spread, see LOCK_REACT): walk escapes ~70% in every creature phase, parries 92-96% perfect, ignored rings 100% hit; human 56/69/65% wins in 31-38 s, average 51-62%, expert 100%, mash/strafe/walkaway 0%, unanswered hit 26-30% of HP ("Everything inside the targets"). Numbers in the trial line above (damage 5.4, average 80-89%) are superseded. In game after this rule: live-trial egg 0 passed (win 29.9 s, loses left alone, programs unchanged); eggs 1/2 and the 9 play-tests were NOT re-run (stopped when Arnav asked to stop the server) - run them before trusting in-game numbers.
- **Both battle modes stay (Arnav, 2026-11-22):** turn-based is the default, the real-time command fight stays opt-in with `?live`. Do not switch the default, remove either mode, or merge them until Arnav says so.
- 2026-11-22 live combat overhaul (Arnav: drastic improvement, 3 agents): plan + module contract in docs/LIVE-COMBAT-PLAN.md (NPC behaviour = the enemy + your own creature; all scope approved). Phase 0 committed: live.js is now a CORE (clock, HP, damage, ZONES - circle/cone/strip/bolt in src/battle/live/zones.js - presses, hold/leap rule, knockdown) with swappable modules in src/battle/live/ (foes.js brains by temperament, will.js, moves.js, controls.js, framing.js), each with its own data/live-*.json; defaults replay the old trial byte-identically (checked against the saved sim). FOUND: stepping out failed in game (0/5) because a real key reaches the fight ~0.1 s late (frame + acceleration); a step after the lock is now a committed LEAP (ally.leapDistance 3 m at leapSpeed 12, one per zone) and sim-live models INPUT_LAG 0.08 (probe: scripts/checks/live-step-probe.mjs, 3/4 leaps escaped). Sim: human 65/77/76%, cheese 0%. OPEN: the in-game play-test bot won only 1/9 at 12-30 headless fps (leaps 57% vs sim 77%, parries later) - Phase 3 must balance with a frame-rate-aware sim (bot decisions per frame, lag ~0.12 at 30 fps), not the 60 fps one. Bots and checks read F.threat(), never F.foe.ai (brains differ).
- 2026-11-22 G2 shrine beacon: src/world/beacon.js + landmarks.json `shrine.beacon` - one quad rising from the broken seal, turned to the camera about world up in the vertex shader (never thinner than minAngle x distance), three bands (one goes dark per opened gate in `gates`, eased), slow flicker, a steady teal glow after flags.guardianCalmed, gain by sun elevation, fog off, never frustum-culled (compiles under the loading screen). ALPHA-blended, not additive: additive light on the noon sky only whitened it to a hairline. Updated from its own onBeforeRender (`beacon.watch(game)` in guardian.js), so it follows flags in every mode. nl-sightline.mjs: 115/94/96 px lit and unhidden from spawn/crossroads/Silverrun (the Silverrun view stands at [-30,-8]: beside the stone the camera squeezes over it), bands 3-2-1-0 + calm, programs 73/93 unchanged. MEASURED: one quad sits far below this laptop's frame noise (single A/B runs swung +-7 ms), so the check stacks 20 copies (same material, no new program) and divides: worst +0.245 ms (Cinder), others within +-0.05. Use that stacking trick for any small-cost A/B.
- 2026-11-23 live combat Phase 1 landed (69d0ce2, da5bbac, 9cd9f52): foe brains by temperament (live-foes.json archetypes: territorial/aggressive = brawler, skittish/shy/playful = skirmisher, docile/curious = bulwark; no temperament = the trial's basic brain), will (bark, own leap at Bond >= 0.6), move behaviours by style with Resonance/Bond/Surge(E)/chains (live-moves.json), controls (roll/seal/recall, live-controls.json) and framing (live-camera.json) as pure modules. Core rules: a press inside a parryable zone's resonant window is the parry's even if a Resonance window is nearer; `ghost` on a fighter skips separate(); step() stops after a Seal Card catch; view().controls. B in ?live cycles live.json spawnCycle (one foe per archetype); checks pick with FOE/TEMPERAMENT env. The trial check's scripted player steps out of unparryable zones (autoApprentice hook) - without it a parry-only bot eats every bolt. Skirmisher escape chance 0.25 (0.5 escaped ~45% of fights).
- 2026-11-23 live combat Phase 2 landed (21468c9..23fcdef): body poses (src/battle/live/poses.js + live-poses.json, offsets on each fighter's GROUP over the core's position - never feed back into the fight); a signature multi-zone attack per wild species (foes.js patterns ripple/fan/sweep/lob/burst/lane/ring/line/cross; INVARIANT: at every lock at least one of 12 headings clears every live foe zone, and simultaneous locks belong to one attack); frame-rate-aware sim (`FPS=60,30,20 node scripts/sim-live.mjs`, full-kit + cheese bots, OVERRIDE=<json>, FOE=cycle; the old sim is sim-live-legacy.mjs and the byte-identical tests use it); first-fight coach (src/ui/liveHelp.js + live-tips.json, flags.liveTipsSeen - the one thing ?live writes to the save); ground telegraphs redrawn (liveFx.js + live-fx.json, one shockwave-ring shader, pool 8). FOUND: a small creature beyond a scaled-up foe on the camera line vanished in every screenshot - framing.js now scores `allyBehindFoe` (check: live-poses-look.mjs `seen.behindFoe`, live-hidden-probe.mjs). Hit-stop now slows the apprentice too (the core read his full-speed drift in a slowed fight as a leap). Real-key play-tests at ~10 headless fps, SEED 1: brawler loss 22.6 s, skirmisher sealed 40.7 s, bulwark loss 27.7 s, creature on screen 100%, covered 1-3%.
- 2026-11-23 live balance round 2 (301ac6f): one Resonance press per move counted from the ally windup; Seal Card cannot catch at or above `seal.below` 0.35 foe HP (HUD 'too strong to seal'); `typeNorm` k 0.8 (type multipliers play at m^0.2 in the live fight only - a design call for Arnav); per-species `hpScale.species` / `foeAi.damageSpecies`. Sim 30 fps: human 53-81%, expert 90-100%, cheese <= 5%. The sim's AVERAGE bot sits ~25 points under human (19-41%) - D traced it to its Gaussian parry error (sd 0.09) vs the human's uniform +-0.09 (sd 0.052). MEASURED in game: headless render is 59.6-59.9 fps (not 10: the play-test's frame count was its sampler), and the real-key play-test bot (15% ignored rings, ~0.35 s late, random moves) plays like the sim's average: 2 wins in 6 after it stopped walking away (it always sidestepped the same way and drifted 20 m = 'fled'; it now steps toward the fight 75%). Unanswered heavy hits (brawler smash, bulwark slam) take 42-50% of HP. Hit-stop: the roll's speed is no longer scaled twice.
- 2026-12-05 upgrade plan: docs/UPGRADE-PLAN.md - nine outside repos judged (Recast = prototype behind ?nav, meshoptimizer = adopt; Jolt/FastNoise2/Material Maker = ideas only; ozz/Effekseer/Terrain3D/voxel tools not usable: WebGPU, Godot-only or asset files) + a 13-playbook audit. Verified bugs: Effects volume 0 mutes music/ambience (soundscape routes into sfx.master); a save with another version reads as an EMPTY slot (save.js valid()). Nothing built until Arnav approves; new deps and the gltfpack binary need his OK.
- **Gamedev playbooks (Arnav, 2026-12-05): build with them from now on.** 20 SKILL.md files from github.com/gamedev-skills/awesome-gamedev-agent-skills (Apache-2.0) are kept in C:\dev\tools\gamedev-skills\skills\ (disciplines/*, genres/rpg, web-engines/threejs-*, workflows/game-docs). Before building a feature, read the playbook for its area (audio-design, save-systems, input-systems, game-ai, game-feel, camera-systems, game-ui-ux, physics-tuning, performance-optimization, level-design, threejs-*) and check the work against it. They are reference text, not overrides of this file's locked decisions.
- 2026-12-05 UPGRADE-PLAN step 1 (fix pass) done, checked against the playbooks. Audio: master -> limiter (peak catcher + -1 dBFS ceiling) with effects/music/ambience buses, `sfx.setVolumes()`, sliders gain = value^2, music ducks under blips/big hits (audio.json `mix`; check audio-buses.mjs). Saves: `parse()` migrates through MIGRATIONS (none yet), refuses a newer version, falls back to `.bak` ('restored'), a damaged/newer primary is moved to `.broken` before a write; listSaves gives `status` so screens never treat damaged/newer as empty; `game.save()` notifies on failure; no pagehide save mid battle/live (test: scripts/test-save.mjs). Day clock + weather hold while `screens.mode` or the journal is up. Device lost -> save if exploring, loop stops, Reload screen (event `wildbond:gpulost`). Landing: dust preset, footstep, squash; jump buffer 0.12 / coyote 0.1 (physics.json). Input: radial deadzone, pad prompts when lastDevice is gamepad (controls.json gamepad.names; liveHelp reads input.padNames, it must stay Node-importable), look sensitivity + invert-Y settings, rebind refused on a clash within settings.json keyGroups, Reset keys row; live roll/seal pressed in the last 0.2 s of cooldown is buffered. Wild AI: line-of-sight rays (hearing still through walls at half range), last-seen chase gives up after 4 s, stuck guard, 1.2 m separation, tuning in behaviour.json. Checks: fix-pass.mjs, wild-sight.mjs, e5-respect (0 inside), live-trial, save-slots all pass, programs 73/93. Left from the plan: P1 pause in battles, R1 interpolation, Recast/meshoptimizer (need Arnav's OK for deps).
- 2026-12-05 P1 pause in fights: Esc opens the pause menu in the turn battle and the live fight; while screens are up main.js does not call the fight mode's update, so the fight clock, waits, hit-stop and vfx stand still. A turn battle pauses only between timing rings (rings are wall-clock timed): Esc during a ring opens the menu when the ring ends; in the party picker Esc is Back. In a fight the menu hides Journal, Save and Save-and-quit. `screens.show()` restores the pointer lock the game had before opening (a turn battle keeps the mouse free). Check: scripts/checks/p1-pause.mjs.
- 2026-12-05 R1 actor interpolation: src/actors/smooth.js `Smooth(group)` - `stepped()` after a sim step placed the group, `draw(alpha)` each drawn frame blends the last two step poses (yaw wrapped); a jump over timing.json `interpSnap` (1.5 m) snaps. draw() acts only if stepped() ran in the latest step (`smoothClock.step`, counted in the loop's update), so groups a battle arena or the live fight drives are left alone; it is called from explore's render only. Used by the companion and wild creatures; villagers do not translate, so they have none. MEASURED with scripts/checks/r1-smooth.mjs (drives the loop by hand at 144 Hz render / 60 Hz sim): without it the companion stood still in 84 of 143 frames (speed spread 1.22), with it 0 (0.17). `game.smoothClock.enabled = false` turns it off for A/B.
- 2026-12-05 UPGRADE-PLAN step 5 meshoptimizer adopted (Arnav: approve if it improves the game): public/models/forged/*.glb are packed by native gltfpack 1.3 (C:dev	oolsgltfpackgltfpack.exe, `-tc -tu normal -cc -kn -noq`) - 168 -> 61 MB on disk, GPU texture memory 670 -> 168 MB, boot models step 1.66 -> 1.56 s, face parts and creatureExtent identical, close-ups look the same. RUN `sh tools/pack-models.sh` AFTER ANY FORGE writes a model (it skips packed files; packing twice re-encodes textures). `preloadModels(renderer)` needs the renderer for the KTX2 transcoder (public/basis/, copied from three's examples): without it packed models fail and fall back to procedural bodies - checks that import creatures.js themselves must pass `g.gfx.renderer`. The unpacked originals are in dist/models/forged (2026-11-09 build). No npm meshoptimizer needed (three ships the decoder).
- 2026-12-05 UPGRADE-PLAN step 4 Recast prototype (recast-navigation 0.44.0, Arnav: approve if it improves the game), ON ONLY WITH `?nav` until Arnav plays it. src/world/nav.js builds triangles from the terrain (every 2 m, deep water left out) plus every static cuboid/cylinder collider (~0.1-0.4 s main thread), src/world/navWorker.js runs recast generation (1.1-4.6 s, off the main thread; the mesh arrives ~1-2 s after boot, until then everything steers straight). Wild creatures and the companion steer at the next path corner (`nav.steer(memo, from, goal, dt)`, repath 0.4 s or when the goal moves 1.5 m, data/nav.json). scripts/checks/nav-ab.mjs (A/B in one session): charge round a house reached 14/14 with nav vs 3-8/14 without; companion round a house 14/14 vs 0/14; path coverage 91-100% per zone; 0.26-0.3 ms per query; programs unchanged. GOTCHA fixed: a goal inside a house gives a path to the closest reachable point - `memo.left` adds that gap so the stuck guard still gives up (wild-sight with ?nav passes). e5-respect with ?nav: 0 inside. Not done: the mesh is NOT rebuilt when a gate opens (paths through an opened gate fall back to straight steering), no off-mesh link for the wind bridge. Checks that need the mesh wait for `window.wildbond.nav`.
- 2026-12-05 Recast nav is now ON BY DEFAULT (Arnav: "keep nav", skipped the play-test); `?nonav` turns it off. The ?nav notes above now mean the default.
