# Creature & character design plan (2026-09-25)

Goal: move Wildbond's creatures and characters from "procedural clay toys" toward the read of
Palworld and Aniimo, on this laptop (RTX 3050, 4 GB VRAM), in the browser, free-first, with one
developer and Claude. Written from the current lineup/close-up screenshots (`c1-lineup`, `p5-*`,
`p3-face`) and research on how those games get their look.

## 1. Where we are (honest diagnosis)

| Area | Today | Why it reads cheap |
|---|---|---|
| Bodies | SDF-blended ellipsoids/tubes (sculpt.js), straight tube legs | No joints, paws, muzzle or cheek volume; torsos are sausages; heads ~20% of body length |
| Eyes | Three stacked ellipsoids (white, black, highlight dot) | Dot eyes = plush toy. No iris, no shape language (round/almond/sharp), tiny at gameplay distance |
| Surface | Vertex colour + one noise pattern (scales/fur/spots/stripes) | Fur exists only in shading; the silhouette is smooth, so nothing reads as fluffy |
| Colour | Mostly one hue per species (Duskmaw all purple, Galefang all blue) | No value structure: no light muzzle/belly/paws, no markings, weak accents |
| Apprentice | Decent chibi base | Face is pasted-on features, hair is a helmet, jacket is a box, no cloth motion |
| Motion | Clips + springs + squash (good) | Fine; improves automatically when bodies have joints |

## 2. What makes Palworld and Aniimo read premium

