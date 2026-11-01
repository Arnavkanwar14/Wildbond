# Using mesh-forge from an AI agent

mesh-forge turns an image (or a text prompt) into a game-ready 3D creature on this machine (free, local, RTX 5060
8 GB). Two ways to drive it: the **MCP server** (preferred for Claude sessions) or the **CLI**. Both share the same
run folders, the live `status.json`, and a one-job-at-a-time lock.

## MCP server (preferred)

Registered in the project `.mcp.json` as `mesh-forge`. To use it from a session started in another folder:

    claude mcp add mesh-forge -s user -- "C:\Users\Arnav\Projects\mesh-forge\.venv\Scripts\python.exe" "C:\Users\Arnav\Projects\mesh-forge\mcp_server.py"

| Tool | What it does | Returns |
|---|---|---|
| `generate(image_path | prompt, texture=True, game_tris=15000, rig=True, multiview=True, seed=0, engine="hunyuan", face_detail=True)` |\| prompt, texture=True, game_tris=15000, rig=True, multiview=True, seed=0, engine="hunyuan")` | starts a job, returns at once | `{ok, run, pid}` or `{ok: false, error: "busy", busy_with}` |
| `status(run)` | progress | `{state, stage, stage_index, stages_total, elapsed_s, log_tail, error?}` |
| `result(run)` | the finished result | JSON (file paths, counts, seconds) + `preview.png` as an image |
| `redo(run, from_stage, game_tris=None, rig=True)` | reruns only later stages, in place | like generate |
| `list_runs(limit=10)` | recent runs, newest first | `[{run, state, stage, elapsed_s, error}]` |
| `cancel(run)` | kills the job and frees the lock | `{ok, state: "cancelled"}` |

`run` is the full path or just the folder name under `outputs/`.

Typical flow:
1. `generate(image_path="C:/path/creature.png")` → note `run`.
2. Wait, then `status(run)` every 1-2 min (a full job takes ~16 min, ~11 with face_detail=False; don't poll faster than every 30 s).
3. `state == "done"` → `result(run)`; look at the preview; hand over `rigged_glb` / `game_glb`.
4. Not happy with the rig or low-poly? `redo(run, "rig")` (~1.6 min) or `redo(run, "game", game_tris=8000)`.
   A run made before 2026-10-27 has a soft face and a too-dark game.glb: `redo(run, "face")` fixes both (~8 min).

States: `starting` → `running` → `done` | `error` | `cancelled`. `crashed` means the process died without
writing a result (status reports it when the pid is gone). `error: "busy"` means another job holds the lock:
wait for it (or ask the user before cancelling it). One job at a time is a hard rule: 16 GB RAM, 8 GB VRAM.

Jobs run detached (launched through WMI, outside the client's process tree), so they keep going if the session
ends; reconnect and call `status`. Each job's full log is `<run>/forge.log`.

## Editing a finished model (no regeneration) — tested 2026-10-27 on Seymour (PLAN.md Stage E)

MCP: `edit(run, name=None, hue=0, saturation=1, value=1, height=None, origin=None, part=None, stretch=None,
clips=None, retexture_image=None, retexture_prompt=None, seed=0)`. CLI: `forge.py edit <run> [flags]`.
The result goes to `<run>/edits/<name>/` (same layout as a run; the original is never changed), so pass that
folder as `run` to edit again. Poll it with `status` / `result` like any job.

| Edit | MCP args / CLI flags | Affects | Time |
|---|---|---|---|
| Recolour | `hue=140, saturation=1.2, value=0.9` / `--hue --sat --val` | colour textures of all 3 GLBs | seconds |
| Rescale / origin | `height=1.8, origin="feet"` / `--height --origin feet\|center` | all 3 GLBs (they already face glTF +Z) | seconds |
| Bigger/smaller part | `part={"wing": 1.4}` / `--part wing=1.4` | game_rigged.glb only | ~10 s |
| Longer/shorter part | `stretch={"tail": 1.5}` / `--stretch tail=1.5` | game_rigged.glb only | ~10 s |
| New animations | `clips=["walk", "attack", "roar"]` / `--clips walk attack roar` | game_rigged.glb only (old clips kept) | ~10 s |
| New look, same shape | `retexture_image="new.png"` or `retexture_prompt="red scales"` | new mesh/game/rigged GLBs (re-rigged) | ~5-6 min |

Part names: `wing`, `tail`, `leg`, `arm`, `ear`, `finger`, `toe`, `neck` (scales the head with it), `head`, `spine`, or one side
such as `wing.L`. Several edits can go in one call; order: retexture, parts, recolour, clips, rescale.

## Stages and times (fox, 2026-10-27)

| Stage | What | Time |
|---|---|---|
| `image` | text prompt → image (SDXL-Turbo), text jobs only | ~0.3 min |
| `cut_out` | background removal (BiRefNet, CPU) | ~0.3 min |
| `views` | Era3D side/back views (`multiview`) | ~2.2 min |
| `shape` | Hunyuan3D-2mv (or 2.1 single image) | ~3.7 min |
| `texture` | Hunyuan3D-Paint 2.1 PBR | ~3.0 min |
| `face` | face detail: P3-SAM finds the head (~1 min), Paint 2.1 repaints it alone from the image cropped to the head (x4 upscaled), Blender blends it in (`face_detail=False` / `--no-face-detail` skips) | ~4 min |
| `game` | Blender low-poly + baked maps | ~0.3 min |
| `rig` | Puppeteer skeleton + skin, named bones, 3 clips | ~1.6 min |
| `preview` | 3-angle preview PNG | ~0.2 min |

`engine="triposr"` gives a rough untextured mesh in ~20 s: use it only for quick tests of the plumbing.

## Outputs (in the run folder)

- `mesh.glb`: high-poly (100k faces), PBR textured (with the face pass; `mesh_noface.glb` is the texture before it).
- `face/`: face-pass work files; `face/head.json` is the head sphere (reused by `redo --from face`).
- `game.glb`: low-poly (default 15k tris) with baked colour/normal/ORM maps.
- `game_rigged.glb`: game.glb + armature. Bones are named `hips`, `spine.NN`, `neck`, `head`, `leg.L.NN`,
  `arm.R.NN`, `wing.L.NN`, `tail.NN`... (Blender's `.L`/`.R` convention). Animations: `idle`, `wing_flap`,
  `tail_sway` (glTF clips; three.js `AnimationMixer`, Blender NLA tracks).
- `preview.png`, `input.png`, `prepared.png` (cut-out), `view_*.png` (multiview), `status.json`, `forge.log`.

## CLI

    .venv/Scripts/python.exe forge.py image <png> --texture --game --rig [--run-dir DIR] [--no-multiview]
    .venv/Scripts/python.exe forge.py text "<prompt>" --seed 3 --texture --game --rig
    .venv/Scripts/python.exe forge.py redo <run> --from texture|face|game|rig [--game TRIS] [--rig] [--no-face-detail]

The last stdout line is JSON: `{"ok": true, "run", "glb", "game_glb", "rigged_glb", "joints", "clips", "preview",
"vertices", "faces", "seconds"}` or `{"ok": false, "error"}` with exit code 1 (`"error": "busy"` when another job
runs). Progress lines go to stderr; `<run>/status.json` has the same shape as the MCP `status` tool. Set
`HF_HUB_OFFLINE=1` (weights are local; the MCP server does this for you). A CLI run blocks for the whole job:
run it in the background.

## Checks

- `python tests/mcp_smoke.py`: all MCP tools, busy, cancel, and a job surviving the session (~1.5 min, TripoSR).
- `python bench/benchmark.py <out> --images compare/test_creature.png`: full pipeline timing + per-stage memory.
- `blender -b -P bench/clipview.py -- game_rigged.glb <prefix>`: renders each animation clip at 3 phases.
