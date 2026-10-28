# Forged creatures — revamping the starter lines with mesh-forge (plan, 2026-10-28)

Arnav (2026-10-28): the current models look kiddish. Use mesh-forge
(`C:\Users\Arnav\Projects\mesh-forge`, his local image→3D tool) to make new ones, starting with
images. Keep the current models on the side. Go starter → final form. Plan first, in two loops.

This replaces the "hand-built in Blender, no AI generators" rule for these creatures. The rule
came from not wanting other people's generators. mesh-forge is Arnav's own local tool, so it's
allowed.

## Status (2026-10-28)
- Arnav: images first, starters only for now, with multi-view turnarounds and the artifacts cleaned up.
- Target look: "similar to the style of Pokémon Scarlet/Violet".
- **One house style for every monster.** `tools/concepts/sdxl.py` `STYLE` is the only style prompt. Every
  image goes through the same SDXL render pass, whatever it starts from (a 2D sketch, an old render).
  - Don't write colour words such as "Scarlet and Violet" into the prompt: SDXL tints everything purple/red.
  - "pokemon" pulls in sprite sheets, so the prompt says "solo, one creature" and the negative bans sheets.
- **Picks:**
  - Cinderlet: concepts/cinderlet/C11 (the old model re-rendered at 0.85), with the details being refined.
  - Embercoil: concepts/cinderlet_t2i/D64 (the white dragon) as the design, recoloured to Embercoil's
    palette, then the render pass.

---

## Facts this plan rests on (checked 2026-10-28)

- **The roster.** The starter lines have 15 creatures: 3 starters, 6 mid forms and 6 finals
  (docs/designs/finals.md has the tree). There are also 19 wild creatures (data/creatures-wild.json).
- **Body plans.** The starters and mid forms use `lowbody` and `quadruped`. Salamagnus and
  Thermarch use the long `dragon` plan.
- **How a model goes in game** (src/art/creatures.js `useModel`):
  - The model replaces only the body.
  - It is bound to the procedural skeleton by bone name, and the game's generated clips still
    drive it (idle, walk, run, attack, hit, faint, plus secondary motion).
  - The procedural eyes, face and accent parts still draw on top of it.
- **What mesh-forge gives** (docs/agent.md):
  - One job runs at a time and takes about 16 minutes.
  - Outputs: a 100k-face `mesh.glb`, a 15k-tri `game.glb` with baked colour, normal and ORM
    maps, and a `game_rigged.glb`.
  - The rigged file uses its own skeleton (`hips`, `spine.NN`, `leg.L.NN`...) and has 3 clips:
    idle, wing_flap and tail_sway.
  - It also has an edit command for recolouring, rescaling, part scale and stretch, retexturing
    from a new image, and adding clips.
- **Images.**
  - mesh-forge's own text→image model is SDXL-Turbo: 1 step, 512 px. That is too rough for
    concept art.
  - SDXL base 1.0 is already downloaded in the HF cache: free, 1024 px, and fits 8 GB.
- **Inputs Hunyuan needs to work well** (mesh-forge CLAUDE.md):
  - One subject on a plain background, full body, in three-quarter view.
  - A bright, sharp face. A higher-resolution source helps the face.
- **Resources.**
  - RTX 5060 with 8 GB VRAM, and 16 GB of RAM.
  - mesh-forge's rule is one heavy job at a time. Wildbond's Blender bakes count as heavy jobs too.
  - 328 GB of disk is free.

---

## Loop 1 — first draft

1. Generate concept images for all 15 creatures with SDXL base, 8 candidates each. Arnav picks
   one per creature.
2. Run mesh-forge on each pick with texture, game and rig: 15 × 16 min, about 4 hours.
3. Put each `game_rigged.glb` into the game with its own skeleton and clips, in place of the
   procedural creature.
4. Move the old models to `public/models/legacy/`.

## Loop 2 — reviewing the draft (what is wrong with it)

