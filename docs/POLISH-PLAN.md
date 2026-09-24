# Wildbond — polish pass (2026-09-24)

Written after a follow-camera audit of every zone, the apprentice, a battle and the creature
lineup (`scripts/checks/audit.mjs`, `c1-bodies.mjs`). Phases A–D of `HANDOFF-PLAN.md` are done;
this list slots in **before** E, because each item fixes something a player sees in the first
five minutes. Same rules as the handoff plan: one task, one check, one commit; numbers in
`data/*.json`; judge from screenshots taken through the player's own camera.

## What the audit found (worst first)

| # | Seen | Why it hurts |
|---|------|--------------|
| 1 | The apprentice is a faceless blue hood; up close and backlit it is a dark blob | The hero is on screen 100% of the time; Pokémon/Palworld trainers read instantly by face, hair and colour blocks |
| 2 | Battles: the foe (Emberfly) is tiny and far off, houses crop the frame, no sense of arena | The core loop looks like a screenshot of the overworld, not a battle |
| 3 | Creatures: many share one quadruped body in different colours; eyes small and half-lidded; heads < 0.35 of body; Cinderlet has an orange rod through its face | Monster games live on silhouette and face; recolours read as filler |
| 4 | River: the water is a slab with a hard straight edge standing above the bank | Breaks the painted look at a glance |
| 5 | Hearth flame is a flat orange cone | Fire is the village's focal point |
| 6 | Village square: blotchy dirt meets grass along a hard line; no people, no clutter | Reads as a test level |
| 7 | Frame: dusk in the village 29 ms, Sunmeadow follow camera 21.6 ms (budget 16.7) | Stutter at the two most-seen moments |
| 8 | Characters vanish into dark backgrounds at dusk/in shade | No rim light; outlines alone are not enough |

## Tasks

### P1 Frame budget at dusk and in Sunmeadow
- Diagnose with in-session A/B (hide lamps' lights, lamp shadows, grass layers, AO) at the
  audit's `dusk` and `sunmeadow` spots. Likely: point lights with shadows or per-light shader
  variants at night; the near grass layer seen from a low follow camera.
- Check: `audit.mjs` medians ≤ 16.7 ms at every spot (GPU in P0/P3, >6 GB free commit).

### P2 Character rim light
- `stylized.js`: optional rim term for characters (creatures, apprentice): `pow(1 − N·V, k)` ×
  sky-tinted colour, stronger on the shade side; uniforms in `style.json` (`rim.amount`, `power`).
- Check: dusk and backlit apprentice screenshots — character silhouette brighter than the
  background behind it along ≥ 70% of the outline.

### P3 The apprentice v2
- `src/art/apprentice.js`, `data/apprentice.json`. Chibi-hero proportions (head ≈ 1/4.5 of
  height), the hood down by default (drawn as a collar/cowl), a visible face using the creature
  face kit (eyes, brows, mouth; blinking), hair mass (3–5 SDF-blended lumps with a fringe),
  colour-blocked outfit: short tunic, belt with a Seal-Card pouch, satchel strap across the
  chest, scarf (already simulated), gloves, two-tone boots. Palette in JSON.
- Check: close-up and follow-camera screenshots — face readable at follow distance (eyes ≥ 6 px
  at 1080p), 4+ distinct colour regions.

### P4 Battle staging
- `src/battle/arena.js`, `data/arena.json`. On battle start: pick a clear spot (no buildings in a
  12 m radius; slide the arena along the approach direction until clear), scale both creatures
  to a battle size (small species up to a minimum on-screen height), face them to each other,
  frame a three-quarter camera (player's creature near-left, foe far-right, both ≥ 22% screen
  height), soft background (depth-of-field blur behind 10 m, or a vignette fallback if DOF costs
  > 1.5 ms), a trodden ground ring decal. Intro: 0.6 s camera swoop.
- Check: battle screenshot — foe ≥ 22% of screen height, no building inside the frame's
  middle 60%, both creatures facing each other.

### P5 Creatures v3 proportions (was C4)
- Data first (`creatures.json`, plans): head ≥ 0.35 × body, eyes ≥ 0.22 × head and fully open
  in idle, one exaggerated signature feature per species. Fix Cinderlet's face rod.
- Give recoloured quadrupeds distinct body plans: vary leg count/length, neck, tail shape, ears,
  back crest; aim for 12 silhouettes that differ in a black-fill test.
- World scale: wild creatures at 1.2–1.6× current so they read next to the apprentice.
- Check: lineup black-silhouette render — no two species with IoU > 0.8.

### P6 River banks
- `river.js`: fade water alpha and add foam where water depth → 0 (depth from the bed texture);
  lower the water mesh edge into the bank; sand/pebble shoreline on the terrain side.
- Check: Silverrun screenshot — no hard straight water edge; a foam line along the bank.

### P7 Hearth fire (E2 early)
- Shader flame: 3 crossed billboard ribbons with scrolling noise alpha, warm core → orange →
  transparent; ember particles; a smoke column; light flicker already exists.
- Check: close-up — flame silhouette changes between two frames 200 ms apart.

### P8 Village dressing (E1 + E3 early)
- Soft grass↔dirt edge (grass density fades over 2 m instead of a line), cobble path texture on
  the square, props (crates, barrels, sacks, flower boxes, a notice board, washing line), and 3
  villagers idling (the apprentice kit, different palettes).
- Check: village screenshot has ≥ 12 props in view; frame budget holds.

Then continue with `HANDOFF-PLAN.md` E → F → G.
