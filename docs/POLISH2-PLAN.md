# POLISH2 plan: camera, water, battle clarity, move animation, dialogue, guidance, characters

Written 2026-11-09 from Arnav's list. **Nothing here is built yet.** Each item gets built only after Arnav approves it.
Evidence comes from `node scripts/browser.mjs scripts/checks/polish2-probe.mjs` (headless Brave, real GPU,
`?notitle`, clear weather, 11:00). Shots are in `C:/Users/Arnav/AppData/Local/Temp/claude/audit/p2-*.png`.

Rules that apply to every item:
- Tuning goes in `data/*.json`.
- No new shader programs during play: check the program count before and after, as `waystone-tour.mjs` does.
- +0.3 ms GPU at most per audit spot (`scripts/checks/audit.mjs`, A/B in one session).
- One item per commit, verified, then pushed.
- Battle rules and the type chart stay as they are; the battle items only explain them. The one exception is the opt-in assist in decision 3, which Arnav has to approve.

Work order: **9, 10, 7** (bugs and physics), then **6, 8** (battle clarity), then **1, 11, 2, 3** (feel),
then **4, 5** (design passes Arnav judges from screenshot sheets).

---

## 9. Bramble Gate: "how do I burn it, no button or help"

**Current state.** The gate itself works. With a living fire creature in the party, `E · Cinderlet: Burn` appears
5.2 m from the wall on the road (`gates.json` radius 6; `src/world/gates.js` `near()`/`opener()`), and it
burns. Shot: `p2-bramble-walk.png`.

**Root cause: the quest sends you to a gate you cannot open yet, and nothing says how to get the ability.**
- `src/world/quest.js` `current()` puts a gate your party can open first. With no fire creature, it still names the Bramble Gate.
- The gate's blocked text in `data/gates.json` says "A fire creature could burn a way through" but never says where fire creatures live.
- Where each starter stands (spawns in `data/spawns.json`):
  - **Tuskit (earth):** opens Boulders, then the quest says "Burn the Bramble Gate". Fire creatures are Emberflies (Sunmeadow, **dusk only**) or the Cinder Steps. The game never says either.
  - **Zephling (wind):** the quest says "Cross the Gust Bridge", which is behind the shut Boulder Gate. That step is unreachable, and the quest does not know it.
  - **Cinderlet:** works, but the prompt only shows within 6 m. The step text never says "walk up to it with a fire creature and press E", and the wall reads as a red-green hedge, not as a gate.
  - **Fainted or stored fire creature:** you get the blocked text, with no hint that you need to heal it or bring it into the party.
- I could not tell which egg you played. Decision 1 below asks.

**Options.**
- A. Add more arrow and marker guidance. This conflicts with item 3.
- B. **Recommended: make the knowledge reachable inside the world.** Three changes:
  - Gates get `requires` (gustbridge requires boulders). `current()` skips a gate you cannot reach.
  - When no party member can open the named gate, the quest step reads "Find a fire creature". The tracker adds where that type lives, worked out from `spawns.json` zones and hours, e.g. "Emberflies, Sunmeadow at dusk".
  - The gate's blocked text says the same, plus "(Cinderlet is fainted - rest first)" or "(in storage)" when that is the reason.
- C. Hand everyone a creature of every needed type. Too generous, and it removes the reason to explore.

**Recommendation: B, plus a visual cue on the wall.**
- A faint ember glow on the thorns when a fire creature is in the party. It is a uniform on the existing bramble material, so no new shader.
- A charred signpost at the wall reading "Burn the thorns".

**Files.**
- `src/world/quest.js` (`current`, `trackerHtml`)
- `src/world/gates.js` (`near` text)
- `src/world/landmarks.js` (sign, glow uniform)

**Data.**
- `gates.json`: `gates.<id>.requires`, `text.findType` ("Find a {type} creature: {where}"), `text.fainted`, `text.stored`, `glow`.
- `quests.json`: `steps.<gate>.findHint`.

