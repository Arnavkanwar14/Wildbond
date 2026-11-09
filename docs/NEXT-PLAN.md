# Wildbond — next plan (new machine, 2026-10-17)

Every stage of HANDOFF-PLAN (A–G) and POLISH-PLAN (P1–P8) is built. All 34 species have hand-built
Blender models, and `scripts/checks/play-full.mjs` plays the whole game on all six starter/branch
paths. This plan covers what is left, and what the new machine makes possible.

**The new machine:** Lenovo LOQ, i7-13700HX (24 threads), 16 GB RAM, RTX 5060 Laptop 8 GB
(Blackwell). The old one was an RTX 3050 Laptop 4 GB. Many past decisions were set by that 4 GB
card: 1k creature bakes, an 18k-triangle creature budget, a 2048 shadow map, short grass and forest
distances, Blender bakes one at a time.

**Rules that still hold** (from CLAUDE.md and Arnav): creatures are hand-built in Blender from
myth/legend/Pokémon/Aniimo inspiration in the chibi style, with no AI generators. Free tools first.
Every stage ends verified on the real GPU and committed. Tune through `data/*.json`.

---

## Stage 0 — Move in (do first; about an hour)

1. **Commit the path migration.** 37 check scripts had their output path rewritten from the old
   machine's user (`bifro`) to `Arnav`. Verified: `audit.mjs` ran and wrote its shots.
2. **Create the GitHub remote.** There has never been one, so this folder is the only copy of the
   project. Make a private repo under `Arnavkanwar14` (`gh auth switch -u Arnavkanwar14`, then
   `gh repo create wildbond --private --source . --push`, then switch back), so the rule to "commit
   and push every verified feature" can actually work. *Needs Arnav's OK: it is the first time
   the code leaves the machine.*
3. **Re-measure on mains power.** The first measurement here was on battery (58 %, Balanced plan),
   and it matched the old 3050 almost exactly: village 17.3 ms, Sunmeadow 13.2, Mossglen 15.9,
   Silverrun 7.2, Cinder Steps 10.8, dusk 18.0, battle 12.6. A laptop GPU is power-capped hard off
   the charger. Plug in, choose the Best Performance power mode, and re-run
   `WILDBOND_TAG=ac node scripts/browser.mjs scripts/checks/audit.mjs` and `budget-split.mjs`.
   Record both sets of numbers in CLAUDE.md. **Every budget in this plan comes from this
   measurement**, so do not skip it.
4. Update the stale machine facts in `~/.claude/CLAUDE.md`. It says Python, git, node and gh are
   not installed, but all four are. It also gives driver 581.95; the installed driver is 617.42.
5. `npm install` printed that esbuild's install script was not approved. Vite runs regardless.
   Approve it with `npm install-scripts approve esbuild` so a later reinstall stays quiet.

**Verify:** `git log` is clean, the remote shows the commits, both measurement sets are in
CLAUDE.md, and `node scripts/test-battle.mjs` passes 19/19.

## Stage 1 — Graphics quality presets (the foundation for everything visual)

**Built 2026-11-07.** `data/quality.json` + `src/render/quality.js`; Settings → Graphics (applies on restart);
first run benches GPU ms at the title (5060: 3.1 ms → High). Measured with `quality-tiers.mjs` (headless, 1600×755, plugged in),
GPU ms per spot village/sunmeadow/mossglen/silverrun/cinder/dusk — Low 1.8/2.1/2.1/1.8/1.1/1.8, Medium 3.0/3.5/3.4/3.0/2.6/3.0,
High 3.5/4.0/3.9/3.5/2.7/3.3; worst frame median 9.4 ms (High, village). Not done yet: the creature hero LOD (Stage 3) and
forest draw distance (the forest has no distance cull; High only pushes the leaf-card fade).

The only graphics setting today is a resolution slider. Raising budgets to suit the 5060 would
make the game slower on every weaker machine, including the old 3050. Add a **Graphics:
Low / Medium / High** row to the settings screen. Each preset is a block in `data/render.json` and
sets these values:

| knob | Medium (= today, the 3050 baseline) | High (5060) |
|---|---|---|
| `pixelRatioMax` | 1.5 | 2.0 |
| shadow `mapSize` | 2048 | 4096 |
| grass near/far ring distances and density | today | larger, measured |
| forest and rock draw distance | today | larger, measured |
| GTAO | on | on, with more samples |
| creature model | 18k triangles, 1k maps | hero LOD (Stage 3) |

