# mesh-forge

Turns **one picture (or a text prompt)** into a **game-ready, rigged 3D creature**, using free open-source models that run on
your own machine. It is the pipeline that built the creatures in Wildbond (the folder above this one), in the spirit of
Meshy and Tripo but with no subscription.

```
 picture / prompt
       |
       v
 1. PREPARE   cut the creature out of its background        -> prepared.png
       |
       v
 2. SHAPE     build the 3D shape (Hunyuan3D)                -> mesh.glb
       |
       v
 3. TEXTURE   paint colour + roughness + metal maps         -> mesh.glb (textured)
       |
       v
 4. FACE      repaint the head alone, at 5x the detail      -> mesh.glb (sharper face)
       |
       v
 5. GAME      shrink to ~15,000 triangles, bake the maps    -> game.glb
       |
       v
 6. RIG       add a skeleton and skin weights               -> game_rigged.glb
```

Each stage can be rerun on its own (`forge.py redo <run> --from texture|face|game|rig`), and a finished run can be edited
(recoloured, rescaled, re-clipped, re-textured) without starting over.

## How it works, stage by stage

| # | Stage | What happens | Model / tool | Code |
|---|---|---|---|---|
| 0 | Text to picture (only for `text` jobs) | The prompt becomes one picture in a single step. | SDXL-Turbo | `meshforge/core.py: text_to_image` |
| 1 | Prepare | The creature is cut out of the background and centred on a plain background. A cut-out picture with transparency is used as it is. | BiRefNet through rembg (GPU version in `_birefnet_gpu`) | `core.cut_out` |
| 2 | Shape | By default **multi-view**: Era3D invents 6 side views so wings and tails stay attached, then Hunyuan3D-2mv builds the shape from them. `--no-multiview` uses the single picture with Hunyuan3D 2.1 instead (about 7 min faster). The mesh is cut down to `--faces` (default 100,000). | Era3D, Hunyuan3D-2mv / 2.1 | `core.image_to_mesh_hunyuan`, `bench/era3d_views.py` |
| 3 | Texture (`--texture`) | The picture is "de-lit", the mesh is rendered from several cameras, a diffusion model paints every view so they agree, and the views are baked onto the mesh's UV map. Output: colour, roughness and metallic maps. Roughness is lifted so creatures look matte, not plastic. `--paint 2.0` is the older, colour-only model. | Hunyuan3D-Paint 2.1 | `meshforge/paint21.py`, `core.texture_mesh_pbr` |
| 4 | Face detail (on by default with Paint 2.1) | Paint 2.1 gives the head only about 60-100 pixels per view, so faces come out soft. This pass finds the head, repaints it alone with the cropped, enlarged picture as the reference (about 5x the texels), and blends it back in at the neck. | P3-SAM head finder, Paint 2.1, Blender | `meshforge/face_detail.py`, `blender_face_merge.py` |
| 5 | Game version (`--game [TRIS]`) | Blender, headless: rebuild the surface, cut it to the target triangle count (default 15,000), unwrap new UVs, and **bake** the high-detail colour and normals onto the small mesh. `--quads` makes an all-quad low-poly instead. | Blender | `meshforge/blender_game.py`, `core.game_asset` |
| 6 | Rig (`--rig`) | An AI auto-rigger places a skeleton and skin weights and writes ready-made clips (idle, wing flap, tail sway). | Puppeteer | `meshforge/rig_puppeteer.py`, `blender_rig.py` |

Only one model is on the GPU at a time, and each heavy step runs in its own process, so memory is freed between stages.

### What you get in a run folder

| File | Stage | What it is |
|---|---|---|
| `input.png`, `prepared.png` | 0-1 | the picture you gave, and the cut-out used for everything else |
| `mesh.glb` | 2-4 | the full-detail model (about 100,000 faces, textured) |
| `preview.png` | any | a quick three-angle picture of the result |
| `face/head.json` | 4 | where the head is (sphere centre and radius), used by later steps |
| `game.glb` (+ colour, normal, ORM maps) | 5 | the small game model with baked textures |
| `game_rigged.glb` | 6 | the game model with skeleton, weights and clips |
| `status.json`, `forge.log` | all | live progress for tools and agents |

### Editing a finished run (`forge.py edit`)

