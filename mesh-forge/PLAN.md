# mesh-forge plan

## Handoff (paste this first in a new session)
mesh-forge is a free, local image/text -> 3D tool for game-ready creature assets (Arnav, RTX 5060 8 GB VRAM,
16 GB RAM, Windows). One command, `forge.py image <png> --texture --game --rig`, runs cut-out (BiRefNet) ->
Era3D side/back views -> Hunyuan3D-2mv shape -> Paint 2.1 PBR texture -> Blender low-poly bake (game.glb) ->
Puppeteer rig with named bones and 3 clips (game_rigged.glb). The fox takes 10.9 min; peak RAM commit is 86%.
The consumer is **another Claude session, not a person**: Arnav won't open a UI. So the interface is
(1) a stable CLI + JSON contract and (2) an MCP server, both resting on a run folder with a live `status.json`.
Current work is the "Plan v2" stages below, in order. Check each stage's boxes and the CLAUDE.md decision lines
before starting. Rules: one heavy GPU/RAM job at a time; free tools only; commit each verified step.

## Plan v2 (2026-10-27): efficient, agent-usable, no quality loss

### Where we are
- Done: multiview default, loose-piece removal, `--rig` with named bones + idle/wing_flap/tail_sway clips,
  benchmark runner `bench/benchmark.py` (per-stage memory CSV), RAM fixes (99% -> 86% commit), BiRefNet cut-out.
- Fox stage times (benchmark, 2026-10-27, before BiRefNet): cut-out 0.4 min, Era3D views 2.2, 2mv shape 3.7,
  Paint 2.1 3.0, game bake 0.3, rig 1.6 (skeleton + skin), total 10.9 min.
- Rejected: Paint 2.1 at 768 px + 8 views: 25.7 GB commit with 0.3 GB RAM free (heavy paging), stopped
  2026-10-27. Only retry at 768 px with 6 views, and only after Stage C2 shows paint RAM headroom.
