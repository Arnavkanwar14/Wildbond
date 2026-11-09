# Wildbond — battle balance plan (2026-11-07)

Arnav: balanced type chart redesign; moves take inspiration from Clair Obscur: Expedition 33's interactive turn-based
combat (mechanics only, no names or art); body animations later (models paused); balance before the other work.

## Where it stands (sim-roster.mjs / sim-battles.mjs, 2026-11-07)

- The chart is lopsided: grass and void beat two types, every other type one; wind, earth and origin resist nothing;
  earth only beats water (rare early) while grass is everywhere early.
- Starters are unequal. Zephling (wind) is the easy pick (worst early fight 32%; 86% against Vaelgrim at slice level).
  Tuskit loses to the early grass creatures (Bramblehog 14%, Mirebloom 30%); Cinderlet to Rillfin (8%) and wins 40%
  against Vaelgrim.
- Finals: Airadon wins 87% of a round-robin, Thermarch 71%.
- Every move is type + power (+ a status chance). The best play is "use the strongest move" every turn.

## 1. The type chart (each element beats two and falls to two)

Arnav's rules (2026-11-07): fire can't beat wind, wind can't beat water, earth can't beat wind. With water beating fire,
that leaves exactly one chart where every element beats two and falls to two:

| attacker → | beats (×1.7) | is resisted by (×0.65) | why |
|---|---|---|---|
| fire | grass, earth | water, wind | burns leaves, cracks stone; doused, blown out |
| water | fire, wind | grass, earth | douses flame, stills the storm; drunk by roots, dammed by stone |
| grass | water, wind | fire, earth | roots drink water, forests break the gale; burnt, buried |
| wind | fire, earth | water, grass | blows flame out, wears stone away; stilled by water, broken by forests |
| earth | water, grass | fire, wind | dams water, buries leaves; cracked by fire, worn by wind |
| origin | void | — | light and shadow undo each other and stand apart from the elements |
| void | origin | — | |
| neutral | — | — | |

Same-type attacks get **+20%** (a reason to fight with your own element; today there is none).

## 2. Clair Obscur-style rhythm, built on the Resonance rings

1. **Parry and dodge** (on the foe's attacks). The wide window (today "resonant brace") becomes a *dodge*: 60% less
   damage. The tight window (today "perfect brace") becomes a *parry*: no damage at all, a free counter-hit, and Focus.
2. **Focus** (action points, 0–6, shown as pips). Light moves cost 0 and give +1; strong moves cost 2–3. A Resonant
   strike gives +1, a parry +1. Spending Focus is the choice each turn instead of "always the strongest move".
3. **Chains.** Some moves hit 2–3 times with one ring per hit; each hit is graded on its own.
4. **Break.** Super-effective hits and Perfect strikes fill the foe's Break bar. Full: the foe is Broken, loses its next
   action and takes +25% damage until then.
5. **Readable foes, not fixed timing.** Each foe move has its own ring speed (a quick jab closes fast, a heavy slam
   slow, some feint with a pause), shown with the intent, so parrying is learnt by reading the move.
6. **Surge stays** (Bond full → the signature move) and becomes each line's showpiece.

## 3. Moves

- Every move gets: Focus cost, ring speed, hits, and one optional effect.
- New support moves (one or two per line): raise attack or defence, lower the foe's, guard (next hit halved), mend
  (heal 25%).
- One signature move per evolution line (the Surge), with its own effect.
- Learnsets rebuilt so every starter has early coverage against what it meets in Emberwick and Sunmeadow.

## 4. Numbers and verification

- Tune in data only (types.json, moves.json, species-stats.json, battle.json).
- sim-battles.mjs and sim-roster.mjs learn Focus, chains, parry and Break, and the targets get tighter: every starter
  ≥ 35% in every early matchup, all three starters 55–80% against Vaelgrim, finals 65–80% in the round-robin.
- test-battle.mjs grows cases for each new rule. Then the battle UI (Focus pips, Break bar, per-hit rings, parry
  feedback) is checked in the real game.

## Later (not now)

- Body animations per move kind (bite, roar, charge, breath) with Mesh2Motion clips, when models resume.

## Built (2026-11-07)

- Engine (src/battle/engine.js): same-type +20%, Focus (start 2, max 6), the free basic Strike (`strike`, own type,
  key T / 5), chains with one ring per hit, dodge (Resonant brace, -60%) and parry (Perfect brace: no damage, +1 Focus,
  a counter-hit of power 30 when every hit is parried), the foe's Break bar (Broken = loses its next action, takes
  x1.25), support moves (stages +-25% per step, heals, Focus), per-move ring speeds (fast / normal / slow / feint) in
  the timing request and the intent. The foe only picks moves it can pay for.
