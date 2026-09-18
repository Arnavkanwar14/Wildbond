# Wildbond — elevation plan (2026-09-19)

Target: the stylized-creature-RPG bar set by Pokémon Legends / Scarlet-Violet, Aniimo, Digimon
and Palworld, reached with what this project is: 100% procedural, three.js 0.186 WebGPU + TSL,
in a browser, on an RTX 3050 4 GB. Written after reading every source file and screenshotting
all six zones at 1080p at noon and golden hour (headless Brave, `scripts/browser.mjs`). Plan
only; nothing here is built yet. Stages 1–6 of `GAME-PLAN.md` are done (commits through
`7785e6c`); this plan replaces Stages 7–8 with Phases A–G.

## What those games share, and where we stand

| Trait they share | Wildbond today | Gap |
|---|---|---|
| Creatures with faces, clean silhouettes, appeal | 18 designs of intersecting primitives; eyes only, no mouths or brows; chrome specular; Cragmaw's head reads as two balloons | **Largest.** Smooth-blended bodies, faces, skin patterns, toon shading |
| One coherent stylized lighting model + outlines | Plain PBR, no anti-aliasing (`antialias:false`; `render.antialias:"smaa"` is never wired), noon blows out to white, blue hour goes black | Large, cheap to fix |
| Dense, soft foliage | Icosahedron canopies with visible facets, spiky triangular grass that reads as wheat, no ground cover | Large |
| A lived-in world | No rocks, bushes, flowers, ruins, props, NPCs, birds; Emberwick square is a black dirt disc; Cinder Steps terraces invisible; the shrine is bare ground | Large |
| Weather and time that change the look | Day/night only. `game.weather` is hard-coded `'clear'`, so the **Scaldrin branch (3 rain wins) is unreachable** | Bug + feature |
| Juicy battles | Good bones (hit-stop, punch, rings). Octahedron particles, one attack clip per body plan, no move-specific VFX, no camera cuts | Medium |
| Polished screens | Battle UI and journal are on-brand. No title, pause, settings, HUD, dialogue, map | Medium |
| 60 fps | 1080p headless: Emberwick 24.5 ms median / 34 p95, Mossglen 22.6, Sunmeadow 17.8, Cinder Steps 12.3. Budget 16.7 p95 | Over budget where it matters |

Honest ceiling: Palworld-density foliage and hand-animated Pokémon rigs are not reachable
procedurally in a browser. Pokémon-style *appeal* (faces, silhouettes, cel light, expressive
motion) and an Aniimo-style vivid, graded image are. That is what the phases aim at.

## Phase A — the image (1 session; first, because every later phase is judged through it)
1. **Anti-aliasing**: `SMAANode` (in `three/addons/tsl/display`) after tone mapping; TRAA later
   if its ghosting is acceptable. Done when a 200% crop of the lodge roof edge has no stairs.
2. **Grading**: a TSL grade node per zone (lift/gamma/gain, saturation, split-tone; values in
   `data/grade.json`, cross-faded by `zoneAt`). Noon fix: `daynight.json` sun 2.9 → about 1.9
   at 58°, exposure 0.7 → 0.6, noon fog density halved and its colour desaturated. Done when
   noon Sunmeadow keeps gold in the grass and blue in the sky (today both are white).
3. **Blue hour**: a dome gradient (horizon orange → zenith indigo) blended over SkyMesh for sun
   elevation −1…−8°, plus stars and a moon disc at night. Done when 17.6→18.6 never goes black.
4. **Shadows**: `CSMShadowNode` (3 cascades at 2048) replaces the single 70 m map. Done when
   the apprentice has a crisp shadow at 4 m and hills still shadow at 150 m.
5. **God rays** (`GodraysNode`) at low sun through Mossglen; `SharpenNode` 0.2; vignette in grade.
6. **Budget**: grass frustum + LOD (Phase D1), forest pipeline dedupe (a stableSkinning-style
   name patch for the instanced `phase` buffer), creature and VFX pipeline pre-warm behind the
   boot screen (build every species once, render one frame), debug overlay off by default, the
   L and F keys behind the debug flag, boot generation in a worker. Done when p95 ≤ 16.7 ms at
   1080p in Emberwick with `game.bench(120)`.

