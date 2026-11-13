# Wildbond — battle system research and the road to an end product (2026-11-13)

**Status: research and plan only. Nothing here is built.** Arnav asked whether Wildbond should leave turn-based battles for something like Aniimo or Palworld, which option is better or even possible in this project, and how the answer fits the world, story and prologue of a finished game.

One thing to know before reading: CLAUDE.md lists "Turn-based, 1v1, party of 4, Resonance timing windows" as a locked decision from 2026-09-14. This document reopens it on Arnav's request. Nothing changes until he chooses.

## The short answer

- **Possible:** every option below can be built in this codebase. They differ by a factor of ten in cost.
- **Better for this project:** keep the reactive turn-based fight as the core, and bring real-time into the **world around the fight** (sealing a creature without a battle, fights that start and end with no cut, the companion acting in the field). That is about 30 hours on top of the approved plan.
- **If Arnav wants real-time fights anyway:** the one that fits is a real-time *command* battle, the kind Pokémon Legends: Z-A and Aniimo's Command Mode use. It costs about 150 hours and makes some finished work obsolete. Before committing, build one fight as a 16–20 hour trial and judge it by feel.
- **Not recommended:** becoming the creature (Aniimo's Twine) and fighting beside your creatures with your own weapons (Palworld). The first needs animation this project does not have. The second contradicts the story.

## 1. What the other games do

| System | A shipped game | How it works | What players and reviewers say |
|---|---|---|---|
| A. Reactive turn-based | *Clair Obscur: Expedition 33* (and Wildbond today) | Turns, with a timed press on your own hits and a timed dodge or parry on the foe's | Over eight million sold in its first year. Parrying every hit of a string earns a counter. Commentators credit the timing layer for making turns feel alive |
| B. Real-time command | *Pokémon Legends: Z-A*; Aniimo's Command Mode | You walk around freely and call moves; each move has a cooldown; where you and your creature stand decides what hits | Called the best part of Z-A by several reviews. Costs noted by the same reviews: less tension and drama than turns, no time to think or swap, early fights too easy, and some moves were cut because they did not translate |
| C. Become the creature | Aniimo's Twine Mode | You merge with a creature and play it directly: a basic attack, two skills that spend energy, a dodge, a lock-on, a stamina bar | One preview: "the real fun begins when I Twine". The same beta drew "gacha open-world reskin" complaints. Details come from fan wikis and may change before launch |
| D. Fight beside them | *Palworld* | You fight with bows and guns; one creature fights on its own beside you; partner skills add effects | Partner skills are praised. The creature AI is the most common complaint: poor pathfinding, getting stuck, and no way to choose which move a creature uses |
| E. Timeline hybrid | Classic *Final Fantasy* Active Time Battle (a Z-A preview made this comparison) | Still menu commands, but each side's gauge fills in real time, so waiting has a cost | An old, proven middle ground; less skill expression than A's timing rings |

## 2. What this project already has

Measured in the repository today:

| Asset | Size or state | Matters for |
|---|---|---|
| Turn engine | `src/battle/engine.js`, 572 lines, pure logic, 27 passing tests (`scripts/test-battle.mjs`) | A, E keep it. B, C, D replace it |
| Balance tools | `scripts/sim-roster.mjs`, `scripts/sim-battles.mjs`, `scripts/checks/nl-battle-probe.mjs` play thousands of fights in Node in seconds | Only survive if the new core is also a pure, step-by-step simulation |
| Battle staging and UI | `arena.js` 395 lines, `controller.js` 726, `ui/battle.js` 524 | Mostly rewritten for B, C, D |
| Move motion | Six body-motion styles (lunge, slam, spin, breath, rear-cast, projectile) that move the creature's whole body, timed in milliseconds to the ring's contact (`data/moveanim.json`) | Reads well in a framed, side-on turn. In a free camera with a moving target it will look stiff: these are not skeletal attack animations |
| Creature animation | Game-skeleton clips: idle, walk, run, attack, hit, faint. Forged models are bound to that skeleton | C needs dodge, turn, several attacks with clear hit frames, for six body plans |
| Creature behaviour in the world | `src/actors/wild.js`: graze, wander, react, flee, approach, warn, charge, dart, by temperament; it already detects an unseen approach from behind (`wild.js:134-140`) | A head start for B's foe AI and for real-time sealing in the field |
| What does not exist | Hit shapes on creatures, creature movement during a fight, a player dodge, a lock-on camera, cooldowns | All needed for B, C, D |
| Recent work on the turn fight | Focus, chains, parry, Break (2026-11-07); key legend, tips, timing assist; Seal Card count-in; per-move motion (POLISH2 items 6, 8, 11); the boss retune pushed today (`70fbdc7`); approved items B1 and B2 | Kept by A. Partly or wholly discarded by B, C, D |

And two measured facts about how the current fight plays (`nl-battle-probe.mjs`):
- **It already rewards real-time skill.** Early win rate is 50 % with no timing, 82 % for an average player and 99 % for an expert.
- **Its weakness is too few choices, not turns.** At Lv 5 every move is the same strength and free; Break never fills in a three-turn fight. Those are data fixes already in the approved plan (B1, B2), about 4 hours.

## 3. Each option in this project

| Option | What must be built | Hours | Risk | What is lost |
|---|---|---|---|---|
| **A. Keep reactive turn-based, deepen it** | The approved B1–B5 changes | about 14 | Low | Nothing |
| **A+. A, plus real-time in the field** (recommended) | Throw a Seal Card at an unaware wild creature for a catch with no battle (uses the existing unseen-approach check). Fights begin and end in place with no fade. The companion can be sent at a creature to open the fight with an advantage. A dodge roll for the apprentice so an aggressive creature's charge can be avoided | about 30 on top of A | Low to medium: each piece is separate and can be cut | Nothing |
| **E. Timeline hybrid** | Gauges that fill in real time over the same rules; UI for them; rebalance | 50–70 | Medium | The calm of choosing; the sims need a time model |
| **B. Real-time command** | A new fight core that still runs step by step in Node (25). Creatures that move, keep range and aim in a fight (30). Apprentice dodge, targeting and camera (15). New fight UI with cooldowns (15). Foe behaviour per temperament (15). Rebalance, new sims and tests (25). Sealing in real time (8). Vaelgrim's phases as a real-time boss (10) | about 150 | High: feel depends on animation and camera, which only show once it is built | The turn engine and its 27 tests; the Focus and Break tuning; parts of POLISH2 items 6, 8 and 11; approved B1 and B2 become pointless |
| **C. Become the creature** | Everything in B, plus a direct controller, dodge and several attack animations with hit frames for each of six body plans, including fliers | 260–300 | Very high: the forged models have six shared body motions, not hand-made attack animations | As B, and the apprentice stops being the character you play |
| **D. Fight beside them** | Player weapons, hit detection, creature AI good enough to trust, and usually survival systems around it | 200+ | Very high: the genre's known weak point is exactly creature AI | As B, and the story: the apprentice is the one who refuses to treat creatures as tools |

### Why A+ is the recommendation

1. **The measured problem is choice, not turns**, and it has a 4-hour fix already approved.
2. **Resonance is the game's identity and it is already real-time where it counts.** The press on the ring is the bond: you and your creature acting at the same instant. No other option expresses the theme this directly.
3. **The market does not punish it.** Clair Obscur used the same reactive design and sold over eight million.
4. **Real-time's own reviews name its costs:** less tension, cut moves, weak creature AI. Those are the hardest things for one developer to fix.
5. **The balance tools keep working.** Thousands of simulated fights per change is what found the Vaelgrim error this week.
6. **What players actually envy in those games is the seamless world,** and A+ takes that part: catch without a battle, no cut into a fight, a companion that does things.

### If real-time is still wanted: a trial before a commitment

Build one fight, not the system: a single Bramblehog in Sunmeadow with a Lv 5 starter.

- Moves 1–4 on cooldowns in place of Focus. The apprentice walks freely; the creature keeps its own range.
- The foe's attacks show a ring on the ground; pressing Space as it closes is still the parry. Resonance survives the move to real time.
- The core is a pure step function so one Node sim can play it.
- **Judge it on four questions:** Does the creature's motion hold up from a free camera? Is there a decision every few seconds? Can a new player follow it? Does it still feel like a bond rather than a command?
- Cost: 16–20 hours. If the answer is no, that is the whole loss.

## 4. From here to an end product

The battle system only matters inside a finished game, so this section sets out the rest: what the story is, how the fight carries it, and the milestones to a release. It builds on `docs/NEXT-LEVEL-PLAN.md` and does not replace it.

### The story, built from what the game already says

What exists (`data/story.json`, `data/guardian.json`, `data/npcs.json`): the old warden bound Hearthvale's Guardian with Seal Cards; the seal is cracking; void things walk at night; "the old way chained creatures; you will bond with one"; three chains hold Vaelgrim; winning calms it rather than killing it.

**Theme: chain or bond.** Every system should take a side.

| System | What it already means | What to add so it says it out loud |
|---|---|---|
| Resonance ring | Acting at the same instant as your creature | The prologue's first fight teaches it as "feel when it moves", not "press Space" |
| Bond and Surge | Trust that builds over fights and stays between them | A creature's Bond shows in the world: it walks closer, looks at you, answers a call |
| Seal Cards | **A contradiction today:** the story calls sealing the old, wrong way, and it is how the player catches everything | Make it the story's turn (below) |
| Gates | A creature opens the way because it chooses to | Gate lines in the creature's voice, not as a tool prompt |
| Branching evolution | A creature becomes what you did together | Already right; the journal shows it |

**The turn in the story.** The apprentice starts with the warden's Seal Cards because that is all anyone knows. Across the three chain anchors (item G5 in the plan) the warden's journal pages show what sealing did: the void things are valley creatures hollowed out by the leaking seal. At the shrine the player does not seal Vaelgrim again; they calm it and the chains fall. After that, cards are re-inked as bond tokens (Ysolde, who sells them, has to change her trade), and a sealed creature that reaches full Bond is "unsealed": same creature, the card mark gone. No new system: it is a flag on existing Bond.

**Three acts on the existing map.**

| Act | Where | What the player learns | Fight lesson |
|---|---|---|---|
| Prologue (90 s) | The lodge at dawn | The seal cracks; three eggs; a void creature attacks; your creature answers you | The ring, with one move, slowed |
| 1. The apprentice | Emberwick, Sunmeadow | Villagers' needs; first seal; the first gate needs a friend, not strength | Type, Focus, sealing |
| 2. The three chains | Mossglen, Silverrun, Cinder Steps | Each anchor holds a page of the warden's journal and a hollowed creature to calm | Break, parry, switching |
| 3. The seal | The shrine | The Guardian was never the enemy | Everything, in three phases |
| After | The whole valley | The valley wakes: stronger wild creatures, the nine elders, the ledger, Vaelgrim's bond | Evolved forms and finals |

**The prologue, beat by beat** (this is item G1, already approved; the script is what is new):
1. Night. A slow look from the shrine: three chains, a light flickering. One line: "The old warden's seal has held for an age. Tonight it cracked."
2. Dawn at the lodge. The warden's chair is empty; three eggs sit by the hearth. Walk to one; press E.
3. It hatches. Before anything is explained, a hollowed moth comes through the door.
4. The first fight: one move, a slow ring. The tip says "Press when it moves". Win or lose, the creature stays beside you.
5. Marra arrives, hands over the warden's Seal Cards, and says what he did with them. The tracker's first line is not a gate: "See what is wrong in the meadow."

### Milestones to release

Hours are hands-on and come from `docs/NEXT-LEVEL-PLAN.md` where the item exists there.

| Milestone | Contents | Hours | Done when |
|---|---|---|---|
| M1. The first 30 minutes | Approved items 1–11: opening, beacon, first-fight teaching, a choice at Lv 5, Break in normal fights, HUD strip and day dial, concept boards and the Kaggle waves started | about 41 (4 done or running) | A new player reaches the first gate without reading a tip twice |
| M2. Field real-time (A+) | Seal without a battle; no-cut fight start and end; send the companion; apprentice dodge | about 30 | `play-full.mjs` catches one creature in the field and one in a fight |
| M3. The whole story | Story script and journal pages (15); quest web G5 (10); landmarks and secrets G3 (12); small gates G4 (6); the Seal Card turn (6) | about 49 | The three acts play start to finish with no placeholder text |
| M4. All creatures | Track 1: rig batch, fixes, smaller files; remaining battle items B3–B5 | about 30 | 34 species in game; build under 200 MB |
| M5. After the ending | The valley wakes G7; the ledger G6 with the Creatures tab; map, journal and settings upgrades | about 45 | Every species obtainable; the game continues after the epilogue |
| M6. Beta | Five outside players, one sitting each, watched; fix what stops them; balance pass at Lv 20 and 28; performance on Low, Medium, High | about 30 | Three of five finish without help |
| M7. Release | Web build on itch.io with a clear message for browsers without WebGPU; desktop wrap (one-hour Tauri test first, Electron if WebGPU is missing); trailer and page | about 15 | A stranger can download and play it |

**Total: about 240 hours for A+.** Choosing option B adds about 150 hours and moves M1's battle items into the rewrite.

**Target size of the finished game:** about 3 hours for the story and 8–10 hours to fill the ledger. These are goals, not measurements: a walking player's time has never been measured in this build, and M6 is where it will be.

## 5. Decisions for Arnav

1. **The fight:** A+ (recommended), the real-time command trial first, or commit to real-time command now?
2. **The Seal Card turn in the story:** cards become bond tokens after the shrine. Yes or no?
3. **The absent warden:** is he gone for good (journal pages only), or found at the end?
4. **Release target:** web first, then desktop? And is a free release the goal, or a paid one (which raises the quality bar for M6)?

## Sources

- Aniimo's two combat modes: [Aniimo combat guide](https://aniimotools.dev/guides/combat/), [What Is Aniimo?](https://gamerstogether.cz/en/what-is-aniimo/), [Pixelkin closed beta preview](https://pixelkin.org/2026/07/17/aniimo-closed-beta-early-preview-genshin-meets-pokemon-with-a-little-palworld/). Mostly fan guides; details may change.
- Palworld's combat and its AI complaints: [VGC review](https://www.videogameschronicle.com/review/palworld), [Full Cleared review](https://fullcleared.com/reviews/palworld-review/), [Sportskeeda, things players dislike](https://sportskeeda.com/mmo/things-palworld-players-hate). Most cover early access.
- Pokémon Legends: Z-A's real-time battles: [VGC review](https://www.videogameschronicle.com/review/pokemon-legends-z-a-review/), [RPGFan review](https://www.rpgfan.com/review/pokemon-legends-z-a/), [TechRadar preview](https://www.techradar.com/gaming/pokemon-legends-za-preview-gamescom-2025), [Inverse review](https://www.inverse.com/gaming/pokemon-legends-z-a-review).
- Clair Obscur: Expedition 33 sales and design: [Gematsu, eight million](https://www.gematsu.com/2026/04/clair-obscur-expedition-33-sales-top-eight-million), [Gematsu, 3.3 million](https://www.gematsu.com/2025/05/clair-obscur-expedition-33-sales-top-3-3-million).
- Other indie creature games (all turn-based): [Game Developer on Cassette Beasts](https://gamedeveloper.com/design/cassette-beasts-is-a-fun-rpg-that-turns-monster-into-mixtapes), [PC Gamer Temtem review](https://pcgamer.com/temtem-review), [Turn Based Lovers on Monster Sanctuary](https://turnbasedlovers.com/review/monster-sanctuary-2/). No developer post-mortem comparing real-time and turn-based was found.
- The Final Fantasy comparison is the TechRadar preview's; the description of Active Time Battle is from general knowledge.
