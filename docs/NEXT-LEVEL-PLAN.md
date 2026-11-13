# Wildbond — next level plan (2026-11-10)

**Status: plan only. Nothing here is built. Arnav approves or cuts items; each approved item then becomes its own session prompt.**

How to read it: five tracks, then one ordered work list. Every item gives the problem, the evidence, the change, the cost in hours, the risk, and the check that will prove it. Evidence comes from this build on 2026-11-10: four new read-only probes (listed at the end), `scripts/sim-roster.mjs`, `scripts/sim-battles.mjs`, and 24 screenshots in `C:/Users/Arnav/AppData/Local/Temp/claude/audit/` (`nl-ui-*.png`, `nl-sight-*.png`).

One caveat on the evidence: the working tree still holds the unverified POLISH2 item 3 (the Guidance setting), so the screenshots show Guidance at Light. Nothing was edited for this plan except this file and the new probes under `scripts/checks/`.

## The five findings that matter most

1. **The valley ends before two thirds of the creatures can exist.** Wild creatures top out at Lv 12 and Vaelgrim is Lv 14, but wild evolutions need Lv 18 and final forms Lv 26. That is 15 of 34 species (9 wild evolved forms and 6 finals). After the epilogue the game returns to the title with nothing new to do. Reaching Lv 26 from Lv 14 takes about 55 more wins against the strongest wild creature (`nl-world-probe.mjs`, XP from `progression.json`). The creature work in track 1 only pays off if track 4 gives those forms somewhere to appear.
2. **The Vaelgrim balance target was measured against a boss with no phases.** `scripts/sim-roster.mjs:50` builds the fight without `phases`; the real fight passes them (`src/battle/controller.js:85`). Same player, 600 fights each: without phases 63 / 64 / 68 % (cinderlet / tuskit / zephling), with phases **35 / 35 / 44 %**. The documented 57–68 % is the wrong fight.
3. **Fights end before the deep rules switch on.** Early fights last a median 3 turns. In those fights the foe's Break bar fills in 0 % of fights, support moves are picked 1 % of the time, and opening with a support move does not raise the win rate (82 % against 82 %). At Lv 5 every move a starter knows is power 40 and free, so the only choice is the type (`nl-battle-probe.mjs`).
4. **The whole main road network is about two minutes of running.** 891 m of road, 17 fixed points of interest in 23 hectares, and the first gate is 30–44 seconds from the spawn with no battle needed on the way (`nl-world-probe.mjs`).
5. **The creature pipeline's slow step was rework, not GPU time.** The 15 starter-line creatures took 43 Kaggle runs and 45 concept jobs: about 3 of each per creature. The creatures that had real front/side/back sheets passed first time (docs/CREATURE-RECIPE.md, "Shape source" rule 1).

---

## Track 1 — Creature pipeline, faster

### Where the starter run spent its time (measured)

| Measure | Value | Source |
|---|---|---|
| Creatures made | 15 (3 starters, 6 mid forms, 6 finals), all in `public/models/forged/` | `ls public/models/forged` |
| Calendar window | 2026-10-28 19:46 to 2026-10-31 16:36, about 69 hours | `git log` |
| Hours with at least one commit | 27 (5 + 7 + 12 + 3 across the four days), so **at least 1.8 hands-on hours per creature**. This is a floor: waiting and review between commits is not counted | `git log --date=format:'%m-%d %H'` |
| Kaggle runs downloaded | 43 `tools/kaggle/dl_*` folders, **2.9 runs per creature** | `ls -d tools/kaggle/dl_*` |
| Concept jobs | 45 `tools/concepts/*.json`, **3 per creature** | `ls tools/concepts/*.json` |
| GPU time for one clean creature | about 17 min per Kaggle GPU (8 min of it the shape), two creatures at once | CLAUDE.md 2026-10-29; CREATURE-RECIPE rule 6 |
| Where the reruns went | Zenithowl 8+ runs (`dl_zen`, `dl_zen2`, `dl_zenhead`, `dl_zenmv`, `dl_zenmv2`, `dl_texpass`, seeds), Lunavore 5, Galefang 3, Salamagnus 2 | `ls tools/kaggle` |

So a clean creature is about 17 GPU-minutes, and the rest is rework. The recipe names the causes: a concept that does not fit the shape model (rules 3 and 5), a single paint try that came back speckled (Paint section), a head pick made in the wrong space (Head section), and one review round-trip with Arnav per creature.

### What is left to make: 19 species

The six starter-line finals are already forged and in game. What remains is the 9 wild base forms, their 9 evolved forms, and Vaelgrim. All 19 have hand-built models today (`public/models/<id>.glb`), so each has a fallback.

| Body plan | Species | Game skeleton | `forge_bind.py` profile | Clips |
|---|---|---|---|---|
| lowbody (10) | bramblehog, rillfin, mirebloom, pebblehorn, cragmaw, briarwarden, fossegrim, lotusage, monocrag, lindmaw | reuse (the plan Cinderlet uses) | **exists** (CREATURE-RECIPE, Rigging 2026-10-30) | the game's own lowbody clips |
| quadruped (1) | vaelgrim | reuse | **exists** | the game's own quadruped clips |
| moth (4) | emberfly, hollowmoth, obakandle, oneirmoth | reuse `src/art/plans/moth` | **new profile** | the game's own moth clips first; `data/clips/dragon` hover and flap (already retargeted for Zenithowl) only if those look stiff |
| puff (2) | thistlewisp, galeclock | reuse `src/art/plans/puff` | **new profile** | the game's own |
| mushroom (2) | glowcap, ringelder | reuse `src/art/plans/mushroom` | **new profile** | the game's own |

