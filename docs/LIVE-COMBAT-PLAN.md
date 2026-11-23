# Live combat overhaul plan (2026-11-22)

Arnav asked for a drastic improvement of the real-time fight: the monsters' behaviour, the
controls, the viewing angles, NPC behaviour, how moves work, and the fight as a whole, built with
several agents. This plan keeps the rules settled in CLAUDE.md:
- the real-time fight stays opt-in with `?live`, and turn-based stays the default until Arnav says to switch;
- the fighters stay stand-ins, and nothing is written to the save;
- no tunable number goes in a `.js` file;
- no new shader programs after warm-up (73 vertex / 93 fragment);
- `moves.json`, `battle.json`, `engine.js` and the type chart are untouched.

## Where the trial stands (measured, 58370e6)

| Area | Today | The problem |
|---|---|---|
| Foe behaviour | One script for every species: walk up, ring on your creature, hit, rest | Every fight is the same rhythm. Temperaments (`behaviour.json`: skittish, territorial, aggressive, playful...) stop mattering the moment a fight starts |
| Foe attacks | Every attack is a circle around your creature | Nothing to read except "circle closing". Bramblehog has 3 moves that look and play alike |
| Your moves | Every move is the same: run to range, wind up, hit. Style only changes range, windup and cooldown | Ember, Gust and Tackle feel alike. Projectiles don't travel, breath has no cone, slam has no area |
| Your answers | Step after the lock (~70% escape), Space parry, ignore = hit | Good core (sim: human 56-69% wins, cheese 0%), but it is the whole game. No reason to be anywhere in particular |
| Your role (the apprentice) | Walks; that is how your creature dodges | Never in danger, never acts. `seal`, `surge`, `party`, `basic`, `flee` exist in controls.json, but the live mode ignores them |
| Camera | Eases 32 degrees off the apprentice-to-foe line, distance unchanged | In play-tests the apprentice covers your creature 4-18% of the time. Ring on screen ~41% of the time. No framing by spread, no lock-on |
| Feedback | VFX signature per type, hit clip, text line | No hit-stop, no damage numbers, no foe HP over its head, no telegraph pose |
| The world | Other wild creatures and villagers ignore the fight | The fight happens in a vacuum |

## The overhaul, by Arnav's headings

