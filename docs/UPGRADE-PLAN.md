# Upgrade plan: outside libraries + skill-playbook audit (2026-12-05)

**Status 2026-12-05:** steps 1 (fix pass), 2 (pause in fights), 3 (actor interpolation) and 5 (meshoptimizer: forged models 168 -> 61 MB on disk, 670 -> 168 MB GPU textures) are built and verified - see CLAUDE.md. Arnav approved steps 4-5 on condition they improve the game. Step 4 (Recast) is built behind ?nav and measured better (see CLAUDE.md); it becomes the default only after Arnav plays it. Step 6 is open.

Arnav asked to check nine GitHub projects (Jolt Physics, Terrain3D, Effekseer, Recast navigation,
FastNoise2, meshoptimizer, ozz-animation, Material Maker, voxel tools) for use in Wildbond, take
their ideas, and cross-check what we have built with the playbooks in
github.com/gamedev-skills/awesome-gamedev-agent-skills.

Ground rules that decided every verdict: browser game, three.js 0.186 **WebGPU** (pinned), Rapier
0.20, assets generated in code (no authored effect/texture files), no tunable numbers in .js,
both battle modes stay.

## 1. Which repo is better here

| Project | Browser build | Verdict | Why |
|---|---|---|---|
| **Recast navigation** (recast-navigation-js 0.44.0, MIT) | yes, WASM, no special headers | **Prototype behind `?nav`** | Real paths for wild creatures and the companion, dynamic obstacles for gates, off-mesh links for the wind bridge. Today they steer with one knee-high ray (src/actors/obstacle.js) and can wedge on walls. |
| **meshoptimizer / gltfpack** (1.3.0, MIT) | yes; three reads it with `MeshoptDecoder` + `KTX2Loader` | **Adopt** | Shrinks the 168 MB `public/models/forged` (geometry + KTX2 texture compression) and gives a simplifier for distance LODs. |
| **Jolt Physics** (jolt-physics 1.1.2, MIT) | yes, WASM | Ideas only | Rapier already does our heightfield, character controller and casts; switching rewrites all of them and adds manual memory management. Gains (ragdoll, buoyancy) don't pay for that. |
| **FastNoise2** (v1.1.1, MIT) | WASM zip, no JS binding | Ideas only | Terrain generation is already in a worker (boot 3.5 s); new noise would move every hand-placed gate, bridge and clearing. |
| **Material Maker** (1.8, MIT) | desktop only | Ideas only | Exports image files (breaks the procedural rule) and no TSL path. Good for designing a texture, then porting the maths to TSL. |
| **ozz-animation** (0.17.0, MIT) | WASM, no JS binding | Not used | Duplicates three's AnimationMixer and would fight our procedural motion layers. |
| **Effekseer** (WebGL runtime, MIT) | WebGL only | Not used | Can't share our WebGPU renderer (the community WebGPU port needs a forked three 0.183), and effects ship as asset files. |
| **Terrain3D** (MIT) | Godot only | Not used | GDExtension, no web build. |
| **Voxel Tools** (Zylann, Godot; Unity ones experimental) | no | Not used | Engine-locked, and we have no voxel terrain. |

## 2. Ideas taken from the repos (built our way)