**Check: `scripts/checks/p2-bramble.mjs`.** For each egg 0/1/2, from a fresh hatch:
- The tracker's step is reachable (never Gust Bridge while Boulders is shut).
- With no opener, it names a zone and hour where that type spawns.
- Walking up with Cinderlet shows the E prompt.
- A fainted Cinderlet gives the fainted text.

Pass = all four, for all three eggs. **Cost:** 0 ms. **Risk:** low. The zone names come from data, so new spawns stay correct.

## 10. A porch post blocks the door (every house)

**Current state** (shots `p2-door-*.png`):
- Doors on the inn, barn and cottages sit half-buried. A stone step slab sticks out halfway up the plinth.
- On the lodge, a porch post stands in front of the door from the angle you walk up at.

**Root cause.**
- `src/art/buildings.js:118-122` builds the door, frame and step at floor y = 0. The plinth top is 0.35 m higher, so the plinth ledge hides the bottom of the door, and the 0.18 m step floats against the plinth face.
- The lodge porch posts (`buildings.js:153-154`) stand at x = ±1.6 m, 1.8 m out, inside the 1.2 m door's approach cone. Seen from 20-30° off-axis, one post covers the door.

**Options.**
- A. Move only the posts.
- B. **Recommended:** fix both.
  - Lift the door and frame onto the plinth top. Replace the slab with two treads stepping down from the plinth top to the ground.
  - Move the lodge posts out to the porch roof's corners (±2.0 m) and 0.4 m nearer the wall, so the roof still covers them.
- C. Remove the porch. That loses the lodge's look.

**Recommendation: B.**

**Files:** `src/art/buildings.js`.

**Data** (`emberwick.json` house defaults): `door.lift` (= plinth top, read from the existing plinth height), `door.treads` [count, depth], `lodge.porchPostX`, `lodge.porchPostZ`.

**Check: `scripts/checks/p2-doors.mjs`.**
- For every house, the door's bottom edge is within 0.05 m of the plinth top.
- The tread tops step down to within 0.05 m of the ground.
- A capsule-wide ray from 4 m out at 0°, ±25° reaches the door face unblocked.
- Shots taken before and after.

The placement audit must stay at 0 floating. **Cost:** 0 ms (the house is still one merged mesh). **Risk:** low.

## 7. Water: the apprentice walks through the river as if it were dry

**Current state.** Measured at Silverrun (`p2-water-mid.png`):
- The river is 2.0 m deep across its middle 6 m (halfWidth 6.5). The bank shallows are 0.4-1.1 m; the ford is 0.4 m.
- The apprentice (about 1 m tall) keeps walking at 3.6 m/s along the river bed, fully underwater.
- The companion does the same. `companion.js` `wade()` only steers its follow slot away from water; it does not stop it.

**Root cause.** `src/actors/player.js:75` picks speed from crouch/run/walk only. Nothing reads the water depth.

**How other games do it.**
- In Breath of the Wild, deep water switches you to swimming, which drains stamina; if it runs out you are put back on the shore.
- Most cosy games make shallows slower, with splashes, and either swim or wall off deep water.

**Options for deep water.**
- A. **Recommended: swim.**
  - Past `swim.depth` the apprentice floats with his shoulders at the surface and moves slowly: no run, no jump.
  - Procedural swim pose on the current rig: body pitched forward, arm paddle, lantern held up.
  - No stamina. It suits a cosy game, and drowning adds nothing.
- B. Block deep water with an invisible wall at the deep line, crossing only at the ford and the bridge. Simpler, but the river turns into an invisible wall, and the deep line is not straight.

**Recommendation.**
- Wade in the shallows: speed eases down to `wade.minSpeed` × walk at `wade.slowAt` depth, with splashes from the shared vfx pool every stride and ripple rings from the existing shockwave ring mesh.
- **Swim (A)** in deep water.
- Companion and wild creatures follow the same depth rule: they wade, and they swim only if their type is water; others path around or wait at the bank.

**Files.**
- `src/actors/player.js` (speed, swim state)
- `src/art/apprentice.js` / animation (swim pose)
- `src/actors/companion.js`, `src/actors/wild.js`
- `src/battle/vfx.js` (splash and ripple calls outside battle)

