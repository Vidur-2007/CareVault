"""CareVault Ask on an open model: Qwen served by vLLM on Modal, scaled to zero when idle.

It exposes an OpenAI-compatible API (/v1/chat/completions) that the CareVault server calls with
ASK_PROVIDER=qwen (server/askModel.ts). Only the CareVault server talks to it:

- Every request needs the key in the Modal secret "carevault-qwen-key" (VLLM_API_KEY), sent as
  "Authorization: Bearer <key>". vLLM refuses requests without it.
- Nothing is stored: request logging is off, no request or answer is written to disk, and the
  two volumes hold only the model weights downloaded from Hugging Face and vLLM's compiled code.
- The device sends records only after the family turned on the assistant in Ask, and only the
  few records that match the question (src/contract/assistant.ts).

Cold starts restore a GPU memory snapshot (Modal, alpha) instead of starting vLLM from nothing:
the first container after a deploy starts vLLM, answers two warm-up questions, puts it to sleep
(weights in CPU memory, KV cache freed) and is snapshotted; later containers restore that
snapshot and wake vLLM. The warm-up questions are fixed text, never a family's records. The
snapshot holds the key, so after changing the secret, deploy again.

Deploy with deploy/modal/deploy.sh (see DEPLOY.md). Nothing here runs until you deploy it.
"""

import json
import os
import subprocess
import time
import urllib.error
import urllib.request

import modal

# Apache-2.0 models. 7B is the default: in the December probe the 1.5B model never asked back or
# deferred. Set CAREVAULT_QWEN_MODEL when deploying to try another size.
MODEL = os.environ.get("CAREVAULT_QWEN_MODEL", "Qwen/Qwen2.5-7B-Instruct")
SERVED_NAME = "carevault-ask"
GPU = os.environ.get("CAREVAULT_QWEN_GPU", "L4")
PORT = 8000

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("vllm==0.9.2", "huggingface_hub[hf_transfer]==0.33.0")
    .env({"HF_HUB_ENABLE_HF_TRANSFER": "1", "VLLM_NO_USAGE_STATS": "1", "DO_NOT_TRACK": "1"})
)

# Model weights only, so a cold start does not download them again.
weights = modal.Volume.from_name("carevault-qwen-weights", create_if_missing=True)
# vLLM's compiled model (torch.compile and its kernels), so a start that cannot restore the
# snapshot (the first after a deploy, or when Modal makes a new one) skips about a minute of
# compiling. Generated code only: no question, record or answer is written here.
compile_cache = modal.Volume.from_name("carevault-vllm-cache", create_if_missing=True)

APP_NAME = "carevault-ask-qwen"
app = modal.App(APP_NAME)


# Sleep mode needs vLLM's development endpoints (/sleep, /wake_up, ...), which vLLM leaves
# without a key. This middleware asks for the key on every path, so they stay closed to others.
GUARD_DIR = "/tmp/carevault"
GUARD = """
import hmac, os
from starlette.responses import JSONResponse

_EXPECTED = ("Bearer " + os.environ["VLLM_API_KEY"]).encode()


async def require_key(request, call_next):
    sent = request.headers.get("authorization", "").encode()
    if not hmac.compare_digest(sent, _EXPECTED):
        return JSONResponse({"error": "Unauthorized"}, status_code=401)
    return await call_next(request)
"""


def _local(path: str, body: dict | None = None, timeout: float = 60) -> bytes:
    """A request to vLLM inside the container, with the key."""
    request = urllib.request.Request(
        f"http://127.0.0.1:{PORT}{path}",
        data=None if body is None else json.dumps(body).encode(),
        method="GET" if body is None else "POST",
        headers={"Authorization": f"Bearer {os.environ['VLLM_API_KEY']}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


@app.cls(
    image=image,
    gpu=GPU,
    # Scale to zero: the GPU stops 5 minutes after the last question, so idle time costs nothing.
    scaledown_window=5 * 60,
    timeout=10 * 60,
    startup_timeout=10 * 60,
    # One container at most: a cap on what a burst of questions can cost.
    max_containers=1,
    volumes={"/root/.cache/huggingface": weights, "/root/.cache/vllm": compile_cache},
    secrets=[modal.Secret.from_name("carevault-qwen-key")],
    enable_memory_snapshot=True,
    experimental_options={"enable_gpu_snapshot": True},
)
@modal.concurrent(max_inputs=16)
class Model:
    @modal.enter(snap=True)
    def start(self):
        """Runs once per snapshot: start vLLM, warm it up, then put it to sleep."""
        if not os.environ.get("VLLM_API_KEY"):
            raise RuntimeError("The secret carevault-qwen-key must set VLLM_API_KEY.")
        os.makedirs(GUARD_DIR, exist_ok=True)
        with open(f"{GUARD_DIR}/carevault_guard.py", "w") as f:
            f.write(GUARD)
        command = [
            "vllm", "serve", MODEL,
            "--served-model-name", SERVED_NAME,
            "--host", "0.0.0.0",
            "--port", str(PORT),
            # The key comes from VLLM_API_KEY in the environment, never on the command line.
            "--max-model-len", "32768",
            "--generation-config", "vllm",
            "--enable-sleep-mode",
            "--middleware", "carevault_guard.require_key",
            # No request contents in the logs, and no access log lines.
            "--disable-log-requests",
            "--disable-log-stats",
            "--uvicorn-log-level", "warning",
        ]
        env = {**os.environ, "VLLM_SERVER_DEV_MODE": "1", "PYTHONPATH": GUARD_DIR}
        self.process = subprocess.Popen(command, env=env)

        deadline = time.time() + 9 * 60
        while True:
            if self.process.poll() is not None:
                raise RuntimeError(f"vLLM exited with code {self.process.returncode}")
            try:
                _local("/health", timeout=5)
                break
            except (urllib.error.URLError, ConnectionError, TimeoutError):
                if time.time() > deadline:
                    raise
                time.sleep(2)

        # Fixed text, so the snapshot holds no one's question; it runs the first-request setup.
        question = {"role": "user", "content": "Say hello in one word."}
        for _ in range(2):
            _local("/v1/chat/completions", {"model": SERVED_NAME, "messages": [question], "max_tokens": 8})
        # Keep the compiled code for the next start that cannot restore the snapshot.
        compile_cache.commit()
        _local("/sleep?level=1", {})

    @modal.enter(snap=False)
    def wake(self):
        """Runs after every restore: move the weights back to the GPU."""
        _local("/wake_up", {}, timeout=5 * 60)

    @modal.exit()
    def stop(self):
        self.process.terminate()

    # The same address as before: https://<workspace>--carevault-ask-qwen-serve.<region>.modal.run
    @modal.web_server(port=PORT, startup_timeout=10 * 60, label=f"{APP_NAME}-serve")
    def serve(self):
        pass