- **Pipeline, not tricks.** Pocketpair draws hundreds of 2D concepts, ranks them internally, and
  only the strongest go to 3D. Many die there because they "do not translate from 2D to 3D".
  Every Pal is artist-modelled, textured and rigged by hand
  ([GamesRadar](https://www.gamesradar.com/games/survival/palworld-devs-have-a-graveyard-containing-hundreds-of-scrapped-pals-but-there-was-one-design-everyone-at-pocketpair-knew-would-be-a-hit/),
  [Automaton interview](https://automaton-media.com/en/interviews/20240123-25950/)).
- **Aniimo's signature is fur.** In UE5, over 200 creatures have distinct guard hairs, a dense
  undercoat, sleek strands on the head and split feathers
  ([RPG Site](https://www.rpgsite.net/preview/20071-aniimos-art-style-tamer-monster-twining-may-help-it-stand-out-in-creature-collector-genre-if-monetization-doesnt-get-in-wa),
  [Gamemeca](https://www.gamemeca.com/en/view.php?gid=1780623)). The fluff is *in the
  silhouette* (tufts, ruffs, tail brushes) and *in the shading* (soft sheen, fuzzy edges).
- **Shared design rules both follow:**
  - big heads (base forms close to 1:1 head:body);
  - eyes that carry the emotion (iris, highlights, lid shape);
  - value-structured colour (a base colour, a lighter muzzle/belly, darker markings, one accent);
  - one exaggerated signature feature per creature;
  - shape language by temperament (round = friendly, triangles = aggressive)
  ([80 Level](https://medium.com/@EightyLevel/character-design-shape-language-and-readability-6ee4bb6f98a6)).

We cannot match a studio's hand-authoring. We can copy the techniques that give most of the read:
**eyes, silhouette fur, colour blocking, anatomy with joints, and authored meshes for heroes.**

## 3. Routes considered

| Route | Verdict | Why |
|---|---|---|
| A. Procedural v4, in code | **Yes, the foundation** | Covers all 18 species plus variants, no assets, runtime-cheap, and the plumbing exists. Its ceiling is good indie stylised, and eyes, fur and colour are most of the gap |
| B. Blender-authored heroes, driven by Claude through the Blender MCP | **Yes, for about 10 hero models** | Free. Gives real UVs, baked textures, subdivision and retopology. Blender is not installed yet (free; install needs your OK). Arnav can hand-sculpt on top if he likes |
| C. AI image-to-3D run locally | **Not on this laptop** | TRELLIS.2 needs 8 GB+ (a GGUF build floors at about 6 GB) ([guide](https://dailytopai.com/article/how-to-run-trellis-2-3d-ai-locally-on-just-6gb-vram-with-gguf-44.html)). Hunyuan3D-2mini needs about 5 GB for shape only ([repo](https://github.com/Tencent-Hunyuan/Hunyuan3D-2)). A 4 GB card is below both |
| C2. AI 3D on free web demos (Hugging Face Spaces, Tripo/Meshy free credits) | **Reference only, optional** | Messy topology, lighting baked in, a roster that won't match stylistically, and licence terms to check per tool. Useful as a blockout reference, not as shipped assets |
| D. Auto-rigging with UniRig (open source, SIGGRAPH 2025) | **Maybe, for B** | Rigs arbitrary meshes including quadrupeds ([repo](https://github.com/VAST-AI-Research/UniRig)), but GPU needs likely exceed 4 GB. Our own skeleton specs plus Blender auto-weights do the same job for models we build |
| E. Download/buy creature models | **No** | Not original, won't match each other, and licence risk |

**Recommendation.** Do A first: it lifts all 18 creatures and the villagers at once. Then pilot B
on one hero (Zephling). Extend B to the rest only if the pilot is clearly better than A's result.

## 4. The plan

Each step has a *done when* test, like the other plans. Every step must keep:
- `newPrograms` at 0 after boot (one shared material per role);
- explore frame time within +1 ms, battle within +2 ms.

The screenshot set for every step:
- battle cut-in at 1.2 m;
- three-quarter view at 4 m;
- gameplay view at 12 m;
- the lineup;
- a black-silhouette lineup.

### CD1 Art bible (1 session)
- `data/artbible.json`: the design rules as data.
  - **Head:body ratio:** 1:1.1 for base forms, 1:1.5 for stage 2.
  - **Eye size:** at least 28% of head width for base forms, 20% for evolved.
  - **Three-value palette** per species: base, light (muzzle/belly/paws), dark (markings), plus one accent.
  - **Shape language per type:**
    - fire: teardrop and flame points;
    - water: fins and rounded masses;
    - grass: layered leaves;
    - wind: sweeping crescents;
    - earth: wedges and slabs;
    - void: hooks and tatters;
    - origin: halos and rings.
- A design card per species: three silhouette keywords, markings, and the one signature feature.
- **Done when:** every card is filled, and each species' current palette is rewritten into three values.

### CD2 Eyes & faces v2 (1 session): the biggest single lever
- Replace the ellipsoid eyes with one shared **eye material** drawn in TSL on a flattened eye
  mesh:
  - an iris with a radial gradient and a limbal ring;
  - a pupil that dilates in the dark;
  - two highlights fixed in view space so they always catch light;
  - an eye-shape mask per species (round, almond or sharp);
  - an upper lid as a mask, so a blink is a uniform, not a mesh.
- Look-at slides the iris in UV instead of rotating geometry.
- Brows as shaped strokes. The mouth as a decal with closed, open and teeth variants; blush for happy.
- The same system goes on the apprentice and the villagers.
- **Done when:** the battle cut-in reads the expression (idle, angry, hurt, happy) without the text,
  and eyes are at least 28% of head width on the base forms.

### CD3 Colour & markings (1 session)
- Designed markings as signed-distance masks in bind space, beside today's noise patterns:
  - a face mask;
  - sock paws;
  - a belly patch;
  - a tail tip;
  - a spine stripe;
  - eyebrow spots.
- The three-value palettes from CD1.
- Accent glow only on the signature part.
- Value contrast is checked in greyscale screenshots.
- **Done when:** in the greyscale lineup every creature shows at least three distinct values, and no
  two same-type creatures share a palette.

### CD4 Fur v2 (2 sessions): the Aniimo lever
1. **Silhouette tufts.** Clump "locks" (curved, tapered card-cones) grown along a per-species fur
   density map: cheeks, chest ruff, elbows, tail brush, head crest. Aligned to normals, skinned,
   and swaying with the existing springs.
2. **Shell fur.** 6–8 shells on the body, only at LOD0 (within 12 m, and in battle). Strands are TSL
   hash noise with a length map. Shells lag behind motion so the fur moves.
3. **Fluffy shading.** Wrap diffuse, sheen, and a noise-broken "fuzz" rim on the silhouette.
- Budget: shells times a 6k-triangle body is about 48k triangles, for at most 3 creatures at once.
- **Done when:** in the 4 m three-quarter shot, Zephling, Galefang, Tuskit and Bramblehog read as
  furry *from their outline*, and the battle stays within +2 ms.

### CD5 Anatomy v4 (2 sessions)
- Quadruped plan:
  - a bean torso with chest and hip masses;
  - digitigrade legs with knee and hock bends;
  - paws with toes and toe beans;
  - muzzle and cheek-fluff volumes;
  - ears with an inner shape;
  - a tail with a real root volume.
- The same treatment for the serpent, low-body, moth, puff and mushroom plans.
- Head-first proportions from the art bible.
- The sculpt grid gets finer on the head: 64³ locally, 48³ for the body.
- **Done when:** the black-silhouette lineup is nameable. A fresh viewer names the type of 10 of 12
  creatures (the old Phase C test, not yet passed), and close-ups show no lumpy joins.

### CD6 Hero pipeline pilot in Blender (2 sessions, needs Blender installed)
- Install Blender 4.x (free) and the MCP add-on.
- Claude drives bpy:
  1. a metaball/skin-modifier blockout from the same species data;
  2. voxel remesh;
  3. scripted sculpt passes (inflate, crease, smooth);
  4. Quadriflow retopology to 6–8k triangles;
  5. smart UV;
  6. bake colour, markings, AO and curvature into a 1k texture;
  7. an armature from **our own skeleton specs** (so `Animator`, clips and faces keep working);
  8. automatic weights;
  9. export a meshopt-compressed `.glb`.
- In game, `takeCreature` loads the `.glb` for heroes and stays procedural for everyone else.
- Pilot: Zephling. **Decision gate:** put the pilot next to the CD2–CD5 procedural Zephling in all
  five shots. Extend to the other 9 heroes (Cinderlet, Tuskit, their six stage-2 forms, Vaelgrim) only
  if Arnav picks the pilot.

### CD7 Concept art assist (optional; needs your OK for any non-local tool)
- 2D concept sheets per species (front, side, three-quarter) as references for CD5/CD6.
  - Free and local: SD1.5 with low-VRAM flags fits in 4 GB.
  - Or your own free image tools.
- Image-to-3D web demos only as blockout references. Their output is never shipped.

### CD8 Apprentice & villagers v3 (1–2 sessions)
- The CD2 eye and face system.
- Hair as sculpted clumps with strand shading and card strands at the fringe.
- A jacket with collar and hood volumes, seams and a hem.
- Spring secondary motion on the coat tails, scarf and bag strap.
- The villagers inherit all of it through the existing palette overrides.
- **Done when:** the `p3-face` close-up shows an iris, lid shapes and hair strands, and the coat moves
  when running.

### CD9 Motion polish (1 session, after CD5)
- Gait cycles with overlapping action (the head leads, the tail follows).
- Ear and tail spring chains get more bones.
- Idle variations: sniff, scratch, stretch.
- Happy hops after a level-up.

## 5. Order and why

**CD1 → CD2 → CD3 → CD4 → CD5 → CD6 pilot → CD8 → CD9.**

Eyes and colour are the cheapest way to change how every creature reads, and they need no new
geometry. Fur is the step that makes the game read like Aniimo. Anatomy matters most in
close-ups. The Blender pilot comes last, so it is compared against the best procedural version
rather than today's.

Total: about 10–12 sessions.

## 6. Decisions Arnav owns
1. Installing Blender (free, around 350 MB) for CD6.
2. Any cloud or AI tool in CD7, even free tiers (licence and privacy).
3. The CD6 decision gate: authored heroes, or all-procedural.