**Data** (`water.json`):
- `wade: { from, slowAt, minSpeed, splashEvery }`
- `swim: { depth, speed, float, paddleRate }`
- `creatures: { swimTypes: ["water"] }`

**Check: `scripts/checks/p2-water.mjs`.** Walk the same Silverrun line.
- In the shallows, speed is below walk speed.
- In deep water the state is `swim`, and the head stays above the surface the whole crossing.
- The companion never goes below `wade.from`, except a water-type companion.
- Splash count > 0.
- Shader programs are unchanged.

**Cost:** ~0 ms (pooled particles). **Risk:** medium; the swim pose needs Arnav's eye.

## 6. Battle accessibility: the Clair Obscur rules are unexplained

**Current state** (`p2-battle-menu.png`):
- Lines like "Free · +1 Focus · Quick" and "NEXT: WIND · QUICK" are unexplained, and so are the Focus pips and the Break bar.
- The ring hint is tiny ("SEAL · SPACE", `src/ui/battle.js:442`).
- Nothing teaches parry, dodge, chains or feints.

**How Clair Obscur teaches it.** In Clair Obscur: Expedition 33:
- Dodge and parry are taught by an optional early fight; after that, every fight is practice.
- A clear PERFECT flash and audio cues show the timing.
- Gold marks warn of special attacks.

Accessibility guidelines ask for adjustable timing windows, hold-instead-of-tap, and auto-complete options, labelled separately.

**Recommendation** (what Arnav asked for, all in data):
1. **A key legend that is always on screen**, along the bottom: Strike T, Moves 1-4, Seal Q, Surge E, Switch R, Flee X, and Space = Resonate. Keys come from `controls.json` (and remaps), so it is never wrong.
2. **One-line explanations the first time each thing comes up**, shown once and remembered by adding a `flags.tipsSeen` flag to the save:
   - Focus
   - Break
   - chain
   - parry / brace
   - dodge
   - feint ring
   - fast / slow ring
   - seal
   - super-effective
   They show as a small card over the battle and never pause play during a ring.
3. **A Battle glossary tab in the journal**: every term, its key, and a 3-frame ring diagram (pure CSS).
4. **Settings:**
   - **Timing assist**: Off / Wider (window × `assist.wider`) / Auto (graded Resonant). Off by default, so the sims are unaffected.
   - **Larger text** (×1.25 UI scale).
   - **High-contrast rings**: thick ring, a white target band, no transparency.
   - **Key remap** for Resonate, Seal, Strike and Interact. Overrides are kept in the settings store, not the save.
   - Hover/focus on any meter shows its tip.

**Files:**
- `src/ui/battle.js`
- `src/ui/screens.js` (settings)
- `src/ui/journal.js`
- `src/core/input.js` (remap)
- `src/battle/controller.js` (assist on grading)
- `menus.css`

**Data:**
- new `data/tips.json` (tip id → text, trigger)
- `story.json` journal tab "battle"
- `settings.json`: `timingAssist`, `textScale`, `highContrastRings`, `remap`
- `battle.json`: `assist.wider`

**Check: `scripts/checks/p2-battle-help.mjs`.**
- The legend shows the remapped key after a remap.
- Each tip shows exactly once across two battles and a reload.
- Assist Wider turns a press at impact ± 120 ms into Resonant.
- Off leaves grading byte-identical to `gradePress` today.
- The glossary tab lists every term.

**Cost:** DOM only, ~0 GPU. **Risk:** low.

## 8. Seal Card capture: the Space press is hard

**Current state** (measured with a MutationObserver on `.bt-ring` after Q):
- The ring appears 359 ms after the throw and stays up 708 ms.
- The good band is Resonant 510-690 ms after it starts (180 ms), Perfect 70 ms.
- Any press before 300 ms locks the ring as Early: a nervous press is a lost card.
- The label is tiny and the ring is thin (`p2-seal-ring.png`).
- It is the same window as attacks (`data/battle.json` ring; `src/battle/formulas.js:13` `gradePress`; seal uses role `seal` in `engine.js` `*seal()`).

