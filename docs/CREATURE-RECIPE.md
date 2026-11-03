# Creature recipe — how a monster becomes a game model (living doc, started 2026-10-29)

How Wildbond creatures are made, every choice with the evidence behind it, and every mistake with its fix. Written so
the rest of the world's monsters can be made **automatically** by following the rules here, without re-learning them.
Update it whenever a choice or a lesson changes (Arnav, 2026-10-29: "keep track ... so later you can do all choosing
automation", "along with mistakes, how we fixed, which is better to do").

Tools: mesh-forge (`C:\Users\Arnav\Projects\mesh-forge`), Kaggle kit + notebooks (`tools/kaggle/`), Blender 4.5.
Heavy GPU work runs on Kaggle (2× T4, 16 GB, max 2 sessions); the laptop (8 GB VRAM) only preps, reviews and rigs.

---

## The pipeline, in order

| # | Stage | Default (automate this) | Where |
|---|---|---|---|
| 1 | Concept | SDXL text-to-image board → Arnav picks (docs/ART-PICKS.md) | laptop |
| 2 | Cut-out | BiRefNet → RGBA `prepared.png` | laptop (`prep_inputs.py`) |
| 3 | Head pick | circle (u, v, r) on the **3D shape's front view**, plus `ref` on the concept | laptop, by eye (automation: open) |
| 4 | Shape | see "Shape source" rules below | Kaggle |
| 5 | Cleanup | `meshforge/symmetry.py`: drop fragments, mirror only if safe | Kaggle (in `forge_creature.py`) |
| 6 | Paint | Paint 2.1, **768 px, 9 views**, matte remap | Kaggle |
| 7 | Face detail | repaint head submesh, bake back (brightness-only match) | Kaggle |
| 7b | Eye pass (when the face pass loses the eyes) | `meshforge/blender_eye_paint.py`: pick the eye (u, v) on the mesh's +x side ortho, paints both sides | laptop |
| 8 | Body paint mirror (every mirrored shape) | `tools/kaggle/mirror_paint.py in out +1/-1`: copy the good side's paint across the shape's mirror plane; render both sides, keep the clean one | laptop (CPU) |
| 8b | Face symmetry (shape not mirrored) | `meshforge/face_mirror.py` — paint only | laptop |
| 9 | Game asset | 15k faces + baked maps | Kaggle |
| 10 | Review | body ×4 + head ×4 sheet, sent to Arnav **every job** | laptop |
| 11 | Rig | Puppeteer (`forge.py redo <run> --from rig`, ~4.5 min, laptop GPU approved 2026-10-30) for LANDMARKS ONLY - its labels can be wrong (Cinderlet: back legs named tail, head at the tail end), so name by position + head.json; then bind game.glb to the GAME skeleton (CLAUDE.md 2026-10-28, FORGE-PLAN stage 2) | laptop, last |

---

## Choice rules (the "automatic chooser")

### Shape source (stage 4)
1. **Real front/side/back views of the same design exist** → Hunyuan3D-2mv from them. Cleanest results (the 6
   starter/mid sheets: symmetry score ≈ 0.01). Mirror the one side profile for the other side.
2. **Only the concept** → Hunyuan 2.1 single image (`forge_creature.py` with no view files). Good for compact bodies
   (Salamagnus, Lunavore 2026-10-29: one head, solid back).
3. **Concept has a big attached part** (tree on the back, huge wings) → 2.1 tends to shrink/lose it (Zaratusk's tree
   became a tuft + spike tail). Keep the shape that preserves the silhouette, even an older one.
4. **Two candidate shapes each better in different regions** → `tools/kaggle/merge_halves.py` (SDF blend inside a box,
   BAND 0.2, gaussian 1.0), then **copy the paint** from both painted sources with `tools/kaggle/merge_paint.py`
   (same box and band). Do not repaint a merged shape: Paint 2.1 gave Salamagnus red/white blotches (2026-10-30).
5. **Never**: Era3D views for complex finals (twin heads, torn backs, mirrored "sides"); MV-Adapter views (rejected
   2026-10-25: wings detach, tails flatten); Gemini views (Arnav ruled out 2026-10-29); paid generators (Tripo etc.).

Best long-term fix: **make concepts as front/side/back sheets from the start** (rule 1 beats everything).

6. **Several seeds, shape only first** (`forge_creature.py --shape-only`, `seed.txt` per creature dir): ~8 min a
   shape on Kaggle; compare clay renders against the concept, then paint only the winner.

7. **Hair/fur quality comes from the shape, not the paint**: Boulderhide/Mosstusk fur reads because the geometry has
   carved clumps; Galefang's Era3D crest was smooth slabs and looked bad before and after the face pass (2026-10-30).
   Duskmaw (2.1 from concept) has crisp blade parts and clean paint (Arnav: "duskmaw textures looks much better") →
   Galefang rebuilt as 2.1 seeds from the concept.

### Cleanup / symmetry (stage 5)
- Mirror the shape only if body mirror score ≤ 0.03 **and** head score ≤ 0.08 **and** the head sits on the midline.
  Otherwise leave it (turned heads would become a two-faced half head).
- The midline is searched over yaw too (3/4 concepts give rotated meshes).
- Seam: only the band-limited, symmetric smoothing in `smooth_seam` (4 edges wide). Whole-seam averaging/Taubin made
  ridges; a hard seam left a crease down Lunavore's snout (2026-10-30).
- After mirroring, `narrow_head` restores the head's original width slice by slice (mirroring doubles the wider
  side; Lunavore's snout went cow-wide, Arnav: "if face too wide it looks like a cow not wolf").
- `mirror_head` file in a creature dir: mirror a forward-facing head on the midline even if lopsided (Lunavore).

### Paint (stage 6)
- 768 px, 9 views (Kaggle; 768 needs 16 GB). Roughness → 0.55 + 0.4r, metallic → 0 (kills the plastic/glassy look).
- Paint conditions on the first reference image only: extra reference images do nothing.
- One paint try is a gamble (Lunavore seed 0 came back camo-speckled, seed 1 clean): paint 2-3 variants of the chosen
  shape (`<id>_p7` dirs with `paint_seed.txt`, `faces.txt` for a 100k paint) and pick the cleanest.
- Review every paint with and without the face pass (`mesh_noface.glb`): Galefang's visor was sharper without it.

### Head (stages 3, 7)
- Pick on the **mesh's own front render** (`scratchpad ortho.py`: framed exactly on mesh bounds). If the mesh doesn't
  stand in the concept's pose (2.1 often turns 3/4 concepts side-on), add `"ref": {u, v, r}` on the concept so the face
  reference crop is right (`face_detail.head_crop`).
- Circle must cover eyes + brow + snout, not just the snout tip (Duskmaw's tiny pick on the muzzle gave blob eyes).

### Review (stage 10)
- Every job: concept + 4 body views + head front/side/back/side, old vs new when replacing. Grey clay for shape-only
  checks. A "back of head" view showing a face on a big-bodied creature is the camera inside the body, not the model.

---

- **"On its feet" applies to walking plans only (2026-11-02).** The gate checks for separate legs because the walk
  cycle moves them. Puff (hovers, no legs) and mushroom (6 cm stub legs) plans skip it: Thistlewisp B64 and Ringelder
  A64 failed it on a round base and still go to the forge. Moths hover too, so the same waiver applies to them.

## Mistakes and fixes (what went wrong → what fixed it → what to do from the start)

| Problem | Wrong / tried | What worked | Do from the start |
|---|---|---|---|
| Glossy, plastic paint | — | matte remap in `paint21.py` | always remap |
| Smeared belly, soft trim | 512 paint; 768 on laptop stalled (8 GB) | 768 on Kaggle | paint at 768 on Kaggle |
| Face soft / wrong spot | P3-SAM auto head (hit chest, whole body) | hand picks (u, v, r) | pick on the mesh front + concept ref |
| Cyan face after face pass | per-channel colour match | brightness-only shift, ±0.08 | keep brightness-only |
| Lopsided face sides | texture mirror with auto plane (wrong planes) | dropped; then `face_mirror.py` with a **head-local** plane | head-local plane only |
| Twin heads, torn backs | repaint can't fix shape | rebuild shape (rules above) | right shape source first |
| Two-faced head after mirroring | global body plane on a turned head (Galefang) | head score gate ≤ 0.08 | keep the gate |
| Seam ridge after mirroring | neighbour averaging, Taubin smoothing | no smoothing at all | don't smooth the seam |
| Laptop crash | `mesh.split()` copied a 2K texture per fragment + GPU job at the same time | component labels on geometry only; one heavy job at a time | strip visuals before geometry ops |
| Double eyes, speckle | projecting view drawings onto the texture | dropped | don't project; fix shape + repaint |
| 250k faces had no effect | paint21.py reduced every mesh to 100k before painting | core passes MESHFORGE_MAX_FACES to paint21 `--faces` | check the painted mesh's face count, not just the shape's |
| Patching body parts across two generations | whole-body SDF merge melted spikes; leg transplant (leg_swap.py) floated legs, grey seams | abandoned 2026-10-30 (Arnav: "just regenerate properly") | generate several seeds shape-only, pick the best whole body |
| Merged shape repainted badly | Paint 2.1 on the merged shape | copy both sources' paint (`merge_paint.py`) | never repaint a merge |
| face_mirror fixed 6% of texels | exact hash-cell lookup | KD-tree nearest, within r/20 | — |
| Merge left a flat collar | hard box cut + smoothing | SDF blend across a band | use `merge_halves.py` |
| Kaggle job died in minutes | changed shape method (2.1) without downloading its weights | weights cell in `make_full_notebook.py` | when changing a model, check the notebook downloads it |
| Head pick missed on new shape | concept-space pick on a mesh in another pose | mesh-front pick + `ref` | see Head rules |
| Redid an already-rejected idea | proposed MV-Adapter again | read mesh-forge CLAUDE.md first | grep both CLAUDE.md files before proposing a tool |
| Cancelling a Kaggle run | — | cancelled runs lose ALL output | never cancel a run with finished creatures in it |
| Kaggle RAM ~30 of 31 GB | 2.1 shape + paint on two GPUs | holds so far | if OOM: one creature per GPU at a time |
| Faceted, smeared face on a spiky creature | 100k-face cap spent on spikes/feathers (Zenithowl head: 613 tris) | `MESHFORGE_MAX_FACES=250000`, same seed | check head triangle count (≥ ~5k in the head sphere) before painting |
| Called a face "landed" from the body row | sheet label for the next creature sat under the head row | look at the head row of each creature itself | judge faces only from head close-ups |
| Hidden side painted as camo, face split down the middle (Galefang s1, 2026-10-30) | paint seeds, 100k faces (helped little) | `mirror_paint.py` keeps the side the concept shows (+x for Galefang) | mirror the paint on every mirrored shape |
| Mirrored half painted wrong / rendered black (9 wild creatures, 2026-11-03; also Galefang's "camo" side) | `mirror_paint.py` after the fact | `symmetry.symmetrize` called `b.invert()` after a reflection, but trimesh's `apply_transform` already re-flips faces for a negative-determinant matrix, so the copy came out inside out; Paint 2.1 then painted it from behind and the game bake got inward normals. Now it inverts only if the copy's normals disagree with the kept half's reflected normals | check both halves of a mirrored mesh face outward before paint |
| Head pick hit no vertex: run fails at `forge_creature.py` head sphere (Cragmaw, 2026-11-03) | concept-space pick on a 3/4 concept | Hunyuan 2.1 turns the body to face +z; pick on the mesh front (`mesh.glb` from the failed run) | pick heads on the mesh front for every side-on concept |
| `prep_inputs.py` would restore bad views | — | CONCEPT_ONLY list | keep per-creature source decisions in code, not memory |

---

## Per-creature decisions so far

| Creature | Shape | Paint | Face | Notes |
|---|---|---|---|---|
| Cinderlet, Tuskit, Zephling | 2mv from own sheets, mirrored | 768 | picked | done |
| Embercoil, Scaldrin, Boulderhide | 2mv from own sheets | 768 | picked | done |
| Mosstusk | Era3D 2mv (kept) | 768 | picked | head turned → no mirror |
| Galefang | Era3D 2mv, rebuild at **250k faces** | 768 | picked | faceted face at 100k (2356 head tris) → wildbond-gale |
| Duskmaw | 2.1 from concept (rebuild) | 768 | re-picked (.81, .29, .15) | done (s21b): cleaner shape, face landed |
| Zenithowl | 2.1 from concept, **250k faces** | 768 | mesh pick + ref | s21b face was faceted (613 head tris at 100k) → rebuild in wildbond-zen |
| Salamagnus | merge: old head/neck/chest + 2.1 body/legs | copied from old (front) + s21a (back) by merge_paint.py | from the sources | done 2026-10-30 (Arnav: "just work with the textures") |
| Lunavore | 2.1 from concept, **seed 5** (Arnav 2026-10-30), mirrored on the laptop from `mesh_raw.glb` with head pick (.47, .25, .14) + narrow_head | 768 at 100k faces, paint seeds 0 and 7 | mesh pick (.50, .24, .14) + ref (.12, .22, .14) | seed 0's paint was camo specks: the concept has dozens of thin shards on a smooth body; seed 5 is the first shape with carved plate edges |
| **Picks 2026-10-30** (files in `tools/kaggle/finals/`) | Galefang s1 (2.1, mirrored) · Airadon s1 · Lunavore s5 · Salamagnus s2 (not mirrored) | Galefang paint 0 · Airadon paint 0 · Lunavore paint 0 (100k) · Salamagnus paint 0 | all without the face pass; mirror_paint on the mirrored three | Salamagnus face: only the head is being fixed (finer-grid head swapped in, head repaint) — Arnav: "only fix the face part rest of body is good" |
| Zaratusk | old Era3D shape (2.1 lost the tree) | 768 | concept pick | done (wildbond-fixes); face_mirror plane score 0.178, little visible change |
| Thermarch | 2.1 from concept | 768 | concept pick | **decided: s21b version** (Arnav 2026-10-30: "this was ok"); fix2 face redo kept as backup only |
| Airadon | 2.1 from concept (s21b) | 768 | mesh pick + ref (fix2) | fix2 face still smeared under the crown; waits on the Zenithowl 250k result |

## Open for full automation
- Head pick automation: OWLv2 boxes were close for most mids but wrong for some (eye instead of head); needs a rule
  ("box containing both eyes", minimum size) and must run on the mesh front render, not the concept.
- Shape-source choice: automatic test = build 2.1, run symmetry/silhouette check vs concept (IoU of front render vs
  cut-out); fall back to another source when the silhouette loses a big part.
- Concept generation as front/side/back sheets (removes most shape problems).

- 2026-10-30 Zenithowl: eye mesh (blender_eye_mesh.py) rejected ("eyes not good at all, not where eyes are supposed to be"); concept eye sits high under the gold brow at the mask edge, not on the cheek. Smudged AI fur paint -> concept_paint.py (part classes, metal only on flat gold plates, head gold = fur). Head gets its own build like Salamagnus (kernel_zenhead, crop 195,50,555,410 + ESRGAN on CPU).
- 2026-10-30 Cinderlet colour: Paint 2.1 de-lights its views, so a glossy brightly lit concept comes back darker (texture value 0.70 vs concept 0.89, hue 0.052 vs 0.034) and side-only marks (flank swirls) get lost. Fix on CPU: `tools/kaggle/concept_marks.py game.glb out.glb head.json --hsv 0.1,-0.018,0.88,1.27 --marks creatures/<id>/left.png` (marks projected from the side concept onto both flanks, flank band only). Check every creature's colour against its concept before rigging.
- 2026-10-30 head-only builds: Salamagnus head seed 1 and Zenithowl head seed 1 fitted with head_attach.py. Mistakes fixed: snout direction from the farthest point near the head picks a mane spike pointing BACK (Zenithowl reversed) -> use body middle -> head; the head build can face another way than the body (Zenithowl 90 deg) -> 12-turn ICP start, best cost wins; a cut behind the new head's mane leaves a flat wall -> cut 0.55 r, collar 0.55 r for maned heads; chopped crest bits -> drop pieces < 0.5% of the body.
- 2026-10-30 Zenithowl full rebuild with multi-view (Arnav: "head fitting did not work, generate the full model again, use multi view to give front face view"). The 12-turn ICP fit picked turn 90 (lowest cost), which left the new face pointing sideways (profile in the front render). head_attach fit.json now takes "turns"; turn 60 puts the face front-on (fix/zen_head_fit60.json). That fitted model, rendered ortho from Hunyuan's front/left/back/right (left = creature faces image-left, as in Hunyuan's example_mv_images), is the 2mv input in creatures/zenithowl_mv; paint, face detail and game stay from prepared.png like the single-view build, and the kit's symmetry pass mirrors it now the face is centred.
- 2026-10-30 game versions (15k) for Salamagnus, Galefang, Airadon, Lunavore in tools/kaggle/finals/<id>_game.glb. Salamagnus (fitted head) first came out speckled white: the neck cut is an open hole and the game export's voxel remesh needs a closed surface. blender_join_head.py joins head + body and fills the cut first.
- 2026-10-30 Zaratusk face symmetry (Arnav: "left side not good, do the symmetry pass for face"): face_sym.py mirrors shape AND paint about the head's own plane. face_mirror.head_plane picked a plane cutting the bowed head front-to-back, so the plane is searched within 25 deg of the snout direction. Keep +1 (the clean small-eye side); paint fade 1.6-2.2 r so the brow smear goes too. Result fix/zara/game_sym.glb.
- 2026-10-30 Forged Cinderlet in game (FORGE-PLAN stage 2): species `forged` path (public/models/forged/), ?models=legacy switch; creatures.js adoptJoints moves the game bones to the forged model's joints (keeping game bone orientations for the clips) and shifts hips position keys; procedural face/eyes/accents hidden. Check: scripts/checks/forged-slice.mjs. Awaiting Arnav's slice approval before batching.
- Rigging (2026-10-30): tools/blender/forge_bind.py binds forged models to the GAME skeleton (lowbody, quadruped, dragon). Puppeteer legs are unreliable: BIND_GROUND_LEGS=1 stands legs on ground contacts (dragons always); BIND_PROXY=1 weights through a voxel proxy; BIND_STIFF_FEET=1 for blade feet. In game, forged models drop the procedural face (re-hidden after the shader warm-up), the baked normal map (washed one side white) and the species' sheen/rim colours.
- Finals budget test (2026-10-30): Salamagnus re-baked at 25k tris looked the same as 15k, even zoomed on the face. Triangles aren't the limit; the paint is (6 views, already 768 px for the r768 finals, 2048 texture). Keep 15k. Next lever: more paint views on Kaggle.
- Thermarch single-side paint (2026-10-31): tools/kaggle blender_face_mirror run on the whole mesh (center body, radius 1.2, plane x=0, normal [-1,0,0], reach 0.1) copies the clean -X side onto the blotchy +X side; then game_asset 15k. File: tools/kaggle/sym/thermarch_sym_game.glb.
- Zenithowl whole-body paint copy (2026-10-31) FAILED: unlike Thermarch, its shape isn't mirror-symmetric (wings, armour), so copied texels land wrong and speckle the body, even at reach 0.025. Keep the original zenithowl_v2 paint; fix its tail/face with a separate pass instead.
- Zaratusk (2026-10-31): tools/blender/tail_curl.py curls the stick tail (170 deg, thicker) and writes bone points; forge_bind BIND_TAIL_PTS puts the 2 tail bones on the curl; BIND_NO_PCA stops a crouching biped's sideways feet from turning it 90 deg. Zaratusk bound with BIND_GROUND_LEGS=1 BIND_PROXY=1.
- Thermarch from Arnav's Meshy file (2026-10-31): tools/kaggle/meshy/fbx_to_glb.py -> game_asset 15k (head sphere [-0.08,-0.05,0.72] r 0.2) -> forge_bind with BIND_NO_PCA=1 BIND_PROXY=1 (dragon skeleton) -> public/models/forged/thermarch.glb. This is the quality bar for all creatures. The previous mesh-forge Thermarch stays in git history.
- Zenithowl seed-3 copy tests (2026-10-31): whole-body and tail-only paint copy speckle; shape+paint copy of the tail (tools/kaggle/region_sym.py, x=0 plane) smooths the right tail shape but the ragged icy edge on the tail's lower rim stays, because the rim is jagged on BOTH sides. Not adopted.
- Zenithowl (2026-10-31): seed 3 (dl_texpass/runs/zenithowl_v2_p3), Arnav's good side = +X (the left-view side); region_sym.py mesh.glb out.glb 0 0 0 1.5 +1 mirrors shape+paint over the whole body, then game_asset 15k -> tools/kaggle/sym/zenithowl_sym_game.glb. Both sides match; small blue flecks remain on the tail rim.
- Zenithowl (2026-10-31): version B (copy the head-right side onto head-left, region_sym.py ... -1) of seed 3, rigged with BIND_NO_PCA=1 BIND_GROUND_LEGS=1 BIND_PROXY=1, in game as public/models/forged/zenithowl.glb.
