# Arnav's art picks — read before generating any concept (tools/concepts/)

Every board after this is tailored to these choices (Arnav, 2026-10-28: "keep remembering and tailoring
to my choice of art"). Approved images are copied to assets/concepts/<id>.png.
How to update it:
- Each time Arnav picks, add the pick to the table below.
- Each time he rejects or praises something, add a line to the taste notes.

## Picks
| Creature | Pick | Made from | Approved file |
|---|---|---|---|
| Cinderlet (starter) | cinderlet_detail **B51** | Old in-game model → render pass at 0.85 (concepts/cinderlet C11) → detail pass at 0.5 | assets/concepts/cinderlet.png |
| Zephling (starter) | zephling_old **A23** | Old in-game model → render pass at 0.85 | assets/concepts/zephling.png |
| Tuskit (starter) | tuskit_a11 **A37** ("use this") | tuskit_v2 A37 + painted trunk/tusks/mammoth face → tuskit_a37 A11 → disc ears painted over as hanging flaps → polish at 0.5, seed 37. Passes forge-ready | assets/concepts/tuskit.png |
| Scaldrin (rain mid form) | scaldrin_c11 **B51** ("this direction looks good") | C11 (text-to-image), then a polish at 0.6. The stand was erased after the cut-out. Passes forge-ready | assets/concepts/scaldrin.png |
| Embercoil (fire mid form) | **Arnav's own image** ("use this", 2026-10-28), made in Gemini: C51's design standing up, on its hind legs | Original in embercoil_source.png → cleaned (cut-out, recentred). Passes forge-ready. The earlier C51 (sitting) is kept as embercoil_c51*.png | assets/concepts/embercoil.png |
| Boulderhide (Tusk mid form, never-faint) | **Arnav's Gemini turnaround** ("use this", 2026-10-28) | boulderhide_v3 A64 (painted-guide polish) → Gemini turnaround → Gemini edit (smooth toon, round eyes, trunk). It keeps small gold horns. All 3 views pass forge-ready | assets/concepts/boulderhide.png (side) + views/boulderhide_{front,side,back}.png |
| Mosstusk (Tusk mid form, Mossglen) | **Arnav's Gemini image** (2026-10-28), a smooth toon version of mosstusk_t2i C11 | C11 (text-to-image) → Arnav's Gemini redo (original in mosstusk_source.png). Passes forge-ready. Era3D 6-view in views/mosstusk/ | assets/concepts/mosstusk.png |
| Galefang (Chain mid form, wind) | galefang_t2i **D11** | Text-to-image. Passes forge-ready. Era3D 6-view in views/galefang/ | assets/concepts/galefang.png |
| Duskmaw (Chain mid form, night) | duskmaw_t2i **B37** | Text-to-image. Passes forge-ready. Era3D 6-view in views/duskmaw/ | assets/concepts/duskmaw.png |
| Salamagnus (final) | salamagnus_b37 **A11** | He liked salamagnus_t2i B37, but it was cropped, rearing, with loose flames. Recreated as a text-to-image board of B37's look, standing on four legs. Passes forge-ready. Era3D 6-view in views/salamagnus/ | assets/concepts/salamagnus.png |
| Thermarch (final) | thermarch_t2i **D11** | Text-to-image, kept as is. Forge-ready WARN (soft edge 4.3%). Era3D 6-view in views/thermarch/ | assets/concepts/thermarch.png |
| Airadon (final) | airadon_a37 **A11** | airadon_t2i A37 → detail pass at 0.4 (fur, face, feet, tusks, gold, bronze). Passes forge-ready. Era3D 6-view in views/airadon/ | assets/concepts/airadon.png |
| Zaratusk (final) | zaratusk_t2i **B11** | Text-to-image, a tree-backed beast. Passes forge-ready. Era3D 6-view in views/zaratusk/ | assets/concepts/zaratusk.png |
| Zenithowl (final) | zenithowl_t2i **D11** | Text-to-image. Passes forge-ready. Era3D 6-view in views/zenithowl/ | assets/concepts/zenithowl.png |
| Lunavore (final) | lunavore_t2i **A11** | Text-to-image. Passes forge-ready. Era3D 6-view in views/lunavore/ | assets/concepts/lunavore.png |
| Airadon (Tusk final): earlier direction only | boulderhide **C37** ("this direction ok but tusks look wrong etc", then "this looks like a final form not mid evo") | Text-to-image, boulderhide round 1 | assets/concepts/airadon_direction.png (still to fix: the tusks, ram horns, and no mountains yet) |

## Rule for every evolution (Arnav, 2026-10-28)
"The evo should look like an evolved version of the previous form, but better and cooler looking with each evo."
- **Starter → mid form → final:** each form must clearly read as the one before it grown up. Keep its
  silhouette cues, markings and colour family. Each step is also more mature, more detailed and cooler.
- **Don't img2img an evolution from the previous form.** It keeps the old pose, camera, head shape and legs
  even at 0.94, so it comes out as the old form repainted, not grown up. Arnav caught this on Scaldrin:
  "why does the line board look like the initial base evo when this is a branch evo".
  - Instead, evolutions are text-to-image, a fresh bigger body: "evolved", "larger and more mature",
    "long neck", "proud stance", "sharper face".
  - The family resemblance comes from the prompt: the line palette, markings and carried traits.
  - img2img is fine only for polishing the **same** form (Cinderlet's detail pass), or for re-rendering
    a design borrowed from another concept (Embercoil from the white dragon).
- Mid forms match their sibling's maturity: Scaldrin should feel as grown-up as Embercoil.
- **Mid form vs final (Arnav, 2026-10-28):** a huge, shaggy, imposing beast reads as a FINAL. Boulderhide C37 got
  "looks like a final form not mid evo". A mid form sits between: still compact, with the starter's toon face and
  eyes, but bigger and sturdier, and its signature trait (back mountains, moss hill) clearly started.
- **Never just a recolour** (Arnav: "diff forms should not only be a recolour but different according to
  traits desc"). Each form's body must change by its own traits from docs/designs/ (e.g. Scaldrin: the
  steaming stone dish, steam plume gills, river stones, a rounder low body, a paddle tail). So:
  - line rows run at strength **≥0.88**, so the traits can reshape the body and not just repaint it;
  - prompts put the **traits first**, so they survive CLIP's 77-token cut. Check the token count.
- When a design doc says something "cute-sleepy" (Scaldrin's "sleepy-content eyes"), lean cooler: calm
  and confident instead of sleepy.

## Forge-ready gate (Arnav: "ensure the pictures we feed in the mesh-forge are proper for making a model")
Every pick runs `tools/concepts/forge_ready.py <id>` before it goes to mesh-forge. It checks:
- resolution, and one piece with no detached bits;
- not cropped, and the size in the frame;
- clean edges (no haze or glow);
- **on its feet** (no stand, not sitting or lying down: the game's skeleton walks it);
- no hair-thin parts, and bright enough for the face.

PASS writes `assets/concepts/<id>_forge.png`, the exact RGBA file to feed forge.py. mesh-forge uses its
alpha as the cut-out. FAIL means fix the picture first.
- 2026-10-28: Cinderlet, Zephling and Tuskit A37 pass.
- Embercoil: C51 sat (failed "on its feet"); Arnav replaced it with his own standing version, which passes. It stands on its hind legs (two-legged stance), so check the game skeleton fits it at the rigging stage.
- Scaldrin C11 FAILS: the stand. The polish removes it.

## Taste notes (what the picks say)
- **Look:** glossy 3D toon render, close to Pokémon Scarlet/Violet's models. Smooth, clean shapes and saturated colour.
  - He rejected the flat 2D-looking renders (Embercoil rows A and B) once a 3D version sat beside them.
- **One style across all monsters** (his rule). Each new creature goes through the same `STYLE` render
  pass, and the 3D-ness should match these two picks.
- **Palette:**
  - Bold base colours with dark charcoal/black markings and a cream belly.
  - Orange accents are shaped like flames or fins rather than drawn as real fire.
- **Faces:**
  - Starters keep big, round, expressive eyes (Cinderlet).
  - The mid form gets a darker mask, smaller and sharper eyes, and horns. It looks cooler but is still cute.
- **Carry the line's design:**
  - He kept Cinderlet's identity: low newt body, comb of orange fronds, big eyes. He only wanted more detail.
  - For the mid form he went for a fresh, more grown-up design: a slim baby dragon, a long neck and a curled whip tail.
- **Starters** (Cinderlet, Zephling): both picks re-rendered our old model at 0.85. Both are chunky, compact
  toon bodies with clean two-tone colour (Zephling: blue and white). Zephling has a **stern brow over big
  gold eyes** (a cool-cute attitude, not a baby face).
  He rejected all of these Tuskit boards: the plain elephants, the bipedal mascots and the rhino and armour-beast takes.
- **Mid forms** (Embercoil C51, Scaldrin C11 direction): sleek, dynamic and dragon-like, with sharp fins, horns
  or blades, a longer neck and tail, and a cool stance. Not round or cute. He wants a finished, clean read:
  a clear face, crisp fin shapes, no smeared or "unfinished" parts.
- **Boulderhide pick:** a smooth, matte-glossy clay-toon finish, a calm stern brow over round amber eyes, a
  clear trunk, and stylised snow-capped peaks. This is the bar for the Tusk line. He rejected the low-poly
  faceted versions as off-style.
- **Mosstusk (2026-10-28):** "moss version not looking good, make diff concepts, good like cinderlet turned out". He
  rejected every img2img-from-painted-guide round (mosstusk v1–v3, _34, _bh): faceted low-poly wool, a hill
  pasted onto a white blob. Redo it as text-to-image with traits first, the way the Embercoil/Scaldrin boards were made.
- **Picks in one batch:** Arnav is short on usage. Queue every remaining concept board in ONE job and send all
  the boards together. He replies once with every pick, then `tools/concepts/finish_picks.py id=path ...`
  approves them, runs the gate and makes the Era3D multi-view, all in one run (2026-10-28).
- **Mosstusk / Galefang / Duskmaw picks:** he took designs with no trunk (Mosstusk C11 has a goat/ram face
  with tusks), gold armour accents (Galefang D11), and a sleek white-and-navy wolf without stars (Duskmaw B37).
  Silhouette and cool factor matter more to him than ticking every design-doc trait.
- **Finals:** he picks for cool silhouette and 'is it possible in game' (ask the forge gate). Detail passes only
  when he asks for them, and only on the one he names (Airadon only, 2026-10-29).
- **Dislikes:**
  - The old procedural models ("kiddish": blobby head, boxy legs).
  - Purple/violet tints (a colour drift he never asked for).
  - Sprite sheets.
  - Anything that looks like an existing Pokémon (A64 looked like Charmander).
- **How he picks:** from boards of alternates. He'll take a design from any board and ask for it to be
  tailored ("tailor colours and stuff a little").

## Turnaround views (Arnav, 2026-10-28: "for when required")
Arnav made a front / side / back sheet of the five decided creatures in Gemini:
`assets/concepts/views/sheet_starters_gemini.png`. It's sliced into `views/<id>_{front,side,back}.png`
for cinderlet, embercoil (the standing version), scaldrin, tuskit and zephling.
- Use them at the mesh-forge stage for multi-view (Hunyuan3D-2mv takes front/left/back/right).
- The side view shows the creature's left side (head pointing left); mirror it for the other side.
- Cut out each view first (grey background, soft floor shadow, and a Gemini sparkle on zephling_back).
- They replace Era3D's guessed views for these five.
- **Zenithowl / Zaratusk redo (Arnav, 2026-10-30):** the picked finals model badly ("complicated design go bad in
  model"). Text-to-image finals lost the body (birds, deer); outline-guided ones from the mid form looked no bigger.
  He chose to polish his picks instead: Zenithowl = zenithowl_t2i **D11**, Zaratusk = zaratusk_t2i **C37** (green
  ram-horned giant, "make it better as some details look incomplete"). Polish = img2img of that same design at
  0.45/0.6/0.75 with simplifying words, aiming for "looks very good but not very complicated to model".
- **Final picks (Arnav, 2026-10-30):** Zenithowl = his own image (winged white beast, gold crown and armour), saved as
  assets/concepts/zenithowl_v2.png. Zaratusk = zaratusk_t2i **C37**, with the right half mirrored onto the left ("use
  this side ... if similarity needed on other side") and the forest bits inside the horn loop cleared:
  assets/concepts/zaratusk_v2.png. Both forged on Kaggle (kernel_finals2).

## Wild roster (round 1, 2026-11-02)
Boards: tools/concepts/<id>_t2i.json, rendered on Kaggle with tools/kaggle/make_concepts_notebook.py (Rishabh's account,
rishabhgarg202/wildbond-concepts). Rishabh approved Claude's suggested pick on every board ("all are approved"); where
two were suggested, the first was taken. Approved files: assets/concepts/<id>.png, _rgba.png, _forge.png.

| Creature | Pick | Forge gate |
|---|---|---|
| Thistlewisp | thistlewisp_t2i **B64** | on-its-feet waived (puff plan hovers, no walk legs) |
| Galeclock | galeclock_t2i **B11** | WARN: one small detached part |
| Glowcap | glowcap_t2i **A64** | PASS |
| Ringelder | ringelder_t2i **A64** | on-its-feet waived (mushroom plan: 6 cm stub legs) |
| Bramblehog | bramblehog_t2i **C37** | PASS |
| Briarwarden | briarwarden_t2i **B64** | PASS |
| Rillfin | rillfin_t2i **C37** | PASS |
| Fossegrim | fossegrim_t2i **C37** | PASS |
| Mirebloom | mirebloom_t2i **B37** | PASS |
| Lotusage | lotusage_t2i **C37** | PASS |
| Pebblehorn | pebblehorn_t2i **D64** | PASS (red horns, off the grey palette) |
| Monocrag | monocrag_t2i **A11** | PASS (several horns, not one great horn) |
| Cragmaw | cragmaw_t2i **A11** | PASS |
| Lindmaw | lindmaw_t2i **B11** | PASS |
| Emberfly | emberfly_v2 **C64** (round 2) | PASS: round fuzzy body, glowing lantern belly |
| Obakandle | obakandle_v2 **D64** (round 2) | PASS: paper-lantern body with a grin and flame wings (two eyes, not one) |
| Hollowmoth | hollowmoth_v2 **B37** (round 2) | PASS: pale round mask body, dark blue wings (design said dark body) |
| Oneirmoth | oneirmoth_v2 **B37** (round 2) | PASS: same family as Hollowmoth B37, taller, plume crest |

What round 1 taught (use it for the redo and for later boards):
- A colour word for a small part spreads to the whole body: "pink gill frills" and "pink flower" turned Rillfin,
  Fossegrim, Mirebloom and Lotusage pink. Name small parts by shape and leave their colour out, or say "small".
- "Moth spirit" with a mask face drifts into tall humanoid fairies; "moth" alone drifts into bees and butterflies.
  The moth plan needs "round fuzzy body, four wings, no arms, no legs visible" up front.
- Stone and armour words ("plates", "armored") bring back the faceted low-poly look Arnav rejected: add
  "smooth rounded" next to them.
- Lily pads and pedestals: SDXL stands creatures on them. Say "lily pad worn as a hat" and keep "no base".

Round 2 (moths, tools/concepts/<id>_v2.json): leading with the moth plan's shape ("round fuzzy body, four wings, no
arms, hovering") brought the lanterns back. Pink still crept into the right-hand column with no pink in any prompt,
so "lilac" and "pale" read as pink to SDXL. Rishabh approved Claude's four suggestions ("they look cool").