- Blocked on Arnav: pushing to GitHub (`gh` isn't installed / signed in as Arnavkanwar14).

### Approach (decided 2026-10-27, with reasons)
- **Chosen: MCP server that launches each job as its own `forge.py` process.** A job runs 10+ min, longer than
  an MCP tool call should block, so tools return at once and the agent polls `status`. Each job runs in its own
  process, and its exit frees all RAM/VRAM (in-process frees left GBs committed, see CLAUDE.md RAM line).
- Rejected: an MCP server that imports `core` and keeps models warm. 16 GB RAM can't hold them, and one crash
  (the GPU driver resets now and then) would kill the server.
- Rejected: CLI only. It stays as the base layer, but each agent would have to reinvent background runs,
  polling and locking. MCP gives typed, discoverable tools.
- Rejected: Gradio/web UI (old Stage 3). Nobody will open it. `status.json` + MCP is the interface; a UI can sit
  on the same files later if ever wanted.
- "No quality loss" means: the same input + seed gives renders that look the same in a side-by-side check, the
  mesh is still 1 piece, and game_tris/joints are in range. Every efficiency step must pass that gate (Stage C0).

### Stage A: agent contract - DONE 2026-10-27 (visible: a run folder whose status.json updates live)
A1. Live status file.
  - Goal: forge.py writes `<run>/status.json` at every stage: `{"state": "running|done|error", "stage",
    "stage_index", "stages_total", "started", "elapsed_s", "pid", "result"?, "error"?}`. Write to a temp file,
    then rename, so readers never see half a file.
  - Where: `forge.py` (a small `status()` helper called beside each `core.log` stage line).
  - Verify: `python forge.py image examples/chair.png --engine triposr` (about 20 s). While it runs, read
    status.json twice and see stage change; at the end state=done and result equals the stdout JSON.
  - Fence: don't change the stdout JSON keys or the stage order; no new dependencies.
A2. One-job lock shared by CLI and MCP.
  - Goal: forge.py takes `outputs/.forge.lock` (holding pid + run dir) at start. If a live pid holds it, exit 1
    with `{"ok": false, "error": "busy", "run": ...}`. A stale lock (dead pid) is taken over.
  - Where: `forge.py`.
  - Verify: start a triposr run, start a second one at once: the second prints busy within 2 s. Kill the
    first with Stop-Process, then a new run starts fine.
  - Fence: the lock is per machine, not per out folder (RAM is the shared resource).
A3. Resume from an existing run.
  - Goal: `forge.py redo <run_dir> --from texture|game|rig [same option flags]` reuses earlier outputs (mesh.glb,
    prepared.png, game.glb) and reruns only the later stages, in the same folder. Re-rigging then takes about
    1.6 min instead of 11, which is the biggest saving for agents iterating.
  - Where: `forge.py` (new subparser; reuse the existing stage code, don't copy it).
  - Verify: on `compare/bench/base/<run>`, `redo --from rig` finishes in under 3 min, and game_rigged.glb loads
    in Blender with 3 animations (scratchpad `clipview.py` is the check script; copy it to `bench/clipview.py`).
  - Fence: never regenerate mesh.glb in redo; error out if a needed input file is missing.
A4. Contract doc.
  - Goal: `docs/agent.md` documents the commands, flags, stdout JSON keys, status.json, exit codes, the
    busy/lock rule, expected times and how to view results (preview.png, renders).
  - Verify: a fresh session given only docs/agent.md can run a triposr job and find its preview (spot check).
  - Fence: a doc only; no code.

### Stage B: MCP server - DONE 2026-10-27 (B3 full Hunyuan job via MCP pending) (visible: Claude calls generate_creature and gets a preview image)
B1. Server.
  - Goal: `mcp_server.py` using the official `mcp` Python SDK (FastMCP, stdio; `pip install mcp`, now 2.3.0, MIT).
    It runs in the project .venv. Tools:
    `generate(image_path | prompt, texture=True, game_tris=15000, rig=True, multiview=True, seed=0)` -> {run, pid}
    (spawns forge.py detached: `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP`, stdout/stderr to `<run>/forge.log`);
    `status(run)` -> status.json plus the last 5 log lines; `result(run)` -> final JSON + preview.png as an image;
    `redo(run, from_stage, ...)`; `list_runs(limit=10)`; `cancel(run)` (kills the pid tree, sets state=cancelled).
  - Where: new `mcp_server.py`; add `mcp` to requirements.txt; register in project `.mcp.json`. Also record
    the user-scope command in docs/agent.md: `claude mcp add mesh-forge -- <venv python> <path>\mcp_server.py`.
  - Verify: `tests/mcp_smoke.py` (an `mcp` stdio client) lists the tools, runs generate on a triposr job, polls
    status until done, and gets result with an image. Every tool call returns in under 2 s.
  - Fence: the server never imports torch or meshforge.core (it stays small and can't crash from GPU errors).
B2. Survives the session.
  - Goal: a job keeps running if the MCP server or the Claude session exits.
  - Verify: start generate, kill the server process, wait: status.json still reaches done.
B3. Tell other sessions.
  - Goal: add a CLAUDE.md line plus a docs/agent.md section "Using mesh-forge from another session".
  - Verify: in another Claude session, `/mcp` shows mesh-forge, and a fox job runs end to end through the tools.

### Stage C: efficiency, measured (visible: benchmark minutes drop, side-by-side renders match)
Status 2026-10-27 (fox, compare/bench/c2 vs base; bench/compare_runs.py):
- C0 DONE: bench/compare_runs.py (per-stage seconds from the timestamped log, renders stacked). benchmark.py also
  logs private memory of forge and of its children.
- C2 DONE: shape 221 s -> 132 s. Profile (bench/shape_profile.py): sampling ~90 s (3 s/step, compute-bound: moving
  the image encoder off the GPU changed nothing, bench/sample_speed.py), dense volume decode 105 s, clean-up 12 s.
  Hierarchical decoding = 9 s, same mesh (distance = resampling noise); it needed a one-line fix in Hunyuan's
  volume_decoders.py (README). FlashVDM 31 s but spills (8.5 GB); bigger chunks no faster.
- C1 onnxruntime-gpu TRIED and UNDONE (Arnav OK'd the download): 1.31 is built for CUDA 13 (torch ships 12.8, so it
  needs a second CUDA install: fenced). 1.23.2 (CUDA 12) runs on the 5060 but BiRefNet's ONNX deformable convs need
  > 6 GB at 1024 px fp32: capped it fails, uncapped it spills to 8.5 GB and takes 27-55 s/image (CPU: 11). CPU
  onnxruntime 1.31.0 restored, pip check clean. Cut-outs still cost ~72 s/job (session loads twice, 13 s each, plus
  11-14 s per image). Option left: BiRefNet in torch fp16 (ZhengPeng7/BiRefNet, ~900 MB weights: ask first).
- C3 MEASURED, no cheap fix: Paint holds 7.05 GB of fp16 weights but 18-21 GB private; the rest is not tensors
  (WDDM charges GPU memory to process commit, CUDA context). forge itself holds 4.4 GB while waiting. Peak commit
  89-91% is mostly the rest of the machine (idle 37% with Claude desktop + browser). 768 px paint stays off.
- C4: nothing over 15 s except the double cut-out load (goes away with C1).
- Found on the way: F2 head weighting gave 40k tris on the fox (big head): capped at half the budget.
C0. Quality gate.
  - Goal: `bench/compare_runs.py <base_dir> <new_dir>` builds one side-by-side PNG (mesh clay, game textured,
    rig) and a table (minutes, peak commit, pieces, tris, joints).
  - Verify: run it on two existing benchmark dirs; the PNG and table appear.
  - Fence: the benchmark is the fox only by default (Arnav: don't spend long on benchmarks). Add the dragon only
    before a change becomes the default.
C1. Cut-out on GPU.
  - Goal: the 4 BiRefNet cut-outs now take ~10 s each on CPU; target under 2 s each. Research first:
    (a) onnxruntime-gpu (CUDA 12, sm_120 support?) or (b) BiRefNet in torch (`ZhengPeng7/BiRefNet`, MIT) at fp16
    on GPU. Pick the one that installs cleanly; free the session before Era3D, as now.
  - Verify: same alpha as the CPU run (mean abs diff < 2/255 on the fox) and the timing printed.
  - Fence: if (a) touches torch's CUDA DLLs or needs a second CUDA install, stop and use (b).
C2. Profile 2mv shape (3.7 min; sampling is 3.5 s/step).
  - Goal: find out whether the time is sampling, volume decode or post-processing, and whether VRAM sits so
    close to 8 GB that Windows spills to shared memory (Task Manager "Shared GPU memory" > 0 is the sign).
    Try in order: lower `num_chunks` on decode, SDPA/flash attention check, CPU offload of the conditioner after
    encoding. Keep steps 30 / octree 380 (quality).
  - Verify: shape stage time in the benchmark; mesh clay render matches base in compare_runs.
  - Fence: don't change step count, octree resolution or seed.
C3. Paint memory headroom.
  - Goal: Paint 2.1 peaks at 86% commit in diffusion. Profile which models are still resident (UNet 3.9 GB,
    DINOv2-giant 2.3 GB) and see whether text encoder/VAE can be freed earlier. A target under 80% re-opens
    768 px x 6 views.
  - Verify: benchmark peak commit; texture renders match.
C4. Skip duplicate work.
  - Goal: the preview render and the benchmark renders each load Blender; reuse where possible. Puppeteer
    skeleton and skin are two processes: check whether one process can do both without a VRAM peak.
  - Verify: benchmark minutes; rig loads with 3 clips.
  - Fence: skip anything that saves under 15 s.

### Stage E: edit finished models without regenerating (Arnav 2026-10-27) - DONE, tested on Seymour 2026-10-27
One command, `forge.py edit <run> [ops] [--name N]` (MCP tool `edit`), writes `<run>/edits/<name>/` with the same
layout as a run (so an edit can be edited again) and never overwrites the original. Ops are applied in this order:
retexture -> part edits -> recolour -> new clips -> rescale/origin. The Blender ops run in one pass per file via
`meshforge/blender_edit.py` (JSON op list). The procedural clips live in `meshforge/blender_clips.py`, shared with
`blender_rig.py`, so the rig's 3 clips and the edit clips can't drift apart.
| Op | Flags | Files | How | Time |
|---|---|---|---|---|
| Recolour | `--hue DEG --sat X --val X` | mesh.glb, game.glb, game_rigged.glb | HSV shift of base-colour textures only (normal/ORM untouched), then `image.pack()` | seconds |
| Rescale / origin | `--height M`, `--origin feet\|center` | all | scale all root objects to height (Blender Z), move feet to Z=0 / centre to 0, apply transforms. Facing: already glTF +Z (creature faces Blender -Y), so no facing option | seconds |
| Part edits | `--part wing=1.3`, `--stretch tail=1.5` | game_rigged.glb only | pose-scale chain bones (part: uniform on the chain's first bone; stretch: (1,s,1) on every bone, inherit_scale NONE for chain bones' children), apply armature modifier to the mesh, `pose.armature_apply`, re-add the modifier | ~10 s |
| New clips | `--clips walk attack roar` | game_rigged.glb only | add NLA clips; existing clips kept (each imported action pushed to an NLA track named after it). Walk: legs swing about X, L/R opposite, diagonal pairs for 4 legs, knee bend, arms counter-swing, tail sway. Attack: rear back then lunge (spine/neck/head pitch), arms reach. Roar: head/neck pitch up, wings spread, tail raised. A clip with no matching bones is skipped | ~10 s |
| Retexture | `--retexture-image PNG` or `--retexture-prompt "..."` | new mesh.glb, game.glb, game_rigged.glb | image: cut-out -> Paint 2.1 on the run's mesh.glb. Prompt: SDXL-Turbo img2img from the run's prepared.png (strength 0.5, keeps the silhouette; plain text-to-image would not line up with the shape) -> Paint 2.1. Then game bake and re-rig (new low-poly topology, so old skin weights don't transfer) | ~5-6 min |
Decisions from the 2 critique loops: no facing option (already +Z); length vs size split into --stretch / --part;
prompt retexture via img2img not txt2img; retexture re-rigs instead of reusing weights; one Blender pass per file;
edits take the one-job lock like any job (Blender + Paint are heavy).
Results (run on Seymour, outputs/20261027-162247_seymour/edits): E-t1 recolour, E-t2 rescale, E-t4 clips, E-t6 rig
regression passed; E-t3 leg stretch clean, but part-scaling a broadly weighted chain can bulge cloth; E-t5 prompt
retexture (6.7 min) passed and exposed a game-bake bug: Paint 2.1 metallic map (~1 on a third of texels) was still
linked during the diffuse colour bake, so every game.glb came out ~2x too dark. Fixed in blender_game.py.
Original test plan:
E-t1 `edit --hue 140` -> 3 GLBs open, game.glb visibly green-tinted, clips still 3 (bench/clipview.py).
E-t2 `edit --height 1.8 --origin feet` -> bbox height 1.8 m, min Z 0.
E-t3 `edit --part wing=1.4 --stretch tail=1.5` -> clay render shows bigger wings and a longer tail, no tears.
E-t4 `edit --clips walk attack roar` -> clipview lists 6 clips; frames look sane.
E-t5 `edit --retexture-prompt "red scales, black wings"` -> new textured preview, rigged with 3 clips.
E-t6 rig regression: re-run `redo --from rig` on the fox -> same bone names and 3 clips as before the refactor.
Tripwires: glTF import may not bring the old clips back as NLA tracks (E-t4 shows only 3 clips) -> build the clip
list from bpy.data.actions; packed-image edits may export the original bytes (E-t1 shows no tint) -> save the edited
image to a PNG and reload it; armature_apply with non-uniform scale may shear children (E-t3 tears) -> stretch by
moving the child joints in edit mode and re-skinning instead.

### Stage F: face / fine detail like Meshy and Tripo (Arnav 2026-10-27) - F1 DONE (default on), F2b rejected
Why faces are soft now: Paint 2.1 paints 6 views at 512 px of the WHOLE creature, so the head gets ~60-100 px per
view; the 15k-tri game mesh spends no extra triangles on the face; and the shape's face relief is shallow
(octree 380). Meshy/Tripo most likely refine the face region separately. Measure on Seymour + ghoul face crops.
- F0 measure: `bench/facecrop.py <run>`: find_head (P3-SAM, already used by --quads) -> render the head close-up
  of mesh.glb and game.glb (front, 3/4) into `face_<run>.png`. Verify: PNG shows both faces. Fence: no pipeline change.
- F1 head texture pass (biggest win expected, ~3 min): cut the head submesh (find_head sphere + margin), crop the
  input image to the head and upscale it 2-4x, run Paint 2.1 on the head alone (same 512 px views, but the head
  now fills them: ~5x the texels), then blend those texels into the main texture with a soft mask at the neck.
  Verify: face crop sharper eyes/mouth in F0 PNG, no seam at the neck. Fence: rest of the body texture unchanged.
- F2 DONE 2026-10-27: head-weighted game mesh. Decimate's vertex group is an on/off shield (any weight keeps the
  whole head), so blender_game.py decimates evenly to 3x the target, then shields the head sphere and cuts the rest:
  ghoul head 764 -> 2171 tris of 15000, cleaner lip/teeth in clay, body -10%. On whenever face/head.json exists.
  Same head.json now ends the rig trunk (the hunched ghoul had its shoulder named head and its head "wing.R").
  Open: L/R names assume the creature faces -Y; a profile pose (ghoul faces -X) gets everything ".R".
  (Original idea: reuse the --quads head warp for decimation (head keeps ~3x the triangles) and give
  the head UV islands 2x area before the bake.)
- F2b cloth smoothing (Arnav 2026-10-27: Seymour's robes look messy): `meshforge/smooth.py`, Taubin smoothing of
  mesh.glb weighted to broad surfaces (normal close to its 4-ring average), head sphere and thin/sharp parts kept,
  UVs untouched, ~4 s. Then the game bake. Verify: `bench/face_test.py` clay renders show smoother robes, staff and
  spikes unchanged. Other causes of messy cloth (not fixed by this): invented back views, 6 views disagreeing on
  patterns, and (fixed 2026-10-27) the metallic map baking black.
- F3 shape detail (research first): octree 512 (RAM/VRAM check) or UltraShape 1.0 refine on the head region.
  Only if F1+F2 leave the face shape itself blobby. Tripwire: commit >90% or VRAM >7.8 GB -> drop it.
  octree 512 TESTED 2026-10-27, REJECTED (bench/octree_test.py, ghoul, same seed + views): head renders at 380/100k,
  512/100k and 512/200k are near-identical (detail is limited by the model's latent, not the extraction grid), while
  512 takes 372 s vs 227 s and peaks at 8.52 GB device VRAM = spill (tripwire). Next shape-detail option, if ever:
  UltraShape refine (needs a download, ask Arnav first).
- Flag: `--face-detail` (default on, `--no-face-detail`), MCP `face_detail=True`; old runs: `redo --from face`.
Results 2026-10-27 (bench/face_test.py, `<run>/face/compare.png`): F1 on the ghoul gave separate ivory teeth,
dark-red mouth instead of glossy orange, crisper skin folds; on Seymour a clean face with eyes and brows instead
of a muddy pink blur; no neck seam (mean-only tone match). Cost ~5.5 min (P3-SAM 2.5, paint 3, bake 0.3). F2b
REJECTED: Taubin smoothing at 15/60/200/600 passes left the robe lumps (they are large-scale shape error) and at
600 swelled the staff; smooth.py deleted. Speed-up ideas: head from the image instead of P3-SAM (-2.5 min); one
paint process for body + head conflicts with the paint RAM fix (models are freed after one call).

### Stage D: quality next (only after A-C; from the research table below)
- Paint 768 x 6 views (if C3 gives headroom), accept 1-4 user images for multiview, UltraShape/octree 512,
  QuadWild-BiMDF low-poly, SkinTokens rig, three.js delivery (KTX2/meshopt; Arnav deferred it).

### Risks and tripwires
- MCP tool calls time out on long work. Tripwire: any tool takes over 5 s in mcp_smoke.py. Fix: everything
  long goes through the detached job.
- Windows kills child jobs when the parent exits. Tripwire: B2 fails. Fix: start the job via
  `cmd /c start "" /b` or `subprocess.Popen` with `DETACHED_PROCESS` and no inherited handles.
- Two sessions launch jobs at once and page the machine. Tripwire: a second job runs while one is going. The A2
  lock lives in forge.py itself, so CLI and MCP both obey it.
- A speedup quietly degrades quality. Tripwire: compare_runs PNG differs visibly. Fix: revert that step only.
- GPU driver resets (nvlddmkm Xid / event 153, seen on many days, not caused by us). Tripwire: "CUDA error:
  unknown error". MCP status reports it; the agent may retry once; a driver update is Arnav's call.

## Key decisions (older; see CLAUDE.md for the full log)


- **VRAM:** SDXL-Turbo (fp16, ~7 GB) and TripoSR (~6 GB) don't fit on 8 GB at the same time.
  Run them in sequence: generate the image, delete the SDXL pipe, `torch.cuda.empty_cache()`,
  then run TripoSR. Load each model lazily and keep only one on the GPU.
- **Claude-friendly means a CLI first:** one entry point, `forge.py`, with subcommands, `--help`,
  and a final stdout line of JSON (`{"ok":true,"glb":...,"preview":...,"seconds":...}`).
  Exit code is non-zero on failure. Each run writes a preview PNG so Claude can look at the result.
  (2026-10-27: superseded. No Gradio UI; MCP server over the CLI, see Plan v2.)
- **Vendor `tsr/` into the repo** (MIT license) with the patch applied, then delete the clone.
  This keeps the fix in git with no separate patch file to maintain.
- **Licenses:** TripoSR is MIT. SDXL-Turbo uses the Stability AI Community License: free for
  personal use and for businesses under $1M a year in revenue.


# History and research (kept for reference)

## How REA (morluto/rea) fits (tested 2026-10-24, v6.7.0)

REA is a reverse-engineering toolkit, not a 3D generator. It can't produce meshes, and it can't
pull Meshy's or Tripo's models out of their sites, because those models run on their servers and are
never shipped to the browser. The 3D engine is Hunyuan3D-2 (+ TripoSR, SDXL-Turbo). REA does three jobs:
1. **Competitor UX research (Stage 2.5):** look at what Meshy and Tripo's public pages offer
   (inputs, settings, export formats), so our UI covers the features people expect.
2. **Testing our own app (Stage 3):** script and record a browser run of our Gradio UI, take
   screenshots, and compare them after each change to catch UI regressions.
3. **Checking our own web bundle (Stage 3):** inspect our app's pages and network traffic for leaked keys or broken requests.

It doesn't do model-file checks: `rea inspect` rejects safetensors (see Model check).
Hard rules: only public pages, never log in to Meshy/Tripo with REA, never capture or replay
their private API traffic, and never use their outputs as training data. That breaks their ToS and
can get accounts banned.
Setup is done: `rea setup --client claude_code` (user-level `~/.claude.json` plus the
`reverse-engineer-anything` skill), and project `.mcp.json` registers it too.
`rea doctor` checks health. Web commands need Chrome started with `--remote-debugging-port=9222`.

## Stages (each ends with something you can see working)

### Model check (run before adding or downloading any new model)
- Read the `.safetensors` header (the first 8 bytes give its length; the rest is JSON), using stdlib only.
  Sum params × dtype bytes per file to get the weight size.
- Rule: fp16 weights + ~1.5 GB overhead must be under 7.5 GB, or the model needs CPU offload.
- Check the model card's license before using it. Record model, size and license in CLAUDE.md.
- REA was tried for this and failed: v6.7.0 rejected a real safetensors file as "unsupported binary format".

### Stage 1: Clean repo + git
1. Copy `TripoSR/tsr` into `mesh-forge/tsr`, then delete `TripoSR/` (keep `examples/*.png` in `examples/`).
2. Put pipeline code in `meshforge/core.py` with these functions:
   `load_tsr()`, `image_to_mesh(img, out_glb, resolution=256)`,
   `text_to_image(prompt, seed)`, `render_preview(glb, png)` (moved from render.py).
3. Add `.gitignore` (`.venv/`, `outputs/`, `*.glb`, `__pycache__/`), README.md and LICENSE (MIT).
4. Initialize git, create `Arnavkanwar14/mesh-forge` with `gh`, and push.
   Check gh first: `gh auth switch -u Arnavkanwar14`, then switch back.
- Verify: `python forge.py image examples/chair.png` still produces a correct preview.

### Stage 2: Claude-friendly CLI (`forge.py`)
- `forge.py image <path> [--out DIR] [--res 256]`
- `forge.py text "<prompt>" [--seed N] [--out DIR]` runs SDXL-Turbo (1 step, 512px), then the
  image path. It also saves the intermediate image.
- Outputs go to `outputs/<timestamp>_<slug>/` as `input.png`, `mesh.glb` and `preview.png`.
- Last stdout line is JSON. Errors print a JSON line with `"ok": false` and exit 1.
- Verify: `forge.py text "a red wooden treasure chest"`. Claude opens preview.png and it looks like a chest.
  Watch peak VRAM in `nvidia-smi` (stays under 8 GB).

### Stage Q: Quality parity with Meshy/Tripo (priority, before the UI)
Benchmark: `blender -b -P bench/blender_review.py -- <file.glb> outputs/bench` renders 4 textured views plus
4 grey clay views (pure geometry) with fixed lights, camera and Standard colour, and prints JSON mesh stats.
Benchmark subjects: our own SDXL-Turbo images `compare/test_dragon.png` (intricate) and `compare/test_creature.png`
(cartoon winged fox), made with `bench/make_test_images.py`. Original images, so no IP issues.
Meshy 7.1 references (same images): dragon textured https://www.meshy.ai/s/cSMDLQ, dragon untextured
https://www.meshy.ai/s/3WoZha, fox https://www.meshy.ai/s/ULAd5Y. Claude does not create accounts on those sites.

Meshy parity scorecard (2026-10-26, from Meshy's public API docs via REA, plus its public fox share page vs our fox; image in compare/show/meshy_vs_ours_fox.png):
| Area (game assets) | Meshy (Oct 2026) | Ours | Parity |
|---|---|---|---|
| Shape fidelity | 7.1: pose matches input, both wings spread, eyes open; 1.02M faces | single image: turned 3/4, one wing hidden, eyes half shut, tail fin detached (2 pieces; the earlier '854' counted UV-seam splits). --multiview: both wings, but untextured in that test | ~60% -> ~70% after multiview default (2026-10-26: both wings, eyes open, 1 piece; wings swept back instead of spread, tail shorter, less fur relief than Meshy) |
| Texture | base + metallic + roughness + normal, 2k/4k/8k, de-lighting, text/image texture guide, retexture | Paint 2.1 base + MR at 2k, baked normal + ORM on game mesh; face/eyes weaker | ~65% |
| Game topology | remesh to quad or tri, 100-300k target or adaptive levels; Smart Topology T2.5 = native AI low-poly 100-30k tris | decimate to any tris (good); --quads works but simplifies spikes; no native AI low-poly (DeepMesh failed) | ~55% |
| UVs | UV unwrap API (<=40k faces) | Smart UV project + bake | ~75% |
| Rigging | humanoid bipeds only, must face +Z, ~40 s | Puppeteer rigs any creature (wings, tail), ~2 min; bones unnamed | ahead for creatures |
| Animation | preset library, 1-10 clips in one file, text-to-motion, fps change | none | 0% |
| Parts | auto-split (print-oriented, drops texture); T2 native separate parts | P3-SAM finds parts, only used internally | ~40% |
| Inputs | 1-4 user images, text, A/T pose, auto real-world size, origin bottom/centre | 1 image or text; multiview views are generated, not user-supplied | ~60% |
| Speed | image -> textured ~2 min (+30-60 s PBR) | ~10 min with --texture --game --rig (multiview +7 min) | ~20% |
| Cost | API needs a paid plan | free, local | ahead |
Overall for game creatures: roughly 55-60%. Biggest wins in order: (1) shape fidelity: textured --multiview by default for creatures + drop loose pieces; (2) name bones from P3-SAM parts (head/wing/tail/leg), then (3) procedural creature animations (idle breathe, wing flap, tail sway) as GLB clips; (4) 4k texture + face/eye fix; (5) accept 1-4 user images for --multiview.

Per-step upgrade research (2026-10-27, web research only, nothing run). Fit = works on 8 GB / Windows / free licence.
| Step | Ours now | Candidate | Fit / risk |
|---|---|---|---|
| Cut-out | rembg | BiRefNet (MIT) or BEN2 (MIT), better fur/hair edges | good, small |
| Pose | as drawn | A/T-pose before 3D (Meshy pose_mode; Tripo T-pose template): FLUX Kontext dev (non-commercial) or Qwen-Image-Edit-2511 (Apache, 20B) | heavy for 8 GB + 16 GB RAM; later |
| Views | Era3D 512 px | StdGEN (Era3D-based, 1024 px, RGB+normals), Qwen-Edit Multiple-Angles LoRA (96 camera poses) | StdGEN worth a look; Qwen too big for now |
| Shape | Hunyuan 2mv, octree 380, 100k faces | octree 512 + 200-300k faces (Meshy keeps 1M); UltraShape 1.0 (Apache-2.0) refines a coarse shape into fine detail; TRELLIS.2 (MIT, but nvdiffrast non-commercial, Linux, 16-24 GB) | first two good; TRELLIS.2 no; Hunyuan 3.0 is API-only |
| Texture | Paint 2.1, 6 views x 512 | same model at 768 px + 8-9 views (supported options); game bake 4096 (Meshy 2k-8k, Tripo 4K) | good after the paint RAM fix |
| Low-poly | decimate / Instant Meshes quads | QuadWild-BiMDF (Windows binaries, feature-aligned, curvature-sized quads), AutoRemesher (open source, Jul 2026); xatlas UVs. Native AI low-poly (Tripo P2.0 quads <=25k, Meshy T2.5) has no open weights | good |
| Rig | Puppeteer, unnamed bones | name bones from P3-SAM parts; SkinTokens/TokenRig (VAST, UniRig successor, ~1.6 GB, licence unclear); RigAnything is non-commercial | good |
| Animation | none | procedural Blender clips on named bones (idle, wing flap, tail sway); later Puppeteer's own video-guided animation (Apache-2.0) + an image-to-video model | procedural good; video path heavy |
Competitors now: Tripo P2.0 (Sep 2026) native quads up to 25k, 4 versions per prompt, Mesh Edit, UE5 skeleton preset, prompt animation up to 10 s, 4K PBR. Meshy 7.1 Ultra 4k geometry, Smart Topology T2.5, A/T pose, animation library, 8K textures.
First order (superseded): paint RAM fix; paint 768 + 8 views, 4096 bake; BiRefNet; octree 512 + UltraShape; bone names + clips; QuadWild; SkinTokens; pose normalisation.
Revised after 5 critique loops (2026-10-27): the asset ends as a ~15k-tri game.glb for Blender/three.js, so high-poly detail only reaches it through the baked normal map, and texture/animation matter more than face count. Measure before tuning, and fix stability first.
(0) benchmark set: fox, dragon, monster + 1 new creature, fixed renders + JSON (time, peak RAM/VRAM, pieces, tris, GLB MB), run before/after every change;
(1) verify the paint RAM fix (target: commit < 85%, no paging);
(2) bone names from P3-SAM parts + procedural clips (idle, wing flap, tail sway) in game_rigged.glb: closes the 0% animation gap, CPU only;
(3) three.js delivery: GLB size check, WebP/KTX2 textures + meshopt/Draco option, 2048 default (4096 opt-in);
(4) paint 768 px + 8 views, kept only if the benchmark shows better faces and RAM stays safe;
(5) BiRefNet/BEN2 cut-out (cheap, fur edges);
then only where the benchmark points: UltraShape / octree 512, QuadWild-BiMDF, SkinTokens, StdGEN, pose normalisation.

TripoSR baseline (2026-10-24): upright, recognizable, correct colours, watertight. Gaps against Meshy/Tripo:
| Gap | TripoSR now | Meshy/Tripo | Fix |
|---|---|---|---|
| Geometry | lumpy, blobby, faces barely in relief, back is a guess | clean, sharp | Hunyuan3D-2mini/2.0 shape (6 GB) |
| Texture | vertex colours only, no UVs | UV + PBR textures | Hunyuan3D-Paint turbo with CPU offload (target <8 GB, in progress; needs CUDA 12.8 + MSVC to compile) |
| Topology | 60–150k triangles | ~30k clean tris, quad option | decimate/remesh step (pymeshlab or Blender) |
| Peak VRAM | 7.7 GB on text runs (SDXL stage) | n/a | `enable_model_cpu_offload()` if it ever OOMs |
Hunyuan3D licence: Tencent Hunyuan Community License. It doesn't apply in the EU, UK or South Korea,
and commercial use is capped by monthly active users.

### Stage 2.5: REA competitor UX research (no code)
1. Start Chrome with a throwaway profile:
   `chrome.exe --remote-debugging-port=9222 --user-data-dir=%TEMP%\rea-chrome https://www.meshy.ai`
   Open tabs for the public pages (meshy.ai, tripo3d.ai, and their pricing/feature pages). Don't log in.
2. Find tab IDs with `rea list-browser-targets http://127.0.0.1:9222`. For each one, run
   `rea inspect-web-page http://127.0.0.1:9222 <id> --include-accessibility-text` and
   `rea capture-web-screenshot ...`.
3. Write `docs/ux-notes.md`: their input modes, settings, export formats and preview controls.
   Mark each feature as "have", "Stage 3" or "Stage 4 / skip (needs paid model)".
- Verify: ux-notes.md exists, and Stage 3's feature list comes from it.

### Stage 3: Gradio UI (`app.py`)
- Two tabs, Text and Image, each feeding into `gr.Model3D` for an interactive preview,
  with a download link for the glb. Settings: seed, mesh resolution, plus anything from
  ux-notes.md marked "Stage 3".
- It calls the same `meshforge/core.py` functions. No duplicate logic.
- Verify: `python app.py`, open http://127.0.0.1:7860 in the browser pane, and run both tabs.
- REA check: run `rea capture-browser-scenario` against http://127.0.0.1:7860 (upload example
  image, generate, wait for the Model3D canvas) and save the evidence plus a screenshot in `tests/ui/`.
  After later UI changes, run `rea compare-web-screenshots` against that baseline.

### Stage 4: Game-ready output (`--game`)
- DONE (2026-10-24): `--game [TRIS]` via `meshforge/blender_game.py`: voxel remesh -> decimate -> Smart UV ->
  bake colour + tangent normal from the high-poly -> game.glb (~10 s CPU). At 15k tris the fox looks the same as at 100k.
  QuadriFlow quads rejected these meshes (non-manifold), so the output is triangles, not clean quad loops.
- Next: FBX export option, auto-rig (Rigify / AccuRIG) once the engine is chosen.
- Rigging stays semi-manual: humanoids via Mixamo/AccuRIG (free); creatures (wings, tails) via Blender Rigify templates.
- Puppeteer auto-rig TESTED (2026-10-26, bench/rig_puppeteer.py + bench/rig_view.py): on the fox game.glb it placed 27 joints (head, both wings, arms, legs, a tail chain) and skin weights; a test pose bends cleanly. Now `--rig` (2026-10-26): game_rigged.glb (armature + skinned mesh), checked in Blender import and three.js posing. Target is Blender + three.js, so GLB only, no FBX.
- Verify: import into Blender, check tri count, normal map and texture look right from 4 angles.

### Stage 5 (later): bigger models in the cloud
- TRELLIS.2 (24 GB) or Hunyuan3D-2.1 full PBR (~29 GB) on a rented GPU (RunPod/Vast, ~$0.3-2/h) for top quality.
  Paid, so only with Arnav's explicit OK.

## Next session (planned 2026-10-25) - one heavy job at a time
Done so far: Hunyuan 2.1 default at 4 GB VRAM (`--shape 2.0` fallback), `--game` with colour/normal/ORM,
`--multiview` marked experimental, texture tests (keep defaults: upscale/4K no visible gain, no-delight bakes lighting).

1. DONE (2026-10-25): Era3D now powers --multiview (fox verified). Old notes: Era3D views (3D-aware multi-view). Setup done: `third_party/Era3D/.venv` (diffusers 0.26, torch via .pth from the
   main venv), weights in `models/era3d-512-6view`, script `bench/era3d_views.py`, cut-outs in `compare/era3d/*_cut.png`.
   Last run OOM'd (attention wanted 15 GB); the fix (fake xformers -> 4-D SDPA) is written but untested.
   Run: `third_party/Era3D/.venv/Scripts/python.exe bench/era3d_views.py compare/era3d/fox_cut.png compare/era3d/fox`
   If views look consistent: `bench/multiview_test.py compare/test_creature.png compare/era3d/fox --front orig`
   (reuses view_*.png; check which of 90/270 is "left"), then Charizard; screenshot vs MV-Adapter. Keep or drop.
2. DONE (2026-10-25): Paint 2.1 is the --texture default at 4.6 GB. Old notes: Paint 2.1 PBR (real roughness/metallic): hook bug fixed, rerun `bench/paint21_test.py` on the fox, convert the
   OBJ + maps to GLB in Blender, compare against Paint 2.0 + our ORM heuristic.
3. Smart-Mesh-style topology (researched, see CLAUDE.md): (a) DONE (2026-10-25): `--game --quads` (Instant Meshes); (b) DROPPED (2026-10-26, see CLAUDE.md): DeepMesh (zhaorw02/DeepMesh, 0.5B, point-cloud input) on the fox at ~5k faces.
3c. DONE (2026-10-26): P3-SAM part segmentation works (bench/parts_p3sam.py). DONE: --quads uses the head part for a
   denser face. Next: part labels for rigging/editing.
4. Small fixes: queue `cli()` wrapper should save forge stderr; texture `--full` mode device mismatch (low priority).
5. Waiting on Arnav: `gh auth login` so commits can be pushed.

## Rules for whoever executes this
- Run every stage's verify step and look at the preview PNG before calling it done.
- Commit and push after each verified stage.
- Append new decisions to CLAUDE.md as one line each.
