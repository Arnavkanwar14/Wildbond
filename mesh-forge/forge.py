"""mesh-forge CLI: text or image -> .glb.

  python forge.py image examples/chair.png
  python forge.py text "a red wooden treasure chest" --seed 3
  python forge.py redo outputs/<run> --from rig     (rerun only the later stages of an existing run)
  python forge.py edit outputs/<run> --hue 140 --part wing=1.3 --clips walk roar   (edit without regenerating)

Progress goes to stderr, and live to <run>/status.json (see docs/agent.md). The last stdout line is always JSON:
  {"ok": true, "run": ..., "glb": ..., "preview": ..., "input": ..., "vertices": N, "faces": N, "seconds": S}
  {"ok": false, "error": "..."}   (exit code 1; "busy" when another job holds the lock)
One job at a time per machine (RAM/VRAM): outputs/.forge.lock holds the running job's pid and run folder.
"""
import argparse
import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).parent
sys.path.insert(0, str(ROOT))
LOCK = ROOT / "outputs" / ".forge.lock"


class Status:
    """<run>/status.json, rewritten whole (temp file + rename) at each stage, so a reader never sees half a file."""

    def __init__(self, run: Path, stages: list):
        self.path, self.stages, self.t0 = run / "status.json", stages, time.time()
        self.d = {"state": "running", "stage": None, "stage_index": 0, "stages_total": len(stages), "stages": stages,
                  "started": datetime.now().isoformat(timespec="seconds"), "pid": os.getpid()}

    def write(self, **kw):
        self.d.update(kw, elapsed_s=round(time.time() - self.t0, 1))
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.d, indent=1))
        for _ in range(20):  # Windows refuses the rename while a reader has the file open
            try:
                os.replace(tmp, self.path)
                return
            except PermissionError:
                time.sleep(0.05)

    def stage(self, name: str, msg: str):
        from meshforge import core

        core.log(msg)
        self.write(stage=name, stage_index=self.stages.index(name) + 1)


def take_lock(run: Path):
    """None when we got the lock, else the holder's {"pid", "run"}. A lock whose pid is dead is taken over."""
    import psutil

    LOCK.parent.mkdir(exist_ok=True)
    for _ in range(3):
        try:
            fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            try:
                held = json.loads(LOCK.read_text())
            except (OSError, ValueError):  # being written right now, or junk
                held = {}
                if time.time() - LOCK.stat().st_mtime < 5:
                    return {"run": "starting"}
            if held.get("pid") and psutil.pid_exists(held["pid"]):
                return held
            LOCK.unlink(missing_ok=True)
            continue
        os.write(fd, json.dumps({"pid": os.getpid(), "run": str(run)}).encode())
        os.close(fd)
        return None
    return {"run": "unknown"}