- Learnsets: support moves on every line; zephling loses its Lv 11 Shade Bite (void beat the origin guardian, 98%)
  for Updraft; cinderlet gets Mud Kick at 4 (it lost 8% to Rillfin). zephling atk 60 -> 57, thermarch atk 96 -> 100.
- Sims play an average player (scripts/sim-play.mjs: strikes 20% Perfect / 40% Resonant, braces 15% parry / 35% dodge).
  Results: every starter >= 41% in every early matchup; Vaelgrim (lone lead, sim-roster 4b) cinderlet 61%, tuskit 57%,
  zephling 77%; finals 65-75%. Still flagged by sim-battles: two wild fights end in a median 2 turns (cinderlet vs
  emberfly, zephling vs hollowmoth); the party-of-three Vaelgrim fight is 100% (the lone-lead number is the target).
- UI: Focus pips on both plates, the foe's Break bar, costs as pips on the wheel (unaffordable moves dimmed), the
  intent chip names the ring (Quick / Heavy / Feint) and hits, Parry! / Dodge grades, counter / Broken / stage / heal
  messages. Check: scripts/checks/battle-rhythm.mjs.

## Balance kinks fixed (2026-11-07, second pass)

- Vaelgrim had no move that hits wind (its kit was wind, earth, origin, neutral), so Zephling took nothing
  super-effective and resisted its earth moves: 83% against 57-62% for the others. Its opening Mud Kick is now Leaf Nip
  (grass beats wind; fire and earth resist it). Lone lead now cinderlet 62%, tuskit 57%, zephling 68%.
  Tried first and dropped: Zephling learning Gale Fang at 14 instead of 13 made it *stronger* (89%) - its edge was never
  that move.
- Two wild fights ended in a median 2 turns. Emberfly hp 43 -> 58, def 39 -> 47, atk 56 -> 47 (bulk alone dropped
  Tuskit, which fire resists, to 29%); Hollowmoth hp 58 -> 66. Now 3 turns, Tuskit 41% vs Emberfly.
- Thistlewisp's 41-53% for Cinderlet/Tuskit at Lv 3 is left alone: the sim fights at the wild's level, but the starter
  hatches at Lv 5 and Thistlewisp spawns at 2-4, and HP/attack changes at Lv 3 don't move the result.
- sim-roster.mjs uses one fixed-seed random stream, so changing one species' fights shifts every later result by a few
  points (Zephling 77% -> 83% with no change to it). Compare runs only after the same edits.
- g3-slice's bot predated Focus: it always picked the strongest move, was refused for lack of Focus and asked again
  (a flood of "invalid action" warnings). It now picks the strongest affordable move, chain hits counted, with the free
  Strike as a fallback (`S.best`). Slices after the fixes, all FIRST-try Vaelgrim wins: egg 0 4.2 min (3 turns),
  egg 1 6.1 min (7 turns; tuskit's 5.8-6.7 min is route luck), egg 2 4.7 min (4 turns), 0 warnings. Egg 0 logged one
  "WebGPU Device Lost" right after boot on battery and still played through; not seen in eggs 1-2.