| # | Problem with loop 1 | Fix in the final plan |
|---|---|---|
| 1 | "Kiddish → not kiddish" is an art-direction call, and 120 images in an unagreed style would waste the review. | **Stage 1 locks the style first**: 3 directions on one creature (Cinderlet), Arnav picks one, then the rest follow it. |
| 2 | 15 creatures before one has been proven in game is a 4-hour bet on an untested hand-off. | **A vertical slice first** (Stage 2): one starter goes image → mesh → in game, and Arnav judges it in motion before anything is batched. |
| 3 | Using mesh-forge's rig in game would throw away the game's animation system. The battle, follow, evolution and faint scenes all expect the procedural skeleton and clips, and mesh-forge has only 3 clips. | **Keep the game skeleton.** Take `game.glb` (not the rigged file) and bind it to the game's skeleton in Blender. The existing pipeline already does this by bone name. New step: fit the game skeleton's size knobs to the mesh (leg length, hip height, neck, head position), then bind with automatic weights. Puppeteer's named joints (`hips`, `head`, `leg.L.NN`) give the landmarks for the fit. |
| 4 | Procedural eyes, face and accents drawn on top would clash with painted eyes. | A per-species `forged: true` flag hides the procedural face, eyes and accents. Glow parts that animate (tail flame, coals) can stay as procedural accents if Arnav wants them. |
| 5 | The three forms of a line come out unrelated: separate prompts give three strangers. | **Each line is one family.** One trait sheet per line goes into every prompt: carried traits from docs/designs plus colours from creatures.json. Mid forms and finals start as SDXL img2img from the chosen parent (strength about 0.6–0.75), so the face and markings carry over. Arnav reviews each line on one board. |
| 6 | The finals must still read as grown-up (FINALS-PLAN rules). | Each final's prompt carries its FINALS-PLAN direction (stern face, smaller eyes, bigger presence, one signature feature). `scripts/finals-check.py` is reused on the new models, with the same 60% limit against the mid form. |
| 7 | Texture memory: 15 species × 3 maps × 2048² is about 0.7 GB uncompressed. | Bake the game maps at **1024**. Mid forms get 10k tris and finals 15k. Check the frame rate with the full party plus wilds on screen. |
| 8 | Painted PBR textures may clash with the game's toon shading and outlines. | Judge it in the Stage 2 slice. If it clashes, `modelMaterial` gets a toon ramp over the baked colour. That is a shader tweak; nothing is regenerated. |
| 9 | Dragons (long serpents) are the hardest case for both Hunyuan and the skeleton fit. | The dragons come **last** within the finals, after the fit has been proven on quadrupeds. Fallback: use mesh-forge's own rig with a small set of game clips added through its edit command. |
| 10 | SDXL base may not be good enough at clean creature anatomy. | Judge it in Stage 1. If it fails, a better free model (FLUX.1-schnell, Apache-2.0, about 12 GB quantised download) needs **Arnav's OK before downloading**. |
| 11 | "Keep them on the side" should not mean moving files and breaking paths. | New models go to `public/models/forged/<id>.glb` with a `forged` path in the species entry. The old GLBs stay where they are. `?models=legacy` switches back, for side-by-side shots. The uncommitted finals v2 work is committed first as the legacy snapshot. |
| 12 | Long GPU jobs would idle the session (memory: multitask). | While mesh-forge runs, prepare the next images and integration code. One heavy job at a time: no Blender bake during a forge job. |

---

## The plan (after loop 2)

Each stage ends with something visible that gets sent to Arnav.

### Stage 0 — park the current models (about 20 min)
- Run the regression checks on the uncommitted finals v2 work: c5-motion, boot-errors,
  test-battle and sim-roster.
- Commit it as the legacy set, then tag it `models-legacy`.
- Nothing is deleted. The new models get their own folder.

### Stage 1 — lock the art direction (about 30 min of GPU, then Arnav)
- Add a script `tools/concepts/sdxl.py`, run with mesh-forge's venv:
  - It takes a prompt, a negative prompt, seeds and an optional img2img parent.
  - It writes 1024 px PNGs plus a contact sheet.
