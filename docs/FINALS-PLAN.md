# Final forms v2 — grown-up and majestic (plan, 2026-10-23)

**Ask (Arnav, 2026-10-23):** final forms must look different from their middle forms: grown up and
majestic, the way other games handle a last evolution. This replaces the 2026-09-26 rule *"a final
uses its mid form's skeleton, `scale` 1.25"*. The **myths and line identities in
`docs/designs/finals.md` stay**: Chinese dragons for the Hearth line, Behemoths for the Tusk line,
Fenrir-scale wolves for the Chain line. What changes is the body, the stance and the presence.

Rules that still hold: hand-built in Blender, no AI generators, no real animals, myth-inspired,
the game's toon look. Concepts go to Arnav first and he picks. Every stage is verified on the
real GPU and committed.

---

## Status (2026-10-24)

- **Method changed after the first concepts.** Procedural blockouts cannot show a grown-up
  form (the creature kit is chibi-only), and ellipsoid bodies read as "made up of circles"
  (Arnav). Every final is now a Blender body LOFTED THROUGH ITS OWN SKELETON:
  `fenrir_grand.py` (wolves), `lung_grand.py` (dragons), `behemoth_grand.py` (elephants), on
  the `lofts` hook in `build_creature.py`. `sh tools/blender/final.sh <id>` runs one final end
  to end (export, build, GPU bake, install, review and in-game shots).
