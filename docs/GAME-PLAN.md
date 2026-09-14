# Wildbond — game plan

The readable version is published as an artifact ("Wildbond"). This file is the working copy
for build sessions. When a playtest contradicts a number here, change the number here.

## Pitch
Hearthvale's summit shrine holds a Guardian the old wardens bound with Seal Cards. The seal is
cracking and void creatures now come out at night. You are the warden's apprentice. The old way
chained creatures; you will bond with them.

**Pillars**
1. **See it, stalk it.** Every wild creature is visible and has a temperament. A quiet approach earns the first move.
2. **Timing is trust.** Turn-based, but every strike and block has a timing window.
3. **Bonds shape the world.** Companion types open paths; how you raise a creature decides what it becomes.

## Core loop
Explore → spot a creature → approach (ambush or be charged) → battle with timing → seal or defeat →
grow the bond → open new gates → stronger zone → the Guardian.

## Hearthvale (~480 × 480 m)
| Zone | Level | Mood | Creatures | Entry |
|---|---|---|---|---|
| Emberwick | — | warm lanterns, hearth, warden's lodge | none | start |
| Sunmeadow | 2–5 | golden grass seas, wind | wind, grass, fire (dusk) | open |
| Silverrun | 4–7 | river mist, stepping stones, falls | water, grass | open |
| Mossglen | 6–9 | dim old forest, fireflies, ruins | earth, grass, void + origin (night) | **Burn** brambles (fire) |
| Cinder Steps | 9–12 | red terraces, heat haze | earth, fire | **Smash** boulders (earth) |
| Sealed Shrine | 12 | wind-torn summit | Vaelgrim, the Guardian | **Gust** across the gap (wind) |

Map sketch (SVG coordinates, 480 = full width, y down = south): Emberwick (258, 390);
Sunmeadow east (300–460, 240–430); Mossglen west across the river (20–170, 180–420);
Cinder Steps north-east (260–450, 50–230); Shrine peak (356, 54). Silverrun flows from falls at
(150, 40) south past Emberwick's west side. Gates: bramble (190, 296), boulder (304, 236),
gust bridge (356, 92).

Every gate opens from any starter: fire and wind are catchable in Sunmeadow, earth in Mossglen.

## Creatures (19)
**Starter lines** (middle forms playable, finals in the journal only)
- **Cinderlet** fire serpent, whiskers. Lv14: mostly fire moves → Embercoil (fire); won 3 fights in rain → Scaldrin (water). Final: Lung Wei.
- **Tuskit** earth calf, tusks. Lv14: never fainted → Boulderhide (earth); fought in Mossglen ×5 → Mosstusk (grass). Final: Gorrunn.
- **Zephling** wind cub, chain collar. Lv14: mostly wind moves → Galefang (wind); won 3 fights at night → Duskmaw (void). Final: Fenrekk.

**Wild**
| Creature | Type | Body | Temperament | Where |
|---|---|---|---|---|
| Thistlewisp | wind | dandelion puff sprite | skittish | Sunmeadow, day |
| Emberfly | fire | lantern moth | curious | Sunmeadow edges, dusk |
| Bramblehog | grass | thorn hedgehog | territorial | Sunmeadow, Mossglen |
| Rillfin | water | river salamander | playful | Silverrun |
| Mirebloom | grass | lily-pad frog | docile | Silverrun banks |
| Pebblehorn | earth | rock-shelled goat beetle | docile | Mossglen clearings |
| Hollowmoth | void | torn-shadow moth | aggressive | Mossglen, night |
| Glowcap | origin | mushroom spirit | shy, rare | Mossglen, night |
| Cragmaw | earth | basalt lizard | aggressive | Cinder Steps |
| Vaelgrim | origin | antlered stag-wolf in chains | Guardian, 3 phases | Sealed Shrine |

Creatures are built from body plans (serpent, quadruped, moth, puff, mushroom, lowbody) plus parts.
Evolution grows and swaps parts. All 19 are judged together in a lineup view before battle uses them.

## Battle: Resonance
- 1v1, party of 4. Move effectiveness is shown on the button before committing.
- Attack: a ring closes on the target, with impact at 600 ms. **Resonant** window 510–690 ms (×1.3 damage, +20 Bond). **Perfect** window 565–635 ms (×1.5).
- Defend: foes show an **intent** (the type of their next move). **Brace** in the mirrored window for −40% damage (−70% on Perfect, +Bond).
- Bond 100 → **Surge**, the creature's signature move.
- Seal Card: its own ring. Base chance is the original formula; Resonant ×1.25, Perfect ×1.5. Three shakes.
- Feedback on every hit: hit-stop, camera punch, type-coloured particles, synthesized SFX. A pentatonic chime on Resonant hits.