Nothing is regenerated unless you ask. You can recolour (hue, saturation, brightness), set the height or origin, scale
body parts by bone name, stretch a bone chain, add clips (walk, attack, roar, idle, wing flap, tail sway), or retexture
from another picture or a text prompt (about 5-6 min). Each edit goes in `<run>/edits/<name>/`.

## Quick start

```powershell
# one picture -> shape, textures, face detail, 15k game model, rig
.venv\Scripts\python.exe forge.py image examples\poly_fox.png --texture --game --rig

# one prompt -> the same
.venv\Scripts\python.exe forge.py text "a red wooden treasure chest" --seed 3 --texture --game

# rerun only later stages of an existing run
.venv\Scripts\python.exe forge.py redo outputs\<run> --from game --rig
```

Progress goes to stderr. The last stdout line is JSON, so scripts and AI agents can read the result:

```json
{"ok": true, "glb": "...mesh.glb", "preview": "...preview.png", "vertices": 42076, "faces": 84156, "seconds": 23.6}
```

Setup, every flag and the weight downloads are in **[docs/SETUP.md](docs/SETUP.md)**.

### Commands and main options

| Command | What it does |
|---|---|
| `image <path>` | picture to 3D |
| `text "<prompt>"` | prompt to picture to 3D |
| `redo <run> --from texture\|face\|game\|rig` | rerun later stages in place |
| `edit <run>` | recolour, rescale, re-clip or retexture a finished run |

| Option | Meaning |
|---|---|
| `--engine hunyuan\|triposr` | Hunyuan3D (best, minutes) or TripoSR (fast, rough, about 20 s) |
| `--shape 2.1\|2.0` | Hunyuan shape model version |
| `--multiview` / `--no-multiview` | Era3D side views on (default) or single picture |
| `--faces N` | face budget of the full-detail mesh (default 100,000) |
| `--texture`, `--paint 2.1\|2.0` | paint the maps, and with which model |
| `--face-detail` / `--no-face-detail` | the head repaint (default on, about 4 min) |
| `--game [TRIS]`, `--quads` | small game model, optionally all-quad |
| `--rig` | skeleton and skin weights (needs `--game`) |
| `--out`, `--run-dir`, `--no-preview` | where to write, and skip the preview image |

### Tuning the paint step with environment variables

Used by the Kaggle runs (see below). Set before starting `forge.py`:

| Variable | Effect |
|---|---|
| `MESHFORGE_PAINT_VIEWS` | number of paint cameras (6 default, 9 adds views that reach under the body) |
| `MESHFORGE_PAINT_RES` | paint resolution per view (768 is sharper but needs a 16 GB GPU) |
| `MESHFORGE_PAINT_SEED` | seed for the paint, so you can try several looks of the same shape |
| `MESHFORGE_MAX_FACES` | keep more faces through the paint step (shape step default is 100,000) |
| `MESHFORGE` | the folder the scripts should treat as mesh-forge |

## Use from an AI agent

`mcp_server.py` is an MCP server, so a Claude session can start jobs, watch `status.json` and fetch results without
loading any model itself. Each job is a separate `forge.py` process, so a job keeps running if the session ends. Details
in **[docs/agent.md](docs/agent.md)**.

## Running on Kaggle

Wildbond's `tools/kaggle/` runs this same pipeline on Kaggle's free GPUs (`forge_creature.py` is the entry point). It adds
per-creature settings: several paint seeds, more paint views, a head position hint, and fixes such as mirroring one
side's paint onto the other.

## Hardware

Built for a single 8 GB NVIDIA GPU (tested on an RTX 5060 laptop). Rough local times: shape 3-5 min, texture +3 min,
face detail +4 min, game version under 1 min, rig +1.6 min. Heavy or repeated jobs are better on Kaggle's 16 GB cards.

## Licences

The code in this folder is a snapshot of a personal project; check each model before shipping a game with its output.

- **TripoSR** (vendored in `tsr/`): MIT.
- **SDXL-Turbo**: Stability AI Community License.
- **Hunyuan3D 2.x** (shape and paint): Tencent's community licence. Commercial use is allowed and Tencent claims no rights
  in the outputs, but it **does not cover the EU, UK and South Korea**, and outputs may not be used to train other AI models.
- **Era3D, BiRefNet, Puppeteer, Blender**: see their own repositories.

## Roadmap

See [PLAN.md](PLAN.md).
