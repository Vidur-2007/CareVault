"""CareVault Ask on an open model: Qwen served by vLLM on Modal, scaled to zero when idle.

It exposes an OpenAI-compatible API (/v1/chat/completions) that the CareVault server calls with
ASK_PROVIDER=qwen (server/askModel.ts). Only the CareVault server talks to it:

- Every request needs the key in the Modal secret "carevault-qwen-key" (VLLM_API_KEY), sent as
  "Authorization: Bearer <key>". vLLM refuses requests without it.
- Nothing is stored: request logging is off, no request or answer is written to disk, and the
  only volume holds the model weights downloaded from Hugging Face.
- The device sends records only after the family turned on the assistant in Ask, and only the
  few records that match the question (src/contract/assistant.ts).

Deploy with deploy/modal/deploy.sh (see DEPLOY.md). Nothing here runs until you deploy it.
"""

import os
import subprocess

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

app = modal.App("carevault-ask-qwen")


@app.function(
    image=image,
    gpu=GPU,
    # Scale to zero: the GPU stops 5 minutes after the last question, so idle time costs nothing.
    scaledown_window=5 * 60,
    timeout=10 * 60,
    # One container at most: a cap on what a burst of questions can cost.
    max_containers=1,
    volumes={"/root/.cache/huggingface": weights},
    secrets=[modal.Secret.from_name("carevault-qwen-key")],
)
@modal.concurrent(max_inputs=16)
@modal.web_server(port=PORT, startup_timeout=10 * 60)
def serve():
    if not os.environ.get("VLLM_API_KEY"):
        raise RuntimeError("The secret carevault-qwen-key must set VLLM_API_KEY.")
    command = [
        "vllm", "serve", MODEL,
        "--served-model-name", SERVED_NAME,
        "--host", "0.0.0.0",
        "--port", str(PORT),
        # The key comes from VLLM_API_KEY in the environment, never on the command line.
        "--max-model-len", "32768",
        "--generation-config", "vllm",
        # No request contents in the logs, and no access log lines.
        "--disable-log-requests",
        "--disable-log-stats",
        "--uvicorn-log-level", "warning",
    ]
    subprocess.Popen(command)