## Growth and structure
- XP: reaching level L costs L³ total. Moves learned by level.
- Branch conditions tracked per creature: move-type tallies, wins by day/night/rain, ever fainted, zones fought in.
- Waystones heal and save. Emberwick hearth does the same. Day/night: 16-minute cycle.
- Slice: prologue egg choice → Sunmeadow tutorial → first seal → Mossglen → Cinder Steps → gust bridge → Vaelgrim (3 phases; calmed, not sealed) → epilogue at dawn.

## Look and sound
- GPU grass that sways and parts around actors. Low sun, long soft shadows, aerial haze.
  A palette per zone. Rim-lit creatures. River with depth colour and foam.
- The apprentice: hooded cloak, trailing scarf, seal lantern at the hip that brightens with Bond.
- UI built around the Seal Card: dark glass panels with gold linework, a radial move ring in
  battle, HP and Bond as arcs, the journal as a card binder.
- Audio synthesized: zone ambience, surface footsteps, formant creature voices, type-shaped hits.

## Tech stack
three.js 0.186.0 WebGPURenderer + TSL · Rapier 0.20 · Vite 7 · WebAudio · DOM/CSS · JSON · localStorage.
Rejected: Babylon.js, Godot web export, Unity/Unreal, React Three Fiber.

## Build stages (each playable, verified in Arnav's browser, committed)
1. **Foundation** — renderer + fallback, Rapier, fixed-step loop, input, modes, debug overlay. *Done when:* an empty lit scene runs at 60 fps with a live frame-time readout.
2. **Hearthvale** — terrain from zone shapes, blended ground, river + falls, GPU grass, scatter, sky with day/night, haze, Emberwick. *Done when:* all six zones are recognisable by mood alone.
3. **The apprentice** — rig, walk/run/crouch/jump on slopes, camera. *Done when:* Emberwick → the cliff base walkable with no clipping or snags.
4. **Living creatures** — builder v2, 19 designs, lineup view, temperament AI, spawns, companion. *Done when:* temperaments readable by watching.
5. **Resonance battles** — arena, timing, Bond/Surge, intents, seal ring, VFX, radial UI. *Done when:* victory, defeat and a seal all play, and timing visibly matters.
6. **Bonds and growth** — prologue, party, journal, XP, branching evolution + morph, save. *Done when:* a creature evolves down its predicted branch and survives a reload.
7. **Gates and the Guardian** — Burn/Smash/Gust, waystones, Vaelgrim, epilogue. *Done when:* the slice is finishable from each starter.
8. **Polish** — audio, weather, title/settings, performance, timing assist, reduced motion, remapping, a sculpted smooth-blend pass over creature bodies, a blue-hour sky below the horizon, pipeline pre-warming. *Done when:* 60 fps at 1080p on the RTX 3050, title screen to epilogue without errors.

## Numbers to tune (starting values)
| Value | Start | Test | If it fails |
|---|---|---|---|
| Resonant window | 180 ms | new player lands ≥60% after 5 battles | <40%: widen by 30 ms |
| Perfect window | 70 ms | 15–30% hit rate when engaged | >40%: narrow by 15 ms |
| Resonant / Perfect damage | ×1.3 / ×1.5 | wild fights last 3–5 turns at parity | <3 turns: ×1.2 / ×1.35 |
| Brace | 40% / 70% | still lose some fights 3 levels above | unlosable: 30% / 55% |
| Bond per Resonant hit | 20 | Surge about once per boss phase | never: 25 |
| Creature sight | 18 m, 110° | careful ambush succeeds 50–70% | >85%: 22 m |
| Crouch detection | ×0.5 | used deliberately, not always | always: slow crouch speed |
| Day length | 16 min | dusk and night seen in the first hour | missed: 12 min |
| Frame budget | 16.7 ms | p95 at 1080p on the RTX 3050 | over: cut grass density first |

## Not in this slice
Dual types · playable final evolutions · trainer battles, shops, economy · status effects beyond
Burn/Soak/Root · multiplayer, trading.
