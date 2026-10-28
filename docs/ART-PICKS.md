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
| Tuskit (starter) | direction: tuskit_v2 **A37**, plus a trunk and tusks, with a face "a little mammoth-like, not dog-like" | First round rejected (real elephants). A37 is a chunky white rock-shell beast. A rough trunk, tusks and round ears were painted on, then polished | — |
| Scaldrin (rain mid form) | scaldrin_c11 **B51** ("this direction looks good") | C11 (text-to-image), then a polish at 0.6. The stand was erased after the cut-out. Passes forge-ready | assets/concepts/scaldrin.png |
| Embercoil (fire mid form) | embercoil **C51** | The white anime dragon he liked (cinderlet_t2i D64), recoloured to Embercoil's palette → render pass at 0.8 | assets/concepts/embercoil.png |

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
- Embercoil C51 fails only "on its feet" (it sits). Arnav, 2026-10-28: "lets use embercoil as is", so it goes to mesh-forge sitting. Its _forge.png was written anyway. A ControlNet standing redo (crouched pose source, smeary with the small ControlNet) was dropped.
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
- **Dislikes:**
  - The old procedural models ("kiddish": blobby head, boxy legs).
  - Purple/violet tints (a colour drift he never asked for).
  - Sprite sheets.
  - Anything that looks like an existing Pokémon (A64 looked like Charmander).
- **How he picks:** from boards of alternates. He'll take a design from any board and ask for it to be
  tailored ("tailor colours and stuff a little").