**Root cause.**
- Seal is the one ring where a miss costs a consumable, but it has the attack ring's window and no build-up.
- Space doubles as jump outside battle, so players do not expect it to be the seal key.

**Options.**
- A. A count-in. Three soft ticks lead to the impact moment (beats at -400, -200, 0 ms), and the card glows brighter as it closes, so the press is on a rhythm, not a reaction. The window is unchanged, so no rule changes.
- B. Seal-only leniency: an early press before `earliestPress` is ignored (not locked) for the seal, and the seal ring uses the existing `slow` speed (×1.3 window). This changes catch odds, so it is a rule change and needs Arnav's OK.
- C. Hold-to-seal: hold Space while the card flies, release in the band. Guidelines suggest it, but release timing is not easier for most players. Offer it only as a remap mode.

**Recommendation: A for everyone, plus item 6's Timing assist covering the seal ring too.**
- B only if Arnav approves (decision 3).
- The ring hint becomes large ("Press SPACE on the 3rd tick") the first few times, then shrinks.

**Files:** `src/ui/battle.js` (ring visuals, ticks), `src/battle/controller.js`, `data/sfx.json` (tick recipe).

**Data:** `battle.json` `seal.countIn` [ms beats], `seal.bigHintTimes`, (B only) `seal.ignoreEarly`, `seal.ring`.

**Check: `scripts/checks/p2-seal.mjs`.**
- Ticks fire at the listed times (±20 ms, from the sfx log).
- With assist Off, `gradePress` outcomes are identical to today for a sweep of press times 0-820 ms.
- With assist Wider, the band grows by the factor.
- Shot of the big hint.

**Cost:** 0. **Risk:** low.

## 1. Camera movement (follow and battle)

**Current state.**
- `src/actors/followCamera.js` uses a single centre-ray collision, a hard `minDistance` and `closeLift`, and never recentres behind the player.
- Turning while running leaves the camera looking sideways until the mouse moves.
- The battle camera (`arena.js`, `camera.yawDeg` fixed) framed the fight through the market stall in `p2-battle-menu.png`.

**How others do it.** John Nesky (Journey) has a GDC talk, "50 Game Camera Mistakes". Its key rule: always honour what the player asks for. A camera that turns against the stick is the worst mistake. So any auto behaviour must wait until the player has stopped steering.

**Options.**
- A. **Recommended: gentle follow.** Only after `recentre.after` s with no camera input and while moving faster than `recentre.minSpeed`, the yaw eases behind the movement direction at `recentre.rate`. Pitch eases down on uphill and up on downhill (`slopePitch`).
  - Collision: one Rapier sphere shape-cast (radius `castRadius`) replaces the ray. This is not the three-ray fan rejected 2026-10-11: one swept sphere does not squeeze at every trunk the way three spread rays did. If it squeezes in Mossglen, it gets dropped.
  - Battle: before staging, test the camera's line to both combatants against colliders and the village footprints, trying `arena.camera.yawCandidates` in order. Use the first clear one.
- B. A fully free camera, with no auto. That is today's behaviour, and today's problem.
- C. Lock-on and auto-frame around wild creatures. Good later; not needed now.

**Recommendation: A.** A "Camera auto-follow" setting (On / Off) is added; reduced camera motion already exists.

**Files:** `src/actors/followCamera.js`, `src/battle/arena.js`, `src/ui/screens.js` (setting).

**Data:**
- `camera.json` `recentre: { after, rate, minSpeed }`, `slopePitch`, `castRadius`
- `arena.json` `camera.yawCandidates`
- `settings.json` `cameraFollow`

