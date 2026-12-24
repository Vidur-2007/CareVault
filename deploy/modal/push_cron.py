"""Dose reminders by Web Push: the sender, run by Modal once a minute.

Render's free service sleeps when nobody uses it, so the reminders are not sent from there. This
function runs server/pushRun.ts once a minute: it reads the devices from Supabase (push_devices),
sends each reminder that is due exactly once (push_marks), deletes ended subscriptions, old days and
expired share links, and stops. It prints counts only.

What it costs: each run is a small CPU container that lives a few seconds (0.125 core, 256 MiB;
scaledown_window=2, so it does not wait idle between runs). At Modal's prices for functions
($0.0000131 per core-second, $0.00000222 per GiB-second; Modal's pricing page, December 2026),
43,200 runs a month of about 5 seconds each come to roughly $0.40 of the $30 monthly free credit.

Settings come from the Modal secret "carevault-push": SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT. deploy/modal/deploy.sh push creates it from
.env and deploys this file.
"""

import pathlib
import subprocess

import modal

_HERE = pathlib.Path(__file__).resolve()
REPO = _HERE.parents[2] if len(_HERE.parents) > 2 and (_HERE.parents[2] / "package.json").exists() else pathlib.Path("/app")

image = (
    modal.Image.from_registry("node:22-bookworm-slim", add_python="3.12")
    # The server's code only: never the local secrets, data, the app or anything built here.
    .add_local_file(REPO / "package.json", "/app/package.json", copy=True)
    .add_local_file(REPO / "package-lock.json", "/app/package-lock.json", copy=True)
    .add_local_file(REPO / "tsconfig.server.json", "/app/tsconfig.server.json", copy=True)
    .add_local_dir(REPO / "server", "/app/server", copy=True, ignore=["**/*.test.ts"])
    .run_commands(
        "cd /app && npm ci --no-audit --no-fund --ignore-scripts",
        "cd /app && npx tsc -p tsconfig.server.json",
    )
)

app = modal.App("carevault-push")


@app.function(
    image=image,
    schedule=modal.Cron("* * * * *"),
    secrets=[modal.Secret.from_name("carevault-push")],
    cpu=0.125,
    memory=256,
    timeout=55,
    scaledown_window=2,
    # One run at a time. Two at once would still send each reminder once (push_marks), but need not.
    max_containers=1,
    retries=0,
)
def send_due_reminders():
    subprocess.run(["node", "dist-server/server/pushRun.js"], cwd="/app", check=True, timeout=50)