Low drops the shadow map to 1024, turns off AO and shortens grass. Pick the default on first run
from a two-second `game.bench()` at the title screen, and store it with the other settings.

**Verify:** new `scripts/checks/quality-tiers.mjs` boots each tier and reports frame medians in
the audit spots. High must stay under 16.7 ms on the 5060 plugged in. Medium must match today's
numbers. No tier may add a shader program during play (check with `forest-programs.mjs`).

## Stage 2 — Spend the headroom (each change measured A/B in one session)

The known open items, in order of what a player sees most:

1. **Mossglen shadow floor - tried and dropped 2026-11-09** (built, measured <1% change: the canopy casts no visible
   shadow there; the zone reads teal-grey from its grade, not dark - see CLAUDE.md). Original note: Mossglen is the darkest zone under its canopy, because a shadowed
   surface gets no light except ambient. Mix a little light colour back into the shade band
   inside `stylize()` (`src/render/stylized.js`). Already documented as needing its own session.
   Judge it in `audit.mjs` shots from Mossglen and the village at dusk.
2. **Blue-hour sky - done 2026-11-09** (data only: the Phase A twilight dome already covered the black; it read magenta
   with an orange horizon all round, now blue overhead, warm toward the sunset; scripts/checks/blue-hour.mjs).
   Original note: For about 24 s of every day, while the sun is 1–6° below the horizon, the
   SkyMesh goes brown-black. Add a gradient over the dome for that window.
3. **D2 forest leftovers - floor done 2026-11-09** (src/art/floor.js: 3.4k ferns, 96 fallen logs with box colliders, 658 mushroom clusters; +0.3 ms GPU in Mossglen; scripts/checks/floor.mjs). Tube trunks + far LOD done 2026-11-09 too: trunks are curved tubes with root buttresses and arching branches; LOD is per instance in the vertex shader (far crowns grow back to full size as their cards fade, floor dressing shrinks away past trees.lod.floorFade, per tier). No chunk swapping: chunks are 96 m and finer ones would add hundreds of draws while the whole forest costs 0.2-2.8 ms on the 5060 (scripts/checks/forest-cost.mjs). Original note: ferns, fallen logs and mushrooms (reuse `rocks.js`-style
   generators and the forest instancing); tube trunks; and a far billboard LOD so High can push
   the forest draw distance without paying full cost for every tree.
4. **D3 leftovers - done 2026-11-09** (terrain.js: per-vertex curvature `curve` -> worn pale lips on convex edges beside rock, darker feet; distance-weighted warm/cool far colour; 0 ms A/B; scripts/checks/terrain-look.mjs). Original note: lips on the Cinder Steps risers, and macro colour variation in the far terrain.
5. **Cascaded shadows:** retry `CSMShadowNode` after upgrading three.js. In 0.186 it throws at
   shader build. Only worth doing on High.
6. **Stage-8 performance debts - done 2026-11-09** (boot 4.9 -> 3.5 s: heightfield grids + surface bytes in src/world/genWorker.js, byte-identical; cold-cache warm-up 34.5 -> 11.3 s: concept blockouts no longer warmed, and authored-model species skip the body sculpt useModel threw away; forest programs were already 63 total, not per chunk). Original note: move the 3.3 s of CPU texture and heightfield generation at boot
   into a worker; stop forest chunks compiling a separate vertex program each (~370 at boot).

**Verify:** `audit.mjs` before and after each item in the same session; `play-full.mjs` (EGG=0,
BRANCH=a) still passes; no new shader programs during play.

## Stage 3 — Better creature models (hand-built, same pipeline)

The pipeline is `tools/blender/designs/<id>.py` → `build_creature.py` → `bake.py` →
`public/models/<id>.glb`. Its limits were set by the 4 GB card.

1. **A hero LOD.** Bake starters, finals and Vaelgrim at 2k colour/normal/glow maps and about
   35k triangles. Keep today's 18k / 1k build as the Medium LOD. `bake.py` takes the tier as an
   argument; `spec.model` picks the file for the current preset.
2. **C4 proportions pass** (the one open item from the creature plan). Adjust it in data, judge it
   in the lineup (`L` in dev), and record each change against `review.mjs` sheets.
