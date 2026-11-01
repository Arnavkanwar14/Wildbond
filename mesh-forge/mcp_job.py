"""Job launcher for mcp_server.py: python mcp_job.py <run>/job.json
The MCP server starts this through WMI, so it runs outside the MCP client's Windows job object (which kills every
process in it when the session disconnects). It runs forge.py with the args from job.json, output to forge.log."""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
job = Path(sys.argv[1])
args = json.loads(job.read_text())["args"]
env = {**os.environ, "HF_HUB_OFFLINE": "1", "PYTHONIOENCODING": "utf-8"}  # weights are local; never download
with open(job.parent / "forge.log", "a", encoding="utf-8") as log:
    subprocess.run([sys.executable, str(ROOT / "forge.py"), *args], cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log,
                   stderr=subprocess.STDOUT, env=env, creationflags=subprocess.CREATE_NO_WINDOW)