**Check: `scripts/checks/p2-camera.mjs`.**
- Run a 90° turn with no mouse input: the yaw is within 15° of behind after 3 s.
- With mouse input every 0.5 s, the yaw is never changed by recentre.
- Walk the Mossglen tree line: the camera is never inside a trunk (same test as `camera.json`'s comment), and the distance never drops below 2.5 m for more than 0.5 s.
- 10 battles in the square: the line to both combatants is clear in all 10.

**Cost:** one shape-cast per frame (CPU, ~0.02 ms). **Risk:** medium (feel); Arnav judges it in play.

## 11. Move animations: per-move body motion, like Pokémon or Palworld

**Current state.**
- Every move plays the same `attack` clip plus a squash kick (`src/battle/controller.js:331-377`, `motion.kicks.attack`).
- VFX vary by TYPE only (`data/movefx.json` keys fire/water/...), not by move.
- The creature never leaves its spot.

**What players liked and disliked.**
- Fans criticised Scarlet/Violet for moves that never make contact: an attack motion, then an unseen hit.
- They also criticised shared animations recoloured for different signature moves.
- Legends: Arceus was praised because creatures physically ran over and struck each other.

The lesson: contact moves must travel and touch, and specials need a distinct cast pose.

**Recommendation.**
- Six procedural motion styles, layered over the existing clips the way `motion.json`'s look-at is.
- They move the root bone (offset and turn), pitch the spine and head, and squash, all from data, keyed in ms relative to the contact moment the ring already defines:
  - **lunge**: dash forward, strike at contact, hop back
  - **slam**: rear up, then drop with a ground ring
  - **spin**: a 360° yaw with a trailing burst
  - **breath**: head pulls back, then a sustained push forward while the type's particles stream from the mouth
  - **rear-cast**: rise, hold, then thrust; beams or implode at the target
  - **projectile**: a recoil while a particle bolt flies from mouth to foe and lands at contact
- Each move in `moves.json` gets `anim` (style) and optional `fx` (overrides the type signature).
- Defaults come from the move's category, so all moves get a style on day one.
- The VFX origin moves from the creature's centre to the mouth or chest bone.
- Contact styles move the attacker to `reach` m from the foe, so they touch.

**Files:**
- `src/art/creatures.js` (a `perform(style, t0)` layer after the clip, like the look-at)
- `src/battle/controller.js` (call at ring start, contact = impact)
- `src/battle/vfx.js` (origin bone, projectile path)

**Data:**
- new `data/moveanim.json` (styles: keyframes [ms, dx, dy, yaw, pitch, squash], `reach`, `fxAt`)
- `moves.json` `anim`/`fx` per move

**Check: `scripts/checks/p2-moveanim.mjs`.**
- For each style, a 6-frame strip on Zephling and on a lowbody.
- Lunge/slam bring the attacker within `reach` + 0.2 m of the foe at contact.
- Projectiles land within 30 ms of impact.
- Every move in `moves.json` resolves to a style.
- Shader programs are unchanged.

**Cost:** CPU bone maths only; particles come from the pool, so ~0 ms. **Risk:** medium. Big finals walking into the foe need the `reach` per size (`creatureExtent`).

## 2. NPC dialogue: presentation and writing

**Current state.**
- `src/actors/npc.js:54` `Dialogue` is a plain box with a name tag and a tiny "E · next" (`p2-dialogue.png`).
- No portrait, no typewriter effect.
- The camera stays wherever it was.
- The lines in `data/npcs.json` are serviceable but flat, and they do not react to the world.

**Common practice.**
- A typewriter effect at about 30-50 ms per character, adjustable and skippable.
- A clear speaker identity (portrait or name tab).
- Strong contrast.
- Choices shown apart from the line being read.
- A voice per character through pacing and sound.

**Options.**
- A. **Recommended: a 3D close-up.** On talk:
  - The camera eases to an over-the-shoulder shot of the villager, with a slight letterbox.
  - The villager plays a gesture (nod, wave, point at the errand's place).
  - The face expression follows the line's tag.
  - Typewriter text with synth voice blips per villager (pitch and timbre in data; the Sfx formant cry exists).
  - E finishes the line, then advances.
- B. 2D portraits rendered from the 3D head at boot. Risky: render targets of another format can build new pipelines, and it needs a frame per expression.
- C. Text only, with a typewriter. Cheapest, and the least lively.

**Recommendation: A.**
- **Writing.** Each villager gets a voice note in `npcs.json` (Marra warm and nosy, Tobin slow and dry, Ysolde quick and mercantile).
- Lines rewritten to it, with conditional sets keyed by flags (gate opened, time of day, weather, Vaelgrim calmed), so people notice what you did.

**Files:** `src/actors/npc.js`, `src/actors/followCamera.js` (dialogue shot), `src/audio/sfx` (blip recipe).

**Data:**
- `npcs.json` per villager: `voice { pitch, timbre, rate }`, `gestures`, `lines` as `[{ when, text, mood }]`
- `settings.json` `textSpeed`

**Check: `scripts/checks/p2-dialogue.mjs`.**
- The text types out at the set speed.
- E skips to the full line, then advances.
- Each villager's conditional line changes after the gate flag flips.
- The camera frames the villager's head in the middle third.
- Shot per villager.

**Cost:** ~0. **Risk:** low.

## 3. Less hand-holding

**Current state.** There is a lot of guidance:
- an always-on tracker
- "!"/"?" marks over villagers
- an objective arrow on screen
- a quest star on the map

**How others do it.**
- Breath of the Wild and Outer Wilds guide with landmarks, contrast and rumours (the ship log) rather than arrows.
- If you are stuck, a nudge appears late and lightly.
- Even Outer Wilds' designers accept that not everyone gets there. That is why the guidance should be a setting, not removed.

**Recommendation: a Guidance setting with three levels.**
- **Full**: what exists today.
- **Light** (the new default):
  - No on-screen arrow unless you track a goal in the journal.
  - The tracker shows the goal, not distances.
  - Villager marks only within `guidance.markRadius`.
  - Map star kept.
  - After `guidance.nudgeAfter` minutes on one step with no progress, a diegetic nudge: a villager line, or a journal note ("Tobin says emberflies dance over Sunmeadow at dusk").
- **Off**: the journal only.

**No conflict with item 9.** Item 9's fix is information (where a type lives, why a gate stays shut) in the gate text and the journal, not an arrow, so it applies at every level.

**Files:** `src/world/errands.js` (marks, arrow), `src/world/quest.js` (nudges), `src/ui/screens.js`.

**Data:**
- `settings.json` `guidance` (level) and `guidance: { markRadius, nudgeAfter }`
- `quests.json` `steps.<id>.nudge`

**Check: `scripts/checks/p2-guidance.mjs`.**
- At Light, no arrow element until tracked.
- Marks hidden beyond the radius.
- A nudge appears after the timer (fast-forwarded) and only once.
- At Full, today's `main-quest.mjs` and `errand-marks.mjs` still pass.

**Cost:** 0. **Risk:** low; the default is decision 4.

## 4. Player character (the apprentice)

**Current state.**
- P3 apprentice v2 (`src/art/apprentice.js`, `data/apprentice.json`): big head, hair locks, open blue jacket, scarf, lantern.
- From the follow camera he reads mostly as the back of a head and a jacket.

**Character design rule.** Silhouette first, then colour blocks, then detail: is he recognisable as a black shape at 32 px? Signature shapes beat small detail.

**Options.**
- A. Refine the current design: longer scarf tails, a satchel with a seal-card case, boots with turned cuffs, a stronger hair colour.
- B. A signature shape: a short warden's cape with a pointed hood folded down, or a wide-brim hat.
- C. An outfit that grows with progress, e.g. the warden's badge after Vaelgrim.

**Recommendation.**
- Build A and B as `apprentice.json` variants and show a sheet: front, side, back, the follow-camera view, and a 32 px silhouette row.
- Arnav picks. C is optional, later.

**Files:** `src/art/apprentice.js`.

**Data:** `apprentice.json` `variants`.

**Check: `scripts/checks/p2-sheet.mjs apprentice`** (sheet PNG). Pass = Arnav's pick.

**Cost:** ±0.1 ms. **Risk:** taste; that is why it is a pick.

## 5. NPC designs: villagers must be distinct, not palette swaps

**Current state.**
- `data/npcs.json` villagers are `buildApprentice({ palette, height, villager: true })`: the apprentice's body in other colours.
- Ysolde has the same silhouette as the player (`p2-villager-*.png`).

**Recommendation.**
- Add body parameters to the builder: shoulder width, belly, leg length, head size, stoop, neck.
- Add per-role costume parts on the same Kit:
  - Marra (innkeeper): apron, rolled sleeves, a headscarf, round build.
  - Tobin (miller): broad and short, flour-dusted wide hat, a sack over the shoulder.
  - Ysolde (trader): tall and narrow, a long coat, a big pack frame with hanging pans.
- Each villager also gets an idle gesture.
- Judged from a sheet with silhouettes side by side. Pass: no two silhouettes overlap more than 80% (IoU), and Arnav approves.

**Files:** `src/art/apprentice.js` (builder parameters), `src/actors/npc.js`.

**Data:** `npcs.json` `build {}`, `costume []`, `idle`.

**Check: `scripts/checks/p2-sheet.mjs villagers`** (sheet plus IoU numbers).

**Cost:** a few draws per villager. They are already hidden beyond drawDistance, so under 0.2 ms in the square. **Risk:** taste.

---

## Decisions for Arnav

1. **Which egg did you play when the Bramble Gate gave no help?** Item 9's fix covers all three; the answer confirms which failure you hit.
2. **Deep water: swim (recommended) or block?**
3. **Seal Card:** recommended is the count-in ticks plus the opt-in Timing assist, with no rule change. Do you also want seal-only leniency (early press ignored, slower ring)? That one changes catch odds.
4. **Guidance default: Light (recommended), Full or Off?**
5. **Dialogue: 3D close-up camera (recommended) or 2D portraits?**
6. **Villagers: distinct body types and role costumes on the current rig (recommended), or brand-new character designs?**

## Sources (ideas summarised in my own words)
- Clair Obscur parry/dodge teaching: [Automaton](https://automaton-media.com/en/tips/clair-obscur-expedition-33-how-to-get-the-hang-of-dodges-parries-jumps-and-gradient-counters/), [Beebom](https://beebom.com/how-to-parry-dodge-jump-in-clair-obscur-expedition-33), [Steam discussion](https://steamcommunity.com/app/1903340/discussions/0/592898719119097348)
- Timing and hold accessibility: [Game Accessibility Guidelines](https://gameaccessibilityguidelines.com/?p=2170), [AbleGamers Includification](https://accessible.games/wp-content/uploads/2018/11/AbleGamers_Includification.pdf), [Xbox / Microsoft task completion](https://test.playready.microsoft.com/en-us/training/modules/games-and-platforms1/03-task-completion)
- Camera: [Nesky, 50 Game Camera Mistakes (GDC)](https://gdcvault.com/play/1020460/50-Camera), [Game Developer summary](https://gamedeveloper.com/design/video-50-common-game-camera-mistakes----and-how-to-fix-them), [Little Polygon: third-person cameras](https://blog.littlepolygon.com/posts/cameras)
- Swimming: [Zelda Wiki: Swimming](https://zeldawiki.wiki/wiki/Swimming), [Zelda Wiki: Deep Water](https://zeldawiki.wiki/wiki/Deep_Water)
- Move animation critique: [Sportskeeda: SV battle animations](https://www.sportskeeda.com/pokemon/news-game-freak-small-indie-company-fans-criticize-pokemon-scarlet-violet-s-battle-animations), [Dexerto: reused legendary animations](https://jamtest.dexerto.com/pokemon/pokemon-scarlet-and-violet-players-react-to-apparent-re-use-of-moves-animations-2163693)
- Dialogue UI: [Abratabia dialogue UI](https://www.abratabia.com/game-ui-design/dialogue-ui.php), [PC Gamer: the art of dialogue](https://www.pcgamer.com/the-evolving-art-of-dialogue-in-games)
- Guidance: [Saturshot: BotW "letting you get on with it"](https://saturshot.substack.com/p/letting-you-get-on-with-it-in-breath), [Game Developer: telling too much vs too little](https://gamedeveloper.com/design/between-telling-too-much-and-too-little-balancing-video-game-instruction)
- Silhouettes: [TF2 / Overwatch readability](https://medium.com/@xavierck/character-readability-in-team-fortress-2-and-overwatch-68c41d454465), [80.lv shape language](https://80.lv/articles/character-design-shape-language-and-readability/)