**No species needs a new skeleton.** Three body plans need a new bind profile (8 species); 11 species reuse a profile that already works.

### The batch plan

| # | Item | Problem | Evidence | Change | Hours | Risk | Check |
|---|---|---|---|---|---|---|---|
| C1 | One concept queue, one pick session | Concepts came in 45 separate jobs with a pick each time | `ls tools/concepts/*.json` = 45; ART-PICKS "Picks in one batch" | Ten line boards in ONE job: each wild line (base and evolved form side by side, so the family reads) and Vaelgrim. Text-to-image, traits first, `tools/concepts/sdxl.py STYLE` unchanged. Arnav replies once; `finish_picks.py` runs the forge-ready gate on all 19 | 3 mine, about 1 unattended GPU, 1 of Arnav's | A line board he rejects wholesale costs a second queue. Cap: one redo queue | `forge_ready.py` PASS for all 19; `status_tree.py` shows 19 approved |
| C2 | Two-wave Kaggle batch | Shape and paint ran as one job, so a bad shape wasted a paint, and one paint try was a gamble | CREATURE-RECIPE rule 6 and Paint section; Lunavore needed paint seeds 0 and 7 | Wave 1: three seeds per creature, shape only (Hunyuan 2.1 single image, the recipe's rule 2 for compact bodies, which the wild creatures are). Score each seed against its cut-out (silhouette overlap plus `symmetry.py` scores) and pick the best automatically; a clay sheet goes to Arnav only for the creatures whose best score is poor. Wave 2: two paint seeds of each winner at 768 px, 9 views. Both waves use both Kaggle sessions, two GPUs each | 3 to generalise `make_full_notebook.py` | 2.1 shrinks big attached parts (rule 3): the lily pad on Lotusage, Ringelder's ring, moth wings. Those go on the "show Arnav" list by default | Wave reports: per creature, 3 shapes scored, 2 paints, face count checked (head sphere at least 5k triangles) |
| C3 | Heads and review in one sitting | Head picks and reviews happened one creature at a time | CREATURE-RECIPE Head section | One contact sheet of the 19 chosen shapes' front renders; all head circles picked in one sitting into `prep_inputs.py HEADS`. One review sheet per wave, not per creature. The OWLv2 automatic pick stays unbuilt: 19 manual picks are about 40 minutes, less than building and testing it | 1 mine, 0.5 of Arnav's | A missed head pick costs one repaint | Review sheet shows the head row for all 19 |
| C4 | One bind profile per body plan | `forge_bind.py` handles lowbody, quadruped and dragon only | CREATURE-RECIPE Rigging 2026-10-30 | Add moth, puff and mushroom profiles (these skeletons are simple: wings and a body, a ball, a stalk and a cap). Then `rig_batch.sh` over all 19 and one in-game lineup | 4 profiles, 3 batch and lineup | Thin moth wings may come back as thick slabs; if so that species keeps its hand-built model | New `scripts/checks/nl-forged-batch.mjs`: every species loads, shader programs unchanged, `creatureExtent` within 20 % of the old model, clips play, GPU cost with 14 wild creatures active within +0.3 ms |
| C5 | Fix allowance with a stop rule | Rework had no ceiling (Zenithowl 8+ runs) | `ls tools/kaggle` | Known fixes only (`mirror_paint.py`, the eye pass, one reseed). **Two reruns per creature at most; after that it keeps its hand-built model** and is listed for later | 4 | Some species stay on old models | The lineup sheet marks each species forged or legacy |
| C6 | Keep the download small | Forged models are 175.6 MB for 15 species (about 11.7 MB each); 19 more would add about 220 MB to a 260 MB build | `ls -la public/models/forged`; CLAUDE.md 2026-11-09 | Re-export every forged GLB with 1024 px WebP colour maps from Blender. three.js reads WebP textures in GLB without a new dependency [to verify on one file first] | 2 | Visible softening on big finals; judge on Salamagnus before batching | Size before and after; `forged-all.mjs` screenshots side by side |
| C7 | Open starter-line debts | Zaratusk's curled tail and Zenithowl's face and tail paint are still open | CLAUDE.md 2026-10-31 | After the batch, with the same tools | 3 | Low | `forged-all.mjs` |

**Kaggle time for all 19:** wave 1 is 19 × 3 × 8 min = 7.6 GPU-hours; wave 2 is 19 × 2 × about 9 min = 5.7 GPU-hours. On four GPUs that is about 3.5 hours of wall-clock, unattended, in two sittings. Kaggle's weekly GPU allowance must cover 13.3 hours [uncertain: I believe it is about 30 hours a week; check the account page before launching].

**Target: 1.0 hands-on hour per creature** (20 hours for the 19), down from at least 1.8, with at most 3 hours of Arnav's time in three sittings (concept picks, flagged shapes and paints, the in-game lineup).

**A decision this track needs.** CREATURE-RECIPE (2026-10-31) records Thermarch, made from Arnav's own Meshy file, as "the quality bar for all creatures". This plan uses mesh-forge only, because the constraint is no paid services. If the batch does not reach that bar, the choice is Arnav's: accept it for wild creatures, or supply files himself as he did for Thermarch.

---

## Track 2 — Battle mechanics

### What the engine does in real fights (nl-battle-probe.mjs)

The probe runs the real engine with the sims' average player (`scripts/sim-play.mjs`: 20 % Perfect and 40 % Resonant strikes, 15 % parries and 35 % dodges), and with other policies for comparison.

| Fights | Policy | Win | Median turns | Break filled | Support share of actions | Turns where the best move was unaffordable | Focus left at the end |
|---|---|---|---|---|---|---|---|
| Early: starter against each zone's wild, 1,620 fights | best affordable move | 82 % | 3 | **0 %** of fights | 0 % | 14 % | 4.2 of 6 |
| Early | open with a support move | 82 % | 3 | 0 % | 11 % | 13 % | 4.1 |
| Early | Strike only | 72 % | 3 | 1 % | 0 % | 0 % | 5.7 |
| Early | best move, no timing at all | 50 % | 3 | 0 % | – | – | 3.3 |
| Early | best move, expert timing | 99 % | 2 | 2 % | – | – | 4.5 |
| Mid game: mid form against evolved wild at Lv 20, 1,620 fights | best affordable move | 91 % | 3 | 4 % | 0 % | 73 % | 1.6 |
| Mid game | open with a support move | **88 %** | 4 | 2 % | 25 % | 72 % | 1.8 |
| Guardian: lone lead Lv 13 against Lv 14 with phases, 900 fights | best affordable move | 38 % | 4 | 5 % | 0 % | 83 % | 1.6 |
| Guardian | open with a support move | **34 %** | 5 | 4 % | 21 % | 77 % | 1.6 |
| Guardian | random affordable move | 24 % | 5 | 7 % | 22 % | 49 % | 3.6 |
| Guardian | best move, no timing | 0 % | 3 | 0 % | – | – | – |
| Guardian | best move, expert timing | 97 % | 4 | 68 % | – | – | – |

What a starter can choose from (`roster.movesAt`): at Lv 5 Cinderlet knows Tackle, Ember and Mud Kick, Tuskit knows Tackle and Mud Kick, Zephling knows Tackle, Gust and Quick Jab. Every one is power 40 (or 18 × 2) and costs no Focus. The first move that costs Focus arrives at Lv 8 for Zephling and Lv 11 for the other two.

What this says about feel:
- **Timing decides fights; choices barely do.** Early win rate goes 50 % → 82 % → 99 % with timing skill, but only 76 % → 82 % between a random and a best choice of move.
- **Focus is a real constraint from the mid game** (the best move is out of reach on 73–83 % of turns) but does nothing in the first hour, where it ends fights two thirds full.
- **Break is an expert-only event.** It needs about three strong hits (35 each of 100, `battle.json breakBar`) in fights that last three turns.
- **Support moves are a trap.** Using one lowers the win rate by 3–4 points wherever it is tried.
- **Switching gives the foe a free hit** (`src/battle/engine.js:187`), and the switch picker shows no matchup against the foe's announced move (`nl-ui-14-battle-party.png`).
- Surge reads 0–1 % in the sims because each sim fight starts with empty Bond. In the game Bond stays on the creature between fights (`src/game/monster.js:77`), so Surge is more common in play than the sims show. No change proposed.

### Proposed changes (five, plus the measuring fix they depend on)

All of these change battle rules or tuning, so each needs Arnav's explicit yes under the standing rule. None touches the type chart.

| # | Item | Problem | Evidence | Change | Hours | Risk | Check |
|---|---|---|---|---|---|---|---|
| B0 | Measure the real boss (tooling, not a rule) | The Vaelgrim target is checked against a boss without phases | `scripts/sim-roster.mjs:50` has no `phases`; with them 35 / 35 / 44 % against a 55–80 % target | Pass `guardian.phases` in section 4b and print Break, support and Focus counts from the probe in both sims. **Then Arnav decides:** retune Vaelgrim down in data until the real fight sits at 55–80 %, or lower the target and keep the boss hard | 1.5 | The honest number will force a boss retune (steps of 2–3 HP, CLAUDE.md 2026-10-11) | `sim-roster.mjs` 4b prints with-phases rates; `EGG=0\|1\|2 g3-slice.mjs` still wins |
| B1 | A real choice at Lv 5 | Turn 1 of the first hour has no decision beyond type | Kits at Lv 5 are all power 40, cost 0; early Focus ends at 4.2 of 6 | Data only: each starter hatches with one Focus-2 move (its Lv 8–11 move, moved down) and its support move by Lv 6, so "spend now or build" exists from the first fight | 2 | Early matchups shift; the floor is every starter at least 35 % | `sim-battles.mjs` early table; probe: early "best move unaffordable" above 30 % |
| B2 | Break inside a normal fight | Break fills in 0–5 % of fights at average skill | Probe table; `battle.json breakBar` 35 / 25 / 10 of 100 | Data only: wild creatures get a shorter bar (`breakMax` per species, about 60), bosses keep 100. Target: Break in 25–40 % of early fights for the average player | 2 | A Broken foe skips a turn, so wins rise; trim wild HP by the same sims to hold the bands | Probe: early Break 25–40 %, win rates within ±3 points of today |
| B3 | Support moves worth a turn | A support turn costs more than it gives | Opening with support: 91 → 88 % mid game, 38 → 34 % at the guardian | Data first: stat moves give two stages (+50 %) and heals act first (`priority` 1). If the sim still shows a loss, the engine change is that a support move also halves the next hit taken | 2 (data), +2 if the engine change is needed | Stacked buffs on bosses; `stage.max` already caps at 2 | Probe: a "support then best" policy is within ±2 points of "best" and ahead of it in guardian fights |
| B4 | Foes that fight in character | Every foe picks moves by raw power, so the announced intent rarely changes what the player should do | `src/battle/engine.js:247-252` weights by power × type only | Use the temperaments the world already has (`spawns.json`): aggressive opens with its strongest move, skittish debuffs then weakens, territorial braces on turn 1, playful uses feint rings more, docile strikes. The weights live in data | 4 | Shifts every wild matchup a few points; needs one sim pass | `test-battle.mjs` cases per temperament; `sim-battles.mjs` bands hold |
| B5 | Switching as a read | A switch is a free hit for the foe, and the picker hides the matchup | `engine.js:187`; `nl-ui-14-battle-party.png` | Show strong / weak against the foe's announced move in the picker (UI only). Rule change: a creature switched in that resists the incoming move takes it as a dodge (−60 %) and gains 1 Focus | 1.5 (UI), 4 (rule) | The party-of-three boss fight is already 100 %; the lone-lead target is unaffected because one creature cannot switch | Probe gets a two-creature "switch on a bad matchup" policy; it must beat "never switch" on HP kept |

---

## Track 3 — In-game UI

Screens captured by `scripts/checks/nl-ui.mjs` at 1600 × 755. Every path below is under `C:/Users/Arnav/AppData/Local/Temp/claude/audit/`.

### Defects (things that are wrong)

| # | Defect | Screenshot | Fix | Hours |
|---|---|---|---|---|
| U1 | The quest tracker shows through the egg screen | `nl-ui-01-egg.png` (top right) | Hide the tracker while the prologue is open | 0.5 |
| U2 | The tracker sticks out from behind the journal's right edge | `nl-ui-09-journal-party.png`, `-quest.png` | Hide it while the journal is open | (with U1) |
| U3 | During a villager close-up the tracker stays up, and an empty toast pill sits on the top letterbox bar | `nl-ui-04-dialogue.png` | Hide the tracker and toasts while dialogue is open | 0.5 |
| U4 | A tutorial banner stays over the fight while a timing ring is live | `nl-ui-12-battle-ring.png` | Tips show only while the wheel waits for a choice | 0.5 |
| U5 | The move wheel has a blank quarter when a creature knows three moves | `nl-ui-10-battle-wheel.png` | Size the wheel to the number of moves, or put Strike in the free slot | 1 |
| U6 | The same move is described twice: on the wheel and in a card above it | `nl-ui-10-battle-wheel.png` | One place: the card keeps the detail, the wheel keeps name, cost and strong/weak | (with U5) |
| U7 | The foe's Focus diamonds and Break bar have no labels | `nl-ui-10-battle-wheel.png` (top right) | A small "Break" label and a Focus icon | 1 |
| U8 | On this RTX 5060 the first-run bench chose Graphics: Low in the headless run | `nl-ui-06-settings-top.png` | Check the pick in Arnav's own browser; if it repeats, the bench is reading a warm-up frame | 1 |

### Upgrades (things that are missing)

| # | Upgrade | Problem and evidence | Change | Hours | Risk | Check |
|---|---|---|---|---|---|---|
| U9 | Party strip and day dial on the HUD | While exploring, the screen shows no party health, no Seal Card count and no time, yet errands and spawns depend on night and dusk (`nl-ui-02-hud-first-seconds.png`, `nl-ui-04c-hud-meadow-dusk.png`). CLAUDE.md G2 lists this as not done | A compact party strip (type icon and health per creature), the card count, and a small sun-and-moon dial with the next dusk and dawn | 4 | More on screen; it follows the Guidance setting (hidden at Off) | `nl-ui.mjs` asserts the strip and dial exist and update after damage |
| U10 | The map reveals the whole game at second zero | Every gate, every zone and the Sealed Shrine are labelled before the player has left the square; the panel is 440 px wide on a 1600 px screen, and its legend is one line of small text (`nl-ui-08-map.png`) | Zones and landmarks appear when first entered or seen (new flags only); a larger panel; an icon legend | 5 | Hiding too much; the roads stay visible | `map-marks.mjs` extended: a fresh save shows Emberwick only |
| U11 | The quest tab lists the ending | All six steps down to "Calm Vaelgrim" are readable in the first second, and errands are not on the tab (`nl-ui-09-journal-quest.png`) | Show finished steps, the current one and the next; later ones read "???". Add errands under them | 1.5 | Low | `main-quest.mjs` extended |
| U12 | The Creatures tab is 33 identical question marks | No silhouette, no hint, no reward for filling it (`nl-ui-09-journal-creatures.png`: "Seen 1 · Bonded 1 of 34") | Seen creatures show a silhouette and where and when they live (from `spawns.json`); bonded ones show their tasks (G6) | 5 | Portraits must not add shader programs: draw them once at warm-up into a small atlas | New `nl-ledger.mjs`; program counts unchanged |
| U13 | A party card has no picture of the creature and its moves show no cost or effect | `nl-ui-09-journal-party.png` | A portrait from the same atlas; cost pips and one line per move | 3 | As U12 | `nl-ui.mjs` |
| U14 | Settings is 17 rows in one column | `nl-ui-06-settings-top.png` | Group under Sound, Picture, Play, Keys | 1.5 | Low | `p2-battle-help.mjs` still passes |
| U15 | Marra is the apprentice in other colours | `nl-ui-04-dialogue.png` | This is POLISH2 item 5 (track 5, X3) | – | – | – |

---

## Track 4 — Game design: world, map, quests, hooks, intro

### 4a. What well-made games do

Principles and the shipped games that show them. Nothing here is to be copied: no map, character, story or look. Sources are named at the end. Claims I could not confirm are marked [uncertain].

| # | Principle | A game that shows it | What the principle asks for |
|---|---|---|---|
| 1 | The opening shows the goal before it explains anything | *The Legend of Zelda: Breath of the Wild* — the first walk out onto a cliff shows the land and the distant castle | Within the first minute the player sees where the story ends and wants to go there |
| 2 | Teach by play, not by text | *Super Mario Bros.*, World 1-1 — Miyamoto's "learning through play": the level makes the player meet each idea safely | The first use of each rule happens in a situation built so the right action is the obvious one |
| 3 | Landmarks and sightlines pull the player | *Breath of the Wild* — the "triangle rule" from Nintendo's CEDEC 2017 talk: big shapes are landmarks, medium ones hide what is behind them, small ones set the tempo | Something worth walking to is always in view, and hills hide the next thing until the player crests them |
| 4 | Points of interest are spaced so travel is never empty | *The Witcher 3* — CD Projekt's "40-second rule" (Noclip interview): something to notice roughly every 40 seconds. The same studio later said one map was overcrowded | A steady rhythm of things to notice, without turning the map into a checklist |
| 5 | Show the lock before the key, and make the return trip new | *Hollow Knight* and the Metroid line — abilities open routes seen earlier; good ones let old areas be crossed differently | The player remembers a blocked place and comes back by choice; coming back shows something new |
| 6 | Quests come in layers: a main arc, side stories, and finds that need no log | *The Witcher 3* for side stories with their own point; *Breath of the Wild* for shrines and seeds found by looking | A player who ignores the quest log still finds things, and side quests teach or reveal |
| 7 | A short, a middle and a long goal are always visible | *Pokémon Legends: Arceus* — the next task, the species' research level, the overall rank | At any moment the player can name what they are doing in the next 2 minutes, 20 minutes and 2 hours |
| 8 | Collecting drives play, not just a count | *Pokémon Legends: Arceus* — each species has research tasks (catch, defeat, observe), so one catch is not the end. Reviews also call the tasks repetitive | Each creature gives several small goals that send the player back into the world |
| 9 | The world changes when the story moves | *Ōkami* — cursed land blooms again when the player restores it | After a story beat the player can see the difference without being told |
| 10 | The ending opens something | *Pokémon Legends: Arceus* — the last encounter needs the full collection [uncertain on the exact condition] | Credits are a milestone; the collection and the hardest content carry on after them |

### 4b. Wildbond scored against each principle

Measured from the data and the build (`nl-world-probe.mjs`, `nl-sightline.mjs`, `nl-ui.mjs`).

| # | Principle | Score | Evidence |
|---|---|---|---|
| 1 | Opening hook | **Missing** | The opening is one text card with four sentences and three egg buttons (`data/story.json` `prologue.story`; `nl-ui-01-egg.png`). Two seconds after hatching the tracker already reads "Burn the Bramble Gate" (`nl-ui-02-hud-first-seconds.png`). The seal, the chains and the Guardian are never shown |
| 2 | Teach by play | **Weak** | Battle rules arrive as text banners over the fight (`nl-ui-10`, `-12`). No first battle is required: the first gate is 30–44 s from the spawn |
| 3 | Landmarks and sightlines | **Weak** | The terrain line of sight to the Sealed Shrine is clear from the spawn (373 m), the hearth, the crossroads and every waystone (`nl-sightline.mjs`). But the shrine reads as a few grey pillars about 20 px wide on the ridge, with no light or colour (`nl-sight-spawn.png`, `nl-sight-crossroads.png`). The sightline exists and is not used |
| 4 | Spacing of points of interest | **Weak** | On the roads the longest gap is 185 m, 24 s at a run, which passes. Off the roads there is nothing: 17 fixed points in the whole valley, Sunmeadow has 2 in 2.9 hectares, Silverrun 1. The river path runs 141 m past its last point and ends at nothing |
| 5 | Locks before keys, new return trips | **Half** | The gates do this well: a shut gate says what type opens it and where that type lives (`data/gates.json`, `p2-bramble.mjs`). But each ability is used exactly once (3 gates), and nothing new appears in a zone after it is cleared |
| 6 | Quest layers | **Weak** | Main: 6 steps in a line (`data/quests.json`). Side: 3 errands (`data/errands.json`). Finds with no quest entry: only attuning waystones |
| 7 | Short, middle and long goals | **Weak** | Short: the tracker, always. Middle: evolution conditions in the journal (good). Long: "Bonded 1 of 34" with no reward, and a quest list that gives away the ending |
| 8 | Collecting drives play | **Weak** | 9 of 34 species appear in the wild; 21 exist only as evolutions and 15 of those need levels the valley cannot give. Sealing a creature matters for gates (good) and for one errand; the journal gives nothing back |
| 9 | The world changes | **Weak** | After Vaelgrim the villagers have new lines (`data/npcs.json` `say`) and gates stay open. The epilogue says "void things no longer walk Hearthvale at night", but `spawns.json` has no condition for it, so they still do |
| 10 | The ending opens something | **Missing** | The epilogue returns to the title. Nothing new unlocks, Vaelgrim cannot be bonded (`nl-world-probe.mjs`: `neverObtainable: vaelgrim`), and no creature above Lv 12 lives anywhere |

Other measured numbers:

| Measure | Value |
|---|---|
| World size and roads | 480 m square; four roads, 891 m in total, 117 s to run end to end (run speed 7.6 m/s) |
| Spawn to each gate by road | Boulder Gate 232 m (30 s run), Bramble Gate 332 m (44 s), Gust Bridge 376 m (50 s) |
| Time to open the first gate | Fire or earth starter: under a minute, no battle needed. Wind starter: it must first find a fire creature, and Emberflies only appear at dusk, about 6 real minutes after the 08:00 start (CLAUDE.md 2026-11-09) |
| Time with no visible goal | 0 s: the tracker always shows one. The gap is the opposite: no moment without an instruction |
| Things to do per zone (fixed points plus species) | Emberwick 5, Sunmeadow 5, Silverrun 3, Mossglen 7, Cinder Steps 6, shrine 1 |
| Dead ends | The river path's last 141 m; all of Silverrun west of the river; Sunmeadow away from the road |
| Length of a whole run | 4.2–6.1 simulated minutes when the check teleports between places; 26 fights in the full-play check (CLAUDE.md). A walking player's time has not been measured |

### 4c. Proposed upgrades

Each one uses systems that already exist before adding anything. Where an item would change `hearthvale.json` terrain, zones or roads it says so, because that needs Arnav's yes first.

| # | Item | Problem | Change (existing systems first) | Hours | Risk | Check |
|---|---|---|---|---|---|---|
| G1 | A playable opening: "the seal cracks" | Principles 1 and 2: the story is a text card and nothing teaches the first fight | (a) The game opens at dawn with a slow look from the shrine down the valley to the lodge (the epilogue's fly-over code, run backwards) and one line of text. (b) The three eggs sit by the hearth; the player walks to one and presses E (the existing choice, moved into the world). (c) As it hatches, a void Hollowmoth comes at them: the existing "charged" opening, a slow ring, Strike only. That is the tutorial, done by playing. (d) Marra then gives the Seal Cards and points up the road. New quest steps in `quests.json`: "Win your first fight", "Seal a creature", before any gate | 10 | A forced fight must be unlosable: the foe's level and health are set in data, and losing just restarts it. Skippable on later saves | New `nl-intro.mjs`: from a fresh save, first input to first ring under 90 s; the tracker never names a gate before the first win |
| G2 | The shrine as a beacon | Principle 3: the destination is in view but does not read | A tall, thin pillar of light over the Sealed Shrine (one camera-facing quad on an existing material, not a full-screen layer, which cost 2 ms before). It flickers while the seal is cracked, and one of three bands goes out with each gate opened. Braziers on the cliff road light as the player passes | 3 | Cost: must stay within +0.3 ms GPU at each audit spot and add no shader program in play | `nl-sightline.mjs` extended: the beacon covers at least 60 px of height from the spawn; `audit.mjs` A/B in one session |
| G3 | One landmark and one secret per zone | Principles 3, 4 and 5: zones are thin off the road | Sunmeadow: a lone hill with the old warden's cairn (a Seal Card cache) and a ring of stones where Emberflies gather at dusk. Silverrun: make the waterfall at the river's source a place — the river path gains a last stretch to the fall, with a pool to swim into (the swimming from POLISH2 item 7). Mossglen: the ruins' seal ring lights when a Glowcap is brought there at night. Cinder Steps: a side ledge reached by a second Gust point, and a second boulder pile over a small cave. Emberwick: the notice board (already a prop) posts bounties. All through `landmarks.json` and `scatter.js` on the village material. **Needs approval:** the river-path extension and any new clearing change `hearthvale.json` | 12 | Placement on slopes (run `placement.mjs`); a road change moves trees unless the biome keeps its own seed | `placement.mjs` floating = 0; `nl-world-probe.mjs`: every zone at least 5 fixed points, no road end without one |
| G4 | Small gates in old zones | Principle 5: each ability is used once | Six small thorn, boulder and gust spots built with the existing `gates.js` (same prompts, same animations), each hiding a cache, a lore stone or a rare creature's nook. They sit in zones the player has already crossed, so a new creature type is a reason to go back | 6 | Low; reuses tested code | `g3-gates.mjs` extended to the small gates |
| G5 | A quest web | Principle 6: one line and three errands | Main arc: one beat per zone, tied to the three chains at the shrine — each gate zone holds a chain anchor the old warden set, and reaching it tells a piece of why the Guardian was chained (story only: no change to the boss fight). Side: six more errands, each teaching or sending the player somewhere, using goal kinds that exist (see, seal, fetch) plus flags that exist (win in rain, parry three hits, attune every waystone, evolve a creature). Finds with no log entry: eight warden's journal pages on lore stones | 10 | Writing volume; lines go in `errands.json` and `quests.json` in the villagers' voices | `g3-errands.mjs` and `main-quest.mjs` extended; `play-full.mjs` completes every errand |
| G6 | The Warden's Ledger: collecting with a purpose | Principles 7 and 8 | Each species gets three or four small tasks from tallies the game already keeps (seen, sealed, wins with it, Perfect hits, evolved). Finishing a species' tasks pays Seal Cards; ledger ranks unlock the post-game items in G7. The tracker can show the nearest unfinished task as the middle goal | 8 (with U12's 5 for the screen) | The tasks must not become a chore: three or four per species, none above 10 repeats | New `nl-ledger.mjs` |
| G7 | After Vaelgrim: the valley wakes | Principles 9 and 10, and finding 1 | (a) `spawns.json` gains a `when` condition: after the calm, void creatures stop appearing by night in Emberwick's nearer fields and wild levels rise (about +8) so Lv 18 and Lv 26 evolutions are reachable. (b) The nine evolved wild forms roam as rare "elders", one per zone, by weather and time of day. (c) The epilogue returns the player to the hearth, not the title, with a new tracker line. (d) At a full ledger Vaelgrim can be bonded at the shrine — the story's own promise ("you bonded with them instead") [Arnav's call] | 8 | Balance for a Lv 20+ game has only the round-robin sim behind it; run `sim-roster.mjs` at Lv 20 and 28 | `g3-guardian.mjs` extended: after the calm, play continues; `nl-world-probe.mjs`: every species obtainable |
| G8 | Reasons to come back | Principle 5 | Rare spawns by weather (a new `weather` key beside the existing `time` in `spawns.json`), the small gates (G4), the elders (G7) and the bounty board (G3) | (inside G3, G4 and G7) | – | – |

---

## Track 5 — Overall experience: the first 15 minutes, pacing and juice

### What the first 15 minutes are today

| Time | What happens | Evidence |
|---|---|---|
| 0:00 | A text card and three egg buttons | `nl-ui-01-egg.png` |
| 0:02 | A toast: "Cinderlet hatched! … Press J for your journal." The tracker says "Burn the Bramble Gate" | `nl-ui-02-hud-first-seconds.png` |
| 0:45 | A fire starter can be at the Bramble Gate and open it, having never fought | `nl-world-probe.mjs`: 332 m, 44 s |
| 1:00 on | Mossglen (Lv 6–9) with a Lv 5 creature. An earth starter reaches Cinder Steps (Lv 9–12) in 30 s | `data/hearthvale.json` zone levels |
| about 6:00 | The first dusk: the earliest a wind starter can find the fire creature it needs | CLAUDE.md 2026-11-09 |

So the opening is short on ceremony (no hatch moment, no first fight), and the level curve can be skipped into by accident. G1 fixes the first two minutes. The items below cover the rest.

| # | Item | Problem | Evidence | Change | Hours | Risk | Check |
|---|---|---|---|---|---|---|---|
| X1 | Finish POLISH2 item 3 (Guidance) | Written but not verified or committed | Working tree; `scripts/checks/p2-guidance.mjs` untracked | Run `p2-guidance.mjs`, `main-quest.mjs` and `errand-marks.mjs`, fix what fails, commit | 1 | Low | Those three checks |
| X2 | POLISH2 item 4: the apprentice | From behind he is a head and a jacket | POLISH2-PLAN item 4; `nl-ui-02` | Two variants (refined, and a signature shape) on a sheet with a 32 px silhouette row; Arnav picks | 4 | Taste | `p2-sheet.mjs apprentice` |
| X3 | POLISH2 item 5: villagers | Marra is the apprentice's body in other colours | `nl-ui-04-dialogue.png` | Body types and role costumes on the same rig, one idle gesture each | 6 | Taste | `p2-sheet.mjs villagers`, silhouette overlap under 80 % |
| X4 | A hatch moment | The bond the game is named for starts with a toast | `nl-ui-02` | The egg rocks and cracks, the camera cuts in (the battle close-up code), the creature's cry plays, it looks at the apprentice | 3 | Low; no new shader programs | `nl-intro.mjs` |
| X5 | A level curve that cannot be skipped by accident | A Lv 5 creature can walk into Lv 9–12 zones in the first minute | World probe; zone levels | With G1's first steps in place, the first gate comes after the first win and first seal. The gate text already says what lies behind it; add the zone's level band to it | 1 | Low | `nl-intro.mjs` |
| X6 | "First time" moments | First seal, first gate and first evolution pass with the same feedback as the tenth | Battle shots; `g3-gates.mjs` | A short stinger, a held camera beat and a journal line for each first (flags only) | 3 | Low | `play-full.mjs` asserts each flag once |
| X7 | A wind starter's first six minutes | The wind line must wait for dusk with only "Find a fire creature" to go on, and dusk is close to black | `nl-ui-04c-hud-meadow-dusk.png`; `spawns.json` (Emberfly at dusk) | The day dial (U9) shows when dusk comes; Marra's first lines mention the Emberflies; Ysolde sells one "ember charm" errand that points at Sunmeadow | 1.5 | Low | `p2-bramble.mjs` with egg 2 |

---

## Decisions for Arnav

1. **Vaelgrim's real win rate is 35–44 % for a lone lead, not 57–68 %.** Retune the boss down to the 55–80 % target, or keep it hard and change the target? (B0)
2. **Battle changes B1–B5** each alter rules or tuning. Approve, cut, or reorder them one by one.
3. **Road and terrain changes in G3** (the river-path extension to the waterfall, new clearings) touch `hearthvale.json`. Yes or no?
4. **Post-game shape (G7):** wild levels rising after the calm, roaming elders, and bonding Vaelgrim at a full ledger. Which of these do you want?
5. **Creature batch scope:** all 19 in one batch, or the 9 base wild forms first and the evolved forms once G7 gives them a place to appear?
6. **Quality bar:** mesh-forge only for the wild creatures, with your Meshy Thermarch as the bar to judge against?
7. **Intro (G1):** a forced first fight at hatching, yes or no?

---

## Ordered work list

Highest player impact per hour first. Kaggle and SDXL runs are unattended, so each creature step is placed where the code work beside it can fill the wait. Hours are hands-on.

| Order | Item | Hours | Runs unattended meanwhile |
|---|---|---|---|
| 1 | X1 Finish and commit the Guidance setting | 1 | – |
| 2 | B0 Measure the real boss; Arnav decides the target | 1.5 | – |
| 3 | U1–U4 Tracker and banner overlap fixes | 1.5 | – |
| 4 | C1 Write the ten concept boards and start the queue | 3 | SDXL boards (about 1 h) |
| 5 | G2 Shrine beacon | 3 | SDXL boards |
| 6 | G1 Playable opening, with X4 hatch moment and X5 level curve | 14 | Arnav picks the concepts |
| 7 | C2 Generalise the notebook; launch wave 1 (shapes) | 3 | Kaggle wave 1 (about 2 h) |
| 8 | B1 A real choice at Lv 5; B2 Break inside a normal fight | 4 | Kaggle wave 1 |
| 9 | C3 Head picks and flagged-shape review; launch wave 2 (paint) | 1 | Kaggle wave 2 (about 1.5 h) |
| 10 | U9 Party strip and day dial; X7 wind starter's first minutes | 5.5 | Kaggle wave 2 |
| 11 | U5–U7 Battle wheel and plate clean-up; B5 matchup in the switch picker (UI part) | 3.5 | – |
| 12 | C4 Bind profiles, batch rig, in-game lineup | 7 | Puppeteer rigs on the laptop (about 1.5 h) |
| 13 | B3 Support moves worth a turn | 2–4 | Reruns from C5, if any |
| 14 | C5 Fix allowance; C6 smaller files | 6 | – |
| 15 | G7 After Vaelgrim: the valley wakes (uses the new evolved models) | 8 | – |
| 16 | G6 Warden's Ledger, with U12 Creatures tab | 13 | – |
| 17 | G4 Small gates in old zones | 6 | – |
| 18 | G3 One landmark and one secret per zone | 12 | – |
| 19 | G5 Quest web | 10 | – |
| 20 | B4 Foes that fight in character | 4 | – |
| 21 | U10 Map; U11 quest tab; U13 party card; U14 settings groups | 11 | – |
| 22 | X6 "First time" moments | 3 | – |
| 23 | X2 Apprentice sheet; X3 villagers | 10 | – |
| 24 | B5 Switching rule (if approved) | 4 | – |
| 25 | C7 Zaratusk tail, Zenithowl paint; U8 graphics bench check | 4 | – |

Total: about 150 hands-on hours. Items 1–11 (about 41 hours) are the part a player would notice first: an opening that shows the goal, a first fight that teaches, fights with a choice in them, and a HUD that tells the time.

---

## Probes written for this plan (read-only)

| Script | What it measures | Run |
|---|---|---|
| `scripts/checks/nl-battle-probe.mjs` | Events per fight under five move policies and three timing skills: turns, Break, Surge, status, support use, Focus | `node scripts/checks/nl-battle-probe.mjs` |
| `scripts/checks/nl-world-probe.mjs` | Road lengths, gaps between points of interest, routes to each gate, what each zone holds, which species can be obtained | `node scripts/checks/nl-world-probe.mjs` |
| `scripts/checks/nl-ui.mjs` | One screenshot of every UI surface | `node scripts/browser.mjs scripts/checks/nl-ui.mjs` |
| `scripts/checks/nl-sightline.mjs` | Terrain line of sight from the spawn, hearth, crossroads and waystones to the shrine and gates; two shots facing the shrine | `node scripts/browser.mjs scripts/checks/nl-sightline.mjs` |

Limits of the evidence: the line-of-sight test counts terrain only, not trees or houses. The battle probe's player is the sims' average player, not a person. A walking player's full-run time was not measured. The with-phases Vaelgrim numbers come from a one-off script and are not yet in `sim-roster.mjs` (that is B0).

## Sources for the benchmark (track 4a)

- Breath of the Wild's triangle rule: Nintendo's CEDEC 2017 talk "Field Level Design in The Legend of Zelda: Breath of the Wild" (Fujibayashi, Yonezu), as reported by [Nintendo Life](https://www.nintendolife.com/news/2017/10/zelda_breath_of_the_wilds_ingenious_design_is_all_about_triangles_apparently), [80.lv](https://80.lv/articles/the-design-secrets-of-breath-of-the-wild/) and [Game Maker's Toolkit](https://gmtk.substack.com/p/how-nintendo-solved-zeldas-open-world). These are second-hand translations.
- World 1-1 and "learning through play": [Wikipedia, World 1-1](https://en.wikipedia.org/wiki/World_1-1); [MCV, Miyamoto on World 1-1](https://mcvuk.com/development-news/video-miyamoto-shares-his-level-design-secrets/).
- The Witcher 3's 40-second rule: Bartosz von Ochman in Noclip's Witcher series, as reported by [TweakTown](https://www.tweaktown.com/news/59420/witcher-3s-40-second-rule-kept-players-engaged/index.html); the overcrowding admission via [Nintendo Life](https://www.nintendolife.com/news/2022/07/witcher-3-dev-admits-he-overcrowded-one-map-with-too-many-points-of-interest); critique in [PC Gamer](https://pcgamer.com/open-world-games-are-better-if-you-can-turn-off-your-gamer-brain).
- Gating and backtracking: [Game Developer, "The Foundation of Metroidvania Design"](https://www.gamedeveloper.com/design/the-foundation-of-metroidvania-design).
- Pokémon Legends: Arceus research tasks: [Serebii](https://www.serebii.net/legendsarceus/researchtasks.shtml); the review in [GamesRadar](https://gamesradar.com/pokemon-legends-arceus-guide).
- Ōkami and the principles on opening hooks, quest layers and post-game are from general knowledge of those games, not from a source checked today.