| Idea | From | Where it goes |
|---|---|---|
| Two-bone IK: feet planted on slopes, head/paw reach | ozz-animation | creatures.js procedural layer after the clip, like the look-at. Creatures on the Cinder slopes float a paw today. |
| Character "stick to floor" + stair step + slope slide | Jolt CharacterVirtual | player controller in src/physics (Rapier has autostep/snap; tune and test them against Jolt's behaviour list). |
| Buoyancy bob | Jolt | water float already exists (depth.js); add a damped bob per body size. |
| Clipmap / far terrain LOD, height-based layer blend | Terrain3D | terrain.js far ring; splat blend by height (rocks show through grass at the top of a mound, not a linear fade). |
| Ribbon trails, distortion, mesh-sheet effects | Effekseer | vfx.js (G1 left ribbons/decals/sheets undone): one ribbon geometry + the existing shader family, data in movefx.json. |
| Domain-warped noise designed in a node editor | FastNoise2 / Material Maker | design looks in the free web node editor, hand-port to the brush baker / TSL. |
| Distance LODs for sculpted creatures | meshoptimizer simplifier, Transvoxel idea | per-species cache in creatures.js: a half-density surface-nets pass is the zero-dependency version; the simplifier if that looks worse. |

## 3. Cross-check with the gamedev skill playbooks

13 playbooks (game-ai, game-feel, camera-systems, performance-optimization, physics-tuning,
level-design, game-ui-ux, input-systems, threejs-scene-setup, threejs-materials-lighting, rpg,
save-systems, audio-design) were checked item by item against the code.

**Already right:** fixed 60 Hz step with catch-up and gap clamp; frame-rate-independent camera
smoothing, sphere-cast pull-in, recentre; temperament state machine with notice build-up and
hysteresis; hit-stop, zoom punch, reduced motion; soft-lock guard (spare Seal Cards, gate
`requires`/`behind`, all three eggs played through); pools and shader warm-up; text scale and
high-contrast rings.

**Bugs and gaps found (verified in code where marked ✔):**

| # | Problem | Evidence | Impact | Size |
|---|---|---|---|---|
| A1 ✔ | **Effects volume 0 also mutes music and ambience; master applied twice** | soundscape.js:31 routes into `sfx.master`, whose gain is master × effects (sfx.js:19, screens.js:276) | high | S |
| A2 | Browser-default compressor squeezes the whole mix from -24 dB (pumps on hits) | sfx.js:29 | med | S |
| A3 | Sliders are linear gain, not loudness | screens.js:276 | med | S |
| S1 ✔ | **A save with any other `version` (or damaged) reads as an EMPTY slot**, so New game overwrites it without asking | save.js:18 `d.version === VERSION` | high | S |
| S2 | No backup copy; failed writes (quota) are silent; pagehide saves mid-battle | save.js:70, main.js:400 | med | S |
| P1 | **The live fight cannot be paused**; settings unreachable in battle | main.js:372-418 never calls screens.handleInput there | high | M |
| P2 | Day clock and weather run under pause / journal / map / title | main.js:437-438 | med | S |
| P3 | No WebGPU device-lost handler (already caused a silent black screen) | renderer.js | med | S |
| I1 | Gamepad shows keyboard prompts (`lastDevice` never read); square deadzone | input.js:18,92; battleHelp.js:22; liveHelp.js:224 | med | S |
| I2 | Rebinding: no conflict check, no reset; no mouse sensitivity / invert-Y in settings | screens.js:252 | med | S |
| I3 | Roll/seal pressed during cooldown are dropped, not buffered; no jump buffer/coyote | live/controls.js:31, physics.js:161 | med | S |
| G1 | Wild creatures see through houses/rocks/hills (no line-of-sight), undercutting crouch/ambush | wild.js:75-88 | med | S |
| G2 | No stuck guard: charging/fleeing creatures jitter on walls (Recast fixes the cause) | wild.js:218 | med | S |
| G3 | Companion/wild tuning hard-coded in .js (breaks the house rule) | companion.js:14, wild.js:80-82,229-231 | low | S |
| R1 | Only the apprentice is interpolated; companion, wild, villagers judder on 120-144 Hz screens | player.js:189 vs companion.js:118, wild.js:226 | med | M |
| F1 | Jump landing has no dust/sound/squash; shake is on/off only | arena.js:307 | low | S |

Not settled by reading (needs a live profile): per-frame `new Vector3`/`clone()` garbage (~60 sites)
and gamepad reach of the settings sliders.

## 4. Work order

Each step ends verified (node tests + a headless real-GPU check, programs 73/93) and committed.

1. **Fix pass (audit S items):** A1-A3, S1-S2, P2-P3, I1-I3, G1, G3, F1. New checks: audio
   routing (each slider moves only its bus), save migration (old/new/damaged slot), device-lost
   simulation, LOS ambush.
2. **Pause everywhere (P1):** Esc in both battle modes; the live fight freezes its clock.
3. **Actor interpolation (R1):** previous/current position per actor, blended in render.
4. **Recast prototype behind `?nav`:** bake in genWorker from the heightfield + house/rock/gate
   colliders; companion and wild creatures follow paths; gates are tile-cache obstacles removed
   when opened; the wind bridge an off-mesh link. Pass: e5-respect still 0 houses entered, stuck
   frames down, path success per zone, boot cost measured. Default only after Arnav plays it.
5. **meshoptimizer:** one forged model through native gltfpack `-cc -tc -kn`, check bone names,
   face seat, `creatureExtent`, programs; then the rest. Target dist well under 100 MB.
6. **Ideas pass:** two-bone foot IK, ribbon trails in vfx.js, height-based splat blend, creature
   distance LOD.

## 5. Needs Arnav's OK before starting

- Adding npm dependencies `recast-navigation` (+ `@recast-navigation/three`) and `meshoptimizer`.
- Downloading the native gltfpack binary (the npm one cannot write KTX2 textures).
- Installing the skill playbooks into ~/.claude (we only read them for this audit).
