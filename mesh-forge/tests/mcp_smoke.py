"""MCP smoke test: python tests/mcp_smoke.py  (~1.5 min, TripoSR jobs only, so it's light on the GPU).
Checks every tool returns in < 2 s, a job survives the client/server exiting, and busy / cancel work."""
import asyncio
import json
import sys
import time
from pathlib import Path

from mcp.client import Client
from mcp.client.stdio import StdioServerParameters

ROOT = Path(__file__).resolve().parent.parent
SERVER = StdioServerParameters(command=sys.executable, args=[str(ROOT / "mcp_server.py")], cwd=str(ROOT))
CHAIR = str(ROOT / "examples" / "chair.png")


async def call(c, tool, **args):
    t = time.time()
    r = await c.call_tool(tool, args)
    took = time.time() - t
    assert took < 2, f"{tool} took {took:.1f} s"
    texts = [x.text for x in r.content if getattr(x, "type", "") == "text"]
    images = [x for x in r.content if getattr(x, "type", "") == "image"]
    assert not r.is_error, f"{tool} error: {texts}"
    data = [json.loads(t) if t.lstrip()[:1] in "{[" else t for t in texts]  # a list result is one item per element
    data = data[0] if len(data) == 1 and tool != "list_runs" else data
    print(f"{tool:9s} {took:4.2f}s {str(data)[:150]}", flush=True)
    return data, images


def disk_state(run):
    return json.loads((Path(run) / "status.json").read_text()).get("state")


async def main():
    async with Client(SERVER) as c:
        names = sorted(t.name for t in (await c.list_tools()).tools)
        print("tools", names)
        assert names == ["cancel", "edit", "generate", "list_runs", "redo", "result", "status"]
        job, _ = await call(c, "generate", image_path=CHAIR, engine="triposr", game_tris=None)
        run = job["run"]
        await asyncio.sleep(1)
        busy, _ = await call(c, "generate", image_path=CHAIR, engine="triposr", game_tris=None)
        assert busy.get("error") == "busy", busy
    print("client + server closed; job should keep running", flush=True)
    for _ in range(60):  # B2: the job finishes with no server alive
        if disk_state(run) in ("done", "error"):
            break
        time.sleep(2)
    assert disk_state(run) == "done", disk_state(run)
    async with Client(SERVER) as c:
        st, _ = await call(c, "status", run=run)
        assert st["state"] == "done" and st["stage_index"] == st["stages_total"]
        res, images = await call(c, "result", run=run)
        assert res["ok"] and images, "result needs the JSON and a preview image"
        runs, _ = await call(c, "list_runs", limit=3)
        assert any(r["run"] == Path(run).name for r in runs)
        job2, _ = await call(c, "generate", image_path=CHAIR, engine="triposr", game_tris=None)
        await asyncio.sleep(4)
        cn, _ = await call(c, "cancel", run=job2["run"])
        assert cn["ok"] and disk_state(job2["run"]) == "cancelled"
        assert not (ROOT / "outputs" / ".forge.lock").exists(), "cancel must free the lock"
    print("MCP SMOKE OK")


asyncio.run(main())