- **Pilots approved by Arnav:** Lunavore (concept B Moon Hound with C's chest) and Salamagnus
  (the lóng on the new `dragon` body type).
- **The other four, building:** Thermarch (dragon, built opposite to Salamagnus: broad, coiled,
  plates, steam beard, rain cloud), Airadon (tall pillar-legged Behemoth, four tusks, summit and
  cloud ring, bronze bands), Zaratusk (wide and low under a tree wider than itself), Zenithowl
  (flies: `size.hover`, `parts.wings`, tucked legs, beating wing-ribbons, sun medallion).
- **Followers:** companions longer than 0.9 m walk alongside the apprentice, not behind (a
  full-size final blocked the follow camera).

## 1. Where the finals were (2026-10-23)

| final | mid form | body type | in-game scale | what reads on screen |
|---|---|---|---|---|
| Salamagnus | Embercoil | lowbody (newt) | 1.2× | Embercoil, bigger, with more flame spikes |
| Thermarch | Scaldrin | lowbody | 1.2× | Scaldrin with a bigger shell and steam |
| Airadon | Boulderhide | quadruped | 1.5× | the same round elephant plus a summit and bronze bands |
| Zaratusk | Mosstusk | quadruped | 1.5× | Mosstusk with a bigger tree |
| Zenithowl | Galefang | quadruped | 1.6× | Galefang plus wing ribbons |
| Lunavore | Duskmaw | quadruped | 1.6× | Duskmaw plus a halo |

The silhouette, the posture and the head-to-body ratio don't change, so evolving feels like
getting a reskin, not like growing up. The two dragon finals were meant to get "their own long
skeleton" (finals.md), but that was never built.

**What makes this affordable:** creature animations are generated from each body type's
proportions (`src/art/creatures.js`: idle, walk, run, attack, hit, faint), not keyed by hand.
A four-legged final can stand completely differently with no new animation work. Only the
dragons need a new body type, and the floating `serpent` type (long spine, whisker bones) is
most of one already.

## 2. How other games do a final form

These are the techniques that make the last stage feel earned. Each is stated as a rule we can check.

1. **Change the silhouette, not just the size.** The strongest final stages change posture or add
   a big new shape. Charizard stands up and grows wings; Blastoise stands up and grows cannons;
   Decidueye goes from a round owlet to a tall hooded archer; Venusaur's bud becomes a
   full flower that dominates the outline. *Rule: the final's black silhouette, normalised to
   the same height, must not overlap its mid form's by more than ~60%.*
2. **Grow the body, not the head.** A baby is mostly head; an adult is mostly body. Most monster
   lines shrink the head relative to total height at every stage. *Rule: head-to-height about 1:2 at
   the base form, 1:2.5–3 in the middle, 1:3.5–4 at the final.*
3. **Smaller, sharper eyes; a calm, stern face.** Big round eyes read as young. Finals narrow
   them, set them deeper under a brow and drop the smile. The game already has the parts for
   this: `faceIdle`, `eyes`, brow shelves.
4. **Round shapes to triangles and squares.** Cute is circles. A powerful, fast final uses
   triangles (dragons, wolves: points, crests, swept horns); a powerful, heavy final uses
   squares (Behemoths: blocky shoulders, pillar legs, flat brows).
5. **One feature dominates the outline and is unmistakable.** It is the line's carried trait,
   grown up: Cinderlet's gills become a mane of fire; the kappa dish becomes the dragon's pearl;
   the pebble shell becomes a summit; the chain becomes broken Gleipnir. *Rule: recognisable
   from across the field (the 4 m gameplay shot), and still recognisably the same creature.*
6. **Presence: scale, weight and an aura.** Finals move slower and heavier (longer stride,
   steadier head, an idle that breathes), carry a small ambient effect (embers, drifting steam,
   cloud ring, falling leaves, star motes, wind streaks), have a deeper cry, and get a heroic
   low-angle framing when they enter a battle. Monster Hunter's elder dragons and the big
   Digimon stages do much of their work through motion and effects, not mesh detail.
7. **The reveal.** The evolution moment shows the new silhouette before the detail: a
   white-out flash, the outline, a camera move, then the full model and its new cry.
8. **Keep the palette, add contrast.** The same core colours with a darker value range and one
   rare accent (gold, silver, jade). Detail goes up where the eye lands (face, signature part),
   not everywhere.

## 3. The six finals — direction for the concept round

Each gets **three silhouette concepts** in `data/concepts.json`, for Arnav to pick from. These are
the starting directions; the myth comes from finals.md.

**Salamagnus — Zhulong, the Torch Dragon** (new `dragon` body type)
A long lóng flying in an S-curve with its head raised, four short eagle-clawed legs, ember-tipped
stag antlers and a mane of fire running the full length. *Carried trait:* Cinderlet's flame gills
become the mane; the tail flame becomes a torch at the tail tip. *Shape:* lean triangles, fast.
*Aura:* rising embers. *Motion:* a slow ripple travels down the body; it hovers.

**Thermarch — Longwang, the Dragon King** (`dragon` body type, different build)
Thermarch must not be Salamagnus recoloured, so it is broad, coiled and regal where Salamagnus
is lean. It has heavier jade scales, a crown of pearl-white antlers, a beard of steam, and a
small rain cloud orbiting it. *Carried trait:* the kappa's dish becomes the glowing pearl it
holds; Scaldrin's shell becomes armoured plates along the spine. *Shape:* rounded triangles and
a heavy coil. *Aura:* drifting steam and fine rain.

**Airadon — Airavata, King of the Directions** (quadruped, new proportions)
Tall instead of round: long straight pillar legs, a raised head and trunk (trumpeting idle),
four tusks, and a single summit on its back circled by a cloud ring. *Carried trait:* the
mountain on its back and the forehead gold. *Shape:* squares, monumental. *Aura:* a slow cloud
ring and gold veins glowing in the rock. *Motion:* a stately gait with a long stride; each
footfall raises a dust puff.

**Zaratusk — the Living Island** (quadruped, new proportions)
Wide and low. The tree is the silhouette: a big spreading canopy far wider than the body,
roots running down the legs, glowing fruit lanterns. From a distance it reads as a walking
island. *Carried trait:* Mosstusk's moss back and sapling, grown into a tree. *Shape:* a flat
square body under a round canopy. *Aura:* falling leaves, and fireflies by night. *Motion:* the
slowest gait in the game; the canopy sways.

**Zenithowl — Sköll at the Zenith** (quadruped, new proportions)
A lean, long-legged wolf with a deep chest, head held high and tail up. Wind-ribbon wings
stream from the shoulders, a sun medallion hangs at the throat and the broken chain glows gold.
*Carried trait:* Zephling's collar and chain. *Shape:* sharp triangles, upright and radiant.
*Aura:* wind streaks and sun motes. *Motion:* a light, high-stepping gait.

**Lunavore — Hati, the Moon-Eater** (quadruped, new proportions)
The other half of the pair, built opposite to Zenithowl: a massive head and jaw, a heavy ruff,
great forepaws and a low, prowling stance. An eclipse halo sits behind the head, the horns are
swept crescents and the coat is a starfield. *Carried trait:* Zephling's collar and chain.
*Shape:* heavy triangles and a low wedge. *Aura:* star motes and a faint dark corona.
*Motion:* a prowl with the head low.

**Vaelgrim (the Guardian)** also uses the wolf body. The two Fenrir finals must not read as
recolours of it, and it must not read as a recolour of them. The silhouette check in §5 includes
Vaelgrim as a third shape for both wolves.

## 4. Technical work

1. **Quadruped "grand" proportions** (data plus a little JS). The quadruped type already takes
   leg length, chest girth, neck and head size from `spec.size`. Add what a majestic stance
   needs: a head-carriage angle (high or prowling), a deeper chest, a raised tail set, and a
   `gait` parameter (`stately`, `prowl`, `light`) that sets stride length, cadence and head
   steadiness in the existing `legs()` and idle clips.
2. **The `dragon` body type** (JS, `src/art/plans/dragon.js`). Start from `serpent`: a 12-segment
   spine in an S-curve that hovers, four short legs with eagle claws, bones for the antlers and
   whiskers, a pearl bone, and a mane running along the spine. Clips: idle (a ripple travelling
   down the spine), walk/run (the ripple speeds up and the legs paddle), attack (a coil, then a
   lunge), hit and faint. Bone names must stay stable, because Blender builds bind to them by name.
3. **Blender builds.** New `tools/blender/designs/<id>.py` for each final, on the new skeletons, plus
   `dragon_common.py` for the shared lóng body. The bake gets the ambient-occlusion pass that
   is in progress in `tools/blender/bake.py` (uncommitted: accents excluded, linear-light
   multiply). It still needs its own before/after approval.
4. **Scale in the world and in battle.** At 1.5–1.6×, a following final crowds doorways and the
   village paths. Options: a smaller overworld follower (for example a 1.2× cap, with full scale
   in battle), or full scale everywhere. Battle framing has to fit the big ones. Check
   `arena.json` framing against `creatureExtent()`.
5. **Presence.** Per-final ambient particles reuse the existing VFX system, so they cost
   nothing new; a deeper `cry` pitch per species; a heroic low camera on send-out; and a
   silhouette-first evolution reveal (`controller.js` 'evolve').

## 5. How "majestic" gets checked, not just eyeballed

New `scripts/finals-check.py` runs on the `review.mjs` shots (face, three-quarter, side,
silhouette) and prints a table per final:

| measure | target |
|---|---|
| silhouette overlap with its mid form (height-normalised side view) | ≤ 60% |
| silhouette overlap with Vaelgrim (wolves only) | ≤ 60% |
| head height ÷ total height | ≤ 0.30 |
| eye size vs the base form's | ≤ 0.6× |
| standing height vs the apprentice | ≥ 1.2× |
| battle frame cost with two finals out (`creature-cost.mjs`) | no worse than today + 1 ms |
| new shader programs while playing | 0 |

Arnav still decides whether a final looks right. The numbers just stop a reskin from passing as a
redesign, and they make "different" measurable before he sees it.

## 6. Stages

Each stage ends with something visible in the game and gets committed.

**F0 — Baseline. Done 2026-10-23.** `review.mjs` gained a fifth `mask` shot (flat magenta, fog
off) for measuring; `scripts/finals-check.py` reports two overlaps per pair after a best-fit
horizontal slide: the whole outline, and the body mass with thin parts stripped. Today: Airadon
80/76%, Zaratusk 80/84%, Zenithowl 73/69%, Lunavore 73/68% against their mid forms - all FAIL,
as they should; both wolves 27-33% against Vaelgrim. Two lessons: standing outlines on their box
centres let a long tail hide a reskin (it scored 54%), hence the slide; and a side outline
cannot tell a newt from a lóng (the dragon blockout scored the same as today's Salamagnus), so
the Hearth finals are judged by eye and their own rules, not by overlap.

*Original F0 text:* Shoot all six mid and final pairs plus Vaelgrim with `review.mjs`
(started 2026-10-23, `TAG=now1023`); build a mid-vs-final lineup sheet; write
`finals-check.py` and record today's numbers. *Verify:* every final fails the overlap rule
today, which proves the check measures the problem.

**F1 — Concepts (1–2 sessions).** Three silhouette blockouts per final in `data/concepts.json`
(dev-only, shown with the existing concept tooling), sheets via `scripts/concepts.py`, then
**Arnav picks one per final.** Do the dragon concepts after F3's skeleton exists, as rough
blockouts on the serpent type until then. *Verify:* each chosen concept passes the silhouette
and head-ratio rules.

**F2/F3 groundwork (2026-10-23):** the quadruped type takes `size.carriage`, `size.tailSet` and
`gait` (`stately`, `prowl`, `light`); defaults leave every skeleton identical. The `dragon`
body type exists (`src/art/plans/dragon.js`) with a test blockout `salamagnus_lung` in
concepts.json: it hovers, raises its head, waves along its length and animates.

**F2 — Grand quadruped (1 session).** Proportion and gait parameters in the quadruped type. Apply
them to the four quadruped finals' current models first. *Verify:* walk, run, idle and attack
look right in the lineup (`L` in dev); `c5-motion.mjs` passes; no new shader programs.

**F3 — Dragon body type (1–2 sessions).** `plans/dragon.js` with its clips. *Verify:* a
procedural dragon blockout walks, flies, attacks and faints in a battle (`p4-battle.mjs`), and
the exported skeleton loads in Blender (`export-creature.mjs`).

**F4 — Blender builds, pilots first (1 session each).**
1. **Lunavore** (pilot for the quadruped route: proportions and gait plus a new body).
2. **Salamagnus** (pilot for the dragon route).
3. Arnav reviews both pilots. **Do not build the other four until he approves them.**
4. Zenithowl, Airadon, Zaratusk, Thermarch.
*Verify:* `finals-check.py` passes; review sheets show old and new side by side; the bake is in
budget (triangles, texture size).

**F5 — Presence (1 session).** Auras, cries, send-out camera, the evolution reveal, overworld scale.
*Verify:* `audit.mjs` battle shots; `g1-vfx.mjs`; the frame cost row in §5.

**F6 — Play it (½ session).** `play-full.mjs` on all six paths reaches each new final and calms the
Guardian; `test-battle.mjs` and `sim-roster.mjs` pass (stats do not change, only bodies).
Record the outcome in CLAUDE.md.

**F7 — Wild finals, lighter pass (2–3 sessions, after F6).** The nine wild second stages
(Galeclock, Obakandle, Oneirmoth, Ringelder, Briarwarden, Fossegrim, Lotusage, Monocrag,
Lindmaw) get grown-up proportions and a dominant carried trait on their existing body types.
Same silhouette check against their base forms.

**Total:** about 8–11 sessions for the six, plus 2–3 for the wild finals. The two pilots (F4 steps 1–2) are the decision point: if they
don't land, change the approach before spending the other four builds on it.

## 7. Decisions (Arnav, 2026-10-23)

1. **Overworld size: full.** A following final is 1.5–1.6× in the world as in battle. F5 must
   make that work: the companion's follow distance and path clearance scale with its size, and
   the village has to be walked with the biggest final at heel (doorways, the square, the
   bridge) and anything it clips fixed.
2. **Zenithowl flies.** It gets the hovering treatment: off the ground in idle and while
   following, a flying attack, wings that beat. In §4 this makes it a quadruped with a
   `hover` height and wing bones (beat clips), not a runner.
3. **Pilot order: open.** Lunavore then Salamagnus as proposed.
4. **Wild final forms: yes, afterwards.** A lighter pass (stage F7): new proportions and a
   carried trait for each, and the same silhouette check against its base form. No new body
   types unless one is clearly needed.
