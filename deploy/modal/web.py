"""CareVault itself on Modal: the built app and its small server, so the demo does not need a Mac.

The app keeps every record in the visitor's own browser (IndexedDB). This container serves the
app's files and the server's APIs (server/index.ts); it stores only encrypted share links, in a
Modal volume. It scales to zero when nobody is using it.

Optional settings come from the Modal secret "carevault-web" (see DEPLOY.md). Without it the app
runs with cloud reading and the AI assistant off: reading on the device, Ask with its rules and
library, and everything else still work.

Deploy with deploy/modal/deploy.sh web.
"""

import os
import pathlib
import subprocess

import modal

# On this computer the file is deploy/modal/web.py in the repository. In the container it is
# /root/web.py, and the repository is already copied into the image at /app.
_HERE = pathlib.Path(__file__).resolve()
REPO = _HERE.parents[2] if len(_HERE.parents) > 2 and (_HERE.parents[2] / "package.json").exists() else pathlib.Path("/app")
PORT = 8787

image = (
    modal.Image.from_registry("node:22-bookworm-slim", add_python="3.12")
    .add_local_dir(
        REPO,
        "/app",
        copy=True,
        # Never the local secrets, the local data or anything built on this computer.
        ignore=[
            "node_modules", "dist", "dist-server", ".git", ".env", ".env.*", ".carevault-local",
            "docs/Audit.md", "docs/audit", "**/*.log", ".venv", "venv", "**/__pycache__",
        ],
    )
    .run_commands(
        "cd /app && npm ci --no-audit --no-fund",
        # The real services: each visitor's records stay in their own browser.
        "cd /app && VITE_USE_MOCK=false npm run build",
    )
)

shares = modal.Volume.from_name("carevault-shares", create_if_missing=True)

app = modal.App("carevault-web")


@app.function(
    image=image,
    scaledown_window=10 * 60,
    timeout=60 * 60,
    max_containers=1,  # the share store is one file: one container writes it
    volumes={"/data": shares},
    # deploy.sh creates it empty when it does not exist yet.
    secrets=[modal.Secret.from_name("carevault-web")],
)
@modal.concurrent(max_inputs=50)
@modal.web_server(port=PORT, startup_timeout=120)
def web():
    env = {
        "PORT": str(PORT),
        "SHARE_STORE": "local",
        "SHARE_STORE_PATH": "/data/shares.json",
        # Modal's proxy adds one hop to x-forwarded-for.
        "TRUSTED_PROXIES": "1",
    }
    subprocess.Popen(["node", "dist-server/server/index.js"], cwd="/app", env={**os.environ, **env})