3. **The apprentice in Blender.** The camera sits behind him for the whole game, and he is still
   the procedural rig. This is the biggest visual gap left. Plan it like the creatures:
   concepts first, Arnav picks one, then build. Villagers reuse his rig.
4. **Parallel bakes.** With 24 threads and 8 GB, run Blender bakes on the GPU in parallel
   (`rebuild.sh` across species). Check that Blender 5.2's Cycles supports Blackwell (sm_120)
   first; if it does not, fall back to CPU bakes, which are still parallel.

**Verify:** `review.mjs` + `scripts/sheet.py` side-by-side sheets (old vs new) for Arnav's
verdict; `creature-cost.mjs` shows the frame cost of a battle with two hero LODs; the lineup
compiles no new programs per species.

## Stage 4 — Gameplay gaps (found by the agent playthroughs)

1. **Objective guidance in the world - done 2026-11-09** (`errands.updateMarks`, scripts/checks/errand-marks.mjs:
   gold "!" / teal "?" badges over villagers, an arrow to the nearest objective at the screen edge or over it).
   Original note: Errand goals are now marked on the map (`M`). Still
   missing: a "!" over a villager with an errand to give and a "?" over one waiting for a
   return, plus an arrow at the screen edge pointing to the current objective. No minimap
   (Arnav chose the map-only option on 2026-10-12).
2. **Choosing which move to forget - done 2026-11-09** (engine `choose-forget`, battle picker, test + scripts/checks/forget-move.mjs).
   Original note: With four moves known, a new move silently replaces the
   oldest. Let the player choose (`monster.js` already notes this as a journal job).
3. **The first evening - done 2026-11-09** (startHour 16.9 -> 8.0; scripts/checks/start-hour.mjs shows daylight on hatch). Original note: A new game starts at 16:54, so night falls within minutes of hatching.
   Consider a morning start so the valley's first impression is daylight. This is a single value,
   `daynight.startHour`.
4. **Seal Card tightness - done 2026-11-09** (cards: Ysolde already spares 2 at zero; gates: her errand offer and reminder now say what each gate needs and where fire lives). Original note: The game starts with 6 cards, and the three gates need three types.
   An unlucky player can reach the Bramble Gate without a fire creature and with no cards left
   until they do the errands. This can be recovered from, so the only change suggested is a
   hint line from Ysolde.
5. **More content.** There are 3 errands, 1 guardian and 6 zones. A second region or post-game
   needs Arnav's design input before any building. Use `game-design` and `build-planner` for it.

**Verify:** extend `play-full.mjs` for each new item (for example, assert that the "!" disappears
once the errand is accepted). Run all six paths before committing balance changes.

## Stage 5 — Builds you can hand to someone

1. **Production build - done 2026-11-09** (npm run build: one 5 MB JS chunk, dist 260 MB of which 168 MB is public/models/forged; play-full EGG=0 BRANCH=a passed against npm run preview: 26 fights, 8.4 sim minutes, no issues, no console errors, guardian first try. Its bot now picks only moves it can pay Focus for). Original note: Run `npm run build` and `npm run preview`, then point `play-full.mjs` at
   the preview URL. The playthrough has only ever run against the dev server.
2. **Web release (free):** GitHub Pages from the new remote, or itch.io as an HTML5 game. Both
   need a WebGPU browser (Chrome/Edge/Brave). Add a clear message for browsers without it.
3. **Desktop window** (the question asked earlier): wrap the build as an app.
   - *Tauri* uses Windows' built-in WebView2, which is Chromium-based, for a ~10 MB app.
     WebGPU support in WebView2 must be verified first.
   - *Electron* bundles its own Chromium, so WebGPU is guaranteed, but the app is ~150 MB.
   Start with a one-hour Tauri spike that boots the game and runs `boot-errors.mjs`-equivalent
   checks; fall back to Electron if WebGPU is missing.

**Verify:** `play-full.mjs` passes against the production build; the desktop app boots to the
title on a clean user account.

---

## Suggested order

Stage 0 → Stage 1 → Stage 2 items 1–2 → Stage 3 item 3 (apprentice concepts, in parallel with the
rest) → Stage 4 items 1–3 → Stage 5 → the rest of Stage 2/3 by preference.

Stage 1 comes before any visual upgrade because it is what keeps "better on the 5060" from
becoming "broken on everything else".
