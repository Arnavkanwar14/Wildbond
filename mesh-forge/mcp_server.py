"""mesh-forge MCP server (stdio): lets a Claude session make game-ready 3D creatures.

  .venv/Scripts/python.exe mcp_server.py      (registered in .mcp.json; see docs/agent.md)

Each job is its own detached `forge.py` process writing <run>/status.json and <run>/forge.log, so tool calls return
at once, a job keeps going if the session ends, and its exit frees all RAM/VRAM. The server never imports torch.
"""
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import psutil
from mcp.server.mcpserver import Image, MCPServer

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "outputs"
LOCK = OUT / ".forge.lock"
PY = sys.executable

mcp = MCPServer("mesh-forge", instructions=(
    "Local image/text -> game-ready 3D creature (GLB). One job at a time on this machine. Start with generate "
    "(image_path or prompt); it returns a run folder at once. Poll status every 1-2 min: a full job "
    "(texture + face + game + rig) takes ~15 min, stages: cut_out, views, shape, texture, face, game, rig, preview. "
    "Then call result for the files and a preview image. redo reruns only later stages of a finished run (rig "
    "~1.6 min, game+rig ~2 min, face+game+rig ~8 min, texture+face+game+rig ~11 min). Outputs: mesh.glb (high-poly textured), game.glb (~15k tris, baked "
    "maps), game_rigged.glb (named bones, clips idle/wing_flap/tail_sway) for Blender and three.js."))


def _run_dir(run: str) -> Path:
    p = Path(run)
    p = p if p.is_absolute() else OUT / run
    if not p.is_dir():
        raise ValueError(f"no run folder {p}")
    return p


def _busy():
    try:
        held = json.loads(LOCK.read_text())
        return held if psutil.pid_exists(held.get("pid", -1)) else None
    except (OSError, ValueError):
        return None


def _read_status(run: Path) -> dict:
    for _ in range(5):
        try:
            return json.loads((run / "status.json").read_text())
        except FileNotFoundError:
            return {"state": "missing"}
        except (PermissionError, ValueError):  # being replaced right now
            time.sleep(0.1)
    return {"state": "unreadable"}


def _spawn(run: Path, args: list) -> dict:
    held = _busy()
    if held:
        return {"ok": False, "error": "busy", "busy_with": held.get("run"),
                "hint": "one job at a time: poll status on that run, or cancel it"}
    run.mkdir(parents=True, exist_ok=True)
    (run / "job.json").write_text(json.dumps({"args": args}))
    (run / "status.json").write_text(json.dumps({"state": "starting"}))
    cmd = subprocess.list2cmdline([PY, str(ROOT / "mcp_job.py"), str(run / "job.json")])
    # the MCP client holds this server in a Windows job object that kills every member on disconnect and forbids
    # breakaway (a Popen child died with the session). A process WMI creates is outside it; hidden window
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    wmi = win32com.client.GetObject("winmgmts:")
    startup = wmi.Get("Win32_ProcessStartup").SpawnInstance_()
    startup.ShowWindow = 0
    proc = wmi.Get("Win32_Process")
    inp = proc.Methods_("Create").InParameters.SpawnInstance_()
    for k, v in (("CommandLine", cmd), ("CurrentDirectory", str(ROOT)), ("ProcessStartupInformation", startup)):
        inp.Properties_.Item(k).Value = v
    res = proc.ExecMethod_("Create", inp)
    rc, pid = res.Properties_.Item("ReturnValue").Value, res.Properties_.Item("ProcessId").Value
    if rc:
        return {"ok": False, "error": f"WMI Win32_Process.Create failed with code {rc}"}
    for _ in range(30):  # wait (<= 1.5 s) for forge.py to take the lock, so a second generate sees "busy"
        if (_busy() or {}).get("run") == str(run) or _read_status(run).get("state") != "starting":
            break
        time.sleep(0.05)
    return {"ok": True, "run": str(run), "pid": pid, "next": "call status(run) in 1-2 min"}


@mcp.tool()
def generate(image_path: str | None = None, prompt: str | None = None, texture: bool = True,
             game_tris: int | None = 15000, rig: bool = True, multiview: bool = True, seed: int = 0,
             engine: str = "hunyuan", face_detail: bool = True) -> dict:
    """Start a job: an image file (path) or a text prompt -> 3D creature. Returns {run, pid} at once.
    texture: PBR paint (+3 min). face_detail: with texture, repaint the head alone for sharp eyes/teeth (+4 min).
    game_tris: also make game.glb with that many triangles (None = skip).
    rig: auto-rig game.glb (needs game_tris). multiview: Era3D side/back views (better shape, +2 min).
    engine: "hunyuan" (quality, default) or "triposr" (~20 s rough preview, no texture/views)."""
    if bool(image_path) == bool(prompt):
        raise ValueError("give exactly one of image_path or prompt")
    if image_path and not Path(image_path).is_file():
        raise ValueError(f"no image at {image_path}")
    name = Path(image_path).stem if image_path else prompt
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "run"
    run = OUT / f"{datetime.now():%Y%m%d-%H%M%S}_{slug}"
    args = (["image", str(Path(image_path).resolve())] if image_path else ["text", prompt, "--seed", str(seed)])
    args += ["--engine", engine, "--run-dir", str(run)]
    if not multiview:
        args.append("--no-multiview")
    if texture and engine == "hunyuan":
        args.append("--texture")
        if not face_detail:
            args.append("--no-face-detail")
    if game_tris:
        args += ["--game", str(game_tris)] + (["--rig"] if rig else [])
    return _spawn(run, args)