**1. Monster behaviour: three foe archetypes, picked from the temperament the creature already has**
- *Brawler* (territorial, aggressive): closes in. Strings of 2-3 attacks, the last one a big one. A **charge lane**: a straight strip telegraph that can catch the apprentice too.
- *Skirmisher* (skittish, shy, playful): keeps its distance and throws **projectiles that travel** (sidestep them; they don't track). It darts in for a quick hit, then out. At low HP it may bolt, and the fight ends "it got away".
- *Bulwark* (docile, curious): slow, with wide **area slams** around itself. It guards (takes less) after a parry fails.
- All three:
  - get **enraged** below a share of HP: shorter telegraphs and one new pattern;
  - **read the player**: a creature that stands still in rings sees bigger areas;
  - can **dodge your projectiles** sometimes.

**2. How moves work: each style plays differently**
- **Lunge:** a dash that hits on contact and passes through.
- **Slam:** an area around your creature.
- **Spin:** several small hits.
- **Breath:** a cone.
- **Projectile:** travels and can miss a moving foe.
- **Rear-cast:** a zone under the foe after a delay.
- **Support:** a buff with a visible aura.

Two layers on top:
- **Resonance on your own hits:** Space as your creature's move lands gives a Resonant hit (more damage) and fills a **Bond gauge**. This is the game's identity carried into real time.
- **Surge** (E, the existing `surge` action): spends a full gauge on the creature's signature move.

Small extras:
- A hit from behind or the side deals more, which ties to the existing ambush check.
- Chaining two moves quickly gives a bonus.

**3. Controls**
- **Dodge roll for the apprentice** (Shift tap, the existing `sprint` key) with a brief invulnerable moment. It matters because charge lanes can now hit him: a hit knocks him down for a second and cancels his command.
- **Seal Card throw** (Q, `seal`) at a weakened foe. It is a real catch roll, but the trial still writes nothing to the save ("would have sealed").
- **Recall / hold** (R): your creature comes to heel and guards.
- Gamepad bindings for moves 1-4.
- Everything goes through the existing remap. No new key clashes: today Space is jump/resonate/confirm, and E is interact/surge.

**4. Viewing angles: a framing camera for the fight**
- A pure function takes positions (apprentice, creature, foe, live telegraph) and returns yaw, pitch and distance.
- It pulls back as the fighters spread, and swings so the apprentice never stands on the line to your creature.
- It keeps the live telegraph in frame.
- Soft lock-on: a held look key re-centres on the foe. The mouse always wins.
- It respects "reduced camera motion" and never brings back the rejected three-ray collision fan.
- Targets, measured on replayed sim fights in Node and then once on the GPU: creature covered under 5% of frames (from 4-18%); both fighters on screen 95%+; the telegraph on screen whenever one is live.

**5. NPC behaviour: needs Arnav's pick (see the questions)**
Candidates:
- **(a) Bystander creatures** within ~25 m react by temperament: skittish ones flee, curious ones gather and watch, and an aggressive one may join (2 v 1).
- **(b) Villagers** near Emberwick back off and call out, and cheer on a win.
- **(c) Your own creature** gets some will of its own as Bond rises: it barks before a big attack, and at high Bond it steps out of a ring by itself now and then.

**6. Overall feel**
- Hit-stop and a small camera kick on heavy hits.
- Damage numbers.
- The foe's HP bar over its head.
- Telegraph poses (the foe rears or crouches before its attacks).
- Cooldown radials.
- A Bond gauge.
- A short "Ready?" beat at the start.
- A clear end beat.

## How it is built: what runs in parallel and what cannot

Only **pure logic** can be built in parallel. Agents verify it in Node with the sim and tests and need no browser. Anything on screen (camera wiring, HUD, VFX, controls) needs the one dev server and the one GPU. Also, parallel edits to watched source reload each other's pages. So that part is serial, done by me.

**Phase 0 - seams (me, serial, committed before any agent starts)**
1. Save the current sim output, already done: scratchpad `sim-baseline-58370e6.txt`.
2. Split `live.js`:
   - a core (clock, HP, damage, events, resolving telegraph zones);
   - a **foe-brain interface** (`src/battle/live/foes.js`): `think(state) -> intent`;
   - a **move-behaviour interface** (`src/battle/live/moves.js`);
   - **telegraph zones** (`src/battle/live/zones.js`): circle, cone, strip, travelling bolt, as pure geometry tests.
3. Split `liveMode.js` into a hub plus `liveHud.js`, `liveFx.js` and `liveCamera.js`.
4. Split the data into `data/live.json` (core) plus `live-foes.json`, `live-moves.json`, `live-controls.json` and `live-camera.json`.
5. The refactor must reproduce the baseline sim output exactly (fixed seed).
6. Fix the contract in writing: event names, the `view()` shape, the interfaces, and which agent owns which file.

**Phase 1 - three agents in parallel, pure modules, same checkout, new files only, nobody commits**

| Agent | Owns (creates) | Done when |
|---|---|---|
| A. Foe brains | `src/battle/live/foes.js`, `data/live-foes.json`, `scripts/test-live-foes.mjs` | The 3 archetypes plus the enraged state play in the sim. Each uses at least 2 telegraph shapes. Tests pass |
| B. Moves | `src/battle/live/moves.js`, `data/live-moves.json`, `scripts/test-live-moves.mjs` | The 7 styles behave as listed. Resonance on your own hit, Bond gauge and Surge work in the sim. Tests pass |
| C. Framing + controls logic | `src/battle/live/framing.js`, `data/live-camera.json`, `scripts/check-framing.mjs` (replays sim fights) | Cover, on-screen and telegraph-in-frame targets met on replayed fights. Pure dodge-roll and seal rules with tests |

Rules for every agent:
- touch no other file;
- no `git add`, no commits (the uncommitted finals work is in the tree);
- no dev server or browser;
- don't tune for the sim's win targets (I balance once, after the merge);
- report the file list and the test output.

**Phase 2 - integration and staging (me, serial, on the GPU), one stream at a time, each committed when verified**
1. Foe brains in game: telegraph meshes for cone and strip that reuse the ring material (programs stay 73/93), and foe poses.
2. Moves in game: travelling bolts from the VFX pool, cone and area effects, the Bond gauge, Surge.
3. Camera: wire `framing.js` in, then measure cover in game against the baseline.
4. Controls: dodge roll (no new clip: a lean and hop on the group), Seal Card throw, recall, pad bindings.
5. HUD and feel: over-head HP, damage numbers, hit-stop, cooldown radials.
6. NPC behaviour, whichever option(s) Arnav picks.

**Phase 3 - balance and judging (me)**
- The sim covers each archetype × starter × bot (human, average, expert, mash, strafe, walkaway).
- Targets: human 55-85% wins in 20-60 s; cheese bots 15+ points under human; an unanswered hit 18-30% of HP; at least one decision every 4 s.
- In-game play-tests per archetype.
- Then Arnav plays it at `?live` and judges it against the turn-based fight.

Rough size: Phase 0 ~2-3 h; Phase 1 three agents at once, each about a long session; Phase 2 ~8-12 h of my work; Phase 3 ~2-3 h.

## Decisions (Arnav, 2026-11-22)
- NPC behaviour = **the enemy monster and your own creature** (no bystanders, no villagers).
- Three agents for Phase 1. All four scope items are in: foes and moves, the apprentice in danger, the Seal Card in a fight, camera and feel.
- Found in Phase 0: stepping out failed in game (0 of 5 escapes), because a real key reaches the fight about 0.1 s late (one frame, then acceleration). The sim assumed no delay. So a step after the lock now starts a committed **leap**: `ally.leapDistance` 3 m at `ally.leapSpeed` 12 m/s, one leap per locked zone. The sim models `INPUT_LAG` 0.08 s. Probe: `scripts/checks/live-step-probe.mjs`.

## The contract (Phase 0, for every agent)

`F` is the `LiveFight` in `src/battle/live.js`, the core. Agents never edit it. If the core lacks something you need, write that in your report.

**State**
- `F.time`, `F.rng`; `F.L` is live.json.
- `F.cfg = { live, foes, moves, controls }` holds the parsed data files.
- `F.roster`, `F.rules`.
- `F.ally` and `F.foe` = `{ m, name, type, at:{x,z}, hp, maxHp, kit, cool[], buffs[], act, rad }`.
  - `F.foe.temperament`: a spawns.json temperament.
  - `F.foe.ai`: the brain's own state; starts as `{ state: 'rest', until: openRest, back: 0 }`.
- `F.app = { at, downUntil, iUntil }`: the apprentice.
- `F.bond` (0..`F.bondMax` = 1).
- `F.zones`: live zones, both sides. `F.windows`: press windows that are not zones.

**Helpers**
- `F.move(id)`, `F.style(mv)`, `F.styleName(mv)`, `F.reach(style)`, `F.cooldown(mv)`.
- `F.hit(from, to, mv, take, power)` returns `{ amount, multiplier, crit }`.
- `F.emit(event)`, `F.end(result)`, `F.order(slot)`, `F.cancel(reason)`.
- `F.threat()`: the most urgent foe zone on your creature. `F.view()` is the HUD view, with `zones`, `bond` and `app`.

**Zones**
- `F.telegraph(spec)` throws a zone. The full spec is in `live.js` `telegraph()`:
  - `owner`;
  - `shape` plus geometry, from `src/battle/live/zones.js`: circle, cone, strip, bolt;
  - `targets` (any of 'ally', 'foe', 'apprentice'), `impact`, `lockAt`, `track`, `parryable`;
  - `move`, `scale`, `pad` (a number, or 'body' for the target's radius);
  - `hitOnContact` (bolts);
  - `onResolve({ inside, grade, apprentice })`, `onStep(zone, dt)`.
- The core does the rest:
  - tracks and locks zones;
  - moves bolts;
  - resolves each zone at its impact (parryable ones after the late parry window), dealing damage, grading parries and counters;
  - knocks the apprentice down (`controls.knockdown.seconds`; immune while `F.app.iUntil > F.time`) and cancels the creature's move;
  - emits `lock`, `hit`, `dodged`, `counter`, `knockdown`, `evaded`, `end`.

**Presses:** `F.window({ at, earliest?, until?, onPress(offset) })`. The core gives each Space press to the nearest open parryable zone or window.

**The hold and leap rule (core):** once a foe zone on your creature locks, the creature holds still. A step that starts after the lock makes it leap `leapDistance` that way: one leap per zone, and its move is cancelled. When the apprentice is not stepping, `will.onHold()` may return a direction to leap on its own.

**Order of one step**
1. cooldowns;
2. `app.at` from input;
3. `order(command)`;
4. `press(parryAt)`;
5. `controls.step(input, dt)`;
6. `moves.input(input, dt)`;
7. `stepAlly`: leap, hold, heel, or `moves.step(act, dt)`;
8. `brain.step(dt)`;
9. `stepZones(dt)`;
10. `separate()`;
11. leash.

**Modules (each has a default that plays the original trial, so the sim's numbers stay put until data maps something new)**

| Module | Owner | Interface | Data | Selected by |
|---|---|---|---|---|
| `live/foes.js` | Agent A | `makeBrain(F) -> { step(dt) }` | `live-foes.json` | `archetypes { temperament: brain }` |
| `live/will.js` | Agent A | `makeWill(F) -> { onZone(zone), onHold(dt) -> dir or null }` | `live-foes.json` `will` | |
| `live/moves.js` | Agent B | `makeMoves(F) -> { step(act, dt), input(input, dt) }` | `live-moves.json` | `behaviours { style: behaviour }` |
| `live/controls.js` | Agent C | `makeControls(F) -> { step(input, dt) }`; input `roll`, `seal`, `recall` (fight times or true) | `live-controls.json` | |
| `live/framing.js` | Agent C | `frame(s, cfg, dt) -> { yaw, pitch, distance } or null` | `live-camera.json` | |

**Files I own (agents read, never edit):** `live.js`, `liveMode.js`, `live/zones.js`, `live/util.js`, `data/live.json`, `scripts/sim-live.mjs`, `scripts/checks/*`.

**Sim:** `TEMPERAMENT=territorial FOE=bramblehog node scripts/sim-live.mjs` plays a temperament's brain. Its bots answer `F.threat()` for any shape (step sideways after the lock, or parry).

## Status (2026-11-23)

**Done and committed**
- Phase 0 core.
- Zone drawing (liveFx).
- Feel pass: damage numbers, overhead HP, hit-stop.
- Foe brains: brawler, skirmisher and bulwark by temperament, plus will (bark, own leap).
- Move behaviours with Resonance, Bond, Surge and chains.
- Apprentice controls: Shift-tap roll, Q Seal Card, R recall, knockdown.
- Framing camera.

**Verified on the GPU** (`live-trial.mjs` per archetype, `live-framing-probe.mjs`)
- Each archetype: a scripted win, a loss when left alone, real keys, roll/seal/recall, and a fight ended by a Seal Card catch.
- Programs stay at 73/93.
- Framing: a forced bad yaw recovers in 1.3 s; your creature is never behind him over 6 s.

**Wave 2, in progress (parallel Node-only agents; the main session owns liveMode/live.js/main.js and every GPU check)**
- **Balance:** a frame-rate-aware `sim-live.mjs` with full-kit and cheese bots, and targets per starter × brain.
- **Foe variety:** a signature attack per species, multi-zone patterns with the "always an answer" invariant, `tell` on every foe windup, and `ghost` during a charge.
- **Poses:** `src/battle/live/poses.js`, body-language curves for tells, styles and reactions, applied to each creature's group by the staging.

**Then:** wire poses into the staging, final balance at 30 fps, and real-key play-tests per archetype (`live-playtest.mjs` FOE/TEMPERAMENT). After that, Arnav judges the result at `?live`.