## Phase B — one stylized surface model (1 session; unlocks C–E)
`src/render/stylized.js`: a shared TSL lighting function used by creatures, apprentice, trees,
buildings and props. Soft two-band diffuse ramp (0.35 / 0.65 with 0.08 feather), warm-light /
cool-shadow tint from `daynight`, the creatureKit Fresnel rim, specular kept small and
anisotropic for fur and hair. Outlines: `OutlineNode` on creatures and the apprentice only, so
characters read as drawn and the world reads as painted. Painted textures: every material gets
a low-frequency brush pattern (cell noise × stroke direction) instead of pure fbm mottle. Done
when the lineup, the apprentice and a cottage read as one art style in one golden-hour shot.

## Phase C — creatures v3 (2–3 sessions; the biggest appeal lever)
1. **Bodies as one surface**: each plan emits SDF primitives (capsules, ellipsoids, cones) with
   smooth-min blends; the `MarchingCubes` addon meshes them once per species at 48³, then a
   Laplacian smooth and the existing inverse-distance skinning. Eyes, horns, fins, wings and
   quills stay as parts. This kills the balloon look and the Cragmaw head.
2. **Faces**: mouth (a line, or open with teeth, per plan), brows, eyelids that blink every
   2–6 s, pupils that track the camera or foe within limits. Expression states from battle
   events: idle, alert, hurt, angry, happy (seal, level). Data in `data/faces.json`.
3. **Skin**: procedural patterns in the shared shader by species: scales (hex cells), fur
   (anisotropic noise + rim), chitin (high specular), stripes and spots as SDF masks, type
   accent glow.
4. **Proportions** by base-form appeal rules: head ≥ 35% of body length, eyes ≥ 20% of head,
   feet planted wide, one exaggerated feature per species.
5. **Motion**: squash-and-stretch on idle, hit and jump; anticipation on attack; one attack
   clip per *species* named by move type; head look-at; idle variations every 6–10 s.
6. **Missing roster**: Vaelgrim (stag-wolf, antlers, chains that snap per phase) and the three
   final-form silhouettes for the journal.
Done when a fresh viewer names the type of 10 of 12 creatures from silhouettes alone, and the
lineup close-ups show no intersecting primitives.

## Phase D — foliage, terrain, water (2–3 sessions)
1. **Grass v2**: wider blades with curved, rounded tips; clumped placement (cell noise);
   root colour matched to the ground; flowers and clover mixed in by zone; bend trails behind
   the apprentice and creatures (a small R8 trample texture painted each step); LOD of 4
   segments under 12 m, 2 to 30 m, billboard tufts beyond; a frustum-limited grid. Done when
   in-view blades ≤ 160k and Sunmeadow reads as a meadow, not wheat.
2. **Trees v2**: leaf-card canopies (cross-quads with a procedural leaf-cluster alpha
   texture, translucency, spherical normals kept), tapered trunks with root flare and 3–5
   spline branches, height variation ×0.6–1.4, far billboards, wind waves from a gust field.
   Bushes, ferns, mushrooms and fallen logs from the same kit.
3. **Terrain v2**: painted-look ground textures (the Phase B pattern), rock as layered strata
   with moss on ledges, a thermal-erosion pass in a worker so ridges sharpen and slopes get
   talus, Cinder Steps terraces raised to visible 1.5 m ledges with rust and ash tints, a snow
   tint above 45 m, a distance macro blend so far hills go blue-grey.
4. **Rocks and boulders**: SDF-sculpted, instanced, placed by slope and zone; the Boulder gate
   uses the same kit.
5. **Water v2**: `SSRNode` reflections (fallback: a planar reflector), refraction of the bed,
   caustics on the shallow bed, ripple scale ×0.4 and strength ×0.5 (today it reads as
   moiré), foam only at rocks and banks, waterfalls at the Silverrun source with mist, wade
   ripples around the apprentice.
Done when every zone's noon and golden-hour screenshot is recognisable by mood alone (the
original Stage 2 test, which today only Sunmeadow and Mossglen pass).