def release_lock():
    try:
        if json.loads(LOCK.read_text()).get("pid") == os.getpid():
            LOCK.unlink()
    except (OSError, ValueError):
        pass


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    pi = sub.add_parser("image", help="image file -> mesh")
    pi.add_argument("path")
    pt = sub.add_parser("text", help="prompt -> image (SDXL-Turbo) -> mesh")
    pt.add_argument("prompt")
    pt.add_argument("--seed", type=int, default=0)
    pr = sub.add_parser("redo", help="rerun the later stages of an existing run folder, in place")
    pr.add_argument("run", help="run folder from an earlier image/text run")
    pr.add_argument("--from", dest="start", choices=["texture", "face", "game", "rig"], required=True,
                    help="texture: repaint mesh.glb (then game/rig if asked); face: add the face pass to an older "
                         "textured run; game: rebuild game.glb (then rig if asked); rig: rerig game.glb")
    pe = sub.add_parser("edit", help="edit a finished run without regenerating it; writes <run>/edits/<name>/")
    pe.add_argument("run", help="run folder (or an earlier edit folder)")
    pe.add_argument("--name", help="edit folder name (default edit-HHMMSS)")
    pe.add_argument("--hue", type=float, default=0, help="recolour: hue shift in degrees (e.g. 140)")
    pe.add_argument("--sat", type=float, default=1, help="recolour: saturation multiplier")
    pe.add_argument("--val", type=float, default=1, help="recolour: brightness multiplier")
    pe.add_argument("--height", type=float, help="rescale to this height in metres")
    pe.add_argument("--origin", choices=["feet", "center"], help="move the origin to the feet or the centre")
    pe.add_argument("--part", action="append", default=[], metavar="BONES=SCALE",
                    help="bigger/smaller part (rig only): wing=1.3, tail, neck (+head), head, leg, arm, wing.L ...")
    pe.add_argument("--stretch", action="append", default=[], metavar="BONES=SCALE",
                    help="longer/shorter part along its length only (rig only): tail=1.5")
    pe.add_argument("--clips", nargs="+", choices=["walk", "attack", "roar", "idle", "wing_flap", "tail_sway"],
                    help="add procedural animation clips to game_rigged.glb")
    pe.add_argument("--retexture-image", help="new look from another picture of the same creature (~5-6 min)")
    pe.add_argument("--retexture-prompt", help="new look from a prompt, e.g. 'red scales, black wings' (~5-6 min)")
    pe.add_argument("--seed", type=int, default=0)
    pe.add_argument("--no-preview", action="store_true")
    for p in (pi, pt):
        p.add_argument("--engine", choices=["hunyuan", "triposr"], default="hunyuan",
                       help="hunyuan: best shape, ~4 min, no colour; triposr: fast (~20 s), rougher, vertex colours")
        p.add_argument("--out", default=str(ROOT / "outputs"), help="parent folder for the run folder")
        p.add_argument("--run-dir", help="exact run folder to use instead of <out>/<timestamp>_<name>")
        p.add_argument("--res", type=int, default=256, help="triposr: marching-cubes resolution (higher = finer)")
        p.add_argument("--faces", type=int, default=100000, help="hunyuan: max faces after decimation")
        p.add_argument("--shape", choices=["2.1", "2.0"], default="2.1",
                       help="hunyuan: shape model; 2.0 is the older one, sometimes follows the outline more closely")
        p.add_argument("--texture", action="store_true",
                       help="hunyuan: paint UV textures: colour + roughness + metallic maps (+~3 min)")
        p.add_argument("--multiview", action=argparse.BooleanOptionalAction, default=True,
                       help="hunyuan: generate side/back views (Era3D, 3D-aware) and build with Hunyuan3D-2mv; on by "
                            "default (keeps the pose and both wings), --no-multiview for single-image 2.1 (~7 min faster)")
    for p in (pi, pt, pr):
        p.add_argument("--paint", choices=["2.1", "2.0"], default="2.1",
                       help="texture model: 2.1 = PBR maps (default), 2.0 = older, colour only")
        p.add_argument("--face-detail", action=argparse.BooleanOptionalAction, default=True,
                       help="with Paint 2.1: repaint the head alone at ~5x the texels and blend it in (sharper eyes, "
                            "teeth, mouth; +~4 min); --no-face-detail to skip")
        p.add_argument("--game", type=int, nargs="?", const=15000, metavar="TRIS",
                       help="also write game.glb: low-poly (default 15000 tris) with baked colour + normal maps (Blender)")
        p.add_argument("--quads", action="store_true",
                       help="with --game: all-quad low-poly with even edge flow (Instant Meshes), denser on the head (P3-SAM, +~2.5 min)")
        p.add_argument("--rig", action="store_true",
                       help="with --game: also write game_rigged.glb, auto-rigged with Puppeteer (skeleton + skin "
                            "weights, named bones, idle/wing_flap/tail_sway clips, +~1.6 min)")
        p.add_argument("--no-preview", action="store_true")
    args = ap.parse_args()

    t0 = time.time()
    if args.cmd == "edit":
        src = Path(args.run).resolve()
        run = src / "edits" / (args.name or f"edit-{datetime.now():%H%M%S}")
        scales = lambda items: {k: float(v) for k, v in (s.split("=", 1) for s in items)}
        ops = {"part": scales(args.part), "stretch": scales(args.stretch), "hue": args.hue, "sat": args.sat,
               "val": args.val, "clips": args.clips, "height": args.height, "origin": args.origin,
               "retexture_image": args.retexture_image, "retexture_prompt": args.retexture_prompt, "seed": args.seed}
        if not any([ops["part"], ops["stretch"], args.hue, args.sat != 1, args.val != 1, args.clips, args.height,
                    args.origin, args.retexture_image, args.retexture_prompt]):
            print(json.dumps({"ok": False, "error": "no edit given (see forge.py edit --help)"}))
            sys.exit(1)
        if not (src / "mesh.glb").exists():
            print(json.dumps({"ok": False, "error": f"no mesh.glb in {src}"}))
            sys.exit(1)
        stages = (["retexture"] if args.retexture_image or args.retexture_prompt else []) + ["edit"] + \
                 ([] if args.no_preview else ["preview"])
    elif args.cmd == "redo":
        run = Path(args.run).resolve()
        if args.start == "game" and not args.game:
            args.game = 15000
        if args.start == "rig":
            args.game, args.rig = None, True
        if args.start == "face" and not args.game and (run / "game.glb").exists():
            args.game = 15000  # the face changes the texture, so the game bake (and rig) must follow
            args.rig = args.rig or (run / "game_rigged.glb").exists()
        texture, hunyuan = args.start == "texture", True
        face = args.start == "face" or (texture and args.face_detail and args.paint == "2.1")
        stages = (["texture"] if texture else []) + (["face"] if face else []) + (["game"] if args.game else []) + \
                 (["rig"] if args.rig and (args.game or args.start == "rig") else []) + \
                 ([] if args.no_preview else ["preview"])
    else:
        name = args.prompt if args.cmd == "text" else Path(args.path).stem
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "run"
        run = Path(args.run_dir or Path(args.out) / f"{datetime.now():%Y%m%d-%H%M%S}_{slug}").resolve()
        texture, hunyuan = args.texture, args.engine == "hunyuan"
        face = hunyuan and texture and args.face_detail and args.paint == "2.1"
        stages = (["image"] if args.cmd == "text" else []) + ["cut_out"] + \
                 (["views"] if hunyuan and args.multiview else []) + ["shape"] + \
                 (["texture"] if hunyuan and texture else []) + (["face"] if face else []) + \
                 (["game"] if args.game else []) + \
                 (["rig"] if args.game and args.rig else []) + ([] if args.no_preview else ["preview"])
    if args.cmd == "redo" and not (run / "mesh.glb").exists():
        print(json.dumps({"ok": False, "error": f"no mesh.glb in {run}"}))
        sys.exit(1)
    held = take_lock(run)
    if held:
        if args.cmd in ("redo", "edit") or args.run_dir:  # the caller (MCP) watches this folder's status.json
            run.mkdir(parents=True, exist_ok=True)
            Status(run, stages).write(state="error", error="busy", busy_with=held.get("run"))
        print(json.dumps({"ok": False, "error": "busy", "busy_with": held.get("run")}))
        sys.exit(1)
    run.mkdir(parents=True, exist_ok=True)
    st = Status(run, stages)
    st.write()
    try:
        import trimesh
        from PIL import Image

        from meshforge import core

        if args.cmd == "edit":
            from meshforge import edit

            result = edit.edit_run(src, run, ops, st.stage)
            if not args.no_preview and (run / "mesh.glb").exists():
                st.stage("preview", "rendering preview...")
                core.render_preview(run / "mesh.glb", run / "preview.png")
                result["preview"] = str(run / "preview.png")
            result["seconds"] = round(time.time() - t0, 1)
            st.write(state="done", result=result)
            print(json.dumps(result))
            return
        if args.cmd == "redo":
            mesh = trimesh.load(str(run / "mesh.glb"), force="mesh")
            if (texture or face) and not (run / "prepared.png").exists():
                raise FileNotFoundError(f"no prepared.png in {run} (texture needs the cut-out)")
        else:
            if args.cmd == "text":
                st.stage("image", "generating image (SDXL-Turbo)...")
                img = core.text_to_image(args.prompt, args.seed)
            else:
                img = Image.open(args.path)
            img.save(run / "input.png")
            st.stage("cut_out", "preparing image...")
            prepared = core.cut_out(img) if hunyuan else core.prepare_image(img)
            prepared.save(run / "prepared.png")
            core.log(f"building mesh ({args.engine})...")
            if hunyuan:
                shape_input = prepared
                if args.multiview:
                    st.stage("views", "generating views (Era3D)...")
                    views = core.make_views_era3d(prepared, run)  # also saves view_{az}.png in the run folder
                    # the real image stays the front view; at azimuth 90 the creature faces image-left = Hunyuan's "left"
                    shape_input = {"front": prepared, "left": core.cut_out(views[90]), "back": core.cut_out(views[180]),
                                   "right": core.cut_out(views[270])}
                st.stage("shape", "building shape (Hunyuan3D)...")
                mesh = core.image_to_mesh_hunyuan(shape_input, run / "mesh.glb", args.faces,
                                                  seed=getattr(args, "seed", 0), shape=args.shape)
            else:
                st.stage("shape", "building shape (TripoSR)...")
                mesh = core.image_to_mesh(prepared, run / "mesh.glb", args.res)
        if hunyuan and texture:
            st.stage("texture", f"painting texture (Hunyuan3D-Paint {args.paint})...")
            if args.paint == "2.1":
                mesh = core.texture_mesh_pbr(run / "mesh.glb", run / "prepared.png", run / "mesh.glb", run / "paint21")
            else:
                mesh = core.texture_mesh(mesh, Image.open(run / "prepared.png"), run / "mesh.glb")
            (run / "mesh_noface.glb").unlink(missing_ok=True)  # a fresh texture: any old face pass is stale
        face_info = None
        if face:
            from meshforge.face_detail import face_detail

            st.stage("face", "face detail: repainting the head alone...")
            if not (run / "mesh_noface.glb").exists():  # redo --from face twice starts from the same texture
                os.replace(run / "mesh.glb", run / "mesh_noface.glb")
            hj = run / "face" / "head.json"  # P3-SAM's head only depends on the shape: reuse it (-2.5 min)
            face_info = face_detail(run / "mesh_noface.glb", run / "prepared.png", run / "mesh.glb", run / "face",
                                    json.loads(hj.read_text()) if hj.exists() else None)
            if not face_info["ok"]:  # no head found: keep the plain texture
                os.replace(run / "mesh_noface.glb", run / "mesh.glb")
        result = {"ok": True, "run": str(run), "glb": str(run / "mesh.glb"), "input": str(run / "input.png"),
                  "vertices": len(mesh.vertices), "faces": len(mesh.faces)}
        if face_info:
            result["face_detail"] = {k: face_info[k] for k in ("ok", "skipped", "head") if k in face_info}
        if args.game:
            st.stage("game", f"making game asset ({args.game} tris, Blender)...")
            hj = run / "face" / "head.json"  # from the face pass: ~3x the triangles on the head (PLAN F2)
            game = core.game_asset(run / "mesh.glb", run / "game.glb", args.game, quads=args.quads,
                                   head=json.loads(hj.read_text()) if hj.exists() else None)
            result.update(game_glb=str(run / "game.glb"), game_tris=game["tris"])
        if "rig" in stages:
            if not (run / "game.glb").exists():
                raise FileNotFoundError(f"no game.glb in {run} (rig needs --game first)")
            st.stage("rig", "auto-rigging (Puppeteer)...")
            hj = run / "face" / "head.json"
            rig = core.rig_asset(run / "game.glb", run / "game_rigged.glb", run / "rig",
                                 json.loads(hj.read_text()) if hj.exists() else None)
            result.update(game_glb=str(run / "game.glb"), rigged_glb=str(run / "game_rigged.glb"),
                          joints=rig["joints"], clips=rig.get("clips", []))
        if not args.no_preview:
            st.stage("preview", "rendering preview...")
            core.render_preview(run / "mesh.glb", run / "preview.png")
            result["preview"] = str(run / "preview.png")
        result["seconds"] = round(time.time() - t0, 1)
        st.write(state="done", result=result)
        print(json.dumps(result))
    except Exception as e:
        err = f"{type(e).__name__}: {e}"
        st.write(state="error", error=err)
        print(json.dumps({"ok": False, "run": str(run), "error": err}))
        sys.exit(1)
    finally:
        release_lock()


if __name__ == "__main__":
    main()
