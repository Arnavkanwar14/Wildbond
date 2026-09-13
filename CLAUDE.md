# CLAUDE.md — Wildbond

Read this and `docs/GAME-PLAN.md` before proposing anything. Decisions here are settled.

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
- Every stage ends playable, verified in Arnav's real browser (not the Claude in-app browser,
  which has no GPU), and committed before the next begins.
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
```

## Progress
- **2026-09-14** Plan written (`docs/GAME-PLAN.md`). Stage 1 (foundation) in progress.