## Phase E — a lived-in world (2 sessions)
Emberwick: a cobbled square (paving texture, edge grass), chimney smoke, laundry lines,
barrels, crates, a market stall, banners, flower boxes, three villagers (apprentice rig with
variants) with idle loops and a line of dialogue each. Zones: ruins in Mossglen (fallen
columns, the old warden's stones), braziers and iron rails on Cinder Steps, the shrine with a
broken seal ring, chains and the Guardian's dais, stepping stones on Silverrun, signposts at
every fork, wheel ruts and puddles on roads. Life: birds that flush from grass, butterflies in
Sunmeadow, fireflies in Mossglen at night, fish shadows in the river, distant herds. Done when
standing still for 20 s anywhere shows at least three things moving.

## Phase F — weather, sky, sound (1–2 sessions)
A weather state machine (`data/weather.json`): clear / overcast / rain / mist, zone-biased,
15–25 real minutes per state. Rain: GPU particles, wet-ground roughness, ripples on water, a
darker grade; **this makes the Scaldrin branch reachable**. Cloud shadows scrolling over the
land. Ambience beds per zone and time, generative pentatonic music per zone (WebAudio, in key
with the Resonant chimes), footsteps by surface, creature calls (formant synth by size and
type), rain and wind. Done when rain happens within 20 real minutes of play and a Cinderlet
can earn Scaldrin.

## Phase G — battle juice, screens, content (2–3 sessions)
1. **Battle**: move VFX by type (fire ribbon coil, water surge sheet, earth crack decal, wind
   slashes, void smear, origin beams) from sprite particles with procedural textures and
   ribbon trails; camera cuts on Perfect, Surge, seal and evolution; 120 ms slow-motion on
   Perfect; dust at feet; a type-coloured light flash; victory poses; an evolution beam
   sequence.
2. **Screens**: a title (the seal ring drawing over the valley at dawn), pause, settings
   (audio, timing assist, reduced motion, key remap, resolution scale), HUD (zone name on
   entry, party bar, Seal Card count, day dial), dialogue with portraits, a map from the
   heightfield, objective hints. Full gamepad parity.
3. **Content (the old Stage 7)**: Burn, Smash and Gust gates; waystones (heal, save, travel);
   the three-phase Vaelgrim fight; the epilogue at dawn; three villager quests; nicknames;
   storage at the lodge; a balance pass (wild fights 3–5 turns at parity).
Done when the slice is finishable from every egg, and a Perfect hit is something you want to
show someone.

## Bugs and debt found in the scan (fixed inside the phases above)
- No AA wired; `render.antialias` is unused. (A)
- Noon washout; blue hour black; noon water blown out. (A, D5)
- `game.weather` fixed to `'clear'`: Scaldrin unreachable. (F)
- Wild creatures and the companion walk through houses and trees (`walkable` checks slope and
  sand only). Add a footprint or collider test. (E)
- The battle camera only ray-tests toward its own anchor, so it can sit inside a building.
  Test the whole arc and push the arena along its axis when blocked. (G1)
- The first battle and the lineup stall about 2.5 s on creature pipelines; a cold boot stalls
  on about 370 forest vertex programs. Pre-warm and dedupe. (A6)
- The debug overlay, fly cam (F) and lineup (L) are on for players. (A6)
- Emberwick square is bare dirt 26 m across. (E)
- Cinder Steps terraces and the shrine have no visible form. (D3, E)
- Water ripple reads as moiré; foam everywhere. (D5)
- Boot spends 3 s of CPU on the heightfield and textures on the main thread. (A6)
- The save has a version but no migration; add one before the format changes in G3.
- Idle clips are per plan, so six species share one idle. (C5)

## Order and cost
A (1) → B (1) → C (2–3) → D (2–3) → E (2) → F (1–2) → G (2–3): 11–15 sessions. A and B come
first because every later screenshot is judged through them; C before D because creature
appeal is the risk the game lives or dies on; content last because it is the least visual.

## Checks (all runnable headless with `scripts/browser.mjs`)
| Check | Now | Target |
|---|---|---|
| p95 frame, Emberwick, 1080p | 34 ms | ≤ 16.7 ms |
| In-view grass blades | 293k always | ≤ 160k |
| Distinct vertex programs after boot | ~410 | ≤ 60 |
| First-battle stall | 2.5 s | ≤ 0.1 s |
| Zones recognisable by mood at noon | 2 of 6 | 6 of 6 |
| Creatures typed from silhouette | untested | 10 of 12 |
| Rain seen within 20 real minutes | never | always |