- Use Cinderlet in **3 directions**, 4 seeds each. Every direction is "less kiddish", but in a
  different way:
  - **A. Stylised creature, adventure.** Grounded proportions, smaller eyes, painterly, like a
    modern monster-taming RPG's hero creatures.
  - **B. Mythic.** More creature-like and textured, with a serious face, closer to a
    monster-hunting game's companion.
  - **C. Cute-cool.** Keeps some roundness, but with sharp shapes and a confident face. This is
    the middle ground.
- Every prompt includes: full body, three-quarter view, standing, plain light background, no
  shadow, game concept art, single creature.
- No other game's creature names go in a prompt. Only style words.
- **Shown:** a 3×4 board. Arnav picks the direction, and can name a favourite seed.

### Stage 2 — vertical slice: Cinderlet in game (about 1.5 hours)
1. 8 candidates in the chosen style, and Arnav picks one.
2. Run mesh-forge: `generate(image, texture, game_tris=10000, rig=True)`.
   - The rig is only used for its landmarks.
   - It takes about 16 minutes. Prepare step 3 while it runs.
3. **The fit-and-bind tool**, `tools/blender/forge_bind.py`:
   - Read the Puppeteer joints and the bounding box.
   - Set the species' size knobs so the game skeleton matches: hip height, leg length, body
     length, neck and head position.
   - Export the game skeleton (the existing export-creature path).
   - Align the mesh to the skeleton, bind it with automatic weights and rename the bones.
   - Bake the maps at 1024 and write `public/models/forged/cinderlet.glb`.
4. Add the species flag `forged`: hide the procedural face, eyes and accents, and keep the clips.
   Also add the `?models=legacy` switch.
5. **Shown:**
   - Old and new side by side: in the overworld following, in battle, and running through
     idle, walk, attack and faint.
   - A short clip of it walking.
   - Arnav judges the look in motion, the toon fit (problem 8) and the weights.
- **Gate:** nothing is batched until Arnav approves the slice.

### Stage 3 — the starters (about 1 hour)
- Do Tuskit and Zephling the same way.
- **Shown:** the three starters together, both new and old.

### Stage 4 — mid forms, one line at a time (about 3 hours)
- Per line: img2img from the approved starter, using the line trait sheet and each branch's
  myth, with 8 candidates per form. Arnav picks.
- Then forge, bind and show the line board: starter → both mid forms, in game.
- Order: Hearth line, Tusk line, Chain line.
- Run the evolution scene once per line, to check the swap from old form to new.

### Stage 5 — finals (about 3 hours)
- img2img from each approved mid form, with the FINALS-PLAN direction in the prompt and
  `game_tris=15000`.
- Order: Lunavore, Zenithowl, Airadon, Zaratusk, then Salamagnus and Thermarch last (problem 9).
- Checks:
  - `finals-check.py` at 60% or below against the mid form.
  - In game at full follower size (Arnav's decision).
  - Zenithowl in flight.
- **Shown:** each full line from starter to final.

### Stage 6 — verify and ship
- Run c5-motion, boot-errors, test-battle 19/19 and sim-roster.
- Run play-full on all paths, plus a frame-rate check with a full screen of creatures.
- Commit each approved creature as it lands (small commits).
- Add the decisions to the project CLAUDE.md.

### Later (not in this plan)
- Wild creatures: the 19 lighter-tier ones, the old F7.
- Other game assets: props and landmarks, through the same image → forge path.

---

## Costs
- All free and local. SDXL base and the mesh-forge models are already on disk.
- GPU time: about 15 forge jobs × 16 min, which is about 4 hours, plus about 1 hour of images.
- Hunyuan3D licence: commercial use is allowed outside the EU, UK and South Korea, under 1M
  monthly users. The outputs are ours.
- Era3D (AGPL) stays inside the tool and never ships with the game.

## Decisions Arnav needs to make
1. **Style direction** (Stage 1 board).
2. **Procedural glow accents** on forged creatures (tail flame, coals): keep them animated on
   top, or rely on the painted texture only?
3. **Downloading FLUX.1-schnell** (about 12 GB): only if SDXL base fails Stage 1.