@mcp.tool()
def redo(run: str, from_stage: str, game_tris: int | None = None, rig: bool = True) -> dict:
    """Rerun only the later stages of a finished run, in place. from_stage: "texture" (repaint, then game/rig if
    game_tris given), "face" (add the face pass to an older run; game/rig follow when the run has them), "game"
    (rebuild game.glb, default 15000 tris, then rig), or "rig" (rerig game.glb)."""
    if from_stage not in ("texture", "face", "game", "rig"):
        raise ValueError('from_stage must be "texture", "face", "game" or "rig"')
    d = _run_dir(run)
    args = ["redo", str(d), "--from", from_stage]
    if from_stage != "rig" and (game_tris or from_stage == "game"):
        args += ["--game", str(game_tris or 15000)] + (["--rig"] if rig else [])
    return _spawn(d, args)


@mcp.tool()
def edit(run: str, name: str | None = None, hue: float = 0, saturation: float = 1, value: float = 1,
         height: float | None = None, origin: str | None = None, part: dict[str, float] | None = None,
         stretch: dict[str, float] | None = None, clips: list[str] | None = None,
         retexture_image: str | None = None, retexture_prompt: str | None = None, seed: int = 0) -> dict:
    """Edit a finished run without regenerating it; writes <run>/edits/<name>/ (poll it with status/result; pass
    it as run to edit again). hue (degrees) / saturation / value: recolour. height (m) + origin "feet"|"center":
    rescale. part {"wing": 1.4}: bigger/smaller part; stretch {"tail": 1.5}: longer part (names: wing, tail, leg,
    arm, ear, finger, toe, neck, head, spine, or one side like "wing.L"; rig only). clips: add "walk", "attack", "roar" (rig only,
    old clips kept). retexture_image / retexture_prompt: new look on the same shape (~5-6 min, re-rigs). Seconds
    otherwise."""
    src = _run_dir(run)
    name = name or f"edit-{datetime.now():%H%M%S}"
    args = ["edit", str(src), "--name", name, "--seed", str(seed)]
    if hue:
        args += ["--hue", str(hue)]
    if saturation != 1:
        args += ["--sat", str(saturation)]
    if value != 1:
        args += ["--val", str(value)]
    if height:
        args += ["--height", str(height)]
    if origin:
        args += ["--origin", origin]
    for k, v in (part or {}).items():
        args += ["--part", f"{k}={v}"]
    for k, v in (stretch or {}).items():
        args += ["--stretch", f"{k}={v}"]
    if clips:
        args += ["--clips", *clips]
    if retexture_image:
        args += ["--retexture-image", str(Path(retexture_image).resolve())]
    if retexture_prompt:
        args += ["--retexture-prompt", retexture_prompt]
    return _spawn(src / "edits" / name, args)


@mcp.tool()
def status(run: str) -> dict:
    """Progress of a run: state (running/done/error/cancelled), stage, stage_index/stages_total, elapsed_s, and
    the last log lines. state "crashed" means the process died without finishing."""
    d = _run_dir(run)
    s = _read_status(d)
    if s.get("state") == "running" and not psutil.pid_exists(s.get("pid", -1)):
        s["state"] = "crashed"
    try:
        lines = [l for l in (d / "forge.log").read_text(encoding="utf-8", errors="replace").splitlines()
                 if l.strip() and "it/s]" not in l and "s/it]" not in l]
        s["log_tail"] = lines[-5:]
    except OSError:
        pass
    return s


@mcp.tool()
def result(run: str) -> list:
    """Final result of a finished run: the JSON (paths of mesh.glb, game.glb, game_rigged.glb, preview.png,
    counts, seconds) plus the preview image to look at."""
    d = _run_dir(run)
    s = _read_status(d)
    if s.get("state") != "done":
        return [json.dumps({"ok": False, "state": s.get("state"), "error": s.get("error"),
                            "hint": "not finished; call status(run)"})]
    out = [json.dumps(s["result"], indent=1)]
    if (d / "preview.png").exists():
        out.append(Image(path=str(d / "preview.png")))
    return out


@mcp.tool()
def list_runs(limit: int = 10) -> list:
    """Most recent runs (newest first) with their state and stage."""
    runs = sorted((p for p in OUT.iterdir() if p.is_dir() and (p / "status.json").exists()),
                  key=lambda p: p.stat().st_mtime, reverse=True)[:limit]
    return [{"run": p.name, **{k: _read_status(p).get(k) for k in ("state", "stage", "elapsed_s", "error")}}
            for p in runs]


@mcp.tool()
def cancel(run: str) -> dict:
    """Stop a running job (kills its process tree) and free the one-job lock."""
    d = _run_dir(run)
    s = _read_status(d)
    pid = s.get("pid")
    if s.get("state") != "running" or not pid or not psutil.pid_exists(pid):
        return {"ok": False, "error": f"not running (state {s.get('state')})"}
    proc = psutil.Process(pid)
    for p in proc.children(recursive=True) + [proc]:
        try:
            p.kill()
        except psutil.Error:
            pass
    s.update(state="cancelled")
    (d / "status.json").write_text(json.dumps(s, indent=1))
    try:
        if json.loads(LOCK.read_text()).get("pid") == pid:
            LOCK.unlink()
    except (OSError, ValueError):
        pass
    return {"ok": True, "run": str(d), "state": "cancelled"}


if __name__ == "__main__":
    mcp.run()
